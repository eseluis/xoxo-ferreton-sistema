import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create table profiles(employee_number text, display_name text, active boolean, role text, branch text);
  insert into profiles values ('010','Celina',true,'JEFE_AREA','Matriz'),
    ('008','Sabina',true,'JEFE_AREA','Matriz'),('014','Zalma',true,'AUXILIAR','Matriz');
  create function current_profile() returns profiles language sql stable security definer as $$
    select * from profiles where employee_number=current_setting('test.employee',true)
  $$;
  create function is_matriz_area_lead() returns boolean language sql as $$ select (current_profile()).employee_number='010' $$;
  create function can_manage_all() returns boolean language sql as $$ select false $$;
  create function work_branch(text,date) returns text language sql as $$ select 'Matriz' $$;
  create function staff_is_rest(text,date) returns boolean language sql as $$ select $1='014' $$;
  create function cleaning_exit_time(text,date) returns text language sql as $$ select '19:00' $$;
  create table app_state(key text primary key,value jsonb);
  insert into app_state values ('xoxo.collaborators','[{"id":"010","shift":"A"},{"id":"008","shift":"A"},{"id":"014","shift":"A"}]'),
    ('xoxo.shiftConfigs','[{"key":"A","start":"08:00","lunchStart":"13:00","lunchEnd":"14:00"}]'),
    ('xoxo.cleaningRole','[{"branch":"Matriz","activity":"Piso","start":"10:00","end":"10:30","details":"Trapear"},{"branch":"Matriz","activity":"Mostrador","start":"10:15","end":"10:45","details":"Limpiar"}]');
  create table operation_day_plans(employee_number text, day date, branch text, slots jsonb);
`);
await db.exec(await fs.readFile('supabase-matriz-cleaning-roster.sql', 'utf8'));
const day = "(now() at time zone 'America/Mexico_City')::date+1";
await db.exec("set test.employee='008'; set role authenticated");
await assert.rejects(db.query(`select matriz_cleaning_roster_publish(${day},'{}')`), /autorización/);
await db.exec("set test.employee='010'");
const result = await db.query(`select matriz_cleaning_roster_context(${day}) context`);
assert.equal(result.rows[0].context.saved,null);
assert.deepEqual(result.rows[0].context.slots[0].eligible.map(person => person.id), ['010', '008']);
await assert.rejects(db.query(`select matriz_cleaning_roster_publish(${day},'{"Piso":{"person":"008"},"Mostrador":{"person":"008"}}')`), /simultáneos/);
await db.query(`select matriz_cleaning_roster_publish(${day},'{"Piso":{"person":"008"},"Mostrador":{"person":"010"}}')`);
await db.exec("reset role");
await db.query(`insert into operation_day_plans values('008',${day},'Matriz','[{"key":"Aseo-Mostrador","kind":"Aseo","itemId":"Mostrador"}]')`);
const plans = await db.query('select slots from operation_day_plans');
assert.equal(plans.rows[0].slots.length,1);
assert.equal(plans.rows[0].slots[0].key,'Aseo-Piso');
assert.equal(plans.rows[0].slots[0].start,'10:00');
assert.equal(plans.rows[0].slots[0].end,'10:30');
assert.equal(plans.rows[0].slots[0].slaMinutes,30);
await db.close();
console.log('Permisos, descanso, cruces, duración y captura del rol verificados.');
