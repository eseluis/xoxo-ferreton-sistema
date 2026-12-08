import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./cloudStore";
import { isAreaLead, type Employee } from "./data";

type Area = { id: string; name: string; chief: string; previousZone: string | null };
type Review = {
  day: string; area_id: string; area_name: string; chief_id: string; zone: string;
  result: "Verificada" | "Requiere corrección"; observation: string; due_day: string | null;
  chief_response: string | null; responded_at: string | null;
};
type Context = { today: string; day: string; areas: Area[]; rows: Review[] };
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function InvewinZoneSupervision({ user, location }: { user: Employee; location: string }) {
  const lead = isAreaLead(user);
  const supervises = lead || user.id === "003";
  const enabled = supervises || (user.role === "JEFE_AREA" && location === "Matriz");
  const today = todayKey();
  const [day, setDay] = useState(today);
  const [context, setContext] = useState<Context>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    if (!supabase || !enabled || !day) return;
    let live = true;
    const read = async () => {
      if (document.visibilityState === "hidden") return;
      const { data, error } = await supabase!.rpc("invewin_zone_supervision_context", { target_day: day });
      if (!live) return;
      setError(error?.message ?? "");
      if (!error) setContext(data as Context);
    };
    void read();
    window.addEventListener("focus", read);
    return () => { live = false; window.removeEventListener("focus", read); };
  }, [enabled, user.id, day, revision]);

  if (!enabled) return null;
  const visible = context?.day === day ? context : undefined;
  const todayRows = visible?.rows.filter(row => row.day === day) ?? [];
  const open = visible?.rows.filter(row => row.result === "Requiere corrección" && !row.responded_at) ?? [];
  const earlier = visible?.rows.filter(row => row.day < today && row.result === "Requiere corrección") ?? [];
  if (!supervises && !error && !visible?.rows.length) return null;

  return <article className="wide panelCard">
    <h2>{supervises ? "Invewin · Supervisión diaria por área" : "Invewin · Seguimiento de Celina"}</h2>
    {supervises && <>
      <p>Celina revisa físicamente una zona distinta de la última revisada en cada área. Contrasta código, descripción, precio y cantidad de venta con Invewin. Registra diferencias, asigna un plazo y pide al jefe que confirme la verificación. Cada jefe verifica y corrige sus productos en el sistema.</p>
      <label>Jornada<input type="date" max={today} value={day} onChange={event => setDay(event.target.value)} /></label>
      {visible && <p><strong>{todayRows.length} de {visible.areas.length} áreas revisadas.</strong> {open.length} seguimientos sin respuesta.</p>}
    </>}
    {error && <p role="alert">{error} <button type="button" className="ghost compact" onClick={refresh}>Reintentar</button></p>}
    {visible?.areas.map(area => <ZoneReview key={`${day}-${area.id}`} area={area} row={todayRows.find(row => row.area_id === area.id)} today={today} editable={lead && day === today} onSaved={refresh} />)}
    {supervises && day === today && earlier.length > 0 && <section>
      <h3>Seguimiento de jornadas anteriores</h3>
      <ul>{earlier.map(row => <li key={`${row.day}-${row.area_id}`}>
        {row.area_name} · {row.zone} · {row.observation} · Compromiso {row.due_day}{!row.responded_at && row.due_day && row.due_day < today ? " · Vencido" : ""}
        {row.chief_response && <p><strong>Respuesta del jefe.</strong> {row.chief_response}</p>}
      </li>)}</ul>
    </section>}
    {!supervises && visible?.rows.map(row => <ChiefResponse key={`${row.day}-${row.area_id}`} row={row} today={today} onSaved={refresh} />)}
  </article>;
}

function ZoneReview({ area, row, today, editable, onSaved }: { area: Area; row?: Review; today: string; editable: boolean; onSaved: () => void }) {
  const [zone, setZone] = useState(row?.zone ?? "");
  const [result, setResult] = useState<Review["result"]>(row?.result ?? "Verificada");
  const [notes, setNotes] = useState(row?.observation ?? "");
  const [deadline, setDeadline] = useState(row?.due_day ?? today);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const { error } = await supabase.rpc("invewin_zone_supervision_save", {
      target_area: area.id, zone_name: zone, finding: result, notes, deadline: result === "Requiere corrección" ? deadline : null,
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setMessage(result === "Requiere corrección" ? "Seguimiento visible para el jefe de área." : "Revisión guardada.");
    onSaved();
  };

  return <details>
    <summary>{area.name} · {row ? row.responded_at ? "Jefe respondió" : row.result : "Pendiente de revisar"}</summary>
    <p>Jefe de área: {area.chief}. {area.previousZone && `Última zona revisada: ${area.previousZone}.`}</p>
    {row && <p>{row.zone} · {row.observation}{row.due_day ? ` · Compromiso: ${row.due_day}` : ""}</p>}
    {row?.chief_response && <p><strong>Respuesta del jefe.</strong> {row.chief_response}</p>}
    {editable && !row?.responded_at && <form className="form" onSubmit={event => void submit(event)}>
      <label>Zona revisada<input required minLength={2} maxLength={160} value={zone} onChange={event => setZone(event.target.value)} placeholder="Anaquel 2 o muestrario de entrada" /></label>
      <label>Resultado<select value={result} onChange={event => setResult(event.target.value as Review["result"])}><option>Verificada</option><option>Requiere corrección</option></select></label>
      <label>Observación o corrección solicitada<textarea required minLength={10} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
      {result === "Requiere corrección" && <label>Fecha compromiso<input type="date" required min={today} value={deadline} onChange={event => setDeadline(event.target.value)} /></label>}
      <button className="primary compact" disabled={busy}>Guardar revisión</button>
    </form>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
  </details>;
}

function ChiefResponse({ row, today, onSaved }: { row: Review; today: string; onSaved: () => void }) {
  const [proof, setProof] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("invewin_zone_supervision_reply", {
      review_day: row.day, target_area: row.area_id, proof,
    });
    setBusy(false);
    if (error) setError(error.message);
    else onSaved();
  };
  return <section>
    <h3>{row.area_name} · {row.zone}</h3>
    <p>{row.observation}{row.due_day ? ` · Compromiso: ${row.due_day}` : ""}
      {row.due_day && row.due_day < today && !row.responded_at ? " · Vencido" : ""}</p>
    {row.chief_response && <p><strong>Respuesta registrada.</strong> {row.chief_response}</p>}
    {row.result === "Requiere corrección" && !row.responded_at && <form className="form" onSubmit={event => void submit(event)}>
      <label>Productos verificados y referencia de Invewin<textarea required minLength={10} maxLength={2000} value={proof} onChange={event => setProof(event.target.value)} /></label>
      <button className="primary compact" disabled={busy}>Confirmar verificación a Celina</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
