begin;

create table if not exists public.matriz_cleaning_rosters (
  day date primary key,
  slots jsonb not null check (jsonb_typeof(slots)='array'),
  published_at timestamptz not null default now(),
  published_by text not null
);
alter table public.matriz_cleaning_rosters enable row level security;
revoke all on public.matriz_cleaning_rosters from public,anon,authenticated;

create or replace function public.matriz_cleaning_slots(target_day date)
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(a||jsonb_build_object('suggested',a#>array['assignments',weekday])
    order by a->>'start',a->>'activity'),'[]')
  from public.app_state st cross join lateral jsonb_array_elements(st.value) a
  cross join lateral (select (array['Domingo','Lunes','Martes','Miercoles','Jueves','Viernes','Sabado'])[extract(dow from target_day)::int+1] weekday) d
  where st.key='xoxo.cleaningRole' and coalesce(a->>'branch','Matriz')='Matriz';
$$;

create or replace function public.matriz_cleaning_eligible(target_day date,starts text,ends text)
returns table(id text,name text) language sql stable security definer set search_path=public as $$
  select p.employee_number,p.display_name
  from public.profiles p
  join public.app_state directory on directory.key='xoxo.collaborators'
  cross join lateral jsonb_array_elements(directory.value) person
  left join lateral (
    select sh from public.app_state s cross join lateral jsonb_array_elements(s.value) sh
    where s.key='xoxo.shiftConfigs' and sh->>'key'=person->>'shift' limit 1
  ) shift on true
  left join lateral (
    select w from public.app_state s cross join lateral jsonb_array_elements(s.value) w
    where s.key='xoxo.workLocations' and w->>'employeeId'=p.employee_number and w->>'date'=target_day::text limit 1
  ) location on true
  where p.active and person->>'id'=p.employee_number and p.role in ('JEFE_AREA','AUXILIAR','CAJERO','GERENTE_TIENDA','ADMIN_TIENDA')
    and public.work_branch(p.employee_number,target_day)='Matriz' and not public.staff_is_rest(p.employee_number,target_day)
    and (not person ? 'workdays' or person->'workdays' @> to_jsonb(extract(dow from target_day)::int))
    and starts>=coalesce(nullif(location.w->>'start',''),case when extract(dow from target_day)=0 then '09:00' end,shift.sh->>'start')
    and ends<=case when extract(dow from target_day)=0 then least('15:00',public.cleaning_exit_time(p.employee_number,target_day)) else public.cleaning_exit_time(p.employee_number,target_day) end
    and not (starts<coalesce(nullif(location.w->>'lunchEnd',''),shift.sh->>'lunchEnd','00:00')
      and ends>coalesce(nullif(location.w->>'lunchStart',''),shift.sh->>'lunchStart','23:59')
      and extract(dow from target_day)<>0)
  order by p.display_name,p.employee_number;
$$;

create or replace function public.matriz_cleaning_roster_context(target_day date)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  today date := (now() at time zone 'America/Mexico_City')::date;
  saved public.matriz_cleaning_rosters;
  slot jsonb;
  choices jsonb := '[]';
begin
  if not coalesce(public.is_matriz_area_lead() or (public.current_profile()).employee_number='003',false)
    then raise exception 'Solo Celina y 003 pueden consultar la planeación de aseos.'; end if;
  if target_day is null or target_day not between today+1 and today+7 then raise exception 'Selecciona un día de la próxima semana.'; end if;
  select * into saved from public.matriz_cleaning_rosters where day=target_day;
  for slot in select value from jsonb_array_elements(public.matriz_cleaning_slots(target_day)) loop
    choices:=choices||jsonb_build_array(slot||jsonb_build_object('eligible',(
      select coalesce(jsonb_agg(to_jsonb(e)),'[]') from public.matriz_cleaning_eligible(target_day,slot->>'start',slot->>'end') e
    )));
  end loop;
  return jsonb_build_object('day',target_day,'slots',choices,'saved',case when saved.day is not null then to_jsonb(saved) end,
    'clock',to_char(now() at time zone 'America/Mexico_City','HH24:MI'),
    'tomorrowPublished',exists(select 1 from public.matriz_cleaning_rosters where day=today+1));
end $$;

