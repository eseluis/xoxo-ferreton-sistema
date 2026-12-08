-- Carga única. Los IDs estables conservan los avances en una reaplicación.
begin;
do $$
declare
  activity_day constant date := date '2026-12-08';
  manager_id text;
  manager_user uuid;
  item record;
  task_id text;
  assignment jsonb;
begin
  select employee_number,user_id into manager_id,manager_user from public.profiles
  where active and (employee_number='003' or (branch='Matriz' and role='GERENTE_TIENDA'))
  order by (role='GERENTE_TIENDA') desc,employee_number limit 1;
  if manager_user is null then raise exception 'No hay un gerente activo para registrar la carga.'; end if;

  for item in select * from (values
    ('006','herramientas-vitrina','Herramientas · limpiar y reacomodar vitrina de máquinas','10:00','10:30',
      'Fotografía la vitrina completa antes de mover mercancía. Retira polvo de repisas, cristales y superficies. Agrupa las máquinas por tipo, colócalas firmes y deja sus etiquetas visibles. Fotografía la vitrina terminada y registra huecos o daños.'),
    ('006','herramientas-zona','Herramientas · limpiar la zona de tanques de gas y máquinas','10:30','11:00',
      'Fotografía la zona al iniciar. Limpia pisos, repisas y superficies accesibles alrededor de tanques y máquinas. Retira residuos y objetos que obstruyan el paso. Mantén los tanques asegurados en su lugar; reporta cualquier anomalía de inmediato. Fotografía el resultado.'),
    ('008','electricidad-extensiones','Electricidad · reacomodar las extensiones','10:00','10:30',
      'Toma una foto inicial. Separa por longitud, tipo y capacidad según la etiqueta. Coloca cada modelo en su espacio, deja etiquetas y precios visibles, y separa piezas dañadas para revisión. Fotografía el exhibidor ordenado.'),
    ('008','electricidad-focos','Electricidad · limpiar y reacomodar el área de focos','10:30','11:00',
      'Fotografía el área al iniciar. Limpia exhibidores y repisas, agrupa focos por tipo de base, tecnología y potencia, y revisa la correspondencia con etiquetas y precios. Registra empaques dañados o espacios sin existencias y fotografía el resultado.'),
    ('008','electricidad-faltantes','Electricidad · entregar lista de faltantes','11:00','11:30',
      'Revisa extensiones, focos y espacios vacíos del área. Contrasta piso y almacén con el inventario disponible. Entrega a Celina una lista con código o descripción, cantidad faltante y acción solicitada. Registra a quién y cuándo se entregó. Adjunta evidencia inicial de la revisión y foto del listado final.'),
    ('016','electrodomesticos-exhibicion','Electrodomésticos · limpiar y rellenar estufas y ollas de presión','10:00','10:30',
      'Fotografía ambos espacios al iniciar. Limpia superficies y repisas. Repón modelos disponibles, deja visibles precios y etiquetas y verifica que todo quede firme. Anota por modelo los huecos que no se pudieron surtir. Fotografía la exhibición final.'),
    ('016','electrodomesticos-etiquetas','Electrodomésticos · terminar etiquetas de los cajones','10:30','11:00',
      'Toma una foto inicial de los cajones sin etiqueta. Verifica el contenido de cada cajón, coloca una etiqueta legible con la descripción correspondiente y revisa que coincida con el material. Reporta cuántos cajones quedaron identificados y fotografía el resultado.'),
    ('015','plomeria-mezcladoras','Plomería · reacomodar la vitrina de mezcladoras','10:00','10:30',
      'Fotografía la vitrina antes de intervenir. Ordena las mezcladoras por uso y tipo, deja cada pieza firme y verifica que precio y descripción correspondan al modelo. Registra huecos o piezas dañadas. Fotografía el resultado.'),
    ('015','plomeria-vitrina','Plomería · limpiar y reacomodar la vitrina azul de entrada','10:30','11:00',
      'Toma una foto inicial. Retira polvo y residuos de vidrios y repisas, agrupa los productos por familia, gira etiquetas hacia el frente y retira objetos ajenos a la exhibición. Fotografía la vitrina limpia y ordenada.'),
    ('015','plomeria-piso','Plomería · despejar el piso y ubicar cada material','11:00','11:30',
      'Fotografía las zonas obstruidas. Clasifica el material del piso y devuélvelo a su almacenamiento o exhibición. Identifica lo que aún no tiene ubicación y avisa a Celina. Deja pasillos y accesos libres y toma una foto final.')
  ) a(employee_id,slug,title,starts,ends,instructions) loop
    task_id := 'matriz-'||activity_day||'-'||item.slug;
    if exists(select 1 from public.daily_task_records where record_id=task_id) then continue; end if;
    if not exists(select 1 from public.profiles p where p.employee_number=item.employee_id and p.active)
      or public.work_branch(item.employee_id,activity_day) is distinct from 'Matriz' then
      raise exception 'Verifica que el responsable % esté activo y asignado a Matriz el %.',item.employee_id,activity_day;
    end if;

    assignment := jsonb_build_object(
      'id',task_id,'employeeId',item.employee_id,'assignedById',manager_id,
      'assignedAt',now(),'branch','Matriz','date',activity_day,'title',item.title,
      'start',item.starts,'end',item.ends,'priority','Alta','status','Pendiente',
      'areaAssignment',true,'requiresPhoto',true,'affectsEvaluation',true,
      'currentStep','Asignada','approvalStatus','No requerida',
      'notes',item.instructions||E'\n\nEntrega obligatoria el 8 de diciembre, antes de salir. Adjunta ambas fotos y registra el resultado. Si surge un impedimento, reporta a Celina ese mismo día qué quedó pendiente, por qué y cuál será la próxima acción. Atiende al cliente primero y retoma al terminar.'
    );
    insert into public.daily_task_records(record_id,employee_number,branch,record_date,payload,updated_by)
    values(task_id,item.employee_id,'Matriz',activity_day,assignment,manager_user)
    on conflict(record_id) do nothing;
  end loop;
end $$;
commit;
