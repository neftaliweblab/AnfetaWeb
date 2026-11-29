import { normalizePerson, PERSON_ALIASES } from './identityNormalizer';
import { NotionCalendarActivity } from '@/types/anfeta';

export function isDirection(user: string) {
  const norm = normalizePerson(user);
  const actor = user.trim().toLowerCase();
  return norm === 'John' || norm === 'Neftali' || actor === 'jjohn' || actor === 'nneft';
}

export function isReviewer(user: string) {
  const norm = normalizePerson(user);
  const actor = user.trim().toLowerCase();
  return (
    isDirection(user) ||
    norm === 'Genaro' ||
    norm === 'John' ||
    norm === 'Isaias' ||
    actor === 'ggena' ||
    actor === 'jjohn' ||
    actor === 'iisai' ||
    actor === 'iisaia'
  );
}

export function isActivityLocked(activity: Partial<NotionCalendarActivity> & { IsAutomationLocked?: boolean }) {
  return !!(activity.isReviewMirror || activity.isDaySnapshot || activity.isLocked || activity.IsAutomationLocked || /Bloqueada_ANFETA/i.test(activity.title || ''));
}
export function canEditActivity(user: string, activity: Partial<NotionCalendarActivity>) {
  const actor = normalizePerson(user);
  const knownActor = Boolean(PERSON_ALIASES[actor]);
  return !isActivityLocked(activity) && knownActor;
}

export function scheduleAtDrop(activity: NotionCalendarActivity, date: string, minutes: number, snapMinutes = 15) {
  const duration = (Date.parse(activity.end) - Date.parse(activity.start)) / 60000;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 840) throw new Error('Duración fuera de la jornada 08:00–22:00.');
  const step = Number.isFinite(snapMinutes) && snapMinutes >= 5 && snapMinutes <= 60 && snapMinutes % 5 === 0 ? snapMinutes : 15;
  const maxStart = Math.max(480, Math.floor((1320 - duration) / step) * step);
  const startMinute = Math.max(480, Math.min(maxStart, 480 + Math.round(minutes / step) * step));
  const at = (value: number) => `${date}T${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}:00-06:00`;
  return { start: at(startMinute), end: at(startMinute + duration) };
}
