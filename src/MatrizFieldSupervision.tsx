import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./cloudStore";
import { isAreaLead, type Employee } from "./data";

type Review = { score: number; comments: string; reviewedAt?: string };
type Item = { key: string; title: string; source: string; start?: string; end?: string; due: boolean; cleaning: boolean; completed: boolean; evidenceComplete: boolean; existingScore?: number; existingComments?: string };
type ReviewContext = { applicable: boolean; items: Item[]; reviews: Record<string, Review> };
const physical = [
  { key: "fisico:playera", title: "Playera y uniforme", criteria: "Color del rol, limpieza y estado de la playera presentada físicamente." },
  { key: "fisico:herramientas", title: "Herramientas de trabajo", criteria: "Presentación física, equipo requerido completo y condiciones de uso." },
  { key: "fisico:atencion", title: "Atención al público", criteria: "Registra una observación de atención real: saludo, prioridad, orientación y seguimiento al cliente." },
];
const localDate = (day: string, offset: number) => {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

function GradeForm({ title, criteria, review, editable, save }: {
  title: string; criteria: string; review?: Review; editable: boolean; save: (score: number, comments: string) => Promise<void>;
}) {
  const [grade, setGrade] = useState(review?.score.toString() ?? "");
  const [comments, setComments] = useState(review?.comments ?? "");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await save(Number(grade), comments);
      setMessage("Calificación guardada.");
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  };
  return <details>
    <summary>{title} · {review ? `${review.score}/10` : "Pendiente de revisión"}</summary>
    <p>{criteria}</p>
    {review && <p><strong>Observación de Celina.</strong> {review.comments}</p>}
    {editable && <form className="form" onSubmit={event => void submit(event)}>
      <label>Calificación de 0 a 10<input type="number" min="0" max="10" step="1" required value={grade} onChange={event => setGrade(event.target.value)} /></label>
      <label>Observación y corrección requerida<textarea required minLength={5} maxLength={2000} value={comments} onChange={event => setComments(event.target.value)} /></label>
      <button className="primary compact" disabled={busy}>Guardar calificación</button>
      {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    </form>}
  </details>;
}

export function MatrizFieldSupervision({ user, collaborators, today }: { user: Employee; collaborators: Employee[]; today: string }) {
  const lead = isAreaLead(user);
  const directors = ["001", "002", "003"].includes(user.id);
  const canSelect = lead || directors;
  const relevant = user.branch === "Matriz" || canSelect;
  const people = collaborators.filter(person => person.branch === "Matriz" && !["001","002","003"].includes(person.id) && person.id !== (lead ? user.id : ""));
  const [chosen, setChosen] = useState("");
  const [day, setDay] = useState(today);
  const [context, setContext] = useState<ReviewContext>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const person = canSelect ? chosen || people[0]?.id : user.id;

  useEffect(() => {
    if (!supabase || !relevant || !person || !day) return;
    let active = true;
    setContext(undefined);
    setError("");
    const read = async () => {
      const result = await supabase!.rpc("matriz_field_review_context", { person, review_day: day });
      if (!active) return;
      setError(result.error?.message ?? "");
      if (!result.error) setContext(result.data as ReviewContext);
    };
    void read();
    window.addEventListener("focus", read);
    return () => { active = false; window.removeEventListener("focus", read); };
  }, [relevant, person, day, refresh]);

  if (!relevant) return null;
  const items = context?.items ?? [];
  const reviews = context?.reviews ?? {};
  const gradeOf = (item: Item): Review | undefined =>
    reviews[item.key] ?? (item.existingScore == null ? undefined : { score: item.existingScore, comments: item.existingComments ?? "" });
  const grades = [...items.flatMap(item => gradeOf(item)?.score ?? []), ...physical.flatMap(item => reviews[item.key]?.score ?? [])];
  const due = items.filter(item => item.due);
  const tasks = due.filter(item => item.source === "Tarea");
  const activities = due.filter(item => (item.source === "Agenda" || item.source === "Actividad") && !item.cleaning);
  const obligations = due.filter(item => !tasks.includes(item) && !activities.includes(item));
  const completed = due.filter(item => item.completed).length;
  const percentage = (list: Item[]) => list.length ? `${Math.round((100 * list.filter(item => item.completed).length) / list.length)} % (${list.filter(item => item.completed).length}/${list.length})` : "Sin registros exigibles";
  const save = async (item: string, score: number, comments: string) => {
    if (!supabase || !person) throw new Error("No hay una sesión disponible.");
    const { data, error } = await supabase.rpc("matriz_field_review_save", { person, review_day: day, item, grade: score, observation: comments });
    if (error) throw new Error(error.message);
    setContext(previous => previous && ({ ...previous, reviews: { ...previous.reviews, [item]: data as Review } }));
  };

  return <article className="wide panelCard">
    <h2>{canSelect ? "Cumplimiento y revisión física · Matriz" : "Mi cumplimiento y calificaciones"}</h2>
    <div className="moneyInputs">
      {canSelect && <label>Colaborador<select value={person ?? ""} onChange={event => setChosen(event.target.value)}>{people.map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
      <label>Jornada<input type="date" min={localDate(today, -45)} max={today} value={day} onChange={event => setDay(event.target.value)} /></label>
    </div>
    {error && <p role="alert">{error} <button type="button" className="ghost compact" onClick={() => setRefresh(value => value + 1)}>Reintentar</button></p>}
    {context && !context.applicable && <p>Esta jornada corresponde a otra sucursal.</p>}
    {context?.applicable && <>
      <p><strong>Cumplimiento de la jornada.</strong> {due.length ? `${Math.round(100 * completed / due.length)} % · ${completed} de ${due.length} registros exigibles completados` : "Sin registros exigibles."}</p>
      <ul>
        <li>Actividades de agenda: {percentage(activities)}</li>
        <li>Tareas asignadas: {percentage(tasks)}</li>
        <li>Obligaciones operativas, incluido el aseo: {percentage(obligations)}</li>
        <li>Revisión presencial: {physical.filter(item => reviews[item.key]).length} de {physical.length} registradas</li>
      </ul>
      <p><strong>Calificación de Celina.</strong> {grades.length ? `${(grades.reduce((sum, score) => sum + score, 0) / grades.length).toFixed(1)}/10 · Promedio de ${grades.length} calificaciones` : "Pendiente de revisión."}</p>
      <p className="muted">El avance usa las actividades exigibles hasta ahora. La calificación usa sólo las evaluaciones registradas por Celina.</p>
      <h3>Checklist de revisión presencial</h3>
      {physical.map(item => <GradeForm key={`${person}-${day}-${item.key}`} title={item.title} criteria={item.criteria} review={reviews[item.key]} editable={lead} save={(score, comments) => save(item.key, score, comments)} />)}
      <details>
        <summary>Actividades, tareas y aseos de la jornada</summary>
        {items.map(item => {
          const review = gradeOf(item);
          const criteria = `${item.start && item.end ? `${item.start}–${item.end} · ` : ""}${item.completed ? "Terminada" : item.due ? "Pendiente exigible" : "Programada"}${item.completed && !item.evidenceComplete ? " · Evidencia pendiente" : ""}${item.cleaning && lead ? " · Verifica físicamente el área y contrasta las fotos antes y después." : ""}`;
          return <GradeForm key={`${person}-${day}-${item.key}`} title={item.title} criteria={criteria} review={review} editable={lead && item.completed && item.source !== "Uniforme y herramientas"} save={(score, comments) => save(item.key, score, comments)} />;
        })}
      </details>
    </>}
  </article>;
}

type Routing = { supplier: string; contact: string; requestAt: string; deliveryDate: string; details: string; reason: string };
type PriorRouting = Routing & { revision: number; savedAt: string };
type Order = { id: string; day: string; area: string; status: string; owner?: string; reference?: string; note?: string; approval?: string; routing?: Routing; revision?: number; history?: PriorRouting[] };
type OrderContext = { areas: string[]; orders: Order[] };

function OrderRoutingForm({ order, lead, refresh }: { order: Order; lead: boolean; refresh: () => void }) {
  const [draft, setDraft] = useState<Routing>(order.routing ?? { supplier: "", contact: "", requestAt: "", deliveryDate: "", details: order.note ?? "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const fields: { key: keyof Routing; title: string; type: string; max?: number }[] = [
    { key: "supplier", title: "Proveedor propuesto", type: "text", max: 180 },
    { key: "contact", title: "Contacto con quien solicitarlo", type: "text", max: 180 },
    { key: "requestAt", title: "Fecha y hora para solicitarlo", type: "datetime-local" },
    { key: "deliveryDate", title: "Fecha prevista de entrega", type: "date" },
  ];
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("matriz_order_coordination_save", { source_id: order.id, expected_revision: order.revision ?? 0, proposal: draft });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setMessage("Propuesta guardada para Gerencia.");
    refresh();
  };
  const noOrder = order.reference?.trim().toLowerCase() === "sin pedido";
  return <details>
    <summary>{order.area} · {order.day} · {noOrder ? "Sin pedido" : order.routing ? `Versión ${order.revision}` : order.status}</summary>
    <p>Responsable del área: {order.owner ?? "Pendiente"} · Folio: {order.reference || "Pendiente"}</p>
    {order.note && <p>{order.note}</p>}
    {order.routing && <p><strong>Propuesta actual.</strong> {order.routing.supplier} · {order.routing.contact} · Solicitar {order.routing.requestAt.replace("T", " ")} · Entrega {order.routing.deliveryDate}. {order.routing.details} Motivo: {order.routing.reason}</p>}
    <p>Autorización de Gerencia: {order.approval ?? "Pendiente"}.</p>
    {lead && !noOrder && order.status === "Completada" && order.approval !== "Completada" && <form className="form" onSubmit={event => void submit(event)}>
      <div className="moneyInputs">{fields.map(field => <label key={field.key}>{field.title}<input type={field.type} required maxLength={field.max} value={draft[field.key]} onChange={event => setDraft(previous => ({ ...previous, [field.key]: event.target.value }))} /></label>)}</div>
      <label>Productos y cantidades revisadas<textarea required minLength={5} maxLength={4000} value={draft.details} onChange={event => setDraft(previous => ({ ...previous, details: event.target.value }))} /></label>
      <label>Motivo de la propuesta o modificación<textarea required minLength={5} maxLength={1000} value={draft.reason} onChange={event => setDraft(previous => ({ ...previous, reason: event.target.value }))} /></label>
      <button className="primary compact" disabled={busy}>Guardar propuesta de pedido</button>
      {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
    </form>}
    {!!order.history?.length && <details><summary>Historial de modificaciones</summary><ul>{order.history.map(previous => <li key={previous.revision}>
      Versión {previous.revision} · {previous.supplier} · {previous.contact} · Solicitud {previous.requestAt.replace("T", " ")} · Entrega {previous.deliveryDate}. {previous.details} Motivo: {previous.reason}
    </li>)}</ul></details>}
  </details>;
}

export function MatrizOrderCoordination({ user, today }: { user: Employee; today: string }) {
  const lead = isAreaLead(user);
  const allowed = lead || ["001", "002", "003"].includes(user.id);
  const [from, setFrom] = useState(() => localDate(today, -6));
  const [to, setTo] = useState(today);
  const [context, setContext] = useState<OrderContext>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!allowed || !supabase || !from || !to) return;
    let active = true;
    void supabase.rpc("matriz_order_coordination_context", { from_day: from, to_day: to }).then(({data, error}) => {
      if (!active) return;
      setError(error?.message ?? "");
      setContext(error ? undefined : data as OrderContext);
    });
    return () => { active = false; };
  }, [allowed, from, to, revision]);
  if (!allowed) return null;
  const refresh = () => setRevision(value => value + 1);
  return <article className="wide panelCard">
    <h2>Consolidación de pedidos · Matriz</h2>
    <p>Celina recaba los pedidos de todas las áreas, acuerda proveedor, contacto y fechas, y registra cualquier cambio de productos o cantidades antes de la autorización de compra.</p>
    <div className="moneyInputs">
      <label>Desde<input type="date" max={to} min={localDate(today, -90)} value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label>Hasta<input type="date" min={from} max={today} value={to} onChange={event => setTo(event.target.value)} /></label>
      <button type="button" className="ghost compact" onClick={refresh}>Actualizar pedidos</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {context?.areas.map(area => {
      const orders = context.orders.filter(order => order.area === area);
      return <section key={area}><h3>{area}</h3>
        {orders.length ? orders.map(order => <OrderRoutingForm key={`${order.id}-${order.revision ?? 0}`} order={order} lead={lead} refresh={refresh} />) : <p>Sin pedido registrado en el periodo.</p>}
      </section>;
    })}
  </article>;
}
