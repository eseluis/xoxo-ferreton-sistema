import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('test.actor',true),'')::uuid
  $$;
  create table profiles(employee_number text, user_id uuid, branch text, role text, active boolean);
  insert into profiles select id,(lpad(id,8,'0')||'-0000-0000-0000-000000000000')::uuid,'Matriz',role,true
    from (values ('003','GERENTE_GENERAL'),('006','JEFE_AREA'),('007','CAJERO'),('008','JEFE_AREA'),('010','JEFE_AREA'),('015','JEFE_AREA'),('016','JEFE_AREA'),('020','GERENTE_TIENDA')) p(id,role);
`);
await db.exec(`
  create function current_profile() returns profiles language sql stable security definer as $$ select * from profiles where user_id=auth.uid() $$;
  create function work_branch(text,date) returns text language sql as $$ select 'Matriz'::text $$;
  create table app_state(key text primary key,value jsonb,updated_at timestamptz);
  insert into app_state values ('xoxo.collaborators','[{"id":"010","branch":"Matriz","role":"JEFE_AREA"},{"id":"020","branch":"Matriz","role":"GERENTE_TIENDA"},{"id":"008","branch":"Matriz","role":"JEFE_AREA"}]',now());
  create table daily_task_records(record_id text primary key,employee_number text,branch text,record_date date,payload jsonb,updated_by uuid);
  alter table daily_task_records enable row level security;
  grant select,insert,update on daily_task_records to authenticated;
  grant usage on schema auth to authenticated;
`);
for (const file of ['supabase-matriz-area-supervision.sql','tareas-matriz-2026-12-08.sql','tareas-matriz-2026-12-08.sql']) {
  await db.exec(await fs.readFile(file,'utf8'));
}
assert.equal((await db.query('select count(*)::int n from daily_task_records')).rows[0].n,10);
assert.equal((await db.query("select value->0->>'supervisorId' as manager, value->2->>'supervisorId' as lead from app_state")).rows[0].manager,'020');
await db.exec("set test.actor='00000010-0000-0000-0000-000000000000'; set role authenticated;");
const task = "record_id='matriz-2026-12-08-electricidad-focos'";
assert.equal((await db.query('select count(*)::int n from daily_task_records')).rows[0].n,10);
await db.exec("update daily_task_records set updated_by=auth.uid(),payload=payload || '{\"supervisorComment\":\"Revisado\"}' where " + task);
await assert.rejects(db.exec("update daily_task_records set updated_by=auth.uid(),payload=payload || '{\"title\":\"Alterado\"}' where " + task), /puede registrar la revisión/);
await db.close();
console.log('Carga de diez tareas, reaplicación, jerarquía y permisos de revisión verificados.');
