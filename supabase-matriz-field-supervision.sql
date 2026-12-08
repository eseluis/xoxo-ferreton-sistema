begin;

create table if not exists public.matriz_field_reviews (
  employee_number text not null,
  day date not null,
  item_key text not null,
  score integer not null check (score between 0 and 10),
  comments text not null,
  reviewed_at timestamptz not null default now(),
  primary key (employee_number,day,item_key)
);

create table if not exists public.matriz_order_routing (
  order_id text primary key references public.matriz_order_records(record_id),
  routing jsonb not null,
  revision integer not null default 1,
  history jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
alter table public.matriz_field_reviews enable row level security;
alter table public.matriz_order_routing enable row level security;
revoke all on public.matriz_field_reviews,public.matriz_order_routing from public,anon,authenticated;

create or replace function public.matriz_field_review_context(person text, review_day date)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  actor public.profiles:=public.current_profile();
  clock timestamp:=now() at time zone 'America/Mexico_City';
  recorded jsonb;
  items jsonb;
begin
  if not coalesce(actor.active,false) or not (actor.employee_number=person or actor.employee_number in ('001','002','003') or coalesce(public.is_matriz_area_lead(),false))
    then raise exception 'Sin permiso para consultar esta revisión.'; end if;
  if review_day is null or review_day>clock::date or review_day<clock::date-45 then raise exception 'Selecciona una jornada de los últimos 45 días.'; end if;
  if public.work_branch(person,review_day) is distinct from 'Matriz' then
    return jsonb_build_object('applicable',false,'items','[]'::jsonb,'reviews','{}'::jsonb); end if;
  select coalesce(jsonb_object_agg(item_key,jsonb_build_object('score',score,'comments',comments,'reviewedAt',reviewed_at)),'{}')
  into recorded from public.matriz_field_reviews r where r.employee_number=person and r.day=review_day;
  select coalesce(jsonb_agg((i-'fingerprint')||case
    when r.payload->>'validatedById'='010' and coalesce(r.payload->>'qualityScore','') ~ '^(4|6|8|10)$'
      then jsonb_build_object('existingScore',(r.payload->>'qualityScore')::integer,'existingComments',r.payload->>'supervisorComment')
    else '{}'::jsonb end order by i->>'start',i->>'key'),'[]')
  into items from jsonb_array_elements(public.staff_week_items(person,review_day,review_day,clock)) i
  left join public.daily_task_records r on r.record_id=substring(i->>'key' from 6) and i->>'source'='Tarea' and r.employee_number=person;
  return jsonb_build_object('applicable',true,'items',items,'reviews',recorded);
end $$;

create or replace function public.matriz_field_review_save(person text, review_day date, item text, grade integer, observation text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  saved jsonb;
  info jsonb;
begin
  if not coalesce(public.is_matriz_area_lead(),false) then raise exception 'La calificación corresponde a Celina.'; end if;
  if person in ('001','002','003','010') then raise exception 'Selecciona a un colaborador operativo del equipo de Matriz.'; end if;
  if grade is null or grade not between 0 and 10 or length(trim(coalesce(observation,''))) not between 5 and 2000 then
    raise exception 'Indica una calificación de 0 a 10 y una observación de 5 a 2000 caracteres.'; end if;
  perform pg_advisory_xact_lock(hashtext('matriz-field-review-'||person||'-'||review_day||'-'||item));
  info:=public.matriz_field_review_context(person,review_day);
  if not coalesce((info->>'applicable')::boolean,false) then raise exception 'Revisa al personal que trabajó en Matriz.'; end if;
  if item not in ('fisico:playera','fisico:herramientas','fisico:atencion') and not exists (
    select 1 from jsonb_array_elements(info->'items') i
    where i->>'key'=item and i->>'completed'='true' and i->>'source'<>'Uniforme y herramientas'
  ) then raise exception 'Selecciona una actividad terminada en la jornada.'; end if;
  insert into public.matriz_field_reviews(employee_number,day,item_key,score,comments)
  values (person,review_day,item,grade,trim(observation))
  on conflict (employee_number,day,item_key) do update set score=excluded.score,comments=excluded.comments,reviewed_at=now()
  returning jsonb_build_object('score',score,'comments',comments,'reviewedAt',reviewed_at) into saved;
  return saved;
end $$;

create or replace function public.matriz_order_coordination_context(from_day date,to_day date)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  today date:=(now() at time zone 'America/Mexico_City')::date;
begin
  if not coalesce(public.is_matriz_area_lead() or ((public.current_profile()).active and (public.current_profile()).employee_number in ('001','002','003')),false) then
    raise exception 'Solo Celina y Dirección pueden consultar pedidos consolidados.'; end if;
  if from_day is null or to_day is null or from_day<today-90 or to_day>today or from_day>to_day or to_day-from_day>31 then
    raise exception 'Selecciona un intervalo de hasta 32 días dentro de los últimos 90 días.'; end if;
  return jsonb_build_object(
    'areas',(select coalesce(jsonb_agg(area_name order by area_name),'[]') from public.matriz_order_roster),
    'orders',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',o.record_id,'day',o.record_date,'area',o.payload->>'area','status',o.payload->>'status',
      'owner',p.display_name,'reference',o.payload->>'reference','note',o.payload->>'note',
      'approval',approval.payload->>'status','routing',r.routing,'revision',r.revision,'history',r.history
    ) order by o.record_date desc,o.payload->>'area'),'[]')
    from public.matriz_order_records o
    left join public.matriz_order_routing r on r.order_id=o.record_id
    left join public.profiles p on p.employee_number=o.employee_number
    left join public.matriz_order_records approval on approval.record_id=o.record_date::text||'-'||(o.payload->>'areaId')||'-5'
    where o.record_date between from_day and to_day and o.branch='Matriz'
      and o.payload->>'step'='3' and coalesce(o.payload->>'followup','false')='false')
  );
