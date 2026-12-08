import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const db = new PGlite();
await db.exec(`
 create role anon;
 create role authenticated;
 create table profiles(employee_number text,display_name text,active boolean,branch text,role text);
 insert into profiles values ('003','Dirección',true,'Matriz','GERENTE_GENERAL'),('010','Celina',true,'Matriz','JEFE_AREA'),('008','Sabina',true,'Matriz','JEFE_AREA');
 create function current_profile() returns profiles language sql stable security definer as $$select * from profiles where employee_number=current_setting('test.employee',true)$$;
 create function is_matriz_area_lead() returns boolean language sql as $$select (current_profile()).employee_number='010'$$;
 create function work_branch(text,date) returns text language sql as $$select 'Matriz'::text$$;
 create function staff_week_items(text,date,date,timestamp) returns jsonb language sql as $$
  select '[{"key":"task:finished","title":"Entrega","source":"Tarea","completed":true,"due":true},
    {"key":"task:pending","title":"Tarea pendiente","source":"Tarea","completed":false,"due":true}]'::jsonb
 $$;
 create table daily_task_records(record_id text,employee_number text,payload jsonb);
 insert into daily_task_records values ('finished','008','{"validatedById":"010","qualityScore":8}');
 create table matriz_order_records(record_id text primary key, employee_number text, branch text,record_date date,payload jsonb);
 create table matriz_order_roster(area_id text,area_name text,lead_id text,lead_name text);
 insert into matriz_order_roster values ('electricidad','Electricidad','008','Sabina');
 insert into matriz_order_records values ('order','008','Matriz',(now() at time zone 'America/Mexico_City')::date,'{"step":3,"status":"Completada","reference":"999","areaId":"electricidad","area":"Electricidad"}');
`);
await db.exec(await fs.readFile('supabase-matriz-field-supervision.sql','utf8'));
const day = "(now() at time zone 'America/Mexico_City')::date";
await db.exec("set role authenticated; set test.employee='008'");
await assert.rejects(db.query(`select matriz_field_review_save('008',${day},'fisico:playera',10,'Playera presentable')`), /corresponde a Celina/);
await assert.rejects(db.query(`select matriz_field_review_context('010',${day})`), /Sin permiso/);
await db.exec("set test.employee='010'");
await assert.rejects(db.query(`select matriz_field_review_save('008',${day},'task:pending',10,'Prueba pendiente')`), /actividad terminada/);
await db.query(`select matriz_field_review_save('008',${day},'fisico:playera',0,'No presentó la playera')`);
await db.exec("set test.employee='008'");
const result = await db.query(`select matriz_field_review_context('008',${day}) as context`);
assert.equal(result.rows[0].context.reviews['fisico:playera'].score,0);
assert.equal(result.rows[0].context.items[0].existingScore,8);
await db.exec("set test.employee='010'");
const date = (await db.query(`select (${day})::text as day`)).rows[0].day;
const proposal = {supplier:'Proveedor A',contact:'Contacto A',details:'10 unidades',reason:'Pedido de área',requestAt:date+'T11:00',deliveryDate:date};
await db.query("select matriz_order_coordination_save('order',0,$1::jsonb)", [JSON.stringify(proposal)]);
await assert.rejects(db.query("select matriz_order_coordination_save('order',0,$1::jsonb)", [JSON.stringify(proposal)]),/pedido cambió/);
await db.query("select matriz_order_coordination_save('order',1,$1::jsonb)", [JSON.stringify({...proposal,details:'12 unidades'})]);
await db.exec("set test.employee='003'");
const orders = await db.query(`select matriz_order_coordination_context(${day},${day}) as context`);
assert.equal(orders.rows[0].context.orders[0].revision,2);
assert.equal(orders.rows[0].context.orders[0].history[0].details,'10 unidades');
await db.close();
console.log('Calificación de Celina, privacidad individual y revisiones de pedidos verificadas.');
