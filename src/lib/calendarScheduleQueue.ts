import { sameInstant } from './sameInstant';
import { normalizePerson } from '@/services/identityNormalizer';

export type ScheduleMoveStatus = 'queued' | 'saving' | 'verifying' | 'saved' | 'error';

export type ScheduleErrorKind =
  | 'conflict'
  | 'wait'
  | 'permission'
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'stale'
  | 'unknown';

export interface ScheduleMoveTarget {
  start: string;
  end: string;
  person?: string;
  allowOverlap?: boolean;
}

export interface CardMoveUiState {
  status: ScheduleMoveStatus;
  label: string;
  detail?: string;
  errorKind?: ScheduleErrorKind;
  canRetry?: boolean;
  seq: number;
  target?: ScheduleMoveTarget;
}

export interface ClassifiedScheduleError {
  kind: ScheduleErrorKind;
  title: string;
  message: string;
  canRetry: boolean;
  shouldVerifyPersisted: boolean;
  isConflict: boolean;
  code?: string;
  conflictTitle?: string;
  suggestedSlot?: { start: string; end: string };
}

export function formatScheduleRange(start?: string, end?: string): string {
  const s = typeof start === 'string' && start.length >= 16 ? start.slice(11, 16) : '';
  const e = typeof end === 'string' && end.length >= 16 ? end.slice(11, 16) : '';
  if (s && e) return `${s}–${e}`;
  return s || e || '';
}

export function isNoOpScheduleMove(
  current: { start?: string; end?: string; person?: string },
  target: { start: string; end: string; person?: string }
): boolean {
  const sameStart = sameInstant(current.start, target.start);
  const sameEnd = sameInstant(current.end, target.end);
  const samePerson =
    !target.person || normalizePerson(current.person || '') === normalizePerson(target.person);
  return sameStart && sameEnd && samePerson;
}

export function classifyScheduleError(error: any): ClassifiedScheduleError {
  const rawMsg = error instanceof Error ? error.message : String(error?.error || error || '');
  const code = String(error?.code || '').toUpperCase();
  const status = Number(error?.status || 0);
  const name = error instanceof Error ? error.name : '';

  if (code === 'SCHEDULE_CONFLICT' || /el horario se empalma con/i.test(rawMsg)) {
    return {
      kind: 'conflict',
      title: 'Empalme de horario',
      message: rawMsg || 'El horario propuesto coincide con otra actividad.',
      canRetry: false,
      shouldVerifyPersisted: false,
      isConflict: true,
      code: 'SCHEDULE_CONFLICT',
      conflictTitle: error?.conflictTitle,
      suggestedSlot: error?.suggestedSlot,
    };
  }

  if (
    code === 'TIMEOUT' ||
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    status === 504 ||
    /tardó demasiado|no confirmó el guardado a tiempo|timed out|aborted/i.test(rawMsg)
  ) {
    return {
      kind: 'timeout',
      title: 'Sin confirmación a tiempo',
      message:
        rawMsg ||
        'Notion tardó demasiado en responder. Vamos a comprobar si el cambio se guardó antes de reintentar.',
      canRetry: true,
      shouldVerifyPersisted: true,
      isConflict: false,
      code: code || 'TIMEOUT',
    };
  }

  if (
    code === 'SCHEDULE_BUSY' ||
    code === 'SCHEDULE_WAIT_TIMEOUT' ||
    code === 'ACTIVITY_SAVING' ||
    /otro horario|en fila|ya se está guardando|en otro dispositivo/i.test(rawMsg)
  ) {
    return {
      kind: 'wait',
      title: 'Guardado en espera agotado',
      message:
        rawMsg ||
        'Otro movimiento tardó demasiado en terminar. Espera unos segundos y vuelve a intentar.',
      canRetry: true,
      shouldVerifyPersisted: false,
      isConflict: false,
      code: code || 'SCHEDULE_BUSY',
    };
  }

  if (code === 'RATE_LIMITED' || status === 429 || /límite temporal|rate.?limit|429/i.test(rawMsg)) {
    const secs = Number(error?.retryAfterSeconds) || 0;
    return {
      kind: 'rate_limit',
      title: 'Límite temporal de Notion',
      message:
        secs > 0
          ? `Notion pidió esperar ${secs}s antes de guardar otro cambio. Vuelve a intentar.`
          : rawMsg || 'Notion alcanzó su límite temporal de solicitudes. Espera unos segundos y reintenta.',
      canRetry: true,
      shouldVerifyPersisted: false,
      isConflict: false,
      code: 'RATE_LIMITED',
    };
  }

  if (
    code === 'PERMISSION_DENIED' ||
    status === 401 ||
    status === 403 ||
    /no tiene permiso|bloqueada|histórica|credencial de notion|sin permisos/i.test(rawMsg)
  ) {
    return {
      kind: 'permission',
      title: 'Sin permiso para mover',
      message: rawMsg || 'No tienes permiso para cambiar el horario de esta actividad o está bloqueada.',
      canRetry: false,
      shouldVerifyPersisted: false,
      isConflict: false,
      code: 'PERMISSION_DENIED',
    };
  }

  if (code === 'STALE_ACTIVITY' || /cambió en otro dispositivo|cambió desde que/i.test(rawMsg)) {
    return {
      kind: 'stale',
      title: 'La actividad cambió',
      message: rawMsg || 'Esta actividad cambió en otra sesión. Se actualizó con el último estado.',
      canRetry: true,
      shouldVerifyPersisted: false,
      isConflict: false,
      code: 'STALE_ACTIVITY',
    };
  }

  if (
    error instanceof TypeError ||
    /failed to fetch|networkerror|network request failed|err_internet|conexión|offline/i.test(rawMsg)
  ) {
    return {
      kind: 'network',
      title: 'Error de conexión',
      message: 'No se pudo conectar con el servidor para guardar el horario. Revisa tu conexión y reintenta.',
      canRetry: true,
      shouldVerifyPersisted: false,
      isConflict: false,
      code: 'NETWORK_ERROR',
    };
  }

  return {
    kind: 'unknown',
    title: 'No se pudo guardar el horario',
    message: rawMsg || 'Ocurrió un problema inesperado al guardar en Notion.',
    canRetry: true,
    shouldVerifyPersisted: false,
    isConflict: false,
    code: code || undefined,
  };
}

