import {isTemporaryCalendarResponse} from './calendarEntryPolicy';
import {dailyActivityChecks} from '../lib/dailyChecklist';
import {mexicoDate} from './calendarPresentation';
import { NotionCalendarActivity, DailyProgressKPIs } from "@/types/anfeta";
import { workflowState, isTerminadoHoyStatus } from './activityWorkflow';
import { normalizePerson } from "./identityNormalizer";

export function isFtfActivity(title: string) {
  const t = title || '';
  if (/(?<![\p{L}\p{Nd}_])(?:ftf|fftf)(?![\p{L}\p{Nd}_])/iu.test(t)) return true;
  if (!/(?<![\p{L}\p{Nd}_])ccale(?![\p{L}\p{Nd}_])/iu.test(t)) return false;
  const hasExplicitFtfMarker = /0000000|nnoti|mover al terminar|recordatorio/iu.test(t);
  if (hasExplicitFtfMarker) return true;
  // Bracketed tool tags like [CCALE MMOVE ...] or hyphenated keyword chains like
  // --PPANT-MMODA-CCALE-AANFE on client/project tasks are real work, not FTF reminders.
  if (/\[[^\]]*\bccale\b[^\]]*\]/iu.test(t)) return false;
  if (/(?:--?[a-z0-9]{3,}-|\b[a-z0-9]{3,}-)ccale\b|\bccale-[a-z0-9]{3,}\b/iu.test(t)) return false;
  return true;
}
export function isFtfReminder(activity:Pick<NotionCalendarActivity,'title'|'shortTitle'>){return isFtfActivity(activity.title)||isFtfActivity(activity.shortTitle);}
/** Reminders stay visible; this helper is only for workload and progress. */
export function countedCalendarActivities(activities:NotionCalendarActivity[]){return activities.filter(a=>!isTemporaryCalendarResponse(a)&&((!a.isReviewMirror&&!a.isHandoffMirror)||Boolean(a.isDaySnapshot))&&!isFtfReminder(a));}
export function executiveActivities(activities: NotionCalendarActivity[], day: string) {
  return countedCalendarActivities(activities).filter(a=>{const date=a.start?mexicoDate(a.start):day;const from=Date.parse(date+'T09:30:00-06:00'),to=Date.parse(date+'T18:00:00-06:00');return normalizePerson(a.person)!=='Sin asignar'&&!a.isSuspended&&workflowState(a.status,a.title)!=='suspended'&&Date.parse(a.end)>from&&Date.parse(a.start)<to;});
}
export function currentActivityRatio(a: NotionCalendarActivity,day=mexicoDate(a.start)) {
  if(a.isDaySnapshot||a.completedForDay||isTerminadoHoyStatus(a.status))return 1;
  if(a.checklistScanned&&a.checklistTotal>0){const daily=dailyActivityChecks(a,day);return daily.total?Math.max(0,Math.min(1,daily.done/daily.total)):0;}
  if(a.estimatedWorkMinutes>0)return Math.max(0,Math.min(1,(a.workedMinutes||0)/a.estimatedWorkMinutes));
  return ['review','completed'].includes(workflowState(a.status,a.title))?1:0;
}
export interface ActivityLagStatus {
  isLagging: boolean;
  isMissingChecklist: boolean;
  reason?: string;
}

export function evaluateLagStatus(
  activity: NotionCalendarActivity,
  currentTime: Date = new Date()
): ActivityLagStatus {
  if (activity.completedForDay || activity.isDaySnapshot || isTerminadoHoyStatus(activity.status)) {
    return { isLagging: false, isMissingChecklist: false };
  }
  const isPendingStatus = workflowState(activity.status, activity.title) === "pending";

  if (!isPendingStatus) {
    return { isLagging: false, isMissingChecklist: false };
  }

  const endParts = activity.end ? new Date(activity.end) : null;
  const isPastEnd = endParts ? currentTime.getTime() >= endParts.getTime() : false;

  if (!activity.checklistScanned || activity.checklistTotal === 0) {
    return {
      isLagging: false,
      isMissingChecklist: true,
      reason: "Dato faltante (sin checklist)",
    };
  }

  const dailyTotal = dailyActivityChecks(activity,mexicoDate(activity.start)).total;
  if (dailyTotal === 0) return { isLagging: false, isMissingChecklist: false };
  const progressTodayPct = currentActivityRatio(activity) * 100;


  if (isPastEnd && progressTodayPct < 33) {
    return {
      isLagging: true,
      isMissingChecklist: false,
      reason: `Rezago: ${Math.round(progressTodayPct)}% avance tras hora límite`,
    };
  }

  return { isLagging: false, isMissingChecklist: false };
}

