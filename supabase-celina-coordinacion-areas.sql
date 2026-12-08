begin;

select set_config('request.jwt.claim.sub',(select user_id::text from public.profiles where employee_number='003' and active),true);
update public.app_state st set value=(
  select jsonb_agg(case
    when a->>'id'='exhibicion-manana-celina' then
      a||jsonb_build_object('name','Electrodomésticos · rellenar exhibición','employeeIds','["016"]'::jsonb,'activeFrom','2026-12-09')
    when a->>'id'=any(array['acomodo-mercancia','cierre-area','exhibicion-manana-general','exhibicion-tarde-general',
      'matriz-aprendizaje-productos','matriz-jefes-cierre-a','matriz-jefes-operacion-diaria','matriz-operacion-programada',
      'matriz-turno1-cierre','matriz-turno1-exhibicion','matriz-invewin-configuracion']) then
      a||jsonb_build_object('excludeEmployeeIds',(select coalesce(jsonb_agg(distinct e),'[]')
        from jsonb_array_elements(coalesce(a->'excludeEmployeeIds','[]')||case when a->>'id'='exhibicion-manana-general'
          then '["010","016"]'::jsonb else '["010"]'::jsonb end) e))
    else a end order by n)
  from jsonb_array_elements(st.value) with ordinality t(a,n)
),updated_at=now() where st.key='xoxo.activitySchedules';

do $change$
declare
  definition text:=pg_get_functiondef('public.area_handover_reconcile()'::regprocedure);
  old_filter text:='where active and role=''JEFE_AREA'' loop';
  new_filter text:='where active and role=''JEFE_AREA'' and (employee_number<>''010'' or day<date ''2026-12-08'') loop';
begin
  if position(new_filter in definition)=0 then
    if position(old_filter in definition)=0 then raise exception 'No se encontró el filtro vigente de la entrega de área.'; end if;
    execute replace(definition,old_filter,new_filter);
  end if;
end $change$;

-- Los planes ya capturados pueden tener la sucursal anterior de Celina.
-- Retira sólo las actividades operativas identificadas y sin concluir.
update public.operation_day_plans p set slots=(
  select coalesce(jsonb_agg(s order by n),'[]')
  from jsonb_array_elements(p.slots) with ordinality t(s,n)
  where not (
    s->>'itemId'=any(array['acomodo-mercancia','cierre-area','exhibicion-manana-general','exhibicion-manana-celina',
      'exhibicion-tarde-general','matriz-aprendizaje-productos','matriz-jefes-cierre-a','matriz-jefes-operacion-diaria',
      'matriz-operacion-programada','matriz-turno1-cierre','matriz-turno1-exhibicion','matriz-invewin-configuracion'])
    and not exists(select 1 from public.activity_run_records r where r.employee_number=p.employee_number and r.record_date=p.day
      and (r.payload->>'itemType')||'-'||(r.payload->>'itemId')=s->>'key' and nullif(r.payload->>'completedAt','') is not null)
  )
) where p.employee_number='010' and p.day>=date '2026-12-08';

update public.daily_task_records set
  payload=payload||jsonb_build_object('removedAt',now(),'removalNote','La entrega operativa de Electrodomésticos corresponde al jefe del área.'),
  updated_at=now(),updated_by=auth.uid()
where employee_number='010' and record_date>=date '2026-12-08' and record_id like 'area-handover-%'
  and coalesce(payload->>'status','')<>'Completada' and nullif(payload->>'completedAt','') is null and payload->>'removedAt' is null;

create or replace function public.invewin_eligible(person text,day date)
returns boolean language sql stable security definer set search_path=public as $$
  select (person<>'010' or day<date '2026-12-08') and exists (
    select 1 from public.profiles where employee_number=person and active and role='JEFE_AREA' and public.work_branch(person,day)='Matriz'
  ) and not public.staff_is_rest(person,day);
$$;
notify pgrst,'reload schema';
commit;
