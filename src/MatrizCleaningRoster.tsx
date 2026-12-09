import { useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./cloudStore";
import { isAreaLead, weekDays, type CleaningRole, type Employee } from "./data";

type Assignment = { person: string | null; reason: string | null };
type PublishedSlot = Assignment & Pick<CleaningRole, "activity" | "start" | "end" | "details">;
type Roster = { day: string; slots: PublishedSlot[]; published_at: string; published_by: string };
type Slot = Pick<CleaningRole, "activity" | "start" | "end" | "details"> & {
  suggested: string | null;
  eligible: { id: string; name: string; start_time?: string; end_time?: string }[];
};
type RosterContext = { day: string; slots: Slot[]; saved: Roster | null; clock: string; tomorrowPublished: boolean };
const changeEvent = "xoxo-matriz-cleaning-roster";
const localClock = () => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit" }).format(new Date());

function nextDate(day: string, days: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function cleaningWeekDates(day: string) {
  const weekday = new Date(day + "T12:00:00Z").getUTCDay();
  return weekDays.map((_, index) => nextDate(day, index - (weekday + 6) % 7));
}

export function cleaningRosterCell(row: CleaningRole, date: string, people: Employee[]) {
  const published = row.datedAssignments?.[date];
  if (!published) return undefined;
  if (!published.person) return "Sin cobertura";
  const name = people.find(person => person.id === published.person)?.name ?? published.person;
  return `${name} · ${published.start}–${published.end}`;
}

export function useMatrizCleaningRows(rows: CleaningRole[], active: boolean, employeeId: string, day: string) {
  const [published, setPublished] = useState<Record<string, PublishedSlot[]>>({});
  useEffect(() => {
    if (!active || !supabase) return;
    let live = true;
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      const { data, error } = await supabase!.rpc("matriz_cleaning_roster_days_context");
      if (live && !error) setPublished(data as Record<string, PublishedSlot[]>);
    };
    void refresh();
    const interval = window.setInterval(refresh, 300000);
    window.addEventListener("focus", refresh);
    window.addEventListener(changeEvent, refresh);
    return () => {
      live = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(changeEvent, refresh);
    };
  }, [active, employeeId, day]);

  return useMemo(() => rows.map(row => row.branch !== "Matriz" ? row : {
    ...row,
    datedAssignments: Object.fromEntries(Object.entries(published).flatMap(([date, slots]) => {
      const assigned = slots.find(slot => slot.activity === row.activity);
      return assigned ? [[date, assigned]] : [];
    })),
  }), [rows, published]);
}

export function MatrizCleaningRoster({ user, today, weeklyRows, collaborators = [], onDateChange }: {
  user: Employee;
  today: string;
  weeklyRows?: CleaningRole[];
  collaborators?: Employee[];
  onDateChange?: (date: string) => void;
}) {
  const allowed = isAreaLead(user) || user.id === "003";
  const tomorrow = nextDate(today, 1);
  const [date, setDate] = useState(tomorrow);
  const [context, setContext] = useState<RosterContext>();
  const [assignments, setAssignments] = useState<Record<string, Assignment>>({});
  const [clock, setClock] = useState(localClock);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!allowed || !supabase || !date || date < tomorrow || date > nextDate(today, 7)) return;
    let live = true;
    setContext(undefined);
    setMessage("");
    setError("");
    void supabase.rpc("matriz_cleaning_roster_context", { target_day: date }).then(({ data, error }) => {
      if (!live) return;
      if (error) { setError(error.message); return; }
      const next = data as RosterContext;
      setContext(next);
      setAssignments(Object.fromEntries(next.slots.map(slot => {
        const prior = next.saved?.slots.find(row => row.activity === slot.activity);
        const matches = (slot.suggested ?? "").toLowerCase().split("/").map(name => name.trim());
        const suggested = slot.eligible.find(person => matches.includes(person.name.trim().toLowerCase()));
        return [slot.activity, prior ?? { person: suggested?.id ?? null, reason: null }];
      })));
    });
    return () => { live = false; };
  }, [allowed, date, retry, today, tomorrow]);

  useEffect(() => {
    if (!allowed) return;
    const interval = window.setInterval(() => setClock(localClock()), 15000);
    return () => window.clearInterval(interval);
  }, [allowed]);

  if (!allowed) return null;
  const weekDates = weeklyRows ? cleaningWeekDates(date || tomorrow) : [];
  const update = (activity: string, patch: Partial<Assignment>) =>
    setAssignments(previous => ({ ...previous, [activity]: { ...previous[activity], ...patch } }));
  const publish = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !context || busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    const { data, error } = await supabase.rpc("matriz_cleaning_roster_publish", {
      target_day: date,
      assignments: Object.fromEntries(Object.entries(assignments).map(([activity, value]) => [activity, {person: value.person, reason: value.reason}])),
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setContext(data as RosterContext);
    setMessage(`Rol de aseos publicado para el ${date}.`);
    window.dispatchEvent(new Event(changeEvent));
  };

  return <article className="wide panelCard">
    <h2>{weeklyRows ? "Rol de limpieza semanal · Matriz" : "Publicar aseos de Matriz"}</h2>
    <p>Celina debe dejar publicado a las <strong>17:00</strong> el rol del día siguiente. Puede adelantar hasta siete días. Si un bloque queda fuera del turno de un jefe de área, el selector muestra el horario ajustado.</p>
    {context && <p role={clock >= "17:00" && !context.tomorrowPublished ? "alert" : "status"}>
      {context.tomorrowPublished ? `El rol de mañana (${tomorrow}) ya está publicado.` : clock >= "17:00" ? `Pendiente de las 17:00 · Publicar el rol de ${tomorrow}.` : `Pendiente para las 17:00 · Rol de ${tomorrow}.`}
    </p>}
    <label>Fecha del rol <input type="date" min={tomorrow} max={nextDate(today, 7)} value={date} disabled={busy} onChange={event => {
      setDate(event.target.value);
      onDateChange?.(event.target.value);
    }} /></label>
    {weeklyRows && <div className="editableTable cleaningTable">
      <div className="editableRow head"><span>Actividad</span>{weekDates.map((day, index) =>
        <button type="button" className="ghost compact" key={day} disabled={busy || day < tomorrow || day > nextDate(today, 7)}
          aria-pressed={date === day} onClick={() => setDate(day)}>{weekDays[index]} {day.slice(8)}</button>)}</div>
      {weeklyRows.filter(row => row.branch === "Matriz").map(row => <div className="editableRow" key={row.activity}>
        <strong>{row.activity}</strong>
        {weekDates.map((day, index) => <span key={day}>{cleaningRosterCell(row, day, collaborators) ??
          (row.assignments[weekDays[index]] ? `Previsto: ${row.assignments[weekDays[index]]}` : "Por asignar")}</span>)}
      </div>)}
    </div>}
    {error && <p role="alert">{error} {!context && <button type="button" className="ghost compact" onClick={() => setRetry(value => value + 1)}>Reintentar</button>}</p>}
    {message && <p role="status">{message}</p>}
    {context && <form className="form" onSubmit={event => void publish(event)}>
      {context.saved && <p>Última publicación de este día: {new Date(context.saved.published_at).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}.</p>}
      {context.slots.map(slot => <fieldset key={slot.activity} disabled={busy}>
        <legend>{slot.activity} · {slot.start}–{slot.end}</legend>
        {slot.details && <p>{slot.details}</p>}
        <label>Responsable<select value={assignments[slot.activity]?.person ?? ""} onChange={event => update(slot.activity, { person: event.target.value || null })}>
          <option value="">Sin cobertura</option>
          {slot.eligible.map(person => <option key={person.id} value={person.id}>
            {person.name}{person.start_time && person.end_time && (person.start_time !== slot.start || person.end_time !== slot.end)
              ? ` · ${person.start_time}–${person.end_time}` : ""}
          </option>)}
        </select></label>
        {!assignments[slot.activity]?.person && <label>Motivo de falta de cobertura para 003
          <textarea required minLength={10} maxLength={500} value={assignments[slot.activity]?.reason ?? ""} onChange={event => update(slot.activity, { reason: event.target.value })} />
        </label>}
      </fieldset>)}
      <button className="primary" disabled={busy || !context.slots.length}>{busy ? "Publicando…" : context.saved ? "Actualizar rol" : "Publicar rol"}</button>
    </form>}
  </article>;
}
