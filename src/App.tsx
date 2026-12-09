import { RestEveSummary } from "./RestEveSummary";
import { timingLabel } from "./taskTiming";
import {CleaningRecoveryReview} from "./CleaningRecoveryReview";
import {ActionFeedback,showActionError} from "./ActionFeedback";
import {ClosingRecovery} from "./ClosingRecovery";
import {taskCompletionProblems} from "./completionProblems";
import {TeamTaskNotifications,TeamTaskFields,TeamTaskSummary,canCompleteLummi,type DependencyState} from "./TeamTaskWorkflow";
import {effectiveWorkShift} from "./effectiveWorkShift";
import {AreaHandoverReminder} from "./AreaHandoverReminder";
import {PriorityTasksCard} from "./PriorityTasksCard";
import {confirmRequestDelivery} from "./requestDelivery";
import {DailyAgendaCard} from "./DailyAgendaCard";
import {WeeklyReports} from "./WeeklyReports";
import {InvewinProject,INVEWIN_ID} from "./InvewinProject";
import {useCleaningDeadline} from "./cleaningDeadline";
import {StaffPermissions,CleaningExpectedPoints} from "./StaffPermissions";
import { canCoverOpening, MatrizOpeningTeam, MatrizOpeningSettings, useMatrizOpening, openingTeamReady } from "./MatrizOpeningTeam";
import { attendanceReader, readAttendanceDay, confirmAttendancePunch, isConfirmedPunch } from "./attendanceSync";
import { MatrizOrders, UniformRole, AttendanceReadiness } from "./WorkPreparation";
import { SystemKpis } from "./AutomaticKpiPanel";
import { evidenceAssessment, type EvidenceFacts } from "./evidenceMetrics";
import { RequestsPanel } from "./RequestsPanel";
import { isReportDirector, requestPending, requestsInSection, type InternalRequest } from "./requestOverview";
import { kpiCompliance, kpiPeriod } from "./kpiMetrics";
import { MatrizFieldSupervision, MatrizOrderCoordination } from "./MatrizFieldSupervision";
import { cleaningRosterCell, cleaningWeekDates, MatrizCleaningRoster, useMatrizCleaningRows } from "./MatrizCleaningRoster";
import { AreaLeadershipProfile, DecemberAreaObjective, DECEMBER_DEADLINE, DECEMBER_OBJECTIVE } from "./DecemberAreaObjective";
import { AreaTaskAlerts, TodayAssignedActivities } from "./TodayAssignedActivities";
import { WeeklyManagementAgenda } from "./WeeklyManagementAgenda";
import { TaskSummary } from "./TaskSummary";
import { taskMatchesFilter, taskOverdueReason } from "./taskOverview";
import type { DayPlan } from "./dayCalendar";
import {
  AlertTriangle,
  BarChart3,
  BriefcaseBusiness,
  Building2,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Clock,
  ClipboardList,
  FileCheck2,
  FileText,
  LogOut,
  MapPin,
  MessageSquare,
  Network,
  PenTool,
  Printer,
  BookOpen,
  Settings2,
  ShieldCheck,
  Sparkles,
  UserRound,
  WalletCards,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { selectWorkFocus, workTimeAt, type WorkItem } from "./workFocus";
import { taskScheduleError } from "./taskSchedule";
import { OperationCalendarView, DailyPlanCapture } from "./OperationCalendarView";
import { buildRoutine, cleaningRowsFor, findSlotRun } from "./operationalAgenda";
import { CentroOperationView } from "./CentroOperationView";
import { CENTRO_PRIORITY, canShowCentroOperation, isCentroSupervisor } from "./centroOperation";
import { activeMinutes, resumePriority, type PriorityClock } from "./priorityPause";
import { fetchCentroContext, saveCentroRecord } from "./centroStore";
import { aseoRunCountsInRange, autoPointsInRange, qualityPointsInRange, shiftDateKey } from "./cleaningScoreboard";
import {
  canAssign,
  canAssignTask,
  canGovern,
  canManageStore,
  recordInBranch,
  canViewAll,
  commissionRate,
  currentSupervisor,
  canReviewAreaTask,
  isAreaLead,
  needsAreaReport,
  defaultActivitySchedules,
  defaultCleaningRole,
  defaultEmployees,
  defaultShiftConfigs,
  DailyTask,
  Employee,
  evaluationCriteria,
  internalRules,
  processes,
  roleProfiles,
  Role,
  todayKey,
  weekDays,
} from "./data";
import {
  cloudLoad,
  cloudRefresh,
  cloudRefreshChanged,
  invalidateCloudRefreshTokens,
  cloudSave,
  archiveCloudTask,
  flushPendingCloudSaves,
  changeOwnPassword,
  getSession,
  isCloudReady,
  manageEmployeeAccess,
  markCloudPending,
  clearCloudPending,
  sessionEmployeeNumber,
  signIn,
  signOut,
  supabase,
} from "./cloudStore";

type Attendance = {
  employeeId: string;
  date: string;
  in?: string;
  lunchOut?: string;
  lunchIn?: string;
  out?: string;
  arrivalLocation?: LocationCheck;
};

type LocationCheck = { lat?: number; lng?: number; accuracyM?: number; distanceM?: number; status: "verified" | "outside" | "unavailable" | "imprecise"; capturedAt: string };
const STORE_COORDS = {
  Matriz: { lat: 17.0246166, lng: -96.7347993 },
  "Sucursal Centro": { lat: 17.0575465, lng: -96.7205804 },
} as const;
const STORE_RADIUS_M = 100;
function distanceMeters(a: {lat:number;lng:number}, b: {lat:number;lng:number}) {
  const rad = Math.PI / 180;
  const dLat = (b.lat-a.lat)*rad;
  const dLng = (b.lng-a.lng)*rad;
  const h = Math.sin(dLat/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));
}
async function checkStoreLocation(branch: string): Promise<LocationCheck> {
  const capturedAt = new Date().toISOString();
  const geo = await captureGeolocation(true);
  const store = STORE_COORDS[branch as keyof typeof STORE_COORDS];
  if (!store || geo.lat === undefined || geo.lng === undefined) return { status:"unavailable", capturedAt };
  const distanceM = Math.round(distanceMeters(store, {lat:geo.lat,lng:geo.lng}));
  const status = !geo.accuracyM || geo.accuracyM > 100 ? "imprecise" : distanceM + geo.accuracyM <= STORE_RADIUS_M ? "verified" : distanceM - geo.accuracyM > STORE_RADIUS_M ? "outside" : "imprecise";
  return { ...geo, distanceM, status, capturedAt };
}
function locationLabel(check?: LocationCheck) {
  if (!check) return "Sin verificación";
  return check.status === "verified" ? `En sucursal · ${check.distanceM} m` : check.status === "outside" ? `Fuera del área · ${check.distanceM} m` : check.status === "imprecise" ? "Ubicación imprecisa" : "Ubicación no disponible";
}

type DexterPilotRecord = { id:string; employeeId:string; periodStart:string; periodEnd:string; leftUnits:number; rightUnits:number; scores:number[]; criticalFault:boolean; note:string; proposals:string; updatedAt:string; updatedById:string };
const DEXTER_CRITERIA = [
  ["Limpieza permanente del área",15],["Orden y mostrador libre",15],["Proceso de atención al cliente",20],["Uso correcto del sistema",20],["Conocimiento del producto Dexter",10],["Venta complementaria",5],["Precios, existencias y exhibición",5],["Propuestas de estrategia",5],["Liderazgo y cumplimiento del área",5],
] as const;

type Evaluation = {
  employeeId: string;
  evaluatorId: string;
  date: string;
  scores: number[];
  note: string;
  personalSales: number;
  salesGoal: number;
};

// Calificacion de calidad del aseo, capturada por un superior cada ~3 dias para el periodo
// indicado. Se suma a los puntos automaticos (a tiempo/con retraso, ver cleaningScoreboard.ts)
// para formar el marcador de aseo, visible solo para 001, 002, 003 y Julio (009).
type CleaningEvaluation = {
  employeeId: string;
  evaluatorId: string;
  periodStart: string;
  periodEnd: string;
  qualityScore: number;
  note: string;
  createdAt: string;
};

type CashIncident = {
  id: string;
  branch: string;
  type: string;
  amount: number;
  recipient?: string;
  purpose?: string;
  paymentMethod?: string;
  note: string;
  ownerId: string;
  date: string;
  folio: string;
  status: "Pendiente" | "Aprobado" | "Rechazado";
  approvedById?: string;
  approvedAt?: string;
  createdAt: string;
  payableId?: string;
  bankAccountId?: string;
};

type Supplier = {
  id: string; name: string; taxId: string; contact: string; phone: string;
  paymentTermsDays: number; branch: string; status: "Activo" | "Inactivo";
  createdById: string; createdAt: string;
};

type Payable = {
  id: string; supplierId: string; invoice: string; concept: string; branch: string;
  issueDate: string; dueDate: string; amount: number; paidAmount: number;
  status: "Pendiente" | "Pago pendiente" | "Parcial" | "Pagada" | "Vencida";
  ownerId: string; notes: string; createdAt: string;
  hasInvoice: boolean; deductible: boolean; creditDays: number;
};

type BankAccount = {
  id: string; bank: string; accountName: string; lastFour: string; openingBalance: number;
  branch: string; status: "Activa" | "Inactiva"; createdById: string; createdAt: string;
};

type BankTransaction = {
  id: string; date: string; type: "Deposito" | "Pago a proveedor" | "Gasto operativo" | "Transferencia";
  bankAccountId: string; destinationBankAccountId?: string; amount: number; supplierId?: string;
  payableId?: string; invoice: string; concept: string; hasInvoice: boolean; deductible: boolean;
  counterparty: string; reference: string; branch: string; ownerId: string; createdAt: string;
  category: string; reconciled: boolean; reconciledAt?: string; reconciledById?: string;
};

type MonthlyBudget = {
  id: string; date: string; month: string; category: string; amount: number;
  branch: string; ownerId: string; createdAt: string;
};

type KpiRecord = {
  periodStart?: string; periodEnd?: string;
  id: string; date: string; month: string; name: string; area: string; role: Role | "TODOS";
  employeeId?: string; branch: string; target: number; actual: number; unit: string;
  direction: "Mayor es mejor" | "Menor es mejor"; frequency: "Diario" | "Semanal" | "Mensual";
  ownerId: string; notes: string; createdAt: string;
};

type ProcessAudit = {
  id: string; date: string; processId: string; processName: string; branch: string;
  auditorId: string; responsibleId: string; status: "Abierta" | "En corrección" | "Cerrada";
  notes: string; createdAt: string;
  checks: { title: string; result: "Pendiente" | "Cumple" | "No cumple" | "No aplica"; finding: string; correctiveAction: string; dueDate: string; closed: boolean }[];
};

type BranchOpening = {
  id: string; date: string; name: string; city: string; address: string; targetDate: string;
  managerId: string; ownerId: string; status: "Planeación" | "En ejecución" | "Lista para abrir" | "Abierta" | "Pausada";
  investmentBudget: number; actualInvestment: number; breakEvenMonthly: number; notes: string; createdAt: string;
  steps: { stage: string; title: string; responsibleId: string; dueDate: string; budget: number; actual: number; done: boolean; evidence: string }[];
};

type CashSession = {
  id: string;
  branch: string;
  date: string;
  openedById: string;
  openingFund: number;
  openedAt: string;
  status: "Abierta" | "Cerrada" | "Aprobada";
  cutId?: string;
  closedAt?: string;
  approvedById?: string;
  approvedAt?: string;
  notes: string;
};

type CashCut = {
  id: string;
  branch: string;
  date: string;
  cashierId: string;
  erpSales: number;
  cardTotal: number;
  transferTotal: number;
  withdrawals: number;
  providerPayments: number;
  operationalExpenses: number;
  cashCounted: number;
  expectedCash: number;
  difference: number;
  matches: boolean;
  incident: string;
  notes: string;
  openingFund: number;
  status: "Pendiente" | "Aprobado" | "Rechazado";
  reviewedById?: string;
  reviewedAt?: string;
};

type Warranty = {
  id: string;
  provider: string;
  product: string;
  reason: string;
  status: "Recibida" | "En inspección" | "Esperando proveedor" | "Solución autorizada" | "Resuelta" | "Rechazada";
  ownerId: string;
  date: string;
  branch: string; customer: string; phone: string; ticket: string; purchaseDate: string;
  defectType: string; eligible: "Pendiente" | "Sí" | "No"; supplierFolio: string;
  solution: "Pendiente" | "Reposición" | "Nota de crédito" | "Reparación" | "Cambio equivalente" | "Devolución" | "Rechazo";
  resolutionReference: string; resolutionAmount: number; replacementProduct: string; resolvedAt?: string;
  timeline: { at: string; byId: string; action: string; note: string }[];
};

type EvidenceCapture = {
  dataUrl: string;
  capturedAt: string;
  lat?: number;
  lng?: number;
  accuracyM?: number;
};

// Redimensiona y comprime la imagen antes de guardarla (se guarda como
// dataURL dentro del mismo JSON que ya sincroniza toda la app; no hay
// bucket de Storage dedicado todavia, asi que conviene mantenerla ligera).
function compressImage(sourceDataUrl: string, maxDim = 640, quality = 0.55): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Sin contexto de canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => reject(new Error("No se pudo procesar la imagen"));
    img.src = sourceDataUrl;
  });
}

// Estampa de ubicacion "mejor esfuerzo": si el colaborador niega el permiso
// o el dispositivo no tiene GPS, la evidencia se guarda igual, solo sin
// coordenadas.
function captureGeolocation(fresh = false): Promise<{ lat?: number; lng?: number; accuracyM?: number }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({});
      return;
    }
    const timer = setTimeout(() => resolve({}), 4000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy });
      },
      () => {
        clearTimeout(timer);
        resolve({});
      },
      { enableHighAccuracy: fresh, timeout: fresh ? 10000 : 3500, maximumAge: fresh ? 0 : 60000 },
    );
  });
}

type ProcessInstance = {
  id: string;
  processId: string;
  title: string;
  startedById: string;
  ownerId: string;
  date: string;
  status: "Activo" | "Completado" | "Incidencia";
  notes: string;
  startedAt?: string;
  slaMinutes?: number;
  stepStates: {
    title: string;
    owner: string;
    evidence: string;
    done: boolean;
    note: string;
    completedAt?: string;
    evidenceCapture?: EvidenceCapture;
    beforeEvidenceCapture?: EvidenceCapture;
    afterEvidenceCapture?: EvidenceCapture;
  }[];
  fleteType?: "Fletera externa" | "Flete propio del proveedor";
  merchandisingTipo?: "Normal" | "Oferta" | "Producto ancla" | "Novedad";
  stockingAssigneeId?: string;
};



type SlaState = "Pendiente" | "En curso" | "Por vencer" | "Vencida" | "Completada" | "Completada con retraso" | "Pausada";

type ActivityRun = {
  id: string;
  employeeId: string;
  date: string;
  itemType: "Actividad" | "Aseo";
  itemId: string;
  title: string;
  scheduledStart: string;
  scheduledEnd: string;
  slaMinutes: number;
  evidence?: string;
  evidenceCapture?: EvidenceCapture;
  beforeEvidenceCapture?: EvidenceCapture;
  afterEvidenceCapture?: EvidenceCapture;
  startedAt?: string;
  completedAt?: string;
  status: SlaState;
  escalated?: boolean;
  pausedAt?: string;
  pausedMinutes?: number;
  pauseReason?: string;
  employeeComment?: string;
  cleaningDeadlineMissed?: boolean;
};

const SLA_WARN_RATIO = 0.8;

function minutesBetween(startIso?: string, endIso?: string) {
  if (!startIso) return 0;
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  return Math.max(0, (end - new Date(startIso).getTime()) / 60000);
}

function slaStatus(run: PriorityClock & { slaMinutes: number; cleaningDeadlineMissed?: boolean }): SlaState {
  if (run.pausedAt && !run.completedAt) return "Pausada";
  if (run.completedAt) {
    return run.cleaningDeadlineMissed || activeMinutes(run) > run.slaMinutes ? "Completada con retraso" : "Completada";
  }
  if (!run.startedAt) return "Pendiente";
  const elapsed = activeMinutes(run);
  if (elapsed > run.slaMinutes) return "Vencida";
  if (elapsed >= run.slaMinutes * SLA_WARN_RATIO) return "Por vencer";
  return "En curso";
}

function slaClassName(status: SlaState) {
  if (status === "Completada") return "ok";
  if (status === "Completada con retraso") return "warn";
  if (status === "Vencida") return "danger";
  if (status === "Por vencer") return "warn";
  if (status === "En curso") return "ok";
  return "muted";
}

function formatElapsed(startedAt?: string, completedAt?: string) {
  if (!startedAt) return "00:00";
  const totalSeconds = Math.max(
    0,
    Math.floor(((completedAt ? new Date(completedAt).getTime() : Date.now()) - new Date(startedAt).getTime()) / 1000),
  );
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => value.toString().padStart(2, "0");
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function slaSeverity(status: SlaState) {
  return (
    ({
      Vencida: 3,
      "Por vencer": 2,
      "En curso": 1,
      "Completada con retraso": 1,
      Completada: 0,
      Pendiente: 0,
    } as Record<SlaState, number>)[status] ?? 0
  );
}

function isWithinShift(shift?: { start: string; end: string }) {
  if (!shift) return false;
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const start = timeToMinutes(shift.start);
  const end = timeToMinutes(shift.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  return nowMinutes >= start && nowMinutes <= end;
}

function liveStatusFor(
  employee: Employee,
  activityRuns: ActivityRun[],
  dailyTasks: DailyTask[],
  shiftMap: Record<string, { start: string; end: string; name?: string }>,
  today: string,
): { state: "active" | "idle" | "breach" | "off"; label: string; className: string; sub: string } {
  const runningRun = activityRuns.find(
    (run) => run.employeeId === employee.id && run.date === today && run.startedAt && !run.completedAt,
  );
  const runningTask = dailyTasks.find(
    (task) =>
      task.employeeId === employee.id && task.date === today && task.startedAt && !task.completedAt && task.status !== "Pausada",
  );
  const candidates: { label: string; status: SlaState; elapsed: string }[] = [];
  if (runningTask) {
    const sla = runningTask.slaMinutes ?? 60;
    candidates.push({
      label: runningTask.title,
      status: slaStatus({ ...runningTask, completedAt: undefined, slaMinutes: sla }),
      elapsed: formatElapsed(runningTask.startedAt),
    });
  }
  if (runningRun) {
    candidates.push({ label: runningRun.title, status: slaStatus(runningRun), elapsed: formatElapsed(runningRun.startedAt) });
  }
  if (candidates.length) {
    const worst = candidates.sort((a, b) => slaSeverity(b.status) - slaSeverity(a.status))[0];
    return {
      state: worst.status === "Vencida" ? "breach" : "active",
      label: worst.label,
      className: slaClassName(worst.status),
      sub: `${worst.status} · ${worst.elapsed}`,
    };
  }
  if (isWithinShift(shiftMap[employee.shift])) {
    return { state: "idle", label: "Sin actividad activa", className: "warn", sub: "Tiempo libre" };
  }
  return { state: "off", label: "Fuera de turno", className: "muted", sub: shiftMap[employee.shift]?.name ?? "Sin turno" };
}

// Sueldos del Manual Corporativo (Sec. 3 — Perfiles de Puesto) se pactan quincenales;
// se toma el punto medio del rango y se divide entre 15 dias para el costo del dia.
function dailySalaryFor(employee: Employee) {
  if (employee.salaryMin === undefined || employee.salaryMax === undefined) return 0;
  return (employee.salaryMin + employee.salaryMax) / 2 / 15;
}

function paidMinutesFor(shift?: { start: string; end: string; lunchStart?: string; lunchEnd?: string }) {
  if (!shift) return 0;
  const start = timeToMinutes(shift.start);
  const end = timeToMinutes(shift.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  let total = end - start;
  const lunchStart = shift.lunchStart ? timeToMinutes(shift.lunchStart) : NaN;
  const lunchEnd = shift.lunchEnd ? timeToMinutes(shift.lunchEnd) : NaN;
  if (!Number.isNaN(lunchStart) && !Number.isNaN(lunchEnd) && lunchEnd > lunchStart) {
    total -= lunchEnd - lunchStart;
  }
  return Math.max(0, total);
}

// Minutos "concluidos" del cronometro SLA: actividades de rutina + tareas asignadas
// que ya se marcaron completadas hoy. Sirve como proxy de tiempo efectivo mientras
// no exista captura fotografica de evidencia (pendiente como modulo aparte).
function completedMinutesFor(employeeId: string, date: string, activityRuns: ActivityRun[], dailyTasks: DailyTask[]) {
  const fromRuns = activityRuns
    .filter((run) => run.employeeId === employeeId && run.date === date && run.completedAt)
    .reduce((sum, run) => sum + run.slaMinutes, 0);
  const fromTasks = dailyTasks
    .filter((task) => task.employeeId === employeeId && task.date === date && task.completedAt)
    .reduce((sum, task) => sum + (task.slaMinutes ?? Math.max(15, timeToMinutes(task.end) - timeToMinutes(task.start))), 0);
  return fromRuns + fromTasks;
}

type ShiftConfig = (typeof defaultShiftConfigs)[number];
type ActivitySchedule = (typeof defaultActivitySchedules)[number];
type CleaningRole = (typeof defaultCleaningRole)[number];
type Branch = Employee["branch"];

const auxiliaryViews = new Set(["panel", "calendario", "asistencia", "tareas", "solicitudes", "reportes-internos", "instructivo"]);
const areaLeaderViews = new Set([
  "panel", "calendario", "kpis", "asistencia", "organigrama", "procesos", "auditorias",
  "evaluacion", "garantias", "tareas", "solicitudes", "reportes-internos", "instructivo",
]);

function canAccessView(employee: Employee, targetView: string) {
  if (!employee) return false;
  if (isAreaLead(employee)) return ["panel", "tareas", "configuracion", "asistencia"].includes(targetView);
  if (targetView === "operacion-centro") return true; // Daily assignment is checked at render and in the server.
  if (targetView === "piloto-dexter") return canGovern(employee) || (canManageStore(employee) && employee.branch === "Sucursal Centro");
  // El marcador respeta los permisos de gerencia por sucursal.
  if (targetView === "marcador-aseo") return canViewCleaningBoard(employee);
  if (employee.role === "AUXILIAR") return auxiliaryViews.has(targetView);
  if (employee.role === "JEFE_AREA") return areaLeaderViews.has(targetView);
  return true;
}

// Autorización de apertura/cierre por puesto real de cada sucursal, no por nombre: quien hoy
// tenga el puesto de gerente/administrador de tienda de esa sucursal puede autorizar, sin
// importar quién sea la persona (evita el mismo problema que tuvo el aseo por nombre fijo).
function canAuthorizeAsManager(employee: Employee, branch: string) {
  return canGovern(employee) || (["GERENTE_TIENDA", "ADMIN_TIENDA"].includes(employee.role) && employee.branch === branch);
}

function canAuthorizeAsCashier(employee: Employee, branch: string) {
  return canGovern(employee) || (["CAJERO", "GERENTE_TIENDA", "ADMIN_TIENDA"].includes(employee.role) && employee.branch === branch);
}

function workSequenceFor(
  employee: Employee,
  date: string,
  location: string,
  schedules: ActivitySchedule[],
  tasks: DailyTask[],
  cleaning: CleaningRole[],
) {
  const routine = buildRoutine(employee, schedules, cleaning, location, date);
  const entries = [
    ...routine.map((item) => ({ id: item.key, title: item.title, start: item.start, end: item.end, status: "Programada", kind: item.kind })),
    ...tasks.filter((task) => task.employeeId === employee.id && task.date === date).map((task) => ({ id: task.id, title: task.title, start: task.start, end: task.end, status: task.status, kind: "Tarea" })),
  ].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
  const minutes = timeToMinutes(workTimeAt());
  const currentIndex = entries.findIndex((item) => timeToMinutes(item.start) <= minutes && timeToMinutes(item.end) > minutes);
  const nextIndex = currentIndex >= 0 ? currentIndex + 1 : entries.findIndex((item) => timeToMinutes(item.start) > minutes);
  const previousIndex = currentIndex >= 0 ? currentIndex - 1 : nextIndex > 0 ? nextIndex - 1 : entries.length - 1;
  return {
    entries,
    previous: previousIndex >= 0 ? entries[previousIndex] : undefined,
    current: currentIndex >= 0 ? entries[currentIndex] : undefined,
    next: nextIndex >= 0 ? entries[nextIndex] : undefined,
  };
}

const load = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    // Un respaldo local incompleto no debe impedir que abra la aplicación.
    localStorage.removeItem(key);
    return fallback;
  }
};

let lastCloudMutationAt = 0;
const save = (key: string, value: unknown, changes?: unknown[]) => {
  lastCloudMutationAt = Date.now();
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) {
    console.error("No se pudo actualizar el respaldo local", error);
  }
  let revision: string | undefined;
  try { revision = markCloudPending(key, value, changes); } catch (error) {
    console.error("No se pudo preparar el respaldo pendiente", error);
  }
  void cloudSave(key, value, changes)
    .then(() => { clearCloudPending(key, revision); window.dispatchEvent(new CustomEvent("xoxo-sync", { detail: { key, error: "" } })); })
    .catch((error) => {
      console.error("No se pudo guardar la evidencia en la nube; se conserva localmente para reintento", error);
      window.dispatchEvent(new CustomEvent("xoxo-sync", { detail: { key, error: error instanceof Error ? error.message : "No se pudo confirmar el guardado en la nube." } }));
    });
};

type WorkLocation = {
  id: string;
  employeeId: string;
  date: string;
  location: "Matriz" | "Sucursal Centro";
  assignedById: string;
  start?: string;
  end?: string;
};

type SlaReview = {
  id: string;
  sourceType: "Tarea" | "Actividad" | "Apertura";
  sourceId: string;
  employeeId: string;
  date: string;
  decision: "Justificada" | "Incumplimiento" | "Reconocimiento";
  scoreImpact: 0 | -1 | 1;
  note: string;
  reviewedById: string;
  reviewedAt: string;
};

type StoreOpeningCheck = {
  id: string;
  branch: "Matriz" | "Sucursal Centro";
  date: string;
  minimumStaff: boolean;
  systemsReady: boolean;
  processComplete: boolean;
  managerId?: string;
  openedAt?: string;
  openedById?: string;
  openingLocation?: LocationCheck;
  // Checklist detallado del proceso real de apertura. Orden: 1) gerente autoriza,
  // 2) cajero autoriza (caja + ERP), 3) con ambas autorizaciones, indicación para todos
  // de abrir cortinas y puertas (doorsOpenedAt/openedAt es esa confirmación final).
  managerAuthorizedAt?: string;
  managerAuthorizedById?: string;
  erpReady?: boolean;
  cashierAuthorizedAt?: string;
  cashierAuthorizedById?: string;
  doorsOpenedAt?: string;
  doorsOpenedById?: string;
  // Reflejo de "caja abierta" guardado aquí (en app_state, visible para todos los roles)
  // porque cash_session_records tiene permisos por sucursal/dueño y un auxiliar o cajero
  // de otra caja no puede leer la fila real: sin este reflejo, su pantalla mostraba
  // "tienda cerrada" aunque el gerente ya la hubiera abierto.
  cashOpenConfirmedAt?: string;
  cashOpenConfirmedById?: string;
  // Checklist de cierre, mismo patrón: gerente autoriza, cajero autoriza (requiere corte
  // de caja del día ya capturado), y con ambas listas, indicación de cerrar cortinas y
  // puertas (closedAt es esa confirmación final).
  managerClosingAuthorizedAt?: string;
  managerClosingAuthorizedById?: string;
  cashierClosingAuthorizedAt?: string;
  cashierClosingAuthorizedById?: string;
  closedAt?: string;
  closedById?: string;
};

type DailyClosure = {
  date: string;
  closedAt: string;
  attendanceRecords: number;
  completedTasks: number;
  incompleteTasks: number;
  incompleteActivities: number;
  incompleteProcesses: number;
  alertsCreated: number;
};

const clearLegacyLocalCache = () => {
  // Los datos operativos y pendientes no se eliminan: son evidencia hasta que
  // Supabase confirma el guardado. La sesión segura vive aparte en sessionStorage.
};

const timeNow = () =>
  new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

const oaxacaNow = () => new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", dateStyle: "full", timeStyle: "medium" }).format(new Date());
const oaxacaDateKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const oaxacaDateKeyFrom = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));

// Minutos transcurridos desde medianoche (hora Ciudad de México) para un ISO dado. Se usa para
// validar la ventana de apertura puntual de tienda (8:00-8:15).
const minutesOfDayMx = (iso: string) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Mexico_City", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
};
const OPENING_WINDOW_START = 8 * 60;
const OPENING_WINDOW_END = 8 * 60 + 15;

// Ventanas de puntualidad para el checador de entrada.
const ARRIVAL_ON_TIME_END = 8 * 60 + 10; // 8:10
const ARRIVAL_LATE_END = 8 * 60 + 30; // 8:30
const ARRIVAL_BLOCK_AT = 8 * 60 + 45; // 8:45 — a partir de aquí se bloquea el autochecado
// Únicos 4 usuarios que pueden registrar la entrada de otro colaborador después del bloqueo
// (permisos, avisos o imprevistos ya autorizados fuera del sistema).
const LATE_ATTENDANCE_OVERRIDE_IDS = ["001", "002", "003", "005"];

// Marcador de aseo: acceso exclusivo a 001, 002, 003 y Julio (009); nadie mas lo ve ni
// califica. Los 4 pueden capturar calificacion de calidad. Cada calificacion notifica a
// 001, 002 y 003 (sin autonotificar a quien la capturo) via Solicitudes.
const CLEANING_BOARD_VIEWER_IDS = ["001", "002", "003", "009"];
const CLEANING_BOARD_GRADER_IDS = ["001", "002", "003", "009"];
const CLEANING_BOARD_DIRECTOR_IDS = ["001", "002", "003"];
function canViewCleaningBoard(employee: Employee) {
  return canManageStore(employee) || CLEANING_BOARD_VIEWER_IDS.includes(employee.id);
}
function canGradeCleaning(employee: Employee) {
  return canManageStore(employee) || CLEANING_BOARD_GRADER_IDS.includes(employee.id);
}

function arrivalPunctuality(minutes: number): { label: string; className: string } {
  if (minutes <= ARRIVAL_ON_TIME_END) return { label: "A tiempo", className: "ok" };
  if (minutes <= ARRIVAL_LATE_END) return { label: "Tarde", className: "warn" };
  if (minutes < ARRIVAL_BLOCK_AT) return { label: "Muy tarde", className: "warn" };
  return { label: "Día no laborable", className: "danger" };
}

function App() {
  const [priorityBusy, setPriorityBusy] = useState(false);
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});
  const [syncRetryBusy, setSyncRetryBusy] = useState(false);
  useEffect(() => {
    const listener = (event: Event) => {
      const { key, error } = (event as CustomEvent<{ key: string; error: string }>).detail;
      setSyncErrors((previous) => ({ ...previous, [key]: error }));

    };
    window.addEventListener("xoxo-sync", listener);
    return () => window.removeEventListener("xoxo-sync", listener);
  }, []);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [activeId, setActiveId] = useState("");
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataHydrated, setDataHydrated] = useState(false);
  const [hydrationError, setHydrationError] = useState("");
  const [hydrationAttempt, setHydrationAttempt] = useState(0);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [loginId, setLoginId] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [view, setView] = useState("panel");
  useEffect(()=>{const navigate=(e:Event)=>setView((e as CustomEvent<string>).detail);window.addEventListener("staff-navigate",navigate);return()=>window.removeEventListener("staff-navigate",navigate);},[]);
  const [collaborators, setCollaborators] = useState<Employee[]>(() => load("xoxo.collaborators", defaultEmployees));
  const [attendance, setAttendance] = useState<Attendance[]>(() => load("xoxo.attendance", []));
  const [attendanceSyncState, setAttendanceSyncState] = useState({ checkedAt: "", error: "" });
  const [attendanceReceipt, setAttendanceReceipt] = useState({ busy: false, error: false, message: "", phase: "" });
  const attendancePunchBusy = useRef(false);
  const attendanceSession = `${isAuthenticated}:${activeId}`;
  const attendanceSessionRef = useRef(attendanceSession);
  attendanceSessionRef.current = attendanceSession;
  const attendanceReaderRef = useRef<{refresh:()=>Promise<void>;invalidate:()=>void}|null>(null);
  const attendanceDay = todayKey();
  const [evaluations, setEvaluations] = useState<Evaluation[]>(() => load("xoxo.evaluations", []));
  const [cashIncidents, setCashIncidents] = useState<CashIncident[]>(() => load("xoxo.cash", []));
  const [cashSessions, setCashSessions] = useState<CashSession[]>(() => load("xoxo.cashSessions", []));
  const [cashCuts, setCashCuts] = useState<CashCut[]>(() => load("xoxo.cashCuts", []));
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => load("xoxo.suppliers", []));
  const [payables, setPayables] = useState<Payable[]>(() => load("xoxo.payables", []));
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => load("xoxo.bankAccounts", []));
  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>(() => load("xoxo.bankTransactions", []));
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudget[]>(() => load("xoxo.monthlyBudgets", []));
  const [kpiRecords, setKpiRecords] = useState<KpiRecord[]>(() => load("xoxo.kpiRecords", []));
  const [processAudits, setProcessAudits] = useState<ProcessAudit[]>(() => load("xoxo.processAudits", []));
  const [branchOpenings, setBranchOpenings] = useState<BranchOpening[]>(() => load("xoxo.branchOpenings", []));
  const [warranties, setWarranties] = useState<Warranty[]>(() => load("xoxo.warranties", []));
  const [dependencyStatus,setDependencyStatus]=useState<Record<string,DependencyState>>({});
  const [dailyTasks, setDailyTasks] = useState<DailyTask[]>(() => load("xoxo.dailyTasks", []));
  const [processInstances, setProcessInstances] = useState<ProcessInstance[]>(() => load("xoxo.processInstances", []));
  const [internalRequests, setInternalRequests] = useState<InternalRequest[]>(() => load("xoxo.internalRequests", []));
  const [activityRuns, setActivityRuns] = useState<ActivityRun[]>(() => load("xoxo.activityRuns", []));
  const [workLocations, setWorkLocations] = useState<WorkLocation[]>(() => load("xoxo.workLocations", []));
  const [slaReviews, setSlaReviews] = useState<SlaReview[]>(() => load("xoxo.slaReviews", []));
  const [storeOpeningChecks, setStoreOpeningChecks] = useState<StoreOpeningCheck[]>(() => load("xoxo.storeOpeningChecks", []));
  const [dexterPilot, setDexterPilot] = useState<DexterPilotRecord[]>([]);
  const [dexterPilotError, setDexterPilotError] = useState("");
  useEffect(() => {
    if (!isAuthenticated || !canAccessView(collaborators.find(person => person.id === activeId) ?? defaultEmployees.find(person => person.id === activeId)!, "piloto-dexter")) { setDexterPilot([]); return; }
    let cancelled = false;
    void cloudLoad<DexterPilotRecord[]>("xoxo.dexterPilot", []).then((rows) => { if (!cancelled) setDexterPilot(rows); });
    return () => { cancelled = true; };
  }, [isAuthenticated, activeId]);
  const persistDexterPilot = async (record: DexterPilotRecord) => {
    if (!canAccessView(user, "piloto-dexter")) return;
    const next = [...dexterPilot.filter((item) => item.id !== record.id), record];
    try { await cloudSave("xoxo.dexterPilot", next); setDexterPilot(next); setDexterPilotError(""); }
    catch (error) { setDexterPilotError(error instanceof Error ? error.message : "No se pudo guardar el piloto."); }
  };
  const [dailyClosures, setDailyClosures] = useState<DailyClosure[]>(() => load("xoxo.dailyClosures", []));
  const [shiftConfigs, setShiftConfigs] = useState<ShiftConfig[]>(() => load("xoxo.shiftConfigs", defaultShiftConfigs));
  const [activitySchedules, setActivitySchedules] = useState<ActivitySchedule[]>(() =>
    load("xoxo.activitySchedules", defaultActivitySchedules),
  );
  const [cleaningRole, setCleaningRole] = useState<CleaningRole[]>(() => load("xoxo.cleaningRole", defaultCleaningRole));
  const [targetEvalId, setTargetEvalId] = useState("006");
  const [scores, setScores] = useState(evaluationCriteria.map(() => 10));
  const [note, setNote] = useState("");
  const [personalSales, setPersonalSales] = useState(0);
  const [salesGoal, setSalesGoal] = useState(1000);
  const [cleaningEvaluations, setCleaningEvaluations] = useState<CleaningEvaluation[]>(() => load("xoxo.cleaningEvaluations", []));
  const [cleaningTargetId, setCleaningTargetId] = useState("009");
  const [cleaningPeriodStart, setCleaningPeriodStart] = useState(() => shiftDateKey(todayKey(), -2));
  const [cleaningPeriodEnd, setCleaningPeriodEnd] = useState(() => todayKey());
  const [cleaningQualityScore, setCleaningQualityScore] = useState(10);
  const [cleaningNote, setCleaningNote] = useState("");

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const navigate = (targetView: string) => {
    if (targetView === "operacion-centro" && !canShowCentroOperation(user,workLocations.find(item=>item.employeeId===user.id&&item.date===todayKey())?.location??user.branch)) return;
    if (canAccessView(user, targetView)) setView(targetView);
  };

  useEffect(() => {
    let active = true;
    clearLegacyLocalCache();
    const applySession = async () => {
      const session = await getSession();
      if (!active) return;
      const employeeNumber = sessionEmployeeNumber(session);
      setActiveId(employeeNumber);
      setLoginId(employeeNumber);
      setIsAuthenticated(Boolean(session && employeeNumber));
      setMustChangePassword(Boolean(session?.user.user_metadata?.must_change_password));
      setAuthLoading(false);
    };
    void applySession();
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      const employeeNumber = sessionEmployeeNumber(session);
      setActiveId(employeeNumber);
      setIsAuthenticated(Boolean(session && employeeNumber));
      setMustChangePassword(Boolean(session?.user.user_metadata?.must_change_password));
      setAuthLoading(false);
    }).data.subscription;
    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isCloudReady || !isAuthenticated) return;
    let cancelled = false;
    setDataHydrated(false);
    setHydrationError("");
    const hydrate = async () => {
      const [
        cloudCollaborators,
        cloudAttendance,
        cloudEvaluations,
        cloudCashIncidents,
        cloudCashSessions,
        cloudCashCuts,
        cloudSuppliers,
        cloudPayables,
        cloudBankAccounts,
        cloudBankTransactions,
        cloudMonthlyBudgets,
        cloudKpiRecords,
        cloudProcessAudits,
        cloudBranchOpenings,
        cloudWarranties,
        cloudDailyTasks,
        cloudProcessInstances,
        cloudInternalRequests,
        cloudActivityRuns,
        cloudShiftConfigs,
        cloudActivitySchedules,
        cloudCleaningRole,
        cloudWorkLocations,
        cloudSlaReviews,
        cloudStoreOpeningChecks,
        cloudCleaningEvaluations,
      ] = await Promise.all([
        cloudLoad("xoxo.collaborators", collaborators),
        cloudLoad("xoxo.attendance", attendance),
        cloudLoad("xoxo.evaluations", evaluations),
        cloudLoad("xoxo.cash", cashIncidents),
        cloudLoad("xoxo.cashSessions", cashSessions),
        cloudLoad("xoxo.cashCuts", cashCuts),
        cloudLoad("xoxo.suppliers", suppliers),
        cloudLoad("xoxo.payables", payables),
        cloudLoad("xoxo.bankAccounts", bankAccounts),
        cloudLoad("xoxo.bankTransactions", bankTransactions),
        cloudLoad("xoxo.monthlyBudgets", monthlyBudgets),
        cloudLoad("xoxo.kpiRecords", kpiRecords),
        cloudLoad("xoxo.processAudits", processAudits),
        cloudLoad("xoxo.branchOpenings", branchOpenings),
        cloudLoad("xoxo.warranties", warranties),
        cloudLoad("xoxo.dailyTasks", dailyTasks),
        cloudLoad("xoxo.processInstances", processInstances),
        cloudLoad("xoxo.internalRequests", internalRequests),
        cloudLoad("xoxo.activityRuns", activityRuns),
        cloudLoad("xoxo.shiftConfigs", shiftConfigs),
        cloudLoad("xoxo.activitySchedules", activitySchedules),
        cloudLoad("xoxo.cleaningRole", cleaningRole),
        cloudLoad("xoxo.workLocations", workLocations),
        cloudLoad("xoxo.slaReviews", slaReviews),
        cloudLoad("xoxo.storeOpeningChecks", storeOpeningChecks),
        cloudLoad("xoxo.cleaningEvaluations", cleaningEvaluations),
      ]);
      if (cancelled) return;
      const organizationOverrides: Record<string, Partial<Employee>> = {
        "005": { branch: "Sucursal Centro", shift: "A" }, "006": { branch: "Sucursal Centro", shift: "A", supervisorId: "005" },
        "008": { branch: "Matriz", shift: "A", supervisorId: "003" }, "009": { branch: "Matriz", shift: "A", supervisorId: "003" },
        "010": { branch: "Matriz", shift: "A", supervisorId: "003" }, "007": { branch: "Matriz", shift: "B", supervisorId: "003" },
        "011": { branch: "Matriz", shift: "B", supervisorId: "003" }, "012": { branch: "Matriz", shift: "B", supervisorId: "003" },
      };
      // Historical defaults fill missing fields; never undo saved transfers or shifts.
      const normalizedCollaborators = cloudCollaborators.map((employee) => ({ ...(organizationOverrides[employee.id] || {}), ...employee }));
      setCollaborators(normalizedCollaborators);
      setAttendance(cloudAttendance);
      setEvaluations(cloudEvaluations);
      setCashIncidents(cloudCashIncidents);
      setCashSessions(cloudCashSessions);
      setCashCuts(cloudCashCuts);
      setSuppliers(cloudSuppliers);
      setPayables(cloudPayables);
      setBankAccounts(cloudBankAccounts);
      setBankTransactions(cloudBankTransactions);
      setMonthlyBudgets(cloudMonthlyBudgets);
      setKpiRecords(cloudKpiRecords);
      setProcessAudits(cloudProcessAudits);
      setBranchOpenings(cloudBranchOpenings);
      setWarranties(cloudWarranties);
      setDailyTasks(cloudDailyTasks);
      setProcessInstances(cloudProcessInstances);
      setInternalRequests(cloudInternalRequests);
      setActivityRuns(cloudActivityRuns);
      setShiftConfigs(cloudShiftConfigs);
      const currentCloudSchedules = cloudActivitySchedules.filter((item) => item.id !== "centro-traslado-apertura");
      const mergedActivitySchedules = [...currentCloudSchedules, ...defaultActivitySchedules.filter((preset) => !currentCloudSchedules.some((item) => item.id === preset.id))];
      setActivitySchedules(mergedActivitySchedules);
      const normalizedCleaning = cloudCleaningRole.map((row) => ({ ...row, branch: row.branch || "Matriz" as const }));
      const mergedCleaning = [...normalizedCleaning, ...defaultCleaningRole.filter((preset)=>preset.branch==="Sucursal Centro"&&!normalizedCleaning.some((row)=>row.branch===preset.branch&&row.activity===preset.activity))];
      setCleaningRole(mergedCleaning);
      setWorkLocations(cloudWorkLocations);
      setSlaReviews(cloudSlaReviews);
      setStoreOpeningChecks(cloudStoreOpeningChecks);
      setCleaningEvaluations(cloudCleaningEvaluations);
      setDataHydrated(true);
    };
    void hydrate().catch(error => {
      if (!cancelled) setHydrationError(error instanceof Error ? error.message : "No se pudo conectar con el servidor.");
    });
    return () => { cancelled = true; };
  }, [isAuthenticated, hydrationAttempt]);

  useEffect(() => {
    if (!isAuthenticated || !dataHydrated) return;
    let active = true;
    let busy = false;
    const refreshAssignments = async () => {
      if (busy || document.visibilityState === "hidden" || Date.now() - lastCloudMutationAt < 12000) return;
      busy = true;
      const version = lastCloudMutationAt;
      try {
        const [tasks, runs, requests, instances] = await Promise.all([
          cloudRefreshChanged<DailyTask[]>("xoxo.dailyTasks"),
          cloudRefreshChanged<ActivityRun[]>("xoxo.activityRuns"),
          cloudRefreshChanged<InternalRequest[]>("xoxo.internalRequests"),
          cloudRefreshChanged<ProcessInstance[]>("xoxo.processInstances"),
        ]);
        if (!active || version !== lastCloudMutationAt) {
          invalidateCloudRefreshTokens();
          return;
        }
        if (tasks) setDailyTasks(tasks);
        if (runs) setActivityRuns(runs);
        if (requests) setInternalRequests(requests);
        if (instances) setProcessInstances(instances);
      } catch (error) {
        console.error("No se pudo consultar las asignaciones", error);
      } finally { busy = false; }
    };
    const interval = window.setInterval(() => void refreshAssignments(), 15000);
    return () => { active = false; window.clearInterval(interval); };
  }, [isAuthenticated, dataHydrated]);

  useEffect(() => {
    if (!isAuthenticated || !dataHydrated) { setAttendanceSyncState({checkedAt:"",error:""}); setAttendanceReceipt({busy:false,error:false,message:"",phase:""}); attendancePunchBusy.current=false; return; }
    const reader = attendanceReader(() => readAttendanceDay<Attendance>(attendanceDay), rows => {
      setAttendance(previous => {
        const next = [...previous.filter(row => row.date !== attendanceDay), ...rows];
        try { window.localStorage.setItem("xoxo.attendance", JSON.stringify(next)); } catch { /* Server confirmation is independent of browser storage. */ }
        return next;
      });
      setAttendanceSyncState({checkedAt:new Date().toISOString(),error:""});
      setAttendanceReceipt(previous => {
        const phase=previous.phase;const own=rows.find(row=>row.employeeId===activeId);
        if(previous.error&&(phase==="in"||phase==="out")&&isConfirmedPunch(own,activeId,attendanceDay,phase)) return {busy:false,error:false,phase,message:`${phase==="in"?"Entrada":"Salida"} confirmada en el servidor: ${own[phase]}. Se verificó al recuperar la conexión.`};
        return previous;
      });
    }, error => setAttendanceSyncState(previous => ({...previous,error:error instanceof Error?error.message:"No se pudo verificar la asistencia."})));
    attendanceReaderRef.current = reader;
    const refresh = () => { if (document.visibilityState !== "hidden") void reader.refresh(); };
    const onSync = (event: Event) => { const detail=(event as CustomEvent<{key?:string;error?:string}>).detail; if(!detail?.error&&(!detail?.key||detail.key==="xoxo.attendance")) refresh(); };
    refresh(); const timer=window.setInterval(refresh,15000);
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);window.addEventListener("xoxo-sync",onSync);document.addEventListener("visibilitychange",refresh);
    return () => { reader.stop(); if(attendanceReaderRef.current===reader)attendanceReaderRef.current=null;clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);window.removeEventListener("xoxo-sync",onSync);document.removeEventListener("visibilitychange",refresh); };
  }, [isAuthenticated,dataHydrated,attendanceDay,activeId]);

  useEffect(() => {
    if (!isAuthenticated || !dataHydrated) return;
    let refreshing = false;
    const refreshOperationalState = async () => {
      if (refreshing) return;
      // Las evidencias incluyen fotografías en base64. No descargar todos los
      // módulos mientras la pestaña está oculta: esto agotaba el egress del plan.
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastCloudMutationAt < 12000) return;
      refreshing = true;
      const mutationAtRefreshStart = lastCloudMutationAt;
      try {
        const [latestTasks, latestProcesses, latestRequests, latestCashSessions, latestOpeningChecks, latestActivityRuns, latestWorkLocations, latestClosures, latestCollaborators, latestCleaningRole, latestSlaReviews] = await Promise.all([
          cloudRefresh<DailyTask[]>("xoxo.dailyTasks"),
          cloudRefresh<ProcessInstance[]>("xoxo.processInstances"),
          cloudRefresh<InternalRequest[]>("xoxo.internalRequests"),
          cloudRefresh<CashSession[]>("xoxo.cashSessions"),
          cloudRefresh<StoreOpeningCheck[]>("xoxo.storeOpeningChecks"),
          cloudRefresh<ActivityRun[]>("xoxo.activityRuns"),
          cloudRefresh<WorkLocation[]>("xoxo.workLocations"),
          cloudRefresh<DailyClosure[]>("xoxo.dailyClosures"),
          // Directorio y aseo también deben llegar a todas las sesiones abiertas: si un
          // director cambia un nombre, el resto de las pantallas ya conectadas deben
          // reflejarlo sin necesidad de cerrar sesión.
          cloudRefresh<Employee[]>("xoxo.collaborators"),
          cloudRefresh<CleaningRole[]>("xoxo.cleaningRole"),
          cloudRefresh<SlaReview[]>("xoxo.slaReviews"),
        ]);
        // A refresh started before a local edit must not replace that edit.
        if (lastCloudMutationAt !== mutationAtRefreshStart) return;
        if (latestTasks) setDailyTasks(latestTasks);
        if (latestProcesses) setProcessInstances(latestProcesses);
        if (latestRequests) setInternalRequests(latestRequests);
        if (latestCashSessions) setCashSessions(latestCashSessions);
        if (latestOpeningChecks) setStoreOpeningChecks(latestOpeningChecks);
        if (latestActivityRuns) setActivityRuns(latestActivityRuns);
        if (latestWorkLocations) setWorkLocations(latestWorkLocations);
        if (latestClosures) setDailyClosures(latestClosures);
        if (latestCollaborators) setCollaborators(latestCollaborators);
        if (latestCleaningRole) setCleaningRole(latestCleaningRole);
        if (latestSlaReviews) setSlaReviews(latestSlaReviews);
      } finally {
        refreshing = false;
      }
    };
    // Initial hydration already fetched these modules. Refresh only on the timer or focus.
    // Antes eran 8 segundos (450 consultas/hora por sesión). Cinco minutos son
    // suficientes como respaldo; los cambios propios se muestran de inmediato.
    const interval = window.setInterval(() => void refreshOperationalState(), 5 * 60 * 1000);
    const refreshOnFocus = () => {
      if (Date.now() - lastCloudMutationAt > 30000) void refreshOperationalState();
    };
    const flushOnOnline = () => void flushPendingCloudSaves();
    const retryInterval = window.setInterval(flushOnOnline, 30000);
    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("online", flushOnOnline);
    return () => {
      window.clearInterval(interval);
      window.clearInterval(retryInterval);
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("online", flushOnOnline);
    };
  }, [isAuthenticated, dataHydrated]);

  const user = collaborators.find((employee) => employee.id === activeId) ?? collaborators[0] ?? defaultEmployees[2];
  useEffect(() => {
    if (isAuthenticated && !canAccessView(user, view)) setView("panel");
  }, [isAuthenticated, user.role, view]);
  const visibleEmployees = canViewAll(user)
    ? collaborators
    : collaborators.filter((employee) => employee.branch === user.branch || employee.id === user.id);
  const today = todayKey();
  const myAttendance = attendance.find((entry) => entry.employeeId === user.id && entry.date === today);
  const myEval = useMemo(() => {
    const dayEvaluations = evaluations.filter((entry) => entry.date === today);
    const own = dayEvaluations.find((entry) => entry.employeeId === user.id);
    if (!own) return undefined;
    const average = own.scores.reduce((sum, value) => sum + value, 0) / own.scores.length;
    return { ...own, average, rate: commissionRate(average, own.salesGoal, own.personalSales) };
  }, [evaluations, today, user.id]);
  const shiftMap = Object.fromEntries(shiftConfigs.map((shift) => [shift.key, shift])) as Record<string, ShiftConfig>;
  const currentWorkLocation = workLocations.find((item) => item.employeeId === user.id && item.date === today)?.location ?? user.branch;
  const canSeeCentro = canShowCentroOperation(user,currentWorkLocation);
  useEffect(()=>{if(view === "operacion-centro" && !canSeeCentro)setView("panel");},[view,canSeeCentro]);
  const scopeRows = <T extends object,>(rows: T[]): T[] => canViewAll(user) ? rows : rows.filter(row => recordInBranch(row, currentWorkLocation, collaborators, workLocations));
  useEffect(() => {
    if (!isAuthenticated || canViewAll(user)) return;
    const ownTeam = collaborators.filter(employee => employee.branch === user.branch);
    if (!ownTeam.some(employee => employee.id === cleaningTargetId)) setCleaningTargetId(ownTeam[0]?.id ?? "");
    if (!ownTeam.some(employee => employee.id === targetEvalId && canAssign(user, employee))) setTargetEvalId(ownTeam.find(employee => canAssign(user, employee))?.id ?? "");
  }, [isAuthenticated, user.id, user.branch, collaborators, cleaningTargetId, targetEvalId]);


  const centroArrival = useRef("");
  useEffect(() => {
    if (!isAuthenticated || currentWorkLocation !== "Sucursal Centro" || !myAttendance?.in || myAttendance.out) return;
    const arrivalKey = `${today}-${user.id}`;
    if (centroArrival.current !== arrivalKey) { centroArrival.current = arrivalKey; setView("operacion-centro"); }
  }, [isAuthenticated, currentWorkLocation, myAttendance?.in, myAttendance?.out, today, user.id]);
  useEffect(() => {
    if (!isAuthenticated || !dataHydrated) return;
    let alive = true;
    let reading = false;
    const refresh = async () => {
      if (reading || document.visibilityState === "hidden") return;
      reading = true;
      try {
      const next = await cloudRefresh<WorkLocation[]>("xoxo.workLocations");
      if (alive && next) setWorkLocations(next);
      } finally { reading = false; }
    };
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail?.error && ["xoxo.collaborators", "xoxo.workLocations"].includes(detail?.key)) {
        void refresh();
        window.dispatchEvent(new Event("centro-refresh"));
        window.dispatchEvent(new Event("calendar-refresh"));
      }
    };
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("xoxo-sync", onSync);
    return () => { alive = false; clearInterval(timer); window.removeEventListener("xoxo-sync", onSync); };
  }, [isAuthenticated, dataHydrated]);
  const effectiveCleaningRows = useMatrizCleaningRows(cleaningRole, isAuthenticated, user.id, today);
  const currentCleaningAssignment = getEditableCleaningAssignment(user, effectiveCleaningRows, currentWorkLocation);
  const currentCleaningRow = getEditableCleaningRow(user, effectiveCleaningRows, currentWorkLocation);
  const userTasks = dailyTasks.filter((task) => task.employeeId === user.id && task.date === today);

  const persistCollaborators = (next: Employee[]) => {
    const sanitized = next.map((employee) => {
      const copy = { ...employee } as Employee & { password?: string };
      delete copy.password;
      return copy;
    });
    const renamed = sanitized
      .map((employee) => ({ before: collaborators.find((current) => current.id === employee.id)?.name, after: employee.name }))
      .filter((item) => item.before && item.before !== item.after) as { before: string; after: string }[];
    if (renamed.length) {
      const updatedCleaning = cleaningRole.map((row) => ({
        ...row,
        assignments: Object.fromEntries(Object.entries(row.assignments).map(([day, assigned]) => {
          const names = assigned.split("/").map((name) => name.trim()).filter(Boolean).map((name) => renamed.find((item) => item.before.toLowerCase() === name.toLowerCase())?.after || name);
          return [day, names.join(" / ")];
        })),
      }));
      setCleaningRole(updatedCleaning);
      save("xoxo.cleaningRole", updatedCleaning);
    }
    setCollaborators(sanitized);
    save("xoxo.collaborators", sanitized);
  };

  const submitLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginError("");
    try {
      const session = await signIn(loginId, loginPassword);
      const employeeNumber = sessionEmployeeNumber(session);
      if (!session || !employeeNumber) throw new Error("Usuario sin numero de colaborador configurado.");
      setActiveId(employeeNumber);
      setIsAuthenticated(true);
      setLoginPassword("");
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      setLoginError(
        message.includes("fetch") || message.includes("conectar") || message.includes("network") || message.includes("servidor") || message.includes("503")
          ? "El servidor de acceso está temporalmente fuera de servicio. El sistema ya reintentó 3 veces; vuelve a intentarlo en unos minutos."
          : "Numero de colaborador o contrasena incorrecta.",
      );
    }
  };

  const logout = async () => {
    await signOut();
    clearLegacyLocalCache();
    setIsAuthenticated(false);
    setLoginPassword("");
    setLoginId(activeId);
  };

  const persistDailyTasks = (next: DailyTask[]) => {
    setDailyTasks(next);
    save("xoxo.dailyTasks", next);
  };

  // Asignar/quitar actividad directamente desde el panel de inicio (tabla de equipo), sin
  // pasar por la pantalla de Tareas. Sólo lo usan roles con canGovern.
  const addQuickTask = (employeeId: string, title: string, notes: string, affectsEvaluation: boolean) => {
    const recipient = collaborators.find((person) => person.id === employeeId);
    if (!recipient || !canAssign(user, recipient) || !title.trim()) return "No puedes asignar una tarea a este colaborador.";
    const start = workTimeAt();
    const endMinutes = Math.min(23 * 60 + 59, timeToMinutes(start) + 60);
    const end = `${String(Math.floor(endMinutes / 60)).padStart(2, "0")}:${String(endMinutes % 60).padStart(2, "0")}`;
    const scheduleError = taskScheduleError({ employeeId, date: today, start, end }, dailyTasks);
    if (scheduleError) return scheduleError;
    const next: DailyTask[] = [
      ...dailyTasks,
      {
        id: crypto.randomUUID(), title, employeeId, assignedById: user.id, assignedAt: new Date().toISOString(),
        date: today, start, end, status: "Pendiente", priority: "Media",
        notes: notes || "Actividad asignada desde el panel de inicio.",
        currentStep: "Asignada", employeeComment: "", supervisorComment: "", incidentNote: "",
        paused: false, approvalStatus: "No requerida", requiresPhoto: false, affectsEvaluation,
      },
    ];
    persistDailyTasks(next);
    return "";
  };

  const removingTasks = useRef(new Set<string>());
  const removeTaskWithDecision = async (task: DailyTask, decision: "Sin efecto" | "Penalizar", note: string) => {
    if (removingTasks.current.has(task.id)) return;
    removingTasks.current.add(task.id);
    lastCloudMutationAt = Date.now();
    try {
      await archiveCloudTask(task.id, `${decision}: ${note.trim() || "Retirada desde Tareas"}`);
      lastCloudMutationAt = Date.now();
      setDailyTasks(current => {
        const next = current.filter(item => item.id !== task.id);
        try { localStorage.setItem("xoxo.dailyTasks", JSON.stringify(next)); } catch { /* cloud is authoritative */ }
        return next;
      });
      setSyncErrors(current => ({ ...current, "xoxo.dailyTasks": "" }));
    if (decision === "Penalizar" && task.affectsEvaluation !== false) {
      reviewSla("Tarea", task.id, task.employeeId, "Incumplimiento", note || `Se retiró "${task.title}" sin cumplirse.`);
    }
    } catch (error) {
      setSyncErrors(current => ({ ...current, "xoxo.dailyTasks": `No se pudo quitar la tarea: ${error instanceof Error ? error.message : "Intenta nuevamente."}` }));
    } finally { removingTasks.current.delete(task.id); }
  };

  const persistProcessInstances = (next: ProcessInstance[]) => {
    setProcessInstances(next);
    save("xoxo.processInstances", next);
  };

  const updateAttendance = async (field: keyof Attendance) => {
    if (attendancePunchBusy.current) return;
    if (field === "in" || field === "out") {
      attendancePunchBusy.current=true;
      const requestSession=attendanceSessionRef.current;
      attendanceReaderRef.current?.invalidate();
      setAttendanceReceipt({busy:true,error:false,phase:field,message:field==="in"?"Preparando entrada y verificando ubicación… Mantén esta pantalla abierta.":"Enviando salida al servidor…"});
      try {
        const arrival = field === "in" ? await checkStoreLocation(currentWorkLocation) : null;
        if(requestSession!==attendanceSessionRef.current)return;
        setAttendanceReceipt({busy:true,error:false,phase:field,message:"Confirmando tu checada en el servidor…"});
        const data = await confirmAttendancePunch<Attendance>(user.id,today,field,arrival);
        if(requestSession!==attendanceSessionRef.current)return;
        attendanceReaderRef.current?.invalidate();
        setAttendance(previous => {
          const next = [...previous.filter(entry => !(entry.employeeId === user.id && entry.date === today)), data];
          try { window.localStorage.setItem("xoxo.attendance", JSON.stringify(next)); } catch { /* The punch is already on the server. */ }
          return next;
        });
        setAttendanceReceipt({busy:false,error:false,phase:field,message:`${field==="in"?"Entrada":"Salida"} confirmada en el servidor: ${data[field]}. No necesitas volver a registrarla en otro dispositivo.`});
        void attendanceReaderRef.current?.refresh();
        window.dispatchEvent(new Event("xoxo-work-preparation"));
        window.dispatchEvent(new CustomEvent("xoxo-sync",{detail:{key:"xoxo.attendance",error:""}}));
        window.dispatchEvent(new Event("centro-refresh"));
        if (field === "in" && currentWorkLocation === "Sucursal Centro") setView("operacion-centro");
      } catch (error) {
        if(requestSession!==attendanceSessionRef.current)return;
        setAttendanceReceipt({busy:false,error:true,phase:field,message:`No se pudo confirmar la checada: ${error instanceof Error?error.message:"Error de conexión"}. Verifica la recepción antes de volver a intentar.`});
        void attendanceReaderRef.current?.refresh();
      } finally { if(requestSession===attendanceSessionRef.current)attendancePunchBusy.current=false; }
      return;
    }
    const latest = await cloudRefresh<Attendance[]>("xoxo.attendance") ?? attendance;
    const existing = latest.find((entry) => entry.employeeId === user.id && entry.date === today) ?? myAttendance;
    const next = latest.filter((entry) => !(entry.employeeId === user.id && entry.date === today));
    next.push({ ...(existing ?? { employeeId: user.id, date: today }), [field]: timeNow() });
    setAttendance(next);
    save("xoxo.attendance", next);
  };

  // Registrar la entrada de otro colaborador cuando ya pasó la hora de autochecado (8:45),
  // por permisos, avisos o imprevistos ya autorizados. Sólo lo usan los 4 usuarios permitidos
  // (se restringe también en la interfaz que llama a esta función).
  const registerAttendanceFor = async (employeeId: string) => {
    const latest = await cloudRefresh<Attendance[]>("xoxo.attendance") ?? attendance;
    const existing = latest.find((entry) => entry.employeeId === employeeId && entry.date === today);
    const next = latest.filter((entry) => !(entry.employeeId === employeeId && entry.date === today));
    next.push({ ...(existing ?? { employeeId, date: today }), in: timeNow() });
    setAttendance(next);
    save("xoxo.attendance", next);
  };

  const submitEvaluation = () => {
    const target = collaborators.find(employee => employee.id === targetEvalId);
    if (!target || !canAssign(user, target)) return;
    const next = evaluations.filter(
      (entry) => !(entry.employeeId === targetEvalId && entry.evaluatorId === user.id && entry.date === today),
    );
    next.push({
      employeeId: targetEvalId,
      evaluatorId: user.id,
      date: today,
      scores,
      note,
      personalSales,
      salesGoal,
    });
    setEvaluations(next);
    save("xoxo.evaluations", next);
    setNote("");
    setPersonalSales(0);
  };

  // Calificacion de calidad de aseo por periodo (cada ~3 dias). Reemplaza la calificacion
  // previa del mismo superior para el mismo colaborador y periodo en vez de duplicarla.
  const submitCleaningEvaluation = () => {
    if (!canGradeCleaning(user) || !cleaningTargetId || cleaningPeriodStart > cleaningPeriodEnd || (!canViewAll(user) && collaborators.find(employee => employee.id === cleaningTargetId)?.branch !== user.branch)) return;
    const next = cleaningEvaluations.filter(
      (entry) =>
        !(
          entry.employeeId === cleaningTargetId &&
          entry.evaluatorId === user.id &&
          entry.periodStart === cleaningPeriodStart &&
          entry.periodEnd === cleaningPeriodEnd
        ),
    );
    next.push({
      employeeId: cleaningTargetId,
      evaluatorId: user.id,
      periodStart: cleaningPeriodStart,
      periodEnd: cleaningPeriodEnd,
      qualityScore: cleaningQualityScore,
      note: cleaningNote,
      createdAt: new Date().toISOString(),
    });
    setCleaningEvaluations(next);
    save("xoxo.cleaningEvaluations", next);
    const targetName = collaborators.find((employee) => employee.id === cleaningTargetId)?.name ?? cleaningTargetId;
    CLEANING_BOARD_DIRECTOR_IDS.filter((id) => id !== user.id).forEach((recipientId) => {
      escalate(
        `Calificación de aseo: ${targetName}`,
        `${user.name} calificó el aseo de ${targetName} del ${cleaningPeriodStart} al ${cleaningPeriodEnd} con ${cleaningQualityScore} puntos.${cleaningNote ? ` Nota: ${cleaningNote}` : ""}`,
        recipientId,
        "Media",
        user.id,
      );
    });
    setCleaningNote("");
    setCleaningQualityScore(10);
  };

  const addCashIncident = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = [
      ...cashIncidents,
      {
        id: crypto.randomUUID(),
        branch: user.branch,
        type: String(form.get("type")),
        amount: Number(form.get("amount")),
        recipient: String(form.get("recipient")),
        purpose: String(form.get("purpose")),
        paymentMethod: String(form.get("paymentMethod")),
        note: String(form.get("note")),
        ownerId: user.id,
        date: oaxacaDateKey(),
        folio: String(form.get("folio")),
        status: "Pendiente" as const,
        createdAt: new Date().toISOString(),
      },
    ];
    setCashIncidents(next);
    save("xoxo.cash", next);
    event.currentTarget.reset();
  };

  const assignWorkLocation = (employeeId: string, location: WorkLocation["location"]) => {
    const employee = collaborators.find(item => item.id === employeeId);
    if (!employee || !canGovern(user)) return;
    const previous = workLocations.find(item => item.employeeId === employeeId && item.date === today);
    const shift = shiftMap[employee.shift];
    const assignment: WorkLocation = { id: `${today}-${employeeId}`, employeeId, date: today, location, assignedById: user.id,
      start: previous?.start ?? shift.start, end: previous?.end ?? shift.end };
    const next = workLocations.filter((item) => !(item.employeeId === employeeId && item.date === today));
    next.push(assignment);
    setWorkLocations(next);
    save("xoxo.workLocations", next, [assignment]);
  };

  const pauseForPriority = (reason: string) => {
    const nextTasks = dailyTasks.map(task => task.employeeId === user.id && task.date === today && task.status === "En proceso"
      ? { ...task, status: "Pausada" as const, paused: true, pausedAt: new Date().toISOString(), pauseReason: reason, employeeComment: `${task.employeeComment ?? ""}\nPausa por ${reason}: ${new Date().toISOString()}. Conservar avance y retomar.`.trim() } : task);
    if (nextTasks.some((task, index) => task !== dailyTasks[index])) { setDailyTasks(nextTasks); save("xoxo.dailyTasks", nextTasks); }
    const nextRuns = activityRuns.map(run => run.employeeId === user.id && run.date === today && run.startedAt && !run.completedAt && !run.pausedAt
      ? { ...run, status: "Pausada" as const, pausedAt: new Date().toISOString(), pauseReason: reason, employeeComment: `${run.employeeComment ?? ""}\nPausa por ${reason}; retomar al terminar.`.trim() } : run);
    if (nextRuns.some((run, index) => run !== activityRuns[index])) { setActivityRuns(nextRuns); save("xoxo.activityRuns", nextRuns); }
  };
  const pauseAllForPriority = async (reason: string) => {
    if (priorityBusy) return;
    setPriorityBusy(true);
    pauseForPriority(reason);
    try {
      if (currentWorkLocation === "Sucursal Centro") {
        const context = await fetchCentroContext(today);
        for (const record of context.records.filter(r => r.owner_id === user.id && r.status === "En curso")) {
          await saveCentroRecord(today, record.task_id, record.version, "pause", record.data, reason);
        }
        window.dispatchEvent(new Event("centro-refresh"));
      }
      setSyncErrors(previous => ({ ...previous, "prioridad": "" }));
    } catch (e) { setSyncErrors(previous => ({ ...previous, "prioridad": e instanceof Error ? e.message : "No se confirmó la pausa de Centro." })); }
    finally { setPriorityBusy(false); }
  };

  const reviewSla = (sourceType: SlaReview["sourceType"], sourceId: string, employeeId: string, decision: SlaReview["decision"], note: string) => {
    const review: SlaReview = { id: crypto.randomUUID(), sourceType, sourceId, employeeId, date: today, decision, scoreImpact: decision === "Incumplimiento" ? -1 : 0, note, reviewedById: user.id, reviewedAt: new Date().toISOString() };
    const next = [...slaReviews.filter((item) => !(item.sourceType === sourceType && item.sourceId === sourceId)), review];
    setSlaReviews(next);
    save("xoxo.slaReviews", next);
  };

  const updateStoreOpening = async (branch: StoreOpeningCheck["branch"], patch: Partial<StoreOpeningCheck>) => {
    const latest = await cloudRefresh<StoreOpeningCheck[]>("xoxo.storeOpeningChecks") ?? storeOpeningChecks;
    const id = `${today}-${branch}`;
    const existing = latest.find((item)=>item.id===id) ?? { id, branch, date: today, minimumStaff:false, systemsReady:false, processComplete:false };
    const updated = { ...existing, ...patch, managerId: user.id };
    const next = [...latest.filter((item)=>item.id!==id), updated];
    // Conservar también los borrados explícitos (undefined se pierde en JSON).
    const fields = Object.fromEntries(Object.entries(patch).map(([field, value]) => [field, value ?? null]));
    try {
      await cloudSave("xoxo.storeOpeningChecks", next, [{ ...fields, id, branch, date: today, managerId: user.id }]);
      const confirmed = await cloudRefresh<StoreOpeningCheck[]>("xoxo.storeOpeningChecks");
      setStoreOpeningChecks(confirmed ?? next);
      if ("openedAt" in patch && confirmed) patch = { ...patch, openedAt: confirmed.find(row => row.id === id)?.openedAt };
      window.dispatchEvent(new Event("matriz-opening-refresh"));
    } catch (error) { window.alert(`No se confirmó el cambio de apertura: ${error instanceof Error ? error.message : "Sin conexión"}`); return; }

    // El gerente autoriza la apertura final (openedAt) sólo cuando ya se hizo el checklist
    // completo (puertas, personal, cajera + ERP Visorus, sistemas). Si eso ocurre entre 8:00
    // y 8:15, se reconoce con +1 punto a quienes participaron y a todo el personal que ya
    // se había registrado; si se abre fuera de esa ventana o se reabre el checklist, no
    // aplica bono y se retira cualquier reconocimiento previo de esa apertura.
    if ("openedAt" in patch) {
      const latestSla = await cloudRefresh<SlaReview[]>("xoxo.slaReviews") ?? slaReviews;
      const withoutPrevious = latestSla.filter((item) => !(item.sourceType === "Apertura" && item.sourceId === id));
      if (patch.openedAt) {
        const onTime = (() => {
          const minutes = minutesOfDayMx(patch.openedAt!);
          return branch === "Sucursal Centro" ? minutes >= 8 * 60 + 45 && minutes <= 9 * 60 : minutes >= OPENING_WINDOW_START && minutes <= OPENING_WINDOW_END;
        })();
        if (onTime) {
          const attendedIds = attendance
            .filter((entry) => entry.date === today && entry.in && !entry.out && (workLocations.find(item => item.employeeId === entry.employeeId && item.date === today)?.location ?? collaborators.find((employee) => employee.id === entry.employeeId)?.branch) === branch)
            .map((entry) => entry.employeeId);
          const participantIds = Array.from(new Set([...attendedIds, existing.doorsOpenedById, existing.cashierAuthorizedById, user.id].filter(Boolean))) as string[];
          const grantedAt = new Date().toISOString();
          const bonuses: SlaReview[] = participantIds.map((employeeId) => ({
            id: crypto.randomUUID(),
            sourceType: "Apertura",
            sourceId: id,
            employeeId,
            date: today,
            decision: "Reconocimiento",
            scoreImpact: 1,
            note: `Apertura puntual de ${branch}: checklist completo entre ${branch === "Sucursal Centro" ? "8:45 y 9:00" : "8:00 y 8:15"}.`,
            reviewedById: user.id,
            reviewedAt: grantedAt,
          }));
          const nextSla = [...withoutPrevious, ...bonuses];
          setSlaReviews(nextSla);
          save("xoxo.slaReviews", nextSla);
        } else if (withoutPrevious.length !== latestSla.length) {
          setSlaReviews(withoutPrevious);
          save("xoxo.slaReviews", withoutPrevious);
        }
      } else if (withoutPrevious.length !== latestSla.length) {
        setSlaReviews(withoutPrevious);
        save("xoxo.slaReviews", withoutPrevious);
      }
    }
  };

  const addCashOpening = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const branch = String(form.get("branch") || user.branch);
    const date = String(form.get("date") || today);
    if (cashSessions.some((session) => session.branch === branch && session.date === date && session.status === "Abierta")) return;
    const next: CashSession[] = [{
      id: crypto.randomUUID(), branch, date, openedById: user.id,
      openingFund: Number(form.get("openingFund")), openedAt: new Date().toISOString(),
      status: "Abierta", notes: String(form.get("notes")),
    }, ...cashSessions];
    setCashSessions(next);
    save("xoxo.cashSessions", next);
    // cash_session_records sólo lo puede leer quien la abrió, la gerencia de esa sucursal o
    // dirección; el resto del personal (auxiliares, cajeras de otra caja) necesita saber que
    // la tienda ya abrió, así que se refleja también en el checklist (app_state), que sí es
    // visible para todos.
    if (branch === "Matriz" || branch === "Sucursal Centro") {
      void updateStoreOpening(branch, { cashOpenConfirmedAt: new Date().toISOString(), cashOpenConfirmedById: user.id });
    }
    event.currentTarget.reset();
  };

  const addCashCut = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const erpSales = Number(form.get("erpSales"));
    const cardTotal = Number(form.get("cardTotal"));
    const transferTotal = Number(form.get("transferTotal"));
    const withdrawals = Number(form.get("withdrawals"));
    const providerPayments = Number(form.get("providerPayments"));
    const operationalExpenses = Number(form.get("operationalExpenses"));
    const cashCounted = Number(form.get("cashCounted"));
    const branch = String(form.get("branch") || user.branch);
    const date = String(form.get("date") || today);
    const openSession = cashSessions.find((session) => session.branch === branch && session.date === date && session.status === "Abierta");
    if (!openSession) return;
    const openingFund = openSession.openingFund;
    const cashAdditions = cashIncidents.filter((item) => item.branch === branch && item.date === date && item.type === "Ingreso adicional de efectivo" && item.status !== "Rechazado").reduce((sum,item)=>sum+item.amount,0);
    const expectedCash = openingFund + cashAdditions + erpSales - cardTotal - transferTotal - withdrawals - providerPayments - operationalExpenses;
    const difference = cashCounted - expectedCash;
    const next = [
      {
        id: crypto.randomUUID(),
        branch,
        date,
        cashierId: user.id,
        erpSales,
        cardTotal,
        transferTotal,
        withdrawals,
        providerPayments,
        operationalExpenses,
        cashCounted,
        expectedCash,
        difference,
        matches: Math.abs(difference) < 1,
        incident: String(form.get("incident")),
        notes: String(form.get("notes")),
        openingFund,
        status: "Pendiente" as const,
      },
      ...cashCuts,
    ];
    setCashCuts(next);
    save("xoxo.cashCuts", next);
    const cutId = next[0].id;
    const nextSessions: CashSession[] = cashSessions.map((session) => session.id === openSession.id
      ? { ...session, status: "Cerrada", cutId, closedAt: new Date().toISOString() }
      : session);
    setCashSessions(nextSessions);
    save("xoxo.cashSessions", nextSessions);
    event.currentTarget.reset();
  };

  const reviewCashCut = (id: string, status: "Aprobado" | "Rechazado") => {
    const reviewedAt = new Date().toISOString();
    const nextCuts = cashCuts.map((cut) => cut.id === id ? { ...cut, status, reviewedById: user.id, reviewedAt } : cut);
    setCashCuts(nextCuts);
    save("xoxo.cashCuts", nextCuts);
    if (status === "Aprobado") {
      const nextSessions: CashSession[] = cashSessions.map((session) => session.cutId === id
        ? { ...session, status: "Aprobada", approvedById: user.id, approvedAt: reviewedAt }
        : session);
      setCashSessions(nextSessions);
      save("xoxo.cashSessions", nextSessions);
    }
  };

  const reviewCashIncident = (id: string, status: "Aprobado" | "Rechazado") => {
    const reviewed = cashIncidents.find((item) => item.id === id);
    const next = cashIncidents.map((item) => item.id === id
      ? { ...item, status, approvedById: user.id, approvedAt: new Date().toISOString() }
      : item);
    setCashIncidents(next);
    save("xoxo.cash", next);
    if (reviewed?.payableId) {
      const nextPayables: Payable[] = payables.map((payable) => {
        if (payable.id !== reviewed.payableId) return payable;
        if (status === "Rechazado") return { ...payable, status: payable.paidAmount > 0 ? "Parcial" : "Pendiente" };
        const paidAmount = Math.min(payable.amount, payable.paidAmount + reviewed.amount);
        return { ...payable, paidAmount, status: paidAmount >= payable.amount ? "Pagada" : "Parcial" };
      });
      setPayables(nextPayables);
      save("xoxo.payables", nextPayables);
      if (status === "Aprobado" && reviewed.bankAccountId) {
        const payable = payables.find((item) => item.id === reviewed.payableId);
        const transaction: BankTransaction = {
          id: crypto.randomUUID(), date: reviewed.date, type: "Pago a proveedor",
          bankAccountId: reviewed.bankAccountId, amount: reviewed.amount,
          supplierId: payable?.supplierId, payableId: reviewed.payableId,
          invoice: payable?.invoice || reviewed.folio, concept: payable?.concept || reviewed.purpose || "Pago a proveedor",
          hasInvoice: payable?.hasInvoice ?? true, deductible: payable?.deductible ?? false,
          counterparty: reviewed.recipient || "Proveedor", reference: reviewed.folio,
          branch: reviewed.branch, ownerId: user.id, createdAt: new Date().toISOString(),
          category: "Pago a proveedores", reconciled: false,
        };
        const nextTransactions = [...bankTransactions, transaction];
        setBankTransactions(nextTransactions); save("xoxo.bankTransactions", nextTransactions);
      }
    }
  };

  const addSupplier = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next: Supplier[] = [...suppliers, {
      id: crypto.randomUUID(), name: String(form.get("name")), taxId: String(form.get("taxId")),
      contact: String(form.get("contact")), phone: String(form.get("phone")),
      paymentTermsDays: Number(form.get("paymentTermsDays")), branch: String(form.get("branch") || user.branch),
      status: "Activo", createdById: user.id, createdAt: new Date().toISOString(),
    }];
    setSuppliers(next); save("xoxo.suppliers", next); event.currentTarget.reset();
  };

  const addPayable = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const issueDate = String(form.get("issueDate"));
    const creditDays = Number(form.get("creditDays"));
    const explicitDueDate = String(form.get("dueDate"));
    const calculatedDue = new Date(`${issueDate}T12:00:00`);
    calculatedDue.setDate(calculatedDue.getDate() + creditDays);
    const dueDate = explicitDueDate || calculatedDue.toISOString().slice(0, 10);
    const next: Payable[] = [{
      id: crypto.randomUUID(), supplierId: String(form.get("supplierId")), invoice: String(form.get("invoice")),
      concept: String(form.get("concept")), branch: String(form.get("branch") || user.branch),
      issueDate, dueDate, amount: Number(form.get("amount")), paidAmount: 0,
      status: dueDate < today ? "Vencida" : "Pendiente", ownerId: user.id,
      notes: String(form.get("notes")), createdAt: new Date().toISOString(),
      hasInvoice: form.get("hasInvoice") === "on", deductible: form.get("deductible") === "on", creditDays,
    }, ...payables];
    setPayables(next); save("xoxo.payables", next); event.currentTarget.reset();
  };

  const requestPayablePayment = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payableId = String(form.get("payableId"));
    const payable = payables.find((item) => item.id === payableId);
    if (!payable) return;
    const amount = Number(form.get("amount"));
    const incident: CashIncident = {
      id: crypto.randomUUID(), branch: payable.branch, type: "Pago a proveedor", amount,
      recipient: suppliers.find((supplier) => supplier.id === payable.supplierId)?.name,
      purpose: payable.concept, paymentMethod: String(form.get("paymentMethod")),
      note: String(form.get("note")), ownerId: user.id, date: today, folio: String(form.get("folio")),
      status: "Pendiente", createdAt: new Date().toISOString(), payableId,
      bankAccountId: String(form.get("bankAccountId")),
    };
    const nextCash = [...cashIncidents, incident]; setCashIncidents(nextCash); save("xoxo.cash", nextCash);
    const nextPayables: Payable[] = payables.map((item) => item.id === payableId ? { ...item, status: "Pago pendiente" } : item);
    setPayables(nextPayables); save("xoxo.payables", nextPayables); event.currentTarget.reset();
  };

  const addBankAccount = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const next: BankAccount[] = [...bankAccounts, {
      id: crypto.randomUUID(), bank: String(form.get("bank")), accountName: String(form.get("accountName")),
      lastFour: String(form.get("lastFour")), openingBalance: Number(form.get("openingBalance")),
      branch: String(form.get("branch") || user.branch), status: "Activa", createdById: user.id, createdAt: new Date().toISOString(),
    }];
    setBankAccounts(next); save("xoxo.bankAccounts", next); event.currentTarget.reset();
  };

  const addBankTransaction = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const next: BankTransaction[] = [{
      id: crypto.randomUUID(), date: String(form.get("date")), type: String(form.get("type")) as BankTransaction["type"],
      bankAccountId: String(form.get("bankAccountId")), destinationBankAccountId: String(form.get("destinationBankAccountId")) || undefined,
      amount: Number(form.get("amount")), supplierId: String(form.get("supplierId")) || undefined,
      invoice: String(form.get("invoice")), concept: String(form.get("concept")),
      hasInvoice: form.get("hasInvoice") === "on", deductible: form.get("deductible") === "on",
      counterparty: String(form.get("counterparty")), reference: String(form.get("reference")),
      branch: String(form.get("branch") || user.branch), ownerId: user.id, createdAt: new Date().toISOString(),
      category: String(form.get("category") || "Sin clasificar"), reconciled: false,
    }, ...bankTransactions];
    setBankTransactions(next); save("xoxo.bankTransactions", next); event.currentTarget.reset();
  };

  const importBankTransactions = async (file: File) => {
    const text = await file.text();
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return;
    const headers = lines[0].split(",").map((value) => value.trim().toLowerCase());
    const valueAt = (values: string[], name: string) => values[headers.indexOf(name)]?.trim() || "";
    const imported: BankTransaction[] = lines.slice(1).map((line) => {
      const values = line.split(",").map((value) => value.replace(/^"|"$/g, ""));
      const bankName = valueAt(values, "banco");
      const account = bankAccounts.find((item) => `${item.bank} ${item.lastFour}`.toLowerCase().includes(bankName.toLowerCase()));
      return {
        id: crypto.randomUUID(), date: valueAt(values, "fecha"),
        type: (valueAt(values, "tipo") || "Gasto operativo") as BankTransaction["type"],
        bankAccountId: account?.id || "sin-cuenta", amount: Number(valueAt(values, "monto")),
        supplierId: suppliers.find((item) => item.name.toLowerCase() === valueAt(values, "proveedor").toLowerCase())?.id,
        invoice: valueAt(values, "factura"), concept: valueAt(values, "concepto"),
        hasInvoice: ["si","sí","true","1"].includes(valueAt(values, "tiene_factura").toLowerCase()),
        deductible: ["si","sí","true","1"].includes(valueAt(values, "deducible").toLowerCase()),
        counterparty: valueAt(values, "proveedor") || valueAt(values, "contraparte"),
        reference: valueAt(values, "referencia"), branch: valueAt(values, "sucursal") || user.branch,
        ownerId: user.id, createdAt: new Date().toISOString(),
        category: valueAt(values, "categoria") || "Sin clasificar",
        reconciled: ["si","sí","true","1"].includes(valueAt(values, "conciliado").toLowerCase()),
      };
    }).filter((item) => item.date && item.amount > 0 && item.bankAccountId !== "sin-cuenta");
    const next = [...imported, ...bankTransactions]; setBankTransactions(next); save("xoxo.bankTransactions", next);
  };

  const toggleBankReconciliation = (transactionId: string) => {
    const next = bankTransactions.map((item) => item.id === transactionId ? {
      ...item, reconciled: !item.reconciled,
      reconciledAt: !item.reconciled ? new Date().toISOString() : undefined,
      reconciledById: !item.reconciled ? user.id : undefined,
    } : item);
    setBankTransactions(next); save("xoxo.bankTransactions", next);
  };

  const addMonthlyBudget = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const month = String(form.get("month")); const category = String(form.get("category")); const branch = String(form.get("branch") || user.branch);
    const existing = monthlyBudgets.find((item) => item.month === month && item.category === category && item.branch === branch);
    const budget: MonthlyBudget = { id: existing?.id || crypto.randomUUID(), date: `${month}-01`, month, category, amount: Number(form.get("amount")), branch, ownerId: user.id, createdAt: existing?.createdAt || new Date().toISOString() };
    const next = existing ? monthlyBudgets.map((item) => item.id === existing.id ? budget : item) : [budget, ...monthlyBudgets];
    setMonthlyBudgets(next); save("xoxo.monthlyBudgets", next); event.currentTarget.reset();
  };

  const saveKpiRecord = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const frequency = String(form.get("frequency")) as KpiRecord["frequency"];
    const period = kpiPeriod(String(form.get("periodStart")), frequency);
    const month = period.start.slice(0, 7); const name = String(form.get("name")).trim(); const employeeId = String(form.get("employeeId")) || undefined; const branch = String(form.get("branch") || user.branch);
    const existing = kpiRecords.find((item) => item.periodStart === period.start && item.periodEnd === period.end && item.frequency === frequency && item.role === String(form.get("role")) && item.name === name && item.employeeId === employeeId && item.branch === branch);
    const record: KpiRecord = {
      id: existing?.id || crypto.randomUUID(), date: period.start, periodStart: period.start, periodEnd: period.end, month, name, area: String(form.get("area")),
      role: String(form.get("role")) as KpiRecord["role"], employeeId, branch,
      target: Number(form.get("target")), actual: Number(form.get("actual")), unit: String(form.get("unit")),
      direction: String(form.get("direction")) as KpiRecord["direction"], frequency: String(form.get("frequency")) as KpiRecord["frequency"],
      ownerId: user.id, notes: String(form.get("notes")), createdAt: existing?.createdAt || new Date().toISOString(),
    };
    const next = existing ? kpiRecords.map((item) => item.id === existing.id ? record : item) : [record, ...kpiRecords];
    setKpiRecords(next); save("xoxo.kpiRecords", next); event.currentTarget.reset();
  };

  const startProcessAudit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); const process = processes.find((item)=>item.id===String(form.get("processId"))); if(!process) return;
    const audit: ProcessAudit = { id: crypto.randomUUID(), date: String(form.get("date")), processId: process.id, processName: process.name, branch: String(form.get("branch")||user.branch), auditorId: user.id, responsibleId: String(form.get("responsibleId")), status: "Abierta", notes: String(form.get("notes")), createdAt: new Date().toISOString(), checks: process.steps.map((step)=>({title:step.title,result:"Pendiente",finding:"",correctiveAction:"",dueDate:"",closed:false})) };
    const next=[audit,...processAudits]; setProcessAudits(next); save("xoxo.processAudits",next); event.currentTarget.reset();
  };

  const updateProcessAudit = (audit: ProcessAudit) => {
    const failed = audit.checks.some((check)=>check.result==="No cumple"&&!check.closed); const pending = audit.checks.some((check)=>check.result==="Pendiente");
    const updated={...audit,status:(pending?"Abierta":failed?"En corrección":"Cerrada") as ProcessAudit["status"]};
    const next=processAudits.map((item)=>item.id===updated.id?updated:item); setProcessAudits(next); save("xoxo.processAudits",next);
  };

  const startBranchOpening = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form=new FormData(event.currentTarget); const targetDate=String(form.get("targetDate"));
    const template=[
      ["Estrategia","Validar estudio de mercado y zona"],["Legal","Constituir permisos, licencias y contratos"],["Local","Firmar contrato y recibir inmueble"],["Local","Completar adecuaciones, señalización y seguridad"],["Tecnología","Instalar internet, POS, ERP, cámaras e impresoras"],["Finanzas","Abrir cuentas, cajas y fondos autorizados"],["Personal","Definir plantilla y contratar responsables"],["Personal","Capacitar puestos, procesos y seguridad"],["Inventario","Definir surtido y presupuesto inicial"],["Inventario","Recibir, contar, etiquetar y acomodar mercancía"],["Proveedores","Activar proveedores y condiciones comerciales"],["Operación","Probar apertura, venta, entrega, devolución y cierre"],["Marketing","Ejecutar campaña de apertura local"],["Auditoría","Realizar auditoría preapertura"],["Dirección","Autorizar apertura al público"]
    ];
    const opening:BranchOpening={id:crypto.randomUUID(),date:todayKey(),name:String(form.get("name")),city:String(form.get("city")),address:String(form.get("address")),targetDate,managerId:String(form.get("managerId")),ownerId:user.id,status:"Planeación",investmentBudget:Number(form.get("investmentBudget")),actualInvestment:0,breakEvenMonthly:Number(form.get("breakEvenMonthly")),notes:String(form.get("notes")),createdAt:new Date().toISOString(),steps:template.map(([stage,title])=>({stage,title,responsibleId:"",dueDate:targetDate,budget:0,actual:0,done:false,evidence:""}))};
    const next=[opening,...branchOpenings];setBranchOpenings(next);save("xoxo.branchOpenings",next);event.currentTarget.reset();
  };

  const updateBranchOpening = (opening: BranchOpening) => {
    const actualInvestment=opening.steps.reduce((sum,step)=>sum+step.actual,0); const allDone=opening.steps.every((step)=>step.done);
    const updated={...opening,actualInvestment,status:(allDone&&opening.status!=="Abierta"?"Lista para abrir":opening.status) as BranchOpening["status"]};
    const next=branchOpenings.map((item)=>item.id===updated.id?updated:item);setBranchOpenings(next);save("xoxo.branchOpenings",next);
  };

  const addWarranty = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const created: Warranty = {
        id: crypto.randomUUID(),
        provider: String(form.get("provider")),
        product: String(form.get("product")),
        reason: String(form.get("reason")),
        status: "Recibida",
        ownerId: user.id,
        date: today,
        branch: String(form.get("branch")||user.branch), customer:String(form.get("customer")),phone:String(form.get("phone")),ticket:String(form.get("ticket")),purchaseDate:String(form.get("purchaseDate")),defectType:String(form.get("defectType")),eligible:"Pendiente",supplierFolio:"",solution:"Pendiente",resolutionReference:"",resolutionAmount:0,replacementProduct:"",timeline:[{at:new Date().toISOString(),byId:user.id,action:"Garantía recibida",note:String(form.get("reason"))}],
      };
    const next = [...warranties, created];
    setWarranties(next);
    save("xoxo.warranties", next);
    event.currentTarget.reset();
  };

  const updateWarranty = (warranty: Warranty, action: string, note: string) => {
    const terminal=["Resuelta","Rechazada"].includes(warranty.status); const updated={...warranty,resolvedAt:terminal?warranty.resolvedAt||new Date().toISOString():undefined,timeline:[...(warranty.timeline||[]),{at:new Date().toISOString(),byId:user.id,action,note}]};
    const next=warranties.map((item)=>item.id===updated.id?updated:item);setWarranties(next);save("xoxo.warranties",next);
  };

  const addInternalRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element=event.currentTarget;
    const form = new FormData(element);
    const requestId=element.dataset.requestId??crypto.randomUUID();element.dataset.requestId=requestId;
    if (!collaborators.some((person) => person.id === String(form.get("recipientId")))) return;
    if (!String(form.get("title")).trim() || !String(form.get("message")).trim()) return;
    const next: InternalRequest[] = [
      {
        id: requestId,
        type: String(form.get("type")) as InternalRequest["type"],
        title: String(form.get("title")),
        message: String(form.get("message")),
        requestedById: user.id,
        recipientId: String(form.get("recipientId")),
        date: today,
        priority: String(form.get("priority")) as InternalRequest["priority"],
        status: "Abierta",
        confidentiality: String(form.get("confidentiality")) as InternalRequest["confidentiality"],
        response: "",
      },
      ...internalRequests,
    ];
    const received=await confirmRequestDelivery(next[0],internalRequests);
    setInternalRequests(previous=>[received,...previous.filter(r=>r.id!==received.id)]);
    element.reset();delete element.dataset.requestId;return received;
  };

  const updateInternalRequests = (next: InternalRequest[]) => {
    setInternalRequests(next);
    save("xoxo.internalRequests", next);
  };

  const persistActivityRuns = (next: ActivityRun[]) => {
    setActivityRuns(next);
    save("xoxo.activityRuns", next);
  };

  // requestedById por defecto queda "sistema" (alertas automaticas de SLA/procesos, sin autor
  // humano). Las llamadas que sí vienen de una persona (p. ej. una calificación de aseo) deben
  // pasar su propio id: además de mostrar el nombre real, el guardado en Supabase solo acepta
  // una fila cuyo dueño coincida con quien la crea, salvo que ya administre esa sucursal.
  const escalate = (
    title: string,
    message: string,
    recipientId: string | undefined,
    priority: InternalRequest["priority"] = "Alta",
    requestedById: string = "sistema",
  ) => {
    if (!recipientId) return;
    const next: InternalRequest[] = [
      {
        id: crypto.randomUUID(),
        type: "Reporte",
        title,
        message,
        requestedById,
        recipientId,
        date: today,
        priority,
        status: "Abierta",
        confidentiality: "Normal",
        response: "",
      },
      ...internalRequests,
    ];
    setInternalRequests(next);
    save("xoxo.internalRequests", next);
  };

  useEffect(() => {
    if (!isAuthenticated || !dataHydrated || !canGovern(user)) return;
    const closePreviousDay = async () => {
      const prior = new Date();
      prior.setDate(prior.getDate() - 1);
      const priorDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(prior);
      const [closuresCloud, tasksCloud, processesCloud, attendanceCloud, requestsCloud, runsCloud] = await Promise.all([
        cloudRefresh<DailyClosure[]>("xoxo.dailyClosures"), cloudRefresh<DailyTask[]>("xoxo.dailyTasks"),
        cloudRefresh<ProcessInstance[]>("xoxo.processInstances"), cloudRefresh<Attendance[]>("xoxo.attendance"),
        cloudRefresh<InternalRequest[]>("xoxo.internalRequests"),
        cloudRefresh<ActivityRun[]>("xoxo.activityRuns"),
      ]);
      const closures = closuresCloud ?? dailyClosures;
      if (closures.some((closure) => closure.date === priorDate)) return;
      const priorTasks = (tasksCloud ?? dailyTasks).filter((task) => task.date === priorDate);
      const incompleteTasks = priorTasks.filter((task) => task.status !== "Completada");
      const incompleteProcesses = (processesCloud ?? processInstances).filter((process) => process.date === priorDate && process.processId !== "apertura" && process.status !== "Completado");
      const incompleteActivities = (runsCloud ?? activityRuns).filter((run) => run.startedAt && oaxacaDateKeyFrom(run.startedAt) === priorDate && !run.completedAt);
      const existingRequests = requestsCloud ?? internalRequests;
      const taskAlerts: InternalRequest[] = incompleteTasks.map((task) => ({ id: `cierre-${priorDate}-${task.id}`, type: "Reporte", title: `Tarea no terminada: ${task.title}`, message: `El corte diario detectó que ${collaborators.find((person) => person.id === task.employeeId)?.name ?? task.employeeId} no terminó esta tarea. Debe revisarse la evidencia y determinar la sanción correspondiente.`, requestedById: "sistema", recipientId: task.assignedById, date: today, priority: "Alta", status: "Abierta", confidentiality: "Normal", response: "" }));
      const activityAlerts: InternalRequest[] = incompleteActivities.map((run) => { const employee = collaborators.find((person) => person.id === run.employeeId); return { id: `cierre-${priorDate}-${run.id}`, type: "Reporte", title: `Actividad no terminada: ${run.title}`, message: `${employee?.name ?? run.employeeId} inició esta actividad y no registró su conclusión. Debe revisarse para determinar la sanción correspondiente.`, requestedById: "sistema", recipientId: currentSupervisor(employee ?? user, collaborators)?.id ?? "003", date: today, priority: "Alta", status: "Abierta", confidentiality: "Normal", response: "" }; });
      const processAlerts: InternalRequest[] = incompleteProcesses.map((process) => ({ id: `cierre-${priorDate}-${process.id}`, type: "Reporte", title: `Proceso pendiente: ${process.title}`, message: `El proceso del día anterior quedó sin completar y requiere seguimiento y determinación de responsabilidad.`, requestedById: "sistema", recipientId: process.startedById || "003", date: today, priority: "Alta", status: "Abierta", confidentiality: "Normal", response: "" }));
      const alerts = [...taskAlerts, ...activityAlerts, ...processAlerts];
      const uniqueAlerts = alerts.filter((alert) => !existingRequests.some((request) => request.id === alert.id));
      const closure: DailyClosure = { date: priorDate, closedAt: new Date().toISOString(), attendanceRecords: (attendanceCloud ?? attendance).filter((entry) => entry.date === priorDate).length, completedTasks: priorTasks.length - incompleteTasks.length, incompleteTasks: incompleteTasks.length, incompleteActivities: incompleteActivities.length, incompleteProcesses: incompleteProcesses.length, alertsCreated: uniqueAlerts.length };
      const nextClosures = [closure, ...closures];
      setDailyClosures(nextClosures); save("xoxo.dailyClosures", nextClosures);
      if (uniqueAlerts.length) { const nextRequests = [...uniqueAlerts, ...existingRequests]; setInternalRequests(nextRequests); save("xoxo.internalRequests", nextRequests); }
    };
    void closePreviousDay();
  }, [isAuthenticated, dataHydrated, user.id]);

  const startActivityRun = (item: {
    itemType: ActivityRun["itemType"];
    itemId: string;
    title: string;
    scheduledStart: string;
    scheduledEnd: string;
    slaMinutes: number;
    evidence?: string;
  }) => {
    const id = `${user.id}-${today}-${item.itemType}-${item.itemId}`;
    const existing = activityRuns.find((run) => run.id === id);
    if (existing?.completedAt || (existing?.startedAt && !existing.pausedAt)) return;
    const startedAt = new Date().toISOString();
    const next = existing
      ? activityRuns.map((run) => (run.id === id ? { ...resumePriority(run), startedAt: run.startedAt ?? startedAt, status: "En curso" as SlaState } : run))
      : [
          ...activityRuns,
          {
            id,
            employeeId: user.id,
            date: today,
            itemType: item.itemType,
            itemId: item.itemId,
            title: item.title,
            scheduledStart: item.scheduledStart,
            scheduledEnd: item.scheduledEnd,
            slaMinutes: item.slaMinutes,
            evidence: item.evidence,
            startedAt,
            status: "En curso" as SlaState,
          },
        ];
    persistActivityRuns(next);
  };

  const completeActivityRun = (id: string) => {
    const run = activityRuns.find((entry) => entry.id === id);
    if (!run || !run.startedAt || run.completedAt || run.pausedAt) return;
    const slot = buildRoutine(user, activitySchedules, effectiveCleaningRows, currentWorkLocation, today).find(item => [item.key, ...(item.aliases ?? [])].includes(`${run.itemType}-${run.itemId}`));
    const requiredEvidence = slot?.evidence ?? run.evidence;
    if (requiredEvidence === "photo" && (!run.beforeEvidenceCapture || !run.afterEvidenceCapture)) return;
    if (requiredEvidence && requiredEvidence !== "none" && requiredEvidence !== "photo" && !run.evidenceCapture) return;
    const completedAt = new Date().toISOString();
    const next = activityRuns.map((entry) =>
      entry.id === id ? { ...entry, completedAt, status: slaStatus({ ...entry, completedAt }) } : entry,
    );
    persistActivityRuns(next);
  };

  const setActivityEvidence = (id: string, evidence: EvidenceCapture | undefined) => {
    const next = activityRuns.map((run) => (run.id === id ? { ...run, evidenceCapture: evidence } : run));
    persistActivityRuns(next);
  };

  const setActivityPhoto = (id: string, phase: "before" | "after", evidence: EvidenceCapture | undefined) => {
    const next = activityRuns.map((run) => run.id === id ? { ...run, [phase === "before" ? "beforeEvidenceCapture" : "afterEvidenceCapture"]: evidence } : run);
    persistActivityRuns(next);
  };

  const startDailyTask = (task: DailyTask) => {
    if(task.dependsOnTaskIds?.length && dependencyStatus[task.id]?.ready!==true)return;
    if(task.systemKind === "area-handover" && task.date!==todayKey())return;
    if (task.startedAt && !task.pausedAt) return;
    if (task.paused && !["Cliente", "Seguridad"].includes(task.pauseReason ?? "")) return;
    persistDailyTasks(
      dailyTasks.map((entry) =>
        entry.id === task.id
          ? {
              ...resumePriority(entry),
              paused: false,
              startedAt: entry.startedAt ?? new Date().toISOString(),
              status: "En proceso",
              slaMinutes: entry.slaMinutes ?? Math.max(15, timeToMinutes(entry.end) - timeToMinutes(entry.start)),
            }
          : entry,
      ),
    );
  };

  useEffect(() => {
    if (!isAuthenticated || !dataHydrated) return;
    const tick = () => {
      const runsToEscalate = activityRuns.filter(
        (run) => !run.completedAt && !run.escalated && slaStatus(run) === "Vencida",
      );
      const tasksToEscalate = dailyTasks.filter(
        (task) =>
          task.startedAt &&
          task.slaMinutes &&
          !task.escalated &&
          !["Completada", "Pausada"].includes(task.status) &&
          slaStatus({ ...task, completedAt: undefined, slaMinutes: task.slaMinutes }) === "Vencida",
      );
      if (runsToEscalate.length) {
        persistActivityRuns(
          activityRuns.map((run) => (runsToEscalate.some((item) => item.id === run.id) ? { ...run, escalated: true, status: "Vencida" } : run)),
        );
        runsToEscalate.forEach((run) => {
          const employee = collaborators.find((person) => person.id === run.employeeId);
          const supervisor = employee ? currentSupervisor(employee, collaborators) : undefined;
          escalate(
            `SLA vencido: ${run.title}`,
            `${employee?.name ?? run.employeeId} no ha completado "${run.title}" dentro del tiempo permitido (${run.slaMinutes} min). Inicio: ${new Date(run.startedAt!).toLocaleTimeString("es-MX")}.`,
            supervisor?.id,
          );
        });
      }
      if (tasksToEscalate.length) {
        persistDailyTasks(
          dailyTasks.map((task) => (tasksToEscalate.some((item) => item.id === task.id) ? { ...task, escalated: true } : task)),
        );
        tasksToEscalate.forEach((task) => {
          const employee = collaborators.find((person) => person.id === task.employeeId);
          escalate(
            `SLA vencido: ${task.title}`,
            `${employee?.name ?? task.employeeId} no ha completado la tarea "${task.title}" dentro del tiempo asignado (${task.slaMinutes} min).`,
            task.assignedById,
          );
        });
      }
    };
    const interval = setInterval(tick, 20000);
    tick();
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, dataHydrated, activityRuns, dailyTasks, collaborators]);

  if (authLoading) {
    return <main className="loginPage"><div className="loginCard">Verificando sesion segura...</div></main>;
  }

  if (!isAuthenticated) {
    return (
      <LoginView
        loginId={loginId}
        setLoginId={setLoginId}
        loginPassword={loginPassword}
        setLoginPassword={setLoginPassword}
        loginError={loginError}
        submitLogin={submitLogin}
      />
    );
  }

  if (!dataHydrated) {
    return <main className="loginPage"><div className="loginCard">{hydrationError ? <><p role="alert">No se pudo completar la carga: {hydrationError}</p><button className="primary" onClick={() => setHydrationAttempt(n => n + 1)}>Reintentar conexión</button></> : "Cargando permisos y datos de tu sucursal…"}</div></main>;
  }
  if (!collaborators.some(employee => employee.id === activeId)) {
    return <main className="loginPage"><div className="loginCard"><p>No se pudo validar tu acceso a la sucursal. Revisa la conexión y la actualización de permisos con dirección.</p><button className="primary" onClick={() => window.location.reload()}>Reintentar</button><button className="ghost" onClick={logout}>Cerrar sesión</button></div></main>;
  }

  if (mustChangePassword) {
    return <PasswordChangeView onComplete={async (password) => { await changeOwnPassword(password); setMustChangePassword(false); }} />;
  }

  if (isAreaLead(user)) {
    const areaView = canAccessView(user, view) ? view : "panel";
    const teamTasks = scopeRows(dailyTasks).filter(task => task.employeeId !== user.id);
    const routes = [["panel", "Panel de áreas"], ["tareas", "Tareas y seguimiento"], ["configuracion", "Configuración de aseos"], ["asistencia", "Mi asistencia"]];
    return <div className="shell">
      <aside className="sidebar">
        <div className="brand"><img className="brandLogo" src="/logo-xoxo-ferreton.png" alt="Xoxo Ferretón" /><div><strong>XOXO Ferreton</strong><small>Matriz</small></div></div>
        <div className="sessionBox"><strong>{user.name}</strong><span>Jefa de Áreas</span></div>
        <nav>{routes.map(([target, label]) => <button key={target} className={areaView === target ? "active" : ""} onClick={() => navigate(target)}>{label}</button>)}</nav>
      </aside>
      <main>
        <header className="topbar"><h1>{routes.find(([target]) => target === areaView)?.[1]}</h1><button className="iconButton" title="Cerrar sesión" onClick={logout}><LogOut size={16} /></button></header>
        <ActionFeedback />
        {syncErrors["xoxo.dailyTasks"] && <div className="panelCard" role="alert">
          <p>{syncErrors["xoxo.dailyTasks"]}</p>
          <button className="ghost" disabled={syncRetryBusy} onClick={async () => { setSyncRetryBusy(true); try { await flushPendingCloudSaves(); } finally { setSyncRetryBusy(false); } }}>{syncRetryBusy ? "Reintentando…" : "Reintentar guardado"}</button>
        </div>}
        {areaView === "panel" && <section className="grid">
          <AreaLeadershipProfile />
          <AreaTaskAlerts user={user} collaborators={collaborators} tasks={teamTasks} today={today} onNavigate={navigate} />
          <DecemberAreaObjective user={user} tasks={teamTasks} />
          <article className="wide panelCard"><h2>Coordinación de aseos</h2><p>Publica a las 17:00 el rol de mañana y asigna a cada responsable en su horario programado.</p><button className="primary" onClick={() => navigate("configuracion")}>Abrir configuración de aseos</button></article>
          <MatrizFieldSupervision user={user} collaborators={collaborators} today={today} />
          <InvewinProject user={user} location="Matriz" />
          <MatrizOrderCoordination user={user} today={today} />
        </section>}
        {areaView === "tareas" && <TasksView onNavigate={navigate} user={user} collaborators={collaborators} dailyTasks={scopeRows(dailyTasks)} setDailyTasks={persistDailyTasks} onRemoveTask={task => removeTaskWithDecision(task,"Sin efecto","Retirada desde Tareas")} workLocations={workLocations} assignWorkLocation={assignWorkLocation} />}
        {areaView === "configuracion" && <MatrizCleaningRoster user={user} today={today} weeklyRows={effectiveCleaningRows} collaborators={collaborators} />}
        {areaView === "asistencia" && <article className="wide panelCard">
          <h2>Checadas de hoy</h2>
          <WeeklyReports user={user} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Evidencia del reporte semanal" value={value} onCapture={onCapture} onClear={onClear}/>}/>
          {attendanceReceipt.message && <p role={attendanceReceipt.error ? "alert" : "status"}>{attendanceReceipt.message}</p>}
          <AttendanceReadiness user={user} hasEntry={Boolean(myAttendance?.in)} hasExit={Boolean(myAttendance?.out)} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Uniforme y herramientas" value={value} onCapture={onCapture} onClear={onClear}/>} />
          <div className="punchGrid">
            {([["in","Entrada"],["lunchOut","Salida a comida"],["lunchIn","Regreso de comida"],["out","Salida"]] as const).map(([field,label]) => <button key={field} disabled={attendanceReceipt.busy || Boolean(myAttendance?.[field]) || (field !== "in" && !myAttendance?.in)} onClick={() => void updateAttendance(field)}>{label}{myAttendance?.[field] && <span>{myAttendance[field]}</span>}</button>)}
          </div>
        </article>}
      </main>
    </div>;
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brandLogo" src="/logo-xoxo-ferreton.png" alt="Xoxo Ferretón" />
          <div>
            <strong>XOXO Ferreton</strong>
            <small>Control operativo</small>
          </div>
        </div>

        <div className="sessionBox">
          <small>Sesion activa</small>
          <strong>{user.id}</strong>
          <span>{user.name}</span>
          <em>{isCloudReady ? "Datos en Supabase" : "Datos locales"}</em>
        </div>

        <nav>
          {canSeeCentro && <button className={view === "operacion-centro" ? "active" : ""} onClick={() => navigate("operacion-centro")}><Building2 size={18} /> Operación Sucursal Centro</button>}
          <button className={view === "calendario" ? "active" : ""} onClick={() => navigate("calendario")}><CalendarCheck size={18} /> Plan y calendario</button>
          <button className={view === "panel" ? "active" : ""} onClick={() => navigate("panel")}>
            <BarChart3 size={18} /> Panel
          </button>
          {canAccessView(user, "tableroFinanciero") && <button className={view === "tableroFinanciero" ? "active" : ""} onClick={() => navigate("tableroFinanciero")}>
            <WalletCards size={18} /> Tablero financiero
          </button>}
          {canAccessView(user, "kpis") && <button className={view === "kpis" ? "active" : ""} onClick={() => navigate("kpis")}>
            <BarChart3 size={18} /> KPIs
          </button>}
          <button className={view === "asistencia" ? "active" : ""} onClick={() => navigate("asistencia")}>
            <Clock size={18} /> Registro diario
          </button>
          {canAccessView(user, "equipo") && <button className={view === "equipo" ? "active" : ""} onClick={() => navigate("equipo")}>
            <UserRound size={18} /> Colaboradores
          </button>}
          {canAccessView(user, "organigrama") && <button className={view === "organigrama" ? "active" : ""} onClick={() => navigate("organigrama")}>
            <Network size={18} /> Organigrama
          </button>}
          {canAccessView(user, "procesos") && <button className={view === "procesos" ? "active" : ""} onClick={() => navigate("procesos")}>
            <FileCheck2 size={18} /> Procesos
          </button>}
          {canAccessView(user, "auditorias") && <button className={view === "auditorias" ? "active" : ""} onClick={() => navigate("auditorias")}>
            <ShieldCheck size={18} /> Auditorías
          </button>}
          {canAccessView(user, "expansion") && <button className={view === "expansion" ? "active" : ""} onClick={() => navigate("expansion")}>
            <Building2 size={18} /> Expansión
          </button>}
          {canAccessView(user, "evaluacion") && <button className={view === "evaluacion" ? "active" : ""} onClick={() => navigate("evaluacion")}>
            <CalendarCheck size={18} /> Evaluacion
          </button>}
          {canAccessView(user, "piloto-dexter") && <button className={view === "piloto-dexter" ? "active" : ""} onClick={() => navigate("piloto-dexter")}>
            <CalendarCheck size={18} /> Piloto Dexter
          </button>}
          {canAccessView(user, "marcador-aseo") && <button className={view === "marcador-aseo" ? "active" : ""} onClick={() => navigate("marcador-aseo")}>
            <Sparkles size={18} /> Marcador de aseo
          </button>}
          {canAccessView(user, "caja") && <button className={view === "caja" ? "active" : ""} onClick={() => navigate("caja")}>
            <WalletCards size={18} /> Caja
          </button>}
          {canAccessView(user, "finanzas") && <button className={view === "finanzas" ? "active" : ""} onClick={() => navigate("finanzas")}>
            <BriefcaseBusiness size={18} /> Finanzas
          </button>}
          {canAccessView(user, "bancos") && <button className={view === "bancos" ? "active" : ""} onClick={() => {
            setView("bancos");
            window.setTimeout(() => document.getElementById("bancos")?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
          }}>
            <Building2 size={18} /> Bancos
          </button>}
          {canAccessView(user, "garantias") && <button className={view === "garantias" ? "active" : ""} onClick={() => navigate("garantias")}>
            <ShieldCheck size={18} /> Garantias
          </button>}
          {canAccessView(user, "evidencias") && <button className={view === "evidencias" ? "active" : ""} onClick={() => navigate("evidencias")}>
            <Camera size={18} /> Evidencias
          </button>}
          <button className={view === "tareas" ? "active" : ""} onClick={() => navigate("tareas")}>
            <ClipboardList size={18} /> Tareas
          </button>
          <button className={view === "solicitudes" ? "active" : ""} onClick={() => navigate("solicitudes")}>
            <MessageSquare size={18} /> Solicitudes ({requestsInSection(internalRequests, user, false).filter(request => (isReportDirector(user)||request.recipientId === user.id) && requestPending(request)).length})
          </button>
          <button className={view === "reportes-internos" ? "active" : ""} onClick={() => navigate("reportes-internos")}><FileText size={18} /> Reportes internos</button>
          {canAccessView(user, "reportes") && <button className={view === "reportes" ? "active" : ""} onClick={() => navigate("reportes")}>
            <FileText size={18} /> Reportes
          </button>}
          <button className={view === "instructivo" ? "active" : ""} onClick={() => navigate("instructivo")}>
            <BookOpen size={18} /> Instructivo
          </button>
          {canManageStore(user) && (
            <button className={view === "configuracion" ? "active" : ""} onClick={() => setView("configuracion")}>
              <Settings2 size={18} /> Configuracion
            </button>
          )}
        </nav>
      </aside>

      <main>
        {attendanceReceipt.message && <div className={`attendanceReceipt ${attendanceReceipt.error?"attendanceError":""}`} role={attendanceReceipt.error?"alert":"status"} aria-live="polite"><strong>{attendanceReceipt.message}</strong>{!attendanceReceipt.busy&&<button type="button" className="ghost" onClick={()=>void attendanceReaderRef.current?.refresh()}>Verificar recepción</button>}</div>}
        <div className="globalPriority" role="note" aria-label="Prioridad permanente de atención al cliente"><strong>EL CLIENTE ES PRIMERO, SIEMPRE</strong><span>Recibe y saluda al cliente de inmediato. Atiéndelo o canalízalo, asegurándote de que alguien lo reciba. Después retoma tu actividad asignada. La atención al cliente es vital durante toda la jornada.</span><button className="ghost" disabled={priorityBusy} onClick={() => void pauseAllForPriority("Cliente")}>Atender cliente</button><button className="ghost" disabled={priorityBusy} onClick={() => void pauseAllForPriority("Seguridad")}>Pausar por seguridad</button>{canSeeCentro && <button className="primary" onClick={() => navigate("operacion-centro")}>Operación Centro</button>}</div>
        {Object.values(syncErrors).some(Boolean) && <div className="panelCard" role="alert" data-action-feedback><strong>Hay cambios pendientes de sincronizar. Aún no se confirma su recepción por otros colaboradores.</strong>{Object.entries(syncErrors).filter(([, error]) => error).map(([key, error]) => <p key={key}>{error}</p>)}<button className="ghost" disabled={syncRetryBusy} onClick={async () => { setSyncRetryBusy(true); try { await flushPendingCloudSaves(); } finally { setSyncRetryBusy(false); } }}>{syncRetryBusy ? "Reintentando…" : "Reintentar guardado"}</button></div>}
        <header className="topbar">
          <div>
            <div className="systemClock"><Clock size={18}/><span><strong>{new Intl.DateTimeFormat("es-MX",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:true}).format(clockNow)}</strong><small>{new Intl.DateTimeFormat("es-MX",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(clockNow)} · Oaxaca de Juárez</small></span></div>
            <h1>{titleFor(view)}</h1>
          </div>
          <div className="userPill">
            <span>{user.name}</span>
            <small>
              {user.roleLabel} · {user.branch}
            </small>
            <button className="iconButton" title="Cerrar sesion" onClick={logout}>
              <LogOut size={16} />
            </button>
          </div>
        </header>

        <ActionFeedback/>
        <ClosingRecovery onNavigate={navigate}/><CleaningRecoveryReview/>
        <TeamTaskNotifications onStatus={setDependencyStatus}/>
        <AreaHandoverReminder user={user} onNavigate={navigate} onTasks={tasks=>setDailyTasks(previous=>[...previous.filter(t=>!tasks.some(next=>next.id===t.id)),...tasks])}/>
        <StoreOverview day={today} />
        <DailyPlanCapture user={user} day={today} branch={currentWorkLocation} schedules={activitySchedules} cleaning={effectiveCleaningRows} enabled={dataHydrated && Boolean(myAttendance?.in)} />
        {view === "calendario" && <OperationCalendarView user={user} collaborators={collaborators} today={today} runs={scopeRows(activityRuns)} tasks={scopeRows(dailyTasks)} schedules={activitySchedules} cleaning={effectiveCleaningRows} locations={workLocations} onNavigate={navigate} />}
        {view === "operacion-centro" && canSeeCentro && <CentroOperationView user={user} collaborators={collaborators} today={today} openingChecks={storeOpeningChecks} onNavigate={navigate} onPriorityPause={pauseForPriority} onAssignmentsChanged={() => { void cloudRefresh<WorkLocation[]>("xoxo.workLocations").then(next => { if (next) setWorkLocations(next); }); }} />}
        {view === "operacion-centro" && !canSeeCentro && <p>No estás asignado a Centro hoy. Consulta tus tareas o tu asignación con dirección.</p>}

        {view === "panel" && (
          <Dashboard
            user={user}
            attendance={scopeRows(attendance)}
            evaluations={scopeRows(evaluations)}
            cashIncidents={scopeRows(cashIncidents)}
            warranties={scopeRows(warranties)}
            shiftConfigs={shiftConfigs}
            cleaningRole={effectiveCleaningRows}
            collaborators={collaborators}
            dailyTasks={scopeRows(dailyTasks)}
            internalRequests={[...requestsInSection(internalRequests, user, true), ...requestsInSection(internalRequests, user, false)]}
            activityRuns={scopeRows(activityRuns)}
            shiftMap={shiftMap}
            activitySchedules={activitySchedules}
            workLocations={workLocations}
            onNavigate={navigate}
            slaReviews={slaReviews}
            reviewSla={reviewSla}
            cashSessions={scopeRows(cashSessions)}
            cashCuts={scopeRows(cashCuts)}
            storeOpeningChecks={storeOpeningChecks}
            updateStoreOpening={updateStoreOpening}
            addQuickTask={addQuickTask}
            removeTaskWithDecision={removeTaskWithDecision}
          />
        )}
        {view === "asistencia" && (
          <AttendanceView
            centroCleaningBoard={currentWorkLocation === "Sucursal Centro" ? <CentroOperationView cleaningOnly user={user} collaborators={collaborators} today={today} openingChecks={storeOpeningChecks} onNavigate={navigate} onPriorityPause={pauseForPriority} onAssignmentsChanged={() => {}} /> : undefined}
            attendanceBusy={attendanceReceipt.busy}
            attendanceSync={{...attendanceSyncState,refresh:()=>void attendanceReaderRef.current?.refresh()}}
            onNavigate={navigate}
            user={user}
            attendance={scopeRows(attendance)}
            dailyClosures={dailyClosures}
            collaborators={collaborators}
            myAttendance={myAttendance}
            updateAttendance={updateAttendance}
            registerAttendanceFor={registerAttendanceFor}
            myEval={myEval}
            shift={effectiveWorkShift(user,shiftMap[user.shift],currentWorkLocation,today,workLocations.find(item=>item.employeeId===user.id&&item.date===today))}
            activitySchedules={activitySchedules}
            workLocation={workLocations.find((item) => item.employeeId === user.id && item.date === today)?.location ?? user.branch}
            cleaningAssignment={currentWorkLocation === "Sucursal Centro" ? "Consulta tu agenda dinámica en Operación Centro" : currentCleaningAssignment}
            cleaningRow={currentWorkLocation === "Sucursal Centro" ? undefined : currentCleaningRow}
            cleaningRows={effectiveCleaningRows}
            dailyTasks={userTasks}
            allDailyTasks={scopeRows(dailyTasks)}
            setDailyTasks={persistDailyTasks}
            startDailyTask={startDailyTask}
            dependencyStatus={dependencyStatus}
            activityRuns={scopeRows(activityRuns)}
            startActivityRun={startActivityRun}
            completeActivityRun={completeActivityRun}
            setActivityEvidence={setActivityEvidence}
            setActivityPhoto={setActivityPhoto}
          />
        )}
        {view === "equipo" && (
          <TeamView
            user={user}
            visibleEmployees={visibleEmployees}
            collaborators={collaborators}
            setCollaborators={persistCollaborators}
          />
        )}
        {view === "organigrama" && <OrgView collaborators={collaborators} />}
        {view === "auditorias" && <AuditDashboard user={user} collaborators={collaborators} audits={scopeRows(processAudits)} startAudit={startProcessAudit} updateAudit={updateProcessAudit} />}
        {view === "expansion" && <ExpansionDashboard user={user} collaborators={collaborators} openings={scopeRows(branchOpenings)} startOpening={startBranchOpening} updateOpening={updateBranchOpening} />}
        {view === "procesos" && (
          <ProcessesView
            canSeeCentro={canSeeCentro}
            orderBoard={<MatrizOrders user={user} location={currentWorkLocation} collaborators={collaborators} />}
            openingBoard={<><StoreOpeningBoard user={{ ...user, branch: currentWorkLocation }} today={today} cashSessions={scopeRows(cashSessions)} cashCuts={scopeRows(cashCuts)} checks={storeOpeningChecks} attendance={scopeRows(attendance)} collaborators={collaborators.map(employee => ({ ...employee, branch: workLocations.find(item => item.employeeId === employee.id && item.date === today)?.location ?? employee.branch }))} onUpdate={updateStoreOpening} onOpenCash={() => navigate("caja")} /><StoreOpeningReport user={user} checks={storeOpeningChecks} attendance={scopeRows(attendance)} collaborators={collaborators} /></>}
            onNavigate={navigate}
            user={user}
            collaborators={collaborators}
            processInstances={scopeRows(processInstances)}
            setProcessInstances={persistProcessInstances}
            notify={escalate}
          />
        )}
        {view === "evaluacion" && (
          <EvaluationView
            user={user}
            targetEvalId={targetEvalId}
            setTargetEvalId={setTargetEvalId}
            scores={scores}
            setScores={setScores}
            note={note}
            setNote={setNote}
            personalSales={personalSales}
            setPersonalSales={setPersonalSales}
            salesGoal={salesGoal}
            setSalesGoal={setSalesGoal}
            submitEvaluation={submitEvaluation}
            evaluations={scopeRows(evaluations)}
            collaborators={collaborators}
            activityRuns={scopeRows(activityRuns)}
            dailyTasks={scopeRows(dailyTasks)}
            shiftMap={shiftMap}
            cashIncidents={scopeRows(cashIncidents)}
            slaReviews={slaReviews}
          />
        )}
        {view === "piloto-dexter" && canAccessView(user, "piloto-dexter") && <DexterPilotView collaborators={collaborators} records={dexterPilot} error={dexterPilotError} onSave={persistDexterPilot} />}
        {view === "marcador-aseo" && canViewCleaningBoard(user) && (
          <CleaningScoreboardView
            user={user}
            collaborators={collaborators}
            activitySchedules={activitySchedules}
            activityRuns={scopeRows(activityRuns)}
            cleaningEvaluations={scopeRows(cleaningEvaluations)}
            cleaningTargetId={cleaningTargetId}
            setCleaningTargetId={setCleaningTargetId}
            cleaningPeriodStart={cleaningPeriodStart}
            setCleaningPeriodStart={setCleaningPeriodStart}
            cleaningPeriodEnd={cleaningPeriodEnd}
            setCleaningPeriodEnd={setCleaningPeriodEnd}
            cleaningQualityScore={cleaningQualityScore}
            setCleaningQualityScore={setCleaningQualityScore}
            cleaningNote={cleaningNote}
            setCleaningNote={setCleaningNote}
            submitCleaningEvaluation={submitCleaningEvaluation}
          />
        )}
        {view === "caja" && (
          <CashView
            user={user}
            addCashIncident={addCashIncident}
            cashIncidents={scopeRows(cashIncidents)}
            cashSessions={scopeRows(cashSessions)}
            addCashOpening={addCashOpening}
            addCashCut={addCashCut}
            cashCuts={scopeRows(cashCuts)}
            reviewCashCut={reviewCashCut}
            reviewCashIncident={reviewCashIncident}
            collaborators={collaborators}
          />
        )}
        {view === "tableroFinanciero" && (
          <FinancialDashboard
            user={user}
            suppliers={scopeRows(suppliers)}
            payables={scopeRows(payables)}
            bankAccounts={scopeRows(bankAccounts)}
            bankTransactions={scopeRows(bankTransactions)}
            monthlyBudgets={scopeRows(monthlyBudgets)}
            addMonthlyBudget={addMonthlyBudget}
          />
        )}
        {view === "kpis" && <KpiDashboard onNavigate={navigate} user={user} collaborators={collaborators} records={scopeRows(kpiRecords)} saveRecord={saveKpiRecord} />}
        {(view === "finanzas" || view === "bancos") && (
          <FinanceView
            user={user} suppliers={scopeRows(suppliers)} payables={scopeRows(payables)}
            addSupplier={addSupplier} addPayable={addPayable} requestPayablePayment={requestPayablePayment}
            bankAccounts={scopeRows(bankAccounts)} bankTransactions={scopeRows(bankTransactions)}
            addBankAccount={addBankAccount} addBankTransaction={addBankTransaction}
            importBankTransactions={importBankTransactions}
            toggleBankReconciliation={toggleBankReconciliation}
          />
        )}
        {view === "garantias" && <WarrantyView user={user} collaborators={collaborators} addWarranty={addWarranty} updateWarranty={updateWarranty} warranties={scopeRows(warranties)} />}
        {view === "evidencias" && <EvidenceGalleryView openingChecks={storeOpeningChecks} workLocations={workLocations} user={user} today={today} collaborators={collaborators} dailyTasks={scopeRows(dailyTasks)} activityRuns={scopeRows(activityRuns)} processInstances={scopeRows(processInstances)} />}
        {view === "tareas" && (
          <TasksView
            onNavigate={navigate}
            user={user}
            collaborators={collaborators}
            dailyTasks={dailyTasks.filter(task => task.employeeId === user.id || canViewAll(user) || recordInBranch(task, currentWorkLocation, collaborators, workLocations))}
            setDailyTasks={persistDailyTasks}
            onRemoveTask={(task) => removeTaskWithDecision(task, "Sin efecto", "Retirada desde Tareas")}
            workLocations={workLocations}
            assignWorkLocation={assignWorkLocation}
          />
        )}
        {(view === "solicitudes" || view === "reportes-internos") && (
          <RequestsView key={view} reports={view === "reportes-internos"}
            user={user}
            collaborators={collaborators}
            internalRequests={[...requestsInSection(internalRequests, user, true), ...requestsInSection(internalRequests, user, false)]}
            addInternalRequest={addInternalRequest}
            setInternalRequests={updateInternalRequests}
          />
        )}
        {view === "configuracion" && canManageStore(user) && (
          <>
          <MatrizOpeningSettings user={user} />
          <GovernanceView
            user={user}
            shiftConfigs={shiftConfigs}
            setShiftConfigs={setShiftConfigs}
            activitySchedules={activitySchedules}
            setActivitySchedules={setActivitySchedules}
            cleaningRole={cleaningRole}
            effectiveCleaningRows={effectiveCleaningRows}
            setCleaningRole={setCleaningRole}
            collaborators={collaborators}
            today={today}
          />
          </>
        )}
        {view === "reportes" && (
          <ReportsView
            user={user}
            collaborators={collaborators}
            attendance={scopeRows(attendance)}
            evaluations={scopeRows(evaluations)}
            cashIncidents={scopeRows(cashIncidents)}
            cashCuts={scopeRows(cashCuts)}
            warranties={scopeRows(warranties)}
            dailyTasks={scopeRows(dailyTasks)}
            processInstances={scopeRows(processInstances)}
            internalRequests={[...requestsInSection(internalRequests, user, true), ...requestsInSection(internalRequests, user, false)]}
            activityRuns={scopeRows(activityRuns)}
            suppliers={scopeRows(suppliers)}
            payables={scopeRows(payables)}
            bankAccounts={scopeRows(bankAccounts)}
            bankTransactions={scopeRows(bankTransactions)}
            monthlyBudgets={scopeRows(monthlyBudgets)}
          />
        )}
        {view === "instructivo" && <GuideView />}
      </main>
    </div>
  );
}

function DexterPilotView({collaborators,records,error,onSave}:{collaborators:Employee[];records:DexterPilotRecord[];error:string;onSave:(record:DexterPilotRecord)=>void}) {
  const eligible = collaborators.filter((employee) => employee.branch === "Sucursal Centro" && employee.name !== "Vacante");
  const [employeeId,setEmployeeId] = useState(eligible[0]?.id ?? "");
  const [periodStart,setPeriodStart] = useState(() => todayKey());
  const [periodEnd,setPeriodEnd] = useState(() => todayKey());
  const id = `${periodStart}:${periodEnd}:${employeeId}`;
  const current = records.find((row) => row.id === id);
  const [leftUnits,setLeftUnits] = useState(0);
  const [rightUnits,setRightUnits] = useState(0);
  const [scores,setScores] = useState<number[]>(DEXTER_CRITERIA.map(() => 0));
  const [criticalFault,setCriticalFault] = useState(false);
  const [note,setNote] = useState("");
  const [proposals,setProposals] = useState("");
  useEffect(() => {
    setLeftUnits(current?.leftUnits ?? 0); setRightUnits(current?.rightUnits ?? 0);
    setScores(current?.scores ?? DEXTER_CRITERIA.map(() => 0));
    setCriticalFault(current?.criticalFault ?? false); setNote(current?.note ?? ""); setProposals(current?.proposals ?? "");
  }, [id, current?.updatedAt]);
  const total = scores.reduce((sum,score) => sum + score, 0);
  const units = leftUnits + rightUnits;
  const authorized = total >= 75 && !criticalFault;
  const saveRecord = (event: React.FormEvent) => {
    event.preventDefault();
    if (!eligible.some((person) => person.id === employeeId) || periodStart > periodEnd) return;
    onSave({ id, employeeId, periodStart, periodEnd, leftUnits, rightUnits, scores, criticalFault, note:note.trim(), proposals:proposals.trim(), updatedAt:new Date().toISOString(), updatedById:"003" });
  };
  return <div className="contentGrid">
    <form className="wide panelCard form" onSubmit={saveRecord}>
      <div className="sectionHead"><div><h2>Comisión Dexter InstaFácil</h2><span>Solo Sucursal Centro · $10 por cerradura válida · evaluación mínima 75/100</span></div></div>
      <div className="reportFilters">
        <label>Colaborador<select value={employeeId} onChange={(event)=>setEmployeeId(event.target.value)}>{eligible.map((person)=><option key={person.id} value={person.id}>{person.name} ({person.id})</option>)}</select></label>
        <label>Inicio del periodo<input type="date" value={periodStart} onChange={(event)=>setPeriodStart(event.target.value)} required /></label>
        <label>Fin del periodo<input type="date" value={periodEnd} onChange={(event)=>setPeriodEnd(event.target.value)} required /></label>
      </div>
      <div className="reportFilters">
        <label>Cerraduras izquierdas válidas<input type="number" min="0" step="1" value={leftUnits} onChange={(event)=>setLeftUnits(Math.max(0,Math.floor(Number(event.target.value)||0)))} /></label>
        <label>Cerraduras derechas válidas<input type="number" min="0" step="1" value={rightUnits} onChange={(event)=>setRightUnits(Math.max(0,Math.floor(Number(event.target.value)||0)))} /></label>
      </div>
      <p className="muted">Captura las cantidades después de cotejar las ventas en Visorus. Excluye cancelaciones y devoluciones.</p>
      <h3>Evaluación del periodo</h3>
      <div className="reportFilters">{DEXTER_CRITERIA.map(([label,max],index)=><label key={label}>{label} (máx. {max})<input type="number" min="0" max={max} step="1" value={scores[index]} onChange={(event)=>setScores(scores.map((value,i)=>i===index?Math.min(max,Math.max(0,Math.floor(Number(event.target.value)||0))):value))} /></label>)}</div>
      <label>Propuestas de mejora<textarea value={proposals} onChange={(event)=>setProposals(event.target.value)} placeholder="Exhibición, demostración, venta cruzada o estrategia comercial" /></label>
      <label>Observaciones y evidencia<textarea value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Hechos observados, fechas y referencias de ventas" /></label>
      <label><input type="checkbox" checked={criticalFault} onChange={(event)=>setCriticalFault(event.target.checked)} /> Falta crítica comprobada: anula la comisión del periodo</label>
      <div className="sectionHead"><strong>{total}/100 puntos · {units} unidades · potencial ${units*10} MXN</strong><strong className={`statusPill ${authorized?"ok":"warn"}`}>{authorized?`Autorizable: $${units*10} MXN`:"No autorizable"}</strong></div>
      <button className="primary" disabled={!employeeId || periodStart>periodEnd}>Guardar periodo</button>
      {error && <p className="loginError" role="alert">No se guardó: {error}</p>}
    </form>
    <article className="wide panelCard"><h2>Resultados guardados</h2><div className="operationTable"><div className="operationRow head"><span>Periodo</span><span>Colaborador</span><span>Unidades</span><span>Puntos</span><span>Comisión</span></div>{[...records].sort((a,b)=>b.periodEnd.localeCompare(a.periodEnd)).map((row)=>{const score=row.scores.reduce((sum,value)=>sum+value,0);const amount=(row.leftUnits+row.rightUnits)*10;return <div className="operationRow" key={row.id}><span>{row.periodStart} a {row.periodEnd}</span><span>{collaborators.find((person)=>person.id===row.employeeId)?.name ?? row.employeeId}</span><span>{row.leftUnits+row.rightUnits}</span><span>{score}/100</span><strong>{score>=75&&!row.criticalFault?`$${amount} MXN`:"No autorizable"}</strong></div>})}</div></article>
  </div>;
}

function titleFor(view: string) {
  return (
    {
      panel: "Panel de control",
      calendario: "Plan y calendario de cumplimiento",
      "operacion-centro": "Operación diaria · Centro",
      tableroFinanciero: "Tablero financiero gerencial",
      kpis: "Indicadores por puesto y sucursal",
      asistencia: "Registro diario",
      equipo: "Colaboradores y directorio",
      organigrama: "Organigrama",
      procesos: "Procesos y protocolos",
      auditorias: "Auditoría de procesos",
      expansion: "Apertura y expansión de sucursales",
      evaluacion: "Evaluacion diaria",
      "piloto-dexter": "Piloto de comisiones Dexter",
      "marcador-aseo": "Marcador de aseo",
      caja: "Caja e incidencias",
      finanzas: "Proveedores y cuentas por pagar",
      garantias: "Garantias a proveedores",
      evidencias: "Evidencia fotográfica del día",
      tareas: "Tareas asignadas",
      solicitudes: "Solicitudes",
      "reportes-internos": "Reportes internos",
      reportes: "Reportes imprimibles",
      instructivo: "Instructivo de uso",
      configuracion: "Configuracion directiva",
    }[view] ?? "Panel"
  );
}

function LoginView({
  loginId,
  setLoginId,
  loginPassword,
  setLoginPassword,
  loginError,
  submitLogin,
}: {
  loginId: string;
  setLoginId: (value: string) => void;
  loginPassword: string;
  setLoginPassword: (value: string) => void;
  loginError: string;
  submitLogin: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="loginPage">
      <form className="loginCard" onSubmit={submitLogin}>
        <div className="brand loginBrand">
          <img className="brandLogo" src="/logo-xoxo-ferreton.png" alt="Xoxo Ferretón" />
          <div>
            <strong>XOXO Ferreton</strong>
            <small>Acceso al sistema</small>
          </div>
        </div>
        <label>
          Numero de colaborador
          <input
            value={loginId}
            onChange={(event) => setLoginId(event.target.value)}
            inputMode="numeric"
            autoComplete="username"
            required
          />
        </label>
        <label>
          Contrasena
          <input
            type="password"
            value={loginPassword}
            onChange={(event) => setLoginPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {loginError && <p className="loginError">{loginError}</p>}
        <button className="primary">Entrar</button>
      </form>
    </main>
  );
}

function getEditableCleaningAssignment(employee: Employee, cleaningRole: CleaningRole[], branch: string = employee.branch) {
  const assignment = getEditableCleaningRow(employee, cleaningRole, branch);
  if (!assignment) return "Sin aseo asignado en el rol editable";
  return `${assignment.activity} (${assignment.start} - ${assignment.end})`;
}

function getEditableCleaningRow(employee: Employee, cleaningRole: CleaningRole[], branch: string = employee.branch) {
  return cleaningRowsFor(employee, cleaningRole, branch, oaxacaDateKey())[0];
}

function supervisorFor(employee: Employee, collaborators: Employee[]) {
  return currentSupervisor(employee, collaborators);
}

function profileFor(role: Role) {
  return roleProfiles.find((profile) => profile.role === role);
}

export function TaskDescription({ task, onNavigate }: { task: Pick<DailyTask, "notes" | "requiresPhoto" | "processId"> & Partial<DailyTask>; onNavigate?: (view: string) => void }) {
  const process = processes.find((item) => item.id === task.processId);
  const evidenceNames: Record<string, string> = { none: "Sin evidencia especial", photo: "Foto", signature: "Registro de confirmación", ticket: "Ticket o folio" };
  const targetView = task.processId === "apertura" ? "panel" : task.processId === "apertura-centro" ? "operacion-centro" : undefined;
  return <div className="taskDescription">{timingLabel(task)&&<p className="muted">{timingLabel(task)}</p>}<TeamTaskSummary task={task}/><strong>Descripción e instrucciones de la tarea</strong><p>{task.notes?.trim() || "Esta tarea no tiene instrucciones detalladas registradas. Solicita la descripción a quien la asignó antes de ejecutarla."}</p>{task.requiresPhoto && <p><strong>Evidencia requerida:</strong> toma una foto antes de comenzar y otra del resultado final.</p>}{process && <div className="taskProcessGuide"><h3>Proceso: {process.name}</h3><p>{process.area} · Si hay un problema: {process.notifyOnFailure}. Riesgo: {process.risk}</p><ol>{process.steps.map((step, index) => <li key={`${step.title}-${index}`}><strong>{step.title}</strong><small>{step.owner} · {step.time} · {evidenceNames[step.evidence] ?? step.evidence}</small></li>)}</ol>{targetView && onNavigate && <button type="button" className="ghost compact" onClick={() => onNavigate(targetView)}>{task.processId === "apertura" ? "Abrir checklist de apertura" : "Abrir Operación Centro"}</button>}</div>}</div>;
}

export function MyWorkFocus({ user, date, location, schedules, tasks, runs, cleaning, cleaningRows, shift, onNavigate }: {
  user: Employee; date: string; location: string; schedules: ActivitySchedule[];
  tasks: DailyTask[]; runs: ActivityRun[]; cleaning?: CleaningRole; cleaningRows?: CleaningRole[];
  shift?: ShiftConfig; onNavigate: (view: string) => void;
}) {
  const routine = schedules;
  const ownRuns = runs.filter(run => run.employeeId === user.id && run.date === date);
  const slots = buildRoutine(user, schedules, cleaningRows ?? (cleaning ? [cleaning] : []), location, date);
  const aliasKeys = new Set(slots.flatMap(slot => slot.aliases ?? []));
  const items: WorkItem[] = slots.map(slot => {
    const run = findSlotRun(slot, ownRuns);
    return { id: slot.key, kind: slot.kind === "Aseo" ? "Aseo" : "Actividad", title: slot.title, start: slot.start, end: slot.end,
      instructions: slot.instructions, startedAt: run?.startedAt, completedAt: run?.completedAt, status: run?.status ?? "Programada" };
  });
  // Keep a started activity visible even if its schedule has since been edited.
  ownRuns.filter(run => run.startedAt && !run.completedAt && !items.some(item => item.id === `${run.itemType}-${run.itemId}`) && !aliasKeys.has(`${run.itemType}-${run.itemId}`))
    .forEach(run => items.push({ id: `${run.itemType}-${run.itemId}`, kind: run.itemType, title: run.title,
      start: run.scheduledStart, end: run.scheduledEnd, startedAt: run.startedAt, status: run.status }));
  tasks.filter(task => task.employeeId === user.id && task.date === date).forEach(task => items.push({
    id: `Tarea-${task.id}`, kind: "Tarea", title: task.title, start: task.start, end: task.end,
    instructions: task.notes, startedAt: task.startedAt, completedAt: task.completedAt, status: task.status,
    blocked: task.paused || task.approvalStatus === "Pendiente",
  }));
  const currentTime = workTimeAt();
  const focus = selectWorkFocus(items, currentTime, shift);
  const additionalTask = focus.current?.kind !== "Tarea" && focus.inShift
    ? tasks.find(task => task.employeeId === user.id && task.date === date && task.status !== "Completada" && !task.completedAt
      && !task.paused && !["Pausada", "Incidencia"].includes(task.status) && task.approvalStatus !== "Pendiente"
      && task.start <= currentTime && task.end > currentTime) : undefined;
  const blocked = focus.pending.filter(item => item.blocked || ["Pausada", "Incidencia"].includes(item.status));
  if (location === "Sucursal Centro") return <article className="wide panelCard myWorkFocus"><h2>Tu agenda dinámica de Centro</h2><p>{CENTRO_PRIORITY}. Las actividades se distribuyen según puesto, horario y personal disponible.</p><button className="primary" onClick={() => onNavigate("operacion-centro")}>Abrir mi operación de hoy</button><button className="ghost" onClick={() => onNavigate("tareas")}>Ver tareas adicionales</button></article>;
  return <article className="wide panelCard myWorkFocus">
    <div className="sectionHead"><div><h2>Qué debo estar haciendo ahora</h2><span>{user.name} · {location} · {currentTime} h</span></div><span className="statusPill">{focus.label}</span></div>
    {focus.current ? <div className="workFocusMain"><small>{focus.current.kind} · {focus.current.start}–{focus.current.end}</small><h3>{focus.current.title}</h3><TaskDescription task={{ notes: focus.current.instructions ?? "", requiresPhoto: focus.current.kind === "Tarea" ? tasks.find(task => `Tarea-${task.id}` === focus.current?.id)?.requiresPhoto : focus.current.kind === "Aseo" || routine.find(item => `Actividad-${item.id}` === focus.current?.id)?.evidence === "photo" }} /></div>
      : <div className="workFocusMain"><h3>{!focus.inShift ? "Tu turno no está activo" : focus.pending.length === 0 && items.length > 0 ? "Completaste tu agenda de hoy" : "Sin actividad asignada para este momento"}</h3><p>{!focus.inShift ? `Horario de turno: ${shift?.start}–${shift?.end}.` : "Consulta lo que sigue o pide indicaciones a tu responsable."}</p></div>}
    <div className="workFocusNext"><strong>Después</strong><span>{focus.next ? `${focus.next.start}–${focus.next.end} · ${focus.next.title}` : "No hay otra actividad futura programada hoy."}</span></div>
    {additionalTask && <div><h3>Tarea adicional para este horario: {additionalTask.title}</h3><TaskDescription task={additionalTask} /></div>}
    {focus.overdue.length > 0 && <p className="workFocusNotice">{focus.overdue.length} actividad(es) con horario vencido sin completar. Revisa tus pendientes.</p>}
    {blocked.length > 0 && <p className="workFocusNotice">{blocked.length} tarea(s) pausada(s), con incidencia o esperando autorización.</p>}
    <div className="workFocusActions"><button className="primary" onClick={() => onNavigate("asistencia")}>Ver mi agenda y registrar avance</button><button className="ghost" onClick={() => onNavigate("tareas")}>Ver mis tareas</button></div>
  </article>;
}

function Dashboard({
  user,
  attendance,
  evaluations,
  cashIncidents,
  warranties,
  shiftConfigs,
  cleaningRole,
  collaborators,
  dailyTasks,
  internalRequests,
  activityRuns,
  shiftMap,
  activitySchedules,
  workLocations,
  onNavigate,
  slaReviews,
  reviewSla,
  cashSessions,
  cashCuts,
  storeOpeningChecks,
  updateStoreOpening,
  addQuickTask,
  removeTaskWithDecision,
}: {
  user: Employee;
  attendance: Attendance[];
  evaluations: Evaluation[];
  cashIncidents: CashIncident[];
  warranties: Warranty[];
  shiftConfigs: ShiftConfig[];
  cleaningRole: CleaningRole[];
  collaborators: Employee[];
  dailyTasks: DailyTask[];
  internalRequests: InternalRequest[];
  activityRuns: ActivityRun[];
  shiftMap: Record<string, ShiftConfig>;
  activitySchedules: ActivitySchedule[];
  workLocations: WorkLocation[];
  onNavigate: (view: string) => void;
  slaReviews: SlaReview[];
  reviewSla: (sourceType: SlaReview["sourceType"], sourceId: string, employeeId: string, decision: SlaReview["decision"], note: string) => void;
  cashSessions: CashSession[];
  cashCuts: CashCut[];
  storeOpeningChecks: StoreOpeningCheck[];
  updateStoreOpening: (branch: StoreOpeningCheck["branch"], patch: Partial<StoreOpeningCheck>) => void;
  addQuickTask: (employeeId: string, title: string, notes: string, affectsEvaluation: boolean) => string;
  removeTaskWithDecision: (task: DailyTask, decision: "Sin efecto" | "Penalizar", note: string) => void;
}) {
  const [, setTick] = useState(0);
  const [showSlaReview, setShowSlaReview] = useState(false);
  useEffect(() => {
    const interval = setInterval(() => setTick((value) => value + 1), 15000);
    return () => clearInterval(interval);
  }, []);
  const today = todayKey();
  const todaysAttendance = attendance.filter((entry) => entry.date === today);
  const todaysEvaluations = evaluations.filter((entry) => entry.date === today);
  const average =
    todaysEvaluations.length === 0
      ? 0
      : todaysEvaluations.reduce((sum, entry) => sum + entry.scores.reduce((a, b) => a + b, 0) / entry.scores.length, 0) /
        todaysEvaluations.length;
  const visibleForMonitor = collaborators.filter(
    (employee) =>
      canViewAll(user) ||
      employee.supervisorId === user.id ||
      dailyTasks.some((task) => task.employeeId === employee.id && task.assignedById === user.id),
  );
  const liveStatuses = visibleForMonitor.map((employee) => ({ employee, live: liveStatusFor(employee, activityRuns, dailyTasks, shiftMap, today) }));
  const idleNow = liveStatuses.filter((entry) => entry.live.state === "idle").length;
  const reviewedSourceIds = new Set(slaReviews.filter((item) => item.date === today).map((item) => `${item.sourceType}-${item.sourceId}`));
  const breachedTasks = dailyTasks.filter((task) => task.date === today && task.startedAt && !task.completedAt && task.slaMinutes && slaStatus({ ...task, slaMinutes: task.slaMinutes }) === "Vencida" && !reviewedSourceIds.has(`Tarea-${task.id}`));
  const breachedRuns = activityRuns.filter((run) => run.date === today && run.startedAt && !run.completedAt && slaStatus(run) === "Vencida" && !reviewedSourceIds.has(`Actividad-${run.id}`));
  const breachedNow = breachedTasks.length + breachedRuns.length;
  const locationFor = (employee: Employee) => workLocations.find((item) => item.employeeId === employee.id && item.date === today)?.location ?? employee.branch;
  const ownSequence = workSequenceFor(user, today, locationFor(user), activitySchedules, dailyTasks, cleaningRole);
  const myWorkFocus = <MyWorkFocus user={user} date={oaxacaDateKey()} location={locationFor(user)} schedules={activitySchedules} tasks={dailyTasks} runs={activityRuns} cleaning={getEditableCleaningRow(user, cleaningRole, locationFor(user))} cleaningRows={cleaningRole} shift={effectiveWorkShift(user,shiftMap[user.shift],locationFor(user),today)} onNavigate={onNavigate} />;
  const openingBoard = <StoreOpeningBoard user={{...user, branch:locationFor(user)}} today={today} cashSessions={cashSessions} cashCuts={cashCuts} checks={storeOpeningChecks} attendance={attendance} collaborators={collaborators.map(employee => ({...employee, branch:locationFor(employee)}))} onUpdate={updateStoreOpening} onOpenCash={()=>onNavigate("caja")}/>;
  if (user.role === "AUXILIAR") {
    const myTasks = dailyTasks.filter((task) => task.employeeId === user.id && task.date === today);
    const myAttendance = todaysAttendance.find((entry) => entry.employeeId === user.id);
    const myEvaluation = todaysEvaluations.find((entry) => entry.employeeId === user.id);
    const myAverage = myEvaluation ? myEvaluation.scores.reduce((sum, score) => sum + score, 0) / myEvaluation.scores.length : 0;
    const myCleaning = getEditableCleaningAssignment(user, cleaningRole, locationFor(user));
    const baseShift = shiftConfigs.find((shift) => shift.key === user.shift);
    const myShift = baseShift?effectiveWorkShift(user,baseShift,locationFor(user),today):undefined;
    // Un auxiliar no veía cuántos compañeros de su misma sucursal ya estaban trabajando hoy;
    // esta cuenta no depende de permisos especiales, sólo de asistencia y colaboradores, que
    // ya llegan a todos los roles.
    const branchToday = locationFor(user);
    const coworkersToday = collaborators.filter((employee) => employee.id !== user.id && locationFor(employee) === branchToday);
    const coworkersPresent = coworkersToday.filter((employee) => todaysAttendance.some((entry) => entry.employeeId === employee.id && entry.in)).length;
    return <section className="grid">
      <RequestsPanel user={user} collaborators={collaborators} requests={internalRequests} onNavigate={onNavigate} />
      <RestEveSummary user={user}/>
      <StaffPermissions user={user} collaborators={collaborators} onNavigate={onNavigate} compact/>
      <PriorityTasksCard user={user} location={locationFor(user)} tasks={dailyTasks} day={today} onNavigate={onNavigate}/>
      <MatrizFieldSupervision user={user} collaborators={collaborators} today={today} />
      <DailyAgendaCard user={user} location={locationFor(user)} schedules={activitySchedules} cleaning={cleaningRole}/>
      {user.id!=="003"&&<WeeklyReports user={user} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Evidencia del reporte semanal" value={value} onCapture={onCapture} onClear={onClear}/>}/>}
      <InvewinProject user={user} location={locationFor(user)}/>
      <MatrizOrders user={user} location={locationFor(user)} collaborators={collaborators} />
      <UniformRole user={user} />
      {myWorkFocus}
      {openingBoard}
      <StoreOpeningReport user={user} checks={storeOpeningChecks} attendance={attendance} collaborators={collaborators} />
      <TodayAssignedActivities user={user} collaborators={collaborators} tasks={dailyTasks} onNavigate={onNavigate} />
      <article className="wide panelCard workLocationHero"><img src="/logo-xoxo-ferreton.png" alt="Xoxo Ferretón" /><MapPin /><div><small>HOY DEBES PRESENTARTE Y LABORAR EN</small><strong>{locationFor(user)}</strong><span>{locationFor(user)==="Sucursal Centro"?"Consulta tu horario asignado y la agenda dinámica de Centro. Apertura completa: 8:45–9:00.":"Tu agenda y procesos de este panel corresponden a Matriz."}</span></div></article>
      <button className="metric metricButton" onClick={() => onNavigate("tareas")}><span><ClipboardList /></span><div><strong>{myTasks.length}</strong><small>Mis tareas de hoy</small></div></button>
      <Metric label="Tareas completadas" value={String(myTasks.filter((task) => task.status === "Completada").length)} icon={<CheckCircle2 />} />
      <Metric label="Entrada de hoy" value={myAttendance?.in ?? "Pendiente"} icon={<Clock />} />
      <Metric label="Mi evaluación" value={myAverage ? myAverage.toFixed(1) : "Pendiente"} icon={<BarChart3 />} />
      <Metric label="Compañeros trabajando hoy" value={`${coworkersPresent}/${coworkersToday.length}`} icon={<UserRound />} />
      <article className="wide panelCard"><div className="sectionHead"><div><h2>Mi jornada</h2><span>Sólo información necesaria para ejecutar y reportar</span></div></div>
        <p><strong>Turno:</strong> {myShift ? `${myShift.start}-${myShift.end}` : user.shift}</p>
        <p><strong>Aseo:</strong> {myCleaning}</p>
        <p><strong>Lugar de trabajo hoy:</strong> {locationFor(user)}</p><p><strong>Jefe inmediato:</strong> {supervisorFor(user, collaborators)?.name ?? "Gerencia"}</p>
      </article>
      {locationFor(user) !== "Sucursal Centro" && <SequenceCard sequence={ownSequence} location={locationFor(user)} />}
      {locationFor(user) !== "Sucursal Centro" && <DailyContinuityCard sequence={ownSequence} />}
      <article className="wide panelCard"><h2>Mis tareas asignadas</h2><div className="taskList">{myTasks.map((task)=><div className="taskRow" key={task.id}><span>{task.start}-{task.end}<small>{task.notes}</small></span><strong>{task.title} · {task.status}</strong></div>)}{myTasks.length===0&&<p className="muted">No tienes tareas especiales asignadas hoy. Continúa con tu rutina programada.</p>}</div></article>
      <article className="wide panelCard"><h2>Regla de trabajo</h2><p>Atiende primero al cliente, ejecuta una actividad a la vez y reporta avances, evidencia o impedimentos en Registro diario o Tareas.</p></article>
    </section>;
  }
  return (
    <section className="grid">
      <RequestsPanel user={user} collaborators={collaborators} requests={internalRequests} onNavigate={onNavigate} />
      <RestEveSummary user={user}/>
      <StaffPermissions user={user} collaborators={collaborators} onNavigate={onNavigate} compact/>
      <PriorityTasksCard user={user} location={locationFor(user)} tasks={dailyTasks} day={today} onNavigate={onNavigate}/>
      <MatrizFieldSupervision user={user} collaborators={collaborators} today={today} />
      <DailyAgendaCard user={user} location={locationFor(user)} schedules={activitySchedules} cleaning={cleaningRole}/>
      {user.id!=="003"&&<WeeklyReports user={user} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Evidencia del reporte semanal" value={value} onCapture={onCapture} onClear={onClear}/>}/>}
      <InvewinProject user={user} location={locationFor(user)}/>
      <MatrizOrders user={user} location={locationFor(user)} collaborators={collaborators} />
      <UniformRole user={user} />
      {myWorkFocus}
      {openingBoard}
      <StoreOpeningReport user={user} checks={storeOpeningChecks} attendance={attendance} collaborators={collaborators} />
      <WeeklyManagementAgenda user={user} schedules={activitySchedules} today={today} onNavigate={onNavigate} />
      <TodayAssignedActivities user={user} collaborators={collaborators} tasks={dailyTasks} onNavigate={onNavigate} />
      <Metric label="Colaboradores activos" value={collaborators.length.toString()} icon={<UserRound />} />
      <Metric label="Entradas registradas hoy" value={todaysAttendance.length.toString()} icon={<Clock />} />
      <Metric label="Evaluacion promedio" value={average ? average.toFixed(1) : "0.0"} icon={<BarChart3 />} />
      <Metric label="Garantias abiertas" value={warranties.filter((item) => !["Resuelta", "Rechazada"].includes(item.status)).length.toString()} icon={<ShieldCheck />} />
      <button className="metric metricButton" onClick={() => onNavigate("tareas")}><span><Clock /></span><div><strong>{idleNow}</strong><small>En tiempo libre ahora</small></div></button>
      <button className="metric metricButton" onClick={() => setShowSlaReview((value)=>!value)}><span><AlertTriangle /></span><div><strong>{breachedNow}</strong><small>SLA vencidos ahora · ver detalle</small></div></button>

      {showSlaReview && <SlaReviewPanel user={user} collaborators={collaborators} tasks={breachedTasks} runs={breachedRuns} reviews={slaReviews.filter((item)=>item.date===today)} onReview={reviewSla} />}

      <article className="wide panelCard">
        <div className="sectionHead">
          <h2>Resumen operativo</h2>
          <span>Usuario activo: {user.name}</span>
        </div>
        <div className="summaryRows">
          <p>
            <strong>Correo de contacto:</strong> xoxoferreton1@gmail.com
          </p>
          <p>
            <strong>WhatsApp:</strong> 9511251386
          </p>
          <p>
            <strong>Regla de jerarquia:</strong> un colaborador solo puede asignar tareas a niveles inferiores.
          </p>
          <p>
            <strong>Alertas pendientes:</strong> {cashIncidents.length} incidencias de caja, {warranties.length} garantias registradas.
          </p>
        </div>
      </article>

      {isAreaLead(user) ? <AreaLeadershipProfile /> : <article className="wide panelCard">
        <div className="sectionHead">
          <h2>Mi puesto</h2>
          <span>{profileFor(user.role)?.reportTo}</span>
        </div>
        <p>{profileFor(user.role)?.objective}</p>
        <div className="pillList">
          {(profileFor(user.role)?.baseActivities ?? []).slice(0, 6).map((activity) => (
            <span key={activity}>{activity}</span>
          ))}
        </div>
      </article>}
      <MatrizCleaningRoster user={user} today={today} />
      <MatrizOrderCoordination user={user} today={today} />
      <DecemberAreaObjective user={user} tasks={dailyTasks} />

      {locationFor(user) !== "Sucursal Centro" && <SequenceCard sequence={ownSequence} location={locationFor(user)} />}

      {(canViewAll(user) || dailyTasks.some((task) => task.assignedById === user.id)) && (
        <article className="wide panelCard">
          <div className="sectionHead">
            <div>
              <h2>Monitor en vivo</h2>
              <span>Que esta haciendo cada colaborador ahora mismo, con SLA en tiempo real y tiempos libres</span>
            </div>
          </div>
          <div className="operationTable liveMonitorTable">
            <div className="operationRow head">
              <span>Colaborador</span>
              <span>Entrada</span>
              <span>Actividad en vivo</span>
              <span>Estado SLA</span>
              <span>Seguimiento</span>
            </div>
            {liveStatuses.map(({ employee, live }) => {
              const dayAttendance = attendance.find((entry) => entry.employeeId === employee.id && entry.date === today);
              const activeTask =
                dailyTasks.find(
                  (task) =>
                    task.employeeId === employee.id &&
                    task.date === today &&
                    ["En proceso", "Incidencia", "Pausada"].includes(task.status),
                ) ?? dailyTasks.find((task) => task.employeeId === employee.id && task.date === today);
              const sequence = workSequenceFor(employee, today, locationFor(employee), activitySchedules, dailyTasks, cleaningRole);
              return (
                <div className="operationRow" key={employee.id}>
                  <strong>{employee.name}</strong>
                  <span>{dayAttendance?.in ?? "Sin entrada"}</span>
                  <span>{live.label}</span>
                  <span>
                    <span className={`statusPill ${live.className}`}>{live.sub}</span>
                    {activeTask?.approvalStatus === "Pendiente" ? <small className="danger">Requiere aprobacion</small> : null}
                  </span>
                  <span><small>Anterior: {sequence.previous?.title ?? "--"}</small><strong>Ahora: {sequence.current?.title ?? live.label}</strong><small>Siguiente: {sequence.next?.title ?? "--"} · {locationFor(employee)}</small>{(canViewAll(user) || employee.supervisorId === user.id) && <button className="ghost compact" onClick={() => onNavigate("tareas")}>Cambiar o quitar actividad</button>}</span>
                </div>
              );
            })}
          </div>
        </article>
      )}

      {canGovern(user) && (
        <TeamActivityBoard
          user={user}
          today={today}
          employees={visibleForMonitor}
          collaborators={collaborators}
          dailyTasks={dailyTasks}
          activityRuns={activityRuns}
          shiftMap={shiftMap}
          attendance={attendance}
          addQuickTask={addQuickTask}
          removeTaskWithDecision={removeTaskWithDecision}
        />
      )}

      <article className="panelCard">
        <h2>Tareas asignadas hoy</h2>
        <div className="taskList">
          {dailyTasks
            .filter((task) => task.date === todayKey())
            .slice(0, 6)
            .map((task) => (
              <div className="taskRow" key={task.id}>
                <span>{collaborators.find((person) => person.id === task.employeeId)?.name}</span>
                <strong>{task.title}</strong>
              </div>
            ))}
        </div>
      </article>

      <article className="panelCard">
        <h2>Aseo de hoy</h2>
        <div className="taskList">
          {cleaningRole.filter(row => canViewAll(user) || row.branch === locationFor(user)).slice(0, 6).map((row) => {
            const dayName = weekDays[(new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7];
            const published = row.datedAssignments?.[today];
            const name = published ? collaborators.find(person => person.id === published.person)?.name ?? "Sin cobertura" : row.assignments[dayName] || "Sin asignar";
            return (
              <div key={row.activity} className="taskRow">
                <span>{row.activity}</span>
                <strong>
                  {name} · {published?.start ?? row.start}-{published?.end ?? row.end}
                </strong>
              </div>
            );
          })}
        </div>
      </article>

      <article className="panelCard">
        <h2>Turnos</h2>
        {shiftConfigs.map((shift) => (
          <div className="taskRow" key={shift.key}>
            <span>{shift.name}</span>
            <strong>
              {shift.start}-{shift.end}
            </strong>
          </div>
        ))}
      </article>
    </section>
  );
}

function TeamActivityBoard({
  user,
  today,
  employees,
  collaborators,
  dailyTasks,
  activityRuns,
  shiftMap,
  attendance,
  addQuickTask,
  removeTaskWithDecision,
}: {
  user: Employee;
  today: string;
  employees: Employee[];
  collaborators: Employee[];
  dailyTasks: DailyTask[];
  activityRuns: ActivityRun[];
  shiftMap: Record<string, ShiftConfig>;
  attendance: Attendance[];
  addQuickTask: (employeeId: string, title: string, notes: string, affectsEvaluation: boolean) => string;
  removeTaskWithDecision: (task: DailyTask, decision: "Sin efecto" | "Penalizar", note: string) => void;
}) {
  return (
    <article className="wide panelCard teamActivityBoard">
      <div className="sectionHead">
        <div>
          <h2>Actividades del equipo</h2>
          <span>Actividad en vivo, pendientes, terminadas hoy y quién asignó cada una. Puedes asignar o quitar actividades, con o sin efecto en la evaluación.</span>
        </div>
        <strong>{employees.length} colaboradores</strong>
      </div>
      <div className="stack">
        {employees.map((employee) => (
          <TeamActivityRow
            key={employee.id}
            employee={employee}
            collaborators={collaborators}
            employeeTasks={dailyTasks.filter((task) => task.employeeId === employee.id && task.date === today)}
            live={liveStatusFor(employee, activityRuns, dailyTasks, shiftMap, today)}
            todaysAttendance={attendance.find((entry) => entry.employeeId === employee.id && entry.date === today)}
            addQuickTask={addQuickTask}
            removeTaskWithDecision={removeTaskWithDecision}
          />
        ))}
        {employees.length === 0 && <p className="muted">No hay colaboradores visibles para tu usuario.</p>}
      </div>
    </article>
  );
}

function TeamActivityRow({
  employee,
  collaborators,
  employeeTasks,
  live,
  todaysAttendance,
  addQuickTask,
  removeTaskWithDecision,
}: {
  employee: Employee;
  collaborators: Employee[];
  employeeTasks: DailyTask[];
  live: ReturnType<typeof liveStatusFor>;
  todaysAttendance?: Attendance;
  addQuickTask: (employeeId: string, title: string, notes: string, affectsEvaluation: boolean) => string;
  removeTaskWithDecision: (task: DailyTask, decision: "Sin efecto" | "Penalizar", note: string) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [affectsEvaluation, setAffectsEvaluation] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeNote, setRemoveNote] = useState("");
  const [quickTaskError, setQuickTaskError] = useState("");

  const pending = employeeTasks.filter((task) => ["Pendiente", "En proceso", "Pausada", "Incidencia"].includes(task.status));
  const completed = employeeTasks.filter((task) => task.status === "Completada");

  const submitAdd = () => {
    if (title.trim().length < 3) return;
    const error = addQuickTask(employee.id, title.trim(), notes.trim(), affectsEvaluation);
    setQuickTaskError(error);
    if (error) return;
    setTitle(""); setNotes(""); setAffectsEvaluation(true); setShowAdd(false);
  };

  const startRemoving = (id: string) => { setRemovingId(id); setRemoveNote(""); };
  const cancelRemoving = () => { setRemovingId(null); setRemoveNote(""); };
  const confirmRemove = (task: DailyTask, decision: "Sin efecto" | "Penalizar") => {
    removeTaskWithDecision(task, decision, removeNote);
    cancelRemoving();
  };

  return (
    <div className="teamActivityRow">
      <div className="sectionHead">
        <div>
          <strong>{employee.name}</strong>
          <small>{employee.roleLabel} · {employee.branch} · entrada {todaysAttendance?.in ?? "sin registrar"}</small>
        </div>
        <span className={`statusPill ${live.className}`}>{live.label}</span>
      </div>
      <div className="teamActivityLists">
        <div>
          <small>Pendientes ({pending.length})</small>
          {pending.map((task) => (
            <div className="teamActivityTask" key={task.id}>
              <span>
                {task.title}
                <small> {task.status} · asignó {collaborators.find((person) => person.id === task.assignedById)?.name ?? task.assignedById}{task.affectsEvaluation === false ? " · no afecta evaluación" : ""}</small>
                <TaskDescription task={task} />
              </span>
              {removingId === task.id ? (
                <div className="teamActivityRemove">
                  <input value={removeNote} onChange={(event) => setRemoveNote(event.target.value)} placeholder="Motivo (mínimo 10 caracteres)" />
                  <button className="ghost compact" disabled={removeNote.trim().length < 10} onClick={() => confirmRemove(task, "Sin efecto")}>Quitar sin afectar</button>
                  <button className="ghost danger compact" disabled={removeNote.trim().length < 10} onClick={() => confirmRemove(task, "Penalizar")}>Quitar y penalizar -1</button>
                  <button className="ghost compact" onClick={cancelRemoving}>Cancelar</button>
                </div>
              ) : (
                <button className="ghost compact" onClick={() => startRemoving(task.id)}>Quitar</button>
              )}
            </div>
          ))}
          {pending.length === 0 && <p className="muted">Sin pendientes hoy.</p>}
        </div>
        <div>
          <small>Completadas hoy ({completed.length})</small>
          {completed.map((task) => (
            <div className="teamActivityTask" key={task.id}>
              <span>{task.title} <small>asignó {collaborators.find((person) => person.id === task.assignedById)?.name ?? task.assignedById}</small></span>
            </div>
          ))}
          {completed.length === 0 && <p className="muted">Aún ninguna.</p>}
        </div>
      </div>
      {showAdd ? (
        <div className="teamActivityAdd">
          <p className="muted">Puede coincidir con la rutina. Solo una tarea adicional por horario.</p>
          {quickTaskError && <p role="alert" className="loginError">{quickTaskError}</p>}
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Título de la actividad" />
          <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Instrucción breve (opcional)" />
          <label><input type="checkbox" checked={affectsEvaluation} onChange={(event) => setAffectsEvaluation(event.target.checked)} /> Afecta evaluación</label>
          <button className="primary compact" disabled={title.trim().length < 3} onClick={submitAdd}>Asignar</button>
          <button className="ghost compact" onClick={() => setShowAdd(false)}>Cancelar</button>
        </div>
      ) : (
        <button className="ghost compact" onClick={() => setShowAdd(true)}>+ Asignar actividad</button>
      )}
    </div>
  );
}

export function AttendanceView({
  onNavigate,
  user,
  attendanceBusy = false,
  attendanceSync,
  centroCleaningBoard,
  attendance,
  dailyClosures,
  collaborators,
  myAttendance,
  updateAttendance,
  registerAttendanceFor,
  myEval,
  shift,
  activitySchedules,
  cleaningAssignment,
  cleaningRow,
  cleaningRows,
  dailyTasks,
  allDailyTasks,
  setDailyTasks,
  startDailyTask,
  dependencyStatus = {},
  activityRuns,
  startActivityRun,
  completeActivityRun,
  setActivityEvidence,
  workLocation,
  setActivityPhoto,
}: {
  onNavigate: (view: string) => void;
  user: Employee;
  attendanceBusy?: boolean;
  attendanceSync?: {checkedAt:string;error:string;refresh:()=>void};
  centroCleaningBoard?: React.ReactNode;
  attendance: Attendance[];
  dailyClosures: DailyClosure[];
  collaborators: Employee[];
  myAttendance?: Attendance;
  updateAttendance: (field: keyof Attendance) => void;
  registerAttendanceFor: (employeeId: string) => void;
  myEval?: Evaluation & { average: number; rate: number };
  shift?: ShiftConfig;
  activitySchedules: ActivitySchedule[];
  cleaningAssignment: string;
  cleaningRow?: CleaningRole;
  cleaningRows: CleaningRole[];
  dailyTasks: DailyTask[];
  allDailyTasks: DailyTask[];
  setDailyTasks: (value: DailyTask[]) => void;
  dependencyStatus?: Record<string,DependencyState>;
  startDailyTask: (task: DailyTask) => void;
  activityRuns: ActivityRun[];
  startActivityRun: (item: {
    itemType: ActivityRun["itemType"];
    itemId: string;
    title: string;
    scheduledStart: string;
    scheduledEnd: string;
    slaMinutes: number;
    evidence?: string;
  }) => void;
  completeActivityRun: (id: string) => void;
  setActivityEvidence: (id: string, evidence: EvidenceCapture | undefined) => void;
  setActivityPhoto: (id: string, phase: "before" | "after", evidence: EvidenceCapture | undefined) => void;
  workLocation: string;
}) {
  // Refresca cada 30s para que el bloqueo de las 8:45 se active sin necesidad de recargar.
  const [, setArrivalTick] = useState(0);
  useEffect(() => {
    const interval = window.setInterval(() => setArrivalTick((value) => value + 1), 30000);
    return () => window.clearInterval(interval);
  }, []);
  const canRegisterLateAttendance = LATE_ATTENDANCE_OVERRIDE_IDS.includes(user.id);
  const [lateEmployeeId, setLateEmployeeId] = useState("");
  const today = todayKey();
  const cleaningControl = useCleaningDeadline(today,user.id);
  const slots = buildRoutine(user, activitySchedules, cleaningRows, workLocation, today);
  const ownRuns = activityRuns.filter(run => run.employeeId === user.id && run.date === today);
  const [cleaningEvidenceSlot, setCleaningEvidenceSlot] = useState<string>();
  const isControlledCleaning = (slot: (typeof slots)[number]) => slot.kind === "Aseo" || activitySchedules.some(item=>item.id===slot.itemId&&item.area.toLowerCase().includes("aseo"));
  const startSlot = (slot: (typeof slots)[number]) => {
    if(isControlledCleaning(slot)){void cleaningControl.action(slot.key,"start");return;}
    const run = findSlotRun(slot, ownRuns);
    startActivityRun({ itemType: run?.itemType ?? (slot.kind === "Aseo" ? "Aseo" : "Actividad"), itemId: run?.itemId ?? slot.itemId, title: slot.title, scheduledStart: slot.start, scheduledEnd: slot.end, slaMinutes: slot.slaMinutes, evidence: slot.evidence });
  };
  const renderSlot = (slot: (typeof slots)[number]) => {
    if(slot.itemId===INVEWIN_ID)return <InvewinProject key={slot.key} user={user} location={workLocation}/>;
    const controlled=isControlledCleaning(slot);const gate=cleaningControl.gates.find(g=>g.key===slot.key);
    const run = controlled ? gate?.run : findSlotRun(slot, ownRuns);
    return <LiveActivityCard title={slot.title} scheduledStart={gate?.start??slot.start} scheduledEnd={gate?.end??slot.end} slaMinutes={slot.slaMinutes} evidence={slot.evidence} run={run}
      blockedReason={controlled?(cleaningControl.error||gate?.reason||(!gate?"Verificando horario de aseo en el servidor…":"")):undefined} actionBusy={controlled&&cleaningControl.busy} recovery={controlled&&gate?.recovery} isCleaning={controlled}
      onStart={() => startSlot(slot)} onComplete={id=>controlled?void cleaningControl.action(slot.key,"complete"):completeActivityRun(id)}
      onCaptureEvidence={value => { if (run) setActivityEvidence(run.id, value); }} onClearEvidence={() => { if (run) setActivityEvidence(run.id, undefined); }}
      onCapturePhoto={(phase, value) => { if(controlled){void cleaningControl.action(slot.key,"photo",phase,value);return;}if (run) setActivityPhoto(run.id, phase, value); }} onClearPhoto={phase => { if(controlled){void cleaningControl.action(slot.key,"photo",phase);return;}if (run) setActivityPhoto(run.id, phase, undefined); }} />;
  };
  const attendanceLog = attendance
    .flatMap((entry) => ([
      entry.in ? { employeeId: entry.employeeId, date: entry.date, time: entry.in, event: "Entrada" } : undefined,
      entry.lunchOut ? { employeeId: entry.employeeId, date: entry.date, time: entry.lunchOut, event: "Salida a comida" } : undefined,
      entry.lunchIn ? { employeeId: entry.employeeId, date: entry.date, time: entry.lunchIn, event: "Regreso de comida" } : undefined,
      entry.out ? { employeeId: entry.employeeId, date: entry.date, time: entry.out, event: "Salida" } : undefined,
    ]).filter(Boolean) as { employeeId: string; date: string; time: string; event: string }[])
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

  const updateTask = (id: string, patch: Partial<DailyTask>) => {
    setDailyTasks(allDailyTasks.map((task) => (task.id === id ? { ...task, ...patch } : task)));
  };
  const pauseTaskForIncident = (task: DailyTask, incidentNote: string) => {
    if (needsAreaReport(task) && incidentNote.trim().length < 10) {
      showActionError(["Detalla qué quedó pendiente y por qué (mínimo 10 caracteres)."]);
      return;
    }
    updateTask(task.id, {
      status: "Pausada",
      paused: true,
      approvalStatus: "Pendiente",
      incidentNote,
    });
  };
  const completeTask = (task: DailyTask) => {
    const problems=taskCompletionProblems(task);if(task.dependsOnTaskIds?.length&&dependencyStatus[task.id]?.ready!==true)problems.push("Espera la notificación: la etapa anterior del equipo aún no termina.");if(problems.length){showActionError(problems);return;}
    updateTask(task.id, { status: "Completada", completedAt: new Date().toISOString() });
  };

  return (
    <section className="grid two">
      <article className="panelCard">
        <div className="sectionHead">
          <h2>Entrada del dia</h2>
          <span>
            {shift ? `${shift.start} - ${shift.end} / comida ${shift.lunchStart} - ${shift.lunchEnd}` : "Turno por asignar"}
          </span>
        </div>
        <p className="statusPill ok">Lugar de trabajo hoy: {workLocation}</p>
        {workLocation === "Sucursal Centro" ? centroCleaningBoard : <>
        <div className="cleaningHero">
          <Sparkles />
          <div>
            <small>Aseo asignado automaticamente</small>
            <strong>{cleaningAssignment}</strong>
          </div>
        </div>
        <p className="calendarWarning" role="status">Regla de aseo: si vence el horario configurado y sigue pendiente, se detiene. Sólo se habilita automáticamente desde la hora de salida asignada; conserva el avance y el incumplimiento del horario original.</p>
        {slots.filter(slot => slot.kind === "Aseo").map(slot => {
          const run = findSlotRun(slot, ownRuns);
          const deadlineGate=cleaningControl.gates.find(g=>g.key===slot.key);
          const expanded = cleaningEvidenceSlot === slot.key;
          return <div className="cleaningQuickEvidence" key={slot.key}>
            {deadlineGate?.expired&&<p className="calendarWarning" role="status">{deadlineGate.blocked?deadlineGate.reason:`Recuperación disponible desde las ${deadlineGate.exitTime}; la entrega conservará el retraso.`}</p>}
            <button type="button" className="primary compact" aria-expanded={expanded} aria-controls={`cleaning-evidence-${slot.key}`} onClick={() => {
              if (!expanded && !run?.startedAt && !isControlledCleaning(slot)) startSlot(slot);
              setCleaningEvidenceSlot(expanded ? undefined : slot.key);
            }}><Camera size={16} /> {expanded ? "Ocultar evidencia" : run?.beforeEvidenceCapture && run?.afterEvidenceCapture ? "Ver evidencia" : "Tomar o subir evidencia"}{slots.filter(item => item.kind === "Aseo").length > 1 ? ` · ${slot.title}` : ""}</button>
            {expanded && <div id={`cleaning-evidence-${slot.key}`}>
              {renderSlot(slot)}
              <p className="muted">{slot.instructions}</p>
            </div>}
          </div>;
        })}
        <p className="muted">Toma o sube las fotos de antes y después aquí mismo. El botón inicia el aseo si está pendiente; cada foto se guarda en el mismo registro de la agenda. La atención al cliente tiene prioridad.</p>
        </>}
        {(() => {
          const nowMinutes = timeToMinutes(timeNow());
          const arrivalBlocked = workLocation !== "Sucursal Centro" && !myAttendance?.in && nowMinutes >= ARRIVAL_BLOCK_AT;
          const punctuality = arrivalPunctuality(myAttendance?.in ? timeToMinutes(myAttendance.in) : nowMinutes);
          return (
            <>
              <WeeklyReports user={user} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Evidencia del reporte semanal" value={value} onCapture={onCapture} onClear={onClear}/>}/>
                  <AttendanceReadiness user={user} hasEntry={Boolean(myAttendance?.in)} hasExit={Boolean(myAttendance?.out)} renderPhoto={(value,onCapture,onClear)=><PhotoCapture label="Uniforme y herramientas" value={value} onCapture={onCapture} onClear={onClear}/>} />
              {attendanceSync&&<div className="attendanceSyncStatus"><p>{attendanceSync.checkedAt?`Asistencias verificadas en el servidor: ${new Date(attendanceSync.checkedAt).toLocaleTimeString("es-MX",{timeZone:"America/Mexico_City"})}. Actualización cada 15 segundos.`:"Verificando asistencias con el servidor…"}</p>{attendanceSync.error&&<p className="loginError">No se pudo actualizar: {attendanceSync.error}. Se conserva la última consulta; no se supone una checada nueva.</p>}<button type="button" className="ghost" onClick={attendanceSync.refresh}>Actualizar asistencias</button></div>}
              <div className="punchGrid">
                <button disabled={attendanceBusy || arrivalBlocked || Boolean(myAttendance?.in)} onClick={() => updateAttendance("in")}>
                  Entrada {myAttendance?.in && <span>{myAttendance.in}</span>}
                  {!myAttendance?.in && <small className={`statusPill ${punctuality.className}`}>{workLocation === "Sucursal Centro" ? `Horario asignado: ${shift?.start ?? "08:45"}` : punctuality.label}</small>}
                </button>
                <button disabled={attendanceBusy} onClick={() => updateAttendance("lunchOut")}>Salida comida {myAttendance?.lunchOut && <span>{myAttendance.lunchOut}</span>}</button>
                <button disabled={attendanceBusy} onClick={() => updateAttendance("lunchIn")}>Entrada comida {myAttendance?.lunchIn && <span>{myAttendance.lunchIn}</span>}</button>
                <button onClick={() => updateAttendance("out")}>Salida {myAttendance?.out && <span>{myAttendance.out}</span>}</button>
              </div>
              {myAttendance?.in && <p className="muted">Ubicación al registrar entrada: {locationLabel(myAttendance.arrivalLocation)}{myAttendance.arrivalLocation?.accuracyM ? ` · precisión ±${Math.round(myAttendance.arrivalLocation.accuracyM)} m` : ""}</p>}
              {arrivalBlocked && (
                <p className="loginError">
                  Ya pasaron las 8:45 y no registraste tu entrada: hoy cuenta como día no laborable. Si tenías permiso o aviso previo, pide a un director que la registre por ti.
                </p>
              )}
            </>
          );
        })()}
        {canRegisterLateAttendance && (() => {
          const nowMinutes = timeToMinutes(timeNow());
          if (nowMinutes < ARRIVAL_BLOCK_AT) return null;
          const pendingEmployees = collaborators.filter((employee) => !attendance.some((entry) => entry.employeeId === employee.id && entry.date === today && entry.in));
          if (pendingEmployees.length === 0) return null;
          return (
            <div className="lateAttendancePanel">
              <strong>Registrar entrada tardía de un colaborador</strong>
              <small>Sólo para permisos, avisos o imprevistos ya autorizados fuera del sistema.</small>
              <div className="inlineTimes">
                <select value={lateEmployeeId} onChange={(event) => setLateEmployeeId(event.target.value)}>
                  <option value="">Selecciona colaborador</option>
                  {pendingEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
                </select>
                <button className="ghost compact" disabled={!lateEmployeeId} onClick={() => { registerAttendanceFor(lateEmployeeId); setLateEmployeeId(""); }}>Registrar entrada ahora</button>
              </div>
            </div>
          );
        })()}
      </article>

      <article className="panelCard">
        <div className="sectionHead">
          <h2>Actividades programadas</h2>
          <span>Cronometro en vivo · SLA por actividad</span>
        </div>
        <div className="taskList liveList">
          {slots.map(slot => {
            return <div className="scheduledMission" key={slot.key}>
              {renderSlot(slot)}
              <p className="muted">{slot.instructions}</p>
            </div>;
          })}
          {!slots.length && <p>{workLocation === "Sucursal Centro" ? "Consulta tu agenda y evidencias en Operación Centro." : "Sin rutina asignada. Consulta a tu responsable."}</p>}

        </div>
      </article>

      <article className="panelCard">
        <h2>Tareas asignadas por superior</h2>
        <div className="taskList">
          {dailyTasks.length ? (
            dailyTasks.map((task) => {
              const sla = task.slaMinutes ?? Math.max(15, timeToMinutes(task.end) - timeToMinutes(task.start));
              const status = task.completedAt
                ? task.status
                : slaStatus({ ...task, completedAt: undefined, slaMinutes: sla });
              return (
                <div className="taskProgressCard" key={task.id}>
                  <div className="sectionHead">
                    <span>
                      <strong>{task.title}</strong>
                      <small>
                        {task.start}-{task.end} · {task.priority} · SLA {sla} min{timingLabel(task) ? ` · ${timingLabel(task)}` : ""}
                      </small>
                    </span>
                    <span className={`statusPill ${slaClassName(status as SlaState)}`}>
                      {task.status === "Pausada" || task.status === "Incidencia" ? task.status : status}
                    </span>
                  </div>
                  {task.startedAt && !task.completedAt && <LiveStopwatch startedAt={task.startedAt} slaMinutes={sla} pausedAt={task.pausedAt} pausedMinutes={task.pausedMinutes} />}
                  <TaskDescription task={task} onNavigate={onNavigate} />
                  <div className="taskProgressInputs">
                    <input
                      value={task.currentStep ?? ""}
                      disabled={task.paused}
                      onChange={(event) => updateTask(task.id, { currentStep: event.target.value })}
                      placeholder="Paso actual de la tarea"
                    />
                    <textarea
                      value={task.employeeComment ?? ""}
                      disabled={task.paused}
                      onChange={(event) => updateTask(task.id, { employeeComment: event.target.value })}
                      placeholder="Comentario de avance"
                    />
                    <textarea
                      value={task.incidentNote ?? ""}
                      onChange={(event) => updateTask(task.id, { incidentNote: event.target.value })}
                      placeholder={needsAreaReport(task) ? "Indica a Celina qué quedó pendiente y por qué" : "Incidencia que detiene la tarea"}
                    />
                  </div>
                  {(task.processId || needsAreaReport(task)) && <label className="taskDelivery">{needsAreaReport(task) ? "Reporte para Celina" : "Resultado para entregar"}<textarea value={task.deliveryNote ?? ""} disabled={task.paused} onChange={(event) => updateTask(task.id, { deliveryNote: event.target.value })} placeholder="Registra el resultado, la evidencia, los pendientes y su motivo (mínimo 10 caracteres)." /></label>}
                  {task.requiresPhoto && <div className="beforeAfterEvidence"><div><strong>1. Foto antes de realizar la tarea</strong><PhotoCapture label="Antes de la tarea" value={task.beforeEvidenceCapture} onCapture={(evidence)=>updateTask(task.id,{beforeEvidenceCapture:evidence})} onClear={()=>updateTask(task.id,{beforeEvidenceCapture:undefined})}/></div>{task.startedAt && <div><strong>2. Foto del resultado final</strong><PhotoCapture label="Después de la tarea" value={task.afterEvidenceCapture} onCapture={(evidence)=>updateTask(task.id,{afterEvidenceCapture:evidence})} onClear={()=>updateTask(task.id,{afterEvidenceCapture:undefined})}/></div>}</div>}
                  {task.workflowKind&&<TeamTaskFields task={task} onUpdate={patch=>updateTask(task.id,patch)}/>}
                  {task.dependsOnTaskIds?.length&&<p>{dependencyStatus[task.id]?.ready?"Notificación recibida: etapa anterior terminada.":"En espera de la etapa anterior del equipo; no iniciar todavía."}</p>}
                  {task.requiresPhoto && !task.startedAt && <p className="muted">Registra la foto inicial para poder iniciar la tarea. Después podrás registrar la foto final y marcarla completada.</p>}
                  <div className="taskActions">
                    {(!task.startedAt || !!task.pausedAt) && (
                      <button className="ghost compact" onClick={()=>{const problems:string[]=[];if(task.dependsOnTaskIds?.length&&dependencyStatus[task.id]?.ready!==true)problems.push("Espera la notificación de la etapa anterior del equipo.");if(task.requiresPhoto&&!task.beforeEvidenceCapture)problems.push("Falta la foto de antes de realizar la tarea.");if(task.paused&&!["Cliente","Seguridad"].includes(task.pauseReason??""))problems.push("La tarea requiere autorización de tu superior para reanudarse.");if(problems.length){showActionError(problems,"No se puede iniciar todavía");return;}startDailyTask(task);}}>
                        {task.pausedAt ? "Retomar tarea" : "Iniciar tarea"}
                      </button>
                    )}
                    <button
                      className="ghost danger"
                      disabled={task.paused}
                      onClick={() => pauseTaskForIncident(task, task.incidentNote || (needsAreaReport(task) ? "" : "Incidencia reportada por colaborador"))}
                    >
                      Reportar incidencia y pausar
                    </button>
                    <button className="primary compact" disabled={task.status==="Completada"} onClick={() => completeTask(task)}>
                      Marcar completada
                    </button>
                  </div>
                  {task.paused && <p className="muted">{task.pausedAt ? `Pausa por ${task.pauseReason}. Retoma al terminar; este tiempo no se cuenta como trabajo de la tarea.` : "Tarea pausada hasta aprobación del superior."}</p>}
                </div>
              );
            })
          ) : (
            <p className="muted">Sin tareas especiales asignadas hoy.</p>
          )}
        </div>
      </article>

      <article className="panelCard">
        <h2>Mi evaluacion de hoy</h2>
        {myEval ? (
          <div className="scoreBox">
            <strong>{myEval.average.toFixed(1)}</strong>
            <span>Comision estimada: {(myEval.rate * 100).toFixed(0)}%</span>
            <p>{myEval.note || "Sin observaciones"}</p>
          </div>
        ) : (
          <p className="muted">Aun no hay evaluacion registrada para hoy.</p>
        )}
      </article>

      {canViewAll(user) && (
        <article className="wide panelCard">
          <div className="sectionHead">
            <div><h2>Bitácora de registros</h2><span>Quién se registró, qué movimiento hizo y a qué hora</span></div>
            <strong>{attendanceLog.length} movimientos</strong>
          </div>
          <div className="operationTable attendanceLogTable">
            <div className="operationRow head"><span>Colaborador</span><span>Número</span><span>Sucursal</span><span>Registro</span><span>Fecha y hora</span></div>
            {attendanceLog.slice(0, 100).map((entry, index) => {
              const employee = collaborators.find((person) => person.id === entry.employeeId);
              return <div className="operationRow" key={`${entry.employeeId}-${entry.date}-${entry.time}-${entry.event}-${index}`}><strong>{employee?.name ?? "Colaborador no encontrado"}</strong><span>{employee?.id ?? entry.employeeId}</span><span>{employee?.branch ?? "--"}</span><span className="statusPill ok">{entry.event}</span><strong>{entry.date} · {entry.time}</strong></div>;
            })}
            {attendanceLog.length === 0 && <p className="muted">Todavía no hay registros de asistencia.</p>}
          </div>
        </article>
      )}

      {canViewAll(user) && (() => {
        const processLog = [
          ...activityRuns
            .filter((run) => run.date === today)
            .map((run) => ({ id: run.id, employeeId: run.employeeId, kind: run.itemType, title: run.title, scheduled: `${run.scheduledStart}-${run.scheduledEnd}`, startedAt: run.startedAt, completedAt: run.completedAt, status: run.status })),
          ...allDailyTasks
            .filter((task) => task.date === today)
            .map((task) => ({ id: task.id, employeeId: task.employeeId, kind: "Tarea" as const, title: task.title, scheduled: `${task.start}-${task.end}`, startedAt: task.startedAt, completedAt: task.completedAt, status: task.status })),
        ].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
        return (
          <article className="wide panelCard">
            <div className="sectionHead">
              <div><h2>Bitácora de procesos y aseo (todo el personal)</h2><span>A qué hora inició y terminó cada quien su aseo, actividad o tarea de hoy</span></div>
              <strong>{processLog.length} registros</strong>
            </div>
            <div className="operationTable processLogTable">
              <div className="operationRow head"><span>Colaborador</span><span>Tipo</span><span>Título</span><span>Horario</span><span>Inicio</span><span>Fin</span><span>Estado</span></div>
              {processLog.slice(0, 150).map((entry) => {
                const employee = collaborators.find((person) => person.id === entry.employeeId);
                return (
                  <div className="operationRow" key={entry.id}>
                    <strong>{employee?.name ?? "Colaborador no encontrado"}</strong>
                    <span>{entry.kind}</span>
                    <span>{entry.title}</span>
                    <span>{entry.scheduled}</span>
                    <span>{entry.startedAt ? new Date(entry.startedAt).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" }) : "Sin iniciar"}</span>
                    <span>{entry.completedAt ? new Date(entry.completedAt).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" }) : "--"}</span>
                    <span className={`statusPill ${entry.status === "Completada" || entry.status === "Completada con retraso" ? "ok" : entry.status === "Vencida" ? "danger" : "warn"}`}>{entry.status}</span>
                  </div>
                );
              })}
              {processLog.length === 0 && <p className="muted">Todavía no hay actividades, aseo o tareas registradas hoy.</p>}
            </div>
          </article>
        );
      })()}

      {canViewAll(user) && (
        <article className="wide panelCard">
          <div className="sectionHead"><div><h2>Cortes diarios guardados</h2><span>Cada día anterior queda cerrado como evidencia y el nuevo día inicia separado.</span></div><strong>{dailyClosures.length} cortes</strong></div>
          <div className="taskList">{dailyClosures.slice(0, 30).map((closure) => <div className="taskRow" key={closure.date}><span><strong>{closure.date}</strong><small>Cerrado {new Date(closure.closedAt).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}</small></span><span>Asistencias: {closure.attendanceRecords} · Tareas pendientes: {closure.incompleteTasks} · Actividades pendientes: {closure.incompleteActivities ?? 0} · Procesos pendientes: {closure.incompleteProcesses}</span><strong className={closure.alertsCreated ? "danger" : "ok"}>{closure.alertsCreated} alertas</strong></div>)}</div>
        </article>
      )}
    </section>
  );
}

function ImageLightbox({ src, label, onClose }: { src: string; label: string; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab") {
        const buttons = closeRef.current?.parentElement?.querySelectorAll<HTMLButtonElement>("button");
        if (!buttons?.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", onKey); previousFocus?.focus(); };
  }, [onClose]);
  return createPortal(
    <div className="lightboxBackdrop" role="dialog" aria-modal="true" aria-label={label} onClick={onClose}>
      <div className="lightboxFrame" onClick={(event) => event.stopPropagation()}>
        <div className="lightboxToolbar">
          <span>{label} · {Math.round(scale * 100)}%</span>
          <button type="button" className="ghost compact" onClick={() => setScale(Math.max(1, scale - 0.5))}>Reducir</button>
          <button type="button" className="ghost compact" onClick={() => setScale(Math.min(4, scale + 0.5))}>Ampliar</button>
          <button type="button" className="ghost compact" onClick={() => setScale(1)}>Ajustar</button>
          <button ref={closeRef} type="button" className="ghost compact lightboxClose" onClick={onClose}>Cerrar ✕</button>
        </div>
        <div className="lightboxViewport"><img src={src} alt={label} style={{ width: `${scale * 100}%`, maxWidth: "none", maxHeight: scale === 1 ? "78vh" : "none" }} /></div>
      </div>
    </div>, document.body
  );
}

export function EvidenceCaptured({
  value,
  label,
  onClear,
  retakeLabel,
  readOnly,
}: {
  value: EvidenceCapture;
  label: string;
  onClear: () => void;
  retakeLabel: string;
  readOnly?: boolean;
}) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <div className="evidenceCaptured">
      <button type="button" className="evidencePreview" onClick={() => setZoomed(true)} aria-label={`Ampliar ${label}`}><img src={value.dataUrl} alt={label} className="evidenceThumb" /><span>Ampliar</span></button>
      {zoomed && <ImageLightbox src={value.dataUrl} label={label} onClose={() => setZoomed(false)} />}
      <div>
        <small>
          <CheckCircle2 size={13} className="greenIcon" /> {new Date(value.capturedAt).toLocaleString("es-MX")}
        </small>
        <small>
          <MapPin size={13} />{" "}
          {value.lat !== undefined && value.lng !== undefined
            ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`
            : "Sin ubicacion (permiso no otorgado)"}
        </small>
        {!readOnly && (
          <button type="button" className="ghost compact" onClick={onClear}>
            {retakeLabel}
          </button>
        )}
      </div>
    </div>
  );
}

function PhotoCapture({
  value,
  onCapture,
  onClear,
  label,
  readOnly,
}: {
  value?: EvidenceCapture;
  onCapture: (evidence: EvidenceCapture) => void;
  onClear: () => void;
  label: string;
  readOnly?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), []);

  const openCamera = async () => {
    setCameraError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setCameraOpen(true);
    } catch {
      setCameraError("No se pudo abrir la camara del dispositivo. Usa 'Subir foto' como alternativa.");
    }
  };

  const closeCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  const snap = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      setCameraError("La cámara aún no está lista. Intenta de nuevo en un momento.");
      return;
    }
    setBusy(true);
    setCameraError("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No se pudo preparar la cámara.");
      ctx.drawImage(video, 0, 0);
      const raw = canvas.toDataURL("image/jpeg", 0.85);
      const [compressed, geo] = await Promise.all([compressImage(raw), captureGeolocation()]);
      onCapture({ dataUrl: compressed, capturedAt: new Date().toISOString(), ...geo });
      closeCamera();
    } catch {
      setCameraError("No se pudo procesar la foto. Intenta de nuevo o usa Subir foto.");
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setCameraError("");
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const [compressed, geo] = await Promise.all([compressImage(String(reader.result)), captureGeolocation()]);
        onCapture({ dataUrl: compressed, capturedAt: new Date().toISOString(), ...geo });
      } catch {
        setCameraError("No se pudo procesar esta imagen. Usa una foto JPG, PNG o WebP, o toma una nueva con la cámara.");
      } finally {
        setBusy(false);
      }
    };
    reader.onerror = () => {
      setCameraError("No se pudo leer el archivo. Selecciona otra foto.");
      setBusy(false);
    };
    try { reader.readAsDataURL(file); } catch {
      setCameraError("No se pudo abrir el archivo. Selecciona otra foto.");
      setBusy(false);
    }
  };

  if (value) {
    return <EvidenceCaptured value={value} label={label} onClear={onClear} retakeLabel="Volver a tomar foto" readOnly={readOnly} />;
  }

  return (
    <div className="evidenceCapture">
      {cameraOpen ? (
        <div className="cameraBox">
          <video ref={videoRef} autoPlay playsInline muted />
          <div className="cameraActions">
            <button type="button" className="primary compact" disabled={busy} onClick={snap}>
              <Camera size={15} /> {busy ? "Guardando..." : "Capturar"}
            </button>
            <button type="button" className="ghost compact" onClick={closeCamera}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="evidenceButtons">
          <button type="button" className="ghost compact" disabled={busy} onClick={openCamera}>
            <Camera size={15} /> Abrir camara
          </button>
          <button type="button" className="ghost compact" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            {busy ? "Procesando foto..." : "Subir foto"}
          </button>
          <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleFile} />
        </div>
      )}
      {cameraError && <small className="danger">{cameraError}</small>}
    </div>
  );
}

function SignaturePad({
  value,
  onCapture,
  onClear,
  readOnly,
}: {
  value?: EvidenceCapture;
  onCapture: (evidence: EvidenceCapture) => void;
  onClear: () => void;
  readOnly?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const hasStroke = useRef(false);

  const getPos = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    hasStroke.current = true;
    const ctx = canvasRef.current?.getContext("2d");
    const { x, y } = getPos(event);
    ctx?.beginPath();
    ctx?.moveTo(x, y);
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    const { x, y } = getPos(event);
    if (!ctx) return;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#14211b";
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const end = () => {
    drawing.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasStroke.current = false;
  };

  const save = async () => {
    if (!hasStroke.current || !canvasRef.current) return;
    const dataUrl = canvasRef.current.toDataURL("image/png");
    const geo = await captureGeolocation();
    onCapture({ dataUrl, capturedAt: new Date().toISOString(), ...geo });
  };

  if (value) {
    return <EvidenceCaptured value={value} label="Firma" onClear={onClear} retakeLabel="Volver a firmar" readOnly={readOnly} />;
  }

  return (
    <div className="signaturePad">
      <canvas
        ref={canvasRef}
        width={280}
        height={110}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
      />
      <div className="cameraActions">
        <button type="button" className="ghost compact" onClick={clearCanvas}>
          Borrar
        </button>
        <button type="button" className="primary compact" onClick={save}>
          <PenTool size={15} /> Guardar firma
        </button>
      </div>
    </div>
  );
}

function EvidenceField({
  evidence,
  value,
  onCapture,
  onClear,
  readOnly,
}: {
  evidence?: string;
  value?: EvidenceCapture;
  onCapture: (evidence: EvidenceCapture) => void;
  onClear: () => void;
  readOnly?: boolean;
}) {
  if (!evidence || evidence === "none") return null;
  if (evidence === "signature") {
    return <SignaturePad value={value} onCapture={onCapture} onClear={onClear} readOnly={readOnly} />;
  }
  return (
    <PhotoCapture
      value={value}
      onCapture={onCapture}
      onClear={onClear}
      label={evidence === "ticket" ? "Foto del ticket" : "Foto de evidencia"}
      readOnly={readOnly}
    />
  );
}

function LiveStopwatch({ startedAt, slaMinutes, pausedAt, pausedMinutes }: PriorityClock & { startedAt: string; slaMinutes: number }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, []);
  const elapsedMinutes = activeMinutes({ startedAt, pausedAt, pausedMinutes });
  const ratio = Math.min(1.2, elapsedMinutes / slaMinutes);
  const status = slaStatus({ startedAt, pausedAt, pausedMinutes, completedAt: undefined, slaMinutes });
  return (
    <div className={`slaTimer ${status === "Vencida" ? "pulse" : ""}`}>
      <span className="slaClock">{Math.floor(elapsedMinutes).toString().padStart(2,"0")}:{Math.floor(elapsedMinutes * 60 % 60).toString().padStart(2,"0")}{pausedAt ? " · Pausada" : ""}</span>
      <div className="slaBar">
        <div className={`fill ${slaClassName(status)}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <small className={slaClassName(status)}>
        {status === "Vencida" ? `SLA vencido · limite ${slaMinutes} min` : `${Math.round(elapsedMinutes)} / ${slaMinutes} min`}
      </small>
    </div>
  );
}

function LiveActivityCard({
  title,
  scheduledStart,
  scheduledEnd,
  slaMinutes,
  evidence,
  run,
  onStart,
  onComplete,
  onCaptureEvidence,
  onClearEvidence,
  onCapturePhoto,
  onClearPhoto, blockedReason, actionBusy, recovery, isCleaning,
}: {
  blockedReason?:string; actionBusy?:boolean; recovery?:boolean; isCleaning?:boolean;
  title: string;
  scheduledStart: string;
  scheduledEnd: string;
  slaMinutes: number;
  evidence?: string;
  run?: ActivityRun;
  onStart: () => void;
  onComplete: (id: string) => void;
  onCaptureEvidence?: (evidence: EvidenceCapture) => void;
  onClearEvidence?: () => void;
  onCapturePhoto?: (phase: "before" | "after", evidence: EvidenceCapture) => void;
  onClearPhoto?: (phase: "before" | "after") => void;
}) {
  const status = run ? slaStatus(run) : "Pendiente";
  const needsEvidence = Boolean(evidence && evidence !== "none");
  const evidenceReady = !needsEvidence || (evidence === "photo" ? Boolean(run?.beforeEvidenceCapture && run?.afterEvidenceCapture) : Boolean(run?.evidenceCapture));
  const inProgress = Boolean(run?.startedAt) && !run?.completedAt;
  const needsRepair = Boolean(run?.completedAt) && !evidenceReady;
  return (
    <div className="taskRow liveActivityRow">
      <span>
        {title}
        <small>
          Programada {scheduledStart}-{scheduledEnd} · SLA {slaMinutes} min{!isCleaning && run && timingLabel({...run,start:scheduledStart,end:scheduledEnd}) ? " · Actividad hecha fuera de horario" : ""}{needsEvidence ? ` · Evidencia: ${evidence}` : ""}
        </small>
        {blockedReason&&<p className="calendarWarning" role="status">{blockedReason}</p>}{recovery&&!blockedReason&&<p className="warn">Recuperación habilitada desde tu salida programada. Debes realizar nuevamente el aseo y tomar fotos nuevas de antes y después. El retraso se conserva; registra tu salida real al terminar.</p>}
        {inProgress && <LiveStopwatch startedAt={run!.startedAt!} slaMinutes={slaMinutes} pausedAt={run?.pausedAt} pausedMinutes={run?.pausedMinutes} />}
        {(inProgress || needsRepair || run?.completedAt) && evidence === "photo" && <div className="beforeAfterEvidence"><div><strong>1. Foto antes de iniciar el trabajo</strong><PhotoCapture label="Antes de la actividad" value={run?.beforeEvidenceCapture} readOnly={!!blockedReason||!!actionBusy||Boolean(run?.completedAt && !needsRepair)} onCapture={(value)=>onCapturePhoto?.("before",value)} onClear={()=>onClearPhoto?.("before")}/></div><div><strong>2. Foto de cómo quedó</strong><PhotoCapture label="Después de la actividad" value={run?.afterEvidenceCapture} readOnly={!!blockedReason||!!actionBusy||Boolean(run?.completedAt && !needsRepair)} onCapture={(value)=>onCapturePhoto?.("after",value)} onClear={()=>onClearPhoto?.("after")}/></div></div>}
        {(inProgress || needsRepair) && needsEvidence && evidence !== "photo" && (
          <EvidenceField
            evidence={evidence}
            value={run?.evidenceCapture}
            onCapture={onCaptureEvidence ?? (() => {})}
            onClear={onClearEvidence ?? (() => {})}
          />
        )}
      </span>
      <div className="liveActivityActions">
        <span className={`statusPill ${slaClassName(status)}`}>{status}</span>
        {(!run?.startedAt || !!run?.pausedAt || isCleaning&&needsRepair) && (
          <button className="ghost compact" disabled={actionBusy} onClick={()=>{if(blockedReason){showActionError(blockedReason);return;}onStart();}}>
            {actionBusy?"Confirmando…":recovery?"Retomar aseo fuera de horario":run?.pausedAt?"Retomar":isCleaning?"Iniciar aseo":"Iniciar"}
          </button>
        )}
        {inProgress && (
          <button className="primary compact" disabled={actionBusy} onClick={()=>{const problems:string[]=[];if(blockedReason)problems.push(blockedReason);if(run?.pausedAt)problems.push("Retoma la actividad antes de entregarla.");if(evidence==="photo"){if(!run?.beforeEvidenceCapture)problems.push("Falta la foto de antes de la actividad.");if(!run?.afterEvidenceCapture)problems.push("Falta la foto del resultado final.");}else if(!evidenceReady)problems.push("Falta adjuntar la evidencia requerida.");if(problems.length){showActionError(problems);return;}onComplete(run!.id);}}>
            Completar
          </button>
        )}
      </div>
    </div>
  );
}

function timeToMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function GovernanceView({
  user,
  shiftConfigs,
  setShiftConfigs,
  activitySchedules,
  setActivitySchedules,
  cleaningRole,
  effectiveCleaningRows,
  setCleaningRole,
  collaborators,
  today,
}: {
  user: Employee;
  shiftConfigs: ShiftConfig[];
  setShiftConfigs: (value: ShiftConfig[]) => void;
  activitySchedules: ActivitySchedule[];
  setActivitySchedules: (value: ActivitySchedule[]) => void;
  cleaningRole: CleaningRole[];
  effectiveCleaningRows: CleaningRole[];
  setCleaningRole: (value: CleaningRole[]) => void;
  collaborators: Employee[];
  today: string;
}) {
  const [cleaningBranch, setCleaningBranch] = useState<"Matriz" | "Sucursal Centro">(user.branch === "Sucursal Centro" ? "Sucursal Centro" : "Matriz");
  const [cleaningDate, setCleaningDate] = useState("");
  const weekDates = cleaningWeekDates(cleaningDate || today);
  const publishedByDate = new Map(effectiveCleaningRows.filter(row => row.branch === "Matriz").map(row => [row.activity, row]));
  const updateShift = (index: number, field: keyof ShiftConfig, value: string) => {
    const next = shiftConfigs.map((shift, current) => (current === index ? { ...shift, [field]: value } : shift));
    setShiftConfigs(next);
    save("xoxo.shiftConfigs", next);
  };

  const updateActivity = (index: number, field: keyof ActivitySchedule, value: string | number | number[]) => {
    const next = activitySchedules.map((activity, current) =>
      current === index ? { ...activity, [field]: value } : activity,
    );
    setActivitySchedules(next);
    save("xoxo.activitySchedules", next);
  };

  const updateCleaning = (index: number, day: string, value: string) => {
    const next = cleaningRole.map((row, current) =>
      current === index ? { ...row, assignments: { ...row.assignments, [day]: value } } : row,
    );
    setCleaningRole(next);
    save("xoxo.cleaningRole", next);
  };

  const updateCleaningField = (index:number,field:"activity"|"start"|"end"|"details",value:string) => { const next=cleaningRole.map((row,current)=>current===index?{...row,[field]:value}:row);setCleaningRole(next);save("xoxo.cleaningRole",next); };
  const addCleaningRow = () => { const assignments=Object.fromEntries(weekDays.map((day)=>[day,""]));const next=[...cleaningRole,{branch:cleaningBranch,activity:"Nueva actividad de limpieza",start:"09:00",end:"09:30",details:"Describe el resultado esperado.",assignments} as CleaningRole];setCleaningRole(next);save("xoxo.cleaningRole",next); };
  const removeCleaningRow = (index:number) => { const next=cleaningRole.filter((_,current)=>current!==index);setCleaningRole(next);save("xoxo.cleaningRole",next); };

  const resetDefaults = () => {
    setShiftConfigs(defaultShiftConfigs);
    setActivitySchedules(defaultActivitySchedules);
    setCleaningRole(defaultCleaningRole);
    save("xoxo.shiftConfigs", defaultShiftConfigs);
    save("xoxo.activitySchedules", defaultActivitySchedules);
    save("xoxo.cleaningRole", defaultCleaningRole);
  };

  return (
    <section className="stack">
      <article className="panelCard">
        <div className="sectionHead">
          <div>
            <h2>Gobierno de informacion</h2>
            <span>Activo para {user.name}</span>
          </div>
          <button disabled={!canGovern(user)} className="ghost" onClick={resetDefaults}>
            Restaurar propuesta
          </button>
        </div>
        <div className="governanceGrid">
          <div>
            <strong>Directivos</strong>
            <p>Modifican puestos, turnos, horarios, actividades, procesos, evaluaciones, sueldos y reglas.</p>
          </div>
          <div>
            <strong>Gerentes</strong>
            <p>Asignan actividades operativas a niveles inferiores y revisan cumplimiento por sucursal.</p>
          </div>
          <div>
            <strong>Jefes de area</strong>
            <p>Solo distribuyen trabajo dentro de su area y reportan cumplimiento, sin cambiar estructura.</p>
          </div>
        </div>
      </article>

      <article className="panelCard">
        <div className="sectionHead">
          <h2>Turnos y horarios asignables</h2>
          <span>Se rotan cada 15 dias cuando aplique</span>
        </div>
        <div className="editableTable shiftsTable">
          <div className="editableRow head">
            <span>Turno</span>
            <span>Entrada</span>
            <span>Salida</span>
            <span>Comida inicia</span>
            <span>Comida termina</span>
            <span>Rotacion</span>
          </div>
          {shiftConfigs.map((shift, index) => (
            <div className="editableRow" key={shift.key}>
              <input disabled={!canGovern(user)} value={shift.name} onChange={(event) => updateShift(index, "name", event.target.value)} />
              <input disabled={!canGovern(user)} value={shift.start} onChange={(event) => updateShift(index, "start", event.target.value)} />
              <input disabled={!canGovern(user)} value={shift.end} onChange={(event) => updateShift(index, "end", event.target.value)} />
              <input disabled={!canGovern(user)} value={shift.lunchStart} onChange={(event) => updateShift(index, "lunchStart", event.target.value)} />
              <input disabled={!canGovern(user)} value={shift.lunchEnd} onChange={(event) => updateShift(index, "lunchEnd", event.target.value)} />
              <input disabled={!canGovern(user)} value={shift.rotation} onChange={(event) => updateShift(index, "rotation", event.target.value)} />
            </div>
          ))}
        </div>
      </article>

      <article className="panelCard">
        <div className="sectionHead">
          <h2>Actividades y agenda semanal con horario</h2>
          <span>Propuesta base editable por directivos</span>
        </div>
        <div className="editableTable activityTable">
          <div className="editableRow head">
            <span>Actividad</span>
            <span>Area</span>
            <span>Inicio</span>
            <span>Fin</span>
            <span>Min</span>
            <span>Asigna</span>
          </div>
          {activitySchedules.map((activity, index) => ({activity, index})).filter(({activity}) => canGovern(user) || activity.branch === user.branch).map(({activity, index}) => (
            <div className="editableRow" key={activity.id}>
              <div>
                <input aria-label="Actividad" value={activity.name} onChange={(event) => updateActivity(index, "name", event.target.value)} />
                <span>{activity.weekdays?.map(day => ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][day]).join(", ") || "Todos los días"}</span>
                {activity.sharedRoutine && <>
                  <label>Frecuencia<select value={activity.weekdays?.join(",") ?? ""} onChange={event => updateActivity(index, "weekdays", event.target.value ? event.target.value.split(",").map(Number) : [0,1,2,3,4,5,6])}><option value="">Todos los días</option><option value="0,1,2,3,4,5,6">Todos los días</option>{["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"].map((day, number) => <option key={day} value={number}>{day}</option>)}</select></label>
                  <label>Objetivo<textarea value={activity.objective ?? ""} onChange={event => updateActivity(index, "objective", event.target.value)} /></label>
                  <label>Instrucciones y entregable<textarea value={activity.instructions ?? ""} onChange={event => updateActivity(index, "instructions", event.target.value)} /></label>
                </>}
              </div>
              <input value={activity.area} onChange={(event) => updateActivity(index, "area", event.target.value)} />
              <input value={activity.start} onChange={(event) => updateActivity(index, "start", event.target.value)} />
              <input value={activity.end} onChange={(event) => updateActivity(index, "end", event.target.value)} />
              <input
                type="number"
                value={activity.durationMinutes}
                onChange={(event) => updateActivity(index, "durationMinutes", Number(event.target.value))}
              />
              <input value={activity.assignedBy} onChange={(event) => updateActivity(index, "assignedBy", event.target.value)} />
            </div>
          ))}
        </div>
      </article>

      <article className="panelCard">
        <div className="sectionHead">
          <div><h2>Rol de limpieza semanal</h2><span>{cleaningBranch === "Matriz" ? "Las publicaciones de Celina tienen prioridad sobre el rol previsto." : "Configuración independiente para cada sucursal"}</span></div>
          <div className="taskActions"><select disabled={!canGovern(user)} value={cleaningBranch} onChange={(event)=>setCleaningBranch(event.target.value as typeof cleaningBranch)}><StoreBranchOptions user={user} /></select><button className="primary compact" onClick={addCleaningRow}>Agregar actividad</button></div>
        </div>
        {cleaningBranch === "Matriz" && <label>Semana del rol <input type="date" value={cleaningDate || today} onChange={event => setCleaningDate(event.target.value)} /></label>}
        <div className="editableTable cleaningTable">
          <div className="editableRow head">
            <span>Actividad</span>
            {weekDays.map((day, index) => (
              <span key={day}>{day}{cleaningBranch === "Matriz" ? ` ${weekDates[index].slice(8)}` : ""}</span>
            ))}
          </div>
          {cleaningRole.map((row, index) => ({row,index})).filter(({row})=>row.branch===cleaningBranch).map(({row,index}) => (
            <div className="editableRow" key={`${row.branch}-${row.activity}-${index}`}>
              <div>
                <input value={row.activity} onChange={(event)=>updateCleaningField(index,"activity",event.target.value)}/>
                <span className="inlineTimes"><input type="time" value={row.start} onChange={(event)=>updateCleaningField(index,"start",event.target.value)}/><input type="time" value={row.end} onChange={(event)=>updateCleaningField(index,"end",event.target.value)}/></span>
                <input value={row.details} onChange={(event)=>updateCleaningField(index,"details",event.target.value)} placeholder="Resultado esperado"/>
                <button className="ghost danger compact" onClick={()=>removeCleaningRow(index)}>Eliminar</button>
              </div>
              {weekDays.map((day, dayIndex) => {
                const publishedRow = cleaningBranch === "Matriz" ? publishedByDate.get(row.activity) : undefined;
                const published = publishedRow && cleaningRosterCell(publishedRow, weekDates[dayIndex], collaborators);
                return published ? <span key={day}>{published}</span> :
                  <input key={day} aria-label={`${row.activity}, ${day}`} value={row.assignments[day]} onChange={(event) => updateCleaning(index, day, event.target.value)} />;
              })}
            </div>
          ))}
        </div>
      </article>
      {cleaningBranch === "Matriz" && <MatrizCleaningRoster user={user} today={today} onDateChange={setCleaningDate} />}
    </section>
  );
}

function TeamView({
  user,
  visibleEmployees,
  collaborators,
  setCollaborators,
}: {
  user: Employee;
  visibleEmployees: Employee[];
  collaborators: Employee[];
  setCollaborators: (value: Employee[]) => void;
}) {
  const updateEmployee = (index: number, field: keyof Employee, value: string | number | undefined) => {
    const employee = visibleEmployees[index];
    const next = collaborators.map((person) => (person.id === employee.id ? { ...person, [field]: value } : person));
    setCollaborators(next);
  };

  const updateEmployeePatch = (index: number, patch: Partial<Employee>) => {
    const employee = visibleEmployees[index];
    const next = collaborators.map((person) => (person.id === employee.id ? { ...person, ...patch } : person));
    setCollaborators(next);
  };

  const addEmployee = () => {
    const nextId = String(Math.max(...collaborators.map((person) => Number(person.id) || 0)) + 1).padStart(3, "0");
    const supervisor = collaborators.find((person) => person.role === "JEFE_AREA") ?? collaborators.find((person) => person.role === "GERENTE_TIENDA");
    const newEmployee: Employee = {
      id: nextId,
      name: "Nuevo colaborador",
      role: "AUXILIAR",
      roleLabel: "Auxiliar",
      branch: canGovern(user) ? "Matriz" : user.branch,
      area: "Apoyo operativo",
      supervisorId: supervisor?.id,
      shift: "A",
      salaryMin: 4000,
      salaryMax: 4200,
      commissionBase: "Se asigna automaticamente por puesto",
    };
    setCollaborators([...collaborators, newEmployee]);
  };

  const removeEmployee = (id: string) => {
    setCollaborators(collaborators.filter((person) => person.id !== id));
  };

  return (
    <section className="stack">
      <article className="panelCard">
      <div className="sectionHead">
        <div>
          <h2>Directorio editable</h2>
          <span>La lista de colaboradores alimenta usuarios, organigrama, evaluaciones, horarios y tareas.</span>
        </div>
        {canManageStore(user) && (
          <button className="primary compact" onClick={addEmployee}>
            Agregar colaborador
          </button>
        )}
      </div>
      <div className="table editablePeople">
        <div className="tr peopleHead">
          <span>No.</span>
          <span>Nombre</span>
          <span>Puesto</span>
          <span>Sucursal</span>
          <span>Area</span>
          <span>Turno</span>
          <span>Superior</span>
          <span>Sueldo</span>
          <span></span>
        </div>
        {visibleEmployees.map((employee, index) => (
          <div className="tr peopleRow" key={employee.id}>
            <input disabled value={employee.id} title="Identificador maestro: no se modifica para conservar todas las relaciones" />
            <input disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))} value={employee.name} onChange={(event) => updateEmployee(index, "name", event.target.value)} />
            <select
              disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))}
              value={employee.role}
              onChange={(event) => {
                const role = event.target.value as Role;
                updateEmployeePatch(index, { role, roleLabel: roleLabel(role) });
              }}
            >
              {roleOptions.filter(role => canGovern(user) || !["APODERADA_LEGAL", "DIRECTOR", "GERENTE_GENERAL", "ADMIN_GENERAL"].includes(role)).map((role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ))}
            </select>
            <select disabled={!canGovern(user)} value={employee.branch} onChange={(event) => updateEmployee(index, "branch", event.target.value as Branch)}>
              {["Corporativo", "Matriz", "Sucursal Centro"].map((branch) => (
                <option key={branch}>{branch}</option>
              ))}
            </select>
            <input disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))} value={employee.area} onChange={(event) => updateEmployee(index, "area", event.target.value)} />
            <select disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))} value={employee.shift} onChange={(event) => updateEmployee(index, "shift", event.target.value as Employee["shift"])}>
              {["A", "B", "Completo", "Directivo", "Centro"].map((shift) => (
                <option key={shift}>{shift}</option>
              ))}
            </select>
            <select
              disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))}
              value={employee.supervisorId ?? ""}
              onChange={(event) => updateEmployee(index, "supervisorId", event.target.value || undefined)}
            >
              <option value="">Sin superior</option>
              {collaborators
                .filter((person) => person.id !== employee.id)
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
            </select>
            <span>
              ${(employee.salaryMin ?? 0).toLocaleString("es-MX")} - ${(employee.salaryMax ?? 0).toLocaleString("es-MX")}
            </span>
            <button className="ghost danger" disabled={!(canGovern(user) || (canManageStore(user) && employee.branch === user.branch))} onClick={() => removeEmployee(employee.id)}>
              Borrar
            </button>
          </div>
        ))}
      </div>
      {["001","002","003","005"].includes(user.id)&&<div className="accessAdmin"><div className="sectionHead"><div><h2>Accesos y contraseñas temporales</h2><span>La contraseña se usa una vez; el colaborador deberá reemplazarla al entrar.</span></div></div>{visibleEmployees.filter((employee)=>employee.name!=="Vacante").map((employee)=><EmployeeAccessControl key={employee.id} employee={employee}/>)}</div>}
      </article>

      <article className="panelCard">
        <h2>Informacion automatica por puesto</h2>
        <div className="profileGrid">
          {roleProfiles.map((profile) => (
            <div key={profile.role}>
              <strong>{roleLabel(profile.role)}</strong>
              <p>{profile.objective}</p>
              <small>Reporta a: {profile.reportTo}</small>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

function OrgView({ collaborators }: { collaborators: Employee[] }) {
  const levelFor = (employee: Employee, seen: string[] = []): number => {
    if (seen.includes(employee.id)) return 0;
    const supervisor = currentSupervisor(employee, collaborators);
    return supervisor ? levelFor(supervisor, [...seen, employee.id]) + 1 : 0;
  };
  const levels = collaborators.reduce<Record<number, Employee[]>>((grouped, employee) => {
    const level = levelFor(employee);
    grouped[level] = [...(grouped[level] ?? []), employee];
    return grouped;
  }, {});
  const sortedLevels = Object.entries(levels).sort(([a], [b]) => Number(a) - Number(b));
  const initials = (name: string) =>
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();

  return (
    <section className="panelCard orgWrap">
      <div className="sectionHead">
        <div>
          <h2>Organigrama automatico</h2>
          <span>Se genera desde la tabla de colaboradores y sus superiores inmediatos.</span>
        </div>
        <Network className="greenIcon" />
      </div>
      <div className="orgCanvas">
        {sortedLevels.map(([level, employees]) => (
          <div className="orgLevel" key={level}>
            <span className="levelTag">Nivel {Number(level) + 1}</span>
            <div className="orgLevelNodes">
              {employees.map((employee) => {
                const supervisor = supervisorFor(employee, collaborators);
                return (
                  <div className={`orgCard rank${Math.min(Number(level) + 1, 6)}`} key={employee.id}>
                    <div className="avatar">{initials(employee.name)}</div>
                    <strong>{employee.name}</strong>
                    <span>{isAreaLead(employee) ? "Jefa de áreas" : employee.roleLabel}</span>
                    <small>
                      {employee.branch} · {employee.area}
                    </small>
                    {supervisor && <em>Reporta a {supervisor.name}</em>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ProcessesView({
  canSeeCentro = false,
  orderBoard,
  openingBoard,
  onNavigate,
  user,
  collaborators,
  processInstances,
  setProcessInstances,
  notify,
}: {
  canSeeCentro?: boolean;
  openingBoard: React.ReactNode;
  orderBoard: React.ReactNode;
  onNavigate: (view: string) => void;
  user: Employee;
  collaborators: Employee[];
  processInstances: ProcessInstance[];
  setProcessInstances: (value: ProcessInstance[]) => void;
  notify: (title: string, message: string, recipientId: string | undefined, priority?: InternalRequest["priority"]) => void;
}) {
  const startProcess = (processId: string, ownerId: string, notes: string) => {
    if (processId === "apertura") { onNavigate("panel"); return; }
    if (processId === "apertura-centro") { if(canSeeCentro)onNavigate("operacion-centro"); return; }
    const process = processes.find((item) => item.id === processId);
    if (!process) return;
    const next: ProcessInstance = {
      id: crypto.randomUUID(),
      processId: process.id,
      title: process.name,
      startedById: user.id,
      ownerId,
      date: todayKey(),
      status: "Activo",
      notes,
      startedAt: new Date().toISOString(),
      slaMinutes: process.id === "recepcion-mercancia" ? 180 : undefined,
      stepStates: process.steps.map((step) => ({
        title: step.title,
        owner: step.owner,
        evidence: step.evidence,
        done: false,
        note: "",
      })),
    };
    setProcessInstances([next, ...processInstances]);
  };

  const updateInstance = (instance: ProcessInstance) => {
    setProcessInstances(processInstances.map((item) => (item.id === instance.id ? instance : item)));
  };

  const availableOwners = collaborators.filter((employee) => employee.id === user.id || canAssign(user, employee));
  const visibleInstances = canViewAll(user)
    ? processInstances
    : processInstances.filter((instance) => instance.processId === "recepcion-mercancia" || instance.ownerId === user.id || instance.startedById === user.id);
  const openingHistory = visibleInstances.filter(instance => instance.processId === "apertura");
  const activeInstances = visibleInstances.filter((instance) => instance.processId !== "apertura" && (instance.status === "Activo" || instance.status === "Incidencia"));

  return (
    <section className="stack">
      <article className="wide panelCard"><div className="sectionHead"><div><h2>Apertura de tienda · registro compartido con Panel</h2><p>La apertura se registra una sola vez por tienda y día. Los cambios realizados aquí se reflejan en Panel y viceversa, con las mismas autorizaciones.</p></div><button className="ghost" onClick={() => onNavigate("panel")}>Ver en Panel</button></div></article>
      {orderBoard}
      {openingBoard}
      {openingHistory.length > 0 && <details className="wide panelCard"><summary>Historial anterior de apertura ({openingHistory.length}) · sólo consulta</summary><p>Estos registros se conservan como historial. La apertura vigente se controla en el checklist compartido de arriba.</p>{openingHistory.map(instance => <div key={instance.id}><strong>{instance.date} · {instance.title}</strong><p>Responsable: {collaborators.find(employee => employee.id === instance.ownerId)?.name ?? instance.ownerId}</p>{instance.notes && <p>{instance.notes}</p>}<ul>{instance.stepStates.map((step,index) => <li key={index}>{step.title} · {step.done ? "Registrado" : "Sin registro anterior"}{step.note && ` · ${step.note}`}</li>)}</ul></div>)}</details>}
      <article className="panelCard">
        <div className="sectionHead">
          <div>
            <h2>Procesos activos</h2>{canSeeCentro&&<><p>La rutina diaria de Centro se captura una sola vez en Operación Centro. Los registros anteriores se conservan.</p><button className="ghost" onClick={() => onNavigate("operacion-centro")}>Abrir Operación Centro</button></>}
            <span>Se abren al momento de ejecutar la actividad</span>
          </div>
          <strong>{activeInstances.length}</strong>
        </div>
        <div className="instanceGrid">
          {activeInstances.length === 0 && <p className="muted">No hay procesos activos para este usuario.</p>}
          {activeInstances.map((instance) => {
            const owner = collaborators.find((employee) => employee.id === instance.ownerId);
            const completed = instance.stepStates.filter((step) => step.done).length;
            if (instance.processId === "recepcion-mercancia") {
              return (
                <RecepcionMercanciaCard
                  key={instance.id}
                  instance={instance}
                  user={user}
                  owner={owner}
                  collaborators={collaborators}
                  updateInstance={updateInstance}
                  notify={notify}
                />
              );
            }
            return (
              <div className="processInstance" key={instance.id}>
                <div className="sectionHead">
                  <div>
                    <strong>{instance.title}</strong>
                    <span>
                      Responsable: {owner?.name ?? "Sin asignar"} · {instance.date}
                    </span>
                  </div>
                  <span className={instance.status === "Incidencia" ? "status dangerText" : "status"}>{instance.status}</span>
                </div>
                {instance.notes && <p className="muted">{instance.notes}</p>}
                <div className="progressLine">
                  <span style={{ width: `${(completed / Math.max(instance.stepStates.length, 1)) * 100}%` }} />
                </div>
                <div className="steps">
                  {instance.stepStates.map((step, index) => {
                    const needsEvidence = step.evidence !== "none";
                    const setEvidence = (evidenceCapture: EvidenceCapture | undefined) => {
                      const stepStates = instance.stepStates.map((current, currentIndex) =>
                        currentIndex === index ? { ...current, evidenceCapture } : current,
                      );
                      updateInstance({ ...instance, stepStates });
                    };
                    const setPhoto = (phase:"before"|"after",evidence:EvidenceCapture|undefined) => { const key=phase==="before"?"beforeEvidenceCapture":"afterEvidenceCapture";const stepStates=instance.stepStates.map((current,currentIndex)=>currentIndex===index?{...current,[key]:evidence}:current);updateInstance({...instance,stepStates}); };
                    const toggleDone = (done: boolean) => {
                      if (done && step.evidence === "photo" && (!step.beforeEvidenceCapture || !step.afterEvidenceCapture)) return;
                      if (done && needsEvidence && step.evidence !== "photo" && !step.evidenceCapture) return;
                      const stepStates = instance.stepStates.map((current, currentIndex) =>
                        currentIndex === index ? { ...current, done, completedAt: done ? timeNow() : undefined } : current,
                      );
                      updateInstance({ ...instance, stepStates });
                    };
                    if (!needsEvidence) {
                      return (
                        <label className="checkStep" key={`${instance.id}-${step.title}`}>
                          <input type="checkbox" checked={step.done} onChange={(event) => toggleDone(event.target.checked)} />
                          <span>
                            <strong>{step.title}</strong>
                            <small>
                              {step.owner} · Evidencia: {step.evidence}
                              {step.completedAt ? ` · ${step.completedAt}` : ""}
                            </small>
                          </span>
                        </label>
                      );
                    }
                    return (
                      <div className={`luzVerdeStep ${step.done ? "done" : "active"}`} key={`${instance.id}-${step.title}`}>
                        <div className="stepHeader">
                          <b>{index + 1}</b>
                          <span>
                            <strong>{step.title}</strong>
                            <small>
                              {step.owner} · Evidencia: {step.evidence}
                              {step.completedAt ? ` · ${step.completedAt}` : ""}
                            </small>
                          </span>
                          {step.done ? (
                            <button className="ghost compact" onClick={() => toggleDone(false)}>
                              Deshacer
                            </button>
                          ) : (
                            <button className="ghost compact" disabled={step.evidence==="photo"?!step.beforeEvidenceCapture||!step.afterEvidenceCapture:!step.evidenceCapture} onClick={() => toggleDone(true)}>
                              Marcar hecho
                            </button>
                          )}
                        </div>
                        {step.evidence==="photo"?<div className="beforeAfterEvidence"><div><strong>Foto antes</strong><PhotoCapture label="Antes" value={step.beforeEvidenceCapture} onCapture={(evidence)=>setPhoto("before",evidence)} onClear={()=>setPhoto("before",undefined)} readOnly={step.done}/></div><div><strong>Foto después</strong><PhotoCapture label="Después" value={step.afterEvidenceCapture} onCapture={(evidence)=>setPhoto("after",evidence)} onClear={()=>setPhoto("after",undefined)} readOnly={step.done}/></div></div>:<EvidenceField
                          evidence={step.evidence}
                          value={step.evidenceCapture}
                          onCapture={setEvidence}
                          onClear={() => setEvidence(undefined)}
                          readOnly={step.done}
                        />}
                      </div>
                    );
                  })}
                </div>
                <textarea
                  value={instance.notes}
                  onChange={(event) => updateInstance({ ...instance, notes: event.target.value })}
                  placeholder="Notas, proveedor, factura, incidencia o evidencia pendiente"
                />
                <div className="taskActions">
                  <button className="ghost danger" onClick={() => updateInstance({ ...instance, status: "Incidencia" })}>
                    Marcar incidencia
                  </button>
                  <button
                    className="primary"
                    onClick={() => updateInstance({ ...instance, status: "Completado" })}
                    disabled={completed < instance.stepStates.length}
                  >
                    Completar proceso
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </article>

      <section className="processGrid">
        {processes.filter(process => process.id !== "apertura-centro" && process.id !== "apertura").map((process) => (
          <ProcessCard key={process.id} process={process} user={user} owners={availableOwners} startProcess={startProcess} />
        ))}
      </section>

      <article className="panelCard">
        <div className="sectionHead">
          <div>
            <h2>Reglamento interno</h2>
            <span>Referencia para incidencias, permisos y disciplina</span>
          </div>
          <ShieldCheck className="greenIcon" />
        </div>
        <div className="ruleGrid">
          {internalRules.map((rule) => (
            <div key={rule.id}>
              <strong>{rule.title}</strong>
              <small>{rule.appliesTo}</small>
              <p>{rule.policy}</p>
              <span>Escala: {rule.escalation}</span>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

// Paso 6 (indice 5) del proceso "recepcion-mercancia": captura de precios en ERP.
// Al marcarse, se dispara la notificacion de Luz Verde y se desbloquea el paso 7 (acomodo).
const RECEPCION_LUZ_VERDE_INDEX = 5;

function merchandisingHint(tipo?: ProcessInstance["merchandisingTipo"]) {
  if (tipo === "Oferta" || tipo === "Novedad") return "Ubicar en zona de alto impacto visual (entrada, cabecera o mostrador principal).";
  if (tipo === "Producto ancla") return "Ubicar en zona estrategica de paso obligado del cliente.";
  return "Acomodo estandar en su zona / anaquel correspondiente.";
}

function RecepcionMercanciaCard({
  instance,
  user,
  owner,
  collaborators,
  updateInstance,
  notify,
}: {
  instance: ProcessInstance;
  user: Employee;
  owner?: Employee;
  collaborators: Employee[];
  updateInstance: (instance: ProcessInstance) => void;
  notify: (title: string, message: string, recipientId: string | undefined, priority?: InternalRequest["priority"]) => void;
}) {
  const completed = instance.stepStates.filter((step) => step.done).length;
  const merchandiseSla = instance.slaMinutes ?? 180;
  const canManageReception = canGovern(user) || ["GERENTE_TIENDA", "ADMIN_TIENDA"].includes(user.role);
  const canInspect = canManageReception || user.role === "JEFE_AREA";
  const canCaptureErp = canGovern(user) || ["007", "009", "010"].includes(user.id);
  const luzVerde = instance.stepStates[RECEPCION_LUZ_VERDE_INDEX]?.done ?? false;
  const isUnlocked = (index: number) => (index === 0 ? Boolean(instance.fleteType) : Boolean(instance.stepStates[index - 1]?.done));

  const setStepNote = (index: number, note: string) => {
    const stepStates = instance.stepStates.map((current, currentIndex) => (currentIndex === index ? { ...current, note } : current));
    updateInstance({ ...instance, stepStates });
  };

  const setStepEvidence = (index: number, evidenceCapture: EvidenceCapture | undefined) => {
    const stepStates = instance.stepStates.map((current, currentIndex) => (currentIndex === index ? { ...current, evidenceCapture } : current));
    updateInstance({ ...instance, stepStates });
  };

  const setStepPhoto = (index: number, phase: "before" | "after", evidence: EvidenceCapture | undefined) => {
    const key = phase === "before" ? "beforeEvidenceCapture" : "afterEvidenceCapture";
    const stepStates = instance.stepStates.map((current, currentIndex) => currentIndex === index ? { ...current, [key]: evidence } : current);
    updateInstance({ ...instance, stepStates });
  };

  const completeStep = (index: number) => {
    const step = instance.stepStates[index];
    if (step.evidence === "photo" && (!step.beforeEvidenceCapture || !step.afterEvidenceCapture)) return;
    if (step.evidence !== "none" && step.evidence !== "photo" && !step.evidenceCapture) return;
    const stepStates = instance.stepStates.map((current, currentIndex) =>
      currentIndex === index ? { ...current, done: true, completedAt: timeNow() } : current,
    );
    updateInstance({ ...instance, stepStates });
    if (index === RECEPCION_LUZ_VERDE_INDEX) {
      notify(
        "Luz verde: mercancia lista para acomodo",
        `El administrador ya capturo precios en ERP para "${instance.title}"${instance.notes ? ` (${instance.notes})` : ""}. Ya se puede acomodar, etiquetar y exhibir.`,
        instance.ownerId,
        "Alta",
      );
    }
  };

  const undoStep = (index: number) => {
    const stepStates = instance.stepStates.map((current, currentIndex) =>
      currentIndex === index ? { ...current, done: false, completedAt: undefined } : current,
    );
    updateInstance({ ...instance, stepStates });
  };

  return (
    <div className="processInstance luzVerdeCard">
      <div className="sectionHead">
        <div>
          <strong>{instance.title}</strong>
          <span>
            Responsable: {owner?.name ?? "Sin asignar"} · {instance.date}
          </span>
        </div>
        <span className={instance.status === "Incidencia" ? "status dangerText" : "status"}>{instance.status}</span>
      </div>

      <div className="processSlaBanner">
        <span>Tiempo máximo para completar todo el proceso: 3 horas</span>
        {instance.startedAt ? <LiveStopwatch startedAt={instance.startedAt} slaMinutes={merchandiseSla} /> : <strong>Proceso anterior sin hora de inicio</strong>}
      </div>

      {luzVerde && (
        <div className="luzVerdeBanner">
          <Sparkles size={16} /> LUZ VERDE — precios capturados, ya se puede acomodar y exhibir
        </div>
      )}

      <label className="fleteTypeSelect">
        Tipo de flete
        <select
          value={instance.fleteType ?? ""}
          disabled={instance.stepStates[0]?.done}
          onChange={(event) => updateInstance({ ...instance, fleteType: event.target.value as ProcessInstance["fleteType"] })}
        >
          <option value="" disabled>
            Selecciona...
          </option>
          <option value="Fletera externa">Fletera externa (revisar sellos y empaque exterior)</option>
          <option value="Flete propio del proveedor">Flete propio del proveedor (revisar pieza por pieza contra remision)</option>
        </select>
      </label>

      <div className="progressLine">
        <span style={{ width: `${(completed / Math.max(instance.stepStates.length, 1)) * 100}%` }} />
      </div>

      <div className="luzVerdeSteps">
        {instance.stepStates.map((step, index) => {
          const unlocked = isUnlocked(index);
          const gatedByLuzVerde = index === RECEPCION_LUZ_VERDE_INDEX + 1 && !luzVerde;
          const authorized = index === 0 || (index >= 1 && index <= 3 && canInspect) || (index >= 4 && index <= 5 && canCaptureErp) || (index === 6 && (canInspect || user.role === "AUXILIAR") && (!instance.stockingAssigneeId || instance.stockingAssigneeId === user.id || canInspect)) || (index === 7 && canManageReception);
          return (
            <div className={`luzVerdeStep ${step.done ? "done" : unlocked ? "active" : "locked"}`} key={`${instance.id}-${step.title}`}>
              <div className="stepHeader">
                <b>{index + 1}</b>
                <span>
                  <strong>{step.title}</strong>
                  <small>
                    {step.owner} · Evidencia: {step.evidence}
                    {step.completedAt ? ` · ${step.completedAt}` : ""}
                  </small>
                </span>
                {step.done ? (
                  <CheckCircle2 className="greenIcon" size={18} />
                ) : unlocked && authorized ? (
                  <button className="ghost compact" onClick={() => completeStep(index)}>
                    Marcar hecho
                  </button>
                ) : unlocked ? (
                  <span className="statusPill muted">Esperando: {step.owner}</span>
                ) : (
                  <span className="statusPill muted">{gatedByLuzVerde ? "Esperando luz verde" : "Bloqueado"}</span>
                )}
              </div>
              {index === RECEPCION_LUZ_VERDE_INDEX + 1 && (
                <><label className="merchandisingSelect">
                  Tipo de exhibicion
                  <select
                    value={instance.merchandisingTipo ?? "Normal"}
                    disabled={!unlocked}
                    onChange={(event) =>
                      updateInstance({ ...instance, merchandisingTipo: event.target.value as ProcessInstance["merchandisingTipo"] })
                    }
                  >
                    <option value="Normal">Normal</option>
                    <option value="Oferta">Oferta</option>
                    <option value="Producto ancla">Producto ancla</option>
                    <option value="Novedad">Novedad</option>
                  </select>
                  <small>{merchandisingHint(instance.merchandisingTipo)}</small>
                </label>{canInspect && <label className="merchandisingSelect">Responsable del acomodo<select value={instance.stockingAssigneeId ?? ""} onChange={(event) => updateInstance({ ...instance, stockingAssigneeId: event.target.value || undefined })}><option value="">Jefe de área lo realizará</option>{collaborators.filter((person) => ["JEFE_AREA", "AUXILIAR"].includes(person.role)).map((person) => <option key={person.id} value={person.id}>{person.name} · {person.branch}</option>)}</select></label>}</>
              )}
              {unlocked && authorized && step.evidence === "photo" && !step.done && <div className="beforeAfterEvidence"><div><strong>Foto antes</strong><PhotoCapture label="Antes" value={step.beforeEvidenceCapture} onCapture={(evidence)=>setStepPhoto(index,"before",evidence)} onClear={()=>setStepPhoto(index,"before",undefined)}/></div><div><strong>Foto después</strong><PhotoCapture label="Después" value={step.afterEvidenceCapture} onCapture={(evidence)=>setStepPhoto(index,"after",evidence)} onClear={()=>setStepPhoto(index,"after",undefined)}/></div></div>}
              {unlocked && authorized && step.evidence !== "none" && step.evidence !== "photo" && !step.done && (
                <EvidenceField
                  evidence={step.evidence}
                  value={step.evidenceCapture}
                  onCapture={(evidence) => setStepEvidence(index, evidence)}
                  onClear={() => setStepEvidence(index, undefined)}
                />
              )}
              {!step.done && unlocked && authorized && (
                <textarea
                  value={step.note}
                  onChange={(event) => setStepNote(index, event.target.value)}
                  placeholder="Comentario opcional"
                />
              )}
              {step.done && step.evidenceCapture && (
                <EvidenceField evidence={step.evidence} value={step.evidenceCapture} onCapture={() => {}} onClear={() => {}} readOnly />
              )}
              {step.done && step.note && <p className="muted stepNote">{step.note}</p>}
              {step.done && (
                <button className="ghost compact" onClick={() => undoStep(index)}>
                  Deshacer
                </button>
              )}
            </div>
          );
        })}
      </div>

      <textarea
        value={instance.notes}
        onChange={(event) => updateInstance({ ...instance, notes: event.target.value })}
        placeholder="Proveedor, numero de factura, incidencia u observacion general"
      />
      <div className="taskActions">
        <button className="ghost danger" onClick={() => updateInstance({ ...instance, status: "Incidencia" })}>
          Marcar incidencia
        </button>
        <button
          className="primary"
          onClick={() => updateInstance({ ...instance, status: "Completado" })}
          disabled={completed < instance.stepStates.length}
        >
          Completar proceso
        </button>
      </div>
    </div>
  );
}

function ProcessCard({
  process,
  user,
  owners,
  startProcess,
}: {
  process: (typeof processes)[number];
  user: Employee;
  owners: Employee[];
  startProcess: (processId: string, ownerId: string, notes: string) => void;
}) {
  const [ownerId, setOwnerId] = useState(user.id);
  const [notes, setNotes] = useState("");
  const canStart = process.allowedRoles.includes(user.role) || canGovern(user);
  const actionLabel = process.id === "apertura" ? "Abrir checklist del Panel" : process.id === "apertura-centro" ? "Abrir Operación Centro" : "Activar proceso";
  return (
    <article className="panelCard processCard">
      <div className="sectionHead">
        <div>
          <h2>{process.name}</h2>
          <span>{process.area}</span>
        </div>
        {canStart ? <CheckCircle2 className="greenIcon" /> : <AlertTriangle className="amberIcon" />}
      </div>
      <p className="muted">{process.risk}</p>
      <div className="steps">
        {process.steps.map((step, index) => (
          <div key={step.title} className="step">
            <b>{index + 1}</b>
            <div>
              <strong>{step.title}</strong>
              <span>
                {step.owner} · {step.time} · Evidencia: {step.evidence}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className="processActions">
        <select disabled={!canStart} value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
          {owners.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name} - {employee.roleLabel}
            </option>
          ))}
        </select>
        <input
          disabled={!canStart}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Proveedor, cliente, factura o detalle"
        />
        <button
          className="primary"
          disabled={!canStart}
          onClick={() => {
            startProcess(process.id, ownerId, notes);
            setNotes("");
          }}
        >
          {actionLabel}
        </button>
      </div>
      <small className="mutedText">Si falla: notificar a {process.notifyOnFailure}</small>
    </article>
  );
}

function EvaluationView(props: {
  user: Employee;
  targetEvalId: string;
  setTargetEvalId: (id: string) => void;
  scores: number[];
  setScores: (scores: number[]) => void;
  note: string;
  setNote: (note: string) => void;
  personalSales: number;
  setPersonalSales: (value: number) => void;
  salesGoal: number;
  setSalesGoal: (value: number) => void;
  submitEvaluation: () => void;
  evaluations: Evaluation[];
  collaborators: Employee[];
  activityRuns: ActivityRun[];
  dailyTasks: DailyTask[];
  shiftMap: Record<string, ShiftConfig>;
  cashIncidents: CashIncident[];
  slaReviews: SlaReview[];
}) {
  const slaPenalty = props.slaReviews.filter((review)=>review.employeeId===props.targetEvalId&&review.date===todayKey()).reduce((sum,review)=>sum+review.scoreImpact,0);
  const baseAverage = props.scores.reduce((sum, value) => sum + value, 0) / props.scores.length;
  const average = Math.max(0, baseAverage + slaPenalty);
  const rate = commissionRate(average, props.salesGoal, props.personalSales);
  const canSeeStoreSummary =
    canViewAll(props.user) || props.collaborators.some((employee) => employee.supervisorId === props.user.id);
  return (
    <section className="grid two">
      {canSeeStoreSummary && (
        <StoreSummaryPanel
          user={props.user}
          collaborators={props.collaborators}
          evaluations={props.evaluations}
          activityRuns={props.activityRuns}
          dailyTasks={props.dailyTasks}
          shiftMap={props.shiftMap}
          cashIncidents={props.cashIncidents}
        />
      )}
      <article className="panelCard">
        <div className="sectionHead">
          <h2>Evaluar colaborador</h2>
          <span>Escala 10 / 8 / 6 / 4 · ajuste SLA {slaPenalty} punto(s)</span>
        </div>
        <select value={props.targetEvalId} onChange={(event) => props.setTargetEvalId(event.target.value)}>
          {props.collaborators
            .filter((employee) => canAssign(props.user, employee))
            .map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name} - {employee.roleLabel}
              </option>
            ))}
        </select>
        <div className="criteria">
          {evaluationCriteria.map((criterion, index) => (
            <label key={criterion}>
              <span>{criterion}</span>
              <select
                value={props.scores[index]}
                onChange={(event) => {
                  const next = [...props.scores];
                  next[index] = Number(event.target.value);
                  props.setScores(next);
                }}
              >
                {[10, 8, 6, 4].map((score) => (
                  <option key={score}>{score}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="moneyInputs">
          <label>
            Venta personal
            <input type="number" value={props.personalSales} onChange={(event) => props.setPersonalSales(Number(event.target.value))} />
          </label>
          <label>
            Meta diaria
            <input type="number" value={props.salesGoal} onChange={(event) => props.setSalesGoal(Number(event.target.value))} />
          </label>
        </div>
        <textarea value={props.note} onChange={(event) => props.setNote(event.target.value)} placeholder="Observaciones del dia" />
        <button className="primary" onClick={props.submitEvaluation}>
          Guardar evaluacion
        </button>
      </article>

      <article className="panelCard">
        <h2>Resultado calculado</h2>
        <div className="scoreBox">
          <strong>{average.toFixed(1)}</strong>
          <span>Comision sugerida: {(rate * 100).toFixed(0)}%</span>
          <p>
            El sistema mezcla evaluacion diaria, ventas personales, asistencia y cumplimiento de procesos. Los porcentajes quedan configurables para la version con base de datos.
          </p>
        </div>
        <h3>Evaluaciones guardadas</h3>
        <div className="taskList">
          {props.evaluations.slice(-5).map((entry) => (
            <div className="taskRow" key={`${entry.employeeId}-${entry.evaluatorId}-${entry.date}`}>
              <span>{props.collaborators.find((employee) => employee.id === entry.employeeId)?.name}</span>
              <strong>{(entry.scores.reduce((a, b) => a + b, 0) / entry.scores.length).toFixed(1)}</strong>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

// Colaboradores con al menos un bloque de aseo asignado en el calendario vigente
// (areas "Aseo", "Aseo Centro", "Aseo y exhibición", etc.). Se calcula en vivo para
// reflejar cambios de calendario sin tocar este componente.
function cleaningParticipantIds(schedules: ActivitySchedule[]): string[] {
  const ids = new Set<string>();
  schedules
    .filter((schedule) => schedule.area.toLowerCase().includes("aseo"))
    .forEach((schedule) => (schedule.employeeIds ?? []).forEach((id) => ids.add(id)));
  return Array.from(ids);
}

const CLEANING_ALL_TIME_START = "2000-01-01";
const CLEANING_ALL_TIME_END = "2100-01-01";
const CLEANING_QUALITY_SCALE = [
  { value: 10, label: "10 - Excelente" },
  { value: 8, label: "8 - Bien" },
  { value: 6, label: "6 - Regular" },
  { value: 4, label: "4 - Deficiente" },
];

function CleaningScoreboardView(props: {
  user: Employee;
  collaborators: Employee[];
  activitySchedules: ActivitySchedule[];
  activityRuns: ActivityRun[];
  cleaningEvaluations: CleaningEvaluation[];
  cleaningTargetId: string;
  setCleaningTargetId: (id: string) => void;
  cleaningPeriodStart: string;
  setCleaningPeriodStart: (date: string) => void;
  cleaningPeriodEnd: string;
  setCleaningPeriodEnd: (date: string) => void;
  cleaningQualityScore: number;
  setCleaningQualityScore: (score: number) => void;
  cleaningNote: string;
  setCleaningNote: (note: string) => void;
  submitCleaningEvaluation: () => void;
}) {
  const canGrade = canGradeCleaning(props.user);
  const today = todayKey();
  const participants = cleaningParticipantIds(props.activitySchedules)
    .map((id) => props.collaborators.find((employee) => employee.id === id))
    .filter((employee): employee is Employee => Boolean(employee))
    .filter(employee => canViewAll(props.user) || employee.branch === props.user.branch);

  const rows = participants
    .map((employee) => {
      const autoAllTime = autoPointsInRange(props.activityRuns, employee.id, CLEANING_ALL_TIME_START, CLEANING_ALL_TIME_END);
      const qualityAllTime = qualityPointsInRange(props.cleaningEvaluations, employee.id, CLEANING_ALL_TIME_START, CLEANING_ALL_TIME_END);
      const periodCounts = aseoRunCountsInRange(props.activityRuns, employee.id, props.cleaningPeriodStart, props.cleaningPeriodEnd);
      const lastEvaluation = props.cleaningEvaluations
        .filter((entry) => entry.employeeId === employee.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const daysSinceLastEvaluation = lastEvaluation
        ? Math.floor((new Date(today).getTime() - new Date(lastEvaluation.periodEnd).getTime()) / 86400000)
        : undefined;
      return {
        employee,
        total: autoAllTime + qualityAllTime,
        autoAllTime,
        qualityAllTime,
        periodCounts,
        lastEvaluation,
        pendingReview: daysSinceLastEvaluation === undefined || daysSinceLastEvaluation >= 3,
      };
    })
    .sort((a, b) => b.total - a.total);

  const history = props.cleaningEvaluations.filter(entry => canViewAll(props.user) || props.collaborators.some(employee => employee.id === entry.employeeId && employee.branch === props.user.branch)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);

  return (
    <section className="grid two">
      <article className="wide panelCard">
        <div className="sectionHead">
          <h2>Marcador de aseo</h2>
          <span>Ciclo semanal por descanso · histórico conservado</span>
        </div>
        <p className="muted">
          Puntos automaticos por bloque de aseo con evidencia fotografica: 2 a tiempo, 1 con retraso, 0 sin completar.
          Cada ~3 dias un superior agrega puntos de calidad (10/8/6/4) por colaborador y periodo.
        </p>
        <CleaningExpectedPoints from={props.cleaningPeriodStart} to={props.cleaningPeriodEnd}/>
        <h3>Acumulado histórico conservado</h3>
        <div className="taskList">
          {rows.map((row, index) => (
            <div className="taskRow" key={row.employee.id}>
              <span>
                #{index + 1} {row.employee.name}
                <small> {row.employee.area} · {row.employee.branch}</small>
                {row.pendingReview && <small className="warn"> · pendiente de calificar (van {row.lastEvaluation ? "3+ días" : "sin calificar nunca"})</small>}
              </span>
              <strong>{row.total} pts</strong>
              <small>
                {row.autoAllTime} automáticos · {row.qualityAllTime} de calidad
              </small>
            </div>
          ))}
          {rows.length === 0 && <p className="muted">No hay colaboradores con bloques de aseo asignados en el calendario.</p>}
        </div>

        <h3>Detalle del periodo</h3>
        <div className="moneyInputs">
          <label>
            Desde
            <input type="date" value={props.cleaningPeriodStart} onChange={(event) => props.setCleaningPeriodStart(event.target.value)} />
          </label>
          <label>
            Hasta
            <input type="date" value={props.cleaningPeriodEnd} onChange={(event) => props.setCleaningPeriodEnd(event.target.value)} />
          </label>
        </div>
        <div className="taskList">
          {rows.map((row) => (
            <div className="taskRow" key={`period-${row.employee.id}`}>
              <span>{row.employee.name}</span>
              <small>
                {row.periodCounts.onTime} a tiempo · {row.periodCounts.late} con retraso · {row.periodCounts.incomplete} sin completar
              </small>
            </div>
          ))}
        </div>
      </article>

      <article className="panelCard">
        {canGrade ? (
          <>
            <div className="sectionHead">
              <h2>Calificar calidad de aseo</h2>
              <span>Cadencia recomendada: cada 3 días</span>
            </div>
            <select value={props.cleaningTargetId} onChange={(event) => props.setCleaningTargetId(event.target.value)}>
              {participants.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name} - {employee.area}
                </option>
              ))}
            </select>
            <div className="moneyInputs">
              <label>
                Periodo desde
                <input type="date" value={props.cleaningPeriodStart} onChange={(event) => props.setCleaningPeriodStart(event.target.value)} />
              </label>
              <label>
                Periodo hasta
                <input type="date" value={props.cleaningPeriodEnd} onChange={(event) => props.setCleaningPeriodEnd(event.target.value)} />
              </label>
            </div>
            <select value={props.cleaningQualityScore} onChange={(event) => props.setCleaningQualityScore(Number(event.target.value))}>
              {CLEANING_QUALITY_SCALE.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <textarea
              value={props.cleaningNote}
              onChange={(event) => props.setCleaningNote(event.target.value)}
              placeholder="Observaciones de calidad del periodo (opcional)"
            />
            <button className="primary" onClick={props.submitCleaningEvaluation}>
              Guardar calificación
            </button>
          </>
        ) : (
          <>
            <div className="sectionHead">
              <h2>Calificación de calidad</h2>
              <span>Solo lectura</span>
            </div>
            <p className="muted">Tu cuenta ve el marcador completo, pero no tiene permiso para capturar calificación de calidad.</p>
          </>
        )}

        <h3>Calificaciones guardadas</h3>
        <div className="taskList">
          {history.map((entry) => (
            <div className="taskRow" key={`${entry.employeeId}-${entry.evaluatorId}-${entry.periodStart}-${entry.periodEnd}`}>
              <span>
                {props.collaborators.find((employee) => employee.id === entry.employeeId)?.name}
                <small> {entry.periodStart} a {entry.periodEnd} · calificó {props.collaborators.find((employee) => employee.id === entry.evaluatorId)?.name ?? entry.evaluatorId}</small>
              </span>
              <strong>{entry.qualityScore} pts</strong>
            </div>
          ))}
          {history.length === 0 && <p className="muted">Aún no hay calificaciones de calidad registradas.</p>}
        </div>
      </article>
    </section>
  );
}

function semaforoFor(average?: number): { label: string; className: string } {
  if (average === undefined) return { label: "Sin evaluar", className: "muted" };
  if (average >= 9) return { label: "Excelente", className: "ok" };
  if (average >= 8) return { label: "Aceptable", className: "warn" };
  return { label: "Problema", className: "danger" };
}

function StoreSummaryPanel({
  user,
  collaborators,
  evaluations,
  activityRuns,
  dailyTasks,
  shiftMap,
  cashIncidents,
}: {
  user: Employee;
  collaborators: Employee[];
  evaluations: Evaluation[];
  activityRuns: ActivityRun[];
  dailyTasks: DailyTask[];
  shiftMap: Record<string, ShiftConfig>;
  cashIncidents: CashIncident[];
}) {
  const today = todayKey();
  const visible = canViewAll(user) ? collaborators : collaborators.filter((employee) => employee.supervisorId === user.id);
  const rows = visible.map((employee) => {
    const todaysEval = evaluations.find((entry) => entry.employeeId === employee.id && entry.date === today);
    const average = todaysEval ? todaysEval.scores.reduce((sum, value) => sum + value, 0) / todaysEval.scores.length : undefined;
    const rate = todaysEval ? commissionRate(average ?? 0, todaysEval.salesGoal, todaysEval.personalSales) : 0;
    const commission = todaysEval ? todaysEval.personalSales * rate : 0;
    const cost = dailySalaryFor(employee) + commission;
    const paidMinutes = paidMinutesFor(shiftMap[employee.shift]);
    const doneMinutes = completedMinutesFor(employee.id, today, activityRuns, dailyTasks);
    const productivity = paidMinutes > 0 ? Math.min(100, (doneMinutes / paidMinutes) * 100) : 0;
    const incidents =
      cashIncidents.filter((item) => item.ownerId === employee.id && item.date === today).length +
      activityRuns.filter((run) => run.employeeId === employee.id && run.date === today && run.escalated).length +
      dailyTasks.filter((task) => task.employeeId === employee.id && task.date === today && task.escalated).length;
    return { employee, average, cost, productivity, incidents, semaforo: semaforoFor(average) };
  });
  const totalSales = evaluations
    .filter((entry) => entry.date === today && visible.some((employee) => employee.id === entry.employeeId))
    .reduce((sum, entry) => sum + entry.personalSales, 0);
  const totalGoal = evaluations
    .filter((entry) => entry.date === today && visible.some((employee) => employee.id === entry.employeeId))
    .reduce((sum, entry) => sum + entry.salesGoal, 0);
  const totalCost = rows.reduce((sum, row) => sum + row.cost, 0);

  return (
    <article className="wide panelCard">
      <div className="sectionHead">
        <div>
          <h2>Resumen diario de tienda — costo, productividad y calidad</h2>
          <span>Formato B del Manual + costo real por colaborador (sueldo quincenal / 15 + comision del dia)</span>
        </div>
      </div>
      <div className="reportMetrics">
        <div>
          <span>Venta total del dia</span>
          <strong>${totalSales.toLocaleString("es-MX")}</strong>
        </div>
        <div>
          <span>Meta del dia</span>
          <strong>${totalGoal.toLocaleString("es-MX")}</strong>
        </div>
        <div>
          <span>% Cumplimiento</span>
          <strong>{totalGoal > 0 ? `${((totalSales / totalGoal) * 100).toFixed(0)}%` : "--"}</strong>
        </div>
        <div>
          <span>Costo total del dia</span>
          <strong>${totalCost.toLocaleString("es-MX", { maximumFractionDigits: 0 })}</strong>
        </div>
      </div>
      <div className="operationTable storeSummaryTable">
        <div className="operationRow head">
          <span>Colaborador / Puesto</span>
          <span>Costo del dia</span>
          <span>% Tiempo efectivo</span>
          <span>Calificacion</span>
          <span>Semaforo</span>
          <span>Incidencias</span>
        </div>
        {rows.map(({ employee, average, cost, productivity, incidents, semaforo }) => (
          <div className="operationRow" key={employee.id}>
            <span>
              <strong>{employee.name}</strong>
              <small>{employee.roleLabel}</small>
            </span>
            <span>${cost.toLocaleString("es-MX", { maximumFractionDigits: 0 })}</span>
            <span>{productivity.toFixed(0)}%</span>
            <span>{average !== undefined ? average.toFixed(1) : "--"}</span>
            <span className={`statusPill ${semaforo.className}`}>{semaforo.label}</span>
            <span className={incidents > 0 ? "danger" : ""}>{incidents}</span>
          </div>
        ))}
      </div>
      <p className="muted">
        % Tiempo efectivo = minutos de actividades y tareas completadas hoy / minutos pagados del turno. Aun no incorpora
        evidencia fotografica (modulo pendiente) — por ahora cuenta lo marcado como completado en el cronometro.
      </p>
    </article>
  );
}

function HistoryFilters({ from, to, employee, employees, onFrom, onTo, onEmployee }: {
  from: string; to: string; employee: string; employees: Employee[];
  onFrom: (value: string) => void; onTo: (value: string) => void; onEmployee: (value: string) => void;
}) {
  return <div className="historyFilters">
    <label>Desde<input type="date" value={from} max={to || undefined} onInput={(event) => onFrom(event.currentTarget.value)} onChange={(event) => onFrom(event.target.value)} /></label>
    <label>Hasta<input type="date" value={to} min={from || undefined} onInput={(event) => onTo(event.currentTarget.value)} onChange={(event) => onTo(event.target.value)} /></label>
    <label>Colaborador<select value={employee} onChange={(event) => onEmployee(event.target.value)}><option value="Todos">Todos los colaboradores</option>{employees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
    <button type="button" className="ghost compact" onClick={() => { onFrom(""); onTo(""); onEmployee("Todos"); }}>Limpiar filtros</button>
  </div>;
}

export function TasksView({
  onNavigate,
  user,
  collaborators,
  dailyTasks,
  setDailyTasks,
  workLocations,
  assignWorkLocation,
  onRemoveTask,
}: {
  onNavigate: (view: string) => void;
  user: Employee;
  collaborators: Employee[];
  dailyTasks: DailyTask[];
  setDailyTasks: (value: DailyTask[]) => void;
  workLocations: WorkLocation[];
  assignWorkLocation: (employeeId: string, location: WorkLocation["location"]) => void;
  onRemoveTask: (task: DailyTask) => void;
}) {
  const today = todayKey();
  const isAuxiliary = user.role === "AUXILIAR";
  const [taskError, setTaskError] = useState("");
  const [selectedProcessId, setSelectedProcessId] = useState("");
  const [reviewStatus, setReviewStatus] = useState("Todas");
  const [dateFrom, setDateFrom] = useState(isAreaLead(user) ? today : "");
  const [dateTo, setDateTo] = useState(isAreaLead(user) ? today : "");
  const isLead = isAreaLead(user);
  const canReview = (task: DailyTask) => task.employeeId !== user.id && (task.assignedById === user.id || canReviewAreaTask(user, task, collaborators));
  const assignable = collaborators.filter((employee) => canAssignTask(user, employee));
  const addTask = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const employeeId=String(form.get("employeeId"));const start=String(form.get("start"));const end=String(form.get("end"));const notes=String(form.get("notes")).trim();const processId=String(form.get("processId") ?? "");
    const taskDate = String(form.get("date"));
    const linkedToObjective = isLead && form.get("decemberObjective") === "on";
    if (linkedToObjective && (taskDate < "2026-12-08" || taskDate > DECEMBER_DEADLINE)) { setTaskError("Elige una fecha del 8 al 29 de diciembre o desmarca la vinculación al objetivo."); return; }
    if (!assignable.some((employee) => employee.id === employeeId)) { setTaskError("Selecciona un colaborador al que puedas asignar tareas."); return; }
    if (!taskDate || !String(form.get("title")).trim()) { setTaskError("Indica la fecha y el título de la tarea."); return; }
    if(timeToMinutes(end)<=timeToMinutes(start)){setTaskError("La hora final debe ser posterior a la hora inicial.");return;}
    if(notes.length<20){setTaskError("La misión necesita instrucciones completas de al menos 20 caracteres.");return;}
    const scheduleError = taskScheduleError({ employeeId, date: taskDate, start, end }, dailyTasks);
    if (scheduleError) { setTaskError(scheduleError); return; }
    setTaskError("");
    const next: DailyTask[] = [
      ...dailyTasks,
      {
        id: crypto.randomUUID(),
        title: String(form.get("title")),
        employeeId,
        assignedById: user.id,
        assignedAt: new Date().toISOString(),
        date: taskDate,
        start,
        end,
        status: "Pendiente",
        priority: String(form.get("priority")) as DailyTask["priority"],
        notes,
        processId: processes.some((process) => process.id === processId) ? processId : undefined,
        deliveryNote: "",
        currentStep: "Asignada",
        employeeComment: "",
        supervisorComment: "",
        incidentNote: "",
        paused: false,
        approvalStatus: "No requerida",
        requiresPhoto: isLead || form.get("requiresPhoto") === "on",
        ...(isLead ? { areaAssignment: true, branch: user.branch } : {}),
        ...(linkedToObjective ? { areaObjectiveId: DECEMBER_OBJECTIVE } : {}),
      },
    ];
    setDailyTasks(next);
    event.currentTarget.reset();
    setSelectedProcessId("");
  };

  const updateTaskStatus = (id: string, status: DailyTask["status"]) => {
    const target = dailyTasks.find((task) => task.id === id);
    if (!target) return;
    if (needsAreaReport(target) && target.employeeId !== user.id) return;
    if (needsAreaReport(target) && status === "Completada") {
      const problems = taskCompletionProblems(target);
      if (problems.length) { setTaskError(problems.join(" ")); return; }
    }
    if (needsAreaReport(target) && ["Pausada", "Incidencia"].includes(status) && (target.incidentNote ?? "").trim().length < 10) {
      setTaskError("Indica a Celina qué quedó pendiente y por qué.");
      return;
    }
    if (status === "Completada" && target.requiresPhoto && (!target.beforeEvidenceCapture || !target.afterEvidenceCapture)) {
      setTaskError("Para completar la tarea faltan las fotos de antes y después. Se capturan en la jornada del colaborador."); return;
    }
    if (status === "Completada" && target.processId && (target.deliveryNote ?? "").trim().length < 10) { setTaskError("El colaborador debe registrar el resultado para entregar antes de completar esta tarea."); return; }
    const scheduleError = taskScheduleError({ ...target, status, completedAt: status === "Completada" ? target.completedAt : undefined }, dailyTasks);
    if (scheduleError) { setTaskError(scheduleError); return; }
    setTaskError("");
    setDailyTasks(
      dailyTasks.map((task) =>
        task.id === id
          ? {
              ...task,
              status,
              paused: status === "Pausada" || status === "Incidencia",
              startedAt: status === "En proceso" || status === "Completada" ? task.startedAt || new Date().toISOString() : task.startedAt,
              completedAt: status === "Completada" ? task.completedAt || new Date().toISOString() : undefined,
              approvalStatus: status === "Pausada" || status === "Incidencia" ? "Pendiente" : task.approvalStatus,
            }
          : task,
      ),
    );
  };

  const updateTaskPatch = (id: string, patch: Partial<DailyTask>) => {
    const target = dailyTasks.find(task => task.id === id);
    if (!target) return;
    if (["employeeId", "date", "start", "end", "status", "completedAt"].some(key => key in patch)) {
      const error = taskScheduleError({ ...target, ...patch }, dailyTasks);
      if (error) { setTaskError(error); return; }
    }
    setTaskError("");
    setDailyTasks(dailyTasks.map((task) => (task.id === id ? { ...task, ...patch } : task)));
  };

  const approveTask = (id: string) => {
    const task = dailyTasks.find(item => item.id === id);
    if (!task || task.assignedById !== user.id) return;
    updateTaskPatch(id, {
      status: "En proceso",
      paused: false,
      approvalStatus: "Aprobada",
    });
  };

  const deleteTask = (id: string) => {
    const task = dailyTasks.find(item => item.id === id);
    if (task) onRemoveTask(task);
  };

  const [reviewEmployee, setReviewEmployee] = useState("Todos");
  const [taskScores, setTaskScores] = useState<Record<string, 4 | 6 | 8 | 10>>({});
  const [taskOverviewNow, setTaskOverviewNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setTaskOverviewNow(new Date()), 15000); return () => window.clearInterval(timer); }, []);
  const visibleTasks = canViewAll(user)
    ? dailyTasks
    : dailyTasks.filter((task) => task.employeeId === user.id || canReview(task));
  const summaryTasks = visibleTasks
    .filter((task) => reviewEmployee === "Todos" || task.employeeId === reviewEmployee)
    .filter((task) => (!dateFrom || task.date >= dateFrom) && (!dateTo || task.date <= dateTo))
  const reviewedTasks = summaryTasks.filter(task => taskMatchesFilter(task, reviewStatus, taskOverviewNow))
    .sort((a, b) => Number(Boolean(taskOverdueReason(b, taskOverviewNow))) - Number(Boolean(taskOverdueReason(a, taskOverviewNow))) || b.date.localeCompare(a.date) || (b.assignedAt || "").localeCompare(a.assignedAt || ""));
  const canDirectAllTasks = ["001", "002", "003"].includes(user.id);
  const locationTargets = collaborators.filter((employee) => employee.role === "AUXILIAR" || employee.role === "JEFE_AREA");

  return (
    <section className="grid two">
      {isLead && <DecemberAreaObjective user={user} tasks={dailyTasks} />}
      <article className="wide panelCard"><h2>{isLead ? "Checklist diario de áreas" : "Resumen completo de tareas"}</h2>{isLead && <p>Antes del cierre, solicita el reporte de cada área. Revisa fotos y resultados, documenta los motivos de los pendientes y califica el trabajo terminado. Usa las fechas del historial para consultar otros días.</p>}<TaskSummary tasks={summaryTasks} now={taskOverviewNow} onFilter={setReviewStatus} /></article>
      {!isAuxiliary && <form className="panelCard form" onSubmit={addTask}>
        <h2>Asignar tarea</h2>
        {isLead && today <= DECEMBER_DEADLINE && <label><input name="decemberObjective" type="checkbox" defaultChecked /> Vincular al objetivo de diciembre</label>}
        <p className="muted">Puedes complementar una actividad de rutina en el mismo horario. No se permite otra tarea asignada que se cruce, incluso parcialmente.</p>
        <label>Fecha de la tarea<input name="date" type="date" defaultValue={today} required /></label>
        <select name="employeeId" required>
          <option value="">Selecciona al colaborador responsable</option>
          {assignable.map((employee) => (
            <option key={employee.id} value={employee.id}>
              {employee.name} - {employee.roleLabel}
            </option>
          ))}
        </select>
        <input name="title" placeholder="Tarea o actividad" required />
        {!isLead && <label>Proceso relacionado (opcional)<select name="processId" value={selectedProcessId} onChange={(event) => setSelectedProcessId(event.target.value)}><option value="">Sin proceso relacionado</option>{processes.map((process) => <option key={process.id} value={process.id}>{process.name} · {process.area}</option>)}</select></label>}
        {selectedProcessId && <TaskDescription task={{ notes: "", processId: selectedProcessId }} onNavigate={onNavigate} />}
        <div className="moneyInputs">
          <label>
            Inicio
            <input name="start" type="time" defaultValue="10:00" required />
          </label>
          <label>
            Fin
            <input name="end" type="time" defaultValue="11:00" required />
          </label>
        </div>
        <select name="priority">
          <option>Media</option>
          <option>Alta</option>
          <option>Baja</option>
        </select>
        <textarea name="notes" placeholder="Misión bien redactada: objetivo, pasos, resultado esperado y evidencia" required />
        <label className="auditClose"><input name="requiresPhoto" type="checkbox" defaultChecked disabled={isLead} /> Exigir foto antes y después de la tarea</label>
        {taskError&&<p className="loginError">{taskError}</p>}
        <button className="primary" disabled={!assignable.length}>Asignar</button>
      </form>}

      {canGovern(user) && <article className="panelCard"><div className="sectionHead"><div><h2>Lugar de trabajo de hoy</h2><span>Auxiliares y Jan reciben los procesos del lugar asignado.</span></div></div><div className="taskList">{locationTargets.map((employee)=>{const assigned=workLocations.find((item)=>item.employeeId===employee.id&&item.date===today)?.location??employee.branch;return <div className="taskRow" key={employee.id}><span><strong>{employee.name}</strong><small>{employee.roleLabel}</small></span><select value={assigned} onChange={(event)=>assignWorkLocation(employee.id,event.target.value as WorkLocation["location"])}><StoreBranchOptions user={user} /></select></div>;})}</div></article>}

      {isAuxiliary && <article className="panelCard">
        <h2>Mis instrucciones</h2>
        <p>Ejecuta una tarea a la vez, sigue las instrucciones y registra aquí el avance, la evidencia o cualquier impedimento.</p>
        <p className="muted">No puedes asignar, borrar, aprobar ni modificar tareas de otros colaboradores.</p>
      </article>}

      <article className="panelCard">
        <div className="sectionHead">
          <div><h2>Historial y seguimiento de tareas</h2><span>{reviewedTasks.length} tareas · Asignadas, en proceso, incidencias y terminadas.</span></div>
          <span className="inlineTimes">
            <select value={reviewStatus} onChange={(event)=>setReviewStatus(event.target.value)}><option>Todas</option><option>Vencidas</option><option>Sin terminar</option><option>Pendiente</option><option>En proceso</option><option>Completada</option><option>Incidencia</option><option>Pausada</option></select>
          </span>
        </div>
        <HistoryFilters from={dateFrom} to={dateTo} employee={reviewEmployee} employees={collaborators.filter((person) => visibleTasks.some((task) => task.employeeId === person.id))} onFrom={setDateFrom} onTo={setDateTo} onEmployee={setReviewEmployee} />
        {taskError && <p role="alert" className="loginError">{taskError}</p>}
        {!reviewedTasks.length && <p className="muted">No hay tareas con estos filtros.</p>}
        <div className="taskList">
          {reviewedTasks.map((task) => (
            <div className="taskFollowCard" key={task.id}>
              <div className="sectionHead">
                <span>
                  {canDirectAllTasks ? <input value={task.title} onChange={(event)=>updateTaskPatch(task.id,{title:event.target.value})}/> : <strong>{task.title}</strong>}
                  {canDirectAllTasks ? (
                    <span className="inlineTimes">
                      <select value={task.employeeId} onChange={(event)=>updateTaskPatch(task.id,{employeeId:event.target.value})}>
                        {collaborators.map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}
                      </select>
                      <select value={task.priority} onChange={(event)=>updateTaskPatch(task.id,{priority:event.target.value as DailyTask["priority"]})}>
                        <option>Alta</option><option>Media</option><option>Baja</option>
                      </select>
                    </span>
                  ) : <small>{collaborators.find((employee) => employee.id === task.employeeId)?.name} · {task.priority}</small>}
                  <small>Fecha: {task.date} · Asignó {collaborators.find((employee) => employee.id === task.assignedById)?.name ?? task.assignedById}{task.assignedAt ? ` · ${new Date(task.assignedAt).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}` : ""}</small>
                  {canDirectAllTasks ? <span className="inlineTimes"><input type="time" value={task.start} onChange={(event)=>updateTaskPatch(task.id,{start:event.target.value})}/><input type="time" value={task.end} onChange={(event)=>updateTaskPatch(task.id,{end:event.target.value})}/></span> : <small>{task.start}-{task.end}</small>}
                </span>
                <div><strong className={task.paused ? "danger" : ""}>{task.status}</strong>{taskOverdueReason(task, taskOverviewNow) && <p className="statusPill danger">Vencida · {taskOverdueReason(task, taskOverviewNow)}</p>}</div>
              </div>
              <TaskDescription task={task} onNavigate={onNavigate} />
              {canDirectAllTasks && <label>Editar descripción e instrucciones<textarea value={task.notes} onChange={(event)=>updateTaskPatch(task.id,{notes:event.target.value})} placeholder="Qué hacer, pasos a seguir y resultado esperado"/></label>}
              {(task.processId || needsAreaReport(task)) && (task.employeeId === user.id ? <label className="taskDelivery">Resultado para entregar<textarea value={task.deliveryNote ?? ""} onChange={(event) => updateTaskPatch(task.id, { deliveryNote: event.target.value })} placeholder="Qué se realizó, resultado obtenido y evidencia entregada (mínimo 10 caracteres)." /></label> : <div className="taskDelivery"><strong>Resultado entregado</strong><p>{task.deliveryNote?.trim() || "El colaborador aún no registra el resultado."}</p></div>)}
              <div className="taskFollowGrid">
                <div>
                  <small>Paso actual</small>
                  <strong>{task.currentStep || "Sin paso registrado"}</strong>
                </div>
                <div>
                  <small>Comentario colaborador</small>
                  <span>{task.employeeComment || "--"}</span>
                </div>
                <div>
                  <small>Incidencia</small>
                  <span className={task.incidentNote ? "danger" : ""}>{task.incidentNote || (isLead && task.date <= today && task.status !== "Completada" ? "Motivo aún sin reportar" : "--")}</span>
                </div>
                <div>
                  <small>Aprobacion</small>
                  <span>{task.approvalStatus || "No requerida"}</span>
                  {task.qualityScore && <small>Calificación {task.qualityScore}/10</small>}
                </div>
              </div>
              {task.requiresPhoto && <div className="beforeAfterEvidence"><div><strong>Foto antes</strong>{task.beforeEvidenceCapture?<EvidenceCaptured value={task.beforeEvidenceCapture} label="Antes de tarea" onClear={()=>{}} retakeLabel="" readOnly/>:<p className="muted">Pendiente</p>}</div><div><strong>Foto después</strong>{task.afterEvidenceCapture?<EvidenceCaptured value={task.afterEvidenceCapture} label="Después de tarea" onClear={()=>{}} retakeLabel="" readOnly/>:<p className="muted">Pendiente</p>}</div></div>}
              {needsAreaReport(task) && task.employeeId === user.id && task.status !== "Completada" && <label>Motivo del pendiente para Celina<textarea value={task.incidentNote ?? ""} onChange={event => updateTaskPatch(task.id, { incidentNote: event.target.value })} placeholder="Qué quedó pendiente, por qué y cómo se resolverá" /></label>}
              {task.employeeId === user.id && task.supervisorComment && <p><strong>Comentarios de revisión</strong> · {task.supervisorComment}</p>}
              {isLead && canReviewAreaTask(user, task, collaborators) && <label><input type="checkbox" checked={!!task.areaReviewedAt} onChange={event => updateTaskPatch(task.id, { areaReviewedAt: event.target.checked ? new Date().toISOString() : undefined })} /> Revisión de Celina registrada</label>}
              {task.employeeId === user.id ? <textarea
                value={task.employeeComment ?? ""}
                onChange={(event) => updateTaskPatch(task.id, { employeeComment: event.target.value })}
                placeholder="Reporta avance, evidencia, resultado o impedimento"
              /> : canReview(task) ? <textarea
                value={task.supervisorComment ?? ""}
                onChange={(event) => updateTaskPatch(task.id, { supervisorComment: event.target.value })}
                placeholder="Comentario, instruccion o seguimiento del superior"
              /> : null}
              <div className="taskActions">
                {(task.employeeId === user.id || canDirectAllTasks) && <select value={task.status} onChange={(event) => updateTaskStatus(task.id, event.target.value as DailyTask["status"])}>
                  {(isAuxiliary ? ["Pendiente", "En proceso", "Completada", "Incidencia"] : ["Pendiente", "En proceso", "Completada", "Incidencia", "Pausada"]).map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>}
                {!isAuxiliary && task.assignedById === user.id && task.status !== "Completada" && <button className="ghost" disabled={!task.paused && task.approvalStatus !== "Pendiente"} onClick={() => approveTask(task.id)}>
                  Aprobar y reanudar
                </button>}
                {task.status === "Completada" && canReview(task) && <><label>Calificación<select value={taskScores[task.id] ?? task.qualityScore ?? ""} onChange={event => setTaskScores(scores => ({ ...scores, [task.id]: Number(event.target.value) as 4 | 6 | 8 | 10 }))}><option value="">Seleccionar</option><option value="10">10 · Excelente</option><option value="8">8 · Cumplió</option><option value="6">6 · Parcial</option><option value="4">4 · Insuficiente</option></select></label><button className="primary compact" disabled={!taskScores[task.id]} onClick={() => updateTaskPatch(task.id, { approvalStatus: "Aprobada", qualityScore: taskScores[task.id], validatedById: user.id, validatedAt: new Date().toISOString(), ...(isLead ? { areaReviewedAt: new Date().toISOString() } : {}) })}>Validar tarea</button></>}
                {!isAuxiliary && (canDirectAllTasks || task.assignedById === user.id) && <button className="ghost danger" onClick={() => deleteTask(task.id)}>
                  Borrar
                </button>}
              </div>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

const roleOptions: Role[] = [
  "APODERADA_LEGAL",
  "DIRECTOR",
  "GERENTE_GENERAL",
  "ADMIN_GENERAL",
  "GERENTE_TIENDA",
  "ADMIN_TIENDA",
  "JEFE_AREA",
  "CAJERO",
  "AUXILIAR",
];

function roleLabel(role: Role) {
  return (
    {
      APODERADA_LEGAL: "Apoderada legal",
      DIRECTOR: "Director / Fundador",
      GERENTE_GENERAL: "Gerente general",
      ADMIN_GENERAL: "Administrador general",
      GERENTE_TIENDA: "Gerente de tienda",
      ADMIN_TIENDA: "Administrador de tienda",
      JEFE_AREA: "Jefe de area",
      CAJERO: "Cajero",
      AUXILIAR: "Auxiliar",
    } satisfies Record<Role, string>
  )[role];
}

function EmployeeAccessControl({employee}:{employee:Employee}) {
  const [password,setPassword]=useState("");const [message,setMessage]=useState("");const [saving,setSaving]=useState(false);
  const generate=()=>{const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";const bytes=crypto.getRandomValues(new Uint8Array(12));let value="Xf";for(const byte of bytes)value+=alphabet[byte%alphabet.length];value+="7";setPassword(value);setMessage("Contraseña temporal generada. Entrégala de forma privada.");};
  const apply=async()=>{setSaving(true);setMessage("");try{const result=await manageEmployeeAccess(employee,password);setMessage(result.created?"Cuenta creada. La contraseña se mostrará sólo aquí.":"Contraseña restablecida. Se exigirá cambiarla al entrar.");}catch(error){setMessage(error instanceof Error?error.message:"No se pudo actualizar el acceso.");}finally{setSaving(false);}};
  return <div className="accessRow"><span><strong>{employee.id} · {employee.name}</strong><small>{employee.roleLabel} · {employee.branch}</small></span><input type="text" value={password} onChange={(event)=>setPassword(event.target.value)} placeholder="Contraseña temporal" autoComplete="off"/><button type="button" className="ghost compact" onClick={generate}>Generar</button><button type="button" className="primary compact" disabled={saving||password.length<10} onClick={apply}>{saving?"Guardando...":"Crear / Restablecer"}</button><small className={message.includes("No se pudo")||message.includes("requiere")?"danger":"ok"}>{message}</small></div>;
}

function PasswordChangeView({ onComplete }: { onComplete: (password: string) => Promise<void> }) {
  const [password,setPassword]=useState("");const [confirm,setConfirm]=useState("");const [error,setError]=useState("");const [saving,setSaving]=useState(false);
  const submit=async(event:React.FormEvent)=>{event.preventDefault();if(password!==confirm){setError("Las contraseñas no coinciden.");return;}if(password.length<10||!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/[0-9]/.test(password)){setError("Usa al menos 10 caracteres, mayúscula, minúscula y número.");return;}setSaving(true);setError("");try{await onComplete(password);}catch{setError("No se pudo actualizar la contraseña.");setSaving(false);}};
  return <main className="loginPage"><form className="loginCard" onSubmit={submit}><div className="brand loginBrand"><span className="brandMark">XF</span><div><strong>Cambio obligatorio</strong><small>Protege tu cuenta personal</small></div></div><p>La contraseña temporal sólo sirve para el primer acceso. Crea ahora una contraseña privada que ningún administrador podrá consultar.</p><label>Nueva contraseña<input type="password" value={password} onChange={(event)=>setPassword(event.target.value)} autoComplete="new-password" required/></label><label>Confirmar contraseña<input type="password" value={confirm} onChange={(event)=>setConfirm(event.target.value)} autoComplete="new-password" required/></label>{error&&<p className="loginError">{error}</p>}<button className="primary" disabled={saving}>{saving?"Guardando...":"Cambiar contraseña y entrar"}</button></form></main>;
}

function ExpansionDashboard({ user, collaborators, openings, startOpening, updateOpening }: {
  user:Employee; collaborators:Employee[]; openings:BranchOpening[];
  startOpening:(event:React.FormEvent<HTMLFormElement>)=>void; updateOpening:(opening:BranchOpening)=>void;
}) {
  const active=openings.filter((item)=>item.status!=="Abierta"&&item.status!=="Pausada"); const totalBudget=openings.reduce((sum,item)=>sum+item.investmentBudget,0); const totalActual=openings.reduce((sum,item)=>sum+item.actualInvestment,0);
  const delayed=openings.reduce((sum,item)=>sum+item.steps.filter((step)=>!step.done&&step.dueDate<todayKey()).length,0);
  return <section className="stack"><div className="grid"><Metric label="Proyectos activos" value={String(active.length)} icon={<Building2/>}/><Metric label="Inversión autorizada" value={`$${totalBudget.toLocaleString("es-MX")}`} icon={<WalletCards/>}/><Metric label="Inversión ejercida" value={`$${totalActual.toLocaleString("es-MX")}`} icon={<BriefcaseBusiness/>}/><Metric label="Actividades vencidas" value={String(delayed)} icon={<AlertTriangle/>}/></div>
    {canGovern(user)&&<form className="panelCard form" onSubmit={startOpening}><h2>Nuevo proyecto de sucursal</h2><div className="expansionFormGrid"><label>Nombre<input name="name" placeholder="Sucursal Norte" required/></label><label>Ciudad<input name="city" required/></label><label>Dirección<input name="address" required/></label><label>Fecha objetivo<input name="targetDate" type="date" required/></label><label>Gerente responsable<select name="managerId" required><option value="">Selecciona responsable</option>{collaborators.filter((employee)=>["DIRECTOR","GERENTE_GENERAL","GERENTE_TIENDA","ADMIN_TIENDA"].includes(employee.role)).map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label><label>Inversión autorizada<input name="investmentBudget" type="number" min="0" step="0.01" required/></label><label>Punto de equilibrio mensual<input name="breakEvenMonthly" type="number" min="0" step="0.01" required/></label></div><textarea name="notes" placeholder="Supuestos, alcance y restricciones"/><button className="primary">Crear plan estándar</button></form>}
    {openings.map((opening)=><ExpansionEditor key={opening.id} opening={opening} collaborators={collaborators} canEdit={canGovern(user)||opening.managerId===user.id} onSave={updateOpening}/>)}{openings.length===0&&<article className="panelCard"><p className="muted">No hay proyectos de apertura. El primer proyecto generará automáticamente el checklist estándar.</p></article>}
  </section>;
}

function ExpansionEditor({opening,collaborators,canEdit,onSave}:{opening:BranchOpening;collaborators:Employee[];canEdit:boolean;onSave:(opening:BranchOpening)=>void}) {
  const [draft,setDraft]=useState(opening);useEffect(()=>setDraft(opening),[opening]); const updateStep=(index:number,changes:Partial<BranchOpening["steps"][number]>)=>setDraft({...draft,steps:draft.steps.map((step,current)=>current===index?{...step,...changes}:step)});
  const completed=draft.steps.filter((step)=>step.done).length;const progress=draft.steps.length?completed/draft.steps.length*100:0;const actual=draft.steps.reduce((sum,step)=>sum+step.actual,0);const committed=draft.steps.reduce((sum,step)=>sum+step.budget,0);
  return <article className="panelCard"><div className="sectionHead"><div><h2>{draft.name} · {draft.city}</h2><span>Objetivo {draft.targetDate} · gerente {collaborators.find((employee)=>employee.id===draft.managerId)?.name||draft.managerId}</span></div><span className={`statusPill ${draft.status==="Abierta"||draft.status==="Lista para abrir"?"ok":draft.status==="Pausada"?"danger":"warn"}`}>{draft.status} · {progress.toFixed(0)}%</span></div><div className="expansionSummary"><span>Autorizado <strong>${draft.investmentBudget.toLocaleString("es-MX")}</strong></span><span>Comprometido <strong>${committed.toLocaleString("es-MX")}</strong></span><span>Ejercido <strong>${actual.toLocaleString("es-MX")}</strong></span><span>Punto equilibrio <strong>${draft.breakEvenMonthly.toLocaleString("es-MX")}/mes</strong></span></div>{canEdit&&<label className="openingStatus">Estado<select value={draft.status} onChange={(event)=>setDraft({...draft,status:event.target.value as BranchOpening["status"]})}><option>Planeación</option><option>En ejecución</option><option>Lista para abrir</option><option>Abierta</option><option>Pausada</option></select></label>}<div className="operationTable expansionTable"><div className="operationRow head"><span>Etapa / actividad</span><span>Responsable</span><span>Fecha límite</span><span>Presupuesto</span><span>Ejercido</span><span>Evidencia</span><span>Listo</span></div>{draft.steps.map((step,index)=><div className="operationRow" key={`${step.stage}-${step.title}`}><span><strong>{step.stage}</strong><small>{step.title}</small></span><select disabled={!canEdit} value={step.responsibleId} onChange={(event)=>updateStep(index,{responsibleId:event.target.value})}><option value="">Sin asignar</option>{collaborators.map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select><input disabled={!canEdit} type="date" value={step.dueDate} onChange={(event)=>updateStep(index,{dueDate:event.target.value})}/><input disabled={!canEdit} type="number" min="0" step="0.01" value={step.budget} onChange={(event)=>updateStep(index,{budget:Number(event.target.value)})}/><input disabled={!canEdit} type="number" min="0" step="0.01" value={step.actual} onChange={(event)=>updateStep(index,{actual:Number(event.target.value)})}/><input disabled={!canEdit} value={step.evidence} onChange={(event)=>updateStep(index,{evidence:event.target.value})} placeholder="Folio, liga o nota"/><input disabled={!canEdit} type="checkbox" checked={step.done} onChange={(event)=>updateStep(index,{done:event.target.checked})}/></div>)}</div>{canEdit&&<button className="primary compact" onClick={()=>onSave(draft)}>Guardar avance</button>}</article>;
}

function AuditDashboard({ user, collaborators, audits, startAudit, updateAudit }: {
  user: Employee; collaborators: Employee[]; audits: ProcessAudit[];
  startAudit: (event: React.FormEvent<HTMLFormElement>) => void; updateAudit: (audit: ProcessAudit) => void;
}) {
  const visible = canViewAll(user) ? audits : audits.filter((item)=>item.auditorId===user.id||item.responsibleId===user.id);
  const openFindings=visible.reduce((sum,audit)=>sum+audit.checks.filter((check)=>check.result==="No cumple"&&!check.closed).length,0);
  const completedChecks=visible.flatMap((audit)=>audit.checks).filter((check)=>check.result!=="Pendiente"&&check.result!=="No aplica");
  const compliance=completedChecks.length?completedChecks.filter((check)=>check.result==="Cumple").length/completedChecks.length*100:0;
  return <section className="stack"><div className="grid"><Metric label="Auditorías abiertas" value={String(visible.filter((item)=>item.status!=="Cerrada").length)} icon={<ShieldCheck/>}/><Metric label="Hallazgos abiertos" value={String(openFindings)} icon={<AlertTriangle/>}/><Metric label="Cumplimiento" value={`${compliance.toFixed(0)}%`} icon={<BarChart3/>}/><Metric label="Auditorías cerradas" value={String(visible.filter((item)=>item.status==="Cerrada").length)} icon={<CheckCircle2/>}/></div>
    {(canGovern(user)||["GERENTE_TIENDA","ADMIN_TIENDA"].includes(user.role))&&<form className="panelCard form" onSubmit={startAudit}><h2>Iniciar auditoría</h2><div className="auditFormGrid"><label>Fecha<input name="date" type="date" defaultValue={todayKey()} required/></label><label>Proceso<select name="processId" required><option value="">Selecciona proceso</option>{processes.map((process)=><option key={process.id} value={process.id}>{process.name}</option>)}</select></label><label>Responsable auditado<select name="responsibleId" required><option value="">Selecciona responsable</option>{collaborators.map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label><label>Sucursal<select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select></label></div><textarea name="notes" placeholder="Objetivo, alcance u observaciones iniciales"/><button className="primary">Crear checklist de auditoría</button></form>}
    <div className="stack">{visible.map((audit)=><AuditEditor key={audit.id} audit={audit} collaborators={collaborators} canEdit={canGovern(user)||audit.auditorId===user.id} onSave={updateAudit}/>)}{visible.length===0&&<article className="panelCard"><p className="muted">No hay auditorías registradas.</p></article>}</div>
  </section>;
}

function AuditEditor({ audit, collaborators, canEdit, onSave }: { audit: ProcessAudit; collaborators: Employee[]; canEdit: boolean; onSave:(audit:ProcessAudit)=>void }) {
  const [draft,setDraft]=useState(audit); useEffect(()=>setDraft(audit),[audit]);
  const updateCheck=(index:number,changes:Partial<ProcessAudit["checks"][number]>)=>setDraft({...draft,checks:draft.checks.map((check,current)=>current===index?{...check,...changes}:check)});
  const scoreChecks=draft.checks.filter((check)=>check.result!=="Pendiente"&&check.result!=="No aplica"); const score=scoreChecks.length?scoreChecks.filter((check)=>check.result==="Cumple").length/scoreChecks.length*100:0;
  return <article className="panelCard"><div className="sectionHead"><div><h2>{draft.processName}</h2><span>{draft.date} · {draft.branch} · responsable {collaborators.find((employee)=>employee.id===draft.responsibleId)?.name||draft.responsibleId}</span></div><span className={`statusPill ${draft.status==="Cerrada"?"ok":draft.status==="En corrección"?"danger":"warn"}`}>{draft.status} · {score.toFixed(0)}%</span></div><div className="auditChecklist">{draft.checks.map((check,index)=><div className="auditCheck" key={`${check.title}-${index}`}><strong>{index+1}. {check.title}</strong><select disabled={!canEdit} value={check.result} onChange={(event)=>updateCheck(index,{result:event.target.value as typeof check.result})}><option>Pendiente</option><option>Cumple</option><option>No cumple</option><option>No aplica</option></select><input disabled={!canEdit} value={check.finding} onChange={(event)=>updateCheck(index,{finding:event.target.value})} placeholder="Hallazgo o evidencia revisada"/><input disabled={!canEdit} value={check.correctiveAction} onChange={(event)=>updateCheck(index,{correctiveAction:event.target.value})} placeholder="Acción correctiva"/><input disabled={!canEdit} type="date" value={check.dueDate} onChange={(event)=>updateCheck(index,{dueDate:event.target.value})}/><label className="auditClose"><input disabled={!canEdit||check.result!=="No cumple"} type="checkbox" checked={check.closed} onChange={(event)=>updateCheck(index,{closed:event.target.checked})}/> Corregido</label></div>)}</div>{canEdit&&<div className="taskActions"><button className="primary compact" onClick={()=>onSave(draft)}>Guardar auditoría</button></div>}</article>;
}

function KpiDashboard({ user, collaborators, records, saveRecord, onNavigate }: {
  onNavigate: (view: string) => void;
  user: Employee; collaborators: Employee[]; records: KpiRecord[];
  saveRecord: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const currentMonth = todayKey().slice(0,7);
  const [month, setMonth] = useState(currentMonth); const [branch, setBranch] = useState("Todas"); const [role, setRole] = useState("TODOS");
  const visible = records.filter((item)=>item.month===month&&(branch==="Todas"||item.branch===branch)&&(role==="TODOS"||item.role===role));
  const compliance = (item: KpiRecord) => kpiCompliance(item) ?? 0;
  const average = visible.length ? visible.reduce((sum,item)=>sum+compliance(item),0)/visible.length : 0;
  const green = visible.filter((item)=>compliance(item)>=100).length; const yellow = visible.filter((item)=>compliance(item)>=85&&compliance(item)<100).length; const red = visible.filter((item)=>compliance(item)<85).length;
  const canManage = canGovern(user)||["GERENTE_TIENDA","ADMIN_TIENDA"].includes(user.role);
  const suggestions = ["Ventas","Margen bruto","Ticket promedio","Exactitud de inventario","Diferencias de inventario","Productos agotados","Rotación de inventario","Gastos sobre ventas","Cotizaciones convertidas","Clientes nuevos","Asistencia","Tareas cumplidas","SLA cumplido","Garantías resueltas","Cuentas vencidas","Conciliación bancaria"];
  return <section className="stack kpiDashboard">
    <article className="panelCard"><div className="sectionHead"><div><h2>Tablero de cumplimiento</h2><span>Meta contra resultado real por responsable.</span></div></div><div className="reportFilters"><label>Mes<input type="month" value={month} onChange={(event)=>setMonth(event.target.value)}/></label><label>Sucursal<select value={branch} onChange={(event)=>setBranch(event.target.value)}><option>Todas</option><StoreBranchOptions user={user} corporate /></select></label><label>Puesto<select value={role} onChange={(event)=>setRole(event.target.value)}><option value="TODOS">Todos</option>{roleProfiles.map((profile)=><option key={profile.role} value={profile.role}>{roleLabel(profile.role)}</option>)}</select></label></div></article>
    <SystemKpis user={user} collaborators={collaborators} month={month} branch={branch} role={role} onNavigate={onNavigate} />
    <div className="grid"><Metric label="Promedio de metas registradas" value={visible.length ? `${average.toFixed(0)}%` : "Sin metas registradas"} icon={<BarChart3/>}/><Metric label="En meta" value={String(green)} icon={<CheckCircle2/>}/><Metric label="En atención" value={String(yellow)} icon={<Clock/>}/><Metric label="En intervención" value={String(red)} icon={<AlertTriangle/>}/></div>
    {canManage&&<form className="panelCard form" onSubmit={saveRecord}><h2>Configurar meta y capturar resultado</h2><p>Diario: la fecha elegida. Semanal: siete días desde esa fecha. Mensual: el mes completo. Una captura del mismo indicador, periodo y responsable actualiza ese resultado.</p><div className="kpiFormGrid"><label>Inicio de medición<input name="periodStart" type="date" defaultValue={todayKey()} required/></label><label>Indicador<input name="name" list="kpi-suggestions" placeholder="Nombre del KPI" required/><datalist id="kpi-suggestions">{suggestions.map((item)=><option key={item} value={item}/>)}</datalist></label><label>Área<input name="area" placeholder="Ventas, Caja, Inventario..." required/></label><label>Puesto<select name="role" required><option value="TODOS">Todo el equipo</option>{roleProfiles.map((profile)=><option key={profile.role} value={profile.role}>{roleLabel(profile.role)}</option>)}</select></label><label>Responsable<select name="employeeId"><option value="">General del puesto/sucursal</option>{collaborators.map((employee)=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label><label>Sucursal<select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select></label><label>Meta<input name="target" type="number" step="0.01" required/></label><label>Resultado real<input name="actual" type="number" step="0.01" placeholder="Resultado medido" required/></label><label>Unidad<select name="unit"><option>$</option><option>%</option><option>unidades</option><option>días</option><option>eventos</option><option>puntos</option></select></label><label>Regla<select name="direction"><option>Mayor es mejor</option><option>Menor es mejor</option></select></label><label>Frecuencia<select name="frequency"><option>Mensual</option><option>Semanal</option><option>Diario</option></select></label></div><textarea name="notes" placeholder="Fuente del dato, criterio o explicación"/><button className="primary">Guardar KPI</button></form>}
    <article className="panelCard"><div className="sectionHead"><div><h2>Matriz de KPIs</h2><span>{month} · {branch} · {role==="TODOS"?"Todos los puestos":roleLabel(role as Role)}</span></div><strong>{visible.length} indicadores</strong></div><div className="operationTable kpiTable"><div className="operationRow head"><span>Indicador</span><span>Responsable</span><span>Meta</span><span>Real</span><span>Cumplimiento</span><span>Semáforo</span></div>{visible.map((item)=>{const percent=compliance(item);return <div className="operationRow" key={item.id}><span><strong>{item.name}</strong><small>{item.area} · {item.frequency} · {item.periodStart ? `${item.periodStart} a ${item.periodEnd}` : `Registro anterior de ${item.month}: periodo no confirmado`}</small></span><span>{item.employeeId?collaborators.find((employee)=>employee.id===item.employeeId)?.name||item.employeeId:item.role==="TODOS"?item.branch:roleLabel(item.role)}</span><span>{item.unit==="$"?"$":""}{item.target.toLocaleString("es-MX")}{item.unit==="%"?"%":item.unit!=="$"?` ${item.unit}`:""}</span><span>{item.unit==="$"?"$":""}{item.actual.toLocaleString("es-MX")}{item.unit==="%"?"%":item.unit!=="$"?` ${item.unit}`:""}</span><strong>{percent.toFixed(0)}%</strong><span className={`statusPill ${percent>=100?"success":percent>=85?"warning":"danger"}`}>{percent>=100?"Correcto":percent>=85?"Atención":"Intervención"}</span></div>})}{visible.length===0&&<p className="muted">No hay indicadores capturados para estos filtros.</p>}</div></article>
  </section>;
}

function FinancialDashboard({ user, suppliers, payables, bankAccounts, bankTransactions, monthlyBudgets, addMonthlyBudget }: {
  user: Employee;
  suppliers: Supplier[];
  payables: Payable[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  monthlyBudgets: MonthlyBudget[];
  addMonthlyBudget: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  const today = todayKey();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [branch, setBranch] = useState("Todas");
  const inBranch = (itemBranch: string) => branch === "Todas" || itemBranch === branch;
  const movements = bankTransactions.filter((item) => item.date.startsWith(month) && inBranch(item.branch));
  const visiblePayables = payables.filter((item) => inBranch(item.branch));
  const deposits = movements.filter((item) => item.type === "Deposito").reduce((sum, item) => sum + item.amount, 0);
  const payments = movements.filter((item) => item.type === "Pago a proveedor").reduce((sum, item) => sum + item.amount, 0);
  const expenses = movements.filter((item) => item.type === "Gasto operativo").reduce((sum, item) => sum + item.amount, 0);
  const netFlow = deposits - payments - expenses;
  const outstanding = visiblePayables.reduce((sum, item) => sum + Math.max(0, item.amount - item.paidAmount), 0);
  const overdue = visiblePayables.filter((item) => item.status !== "Pagada" && item.dueDate < today);
  const deductible = movements.filter((item) => item.deductible).reduce((sum, item) => sum + item.amount, 0);
  const noInvoice = movements.filter((item) => !item.hasInvoice && item.type !== "Deposito").reduce((sum, item) => sum + item.amount, 0);
  const selectedBudgets = monthlyBudgets.filter((item) => item.month === month && inBranch(item.branch));
  const budgetRows = Array.from(new Set([...selectedBudgets.map((item)=>item.category), ...movements.filter((item)=>item.type!=="Deposito" && item.type!=="Transferencia").map((item)=>item.category||"Sin clasificar")])).map((category) => {
    const budget = selectedBudgets.filter((item)=>item.category===category).reduce((sum,item)=>sum+item.amount,0);
    const actual = movements.filter((item)=>item.type!=="Deposito" && item.type!=="Transferencia" && (item.category||"Sin clasificar")===category).reduce((sum,item)=>sum+item.amount,0);
    return { category, budget, actual, variance: budget-actual, percentage: budget ? (actual/budget)*100 : actual ? 100 : 0 };
  });
  const totalBudget = selectedBudgets.reduce((sum,item)=>sum+item.amount,0);
  const accountBalance = (account: BankAccount) => account.openingBalance + bankTransactions.reduce((sum, item) => {
    if (!inBranch(item.branch)) return sum;
    if (item.type === "Deposito" && item.bankAccountId === account.id) return sum + item.amount;
    if (item.type === "Transferencia" && item.destinationBankAccountId === account.id) return sum + item.amount;
    if (item.bankAccountId === account.id && item.type !== "Deposito") return sum - item.amount;
    return sum;
  }, 0);
  const bankBalance = bankAccounts.filter((item) => inBranch(item.branch)).reduce((sum, item) => sum + accountBalance(item), 0);
  const aging = [
    { label: "Por vencer o vence hoy", min: -99999, max: 0 },
    { label: "Vencido 1-30 días", min: 1, max: 30 },
    { label: "Vencido 31-60 días", min: 31, max: 60 },
    { label: "Vencido 61-90 días", min: 61, max: 90 },
    { label: "Vencido más de 90 días", min: 91, max: 99999 },
  ].map((bucket) => ({ ...bucket, total: visiblePayables.filter((item) => {
    if (item.status === "Pagada") return false;
    const days = Math.floor((new Date(`${today}T12:00:00`).getTime() - new Date(`${item.dueDate}T12:00:00`).getTime()) / 86400000);
    return days >= bucket.min && days <= bucket.max;
  }).reduce((sum, item) => sum + Math.max(0, item.amount - item.paidAmount), 0) }));
  const projectionStart = new Date(`${today}T12:00:00`);
  const projection = Array.from({ length: 13 }, (_, index) => {
    const start = new Date(projectionStart); start.setDate(start.getDate() + index * 7);
    const end = new Date(start); end.setDate(end.getDate() + 6);
    const startKey = start.toISOString().slice(0, 10); const endKey = end.toISOString().slice(0, 10);
    const due = visiblePayables.filter((item) => item.status !== "Pagada" && item.dueDate >= startKey && item.dueDate <= endKey)
      .reduce((sum, item) => sum + Math.max(0, item.amount - item.paidAmount), 0);
    return { label: `Semana ${index + 1}`, range: `${startKey} a ${endKey}`, due };
  });
  return <section className="stack">
    <article className="panelCard noPrint">
      <div className="sectionHead"><div><h2>Vista de dirección</h2><span>Información registrada en bancos, gastos y cuentas por pagar.</span></div><strong>{user.name}</strong></div>
      <div className="reportFilters">
        <label>Mes<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        <label>Sucursal<select value={branch} onChange={(event) => setBranch(event.target.value)}><option>Todas</option><StoreBranchOptions user={user} corporate /></select></label>
      </div>
    </article>
    {(canGovern(user) || ["GERENTE_TIENDA","ADMIN_TIENDA"].includes(user.role)) && <form className="panelCard form" onSubmit={addMonthlyBudget}>
      <div className="sectionHead"><div><h2>Definir presupuesto mensual</h2><span>Si la categoría ya existe para el mes y sucursal, se actualizará.</span></div></div>
      <div className="budgetFormGrid"><input name="month" type="month" defaultValue={month} required/><select name="category" required><option value="">Categoría</option><option>Compra de mercancía</option><option>Pago a proveedores</option><option>Nómina</option><option>Renta</option><option>Servicios</option><option>Impuestos</option><option>Mantenimiento</option><option>Publicidad</option><option>Flete</option><option>Viáticos</option><option>Comisiones bancarias</option><option>Otros gastos</option></select><input name="amount" type="number" min="0" step="0.01" placeholder="Presupuesto" required/><select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select><button className="primary">Guardar presupuesto</button></div>
    </form>}
    <div className="grid">
      <Metric label="Saldo en bancos" value={`$${bankBalance.toLocaleString("es-MX")}`} icon={<WalletCards />} />
      <Metric label="Flujo neto del mes" value={`$${netFlow.toLocaleString("es-MX")}`} icon={<BarChart3 />} />
      <Metric label="Cuentas por pagar" value={`$${outstanding.toLocaleString("es-MX")}`} icon={<BriefcaseBusiness />} />
      <Metric label="Saldo vencido" value={`$${overdue.reduce((sum,item)=>sum+Math.max(0,item.amount-item.paidAmount),0).toLocaleString("es-MX")}`} icon={<AlertTriangle />} />
      <Metric label="Gasto deducible" value={`$${deductible.toLocaleString("es-MX")}`} icon={<FileCheck2 />} />
      <Metric label="Egresos sin factura" value={`$${noInvoice.toLocaleString("es-MX")}`} icon={<FileText />} />
    </div>
    <section className="grid two">
      <article className="panelCard"><h2>Flujo del mes</h2><div className="taskList">
        <div className="taskRow"><span>Depósitos</span><strong className="ok">+${deposits.toLocaleString("es-MX")}</strong></div>
        <div className="taskRow"><span>Pagos a proveedores</span><strong>-${payments.toLocaleString("es-MX")}</strong></div>
        <div className="taskRow"><span>Gastos operativos</span><strong>-${expenses.toLocaleString("es-MX")}</strong></div>
        <div className="taskRow"><span>Resultado neto</span><strong className={netFlow < 0 ? "danger" : "ok"}>${netFlow.toLocaleString("es-MX")}</strong></div>
      </div></article>
      <article className="panelCard"><h2>Antigüedad de saldos</h2><div className="taskList">{aging.map((item)=><div className="taskRow" key={item.label}><span>{item.label}</span><strong>${item.total.toLocaleString("es-MX")}</strong></div>)}</div></article>
    </section>
    <article className="panelCard"><div className="sectionHead"><div><h2>Presupuesto contra gasto real</h2><span>{month} · {branch}</span></div><strong>Presupuesto ${totalBudget.toLocaleString("es-MX")}</strong></div><div className="operationTable budgetTable"><div className="operationRow head"><span>Categoría</span><span>Presupuesto</span><span>Real</span><span>Disponible</span><span>Uso</span></div>{budgetRows.map((item)=><div className="operationRow" key={item.category}><strong>{item.category}</strong><span>${item.budget.toLocaleString("es-MX")}</span><span>${item.actual.toLocaleString("es-MX")}</span><span className={item.variance<0?"danger":"ok"}>${item.variance.toLocaleString("es-MX")}</span><span className={item.percentage>100?"danger":item.percentage>=85?"warn":"ok"}>{item.percentage.toFixed(0)}%</span></div>)}{budgetRows.length===0&&<p className="muted">Aún no hay presupuesto ni gastos clasificados para este periodo.</p>}</div></article>
    <section className="grid two">
      <article className="panelCard"><h2>Saldos por banco</h2><div className="taskList">{bankAccounts.filter((item)=>inBranch(item.branch)).map((item)=><div className="taskRow" key={item.id}><span>{item.bank}<small>{item.accountName} · termina {item.lastFour}</small></span><strong>${accountBalance(item).toLocaleString("es-MX")}</strong></div>)}{bankAccounts.filter((item)=>inBranch(item.branch)).length===0&&<p className="muted">Primero registra las cuentas en Bancos.</p>}</div></article>
      <article className="panelCard"><h2>Alertas de pago</h2><div className="taskList">{overdue.slice(0,8).map((item)=><div className="taskRow" key={item.id}><span>{suppliers.find((supplier)=>supplier.id===item.supplierId)?.name||"Proveedor"}<small>{item.invoice} · venció {item.dueDate}</small></span><strong className="danger">${Math.max(0,item.amount-item.paidAmount).toLocaleString("es-MX")}</strong></div>)}{overdue.length===0&&<p className="muted">Sin facturas vencidas.</p>}</div></article>
    </section>
    <article className="panelCard"><div className="sectionHead"><div><h2>Compromisos de efectivo · 13 semanas</h2><span>Proyección basada en las fechas de vencimiento capturadas.</span></div><strong>Total ${projection.reduce((sum,item)=>sum+item.due,0).toLocaleString("es-MX")}</strong></div><div className="taskList">{projection.map((item)=><div className="taskRow" key={item.label}><span>{item.label}<small>{item.range}</small></span><strong>${item.due.toLocaleString("es-MX")}</strong></div>)}</div></article>
  </section>;
}

function FinanceView({ user, suppliers, payables, addSupplier, addPayable, requestPayablePayment, bankAccounts, bankTransactions, addBankAccount, addBankTransaction, importBankTransactions, toggleBankReconciliation }: {
  user: Employee;
  suppliers: Supplier[];
  payables: Payable[];
  addSupplier: (event: React.FormEvent<HTMLFormElement>) => void;
  addPayable: (event: React.FormEvent<HTMLFormElement>) => void;
  requestPayablePayment: (event: React.FormEvent<HTMLFormElement>) => void;
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  addBankAccount: (event: React.FormEvent<HTMLFormElement>) => void;
  addBankTransaction: (event: React.FormEvent<HTMLFormElement>) => void;
  importBankTransactions: (file: File) => Promise<void>;
  toggleBankReconciliation: (transactionId: string) => void;
}) {
  const canManage = canGovern(user) || ["GERENTE_TIENDA", "ADMIN_TIENDA"].includes(user.role);
  const today = todayKey();
  const [statementAccount, setStatementAccount] = useState("Todas");
  const [statementStatus, setStatementStatus] = useState("Todos");
  const open = payables.filter((item) => item.status !== "Pagada");
  const outstanding = open.reduce((sum, item) => sum + item.amount - item.paidAmount, 0);
  const overdue = open.filter((item) => item.dueDate < today && item.status !== "Pago pendiente");
  const dueSoon = open.filter((item) => {
    const days = (new Date(item.dueDate).getTime() - new Date(today).getTime()) / 86400000;
    return days >= 0 && days <= 7;
  });
  const totalDeposits = bankTransactions.filter((item) => item.type === "Deposito").reduce((sum, item) => sum + item.amount, 0);
  const operatingExpenses = bankTransactions.filter((item) => item.type === "Gasto operativo").reduce((sum, item) => sum + item.amount, 0);
  const deductibleExpenses = bankTransactions.filter((item) => item.deductible).reduce((sum, item) => sum + item.amount, 0);
  const withoutInvoice = bankTransactions.filter((item) => !item.hasInvoice && ["Gasto operativo","Pago a proveedor"].includes(item.type)).reduce((sum, item) => sum + item.amount, 0);
  const visibleTransactions = bankTransactions.filter((item) =>
    (statementAccount === "Todas" || item.bankAccountId === statementAccount || item.destinationBankAccountId === statementAccount) &&
    (statementStatus === "Todos" || (statementStatus === "Conciliados" ? item.reconciled : !item.reconciled))
  );
  const pendingReconciliation = bankTransactions.filter((item) => !item.reconciled).reduce((sum, item) => sum + item.amount, 0);
  const exportStatement = () => {
    const header = ["fecha","tipo","banco","monto","categoria","proveedor_contraparte","factura","tiene_factura","deducible","referencia","conciliado","sucursal"];
    const rows = visibleTransactions.map((item) => [item.date,item.type,bankAccounts.find((bank)=>bank.id===item.bankAccountId)?.bank||"",item.amount,item.category||"Sin clasificar",item.counterparty,item.invoice,item.hasInvoice?"Si":"No",item.deductible?"Si":"No",item.reference,item.reconciled?"Si":"No",item.branch]);
    const csv = [header,...rows].map((row)=>row.map((value)=>`"${String(value).replace(/"/g,'""')}"`).join(",")).join("\n");
    const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`],{type:"text/csv;charset=utf-8"})); link.download = `estado-cuenta-${today}.csv`; link.click(); URL.revokeObjectURL(link.href);
  };
  const balanceFor = (accountId: string) => {
    const account = bankAccounts.find((item) => item.id === accountId);
    return (account?.openingBalance || 0) + bankTransactions.reduce((sum, item) => {
      if (item.type === "Deposito" && item.bankAccountId === accountId) return sum + item.amount;
      if (item.type === "Transferencia" && item.destinationBankAccountId === accountId) return sum + item.amount;
      if (item.bankAccountId === accountId && item.type !== "Deposito") return sum - item.amount;
      return sum;
    }, 0);
  };
  return <section className="stack">
    <div className="grid">
      <Metric label="Saldo por pagar" value={`$${outstanding.toLocaleString("es-MX")}`} icon={<WalletCards />} />
      <Metric label="Facturas abiertas" value={String(open.length)} icon={<FileText />} />
      <Metric label="Vencidas" value={String(overdue.length)} icon={<AlertTriangle />} />
      <Metric label="Vencen en 7 dias" value={String(dueSoon.length)} icon={<CalendarCheck />} />
    </div>
    <div className="grid">
      <Metric label="Depositos registrados" value={`$${totalDeposits.toLocaleString("es-MX")}`} icon={<WalletCards />} />
      <Metric label="Gasto operativo" value={`$${operatingExpenses.toLocaleString("es-MX")}`} icon={<BriefcaseBusiness />} />
      <Metric label="Deducible" value={`$${deductibleExpenses.toLocaleString("es-MX")}`} icon={<FileCheck2 />} />
      <Metric label="Sin factura" value={`$${withoutInvoice.toLocaleString("es-MX")}`} icon={<AlertTriangle />} />
      <Metric label="Pendiente de conciliar" value={`$${pendingReconciliation.toLocaleString("es-MX")}`} icon={<FileCheck2 />} />
    </div>
    {canManage && <section className="grid two" id="bancos">
      <form className="panelCard form" onSubmit={addSupplier}>
        <h2>Alta de proveedor</h2>
        <input name="name" placeholder="Razon social o nombre" required />
        <div className="moneyInputs"><input name="taxId" placeholder="RFC" /><input name="contact" placeholder="Contacto" /></div>
        <div className="moneyInputs"><input name="phone" placeholder="Telefono" /><input name="paymentTermsDays" type="number" min="0" defaultValue="0" placeholder="Dias de credito" /></div>
        <select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select>
        <button className="primary">Guardar proveedor</button>
      </form>
      <form className="panelCard form" onSubmit={addPayable}>
        <h2>Registrar cuenta por pagar</h2>
        <select name="supplierId" required><option value="">Selecciona proveedor</option>{suppliers.filter((s) => s.status === "Activo").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <div className="moneyInputs"><input name="invoice" placeholder="Factura / folio" required /><input name="amount" type="number" min="0.01" step="0.01" placeholder="Importe" required /></div>
        <input name="concept" placeholder="Concepto" required />
        <div className="moneyInputs"><label>Emision<input name="issueDate" type="date" defaultValue={today} required /></label><label>Dias de credito<input name="creditDays" type="number" min="0" defaultValue="30" required /></label></div>
        <label>Vencimiento manual (opcional)<input name="dueDate" type="date" /></label>
        <div className="checkRow"><label><input name="hasInvoice" type="checkbox" defaultChecked /> Tiene factura</label><label><input name="deductible" type="checkbox" /> Es deducible</label></div>
        <select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select>
        <textarea name="notes" placeholder="Orden de compra, recepcion o aclaraciones" />
        <button className="primary">Registrar obligación</button>
      </form>
    </section>}
    {canManage && <form className="panelCard form" onSubmit={requestPayablePayment}>
      <h2>Solicitar pago desde caja</h2>
      <div className="financePaymentGrid">
        <select name="payableId" required><option value="">Cuenta por pagar</option>{open.filter((p) => p.status !== "Pago pendiente").map((p) => <option key={p.id} value={p.id}>{suppliers.find((s) => s.id === p.supplierId)?.name} · {p.invoice} · ${Math.max(0,p.amount-p.paidAmount).toLocaleString("es-MX")}</option>)}</select>
        <input name="amount" type="number" min="0.01" step="0.01" placeholder="Monto" required />
        <select name="paymentMethod"><option>Transferencia</option><option>Efectivo</option><option>Tarjeta</option></select>
        <select name="bankAccountId" required><option value="">Banco de origen</option>{bankAccounts.filter((b) => b.status === "Activa").map((b) => <option key={b.id} value={b.id}>{b.bank} · {b.lastFour}</option>)}</select>
        <input name="folio" placeholder="Folio de autorización" required />
      </div>
      <textarea name="note" placeholder="Motivo y observaciones del pago" required />
      <button className="primary">Enviar a autorización de caja</button>
    </form>}
    <section className="grid two">
      <article className="panelCard"><h2>Proveedores</h2><div className="taskList">{suppliers.length === 0 && <p className="muted">Sin proveedores registrados.</p>}{suppliers.map((s) => <div className="taskRow" key={s.id}><span>{s.name}<small>{s.taxId || "Sin RFC"} · {s.paymentTermsDays} dias de credito · {s.branch}</small></span><strong>{s.status}</strong></div>)}</div></article>
      <article className="panelCard"><h2>Cuentas por pagar</h2><div className="taskList">{payables.length === 0 && <p className="muted">Sin cuentas por pagar.</p>}{payables.map((p) => <div className="taskRow" key={p.id}><span>{suppliers.find((s) => s.id === p.supplierId)?.name || "Proveedor"}<small>{p.invoice} · vence {p.dueDate} · pagado ${p.paidAmount.toLocaleString("es-MX")}</small></span><span><strong>${(p.amount-p.paidAmount).toLocaleString("es-MX")}</strong><small className={p.status === "Pagada" ? "ok" : p.dueDate < today ? "danger" : "warn"}>{p.status}</small></span></div>)}</div></article>
    </section>
    {canManage && <section className="grid two">
      <form className="panelCard form" onSubmit={addBankAccount}>
        <h2>Cuenta bancaria</h2>
        <div className="moneyInputs"><input name="bank" placeholder="Banco" required /><input name="accountName" placeholder="Nombre de la cuenta" required /></div>
        <div className="moneyInputs"><input name="lastFour" maxLength={4} placeholder="Ultimos 4 digitos" required /><input name="openingBalance" type="number" step="0.01" defaultValue="0" placeholder="Saldo inicial" required /></div>
        <select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select>
        <button className="primary">Guardar cuenta</button>
      </form>
      <form className="panelCard form" onSubmit={addBankTransaction}>
        <h2>Deposito o gasto bancario</h2>
        <div className="moneyInputs"><label>Fecha<input name="date" type="date" defaultValue={today} required /></label><select name="type"><option>Deposito</option><option>Gasto operativo</option><option>Transferencia</option></select></div>
        <select name="bankAccountId" required><option value="">Banco origen o receptor</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bank} · {b.lastFour}</option>)}</select>
        <select name="destinationBankAccountId"><option value="">Banco destino, sólo transferencias</option>{bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bank} · {b.lastFour}</option>)}</select>
        <div className="moneyInputs"><input name="amount" type="number" min="0.01" step="0.01" placeholder="Monto" required /><input name="reference" placeholder="Referencia bancaria" required /></div>
        <input name="counterparty" placeholder="Depositante, beneficiario o comercio" required />
        <input name="concept" placeholder="Concepto" required />
        <select name="category" required><option value="">Categoría contable</option><option>Compra de mercancía</option><option>Pago a proveedores</option><option>Nómina</option><option>Renta</option><option>Servicios</option><option>Impuestos</option><option>Mantenimiento</option><option>Publicidad</option><option>Flete</option><option>Viáticos</option><option>Comisiones bancarias</option><option>Otros gastos</option><option>Ingreso por venta</option><option>Aportación de capital</option></select>
        <input name="invoice" placeholder="Factura, si existe" />
        <select name="supplierId"><option value="">Sin proveedor relacionado</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <div className="checkRow"><label><input name="hasInvoice" type="checkbox" /> Tiene factura</label><label><input name="deductible" type="checkbox" /> Es deducible</label></div>
        <select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select>
        <button className="primary">Registrar movimiento</button>
      </form>
    </section>}
    {canManage && <article className="panelCard form">
      <h2>Carga masiva de movimientos</h2>
      <p className="muted">CSV: fecha,tipo,banco,monto,proveedor,factura,concepto,categoria,tiene_factura,deducible,referencia,conciliado,sucursal</p>
      <input type="file" accept=".csv,text/csv" onChange={(event) => { const file=event.target.files?.[0]; if(file) void importBankTransactions(file); }} />
    </article>}
    <section className="grid two">
      <article className="panelCard"><h2>Saldos bancarios</h2><div className="taskList">{bankAccounts.length===0&&<p className="muted">Sin cuentas bancarias.</p>}{bankAccounts.map((b)=><div className="taskRow" key={b.id}><span>{b.bank}<small>{b.accountName} · termina {b.lastFour} · {b.branch}</small></span><strong>${balanceFor(b.id).toLocaleString("es-MX")}</strong></div>)}</div></article>
      <article className="panelCard"><div className="sectionHead"><div><h2>Estado de cuenta</h2><span>Con conciliación bancaria</span></div><button type="button" className="ghost compact" onClick={exportStatement}>Exportar CSV</button></div><div className="statementFilters"><select value={statementAccount} onChange={(event)=>setStatementAccount(event.target.value)}><option>Todas</option>{bankAccounts.map((bank)=><option key={bank.id} value={bank.id}>{bank.bank} · {bank.lastFour}</option>)}</select><select value={statementStatus} onChange={(event)=>setStatementStatus(event.target.value)}><option>Todos</option><option>Conciliados</option><option>Pendientes</option></select></div><div className="taskList">{visibleTransactions.length===0&&<p className="muted">Sin movimientos con estos filtros.</p>}{visibleTransactions.map((t)=><div className="taskRow reconciliationRow" key={t.id}><span>{t.type} · {t.counterparty}<small>{t.date} · {bankAccounts.find((b)=>b.id===t.bankAccountId)?.bank || "Banco"} · {t.category||"Sin clasificar"} · {t.invoice||"Sin factura"} · {t.deductible?"Deducible":"No deducible"}</small></span><span><strong className={t.type==="Deposito"?"ok":""}>{t.type==="Deposito"?"+":"-"}${t.amount.toLocaleString("es-MX")}</strong>{canManage&&<button type="button" className={`ghost compact ${t.reconciled?"":"danger"}`} onClick={()=>toggleBankReconciliation(t.id)}>{t.reconciled?"Conciliado":"Conciliar"}</button>}</span></div>)}</div></article>
    </section>
  </section>;
}

function CashView({
  user,
  cashSessions,
  addCashOpening,
  addCashIncident,
  cashIncidents,
  addCashCut,
  cashCuts,
  reviewCashCut,
  reviewCashIncident,
  collaborators,
}: {
  user: Employee;
  cashSessions: CashSession[];
  addCashOpening: (event: React.FormEvent<HTMLFormElement>) => void;
  addCashIncident: (event: React.FormEvent<HTMLFormElement>) => void;
  cashIncidents: CashIncident[];
  addCashCut: (event: React.FormEvent<HTMLFormElement>) => void;
  cashCuts: CashCut[];
  reviewCashCut: (id: string, status: "Aprobado" | "Rechazado") => void;
  reviewCashIncident: (id: string, status: "Aprobado" | "Rechazado") => void;
  collaborators: Employee[];
}) {
  const todayCuts = cashCuts.filter((cut) => cut.date === todayKey());
  const totalSales = todayCuts.reduce((sum, cut) => sum + cut.erpSales, 0);
  const totalDifference = todayCuts.reduce((sum, cut) => sum + cut.difference, 0);
  const canReview = canGovern(user) || ["GERENTE_TIENDA", "ADMIN_TIENDA"].includes(user.role);
  return (
    <section className="stack">
      <div className="grid">
        <Metric label="Ventas ERP hoy" value={`$${totalSales.toLocaleString("es-MX")}`} icon={<WalletCards />} />
        <Metric label="Cortes capturados" value={String(todayCuts.length)} icon={<FileCheck2 />} />
        <Metric label="Diferencia total" value={`$${totalDifference.toLocaleString("es-MX")}`} icon={<AlertTriangle />} />
        <Metric label="Cortes correctos" value={String(todayCuts.filter((cut) => cut.matches).length)} icon={<CheckCircle2 />} />
      </div>

      <section className="grid two">
        <form className="panelCard form" onSubmit={addCashOpening}>
          <div className="sectionHead">
            <div>
              <h2>1. Apertura de caja</h2>
              <span>El fondo debe contarse y registrarse antes de la primera venta.</span>
            </div>
            <WalletCards className="greenIcon" />
          </div>
          <div className="moneyInputs">
            <label>Fecha<input name="date" type="date" defaultValue={todayKey()} required /></label>
            <label>Sucursal<select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select></label>
          </div>
          <label>Fondo inicial contado<input name="openingFund" type="number" min="0" step="0.01" required /></label>
          <textarea name="notes" placeholder="Billetes, monedas, folio de entrega y observaciones" required />
          <button className="primary">Abrir caja</button>
        </form>
        <article className="panelCard">
          <h2>Sesiones de caja</h2>
          <p className="muted">Una caja debe pasar por Abierta → Cerrada → Aprobada.</p>
          <div className="taskList">
            {cashSessions.length === 0 && <p className="muted">No hay sesiones registradas.</p>}
            {cashSessions.map((session) => (
              <div className="taskRow" key={session.id}>
                <span>{session.branch}<small>{session.date} · Fondo ${session.openingFund.toLocaleString("es-MX")} · {collaborators.find((e) => e.id === session.openedById)?.name}</small></span>
                <strong className={session.status === "Aprobada" ? "ok" : session.status === "Cerrada" ? "warn" : ""}>{session.status}</strong>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="grid two">
        <form className="panelCard form" onSubmit={addCashIncident}>
          <div className="sectionHead"><div><h2>2. Agregar dinero a la caja</h2><span>Ingreso extraordinario distinto del fondo inicial y de las ventas.</span></div><WalletCards className="greenIcon" /></div>
          <input type="hidden" name="type" value="Ingreso adicional de efectivo" />
          <input type="hidden" name="paymentMethod" value="Efectivo" />
          <input type="hidden" name="recipient" value="Caja" />
          <label>Fecha y hora oficial de registro<input value={oaxacaNow()} readOnly /></label>
          <label>Monto agregado<input name="amount" type="number" min="0.01" step="0.01" required /></label>
          <input name="purpose" placeholder="Origen del dinero: cambio, fondo extraordinario, devolución..." required />
          <input name="folio" placeholder="Folio de autorización o referencia" required />
          <textarea name="note" placeholder="Quién entrega, quién recibe, denominaciones y motivo" required />
          <button className="primary">Registrar ingreso a caja</button>
          <p className="muted">Zona horaria: Oaxaca de Juárez, México. Este monto se suma automáticamente al efectivo esperado del corte.</p>
        </form>
        <article className="panelCard"><h2>Ingresos adicionales de hoy</h2><div className="taskList">{cashIncidents.filter((item)=>item.type==="Ingreso adicional de efectivo"&&item.date===oaxacaDateKey()).map((item)=><div className="taskRow" key={item.id}><span>{item.purpose}<small>{new Date(item.createdAt).toLocaleString("es-MX",{timeZone:"America/Mexico_City"})} · {item.folio}</small></span><strong className="ok">+${item.amount.toLocaleString("es-MX")}</strong></div>)}{cashIncidents.filter((item)=>item.type==="Ingreso adicional de efectivo"&&item.date===oaxacaDateKey()).length===0&&<p className="muted">Sin ingresos adicionales hoy.</p>}</div></article>
      </section>

      <section className="grid two">
        <form className="panelCard form" onSubmit={addCashCut}>
          <div className="sectionHead">
            <div>
              <h2>3. Corte y conciliacion</h2>
              <span>Fondo inicial + efectivo de ventas - salidas documentadas</span>
            </div>
          </div>
          <div className="moneyInputs">
            <label>
              Fecha
              <input name="date" type="date" defaultValue={todayKey()} required />
            </label>
            <label>
              Sucursal
              <select name="branch" defaultValue={user.branch}>
                <option>Matriz</option>
                <option>Sucursal Centro</option>
                <option>Corporativo</option>
              </select>
            </label>
          </div>
          <div className="cashGrid">
            <label>
              Ventas segun ERP
              <input name="erpSales" type="number" min="0" step="0.01" required />
            </label>
            <label>
              Cobros con tarjeta
              <input name="cardTotal" type="number" min="0" step="0.01" defaultValue="0" required />
            </label>
            <label>
              Cobros por transferencia
              <input name="transferTotal" type="number" min="0" step="0.01" defaultValue="0" required />
            </label>
            <label>
              Retiros de efectivo
              <input name="withdrawals" type="number" min="0" step="0.01" defaultValue="0" required />
            </label>
            <label>
              Pagos a proveedores
              <input name="providerPayments" type="number" min="0" step="0.01" defaultValue="0" required />
            </label>
            <label>
              Gastos operativos
              <input name="operationalExpenses" type="number" min="0" step="0.01" defaultValue="0" required />
            </label>
            <label>
              Efectivo contado
              <input name="cashCounted" type="number" min="0" step="0.01" required />
            </label>
            <label>
              Incidencia
              <select name="incident">
                <option>No</option>
                <option>Si</option>
              </select>
            </label>
          </div>
          <textarea name="notes" placeholder="Folio de corte, quien revisa, billetes, motivo de diferencia o comentario" />
          <button className="primary">Guardar corte</button>
          <p className="muted">El sistema calcula si coincide. Si hay diferencia, se considera incidencia de caja.</p>
        </form>

        <form className="panelCard form" onSubmit={addCashIncident}>
          <h2>2. Movimientos durante el dia</h2>
          <select name="type">
            <option>Diferencia de caja</option>
            <option>Retiro preventivo caja mayor a $10,000</option>
            <option>Pago a proveedor</option>
            <option>Gasto operativo</option>
            <option>Cobro con tarjeta</option>
            <option>Cobro por transferencia</option>
            <option>Correccion de ticket</option>
          </select>
          <div className="moneyInputs">
            <label>
              Monto
              <input name="amount" type="number" min="0" step="0.01" required />
            </label>
            <label>
              Metodo
              <select name="paymentMethod">
                <option>Efectivo</option>
                <option>Tarjeta</option>
                <option>Transferencia</option>
                <option>Mixto</option>
              </select>
            </label>
          </div>
          <input name="recipient" placeholder="A quien se pago, retiro o cobro" />
          <input name="purpose" placeholder="Para que / concepto" />
          <input name="folio" placeholder="Folio de ticket, factura o autorizacion" required />
          <textarea name="note" placeholder="Motivo, folio, responsable y accion tomada" required />
          <button className="primary">Guardar movimiento</button>
          <p className="muted">Responsable: {user.name}. Las fallas se escalan al gerente general.</p>
        </form>
      </section>

      <section className="grid two">
        <article className="panelCard">
          <h2>Cortes guardados</h2>
          <div className="cashTable">
            <div className="cashRow head">
              <span>Fecha</span>
              <span>Sucursal</span>
              <span>ERP</span>
              <span>Efectivo esperado</span>
              <span>Contado</span>
              <span>Diferencia</span>
              <span>Estado</span>
              <span>Revision</span>
            </div>
            {cashCuts.map((cut) => (
              <div className="cashRow" key={cut.id}>
                <span>{cut.date}</span>
                <span>{cut.branch}</span>
                <strong>${cut.erpSales.toLocaleString("es-MX")}</strong>
                <span>${cut.expectedCash.toLocaleString("es-MX")}</span>
                <span>${cut.cashCounted.toLocaleString("es-MX")}</span>
                <strong className={cut.matches ? "ok" : "danger"}>${cut.difference.toLocaleString("es-MX")}</strong>
                <span className={cut.status === "Aprobado" ? "ok" : cut.status === "Rechazado" ? "danger" : "warn"}>{cut.status || "Pendiente"}</span>
                <span className="cashActions">
                  {canReview && (cut.status || "Pendiente") === "Pendiente" ? <>
                    <button className="ghost" onClick={() => reviewCashCut(cut.id, "Aprobado")}>Aprobar</button>
                    <button className="ghost danger" onClick={() => reviewCashCut(cut.id, "Rechazado")}>Rechazar</button>
                  </> : "--"}
                </span>
              </div>
            ))}
          </div>
        </article>

        <article className="panelCard">
          <h2>Bitacora de movimientos</h2>
          <div className="taskList">
            {cashIncidents.map((item) => (
              <div className="taskRow" key={item.id}>
                <span>
                  {item.type}
                  <small>
                    {item.folio || "Sin folio"} · {item.paymentMethod || "Sin metodo"} · {item.recipient || "Sin destinatario"} ·{" "}
                    {collaborators.find((employee) => employee.id === item.ownerId)?.name ?? "Sin responsable"}
                  </small>
                </span>
                <span>
                  <strong>${item.amount.toLocaleString("es-MX")}</strong>
                  <small className={item.status === "Aprobado" ? "ok" : item.status === "Rechazado" ? "danger" : "warn"}>{item.status || "Pendiente"}</small>
                  {canReview && (item.status || "Pendiente") === "Pendiente" && <span className="cashActions">
                    <button className="ghost" onClick={() => reviewCashIncident(item.id, "Aprobado")}>Aprobar</button>
                    <button className="ghost danger" onClick={() => reviewCashIncident(item.id, "Rechazado")}>Rechazar</button>
                  </span>}
                </span>
              </div>
            ))}
          </div>
        </article>
      </section>
    </section>
  );
}

export function RequestsView({
  reports = false,
  user,
  collaborators,
  internalRequests,
  addInternalRequest,
  setInternalRequests,
}: {
  reports?: boolean;
  user: Employee;
  collaborators: Employee[];
  internalRequests: InternalRequest[];
  addInternalRequest: (event: React.FormEvent<HTMLFormElement>) => Promise<InternalRequest|undefined>;
  setInternalRequests: (value: InternalRequest[]) => void;
}) {
  const recipients = reports?collaborators.filter(isReportDirector):collaborators;
  const [sending,setSending]=useState(false);const submissionLock=useRef(false);
  const [deliveryMessage,setDeliveryMessage]=useState("");const [deliveryError,setDeliveryError]=useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("Todos");
  const [statusFilter, setStatusFilter] = useState("Todas");
  const visibleRequests = requestsInSection(internalRequests, user, reports);
  const updateRequest = (id: string, patch: Partial<InternalRequest>) => {
    const target = visibleRequests.find((request) => request.id === id);
    if (!target || !(target.type==="Reporte"?isReportDirector(user):target.recipientId === user.id || (canManageStore(user) && (canGovern(user) || target.branch === user.branch) && target.confidentiality !== "Confidencial"))) return;
    setInternalRequests(internalRequests.map((request) => (request.id === id ? { ...request, ...patch } : request)));
  };
  const filteredRequests = visibleRequests
    .filter((request) => (!dateFrom || request.date >= dateFrom) && (!dateTo || request.date <= dateTo))
    .filter((request) => employeeFilter === "Todos" || request.requestedById === employeeFilter || request.recipientId === employeeFilter)
    .filter((request) => statusFilter === "Todas" || request.status === statusFilter)
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section className="grid two">
      {!reports && <StaffPermissions user={user} collaborators={collaborators} onNavigate={view=>window.dispatchEvent(new CustomEvent("staff-navigate",{detail:view}))}/>}
      <form className="panelCard form" onSubmit={async event=>{event.preventDefault();if(submissionLock.current)return;submissionLock.current=true;setSending(true);setDeliveryMessage('Enviando y confirmando recepción en el servidor…');setDeliveryError(false);try{const received=await addInternalRequest(event);if(received)setDeliveryMessage(`Recibida en el servidor para ${received.type==='Reporte'?'001, 002 y 003':collaborators.find(p=>p.id===received.recipientId)?.name??received.recipientId}. Folio: ${received.id}`);}catch(e){setDeliveryError(true);setDeliveryMessage((e as Error).message);}finally{submissionLock.current=false;setSending(false);}}}>
        <div className="sectionHead">
          <div>
            <h2>{reports ? "Nuevo reporte interno" : "Nueva solicitud"}</h2>
            <span>{reports ? "Registrar incidencias, resultados y reportes operativos." : "Solicitudes, quejas y peticiones de apoyo."}</span>
          </div>
          <MessageSquare className="greenIcon" />
        </div>
        <div className="moneyInputs">
          <label>
            Tipo
            {reports ? <><input type="hidden" name="type" value="Reporte" /><span>Reporte interno</span></> : <select name="type"><option>Solicitud</option><option>Queja</option><option>Peticion</option></select>}
          </label>
          <label>
            Prioridad
            <select name="priority">
              <option>Media</option>
              <option>Baja</option>
              <option>Alta</option>
              <option>Critica</option>
            </select>
          </label>
        </div>
        <select name="recipientId" required defaultValue="003">
          <option value="">Selecciona al responsable de atenderla</option>
          {recipients.map((recipient) => (
            <option key={recipient.id} value={recipient.id}>
              {recipient.name} - {recipient.roleLabel}
            </option>
          ))}
        </select>
        <input name="title" placeholder="Asunto" maxLength={300} required />
        <textarea name="message" placeholder="Explica que necesitas, que falta, que ocurrio o que debe revisarse" maxLength={10000} required />
        <select name="confidentiality">
          <option>Normal</option>
          <option>Confidencial</option>
        </select>
        <button className="primary" disabled={sending}>{sending?'Confirmando envío…':reports ? "Enviar reporte interno" : "Enviar solicitud"}</button>
        {deliveryMessage&&<p role={deliveryError?'alert':'status'} className={deliveryError?'loginError':'ok'}>{deliveryMessage}</p>}
        {reports&&<p>Entrega exclusiva a los usuarios 001, 002 y 003. El autor conserva su propia copia.</p>}
        <p className="muted">
          Queda registrado quien envia, a quien va dirigido y el seguimiento. Esto evita que cualquier puesto se vuelva intocable.
        </p>
      </form>

      <article className="panelCard">
        <div className="sectionHead">
          <div>
            <h2>{reports ? "Historial de reportes internos" : "Historial y seguimiento de solicitudes"}</h2>
            <span>{filteredRequests.length} registros · El colaborador filtra por remitente o destinatario.</span>
          </div>
        </div>
        <HistoryFilters from={dateFrom} to={dateTo} employee={employeeFilter} employees={collaborators.filter((person) => visibleRequests.some((request) => request.requestedById === person.id || request.recipientId === person.id))} onFrom={setDateFrom} onTo={setDateTo} onEmployee={setEmployeeFilter} />
        <label>Estado<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>Todas</option><option>Abierta</option><option>En revision</option><option>Atendida</option><option>Cerrada</option></select></label>
        {!filteredRequests.length && <p className="muted">{reports ? "No hay reportes internos con estos filtros." : "No hay solicitudes con estos filtros."}</p>}
        <div className="requestList">
          {filteredRequests.map((request) => {
            const author = collaborators.find((employee) => employee.id === request.requestedById);
            const authorName = request.requestedById === "sistema" ? "Sistema (SLA automatico)" : author?.name ?? "Sin autor";
            const recipient = collaborators.find((employee) => employee.id === request.recipientId);
            const canAnswer = request.type==="Reporte"?isReportDirector(user):request.recipientId === user.id || (canManageStore(user) && (canGovern(user) || request.branch === user.branch) && request.confidentiality !== "Confidencial");
            const isMine = request.requestedById === user.id;
            const hasResponse = request.response.trim().length > 0;
            const responder = collaborators.find((employee) => employee.id === request.respondedById);
            const answerResponse = (value: string) =>
              updateRequest(request.id, { response: value, respondedAt: new Date().toISOString(), respondedById: user.id });
            return (
              <div className="requestCard" key={request.id}>
                <div className="sectionHead">
                  <div>
                    <strong>
                      {request.type}: {request.title}
                    </strong>
                    <span>
                      De {authorName} para {recipient?.name ?? "Sin destinatario"} · {request.date}
                    </span>
                  </div>
                  <span className={`status ${request.priority === "Critica" ? "dangerText" : ""}`}>{request.priority}</span>
                </div>
                <p>{request.message}</p>
                <p className={request.receivedAt?'ok':'warn'}>{request.receivedAt?`Recepción confirmada por el servidor: ${new Date(request.receivedAt).toLocaleString('es-MX',{timeZone:'America/Mexico_City'})}`:'Guardada en este dispositivo; falta confirmación del servidor.'}</p>
                {!request.receivedAt&&isMine&&<button className="primary" disabled={sending} onClick={async()=>{setSending(true);try{const received=await confirmRequestDelivery(request,internalRequests);setInternalRequests([received,...internalRequests.filter(r=>r.id!==received.id)]);setDeliveryError(false);setDeliveryMessage(`Recepción confirmada. Folio: ${received.id}`);}catch(e){setDeliveryError(true);setDeliveryMessage((e as Error).message);}finally{setSending(false);}}}>Reintentar envío y confirmar recepción</button>}
                <small>
                  Estado: {request.status} · {request.confidentiality}
                  {isMine && !canAnswer && (
                    <strong className={hasResponse ? "ok" : "warn"}> · {hasResponse ? "Respondida" : "Esperando respuesta"}</strong>
                  )}
                </small>
                <div className="requestControls">
                  <select
                    disabled={!canAnswer}
                    value={request.status}
                    onChange={(event) => updateRequest(request.id, { status: event.target.value as InternalRequest["status"] })}
                  >
                    <option>Abierta</option>
                    <option>En revision</option>
                    <option>Atendida</option>
                    <option>Cerrada</option>
                  </select>
                  {canAnswer ? (
                    <textarea
                      value={request.response}
                      onChange={(event) => answerResponse(event.target.value)}
                      placeholder="Respuesta para el solicitante: qué procede, cómo continuar o en qué terminó el asunto"
                    />
                  ) : (
                    <div className={`requestResponse ${hasResponse ? "ok" : "muted"}`}>
                      <strong>{hasResponse ? "Respuesta" : "Sin responder todavía"}</strong>
                      <p>{request.response || "El destinatario aún no contesta esta comunicación."}</p>
                      {hasResponse && request.respondedAt && (
                        <small>{responder?.name ?? "Destinatario"} · {new Date(request.respondedAt).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}</small>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {visibleRequests.length === 0 && <p className="muted">Aun no hay comunicaciones registradas para tu usuario.</p>}
        </div>
      </article>
    </section>
  );
}

function ReportsView({
  user,
  collaborators,
  attendance,
  evaluations,
  cashIncidents,
  cashCuts,
  warranties,
  dailyTasks,
  processInstances,
  internalRequests,
  activityRuns,
  suppliers,
  payables,
  bankAccounts,
  bankTransactions,
  monthlyBudgets,
}: {
  user: Employee;
  collaborators: Employee[];
  attendance: Attendance[];
  evaluations: Evaluation[];
  cashIncidents: CashIncident[];
  cashCuts: CashCut[];
  warranties: Warranty[];
  dailyTasks: DailyTask[];
  processInstances: ProcessInstance[];
  internalRequests: InternalRequest[];
  activityRuns: ActivityRun[];
  suppliers: Supplier[];
  payables: Payable[];
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  monthlyBudgets: MonthlyBudget[];
}) {
  const [reportBranch, setReportBranch] = useState("Todas");
  const selectedBranch = canViewAll(user) ? reportBranch : user.branch;
  const inBranch = (row: object) => selectedBranch === "Todas" || recordInBranch(row, selectedBranch, collaborators);
  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const [baseDate, setBaseDate] = useState(todayKey());
  const { start, end, label } = periodRange(period, baseDate);
  const inRange = (date: string) => date >= start && date <= end;
  const filteredAttendance = attendance.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredEvaluations = evaluations.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredCuts = cashCuts.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredCash = cashIncidents.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredWarranties = warranties.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredTasks = dailyTasks.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredProcesses = processInstances.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredRequests = [...requestsInSection(internalRequests, user, true), ...requestsInSection(internalRequests, user, false)].filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredActivityRuns = activityRuns.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredBankTransactions = bankTransactions.filter((entry) => inRange(entry.date) && inBranch(entry));
  const filteredBudgets = monthlyBudgets.filter((entry) => inBranch(entry) && entry.month >= start.slice(0,7) && entry.month <= end.slice(0,7));
  const slaOnTime = filteredActivityRuns.filter((entry) => slaStatus(entry) === "Completada").length;
  const slaLate = filteredActivityRuns.filter((entry) => slaStatus(entry) === "Completada con retraso").length;
  const slaBreached = filteredActivityRuns.filter((entry) => !entry.completedAt && slaStatus(entry) === "Vencida").length;
  const sales = filteredCuts.reduce((sum, cut) => sum + cut.erpSales, 0);
  const difference = filteredCuts.reduce((sum, cut) => sum + cut.difference, 0);
  const deposits = filteredBankTransactions.filter((item)=>item.type==="Deposito").reduce((sum,item)=>sum+item.amount,0);
  const financialOutflow = filteredBankTransactions.filter((item)=>item.type!=="Deposito" && item.type!=="Transferencia").reduce((sum,item)=>sum+item.amount,0);
  const payableBalance = payables.filter(inBranch).reduce((sum,item)=>sum+Math.max(0,item.amount-item.paidAmount),0);
  const budgetTotal = filteredBudgets.reduce((sum,item)=>sum+item.amount,0);
  const avgEval =
    filteredEvaluations.length === 0
      ? 0
      : filteredEvaluations.reduce((sum, entry) => sum + entry.scores.reduce((a, b) => a + b, 0) / entry.scores.length, 0) /
        filteredEvaluations.length;

  return (
    <section className="stack">
      <article className="panelCard noPrint">
        <div className="sectionHead">
          <div>
            <h2>Generar resumen</h2>
            <span>Se puede imprimir o guardar como PDF desde el dialogo de impresion.</span>
          </div>
          <button className="primary compact" onClick={() => window.print()}>
            <Printer size={16} /> Imprimir / PDF
          </button>
        </div>
        <div className="reportFilters">
          {canViewAll(user) ? <label>Sucursal<select value={reportBranch} onChange={event => setReportBranch(event.target.value)}><option>Todas</option><StoreBranchOptions user={user} /></select></label> : <strong>Sucursal: {user.branch}</strong>}
          <label>
            Periodo
            <select value={period} onChange={(event) => setPeriod(event.target.value as "day" | "week" | "month")}>
              <option value="day">Dia</option>
              <option value="week">Semana</option>
              <option value="month">Mes</option>
            </select>
          </label>
          <label>
            Fecha base
            <input type="date" value={baseDate} onChange={(event) => setBaseDate(event.target.value)} />
          </label>
        </div>
      </article>

      <article className="panelCard reportSheet">
        <div className="reportHeader">
          <div>
            <h2>XOXO Ferreton - Resumen operativo</h2>
            <span>{label} · {selectedBranch === "Todas" ? "Ambas tiendas" : selectedBranch}</span>
          </div>
          <strong>Generado por {user.name}</strong>
        </div>
        <div className="reportMetrics">
          <div>
            <span>Ventas ERP</span>
            <strong>${sales.toLocaleString("es-MX")}</strong>
          </div>
          <div>
            <span>Diferencia caja</span>
            <strong>${difference.toLocaleString("es-MX")}</strong>
          </div>
          <div>
            <span>Evaluacion promedio</span>
            <strong>{avgEval.toFixed(1)}</strong>
          </div>
          <div>
            <span>Procesos activos/cerrados</span>
            <strong>{filteredProcesses.length}</strong>
          </div>
          <div>
            <span>SLA a tiempo / con retraso / vencido</span>
            <strong>
              {slaOnTime} / {slaLate} / {slaBreached}
            </strong>
          </div>
          <div><span>Flujo financiero</span><strong>${(deposits-financialOutflow).toLocaleString("es-MX")}</strong></div>
          <div><span>Cuentas por pagar</span><strong>${payableBalance.toLocaleString("es-MX")}</strong></div>
          <div><span>Presupuesto del periodo</span><strong>${budgetTotal.toLocaleString("es-MX")}</strong></div>
        </div>

        <ReportSection title="Finanzas, bancos y comprobación fiscal">
          {bankAccounts.filter(inBranch).map((account)=><ReportLine key={account.id} left={`${account.bank} · ${account.accountName} · termina ${account.lastFour}`} right={`${account.branch} · saldo inicial $${account.openingBalance.toLocaleString("es-MX")}`} />)}
          {filteredBankTransactions.map((item)=><ReportLine key={item.id} left={`${item.date} · ${item.type} · ${item.counterparty}`} right={`$${item.amount.toLocaleString("es-MX")} · ${item.category||"Sin clasificar"} · ${item.invoice||"Sin factura"} · ${item.deductible?"Deducible":"No deducible"} · ${item.reconciled?"Conciliado":"Pendiente de conciliar"}`} />)}
          {payables.filter(inBranch).filter((item)=>item.status!=="Pagada").map((item)=><ReportLine key={item.id} left={`${suppliers.find((supplier)=>supplier.id===item.supplierId)?.name||"Proveedor"} · ${item.invoice}`} right={`Vence ${item.dueDate} · saldo $${Math.max(0,item.amount-item.paidAmount).toLocaleString("es-MX")} · ${item.hasInvoice?"Con factura":"Sin factura"}`} />)}
          {filteredBankTransactions.length===0&&payables.filter(inBranch).filter((item)=>item.status!=="Pagada").length===0&&<p>Sin información financiera en el periodo.</p>}
        </ReportSection>

        <ReportSection title="Presupuesto contra gasto real">
          {filteredBudgets.map((budget)=>{const actual=filteredBankTransactions.filter((item)=>item.type!=="Deposito"&&item.category===budget.category&&item.branch===budget.branch).reduce((sum,item)=>sum+item.amount,0);return <ReportLine key={budget.id} left={`${budget.month} · ${budget.branch} · ${budget.category}`} right={`Presupuesto $${budget.amount.toLocaleString("es-MX")} · real $${actual.toLocaleString("es-MX")} · diferencia $${(budget.amount-actual).toLocaleString("es-MX")}`} />;})}
          {filteredBudgets.length===0&&<p>Sin presupuestos registrados para el periodo.</p>}
        </ReportSection>

        <ReportSection title="Asistencia">
          {filteredAttendance.map((entry) => (
            <ReportLine
              key={`${entry.employeeId}-${entry.date}`}
              left={`${entry.date} · ${collaborators.find((employee) => employee.id === entry.employeeId)?.name ?? entry.employeeId}`}
              right={`Entrada ${entry.in ?? "--"} · Comida ${entry.lunchOut ?? "--"}/${entry.lunchIn ?? "--"} · Salida ${entry.out ?? "--"}`}
            />
          ))}
        </ReportSection>

        <ReportSection title="Caja">
          {filteredCuts.map((cut) => (
            <ReportLine
              key={cut.id}
              left={`${cut.date} · ${cut.branch} · ERP $${cut.erpSales.toLocaleString("es-MX")}`}
              right={`Esperado $${cut.expectedCash.toLocaleString("es-MX")} · Contado $${cut.cashCounted.toLocaleString("es-MX")} · Coincide ${
                cut.matches ? "Si" : "No"
              }`}
            />
          ))}
          {filteredCash.map((item) => (
            <ReportLine
              key={item.id}
              left={`${item.date} · ${item.type} · ${item.recipient || "Sin destinatario"}`}
              right={`$${item.amount.toLocaleString("es-MX")} · ${item.purpose || item.note}`}
            />
          ))}
        </ReportSection>

        <ReportSection title="Evaluaciones, tareas y procesos">
          {filteredEvaluations.map((entry) => (
            <ReportLine
              key={`${entry.employeeId}-${entry.evaluatorId}-${entry.date}`}
              left={`${entry.date} · ${collaborators.find((employee) => employee.id === entry.employeeId)?.name ?? entry.employeeId}`}
              right={`Promedio ${(entry.scores.reduce((a, b) => a + b, 0) / entry.scores.length).toFixed(1)} · Venta $${entry.personalSales.toLocaleString(
                "es-MX",
              )}`}
            />
          ))}
          {filteredTasks.map((task) => (
            <ReportLine
              key={task.id}
              left={`${task.date} · ${task.title}`}
              right={`${collaborators.find((employee) => employee.id === task.employeeId)?.name ?? task.employeeId} · ${task.status} · ${
                task.currentStep || "Sin paso"
              }${task.incidentNote ? ` · Incidencia: ${task.incidentNote}` : ""}`}
            />
          ))}
          {filteredProcesses.map((process) => (
            <ReportLine
              key={process.id}
              left={`${process.date} · ${process.title}`}
              right={`${process.status} · ${process.stepStates.filter((step) => step.done).length}/${process.stepStates.length} pasos`}
            />
          ))}
        </ReportSection>

        <ReportSection title="Cumplimiento de actividades y aseo (SLA)">
          {filteredActivityRuns.map((item) => (
            <ReportLine
              key={item.id}
              left={`${item.date} · ${item.itemType} · ${item.title}`}
              right={`${collaborators.find((employee) => employee.id === item.employeeId)?.name ?? item.employeeId} · Programada ${
                item.scheduledStart
              }-${item.scheduledEnd} · SLA ${item.slaMinutes} min · ${slaStatus(item)}${
                item.escalated ? " · Escalado a supervisor" : ""
              }`}
            />
          ))}
        </ReportSection>

        <ReportSection title="Garantias">
          {filteredWarranties.map((item) => (
            <ReportLine key={item.id} left={`${item.date} · ${item.product} · ${item.provider}`} right={`${item.status} · ${item.reason}`} />
          ))}
        </ReportSection>

        <ReportSection title="Solicitudes, quejas, peticiones y reportes">
          {filteredRequests.map((item) => (
            <ReportLine
              key={item.id}
              left={`${item.date} · ${item.type} · ${item.title}`}
              right={`${collaborators.find((employee) => employee.id === item.requestedById)?.name ?? item.requestedById} -> ${
                collaborators.find((employee) => employee.id === item.recipientId)?.name ?? item.recipientId
              } · ${item.status}`}
            />
          ))}
        </ReportSection>
      </article>
    </section>
  );
}

type EvidenceGalleryItem = EvidenceFacts & {
  branch?: string; description?: string; recordProof?: boolean; pictures?: {label:string;dataUrl:string}[];
  id: string;
  employeeId: string;
  kind: "Tarea" | "Actividad" | "Aseo" | "Proceso" | "Centro";
  date?: string;
  requiresPair?: boolean;
  link?: string;
  links?: { label: string; url: string }[];
  title: string;
  scheduled: string;
  status: string;
  before?: EvidenceCapture;
  after?: EvidenceCapture;
  single?: EvidenceCapture;
};

function evidenceStatusClass(status: string) {
  if (status === "Completada con retraso") return "danger";
  if (status === "Completada") return "ok";
  if (status === "Vencida" || status === "Incidencia") return "danger";
  return "warn";
}

function EvidenceGalleryView({
  openingChecks,
  workLocations,
  user,
  today,
  collaborators,
  dailyTasks,
  activityRuns,
  processInstances,
}: {
  openingChecks: StoreOpeningCheck[];
  workLocations: WorkLocation[];
  user: Employee;
  today: string;
  collaborators: Employee[];
  dailyTasks: DailyTask[];
  activityRuns: ActivityRun[];
  processInstances: ProcessInstance[];
}) {
  const [employeeFilter, setEmployeeFilter] = useState("Todos");
  const [evidenceDate, setEvidenceDate] = useState(() => shiftDateKey(today, -5));
  const [evidenceEnd, setEvidenceEnd] = useState(today);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [plans, setPlans] = useState<DayPlan[]>([]);
  const [centroEvidence, setCentroEvidence] = useState<EvidenceGalleryItem[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  useEffect(() => {
    let alive = true;
    setPlans([]); setCentroEvidence([]); setHistoryError("");
    if (!evidenceDate || !evidenceEnd || evidenceDate > evidenceEnd) { setHistoryError("Selecciona un periodo válido."); return; }
    setHistoryLoading(true);
    const read = async () => {
      try {
        if (!supabase) throw new Error("Sin conexión para consultar el historial.");
        const [snapshots, centro, preparation, openingTeamEvidence, invewinEvidence, weeklyEvidence] = await Promise.all([
          supabase.from("operation_day_plans").select("*").gte("day", evidenceDate).lte("day", evidenceEnd),
          supabase.rpc("system_centro_evidence", { from_day: evidenceDate, to_day: evidenceEnd }),
          supabase.rpc("work_preparation_evidence", { from_day: evidenceDate, to_day: evidenceEnd }),
          supabase.rpc("matriz_opening_evidence", { from_day: evidenceDate, to_day: evidenceEnd }),
          supabase.rpc("invewin_evidence", { from_day: evidenceDate, to_day: evidenceEnd }),
          supabase.rpc("weekly_report_evidence", { from_day: evidenceDate, to_day: evidenceEnd }),
        ]);
        if (!alive) return;
        if (!snapshots.error) setPlans(snapshots.data as DayPlan[]);
        setCentroEvidence(([...(!centro.error ? centro.data ?? [] : []), ...(!preparation.error ? preparation.data ?? [] : []), ...(!openingTeamEvidence.error ? openingTeamEvidence.data ?? [] : []), ...(!invewinEvidence.error ? invewinEvidence.data ?? [] : []), ...(!weeklyEvidence.error ? weeklyEvidence.data ?? [] : [])] as EvidenceGalleryItem[]).map(item => ({ ...item, link: item.link && /^https?:\/\//i.test(item.link) ? item.link : undefined, links: item.links?.filter(link => /^https?:\/\//i.test(link.url)) })));
        if (snapshots.error || centro.error || preparation.error || openingTeamEvidence.error || invewinEvidence.error || weeklyEvidence.error) throw new Error("Historial parcial: " + (snapshots.error?.message ?? centro.error?.message ?? preparation.error?.message ?? openingTeamEvidence.error?.message ?? invewinEvidence.error?.message ?? weeklyEvidence.error?.message));
      } catch (failure) { if (alive) setHistoryError(failure instanceof Error ? failure.message : "No se pudo leer el historial."); }
      finally { if (alive) setHistoryLoading(false); }
    };
    void read(); return () => { alive = false; };
  }, [evidenceDate, evidenceEnd]);

  const visibleEmployees = canViewAll(user) ? collaborators : canManageStore(user)
    ? collaborators.filter(employee => employee.branch === user.branch || workLocations.some(location => location.employeeId === employee.id && location.location === user.branch && location.date >= evidenceDate && location.date <= evidenceEnd) || employee.id === user.id)
    : collaborators.filter(employee => employee.id === user.id);
  const visibleIds = new Set(visibleEmployees.map((employee) => employee.id));
  // The supplied records already passed database and branch permissions. Keep history
  // reviewable even when a collaborator no longer appears in today's directory.
  if (canViewAll(user) || canManageStore(user)) {
    for (const id of [...dailyTasks.map(row=>row.employeeId), ...activityRuns.map(row=>row.employeeId), ...processInstances.map(row=>row.ownerId), ...plans.map(row=>row.employee_number), ...centroEvidence.map(row=>row.employeeId)]) if(id) visibleIds.add(id);
  }
  const historicalIds = [...visibleIds].filter(id=>!visibleEmployees.some(employee=>employee.id===id));

  const branchFor = (employeeId: string, date?: string, stored?: string) => stored || plans.find(plan => plan.employee_number === employeeId && plan.day === date)?.branch || workLocations.find(location => location.employeeId === employeeId && location.date === date)?.location || (date === today ? collaborators.find(employee => employee.id === employeeId)?.branch : undefined) || "Sucursal no registrada";
  const items: EvidenceGalleryItem[] = [
    ...openingChecks.filter(check=>check.date>=evidenceDate&&check.date<=evidenceEnd&&check.openedAt&&(canGovern(user)||canManageStore(user)&&check.branch===user.branch||[check.openedById,check.doorsOpenedById,check.managerAuthorizedById,check.cashierAuthorizedById].includes(user.id))).map(check=>({
      id:check.id,employeeId:check.openedById||check.doorsOpenedById||check.managerAuthorizedById||"Sin responsable registrado",kind:"Proceso" as const,title:"Apertura oficial de tienda",date:check.date,branch:check.branch,recordProof:true,
      description:"Registro compartido de Panel y Procesos: autorización de gerencia, personal, caja y ERP, sistemas y apertura al público.",scheduled:check.branch==="Sucursal Centro"?"08:45-09:00":"08:00-08:15",completedAt:check.openedAt,windowStartRequired:true,requiresEvidence:false,validationRequired:true,
      status:check.managerAuthorizedAt&&check.cashOpenConfirmedAt&&check.erpReady&&check.minimumStaff&&check.systemsReady&&check.processComplete&&check.doorsOpenedAt?"Validada":"Completada",comment:`Registro oficial confirmado. Gerencia: ${collaborators.find(employee=>employee.id===check.managerAuthorizedById)?.name??check.managerAuthorizedById??"Sin dato"}. Caja / ERP: ${collaborators.find(employee=>employee.id===check.cashierAuthorizedById)?.name??check.cashierAuthorizedById??"Sin dato"}.`,
    })),
    ...centroEvidence.filter(item => visibleIds.has(item.employeeId)),
    ...plans.filter(plan => visibleIds.has(plan.employee_number)).flatMap(plan => plan.slots.filter(slot => slot.kind !== "Centro" && slot.evidence && slot.evidence !== "none" && !findSlotRun(slot, activityRuns.filter(run => run.employeeId === plan.employee_number && run.date === plan.day))).map(slot => ({
      id: `${plan.employee_number}-${plan.day}-${slot.key}`, employeeId: plan.employee_number, kind: slot.kind as "Actividad" | "Aseo", title: slot.title, date: plan.day, scheduled: `${slot.start}-${slot.end}`, status: "Sin comenzar", requiresPair: slot.evidence === "photo", branch: plan.branch, description: slot.instructions || slot.title, slaMinutes: slot.slaMinutes,
    }))),
    ...dailyTasks
      .filter((task) => task.date >= evidenceDate && task.date <= evidenceEnd && (task.requiresPhoto || task.beforeEvidenceCapture || task.afterEvidenceCapture) && visibleIds.has(task.employeeId))
      .map((task) => ({
        id: task.id, employeeId: task.employeeId, kind: "Tarea" as const, title: task.title, date: task.date, requiresPair: Boolean(task.requiresPhoto),
        scheduled: `${task.start}-${task.end}`, status: task.status, branch: branchFor(task.employeeId,task.date,(task as DailyTask & {branch?:string}).branch), description: task.notes || task.title, startedAt: task.startedAt, completedAt: task.completedAt, pausedAt: task.pausedAt, pausedMinutes: task.pausedMinutes, slaMinutes: task.slaMinutes,
        before: task.beforeEvidenceCapture, after: task.afterEvidenceCapture,
      })),
    ...activityRuns
      .filter((run) => run.date >= evidenceDate && run.date <= evidenceEnd && (run.evidence && run.evidence !== "none" || run.beforeEvidenceCapture || run.afterEvidenceCapture || run.evidenceCapture) && visibleIds.has(run.employeeId))
      .map((run) => ({
        id: run.id, employeeId: run.employeeId, kind: run.itemType, title: run.title, date: run.date, requiresPair: run.evidence === "photo",
        scheduled: `${run.scheduledStart}-${run.scheduledEnd}`, status: run.status, branch: branchFor(run.employeeId,run.date,(run as ActivityRun & {branch?:string}).branch), description: plans.find(plan=>plan.employee_number===run.employeeId&&plan.day===run.date)?.slots.find(slot=>[slot.key,...(slot.aliases??[])].includes(`${run.itemType}-${run.itemId}`))?.instructions || `Actividad registrada: ${run.title}. Este registro no guardó instrucciones detalladas.`, startedAt: run.startedAt, completedAt: run.completedAt, pausedAt: run.pausedAt, pausedMinutes: run.pausedMinutes, slaMinutes: run.slaMinutes,
        before: run.beforeEvidenceCapture, after: run.afterEvidenceCapture, single: run.evidenceCapture,
      })),
    ...processInstances.filter(instance => instance.date >= evidenceDate && instance.date <= evidenceEnd && visibleIds.has(instance.ownerId)).flatMap(instance => instance.stepStates
      .filter(step => instance.processId === "apertura" ? Boolean(step.evidenceCapture || step.beforeEvidenceCapture || step.afterEvidenceCapture) : step.evidence && step.evidence !== "none" || step.evidenceCapture || step.beforeEvidenceCapture || step.afterEvidenceCapture)
      .map((step, index) => ({ id: `${instance.id}-${index}`, employeeId: instance.ownerId, kind: "Proceso" as const, title: `${instance.title} · ${step.title}`, date: instance.date,
        requiresPair: step.evidence === "photo", scheduled: "Paso de proceso", status: step.done ? "Completada" : "Pendiente", branch: branchFor(instance.ownerId,instance.date,(instance as ProcessInstance & {branch?:string}).branch), description: step.note || `${instance.notes || instance.title}. ${step.title}. Responsable del paso: ${step.owner}.`, startedAt: instance.startedAt, completedAt: step.completedAt, before: step.beforeEvidenceCapture, after: step.afterEvidenceCapture, single: step.evidenceCapture }))),
  ];

  const withPhotos = items.filter((item) => item.before?.dataUrl || item.after?.dataUrl || item.single?.dataUrl || item.link || item.links?.length || item.pictures?.length || item.recordProof || item.commentAccepted && item.comment?.trim());
  const missingPhotos = items.filter((item) => item.evidenceComplete === false || !item.recordProof && (item.requiresPair ? !(item.evidenceComplete ?? Boolean(item.before?.dataUrl && item.after?.dataUrl)) : !item.single && !item.before && !item.after && !item.link && !item.links?.length && !item.pictures?.length && !item.recordProof && !(item.commentAccepted && item.comment?.trim())));
  const filteredByEmployee = (list: EvidenceGalleryItem[]) => list.filter((item) => employeeFilter === "Todos" || item.employeeId === employeeFilter);
  const shown = filteredByEmployee(onlyMissing ? missingPhotos : withPhotos);

  return (
    <section className="stack evidencePage">
      <article className="panelCard">
        <div className="sectionHead">
          <div>
            <h2>Historial de evidencias</h2>
            <span>Evidencias de tareas, actividades y procesos del periodo. Pulsa Ampliar para ver los detalles.</span>
          </div>
          <span className="inlineTimes">
            <label>Desde<input type="date" value={evidenceDate} max={evidenceEnd} onChange={(event) => setEvidenceDate(event.target.value)} /></label>
            <label>Hasta<input type="date" value={evidenceEnd} min={evidenceDate} max={today} onChange={(event) => setEvidenceEnd(event.target.value)} /></label>
            <button className="ghost compact" onClick={() => { setEvidenceDate(shiftDateKey(today, -5)); setEvidenceEnd(today); }}>Hoy y 5 días anteriores</button>
            <select value={employeeFilter} onChange={(event) => setEmployeeFilter(event.target.value)}>
              <option value="Todos">Todos los colaboradores</option>
              {visibleEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
              {historicalIds.map(id=><option key={id} value={id}>Colaborador {id} · registro histórico</option>)}
            </select>
            <select value={onlyMissing ? "faltantes" : "con-foto"} onChange={(event) => setOnlyMissing(event.target.value === "faltantes")}>
              <option value="con-foto">Con evidencia subida ({filteredByEmployee(withPhotos).length})</option>
              <option value="faltantes">Evidencia pendiente ({filteredByEmployee(missingPhotos).length})</option>
            </select>
          </span>
        </div>
        {historyLoading && <p role="status">Consultando calendario y evidencias históricas…</p>}
        {historyError && <p role="alert" className="loginError">{historyError}</p>}
        <p className="muted">Las actividades sin comenzar aparecen cuando existe un plan guardado de ese día. Una foto inicial sin foto final sigue contando como evidencia pendiente.</p>
        {shown.length === 0 && <p className="muted">{onlyMissing ? "No hay evidencia pendiente para estos filtros." : "No hay evidencias para estos filtros."}</p>}
        <div className="evidenceGallery">
          {shown.map((item) => { const assessment = evidenceAssessment(item); return (
            <article className="evidenceGalleryCard" key={`${item.kind}-${item.date}-${item.id}`}>
              <div className="sectionHead">
                <div>
                  <strong>{collaborators.find((employee) => employee.id === item.employeeId)?.name ?? item.employeeId}</strong>
                  <small>{item.date} · {item.kind} · {item.title} · {item.scheduled}</small>
                </div>
                <span className={`statusPill ${evidenceStatusClass(item.status)}`}>{item.status}</span>
              </div>
              <div className="evidenceFacts"><strong>Sucursal: {item.branch || branchFor(item.employeeId,item.date)}</strong><p><strong>Descripción de la actividad:</strong> {item.description || item.title}</p><div className="inlineTimes"><span className={`statusPill ${assessment.tone}`}>{assessment.result}</span><span>{assessment.timing}</span><span>{assessment.form}</span></div>{assessment.reasons.map(reason=><small key={reason}>{reason}</small>)}<p>Inicio: {item.startedAt && Number.isFinite(Date.parse(item.startedAt)) ? new Date(item.startedAt).toLocaleString("es-MX",{timeZone:"America/Mexico_City"}) : "No registrado"} · Entrega: {(item.completedAt || item.submittedAt) && Number.isFinite(Date.parse(item.completedAt || item.submittedAt || "")) ? new Date(item.completedAt || item.submittedAt || "").toLocaleString("es-MX",{timeZone:"America/Mexico_City"}) : "No registrada"}</p></div>
              {item.comment && <p><strong>Resultado / comentario:</strong> {item.comment}</p>}
              {item.pictures?.map((picture,index)=><div key={index}><strong>{picture.label}</strong><img className="calendarEvidence" src={picture.dataUrl} alt={`${item.title} · ${picture.label}`} /></div>)}
              {(item.before || item.after) && (
                <div className="beforeAfterEvidence">
                  <div><strong>Antes</strong>{item.before ? <EvidenceCaptured value={item.before} label="Antes" onClear={() => {}} retakeLabel="" readOnly /> : <p className="muted">Pendiente</p>}</div>
                  <div><strong>Después</strong>{item.after ? <EvidenceCaptured value={item.after} label="Después" onClear={() => {}} retakeLabel="" readOnly /> : <p className="muted">Pendiente</p>}</div>
                </div>
              )}
              {item.single && <EvidenceCaptured value={item.single} label={item.title} onClear={() => {}} retakeLabel="" readOnly />}
              {item.link && <a href={item.link} target="_blank" rel="noreferrer">Abrir evidencia de Centro</a>}
              {item.links?.map((link, index) => <p key={index}><a href={link.url} target="_blank" rel="noreferrer">{link.label}</a></p>)}
              {!item.before && !item.after && !item.single && !item.link && !item.links?.length && !item.pictures?.length && !item.recordProof && !(item.commentAccepted && item.comment?.trim()) && <p className="danger">Sin evidencia subida todavía.</p>}
            </article>
          );})}
        </div>
      </article>
    </section>
  );
}

function GuideView() {
  const sections = [
    {
      title: "1. Entrada diaria",
      items: [
        "Selecciona tu numero de colaborador en la barra lateral.",
        "Entra a Registro diario y marca entrada, salida a comida, regreso de comida y salida.",
        "Revisa ahi mismo tu aseo asignado, actividades programadas y tareas especiales.",
      ],
    },
    {
      title: "2. Colaboradores y organigrama",
      items: [
        "Directivos agregan o editan colaboradores desde Colaboradores.",
        "Al agregar una persona, el sistema la integra al usuario, horarios, organigrama, evaluaciones y tareas.",
        "El organigrama se genera con el superior inmediato asignado a cada colaborador.",
      ],
    },
    {
      title: "3. Procesos",
      items: [
        "En Procesos se activan actividades como recepcion de mercancia, compras, garantias, devoluciones o caja.",
        "Cada proceso tiene pasos obligatorios y evidencia requerida.",
        "Si no se cumple, se marca incidencia y se notifica al gerente general.",
      ],
    },
    {
      title: "4. Caja",
      items: [
        "Captura ventas segun ERP, tarjeta, transferencia, retiros, pagos, gastos y efectivo contado.",
        "El sistema calcula efectivo esperado, diferencia y si coincide.",
        "Registra aparte retiros, pagos e incidencias con monto, destinatario, concepto y metodo.",
      ],
    },
    {
      title: "5. Evaluacion e incentivos",
      items: [
        "Los superiores evalúan a sus equipos con la escala diaria.",
        "El sistema calcula promedio e incentivo sugerido de 1% a 3% segun desempeño y venta.",
        "La evaluacion queda guardada por colaborador y por fecha.",
      ],
    },
    {
      title: "6. Solicitudes y reportes internos",
      items: [
        "Todo colaborador puede enviar solicitud, queja, peticion o reporte.",
        "Puede dirigirlo a Apoderada Legal, Director o Gerente General.",
        "El destinatario responde, cambia estado y deja seguimiento registrado.",
      ],
    },
    {
      title: "7. Reportes imprimibles",
      items: [
        "En Reportes selecciona dia, semana o mes.",
        "El sistema junta asistencia, caja, evaluaciones, procesos, tareas, garantias y solicitudes.",
        "Usa Imprimir / PDF para guardar o compartir el resumen.",
      ],
    },
  ];

  return (
    <section className="stack">
      <article className="panelCard guideHero">
        <BookOpen />
        <div>
          <h2>Instructivo rapido del sistema</h2>
          <p>
            El sistema funciona como control diario: cada registro alimenta reportes, evaluaciones, caja, procesos y comunicacion interna.
          </p>
        </div>
      </article>
      <div className="guideGrid">
        {sections.map((section) => (
          <article className="panelCard" key={section.title}>
            <h2>{section.title}</h2>
            <ul className="guideList">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function ReportSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="reportSection">
      <h3>{title}</h3>
      <div>{children}</div>
    </section>
  );
}

function ReportLine({ left, right }: { left: string; right: string }) {
  return (
    <div className="reportLine">
      <span>{left}</span>
      <strong>{right}</strong>
    </div>
  );
}

function periodRange(period: "day" | "week" | "month", baseDate: string) {
  const base = new Date(`${baseDate}T00:00:00`);
  if (period === "day") return { start: baseDate, end: baseDate, label: `Dia ${baseDate}` };
  if (period === "week") {
    const startDate = new Date(base);
    const day = (base.getDay() + 6) % 7;
    startDate.setDate(base.getDate() - day);
    const endDate = new Date(startDate);
    endDate.setDate(startDate.getDate() + 6);
    return { start: dateKey(startDate), end: dateKey(endDate), label: `Semana ${dateKey(startDate)} a ${dateKey(endDate)}` };
  }
  const startDate = new Date(base.getFullYear(), base.getMonth(), 1);
  const endDate = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  return { start: dateKey(startDate), end: dateKey(endDate), label: `Mes ${dateKey(startDate)} a ${dateKey(endDate)}` };
}

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function WarrantyView({
  user,
  collaborators,
  addWarranty,
  updateWarranty,
  warranties,
}: {
  user: Employee;
  collaborators: Employee[];
  addWarranty: (event: React.FormEvent<HTMLFormElement>) => void;
  updateWarranty: (warranty: Warranty, action: string, note: string) => void;
  warranties: Warranty[];
}) {
  const canResolve=canGovern(user)||["GERENTE_TIENDA","ADMIN_TIENDA"].includes(user.role); const visible=canViewAll(user)?warranties:warranties.filter((item)=>item.branch===user.branch||item.ownerId===user.id);
  return (
    <section className="stack">
      <div className="grid"><Metric label="Casos abiertos" value={String(visible.filter((item)=>!["Resuelta","Rechazada"].includes(item.status)).length)} icon={<ShieldCheck/>}/><Metric label="Esperando proveedor" value={String(visible.filter((item)=>item.status==="Esperando proveedor").length)} icon={<Clock/>}/><Metric label="Soluciones autorizadas" value={String(visible.filter((item)=>item.status==="Solución autorizada").length)} icon={<CheckCircle2/>}/><Metric label="Casos resueltos" value={String(visible.filter((item)=>item.status==="Resuelta").length)} icon={<FileCheck2/>}/></div>
      <section className="grid two">
      <form className="panelCard form" onSubmit={addWarranty}>
        <h2>Recibir garantía</h2>
        <div className="moneyInputs"><input name="customer" placeholder="Cliente" required/><input name="phone" placeholder="Teléfono" required/></div>
        <div className="moneyInputs"><input name="ticket" placeholder="Ticket de compra" required/><label>Fecha de compra<input name="purchaseDate" type="date" required/></label></div>
        <input name="provider" placeholder="Proveedor" required />
        <input name="product" placeholder="Producto / codigo" required />
        <select name="defectType" required><option value="">Tipo de defecto</option><option>Defecto de fábrica</option><option>Pieza faltante</option><option>Pieza rota o fragmentada</option><option>Deformación</option><option>Fragilidad anormal</option><option>Posible mal uso</option><option>Instalación incorrecta</option><option>Desgaste natural</option><option>Otro</option></select>
        <textarea name="reason" placeholder="Descripción completa del problema y condición física" required />
        <select name="branch" defaultValue={user.branch}><StoreBranchOptions user={user} corporate /></select>
        <button className="primary">Abrir garantia</button>
        <p className="muted">Jefe de área recibe e inspecciona. Gerencia autoriza la solución. Caja no autoriza garantías.</p>
      </form>
      <article className="panelCard">
        <h2>Ruta obligatoria</h2>
        <div className="taskList">
          {["1. Recibir sin discutir ni culpar","2. Inspeccionar y clasificar el defecto","3. Registrar antes de cualquier acción","4. Notificar internamente a gerencia","5. Dar respuesta inicial al cliente","6. Notificar al proveedor con evidencia","7. Resguardar y etiquetar el producto","8. Cerrar sólo con reposición, nota de crédito, reparación, cambio, devolución o rechazo documentado"].map((item)=><div className="taskRow" key={item}><span>{item}</span></div>)}
        </div>
      </article>
      </section>
      <div className="stack">{visible.map((item)=><WarrantyEditor key={item.id} warranty={item} collaborators={collaborators} canResolve={canResolve} canWork={canResolve||item.ownerId===user.id||user.id==="010"} onSave={updateWarranty}/>)}{visible.length===0&&<article className="panelCard"><p className="muted">Sin garantías registradas.</p></article>}</div>
    </section>
  );
}

function WarrantyEditor({warranty,collaborators,canResolve,canWork,onSave}:{warranty:Warranty;collaborators:Employee[];canResolve:boolean;canWork:boolean;onSave:(warranty:Warranty,action:string,note:string)=>void}) {
  const [draft,setDraft]=useState(warranty);const [note,setNote]=useState("");useEffect(()=>setDraft(warranty),[warranty]);const terminal=["Resuelta","Rechazada"].includes(draft.status);
  return <article className="panelCard"><div className="sectionHead"><div><h2>{draft.product} · {draft.customer}</h2><span>{draft.ticket} · {draft.provider} · {draft.branch} · abierto por {collaborators.find((person)=>person.id===draft.ownerId)?.name||draft.ownerId}</span></div><span className={`statusPill ${terminal?"ok":draft.status==="Esperando proveedor"?"warn":"muted"}`}>{draft.status}</span></div><div className="warrantyGrid"><label>Procede<select disabled={!canResolve||terminal} value={draft.eligible} onChange={(event)=>setDraft({...draft,eligible:event.target.value as Warranty["eligible"]})}><option>Pendiente</option><option>Sí</option><option>No</option></select></label><label>Estado<select disabled={!canWork||terminal} value={draft.status} onChange={(event)=>setDraft({...draft,status:event.target.value as Warranty["status"]})}><option>Recibida</option><option>En inspección</option><option>Esperando proveedor</option><option>Solución autorizada</option>{canResolve&&<option>Resuelta</option>}{canResolve&&<option>Rechazada</option>}</select></label><label>Folio proveedor<input disabled={!canWork||terminal} value={draft.supplierFolio} onChange={(event)=>setDraft({...draft,supplierFolio:event.target.value})}/></label><label>Solución<select disabled={!canResolve||terminal} value={draft.solution} onChange={(event)=>setDraft({...draft,solution:event.target.value as Warranty["solution"]})}><option>Pendiente</option><option>Reposición</option><option>Nota de crédito</option><option>Reparación</option><option>Cambio equivalente</option><option>Devolución</option><option>Rechazo</option></select></label><label>Referencia de solución<input disabled={!canResolve||terminal} value={draft.resolutionReference} onChange={(event)=>setDraft({...draft,resolutionReference:event.target.value})} placeholder="Folio nota/crédito/reposición"/></label><label>Monto<input disabled={!canResolve||terminal} type="number" min="0" step="0.01" value={draft.resolutionAmount} onChange={(event)=>setDraft({...draft,resolutionAmount:Number(event.target.value)})}/></label><label>Producto de reemplazo<input disabled={!canResolve||terminal} value={draft.replacementProduct} onChange={(event)=>setDraft({...draft,replacementProduct:event.target.value})}/></label></div><p><strong>Defecto:</strong> {draft.defectType} · {draft.reason}</p>{canWork&&!terminal&&<div className="warrantyAction"><textarea value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Seguimiento, respuesta del proveedor o explicación de la solución"/><button className="primary compact" disabled={!note.trim()||(["Resuelta","Rechazada"].includes(draft.status)&&draft.solution==="Pendiente")} onClick={()=>{onSave(draft,"Actualización de garantía",note);setNote("");}}>Guardar seguimiento</button></div>}<div className="taskList warrantyTimeline">{(draft.timeline||[]).slice().reverse().map((event,index)=><div className="taskRow" key={`${event.at}-${index}`}><span>{event.action}<small>{new Date(event.at).toLocaleString("es-MX")} · {collaborators.find((person)=>person.id===event.byId)?.name||event.byId}</small></span><strong>{event.note}</strong></div>)}</div></article>;
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <article className="metric">
      <span>{icon}</span>
      <div>
        <strong>{value}</strong>
        <small>{label}</small>
      </div>
    </article>
  );
}

function SequenceCard({ sequence, location }: { sequence: ReturnType<typeof workSequenceFor>; location: string }) {
  const item = (label: string, entry: ReturnType<typeof workSequenceFor>["current"]) => <div className="taskRow"><span>{label}<small>{entry ? `${entry.start}-${entry.end} · ${entry.kind}` : "Sin actividad"}</small></span><strong>{entry?.title ?? "--"}</strong></div>;
  return <article className="wide panelCard"><div className="sectionHead"><div><h2>Mi secuencia de trabajo</h2><span>{location} · actividad anterior, actual y siguiente según horario</span></div></div><div className="taskList">{item("Anterior",sequence.previous)}{item("Ahora",sequence.current)}{item("Siguiente",sequence.next)}</div></article>;
}

function DailyContinuityCard({ sequence }: { sequence: ReturnType<typeof workSequenceFor> }) {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const gaps = sequence.entries.slice(1).flatMap((entry, index) => {
    const prior = sequence.entries[index];
    const gap = timeToMinutes(entry.start) - timeToMinutes(prior.end);
    return gap > 0 ? [{ start: prior.end, end: entry.start, minutes: gap }] : [];
  });
  return <article className="wide panelCard"><div className="sectionHead"><div><h2>Agenda completa y continuidad</h2><span>Al terminar una actividad continúa inmediatamente con la siguiente.</span></div><strong className={gaps.length ? "warn" : "ok"}>{gaps.length ? `${gaps.length} espacio(s) por cubrir` : "Agenda continua"}</strong></div><div className="taskList">{sequence.entries.map((entry)=>{const start=timeToMinutes(entry.start);const end=timeToMinutes(entry.end);const state=minutes>=end?"Horario concluido":minutes>=start&&minutes<end?"Ahora":sequence.next?.id===entry.id?"Siguiente":"Programada";return <div className={`taskRow continuityRow ${state==="Ahora"?"currentActivity":""}`} key={`${entry.kind}-${entry.id}`}><span><strong>{entry.start}-{entry.end}</strong><small>{entry.kind} · {entry.status}</small></span><span>{entry.title}</span><strong>{state}</strong></div>;})}{sequence.entries.length===0&&<p className="muted">Aún no existe una agenda para este lugar. Reporta a tu jefe antes de iniciar para evitar tiempo muerto.</p>}</div>{gaps.length>0&&<div className="gapWarnings"><strong>Espacios sin actividad programada:</strong>{gaps.map((gap)=><span key={`${gap.start}-${gap.end}`}>{gap.start}-{gap.end} ({gap.minutes} min)</span>)}</div>}</article>;
}

function StoreOpeningReport({user,checks,attendance,collaborators}:{user:Employee;checks:StoreOpeningCheck[];attendance:Attendance[];collaborators:Employee[]}) {
  const today = todayKey();
  const [startDate,setStartDate]=useState(`${today.slice(0,7)}-01`);
  const [endDate,setEndDate]=useState(today);
  const branches: StoreOpeningCheck["branch"][] = canGovern(user) ? ["Matriz","Sucursal Centro"] : [user.branch === "Sucursal Centro" ? "Sucursal Centro" : "Matriz"];
  const days:string[]=[];
  if(startDate<=endDate) {
    const cursor=new Date(`${startDate}T12:00:00Z`);
    const last=new Date(`${endDate}T12:00:00Z`);
    while(cursor<=last) { days.push(cursor.toISOString().slice(0,10)); cursor.setUTCDate(cursor.getUTCDate()+1); }
  }
  const time=(value?:string)=>value?new Date(value).toLocaleTimeString("es-MX",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}):"—";
  const person=(id?:string)=>id?collaborators.find(employee=>employee.id===id)?.name??id:"—";
  const dateLabel=(value:string)=>new Date(`${value}T12:00:00Z`).toLocaleDateString("es-MX",{timeZone:"UTC",weekday:"short",day:"2-digit",month:"short",year:"numeric"});
  return <article id="store-opening-report" className="wide panelCard storeOpeningReport">
    <div className="sectionHead"><div><h2>Reporte de apertura y cierre</h2><span>Consulta quién abrió, a qué hora, la ubicación, el checklist y el cierre de cada día.</span></div><button className="ghost compact noPrint" onClick={()=>window.print()}>Imprimir</button></div>
    <div className="openingRangeFilters noPrint">
      <label>Desde<input type="date" value={startDate} max={today} onChange={event=>setStartDate(event.target.value)} /></label>
      <label>Hasta<input type="date" value={endDate} max={today} onChange={event=>setEndDate(event.target.value)} /></label>
      <span>{days.length} día(s) · {branches.length} sucursal(es)</span>
    </div>
    {startDate>endDate&&<p className="centroAlert" role="alert">La fecha inicial debe ser igual o anterior a la fecha final.</p>}
    {days.length>0&&<div className="openingCards">{branches.map(branch=>{
      const staff=collaborators.filter(employee=>employee.branch===branch&&employee.name!=="Vacante");
      return <section className="openingCard" key={branch}><div className="sectionHead"><h3>{branch}</h3><strong>{days.length} día(s)</strong></div>
        <div className="openingRangeTableWrap"><table className="openingRangeTable"><thead><tr><th scope="col">Fecha</th><th scope="col">Estado</th><th scope="col">Apertura · responsable</th><th scope="col">Ubicación</th><th scope="col">Cierre · responsable</th><th scope="col">Checklist y personal</th></tr></thead><tbody>{days.map(date=>{
          const record=checks.find(item=>item.date===date&&item.branch===branch);
          const present=staff.map(employee=>({employee,entry:attendance.find(item=>item.date===date&&item.employeeId===employee.id)})).filter(row=>row.entry?.in);
          const status=record?.closedAt?"Cerrada":record?.openedAt?"Abierta":"Sin apertura";
          return <tr key={`${branch}-${date}`}><th scope="row">{dateLabel(date)}</th><td><strong className={`statusPill ${record?.closedAt?"muted":record?.openedAt?"ok":"warn"}`}>{status}</strong></td>
            <td>{time(record?.openedAt)}<small>{person(record?.doorsOpenedById??record?.openedById)}</small></td>
            <td>{record?.openingLocation?locationLabel(record.openingLocation):"Sin ubicación"}{record?.openingLocation?.accuracyM?` · ±${Math.round(record.openingLocation.accuracyM)} m`:""}</td>
            <td>{time(record?.closedAt)}<small>{person(record?.closedById)}</small></td>
            <td><details><summary>{present.length}/{staff.length} presentes · ver detalle</summary>
              <p><strong>Autorizó gerente:</strong> {time(record?.managerAuthorizedAt)} · {person(record?.managerAuthorizedById)}</p>
              <p><strong>Autorizó cajero:</strong> {time(record?.cashierAuthorizedAt)} · {person(record?.cashierAuthorizedById)}</p>
              <p><strong>Caja:</strong> {record?.cashOpenConfirmedAt?`Abierta ${time(record.cashOpenConfirmedAt)} · ${person(record.cashOpenConfirmedById)}`:"Pendiente"} · <strong>ERP:</strong> {record?.erpReady?"Listo":"Pendiente"}</p>
              <p><strong>Personal mínimo:</strong> {record?.minimumStaff?"Sí":"No"} · <strong>Sistemas:</strong> {record?.systemsReady?"Listos":"Pendientes"} · <strong>Proceso:</strong> {record?.processComplete?"Completo":"Pendiente"}</p>
              <p><strong>Autorizó cierre:</strong> {time(record?.managerClosingAuthorizedAt)} · {person(record?.managerClosingAuthorizedById)} · <strong>Cajero:</strong> {time(record?.cashierClosingAuthorizedAt)} · {person(record?.cashierClosingAuthorizedById)}</p>
              {present.length?<ul>{present.map(({employee,entry})=><li key={employee.id}>{employee.name} · Entrada {entry?.in} · Salida {entry?.out??"Sin registrar"}</li>)}</ul>:<p className="muted">No hay entradas registradas para esta sucursal y fecha.</p>}
            </details></td></tr>;
        })}</tbody></table></div>
      </section>;
    })}</div>}
  </article>;
}
export function StoreOpeningBoard({user,today,cashSessions,cashCuts,checks,attendance,collaborators,onUpdate,onOpenCash}:{user:Employee;today:string;cashSessions:CashSession[];cashCuts:CashCut[];checks:StoreOpeningCheck[];attendance:Attendance[];collaborators:Employee[];onUpdate:(branch:StoreOpeningCheck["branch"],patch:Partial<StoreOpeningCheck>)=>void;onOpenCash:()=>void}) {
  const openingTeam = useMatrizOpening(today);
  const branches: StoreOpeningCheck["branch"][] = ["Matriz", "Sucursal Centro"];

  // Autorreparación: si una caja se abrió antes de que existiera cashOpenConfirmedAt (o el
  // reflejo se perdió), quien SÍ tiene permiso de Supabase para leer cash_session_records
  // (gerencia/dirección) lo vuelve a guardar en el checklist apenas lo detecta, para que el
  // resto del personal (que no tiene ese permiso) deje de ver "tienda cerrada" por error.
  const backfilled = useRef<Set<string>>(new Set());
  useEffect(() => {
    branches.forEach((branch) => {
      const id = `${today}-${branch}`;
      const check = checks.find((item) => item.id === id);
      const realOpenSession = cashSessions.find((session) => session.branch === branch && session.date === today && ["Abierta", "Cerrada", "Aprobada"].includes(session.status));
      if (realOpenSession && !check?.cashOpenConfirmedAt && !backfilled.current.has(id)) {
        backfilled.current.add(id);
        onUpdate(branch, { cashOpenConfirmedAt: realOpenSession.openedAt, cashOpenConfirmedById: realOpenSession.openedById });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cashSessions, checks, today]);

  return (
    <article className="wide panelCard storeOpeningBoard">
      <div className="sectionHead">
        <div>
          <h2>Estado de apertura y cierre de tiendas</h2>
          <span>Gerente de tienda autoriza → cajero autoriza → abrir/cerrar cortinas y puertas. Apertura puntual: Matriz 8:00–8:15; Centro 8:45–9:00.</span>
        </div>
        <button className="ghost compact noPrint" onClick={() => document.getElementById("store-opening-report")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Ver reporte de apertura</button>
      </div>
      <div className="openingCards">
        {branches.map((branch) => {
          const check = checks.find((item) => item.id === `${today}-${branch}`) ?? { id: `${today}-${branch}`, branch, date: today, minimumStaff: false, systemsReady: false, processComplete: false };
          const canManage = canAuthorizeAsManager(user, branch);
          const canOpen = canManage || branch==="Matriz"&&canCoverOpening(user);
          const canPrepare = canAuthorizeAsCashier(user,branch)||branch==="Matriz"&&canCoverOpening(user);
          const canCashier = canAuthorizeAsCashier(user, branch);
          // cashSessions viene de una tabla con permisos por sucursal/dueño: un auxiliar o
          // una cajera de la otra caja puede no tener acceso a esa fila aunque la tienda ya
          // haya abierto. cashOpenConfirmedAt (guardado en el checklist) es visible para
          // todos y sirve de respaldo para que a nadie le aparezca "tienda cerrada" por error.
          const cashOpen = cashSessions.some((session) => session.branch === branch && session.date === today && ["Abierta", "Cerrada", "Aprobada"].includes(session.status)) || Boolean(check.cashOpenConfirmedAt);
          const branchStaff = collaborators.filter((employee) => employee.branch === branch);
          const branchAttendance = attendance.filter((entry) => entry.date === today && entry.in && !entry.out && (!entry.lunchOut || (entry.lunchIn && entry.lunchIn > entry.lunchOut)) && branchStaff.some((employee) => employee.id === entry.employeeId));
          const staffPresent = branchAttendance.length;

          // ---- Apertura ----
          // "opened" se confía directamente a openedAt (el momento ya confirmado), sin
          // volver a exigir los pasos del checklist: si se agregan pasos nuevos más adelante,
          // una tienda que ya quedó abierta hoy no debe "recerrarse" sola en las pantallas de
          // quienes no vuelvan a pasar por ese paso. readyToOpenDoors sólo gatea el botón
          // mientras la tienda sigue sin abrir.
          const opened = Boolean(check.openedAt || branch === "Matriz" && openingTeam.context?.opening?.openedAt);
          const teamRequired = branch === "Matriz" && !openingTeam.context?.legacyOpened && (openingTeam.context?.required ?? !opened);
          const authorizationStep = openingTeam.context?.steps.find(step => step.step === "authorization");
          const computersStep = openingTeam.context?.steps.find(step => step.step === "computers");
          const managerAuthorized = teamRequired ? authorizationStep?.status === "Completada" : Boolean(check.managerAuthorizedAt);
          const erpReady = teamRequired ? computersStep?.status === "Completada" : Boolean(check.erpReady);
          const systemsReady = teamRequired ? erpReady : check.systemsReady;
          const cashierAuthorized = (cashOpen || branch === "Matriz" && Boolean(openingTeam.context?.opening?.cashOpenConfirmedAt)) && erpReady;
          const readyToOpenDoors = managerAuthorized && cashierAuthorized && check.minimumStaff && systemsReady && check.processComplete && (!teamRequired || openingTeamReady(openingTeam.context));
          const doorsOpen = Boolean(check.doorsOpenedAt);
          const onTime = opened ? (() => { const minutes = minutesOfDayMx(check.openedAt ?? String(openingTeam.context?.opening?.openedAt)); return branch === "Sucursal Centro" ? minutes >= 8 * 60 + 45 && minutes <= 9 * 60 : minutes >= OPENING_WINDOW_START && minutes <= OPENING_WINDOW_END; })() : false;

          // ---- Cierre ----
          const managerClosingAuthorized = Boolean(check.managerClosingAuthorizedAt);
          const cashCutSubmitted = cashCuts.some((cut) => cut.branch === branch && cut.date === today);
          const cashierClosingAuthorized = cashCutSubmitted && Boolean(check.cashierClosingAuthorizedAt);
          const readyToClose = managerClosingAuthorized && cashierClosingAuthorized;
          const closed = Boolean(check.closedAt);

          const resetOpening = { managerAuthorizedAt: undefined, managerAuthorizedById: undefined, openedAt: undefined, openedById: undefined, doorsOpenedAt: undefined, doorsOpenedById: undefined };

          return (
            <div className={`openingCard ${opened ? "opened" : ""} ${closed ? "closedCard" : ""}`} key={branch}>
              <div className="sectionHead">
                <div>
                  <h3>{branch}</h3>
                  <span>{closed ? `Cerrada ${new Date(check.closedAt!).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })}` : opened ? `Abierta ${new Date(check.openedAt ?? String(openingTeam.context?.opening?.openedAt)).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })}` : "Pendiente de validación"}</span>
                </div>
                <strong className={`statusPill ${closed ? "muted" : opened ? "ok" : "warn"}`}>{closed ? "TIENDA CERRADA · FIN DEL DÍA" : opened ? "TIENDA ABIERTA" : "TIENDA CERRADA"}</strong>
              </div>

              <strong className="openingSectionLabel">Apertura</strong>
              {branch === "Matriz" && <MatrizOpeningTeam user={user} control={openingTeam} />}
              {teamRequired ? <div className="openingStep"><label><input type="checkbox" checked={managerAuthorized} readOnly /> Autorización de cortinas y portón: {authorizationStep?.ownerName ?? "Cargando encargado"}{!managerAuthorized && " · Pendiente"}</label></div> : <>
              <div className="openingStep">
                <label><input type="checkbox" checked={managerAuthorized} readOnly /> 1. Gerente de tienda autoriza apertura {managerAuthorized && <small>{new Date(check.managerAuthorizedAt!).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })} · {collaborators.find((employee) => employee.id === check.managerAuthorizedById)?.name ?? check.managerAuthorizedById}</small>}</label>
                {!managerAuthorized && canManage && !opened && <button className="ghost compact" onClick={() => onUpdate(branch, { managerAuthorizedAt: new Date().toISOString(), managerAuthorizedById: user.id })}>Autorizar apertura</button>}
              </div>

              </>}

              <div className="openingStep">
                <label><input type="checkbox" checked={check.minimumStaff} disabled={!canOpen || opened} onChange={(event) => onUpdate(branch, { minimumStaff: event.target.checked, ...resetOpening })} /> Colaboradores registrados en el sistema <small>({staffPresent}/{branchStaff.length} entradas registradas)</small></label>
                <div className="openingStaffList">
                  {branchStaff.map((employee) => {
                    const entry = branchAttendance.find((item) => item.employeeId === employee.id);
                    return <span key={employee.id} className={entry?.arrivalLocation?.status === "verified" ? "ok" : "muted"}>{employee.name}: {entry?.in ?? "pendiente"}{entry?.in ? ` · ${locationLabel(entry.arrivalLocation)}` : ""}</span>;
                  })}
                </div>
              </div>

              <div className="openingStep">
                <label><input type="checkbox" checked={cashOpen} readOnly /> Caja abierta por cajero/encargado</label>
                {!cashOpen && canCashier && <button className="ghost compact" onClick={onOpenCash}>Ir a abrir caja</button>}
                <label><input type="checkbox" checked={erpReady} disabled={teamRequired || !canCashier || !cashOpen || !managerAuthorized || opened} onChange={(event) => onUpdate(branch, { erpReady: event.target.checked, cashierAuthorizedAt: event.target.checked ? new Date().toISOString() : undefined, cashierAuthorizedById: event.target.checked ? user.id : undefined, openedAt: undefined, openedById: undefined, doorsOpenedAt: undefined, doorsOpenedById: undefined })} /> {teamRequired ? "ERP Visorus preparado por el encargado de equipos" : "2. Cajero autoriza apertura (caja + sistema ERP Visorus)"} {check.erpReady && check.cashierAuthorizedAt && <small>{new Date(check.cashierAuthorizedAt).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })} · {collaborators.find((employee) => employee.id === check.cashierAuthorizedById)?.name ?? check.cashierAuthorizedById}</small>}</label>
              </div>

              <div className="openingStep">
                <label><input type="checkbox" checked={systemsReady} disabled={teamRequired || !canManage || opened} onChange={(event) => onUpdate(branch, { systemsReady: event.target.checked, ...resetOpening })} /> Sistema, POS, impresora e internet funcionales</label>
                <label><input type="checkbox" checked={check.processComplete} disabled={!canOpen || opened} onChange={(event) => onUpdate(branch, { processComplete: event.target.checked, ...resetOpening })} /> Proceso completo de seguridad y apertura</label>
              </div>

              {branch !== "Matriz" && managerAuthorized && cashierAuthorized && !doorsOpen && (
                <p className="ok">🔓 Indicación para todo el personal: abrir cortinas y puertas.</p>
              )}
              {!opened && canOpen && <button className="primary" disabled={!readyToOpenDoors} onClick={async () => { const openingLocation = await checkStoreLocation(branch); const openedAt = new Date().toISOString(); onUpdate(branch, { doorsOpenedAt: openedAt, doorsOpenedById: user.id, openedAt, openedById: user.id, openingLocation }); }}>{teamRequired ? "Confirmar apertura al público de Matriz" : "3. Confirmar cortinas y puertas abiertas"}</button>}
              {opened && (
                <p className={onTime ? "ok" : "warn"}>
                  Abrió {collaborators.find((employee) => employee.id === check.doorsOpenedById)?.name ?? check.doorsOpenedById}
                  {onTime ? ` · Apertura puntual (${branch === "Sucursal Centro" ? "8:45–9:00" : "8:00–8:15"}): se reconoció con +1 punto a quien participó y al personal ya registrado.` : " · Apertura fuera de su ventana: no aplica reconocimiento."}
                  <br />Ubicación: {locationLabel(check.openingLocation)}{check.openingLocation?.accuracyM ? ` · precisión ±${Math.round(check.openingLocation.accuracyM)} m` : ""}
                </p>
              )}

              {opened && !closed && (
                <>
                  <strong className="openingSectionLabel">Cierre</strong>
                  <div className="openingStep">
                    <label><input type="checkbox" checked={managerClosingAuthorized} readOnly /> 1. Gerente de tienda autoriza cierre {managerClosingAuthorized && <small>{new Date(check.managerClosingAuthorizedAt!).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })} · {collaborators.find((employee) => employee.id === check.managerClosingAuthorizedById)?.name ?? check.managerClosingAuthorizedById}</small>}</label>
                    {!managerClosingAuthorized && canManage && <button className="ghost compact" onClick={() => onUpdate(branch, { managerClosingAuthorizedAt: new Date().toISOString(), managerClosingAuthorizedById: user.id })}>Autorizar cierre</button>}
                  </div>
                  <div className="openingStep">
                    <label><input type="checkbox" checked={cashCutSubmitted} readOnly /> Corte de caja del día capturado</label>
                    {!cashCutSubmitted && canCashier && <button className="ghost compact" onClick={onOpenCash}>Ir a hacer corte de caja</button>}
                    <label><input type="checkbox" checked={Boolean(check.cashierClosingAuthorizedAt)} disabled={!canCashier || !cashCutSubmitted || !managerClosingAuthorized} onChange={(event) => onUpdate(branch, { cashierClosingAuthorizedAt: event.target.checked ? new Date().toISOString() : undefined, cashierClosingAuthorizedById: event.target.checked ? user.id : undefined, closedAt: undefined, closedById: undefined })} /> 2. Cajero autoriza cierre (corte entregado) {check.cashierClosingAuthorizedAt && <small>{new Date(check.cashierClosingAuthorizedAt).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })} · {collaborators.find((employee) => employee.id === check.cashierClosingAuthorizedById)?.name ?? check.cashierClosingAuthorizedById}</small>}</label>
                  </div>
                  {readyToClose && (
                    <p className="warn">🔒 Indicación para todo el personal: cerrar cortinas y puertas.</p>
                  )}
                  {canManage && <button className="primary" disabled={!readyToClose} onClick={() => onUpdate(branch, { closedAt: new Date().toISOString(), closedById: user.id })}>3. Confirmar cortinas y puertas cerradas</button>}
                </>
              )}
              {closed && <p className="muted">Cerró {collaborators.find((employee) => employee.id === check.closedById)?.name ?? check.closedById} · {new Date(check.closedAt!).toLocaleTimeString("es-MX", { timeZone: "America/Mexico_City" })}</p>}
            </div>
          );
        })}
      </div>
    </article>
  );
}

function SlaReviewPanel({ user, collaborators, tasks, runs, reviews, onReview }: { user: Employee; collaborators: Employee[]; tasks: DailyTask[]; runs: ActivityRun[]; reviews: SlaReview[]; onReview: (sourceType:SlaReview["sourceType"],sourceId:string,employeeId:string,decision:SlaReview["decision"],note:string)=>void }) {
  const canDecide = canGovern(user) || ["GERENTE_TIENDA","ADMIN_TIENDA","JEFE_AREA"].includes(user.role);
  const incidents = [...tasks.map((task)=>({sourceType:"Tarea" as const,id:task.id,employeeId:task.employeeId,title:task.title,scheduled:`${task.start}-${task.end}`,startedAt:task.startedAt!,limit:task.slaMinutes??60,instructions:task.notes})),...runs.map((run)=>({sourceType:"Actividad" as const,id:run.id,employeeId:run.employeeId,title:run.title,scheduled:`${run.scheduledStart}-${run.scheduledEnd}`,startedAt:run.startedAt!,limit:run.slaMinutes,instructions:run.evidence?`Evidencia requerida: ${run.evidence}`:"Sin evidencia indicada"}))];
  return <article className="wide panelCard slaReviewPanel"><div className="sectionHead"><div><h2>Revisión de SLA vencidos</h2><span>Ningún vencimiento afecta la calificación hasta que un responsable lo revise.</span></div><strong>{incidents.length} pendiente(s)</strong></div><div className="stack">{incidents.map((incident)=><SlaReviewItem key={`${incident.sourceType}-${incident.id}`} incident={incident} employeeName={collaborators.find((employee)=>employee.id===incident.employeeId)?.name??incident.employeeId} canDecide={canDecide} onReview={onReview}/>)}</div>{incidents.length===0&&<p className="muted">No existen SLA pendientes de revisión.</p>}{reviews.length>0&&<div className="taskList"><h3>Decisiones de hoy</h3>{reviews.slice().reverse().map((review)=><div className="taskRow" key={review.id}><span>{collaborators.find((employee)=>employee.id===review.employeeId)?.name??review.employeeId}<small>{review.sourceType} · revisó {collaborators.find((employee)=>employee.id===review.reviewedById)?.name??review.reviewedById}</small></span><span>{review.note}</span><strong className={review.scoreImpact<0?"danger":"ok"}>{review.decision} · {review.scoreImpact} punto</strong></div>)}</div>}</article>;
}

function SlaReviewItem({incident,employeeName,canDecide,onReview}:{incident:{sourceType:SlaReview["sourceType"];id:string;employeeId:string;title:string;scheduled:string;startedAt:string;limit:number;instructions:string};employeeName:string;canDecide:boolean;onReview:(sourceType:SlaReview["sourceType"],sourceId:string,employeeId:string,decision:SlaReview["decision"],note:string)=>void}) {
  const [expanded,setExpanded]=useState(false);const [note,setNote]=useState("");
  return <div className="slaIncident"><button type="button" className="slaIncidentHead" onClick={()=>setExpanded((value)=>!value)}><span><strong>{employeeName}</strong><small>{incident.sourceType} · {incident.scheduled}</small></span><span>{incident.title}</span><strong className="danger">Vencida · {formatElapsed(incident.startedAt)}</strong></button>{expanded&&<div className="slaIncidentBody"><p><strong>Instrucciones:</strong> {incident.instructions}</p><p><strong>Límite autorizado:</strong> {incident.limit} minutos.</p>{canDecide&&<><textarea value={note} onChange={(event)=>setNote(event.target.value)} placeholder="Motivo obligatorio de la decisión"/><div className="taskActions"><button type="button" className="ghost" disabled={note.trim().length<10} onClick={()=>onReview(incident.sourceType,incident.id,incident.employeeId,"Justificada",note)}>Justificar · sin afectar</button><button type="button" className="ghost danger" disabled={note.trim().length<10} onClick={()=>onReview(incident.sourceType,incident.id,incident.employeeId,"Incumplimiento",note)}>Cerrar con -1 punto</button></div></>}</div>}</div>;
}

export default App;

function StoreOverview({ day }: { day: string }) {
  const [overview, setOverview] = useState<{branch: string; status: string; people: {name: string; roleLabel: string}[]}[]>([]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!supabase) return;
      const {data, error} = await supabase.rpc("store_general_overview");
      if (active && !error) setOverview(data ?? []);
    };
    void refresh();
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail?.error && ["xoxo.collaborators", "xoxo.workLocations", "xoxo.attendance", "xoxo.storeOpeningChecks"].includes(detail?.key)) void refresh();
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("xoxo-sync", onSync);
    window.addEventListener("centro-refresh", refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("xoxo-sync", onSync); window.removeEventListener("centro-refresh", refresh); };
  }, [day]);
  return <article className="panelCard noPrint"><div className="sectionHead"><h2>Operación de las tiendas</h2><span>Estado general y compañeros laborando</span></div>{overview.length ? <div className="grid two">{overview.map(store => <div key={store.branch}><strong>{store.branch} · {store.status}</strong><p>{store.people.length ? store.people.map(person => `${person.name} (${person.roleLabel})`).join(", ") : "Sin compañeros registrados laborando"}</p></div>)}</div> : <p className="muted">El estado general aún no está disponible.</p>}</article>;
}

function StoreBranchOptions({user, corporate = false}: {user: Employee; corporate?: boolean}) {
  return canViewAll(user) ? <>{corporate && <option>Corporativo</option>}<option>Matriz</option><option>Sucursal Centro</option></> : <option>{user.branch}</option>;
}

