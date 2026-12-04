import {NotionCalendarActivity} from '@/types/anfeta';
import {mexicoDate,mexicoMinutes} from './calendarPresentation';
import {normalizePerson} from './identityNormalizer';
import {isFtfReminder} from './progressKpis';
import {workflowState, isTerminadoHoyStatus} from './activityWorkflow';
import {isTemporaryCalendarResponse} from './calendarEntryPolicy';
import {dailyActivityChecks} from '../lib/dailyChecklist';

export function canViewFtfDashboard(user:string){
  const norm = normalizePerson(user);
  return Boolean(norm && norm !== 'Sin asignar');
}

function isSuspendedActivity(a: NotionCalendarActivity): boolean {
  return Boolean(a.isSuspended || workflowState(a.status, a.title) === 'suspended');
}

function effectiveActivityOwner(a: NotionCalendarActivity): string {
  const wf = workflowState(a.status, a.title);
  const rawOrig =
    a.reviewFlow?.OriginalPerson ||
    (a.originalPerson && a.originalPerson !== '—' ? a.originalPerson : '');
  if (rawOrig) {
    const orig = normalizePerson(String(rawOrig));
    const current = normalizePerson(a.person);
    const reviewer = normalizePerson(
      String(a.reviewFlow?.ReviewAssignee || (a.reviewFlow as any)?.Reviewer || '')
    );
    if (
      orig &&
      orig !== 'Sin asignar' &&
      (wf === 'review' ||
        (wf === 'completed' &&
          (!reviewer || reviewer === 'Sin asignar' || current === reviewer || current === 'Sin asignar')))
    ) {
      return orig;
    }
  }
  return normalizePerson(a.person);
}

function isEligibleDayActivity(a: NotionCalendarActivity, name: string, day: string): boolean {
  return Boolean(
    a.start &&
      ((!a.isReviewMirror && !a.isHandoffMirror) || Boolean(a.isDaySnapshot)) &&
      !isFtfReminder(a) &&
      !isTemporaryCalendarResponse(a) &&
      effectiveActivityOwner(a) === name &&
      mexicoDate(a.start) === day
  );
}

function isCompletedForDayActivity(a: NotionCalendarActivity, day: string): boolean {
  if (a.isDaySnapshot || a.completedForDay || isTerminadoHoyStatus(a.status)) return true;
  if (a.checklistTotal > 0) {
    return dailyActivityChecks(a, day).completedForDay;
  }
  return false;
}

function activityHours(a: NotionCalendarActivity): number {
  if (!a.start) return 0.5;
  const start = Date.parse(a.start);
  const end = Date.parse(a.end || a.start);
  if (!Number.isFinite(start)) return 0.5;
  const diff = (end - start) / 3600000;
  return diff > 0 && diff <= 14 ? diff : 0.5;
}

function sumHours(list: NotionCalendarActivity[]): number {
  return Number(list.reduce((sum, a) => sum + activityHours(a), 0).toFixed(1));
}

function ftfRecordedTime(record: any, day: string, now: Date): string | null {
  if (!record) return null;
  // Morning FTF agenda review block must NOT count as final Cierre unless an explicit cierre/final block exists.
  if (record.source === 'pending-ftf-block' && !record.ftfFinalBlockCompletedAt && record.timeKind !== 'confirmed') {
    return null;
  }
  const time = record.timeKind === 'confirmed'
    ? record.ftfFinalBlockCompletedAt || record.completedAt || record.updated
    : record.observedAt || record.updated;
  const timestamp = Date.parse(time || '');
  if (record.timeKind !== 'confirmed' && !record.observedAt && time && mexicoMinutes(time) === 0) return null;
  return Number.isFinite(timestamp) && timestamp <= now.getTime() && mexicoDate(time) === day ? time : null;
}

export type MealBreakWindow = {
  enabled: boolean;
  startHour: number;
  startMinute?: number;
  endHour: number;
  endMinute?: number;
};

export function resolvePersonMealBreak(
  personName: string,
  mealBreaksByPerson?: Record<string, MealBreakWindow>
): MealBreakWindow | null {
  const norm = normalizePerson(personName);
  const custom = mealBreaksByPerson?.[norm];
  if (custom) return custom.enabled ? custom : null;
  if (norm === 'Neftali' || norm === 'Edwin') {
    return { enabled: true, startHour: 13, startMinute: 0, endHour: 14, endMinute: 0 };
  }
  return null;
}