end $$;

create or replace function public.matriz_order_coordination_save(source_id text, expected_revision integer, proposal jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  prior public.matriz_order_routing;
  order_row public.matriz_order_records;
  approve_row public.matriz_order_records;
  saved public.matriz_order_routing;
  request_at timestamp;
  delivery date;
begin
  if not coalesce(public.is_matriz_area_lead(),false) then raise exception 'Celina es responsable de coordinar los pedidos.'; end if;
  if expected_revision is null or expected_revision<0 then raise exception 'Recarga la revisión actual del pedido.'; end if;
  if jsonb_typeof(proposal) is distinct from 'object' or length(trim(coalesce(proposal->>'supplier',''))) not between 2 and 180
    or length(trim(coalesce(proposal->>'contact',''))) not between 2 and 180
    or length(trim(coalesce(proposal->>'details',''))) not between 5 and 4000
    or length(trim(coalesce(proposal->>'reason',''))) not between 5 and 1000
    or coalesce(proposal->>'requestAt','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'
    or coalesce(proposal->>'deliveryDate','') !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Indica proveedor, contacto, fecha y hora de solicitud, fecha de entrega, contenido y motivo.'; end if;
  request_at:=(proposal->>'requestAt')::timestamp;
  delivery:=(proposal->>'deliveryDate')::date;
  perform pg_advisory_xact_lock(hashtext('matriz-order-routing-'||source_id));
  select * into order_row from public.matriz_order_records where record_id=source_id and branch='Matriz'
    and payload->>'step'='3' and payload->>'status'='Completada' and coalesce(payload->>'followup','false')='false';
  if order_row.record_id is null or lower(trim(coalesce(order_row.payload->>'reference','')))='sin pedido' then
    raise exception 'El área debe entregar un pedido formal antes de coordinarlo.'; end if;
  if request_at::date<order_row.record_date or delivery<request_at::date then raise exception 'La entrega no puede ser anterior a la solicitud ni la solicitud anterior al pedido de área.'; end if;
  select * into approve_row from public.matriz_order_records where record_id=order_row.record_date::text||'-'||(order_row.payload->>'areaId')||'-5';
  if approve_row.payload->>'status'='Completada' then raise exception '003 ya autorizó el pedido. Solicita su revisión antes de modificarlo.'; end if;
  select * into prior from public.matriz_order_routing where order_id=source_id for update;
  if coalesce(prior.revision,0)<>expected_revision then raise exception 'El pedido cambió. Actualiza la lista y revisa la última versión.'; end if;
  insert into public.matriz_order_routing(order_id,routing,revision,history)
  values(source_id,proposal,1,'[]')
  on conflict(order_id) do update set routing=excluded.routing,revision=prior.revision+1,updated_at=now(),
    history=prior.history||jsonb_build_array(prior.routing||jsonb_build_object('revision',prior.revision,'savedAt',prior.updated_at))
  returning * into saved;
  return to_jsonb(saved);
end $$;

revoke all on function public.matriz_field_review_context(text,date),public.matriz_field_review_save(text,date,text,integer,text),
  public.matriz_order_coordination_context(date,date),public.matriz_order_coordination_save(text,integer,jsonb) from public,anon;
grant execute on function public.matriz_field_review_context(text,date),public.matriz_field_review_save(text,date,text,integer,text),
  public.matriz_order_coordination_context(date,date),public.matriz_order_coordination_save(text,integer,jsonb) to authenticated;
-- Usa los responsables vigentes de las áreas en los siguientes pedidos.
update public.matriz_order_roster r set lead_id=p.employee_number,lead_name=p.display_name
from public.profiles p
where p.active and p.branch='Matriz' and p.role='JEFE_AREA'
  and (r.area_id,p.employee_number) in (('electrodomesticos','016'),('herramientas','006'));
notify pgrst,'reload schema';
commit;
