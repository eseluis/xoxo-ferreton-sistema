begin;

-- Celina supervisa las áreas de Matriz. La identidad y el ámbito se
-- verifican contra el perfil autenticado, independientemente del cliente.
create or replace function public.is_matriz_area_lead()
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce((p.employee_number,p.branch,p.role::text,p.active)=('010','Matriz','JEFE_AREA',true),false)
  from public.current_profile() p;
$$;
revoke all on function public.is_matriz_area_lead() from public,anon;
grant execute on function public.is_matriz_area_lead() to authenticated;

create or replace function public.matriz_area_responsible(target text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles p where p.active and p.branch='Matriz'
    and p.employee_number=target and target<>'010' and p.role='JEFE_AREA');
$$;
revoke all on function public.matriz_area_responsible(text) from public,anon;
grant execute on function public.matriz_area_responsible(text) to authenticated;

drop policy if exists matriz_area_tasks_read on public.daily_task_records;
create policy matriz_area_tasks_read on public.daily_task_records for select to authenticated using (
  branch='Matriz' and public.is_matriz_area_lead() and public.matriz_area_responsible(employee_number)
);

drop policy if exists matriz_area_tasks_insert on public.daily_task_records;
create policy matriz_area_tasks_insert on public.daily_task_records for insert to authenticated with check (
  branch='Matriz' and public.is_matriz_area_lead() and public.matriz_area_responsible(employee_number)
  and updated_by=auth.uid() and employee_number=payload->>'employeeId'
  and payload->>'assignedById'='010' and payload->>'areaAssignment'='true'
);

drop policy if exists matriz_area_tasks_review on public.daily_task_records;
create policy matriz_area_tasks_review on public.daily_task_records for update to authenticated using (
  branch='Matriz' and public.is_matriz_area_lead() and public.matriz_area_responsible(employee_number)
) with check (
  branch='Matriz' and public.is_matriz_area_lead() and public.matriz_area_responsible(employee_number)
  and updated_by=auth.uid() and employee_number=payload->>'employeeId'
);

create or replace function public.matriz_area_task_guard()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  actor text := (public.current_profile()).employee_number;
  review_keys text[] := array['areaReviewedAt','supervisorComment','qualityScore','validatedAt','validatedById','approvalStatus'];
  day_now date := (now() at time zone 'America/Mexico_City')::date;
  daily_area boolean;
begin
  if tg_op='UPDATE' then
    if public.is_matriz_area_lead() and old.branch='Matriz' and public.matriz_area_responsible(old.employee_number)
      and old.payload->>'assignedById'<>'010' then
      if (new.employee_number,new.branch,new.record_date) is distinct from (old.employee_number,old.branch,old.record_date)
        or (new.payload - review_keys - 'branch') is distinct from (old.payload - review_keys - 'branch') then
        raise exception 'La jefa de áreas puede registrar la revisión y la calificación de esta actividad.';
      end if;
    end if;
    if new.payload->>'areaReviewedAt' is distinct from old.payload->>'areaReviewedAt'
      and (not coalesce(public.is_matriz_area_lead(),false) or new.employee_number=actor) then
      raise exception 'La revisión del checklist corresponde a la jefa de áreas.';
    end if;
    if old.payload->>'areaAssignment'='true' and new.payload->>'areaAssignment' is distinct from 'true' then
      raise exception 'La obligación de entrega diaria debe conservarse.';
    end if;
  end if;

  daily_area := new.payload->>'areaAssignment'='true' or
    (new.branch='Matriz' and new.record_date>=date '2026-12-08' and new.record_id like 'area-handover-%');
  if not coalesce(daily_area,false) then return new; end if;

  if new.payload->>'areaAssignment'='true' then
    if new.record_date::text is distinct from new.payload->>'date' or new.payload->>'requiresPhoto' is distinct from 'true' then
      raise exception 'La fecha de entrega y las fotos de antes y después son obligatorias.';
    end if;
  end if;
  if tg_op='UPDATE' and old.payload->>'status'='Completada' and new.payload->>'status'='Completada' then
    return new;
  end if;
  if actor=new.employee_number and new.payload->>'status' in ('Incidencia','Pausada')
     and coalesce(new.payload->>'pauseReason','') not in ('Cliente','Seguridad')
     and length(trim(coalesce(new.payload->>'incidentNote','')))<10 then
    raise exception 'Indica a Celina qué quedó pendiente y por qué.';
  end if;
  if new.payload->>'status'='Completada' then
    if day_now<>new.record_date or nullif(new.payload->>'startedAt','') is null then
      raise exception 'La tarea debe iniciarse y concluirse en la jornada asignada.';
    end if;
    if length(trim(coalesce(new.payload->>'deliveryNote','')))<10
       or coalesce(new.payload#>>'{beforeEvidenceCapture,dataUrl}','') !~ '^data:image/'
       or coalesce(new.payload#>>'{afterEvidenceCapture,dataUrl}','') !~ '^data:image/' then
      raise exception 'Registra el resultado y ambas fotos antes de entregar.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.matriz_area_task_guard() from public,anon,authenticated;
drop trigger if exists matriz_area_task_guard on public.daily_task_records;
create trigger matriz_area_task_guard before insert or update on public.daily_task_records
for each row execute function public.matriz_area_task_guard();

-- Usa el contexto de Gerencia para pasar la validación del directorio.
select set_config('request.jwt.claim.sub',(select user_id::text from public.profiles where employee_number='003' and active),true);

-- Actualiza el puesto y sus líneas de reporte en el directorio.
update public.app_state s set value=(
  select jsonb_agg(case
    when item->>'id'='010' then
      item || jsonb_build_object('roleLabel','Jefa de áreas','role','JEFE_AREA','branch','Matriz','area','Supervisión de áreas','supervisorId',
        coalesce((select manager->>'id' from jsonb_array_elements(s.value) manager
          where manager->>'branch'='Matriz' and manager->>'role'='GERENTE_TIENDA' and manager->>'id'<>'010' order by manager->>'id' limit 1),
          '003'))
    when item->>'branch'='Matriz' and item->>'role'='JEFE_AREA' then
      item || '{"supervisorId":"010"}'::jsonb
    else item end order by n)
  from jsonb_array_elements(s.value) with ordinality d(item,n)
),updated_at=now()
where s.key='xoxo.collaborators' and jsonb_typeof(s.value)='array'
  and exists(select 1 from jsonb_array_elements(s.value) item where item->>'id'='010');
notify pgrst,'reload schema';
commit;
