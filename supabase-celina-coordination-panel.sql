begin;

select set_config('request.jwt.claim.sub',(select user_id::text from public.profiles where employee_number='003' and active),true);

-- Quita a Celina de la rotación semanal y conserva los demás responsables.
update public.app_state st set value=(
  select jsonb_agg(case when coalesce(a->>'branch','Matriz')='Matriz' then
    a||jsonb_build_object('assignments',(select coalesce(jsonb_object_agg(weekday,
      coalesce((select string_agg(trim(person),' / ' order by position) from
        regexp_split_to_table(names,'/') with ordinality people(person,position)
        where lower(trim(person))<>lower(trim((select display_name from public.profiles where employee_number='010')))),'')
    ),'{}') from jsonb_each_text(a->'assignments') w(weekday,names)))
  else a end order by n)
  from jsonb_array_elements(st.value) with ordinality t(a,n)
),updated_at=now() where st.key='xoxo.cleaningRole';

-- Su puesto tiene su propio panel. Excluye rutinas operativas configuradas
-- por el antiguo puesto, incluso las compartidas o por nombre.
update public.app_state st set value=(
  select jsonb_agg(case when (a->'employeeIds' ? '010' or
    (coalesce(a->'employeeIds','[]')='[]' and a->'ownerRoles' ? 'JEFE_AREA'))
    and coalesce(a->>'id','') not like 'celina-coordinacion-%' then
    a||jsonb_build_object('excludeEmployeeIds',(select coalesce(jsonb_agg(distinct e),'[]')
      from jsonb_array_elements(coalesce(a->'excludeEmployeeIds','[]')||'["010"]'::jsonb) e))
  else a end order by n)
  from jsonb_array_elements(st.value) with ordinality t(a,n)
),updated_at=now() where st.key='xoxo.activitySchedules';

do $change$
declare
  definition text:=pg_get_functiondef('public.matriz_cleaning_eligible(date,text,text)'::regprocedure);
  old_filter text:='where p.active and person->>''id''';
  new_filter text:='where p.active and p.employee_number<>''010'' and person->>''id''';
begin
  if position(new_filter in definition)=0 then
    if position(old_filter in definition)=0 then raise exception 'No se encontró el filtro de elegibilidad del rol de aseos.'; end if;
    execute replace(definition,old_filter,new_filter);
  end if;
end $change$;

update public.matriz_cleaning_rosters r set slots=(
  select jsonb_agg(case when slot->>'person'='010'
    then slot||jsonb_build_object('person',null,'reason','Celina coordina el aseo. Pendiente de asignar personal de ejecución.')
    else slot end order by n)
  from jsonb_array_elements(r.slots) with ordinality d(slot,n)
) where r.day>=date '2026-12-08' and exists(select 1 from jsonb_array_elements(r.slots) slot where slot->>'person'='010');

create or replace function public.celina_operational_plan_scope()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.employee_number='010' and new.day>=date '2026-12-08' then
    select coalesce(jsonb_agg(s order by n),'[]') into new.slots
    from jsonb_array_elements(new.slots) with ordinality t(s,n)
    where s->>'itemId' like 'celina-coordinacion-%';
  end if;
  return new;
end $$;
revoke all on function public.celina_operational_plan_scope() from public,anon,authenticated;
drop trigger if exists zz_celina_operational_plan_scope on public.operation_day_plans;
create trigger zz_celina_operational_plan_scope before insert on public.operation_day_plans
for each row execute function public.celina_operational_plan_scope();

-- Retira obligaciones pendientes de planes ya capturados, aun si todavía
-- estaban guardados bajo la sucursal anterior. Conserva lo terminado.
update public.operation_day_plans p set slots=(
  select coalesce(jsonb_agg(s order by n),'[]')
  from jsonb_array_elements(p.slots) with ordinality t(s,n)
  where s->>'itemId' like 'celina-coordinacion-%' or exists (
    select 1 from public.activity_run_records r where r.employee_number=p.employee_number and r.record_date=p.day
    and (r.payload->>'itemType')||'-'||(r.payload->>'itemId')=s->>'key'
    and nullif(r.payload->>'completedAt','') is not null
  )
) where p.employee_number='010' and p.day>=date '2026-12-08';

notify pgrst,'reload schema';
commit;