create or replace function public.matriz_cleaning_roster_publish(target_day date, assignments jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  actor text := (public.current_profile()).employee_number;
  today date := (now() at time zone 'America/Mexico_City')::date;
  planned jsonb;
  slot jsonb;
  chosen jsonb;
  person text;
  reason text;
  slots jsonb := '[]';
begin
  if not coalesce(public.is_matriz_area_lead() or actor='003',false) then raise exception 'No tienes autorización para publicar el rol de aseos.'; end if;
  if target_day is null or target_day not between today+1 and today+7 then raise exception 'Solo puedes publicar para los próximos siete días.'; end if;
  perform pg_advisory_xact_lock(hashtext('matriz-cleaning-roster-'||target_day));
  planned:=public.matriz_cleaning_slots(target_day);
  if jsonb_typeof(assignments) is distinct from 'object' or jsonb_array_length(planned)=0 then raise exception 'No se encontraron asignaciones o aseos programados.'; end if;
  for slot in select value from jsonb_array_elements(planned) loop
    chosen:=assignments->(slot->>'activity');
    person:=nullif(chosen->>'person','');
    reason:=trim(coalesce(chosen->>'reason',''));
    if chosen is null then raise exception 'Indica el responsable de %.',slot->>'activity'; end if;
    if person is null and length(reason) not between 10 and 500 then raise exception 'Explica por qué quedó sin cobertura %.',slot->>'activity'; end if;
    if person is not null and not exists(select 1 from public.matriz_cleaning_eligible(target_day,slot->>'start',slot->>'end') e where e.id=person) then
      raise exception 'El responsable de % no está disponible en el horario establecido.',slot->>'activity';
    end if;
    if person is not null and exists(select 1 from jsonb_array_elements(slots) s where s->>'person'=person and s->>'start'<slot->>'end' and s->>'end'>slot->>'start') then
      raise exception 'Una misma persona tiene aseos simultáneos. Revisa %.',slot->>'activity';
    end if;
    slots:=slots||jsonb_build_array(jsonb_build_object('activity',slot->>'activity','start',slot->>'start','end',slot->>'end',
      'details',slot->>'details','person',person,'reason',case when person is null then reason end));
  end loop;
  insert into public.matriz_cleaning_rosters(day,slots,published_by) values(target_day,slots,actor)
  on conflict(day) do update set slots=excluded.slots,published_at=now(),published_by=excluded.published_by;
  return public.matriz_cleaning_roster_context(target_day);
end $$;

create or replace function public.matriz_cleaning_roster_days_context()
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_object_agg(day::text,(select jsonb_agg(slot-'reason') from jsonb_array_elements(slots) slot)),'{}')
  from public.matriz_cleaning_rosters
  where day between (now() at time zone 'America/Mexico_City')::date-7 and (now() at time zone 'America/Mexico_City')::date+7
    and coalesce((public.current_profile()).active,false)
    and (public.can_manage_all() or (public.current_profile()).branch='Matriz'
      or public.work_branch((public.current_profile()).employee_number,day)='Matriz');
$$;

-- Tanto la captura del navegador como la captura de servidor pasan por
-- operation_day_plans. Se aplica el rol antes de registrar el plan de esa fecha.
create or replace function public.matriz_cleaning_apply_roster()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  roster jsonb;
  planned jsonb;
  cleaned jsonb;
  slot jsonb;
  aliases jsonb;
begin
  if new.branch<>'Matriz' then return new; end if;
  select slots into roster from public.matriz_cleaning_rosters where day=new.day;
  if roster is null then return new; end if;
  planned:=new.slots;
  select coalesce(jsonb_agg(s),'[]') into cleaned from jsonb_array_elements(planned) s
    where not (s->>'kind'='Aseo' and exists(select 1 from jsonb_array_elements(roster) a where a->>'activity'=s->>'itemId'));
  for slot in select value from jsonb_array_elements(roster) where value->>'person'=new.employee_number loop
    select coalesce(jsonb_agg(distinct key),'[]') into aliases from (
      select a#>>'{}' key from jsonb_array_elements(planned) s cross join lateral jsonb_array_elements(coalesce(s->'aliases','[]')) a
      where s->>'key'='Aseo-'||(slot->>'activity')
      union
      select s->>'key' from jsonb_array_elements(cleaned) s where s->>'kind'='Actividad' and
      exists(select 1 from public.app_state st cross join lateral jsonb_array_elements(st.value) a
        where st.key='xoxo.activitySchedules' and a->>'id'=s->>'itemId' and lower(a->>'area')='aseo' and
        ((coalesce(a->>'name','')||' '||coalesce(a->>'instructions',''))~*'aseo asignado|aseo de turno|rol de aseo'
        or (a->>'id' like 'aseo-bloque-%' and a->>'start'<slot->>'end' and a->>'end'>slot->>'start')))
    ) matches;
    select coalesce(jsonb_agg(s),'[]') into cleaned from jsonb_array_elements(cleaned) s where not aliases ? (s->>'key');
    cleaned:=cleaned||jsonb_build_array(jsonb_build_object('key','Aseo-'||(slot->>'activity'),'kind','Aseo',
      'itemId',slot->>'activity','title',slot->>'activity','start',slot->>'start','end',slot->>'end','instructions',slot->>'details',
      'evidence','photo','slaMinutes',greatest(1,extract(epoch from ((slot->>'end')::time-(slot->>'start')::time))/60),'aliases',aliases));
  end loop;
  new.slots:=cleaned;
  return new;
end $$;
drop trigger if exists matriz_cleaning_apply_roster on public.operation_day_plans;
create trigger matriz_cleaning_apply_roster before insert on public.operation_day_plans
  for each row execute function public.matriz_cleaning_apply_roster();

revoke all on function public.matriz_cleaning_slots(date),public.matriz_cleaning_eligible(date,text,text),public.matriz_cleaning_apply_roster(),
  public.matriz_cleaning_roster_context(date),public.matriz_cleaning_roster_publish(date,jsonb),public.matriz_cleaning_roster_days_context()
  from public,anon,authenticated;
grant execute on function public.matriz_cleaning_roster_context(date),public.matriz_cleaning_roster_publish(date,jsonb),
  public.matriz_cleaning_roster_days_context() to authenticated;
notify pgrst,'reload schema';
commit;