export function computeDailyKPIs(
  activities: NotionCalendarActivity[],
  dateStr: string,
  now: Date = new Date()
): DailyProgressKPIs {
  activities = executiveActivities(activities,dateStr);
  let scheduledMinutes = 0;
  let progressMinutes = 0;
  let currentMinutes = 0;
  let laggingCount = 0;
  let reviewCount = 0;
  let completedCount = 0;
  let missingChecklistCount = 0;

  for (const act of activities) {
    const startD = act.start ? new Date(act.start).getTime() : 0;
    const endD = act.end ? new Date(act.end).getTime() : 0;
    const durMin = endD > startD ? Math.round((endD - startD) / 60000) : 60;

    scheduledMinutes += durMin;
    const actRatio = act.checklistItems ? currentActivityRatio(act, dateStr) : (act.checklistScanned && act.checklistTotal > 0 ? Math.max(0, Math.min(1, act.checklistCompleted / act.checklistTotal)) : currentActivityRatio(act, dateStr));
    currentMinutes += durMin * actRatio;

    const lag = evaluateLagStatus(act, now);
    if (lag.isLagging) laggingCount++;
    if (lag.isMissingChecklist) missingChecklistCount++;

    if (workflowState(act.status, act.title) === "review" || (workflowState(act.status, act.title) === "unknown" && act.isCompletedForReview)) {
      reviewCount++;
    }
    const dailyChecks = dailyActivityChecks(act, dateStr);
    const completedTodayFlag = Boolean(act.completedForDay || act.isDaySnapshot || isTerminadoHoyStatus(act.status) || dailyChecks.completedForDay);
    if (workflowState(act.status, act.title) === "completed" || completedTodayFlag || (workflowState(act.status, act.title) === "unknown" && act.isFinalized)) {
      completedCount++;
    }

    const pctToday = completedTodayFlag
      ? 100
      : act.checklistTotal > 0
      ? (dailyChecks.total > 0 ? (dailyChecks.done / dailyChecks.total) * 100 : 0)
      : act.isFinalized
      ? 100
      : 0;

    progressMinutes += durMin * (pctToday / 100);
  }

  const coveragePercentage =
    scheduledMinutes > 0
      ? Math.round((progressMinutes / scheduledMinutes) * 100)
      : 0;

  return {
    date: dateStr,
    coveragePercentage,
    currentProgressPercentage: scheduledMinutes ? Math.round(currentMinutes / scheduledMinutes * 100) : 0,
    totalActivities: activities.length,
    laggingCount,
    reviewCount,
    completedCount,
    scheduledMinutes,
    progressMinutes: Math.round(progressMinutes),
    missingChecklistCount,
  };
}

export function getForecastStatus(
  act: NotionCalendarActivity,
  now: Date = new Date()
): string {
  const budget =
    act.estimatedWorkMinutes > 0 ? act.estimatedWorkMinutes : 60;
  const pct=currentActivityRatio(act)*100;
  const remainingMin = Math.max(0, budget - (budget * pct) / 100);

  if (remainingMin <= 0 || act.isFinalized) {
    return "Terminada según avance actual";
  }

  const endD = act.end ? new Date(act.end).getTime() : 0;
  const minutesLeftInSchedule = Math.max(
    0,
    Math.round((endD - now.getTime()) / 60000)
  );

  if (remainingMin <= minutesLeftInSchedule) {
    return "Sí puede terminar hoy dentro de su horario";
  }

  return "En riesgo: el restante ya no cabe hoy";
}

export function generateMarkdownReport(
  kpis: DailyProgressKPIs,
  activities: NotionCalendarActivity[]
): string {
  activities = executiveActivities(activities,kpis.date);
  const lines: string[] = [
    `# 📊 Reporte Ejecutivo de Avance Diario ANFETA`,
    `**Fecha:** ${kpis.date}`,
    `**Cobertura Total Ponderada:** ${kpis.coveragePercentage}% (${kpis.progressMinutes} min / ${kpis.scheduledMinutes} min)`,
    `**Resumen:** ${kpis.totalActivities} actividades | 🚨 ${kpis.laggingCount} rezagos | 🔍 ${kpis.reviewCount} revisión | ✅ ${kpis.completedCount} finalizadas`,
    ``,
    `Avance actual acumulado: ${kpis.currentProgressPercentage ?? 0}%. Ventana ejecutiva: 09:30–18:00; sin FTF ni suspendidas.`,
    `### Desglose de Actividades:`,
  ];

  if(activities.some(act=>act.checklistUnknownCompleted||act.checklistTimingEstimated))lines.push('Nota: los marcados externos sin fecha verificada no se atribuyen al día; sin Supabase la fecha usa la última edición y es estimada.');
  for (const act of activities) {
    const person = normalizePerson(act.person);
    const domain = act.domain || "general";
    const status = act.status || "P";
    const daily=dailyActivityChecks(act,kpis.date);
    const checks = `${daily.done}/${daily.total}`;
    lines.push(
      `- [${person}] **${domain}**: ${act.shortTitle || act.title} (${status}) — Checklist: ${checks}`
    );
  }

  return lines.join("\n");
}
