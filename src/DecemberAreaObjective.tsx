import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./cloudStore";
import { canViewAll, isAreaLead, type DailyTask, type Employee } from "./data";

export const DECEMBER_DEADLINE = "2026-12-29";
export const DECEMBER_OBJECTIVE = "matriz-diciembre-2026";
const areas = ["Herramientas", "Electricidad", "Electrodomésticos", "Plomería", "Tornillería y misceláneos"] as const;

type AreaResult = {
  area: string;
  ordered: boolean;
  clean: boolean;
  stocked: boolean;
  renewed: boolean;
  displayed: number | null;
  labeled: number | null;
  evidence: string;
};
type Objective = {
  report: AreaResult[] | null;
  summary: string | null;
  submitted_at: string | null;
  submitted_day: string | null;
  score: number | null;
  evaluation: string | null;
};

const blankReport = () => areas.map(area => ({
  area, ordered: false, clean: false, stocked: false, renewed: false, displayed: null, labeled: null, evidence: "",
}));

export function AreaLeadershipProfile() {
  return <article className="wide panelCard">
    <h2>Mi puesto · Jefa de Áreas de Matriz</h2>
    <p><strong>Reporta directamente a Luis Ángel Pérez (003).</strong></p>
    <p><strong>Misión.</strong> Coordinar todas las áreas de Matriz, convertir los objetivos de Dirección en actividades para sus responsables y verificar su ejecución. Daniel tiene a cargo la operación diaria de Electrodomésticos.</p>
    <h3>Obligaciones</h3>
    <ul>
      <li>Recorrer todas las áreas, detectar pendientes y preparar un plan con responsables, fechas y evidencias.</li>
      <li>Asignar actividades a los jefes de área y acordar con ellos qué apoyo necesitan de sus auxiliares.</li>
      <li>Publicar a las 17:00 el rol de aseos del día siguiente y preparar la semana si conviene. Asignar cobertura con los aseos y horarios establecidos, revisar resultados y reportar a 003 las faltas de cobertura. La ejecución corresponde al personal asignado.</li>
      <li>Revisar físicamente aseos terminados, playeras y herramientas de cada colaborador. Observar la atención al público y registrar calificaciones y comentarios en el checklist.</li>
      <li>En Invewin, revisar cada jornada una zona distinta de cada área y dar seguimiento a los jefes hasta que terminen la verificación de sus productos.</li>
      <li>Recabar los pedidos de todas las áreas, coordinar proveedor, contacto y plazos, y registrar modificaciones para autorización de Gerencia.</li>
      <li>Revisar reportes y fotos cada jornada, calificar la calidad, pedir correcciones y dar seguimiento a lo que no se terminó.</li>
      <li>Dar seguimiento a faltantes y etiquetas. Escalar a 003 los impedimentos que requieran presupuesto, personal o decisiones fuera de Matriz.</li>
      <li>Entregar a 003 el reporte del objetivo con resultados medibles, evidencias, pendientes y motivos.</li>
    </ul>
    <h3>Decisiones dentro de su puesto</h3>
    <p>Puede fijar prioridades operativas, distribuir y ajustar actividades por área, coordinar apoyos con los jefes de área, reorganizar exhibiciones con el material disponible y pedir que se corrija un trabajo.</p>
    <p>Compras y gastos, cambios de precios, horarios o sucursal, contrataciones, sanciones y cambios de políticas requieren autorización de 003 o Dirección.</p>
  </article>;
}

