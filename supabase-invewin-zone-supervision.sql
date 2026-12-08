begin;

create table if not exists public.invewin_zone_supervision (
  day date not null,
  area_id text not null references public.matriz_order_roster(area_id),
  chief_id text not null,
  zone text not null,
  result text not null check (result in ('Verificada','Requiere corrección')),
  observation text not null,
  due_day date,
  chief_response text,
  responded_at timestamptz,
  reviewed_at timestamptz not null default now(),
  primary key(day,area_id),
  check ((result='Requiere corrección')=(due_day is not null))
);

alter table public.invewin_zone_supervision enable row level security;
revoke all on public.invewin_zone_supervision from public,anon,authenticated;

create or replace function public.invewin_zone_supervision_context(target_day date)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  actor public.profiles := public.current_profile();
  today date := (now() at time zone 'America/Mexico_City')::date;
  supervises boolean;
begin
  if not coalesce(actor.active,false) then raise exception 'Sesión requerida.'; end if;
  if target_day is null or target_day not between today-45 and today then
    raise exception 'Elige una jornada de los últimos 45 días.';
  end if;
  supervises:=coalesce(public.is_matriz_area_lead() or actor.employee_number='003',false);
  return jsonb_build_object('today',today,'day',target_day,
    'areas',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.area_id,'name',r.area_name,'chief',coalesce(p.display_name,r.lead_name),
      'previousZone',(select s.zone from public.invewin_zone_supervision s
        where s.area_id=r.area_id and s.day<target_day order by s.day desc limit 1)
    ) order by r.area_name),'[]')
    from public.matriz_order_roster r left join public.profiles p on p.employee_number=r.lead_id
    where supervises),
    'rows',(select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object('area_name',r.area_name)
      order by s.day desc,r.area_name),'[]')
    from public.invewin_zone_supervision s join public.matriz_order_roster r using(area_id)
    where (supervises or s.chief_id=actor.employee_number) and
      (s.day=target_day or (target_day=today and s.result='Requiere corrección' and (s.responded_at is null or s.responded_at>=now()-interval '7 days'))))
  );
end $$;

create or replace function public.invewin_zone_supervision_save(
  target_area text, zone_name text, finding text, notes text, deadline date default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  today date := (now() at time zone 'America/Mexico_City')::date;
  chief text;
  previous_zone text;
  old_row public.invewin_zone_supervision;
  saved public.invewin_zone_supervision;
begin
  if not coalesce(public.is_matriz_area_lead(),false) then raise exception 'La revisión corresponde a Celina.'; end if;
  if length(trim(coalesce(zone_name,''))) not between 2 and 160 or length(trim(coalesce(notes,''))) not between 10 and 2000
    or coalesce(finding,'') not in ('Verificada','Requiere corrección') then
    raise exception 'Indica el anaquel o muestrario, el resultado y una observación de al menos 10 caracteres.';
  end if;
  if finding='Requiere corrección' and (deadline is null or deadline<today) then
    raise exception 'Indica cuándo debe corregirlo el jefe de área.';
  end if;
  select r.lead_id into chief from public.matriz_order_roster r where r.area_id=target_area;
  if chief is null or chief='010' then raise exception 'El área requiere un jefe distinto de Celina.'; end if;
  perform pg_advisory_xact_lock(hashtext('invewin-zone-supervision-'||target_area));
  select s.zone into previous_zone from public.invewin_zone_supervision s
    where s.area_id=target_area and s.day<today order by s.day desc limit 1;
  if lower(regexp_replace(trim(zone_name),'\s+',' ','g'))=lower(regexp_replace(trim(previous_zone),'\s+',' ','g')) then
    raise exception 'Revisa una zona distinta de la última jornada en esta área.';
  end if;
  select * into old_row from public.invewin_zone_supervision where day=today and area_id=target_area for update;
  if old_row.responded_at is not null then raise exception 'El jefe ya respondió; el registro queda como evidencia del seguimiento.'; end if;
  insert into public.invewin_zone_supervision(day,area_id,chief_id,zone,result,observation,due_day)
  values(today,target_area,chief,trim(zone_name),finding,trim(notes),case when finding='Requiere corrección' then deadline end)
  on conflict(day,area_id) do update set chief_id=excluded.chief_id,zone=excluded.zone,result=excluded.result,
    observation=excluded.observation,due_day=excluded.due_day,reviewed_at=now()
  returning * into saved;
  return to_jsonb(saved);
end $$;

create or replace function public.invewin_zone_supervision_reply(review_day date,target_area text,proof text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare actor public.profiles:=public.current_profile(); saved public.invewin_zone_supervision;
begin
  if not coalesce(actor.active,false) then raise exception 'Sesión requerida.'; end if;
  if length(trim(coalesce(proof,''))) not between 10 and 2000 then
    raise exception 'Describe qué verificaste y agrega la referencia de Invewin.';
  end if;
  update public.invewin_zone_supervision set chief_response=trim(proof),responded_at=now()
  where day=review_day and area_id=target_area and chief_id=actor.employee_number
    and result='Requiere corrección' and responded_at is null returning * into saved;
  if saved.day is null then raise exception 'Sólo el jefe responsable puede responder un pendiente abierto.'; end if;
  return to_jsonb(saved);
end $$;

revoke all on function public.invewin_zone_supervision_context(date), public.invewin_zone_supervision_save(text,text,text,text,date),
  public.invewin_zone_supervision_reply(date,text,text) from public,anon;
grant execute on function public.invewin_zone_supervision_context(date), public.invewin_zone_supervision_save(text,text,text,text,date),
  public.invewin_zone_supervision_reply(date,text,text) to authenticated;
notify pgrst,'reload schema';
commit;