export function reconcileTimedOutSchedule(
  target: ScheduleMoveTarget,
  persisted: { start?: string; end?: string; person?: string } | null | undefined
): 'persisted' | 'reverted' | 'unknown' {
  if (!persisted?.start) return 'unknown';
  const startMatches = sameInstant(persisted.start, target.start);
  const endMatches = !persisted.end || sameInstant(persisted.end, target.end);
  const personMatches =
    !target.person || normalizePerson(persisted.person || '') === normalizePerson(target.person);
  return startMatches && endMatches && personMatches ? 'persisted' : 'reverted';
}

export interface QueuedScheduleJob<TResult = boolean> {
  pageId: string;
  target: ScheduleMoveTarget;
  seq: number;
  run: (target: ScheduleMoveTarget, seq: number) => Promise<TResult>;
  resolve: (value: TResult) => void;
  reject: (reason?: any) => void;
}

export type ScheduleQueueRejectReason = 'ALREADY_SAVING' | 'QUEUE_FULL';

export class BoundedScheduleQueue<TResult = boolean> {
  readonly maxQueued: number;
  private activeJob: QueuedScheduleJob<TResult> | null = null;
  private queue: QueuedScheduleJob<TResult>[] = [];
  private draining = false;
  private seqCounter = 0;
  private onStateChange?: () => void;

  constructor(maxQueued = 8, onStateChange?: () => void) {
    this.maxQueued = Math.max(1, maxQueued);
    this.onStateChange = onStateChange;
  }

  nextSeq(): number {
    this.seqCounter += 1;
    return this.seqCounter;
  }

  isActive(pageId: string): boolean {
    return this.activeJob?.pageId === pageId;
  }

  isQueued(pageId: string): boolean {
    return this.queue.some(j => j.pageId === pageId);
  }

  hasPending(pageId: string): boolean {
    return this.isActive(pageId) || this.isQueued(pageId);
  }

  get activeCount(): number {
    return (this.activeJob ? 1 : 0) + this.queue.length;
  }

  get queuedIds(): string[] {
    return this.queue.map(j => j.pageId);
  }

  /**
   * Enqueues a schedule write in FIFO order.
   * - If the same card is currently saving, rejects immediately with ALREADY_SAVING (no duplicate write).
   * - If the same card is waiting in queue, coalesces its target to the latest dropped schedule.
   * - If queue is full, rejects cleanly with QUEUE_FULL.
   */
  enqueue(
    pageId: string,
    target: ScheduleMoveTarget,
    run: (target: ScheduleMoveTarget, seq: number) => Promise<TResult>
  ): {
    accepted: boolean;
    coalesced?: boolean;
    queuedImmediately?: boolean;
    reason?: ScheduleQueueRejectReason;
    seq: number;
    promise: Promise<TResult>;
  } {
    if (this.isActive(pageId)) {
      const seq = this.activeJob!.seq;
      return {
        accepted: false,
        reason: 'ALREADY_SAVING',
        seq,
        promise: Promise.resolve(false as unknown as TResult),
      };
    }

    const existingIdx = this.queue.findIndex(j => j.pageId === pageId);
    if (existingIdx !== -1) {
      const seq = this.nextSeq();
      const prev = this.queue[existingIdx];
      prev.resolve(false as unknown as TResult);
      let resolve!: (value: TResult) => void;
      let reject!: (reason?: any) => void;
      const promise = new Promise<TResult>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      this.queue[existingIdx] = { pageId, target, seq, run, resolve, reject };
      this.onStateChange?.();
      return { accepted: true, coalesced: true, queuedImmediately: true, seq, promise };
    }

    if (this.queue.length >= this.maxQueued) {
      return {
        accepted: false,
        reason: 'QUEUE_FULL',
        seq: this.seqCounter,
        promise: Promise.resolve(false as unknown as TResult),
      };
    }

    const seq = this.nextSeq();
    let resolve!: (value: TResult) => void;
    let reject!: (reason?: any) => void;
    const promise = new Promise<TResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const queuedImmediately = Boolean(this.activeJob || this.queue.length > 0);
    this.queue.push({ pageId, target, seq, run, resolve, reject });
    this.onStateChange?.();
    if (!this.activeJob && !this.draining) {
      this.draining = true;
      queueMicrotask(() => {
        this.draining = false;
        void this.drain();
      });
    }
    return { accepted: true, coalesced: false, queuedImmediately, seq, promise };
  }

  private async drain() {
    if (this.activeJob) return;
    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.activeJob = next;
      this.onStateChange?.();
      try {
        const result = await next.run(next.target, next.seq);
        next.resolve(result);
      } catch (err) {
        next.reject(err);
      } finally {
        this.activeJob = null;
        this.onStateChange?.();
      }
    }
  }
}