export function DecemberAreaObjective({ user, tasks }: { user: Employee; tasks: DailyTask[] }) {
  const lead = isAreaLead(user);
  const canRead = lead || (canViewAll(user) && ["001", "002", "003"].includes(user.id));
  const [objective, setObjective] = useState<Objective>();
  const [rows, setRows] = useState<AreaResult[]>(blankReport);
  const [summary, setSummary] = useState("");
  const [score, setScore] = useState("");
  const [evaluation, setEvaluation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!canRead || !supabase) return;
    let active = true;
    void supabase.rpc("matriz_december_objective_context").then(({data, error}) => {
      if (!active) return;
      setError(error?.message ?? "");
      if (error) return;
      const record = data as Objective;
      setObjective(record);
      setRows(record.report ?? blankReport());
      setSummary(record.summary ?? "");
      setScore(record.score?.toString() ?? "");
      setEvaluation(record.evaluation ?? "");
    });
    return () => { active = false; };
  }, [canRead, refresh, user.id]);

  if (!canRead) return null;
  const related = tasks.filter(task => task.areaObjectiveId === DECEMBER_OBJECTIVE);
  const displayed = rows.reduce((total, row) => total + (row.displayed ?? 0), 0);
  const labeled = rows.reduce((total, row) => total + (row.labeled ?? 0), 0);
  const percentage = displayed > 0 ? Math.floor((1000 * labeled) / displayed) / 10 : 0;
  const met = rows.every(row => row.ordered && row.clean && row.stocked && row.renewed) && 5 * labeled >= 4 * displayed && displayed > 0;
  const readOnly = !lead || objective?.score != null;
  const update = (area: string, patch: Partial<AreaResult>) =>
    setRows(previous => previous.map(row => row.area === area ? { ...row, ...patch } : row));

  const send = async (event: FormEvent, reviewing: boolean) => {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const { data, error } = reviewing
      ? await supabase.rpc("matriz_december_objective_evaluate", { grade: Number(score), comments: evaluation })
      : await supabase.rpc("matriz_december_objective_submit", { area_results: rows, report_summary: summary });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setObjective(data as Objective);
    setMessage(reviewing ? "Evaluación guardada." : "Reporte entregado a 003.");
  };

  return <article className="wide panelCard">
    <h2>Objetivo de diciembre · Renovar Matriz</h2>
    <p>El <strong>29 de diciembre de 2026</strong> todas las áreas deben estar ordenadas, limpias y surtidas, con exhibiciones renovadas y al menos <strong>80 % de los productos en exhibición etiquetados</strong>. Celina entrega el reporte y 003 evalúa el cumplimiento.</p>
    <p><strong>Plan de Celina.</strong> Desde Tareas, asigna a cada jefe de área las actividades que propongas para cumplir el objetivo. Indica el resultado esperado y la evidencia. Cada jefe distribuye el apoyo entre sus auxiliares.</p>
    <p>{related.length} actividades vinculadas · {related.filter(task => task.status === "Completada").length} terminadas.</p>
    {error && <p role="alert">{error} <button type="button" className="ghost compact" onClick={() => setRefresh(value => value + 1)}>Recargar reporte</button></p>}
    {message && <p role="status">{message}</p>}
    {objective && <details>
      <summary>{objective.submitted_at ? "Consultar reporte de cumplimiento" : "Reporte de cumplimiento"}</summary>
      {objective.submitted_day && <p>Entregado el {objective.submitted_day}{objective.submitted_day > DECEMBER_DEADLINE ? " · fuera de plazo" : ""} · {objective.score == null ? "Evaluación pendiente" : `Evaluación de 003 · ${objective.score}/10`}</p>}
      {(lead || objective.report) && <form className="form" noValidate onSubmit={event => void send(event, false)}>
        <fieldset disabled={readOnly || busy}>
          <legend>Resultados por área</legend>
          {rows.map(row => <details key={row.area}>
            <summary>{row.area}</summary>
            <div className="form">
              {([["ordered", "Ordenada"], ["clean", "Limpia"], ["stocked", "Surtida"], ["renewed", "Exhibición renovada"]] as const).map(([key, label]) =>
                <label key={key}><input type="checkbox" checked={row[key]} onChange={event => update(row.area, { [key]: event.target.checked })} /> {label}</label>
              )}
              <div className="moneyInputs">
                <label>Productos exhibidos<input type="number" min="1" max="1000000" step="1" required value={row.displayed ?? ""} onChange={event => update(row.area, { displayed: event.target.value ? Number(event.target.value) : null })} /></label>
                <label>Exhibidos con etiqueta<input type="number" min="0" max={row.displayed ?? 1000000} step="1" required value={row.labeled ?? ""} onChange={event => update(row.area, { labeled: event.target.value ? Number(event.target.value) : null })} /></label>
              </div>
              <label>Evidencias y motivos de pendientes<textarea required minLength={10} maxLength={2000} value={row.evidence} onChange={event => update(row.area, { evidence: event.target.value })} placeholder="Identifica tareas o fotos y explica qué quedó pendiente." /></label>
            </div>
          </details>)}
          <label>Resumen para 003<textarea required minLength={10} maxLength={4000} value={summary} onChange={event => setSummary(event.target.value)} /></label>
        </fieldset>
        <p>{labeled} de {displayed} productos etiquetados · {percentage.toLocaleString("es-MX", { maximumFractionDigits: 1 })} %. {met ? "Cumple las metas registradas." : "Hay metas pendientes según lo registrado."}</p>
        {!readOnly && <button className="primary" disabled={busy}>{objective.submitted_at ? "Actualizar reporte" : "Entregar reporte a 003"}</button>}
      </form>}
      {!lead && !objective.report && <p>Celina aún no entrega el reporte.</p>}
      {objective.report && (user.id === "003" ? <form className="form" onSubmit={event => void send(event, true)}>
        <h3>Evaluación de 003</h3>
        <label>Calificación sobre 10<input type="number" min="0" max="10" step="1" required value={score} onChange={event => setScore(event.target.value)} /></label>
        <label>Evaluación del resultado y evidencias<textarea required minLength={10} maxLength={4000} value={evaluation} onChange={event => setEvaluation(event.target.value)} /></label>
        <button className="primary" disabled={busy}>Guardar evaluación</button>
      </form> : objective.evaluation && <p><strong>Evaluación de 003.</strong> {objective.evaluation}</p>)}
    </details>}
  </article>;
}
