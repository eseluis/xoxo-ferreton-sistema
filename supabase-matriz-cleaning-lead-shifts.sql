begin;

create or replace function public.matriz_cleaning_roster_choices(target_day date, starts text, ends text)
returns table(id text, name text, start_time text, end_time text)
language sql stable security definer set search_path=public as $$
  with regular as (
    select e.id,e.name,starts as start_time,ends as end_time
    from public.matriz_cleaning_eligible(target_day,starts,ends) e
  ), shifts as (
    select p.employee_number,coalesce(nullif(w.item->>'start',''),
      case when extract(dow from target_day)=0 then '09:00' end,sh.item->>'start')::time as opens,
      case when extract(dow from target_day)=0 then least('15:00',public.cleaning_exit_time(p.employee_number,target_day))
        else public.cleaning_exit_time(p.employee_number,target_day) end::time as closes
    from public.profiles p
    join public.app_state d on d.key='xoxo.collaborators'
    cross join lateral jsonb_array_elements(d.value) person
    left join lateral (
      select item from public.app_state s cross join lateral jsonb_array_elements(s.value) item
      where s.key='xoxo.shiftConfigs' and item->>'key'=person->>'shift' limit 1
    ) sh on true
    left join lateral (
      select item from public.app_state s cross join lateral jsonb_array_elements(s.value) item
      where s.key='xoxo.workLocations' and item->>'employeeId'=p.employee_number and item->>'date'=target_day::text limit 1
    ) w on true
    where p.active and p.role='JEFE_AREA' and p.branch='Matriz' and p.employee_number<>'010'
      and person->>'id'=p.employee_number
      and not exists(select 1 from regular r where r.id=p.employee_number)
  ), adjusted as (
    select employee_number,
      case when starts::time<opens then opens else closes-(ends::time-starts::time) end as begins
    from shifts where starts::time<opens or ends::time>closes
  )
  select * from regular
  union all
  select e.id,e.name,to_char(date '2000-01-01'+a.begins,'HH24:MI'),to_char(date '2000-01-01'+a.begins+(ends::time-starts::time),'HH24:MI')
  from adjusted a
  cross join lateral public.matriz_cleaning_eligible(target_day,to_char(date '2000-01-01'+a.begins,'HH24:MI'),
    to_char(date '2000-01-01'+a.begins+(ends::time-starts::time),'HH24:MI')) e
  where e.id=a.employee_number;
$$;

revoke all on function public.matriz_cleaning_roster_choices(date,text,text) from public,anon,authenticated;

do $migration$
declare
  context_sql text:=pg_get_functiondef('public.matriz_cleaning_roster_context(date)'::regprocedure);
  publish_sql text:=pg_get_functiondef('public.matriz_cleaning_roster_publish(date,jsonb)'::regprocedure);
  old_check text:=$old$    if person is not null and not exists(select 1 from public.matriz_cleaning_eligible(target_day,slot->>'start',slot->>'end') e where e.id=person) then
      raise exception 'El responsable de % no está disponible en el horario establecido.',slot->>'activity';
    end if;$old$;
  compact_check text;
  new_check text:=$new$    if person is not null then
      select jsonb_set(jsonb_set(slot,'{start}',to_jsonb(e.start_time)),'{end}',to_jsonb(e.end_time))
        into slot
      from public.matriz_cleaning_roster_choices(target_day,slot->>'start',slot->>'end') e where e.id=person;
      if not found then
        raise exception 'El responsable de % no está disponible en el horario establecido.',chosen_activity;
      end if;
    end if;$new$;
begin
  if position('public.matriz_cleaning_roster_choices(' in context_sql)=0 then
    if position('public.matriz_cleaning_eligible(' in context_sql)=0 then
      raise exception 'No se encontró la consulta de disponibilidad del rol.';
    end if;
    execute replace(replace(context_sql,'public.matriz_cleaning_eligible(','public.matriz_cleaning_roster_choices('),
      'jsonb_agg(to_jsonb(e))','jsonb_agg(to_jsonb(e) order by e.name,e.id)');
  end if;
  if position('public.matriz_cleaning_roster_choices(' in publish_sql)=0 then
    compact_check:=trim(regexp_replace(old_check,'[[:space:]]+',' ','g'));
    if position(old_check in publish_sql)=0 then old_check:=compact_check; end if;
    if position(old_check in publish_sql)=0 then
      raise exception 'No se encontró la validación de disponibilidad del rol.';
    end if;
    execute replace(replace(replace(publish_sql,old_check,new_check),
      'person text;','person text;'||chr(10)||'  chosen_activity text;'),
      'chosen:=assignments->(slot->>''activity'');',
      '    chosen_activity:=slot->>''activity'';'||chr(10)||'    chosen:=assignments->chosen_activity;');
  end if;
end $migration$;

notify pgrst,'reload schema';
commit;
