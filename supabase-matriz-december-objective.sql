begin;

create table if not exists public.matriz_december_objective (
  id boolean primary key default true check (id),
  report jsonb,
  summary text,
  submitted_at timestamptz,
  submitted_day date,
  score integer check (score between 0 and 10),
  evaluation text,
  evaluated_at timestamptz
);
alter table public.matriz_december_objective enable row level security;
revoke all on table public.matriz_december_objective from public,anon,authenticated;
insert into public.matriz_december_objective(id) values (true) on conflict do nothing;

create or replace function public.matriz_december_objective_context()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare actor public.profiles := public.current_profile();
begin
  if not coalesce(actor.active and (actor.employee_number in ('001','002','003') or public.is_matriz_area_lead()),false) then
    raise exception 'El objetivo está disponible para Celina y Dirección.';
  end if;
  return (select to_jsonb(o)-'id' from public.matriz_december_objective o where id);
end $$;

create or replace function public.matriz_december_objective_submit(area_results jsonb,report_summary text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  item jsonb;
  expected text[] := array['Herramientas','Electricidad','Electrodomésticos','Plomería','Tornillería y misceláneos'];
  names text[];
  saved jsonb;
begin
  if not coalesce(public.is_matriz_area_lead(),false) then raise exception 'Solo Celina puede entregar el reporte.'; end if;
  if jsonb_typeof(area_results) is distinct from 'array' or length(trim(coalesce(report_summary,''))) not between 10 and 4000 then
    raise exception 'Registra los resultados por área y un resumen de 10 a 4000 caracteres.';
  end if;
  if jsonb_array_length(area_results)<>cardinality(expected) then raise exception 'Incluye un resultado por cada área.'; end if;
  select array_agg(distinct value->>'area' order by value->>'area') into names from jsonb_array_elements(area_results);
  if not (names @> expected) then raise exception 'El reporte debe contener las cinco áreas de Matriz.'; end if;
  for item in select value from jsonb_array_elements(area_results) loop
    if jsonb_typeof(item->'ordered') is distinct from 'boolean' or jsonb_typeof(item->'clean') is distinct from 'boolean'
      or jsonb_typeof(item->'stocked') is distinct from 'boolean' or jsonb_typeof(item->'renewed') is distinct from 'boolean'
      or coalesce(item->>'displayed','') !~ '^[1-9][0-9]{0,6}$'
      or coalesce(item->>'labeled','') !~ '^[0-9]{1,7}$'
      or length(trim(coalesce(item->>'evidence',''))) not between 10 and 2000 then
      raise exception 'Completa el conteo y las evidencias de %.',item->>'area';
    end if;
    if (item->>'displayed')::integer > 1000000 or (item->>'labeled')::integer > (item->>'displayed')::integer then
      raise exception 'La cantidad etiquetada no puede superar la cantidad exhibida en %.',item->>'area';
    end if;
  end loop;
  update public.matriz_december_objective o set report=area_results,summary=trim(report_summary),
    submitted_at=now(),submitted_day=(now() at time zone 'America/Mexico_City')::date
  where id and score is null returning to_jsonb(o)-'id' into saved;
  if saved is null then raise exception '003 ya evaluó el reporte.'; end if;
  return saved;
end $$;

create or replace function public.matriz_december_objective_evaluate(grade integer,comments text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  actor public.profiles := public.current_profile();
  saved jsonb;
begin
  if not coalesce(actor.active and actor.employee_number='003',false) then raise exception 'La evaluación corresponde a 003.'; end if;
  if grade is null or grade not between 0 and 10 or length(trim(coalesce(comments,''))) not between 10 and 4000 then
    raise exception 'Registra una calificación de 0 a 10 y explica tu evaluación.';
  end if;
  update public.matriz_december_objective o set score=grade,evaluation=trim(comments),evaluated_at=now()
  where id and report is not null returning to_jsonb(o)-'id' into saved;
  if saved is null then raise exception 'Celina aún no entrega el reporte.'; end if;
  return saved;
end $$;

revoke all on function public.matriz_december_objective_context(),public.matriz_december_objective_submit(jsonb,text),
  public.matriz_december_objective_evaluate(integer,text) from public,anon;
grant execute on function public.matriz_december_objective_context(),public.matriz_december_objective_submit(jsonb,text),
  public.matriz_december_objective_evaluate(integer,text) to authenticated;

create or replace function public.matriz_task_reporting_line()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor public.profiles := public.current_profile();
begin
  if tg_op='UPDATE' then
    if (new.employee_number,new.branch,new.payload->>'assignedById') is not distinct from
       (old.employee_number,old.branch,old.payload->>'assignedById') then return new; end if;
  end if;
  if actor.active and actor.branch='Matriz' and actor.role='JEFE_AREA' and new.payload->>'assignedById'=actor.employee_number then
    if public.is_matriz_area_lead() then
      if new.branch<>'Matriz' or not public.matriz_area_responsible(new.employee_number) then
        raise exception 'Celina asigna tareas a los jefes de área de Matriz.';
      end if;
    elsif new.branch<>'Matriz' or not exists (
      select 1 from public.profiles p join public.app_state s on s.key='xoxo.collaborators'
      cross join lateral jsonb_array_elements(s.value) item
      where p.employee_number=new.employee_number and p.active and p.branch='Matriz' and p.role='AUXILIAR'
        and item->>'id'=p.employee_number and item->>'supervisorId'=actor.employee_number
    ) then
      raise exception 'El jefe de área asigna actividades a sus auxiliares directos.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.matriz_task_reporting_line() from public,anon,authenticated;
drop trigger if exists matriz_task_reporting_line on public.daily_task_records;
create trigger matriz_task_reporting_line before insert or update on public.daily_task_records
  for each row execute function public.matriz_task_reporting_line();

select set_config('request.jwt.claim.sub',(select user_id::text from public.profiles where employee_number='003' and active),true);
update public.app_state s set value=(
  select jsonb_agg(case when item->>'id'='010' then item||'{"supervisorId":"003"}'::jsonb
    when item->>'role'='JEFE_AREA' and item->>'branch'='Matriz' then item||'{"supervisorId":"010"}'::jsonb
    else item end order by n)
  from jsonb_array_elements(s.value) with ordinality d(item,n)
),updated_at=now() where s.key='xoxo.collaborators' and (
  select bool_or(case when item->>'id'='010' then item->>'supervisorId' is distinct from '003'
    when item->>'role'='JEFE_AREA' and item->>'branch'='Matriz' then item->>'supervisorId' is distinct from '010'
    else false end) from jsonb_array_elements(s.value) item
);

update public.daily_task_records set
  payload=payload||'{"areaObjectiveId":"matriz-diciembre-2026"}'::jsonb,
  updated_at=now(),updated_by=auth.uid()
where branch='Matriz' and record_date=date '2026-12-08' and record_id like 'matriz-2026-12-08-%'
  and payload->>'areaAssignment'='true' and payload->>'areaObjectiveId' is null;
notify pgrst,'reload schema';
commit;