function mealBreakTimestampRange(day: string, mealBreak?: MealBreakWindow | null): { start: number; end: number; minutes: number } | null {
  if (!mealBreak?.enabled) return null;
  const sh = Math.max(0, Math.min(23, Math.trunc(mealBreak.startHour)));
  const sm = Math.max(0, Math.min(59, Math.trunc(mealBreak.startMinute || 0)));
  const eh = Math.max(0, Math.min(23, Math.trunc(mealBreak.endHour)));
  const em = Math.max(0, Math.min(59, Math.trunc(mealBreak.endMinute || 0)));
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  if (endMin <= startMin) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const start = Date.parse(`${day}T${pad(sh)}:${pad(sm)}:00-06:00`);
  const end = Date.parse(`${day}T${pad(eh)}:${pad(em)}:00-06:00`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return { start, end, minutes: endMin - startMin };
}

export function ftfPendingAssignmentMinutes(
  day: string,
  activities: NotionCalendarActivity[],
  mealBreak?: MealBreakWindow | null
) {
  const from = Date.parse(day + 'T10:00:00-06:00');
  const until = Date.parse(day + 'T18:00:00-06:00');
  const eligible = activities
    .filter(activity => !activity.isSuspended && workflowState(activity.status, activity.title) !== 'suspended');
  const intervals = eligible
    .map(activity => ({
      start: Math.max(from, Date.parse(activity.start)),
      end: Math.min(until, Date.parse(activity.end)),
    }))
    .filter(({start, end}) => end > start);

  // Solo contar la hora de comida como cobertura dentro de 10:00-18:00 cuando existen actividades activas ese día
  if (eligible.length > 0) {
    const mealRange = mealBreakTimestampRange(day, mealBreak);
    if (mealRange) {
      const mStart = Math.max(from, mealRange.start);
      const mEnd = Math.min(until, mealRange.end);
      if (mEnd > mStart) intervals.push({ start: mStart, end: mEnd });
    }
  }

  intervals.sort((a, b) => a.start - b.start);

  let covered = 0;
  let cursor = from;
  for (const {start, end} of intervals) {
    if (end <= cursor) continue;
    covered += end - Math.max(start, cursor);
    cursor = end;
  }
  return Math.max(0, Math.round((until - from - covered) / 60000));
}

export function shiftFtfDate(day: string, days: number) {
  return new Date(Date.parse(day + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export function ftfWeekStart(day: string) {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return shiftFtfDate(day, -((weekday + 6) % 7));
}

export type FtfPresenceDay = {
  day: string;
  person: string;
  firstSeen: string;
  lastSeen: string;
};

export function buildFtfWeek(
  actor: string,
  start: string,
  people: Parameters<typeof buildFtfDashboard>[2],
  activities: NotionCalendarActivity[],
  records: Record<string, any>,
  presence: FtfPresenceDay[],
  now = new Date(),
  mealBreaksByPerson?: Record<string, MealBreakWindow>,
) {
  const today = mexicoDate(now);
  const signals = new Map(presence.map(row => [row.day + ':' + row.person, row]));
  const days = Array.from({length: 7}, (_, index) => shiftFtfDate(start, index))
    .filter(day => day <= today)
    .map(day => {
      const report = buildFtfDashboard(actor, day, people, activities, records, now, presence, mealBreaksByPerson);
      const weekend = [0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay());
      return {
        day,
        people: report.people.map(person => {
          const signal = signals.get(day + ':' + person.name);
          const recordedAt = person.completedAt;
          const personActivities = activities.filter(activity =>
            isEligibleDayActivity(activity, person.name, day) && !isSuspendedActivity(activity)
          );
          const ftfVerifiedMinutes = personActivities
            .filter(a => a.ftfAvailable && a.ftfVerified)
            .reduce((sum, a) => sum + Math.max(0, (Date.parse(a.end || a.start) - Date.parse(a.start)) / 60000), 0);
          const completedMinutes = personActivities
            .filter(a => a.isFinalized || workflowState(a.status, a.title) === 'completed' || workflowState(a.status, a.title) === 'review')
            .reduce((sum, a) => sum + Math.max(0, (Date.parse(a.end || a.start) - Date.parse(a.start)) / 60000), 0);

          let agenda10Status = 'Sin evidencia';
          if (weekend) {
            agenda10Status = 'Sin jornada';
          } else if (day === today) {
            agenda10Status = person.pendingAssignmentMinutes === 0 ? 'Lista para 10:00' : 'Pendientes por asignar';
          }

          return {
            name: person.name,
            firstSeen: signal?.firstSeen ?? null,
            lastSeen: signal?.lastSeen ?? null,
            recordedAt,
            timeKind: recordedAt ? person.timeKind === 'confirmed' ? 'confirmed' : 'observed' : null,
            verified: person.verified,
            total: person.total,
            pendingAssignmentMinutes: weekend ? null : person.pendingAssignmentMinutes,
            agenda10Status,
            workdayHours: weekend ? null : 8.0,
            productiveGoalHours: weekend ? null : 6.5,
            ftfVerifiedMinutes,
            completedMinutes,
            assignedHours: person.assignedHours,
            completedHours: person.completedHours,
            workCompletedHours: person.workCompletedHours,
            reviewHours: person.reviewHours,
            inProgressHours: person.inProgressHours,
            expiredUnfinishedCount: person.expiredUnfinishedCount,
            afterCutoffHours: person.afterCutoffHours,
            status: person.status,
            late: person.late,
            completedAt: person.completedAt,
            ftfBlockCompletedAt: person.ftfBlockCompletedAt,
            lastActivityEdited: person.lastActivityEdited,
          };
        }),
      };
    });
  return {start, end: shiftFtfDate(start, 6), days};
}

export function buildFtfDashboard(actor:string,day:string,people:{name:string;alias?:string;role?:string}[],activities:NotionCalendarActivity[],records:Record<string,any>,now=new Date(),presence: FtfPresenceDay[] = [], mealBreaksByPerson?: Record<string, MealBreakWindow>, ftfBlockTimesByPerson?: Record<string, string>) {
  if(!canViewFtfDashboard(actor))throw Error('Inicia sesión para consultar la bitácora del equipo.');
  const cutoff=Date.parse(day+'T18:00:00-06:00');
  const team=[...new Map(people.map(p=>[normalizePerson(p.name),p])).values()];
  const signals = new Map(presence.map(row => [row.day + ':' + row.person, row]));

  // Cálculo de días hábiles transcurridos en la semana (Lunes a Viernes) y meta de 6.5h diarias efectivas
  const dayDate = new Date(day + 'T12:00:00-06:00');
  const rawDayOfWeek = Number.isFinite(dayDate.getTime()) ? dayDate.getDay() : 1;
  const workDaysElapsed = rawDayOfWeek === 0 ? 5 : Math.min(5, Math.max(1, rawDayOfWeek));
  const weeklyTargetPerPerson = Number((workDaysElapsed * 6.5).toFixed(1));
  
  const rows=team.filter(p=>normalizePerson(p.name)!=='Emmanuel'&&normalizePerson(p.name)!=='Sin asignar').map(person=>{
    const name=normalizePerson(person.name),unique=new Map<string,NotionCalendarActivity>(),suspendedMap=new Map<string,NotionCalendarActivity>();
    for(const activity of activities){
      if(!isEligibleDayActivity(activity,name,day)||mexicoMinutes(activity.start)>=1080)continue;
      const dedupeKey = String(activity.originalPageId || activity.pageId).replace(/-/g, '').toLowerCase();
      if(isSuspendedActivity(activity)){
        suspendedMap.set(dedupeKey,activity);
        continue;
      }
      const existing = unique.get(dedupeKey);
      if(!existing || (existing.isDaySnapshot && !activity.isDaySnapshot)){
        unique.set(dedupeKey,activity);
      }
    }
    const all=[...unique.values()].sort((a,b)=>a.start.localeCompare(b.start));
    const suspendedActivities=[...suspendedMap.values()].sort((a,b)=>a.start.localeCompare(b.start));
    const isFulfilledForFtf = (a: NotionCalendarActivity) => {
      const wf = workflowState(a.status, a.title);
      return Boolean(
        a.isDaySnapshot ||
          wf === 'review' ||
          wf === 'completed' ||
          isCompletedForDayActivity(a, day) ||
          (a.ftfAvailable && a.ftfVerified)
      );
    };
    const pending = all.filter(a => !isFulfilledForFtf(a));
    const verifiedActivities = all.filter(a => isFulfilledForFtf(a));
    const completedWorkActivities = all.filter(
      a =>
        workflowState(a.status, a.title) === 'completed' ||
        (workflowState(a.status, a.title) !== 'review' && isCompletedForDayActivity(a, day))
    );
    const reviewActivities = all.filter(a => !a.isDaySnapshot && workflowState(a.status, a.title) === 'review');
    const inProgressActivities = all.filter(a => {
      if (isCompletedForDayActivity(a, day)) return false;
      const wf = workflowState(a.status, a.title);
      if (wf === 'pending') return true;
      return wf === 'unknown' && !(a.ftfAvailable && a.ftfVerified);
    });
    const pendingCheckValidationActivities = all.filter(a => {
      if (workflowState(a.status, a.title) === 'completed') return false;
      if (!isCompletedForDayActivity(a, day)) return false;
      if (isTerminadoHoyStatus(a.status)) return true;
      const daily = dailyActivityChecks(a, day);
      const pendingFuture = Number(a.pendingFutureChecksCount ?? daily.pendingFutureCount ?? 0);
      return Boolean(a.pendingCheckValidation) || pendingFuture > 0;
    });
    const pendingCheckValidationSummary = pendingCheckValidationActivities
      .map(a => {
        const future = Number(a.pendingFutureChecksCount ?? dailyActivityChecks(a, day).pendingFutureCount ?? 0);
        const label = a.domain || a.shortTitle || 'Actividad';
        return future > 0
          ? `${label} (${future} checks futuros)`
          : isTerminadoHoyStatus(a.status)
            ? `${label} (terminado por hoy · pendiente cierre)`
            : label;
      })
      .join(' · ');
    const expiredUnfinishedActivities = inProgressActivities.filter(a => {
      const endMs = Date.parse(a.end || a.start);
      return Number.isFinite(endMs) && endMs <= now.getTime();
    });

    const mealBreak = resolvePersonMealBreak(name, mealBreaksByPerson);
    const mealBreakRange = all.length > 0 ? mealBreakTimestampRange(day, mealBreak) : null;
    const pendingAssignmentMinutes = ftfPendingAssignmentMinutes(day, all, mealBreak);
    const assignedHours = sumHours(all);
    const workCompletedHours = sumHours(completedWorkActivities);
    const reviewHours = sumHours(reviewActivities);
    const inProgressHours = sumHours(inProgressActivities);
    const ftfVerifiedHours = sumHours(verifiedActivities);
    const suspendedHours = sumHours(suspendedActivities);
    // Solo horas realmente terminadas (zR/tuzR) o enviadas a revisión (rtuzR) cuentan como avance real; "Por hacer" NO es terminada
    const completedHours = Number((workCompletedHours + reviewHours).toFixed(1));
    
    // Exact last modified time of non-suspended workday activities in Notion for this person ON THIS DAY
    const lastActivityEdited = all
      .map(a => (a as any).serverModified || (a as any).lastEdited || (a as any).last_edited_time)
      .filter(v => v && Number.isFinite(Date.parse(v)) && mexicoDate(v) === day)
      .sort()
      .at(-1) || null;

    const firstActivityStart = all
      .map(a => a.start)
      .filter(Boolean)
      .sort()
      .at(0) || null;

    const signal = signals.get(day + ':' + name);
    const firstSeen = signal?.firstSeen || null;
    const presenceLastSeen = signal?.lastSeen || null;

    // 1ª señal real: únicamente presencia/login real en ANFETA (no inventar horario desde calendario)
    const firstSignal = firstSeen || null;

    // Última señal: último latido real en ANFETA (o edición en Notion solo si tuvo conexión real ese día)
    const lastCandidates = [presenceLastSeen, firstSeen ? lastActivityEdited : null].filter(
      (v): v is string => Boolean(v && Number.isFinite(Date.parse(v)))
    );
    lastCandidates.sort();
    const lastSignal = lastCandidates.at(-1) || null;

    // Include activities from 18:00 onwards so the 18:00–18:29 closing window never falls into a dead zone
    const afterCutoffActivities = activities.filter(activity =>
      isEligibleDayActivity(activity, name, day) &&
      !isSuspendedActivity(activity) &&
      mexicoMinutes(activity.start) >= 1080
    );
    const activityOvertimeHours = firstSeen ? sumHours(afterCutoffActivities) : 0;
    const presenceOvertimeMin = presenceLastSeen && mexicoDate(presenceLastSeen) === day
      ? Math.max(0, mexicoMinutes(presenceLastSeen) - 1110)
      : 0;
    const afterCutoffHours = Number(Math.max(activityOvertimeHours, presenceOvertimeMin / 60).toFixed(1));

    const record=records['ftf:'+day+':'+name],stamp=Date.parse(record?.updated||'');
    const isMorningBlockOnly = record?.source === 'pending-ftf-block' && !record?.ftfFinalBlockCompletedAt && record?.timeKind !== 'confirmed';
    const validRecord=record?.person===name&&record?.date===day&&Number.isFinite(stamp)&&mexicoDate(record.updated)===day&&stamp<=now.getTime();
    
    const completedAt = validRecord
      ? ftfRecordedTime(record, day, now)
      : null;

    const directBlockTime = ftfBlockTimesByPerson?.[name];
    const ftfBlockCompletedAt =
      (directBlockTime && Number.isFinite(Date.parse(directBlockTime)) && mexicoDate(directBlockTime) === day
        ? directBlockTime
        : null) ||
      (validRecord && typeof record?.ftfBlockCompletedAt === 'string' && mexicoDate(record.ftfBlockCompletedAt) === day
        ? record.ftfBlockCompletedAt
        : null);

    const lateStamp = completedAt ? Date.parse(completedAt) : stamp;
    const late = !!completedAt && Number.isFinite(lateStamp) && lateStamp > cutoff;
    const hasOpenWork = inProgressActivities.length > 0;
    const closingAfter1700 = Boolean(completedAt && mexicoMinutes(completedAt) >= 1020);
    const validClosingRecord =
      validRecord &&
      !isMorningBlockOnly &&
      (!hasOpenWork || record?.timeKind === 'confirmed' || closingAfter1700 || now.getTime() >= cutoff);
    const status = !all.length
      ? 'empty'
      : pending.length > 0 || (hasOpenWork && !validClosingRecord)
      ? 'pending'
      : validClosingRecord
      ? 'complete'
      : 'unconfirmed';
    return {
      ...person,
      name,
      total:all.length,
      verified:all.length-pending.length,
      pending,
      allActivities: all,
      completedActivities: completedWorkActivities,
      reviewActivities,
      inProgressActivities,
      expiredUnfinishedActivities,
      expiredUnfinishedCount: expiredUnfinishedActivities.length,
      suspendedActivities,
      completedAt,
      ftfBlockCompletedAt,
      late,
      timeKind:record?.timeKind||'observed',
      status,
      assignedHours,
      pendingAssignmentMinutes,
      mealBreak: mealBreak?.enabled
        ? {
            enabled: true,
            startHour: mealBreak.startHour,
            startMinute: mealBreak.startMinute || 0,
            endHour: mealBreak.endHour,
            endMinute: mealBreak.endMinute || 0,
            minutes: mealBreakRange?.minutes || Math.max(0, (mealBreak.endHour * 60 + (mealBreak.endMinute || 0)) - (mealBreak.startHour * 60 + (mealBreak.startMinute || 0))),
          }
        : null,
      completedHours,
      workCompletedHours,
      pendingCheckValidationCount: pendingCheckValidationActivities.length,
      pendingCheckValidationSummary,
      reviewHours,
      inProgressHours,
      ftfVerifiedHours,
      suspendedHours,
      afterCutoffHours,
      lastActivityEdited,
      firstActivityStart,
      firstSeen,
      presenceLastSeen,
      firstSignal,
      lastSignal,
    };
  });
  
  const totalAssignedHours = Number(rows.reduce((sum, p) => sum + (p.assignedHours || 0), 0).toFixed(1));
  const totalCompletedHours = Number(rows.reduce((sum, p) => sum + (p.completedHours || 0), 0).toFixed(1));
  const initialTime = '10:00';
  const finalTime = '18:00';
  const jornadaHours = 8;

  return {
    day,
    cutoff:'18:00',
    updatedAt:now.toISOString(),
    deadlinePassed:now.getTime()>cutoff,
    people:rows,
    completed:rows.filter(p=>p.status==='complete'&&!p.late).length,
    late:rows.filter(p=>p.status==='complete'&&p.late).length,
    pending:rows.filter(p=>p.status==='pending').length,
    unconfirmed:rows.filter(p=>p.status==='unconfirmed').length,
    empty:rows.filter(p=>p.status==='empty').length,
    totalAssignedHours,
    totalCompletedHours,
    initialTime,
    finalTime,
    jornadaHours,
    workDaysElapsed,
    weeklyTargetPerPerson,
  };
}
