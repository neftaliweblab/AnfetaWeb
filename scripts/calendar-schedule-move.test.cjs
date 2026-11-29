const fs = require('fs');
const path = require('path');
const Module = require('module');
const assert = require('assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return origResolve.call(this, name, parent, ...rest);
};
Module._extensions['.ts'] = (mod, file) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText,
    file
  );

// Mock Supabase RPC for multi-session lease testing in reliableOperations.ts
const leases = new Map();
let leaseClaimCount = 0;
let leaseReleaseCount = 0;
const origLoad = Module._load;
Module._load = function (name, parent, ...rest) {
  if (name === './supabaseServer' && parent?.filename?.endsWith('reliableOperations.ts')) {
    return {
      supabaseConfigured: () => true,
      supabaseAdmin: () => ({
        rpc: async (fn, args) => {
          if (fn === 'claim_activity_lease') {
            leaseClaimCount++;
            if (leases.has(args.p_key)) return { data: false };
            leases.set(args.p_key, args.p_token);
            return { data: true };
          }
          if (fn === 'release_activity_lease') {
            leaseReleaseCount++;
            if (leases.get(args.p_key) === args.p_token) leases.delete(args.p_key);
            return { data: true };
          }
          throw new Error('Unexpected RPC ' + fn);
        },
      }),
    };
  }
  return origLoad.call(this, name, parent, ...rest);
};

const { calendarDropSchedule } = require(root + '/src/lib/calendarDrag.ts');
const {
  BoundedScheduleQueue,
  classifyScheduleError,
  formatScheduleRange,
  isNoOpScheduleMove,
  reconcileTimedOutSchedule,
} = require(root + '/src/lib/calendarScheduleQueue.ts');
const { withActivityLease } = require(root + '/src/services/reliableOperations.ts');
const { mutateActivity } = require(root + '/src/services/notionMutations.ts');

const at = (t, day = '2026-11-29') => `${day}T${t}:00-06:00`;
const idA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const idB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const idC = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

(async () => {
  // 1. Drag geometry: zoom, scroll, gridInterval, and duration preservation
  const act90 = { pageId: idA, title: 'SEO', person: 'John', start: at('09:00'), end: at('10:30') };
  // Scrolled canvas (canvasTop = -120), zoom 120px/h, gridInterval = 15, offsetY = 30
  // y = 450 - (-120) - 30 = 540px -> 540/120 = 4.5h = 270m -> 08:00 + 270m = 12:30 .. 14:00 (preserves 90m)
  const drop15 = calendarDropSchedule(act90, '2026-11-29', {
    clientY: 450,
    canvasTop: -120,
    offsetY: 30,
    pixelsPerHour: 120,
    gridInterval: 15,
  });
  assert.equal(drop15.start, at('12:30'));
  assert.equal(drop15.end, at('14:00'));

  // Grid interval 30m: 20m offset rounds to 30m
  const drop30 = calendarDropSchedule(act90, '2026-11-29', {
    clientY: 120 + 24, // 24px at 72px/h = 20m -> snaps to 30m -> 08:30..10:00
    canvasTop: 120,
    offsetY: 0,
    pixelsPerHour: 72,
    gridInterval: 30,
  });
  assert.equal(drop30.start, at('08:30'));
  assert.equal(drop30.end, at('10:00'));

  // Scaled canvasHeight (CSS/browser zoom) preserves exact coordinates and duration (45m)
  const act45 = { pageId: idB, title: 'Web', person: 'John', start: at('10:00'), end: at('10:45') };
  const dropZoomed = calendarDropSchedule(act45, '2026-11-29', {
    clientY: 100 + 300, // 300px in 1400px canvas (100px/h effective) -> 3h -> 11:00..11:45
    canvasTop: 100,
    offsetY: 0,
    pixelsPerHour: 72,
    canvasHeight: 1400,
    totalHours: 14,
    gridInterval: 15,
  });
  assert.equal(dropZoomed.start, at('11:00'));
  assert.equal(dropZoomed.end, at('11:45'));

  // No-op detection
  assert.equal(isNoOpScheduleMove(act90, { start: at('09:00'), end: at('10:30') }), true);
  assert.equal(isNoOpScheduleMove(act90, { start: at('09:15'), end: at('10:45') }), false);
  assert.equal(isNoOpScheduleMove(act90, { start: at('09:00'), end: at('10:30'), person: 'Neftali' }), false);
  assert.equal(formatScheduleRange(at('15:15'), at('16:15')), '15:15–16:15');

  // 2. Client BoundedScheduleQueue:
  //    - two consecutive moves serialize without losing either
  //    - moving a card that is already saving returns ALREADY_SAVING (no duplicate write)
  //    - re-dropping a queued card coalesces to the latest target (no extra write)
  //    - lock always releases after error
  const order = [];
  let releaseFirst;
  const firstHold = new Promise(r => { releaseFirst = r; });
  const q = new BoundedScheduleQueue(3);

  const r1 = q.enqueue(idA, { start: at('11:00'), end: at('12:00') }, async (t) => {
    order.push('start:A:' + t.start.slice(11, 16));
    await firstHold;
    order.push('end:A:' + t.start.slice(11, 16));
    return true;
  });
  assert.equal(r1.accepted, true);
  assert.equal(r1.queuedImmediately, false);

  // Let microtask start job A
  await new Promise(r => setTimeout(r, 10));
  assert.equal(q.isActive(idA), true);

  // Try moving card A again while actively saving -> rejected cleanly without duplicate write
  const r1Dup = q.enqueue(idA, { start: at('13:00'), end: at('14:00') }, async () => true);
  assert.equal(r1Dup.accepted, false);
  assert.equal(r1Dup.reason, 'ALREADY_SAVING');

  // Move card B while A is saving -> queued
  const r2 = q.enqueue(idB, { start: at('14:00'), end: at('15:00') }, async (t) => {
    order.push('B:' + t.start.slice(11, 16));
    return true;
  });
  assert.equal(r2.accepted, true);
  assert.equal(r2.queuedImmediately, true);

  // Re-drop card B while still queued -> coalesces to 15:00 (only 1 write for B!)
  const r2Coalesced = q.enqueue(idB, { start: at('15:00'), end: at('16:00') }, async (t) => {
    order.push('B:' + t.start.slice(11, 16));
    return true;
  });
  assert.equal(r2Coalesced.accepted, true);
  assert.equal(r2Coalesced.coalesced, true);

  // Queue card C that throws an error -> queue recovers and stays clean
  const r3 = q.enqueue(idC, { start: at('16:00'), end: at('17:00') }, async () => {
    order.push('C:fail');
    throw new Error('boom');
  });
  releaseFirst();
  assert.equal(await r1.promise, true);
  assert.equal(await r2Coalesced.promise, true);
  await assert.rejects(() => r3.promise, /boom/);
  assert.equal(q.activeCount, 0);
  assert.deepEqual(order, ['start:A:11:00', 'end:A:11:00', 'B:15:00', 'C:fail']);

  // 3. Error classification & timeout reconciliation
  assert.equal(classifyScheduleError({ code: 'SCHEDULE_CONFLICT', message: 'El horario se empalma con «X»' }).kind, 'conflict');
  assert.equal(classifyScheduleError({ code: 'SCHEDULE_BUSY', message: 'Ocupado' }).kind, 'wait');
  assert.equal(classifyScheduleError({ code: 'PERMISSION_DENIED', status: 403, message: 'Sin permiso' }).canRetry, false);
  assert.equal(classifyScheduleError({ code: 'RATE_LIMITED', status: 429, retryAfterSeconds: 4 }).kind, 'rate_limit');
  const timeoutClassified = classifyScheduleError(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
  assert.equal(timeoutClassified.kind, 'timeout');
  assert.equal(timeoutClassified.shouldVerifyPersisted, true);
  assert.equal(classifyScheduleError(new TypeError('Failed to fetch')).kind, 'network');

  // Timeout reconciliation: persisted vs reverted vs unknown
  assert.equal(
    reconcileTimedOutSchedule({ start: at('15:15'), end: at('16:15') }, { start: at('15:15'), end: at('16:15'), person: 'John' }),
    'persisted'
  );
  assert.equal(
    reconcileTimedOutSchedule({ start: at('15:15'), end: at('16:15') }, { start: at('10:00'), end: at('11:00'), person: 'John' }),
    'reverted'
  );
  assert.equal(reconcileTimedOutSchedule({ start: at('15:15'), end: at('16:15') }, null), 'unknown');

  // 4. Cross-session lease waiting in reliableOperations.ts
  leases.clear();
  let releaseSession1;
  const session1Hold = new Promise(r => { releaseSession1 = r; });
  const leaseEvents = [];
  const s1 = withActivityLease('sched-key', async () => {
    leaseEvents.push('s1:start');
    await session1Hold;
    leaseEvents.push('s1:end');
    return 'one';
  }, { waitMs: 2000 });
  await new Promise(r => setTimeout(r, 20));
  // Session 2 waits on the Supabase lease and acquires it right after Session 1 releases
  const s2 = withActivityLease('sched-key', async () => {
    leaseEvents.push('s2:start');
    return 'two';
  }, { waitMs: 2000 });
  setTimeout(() => releaseSession1(), 120);
  assert.deepEqual(await Promise.all([s1, s2]), ['one', 'two']);
  assert.deepEqual(leaseEvents, ['s1:start', 's1:end', 's2:start']);
  assert.equal(leases.size, 0);

  // Lease timeout when another session holds too long -> structured SCHEDULE_BUSY & clean release
  leases.set('busy-key', 'other-session-token');
  await assert.rejects(
    () => withActivityLease('busy-key', async () => 'nope', { waitMs: 120, busyCode: 'SCHEDULE_BUSY', busyMessage: 'Otra sesión' }),
    (err) => err.code === 'SCHEDULE_BUSY'
  );
  leases.delete('busy-key');

  // 5. End-to-end backend mutateActivity tests (mocked Notion):
  //    - move to free slot persists and preserves title/person/status untouched
  //    - two concurrent moves serialize cleanly without overlap
  //    - wait timeout rejects cleanly and releases queue so a third move succeeds
  //    - error during Notion PATCH releases all locks cleanly
  const dbState = {
    [idA]: { start: at('08:00'), end: at('09:00'), person: 'John', title: 'prtuzR | 🌐 1.ejemplo.com | Trabajo A', status: 'Por hacer' },
    [idB]: { start: at('10:00'), end: at('11:00'), person: 'John', title: 'prtuzR | 🌐 1.ejemplo.com | Trabajo B', status: 'Por hacer' },
  };
  const makePage = (pid) => ({
    id: pid,
    last_edited_time: '2026-11-29T12:00:00.000Z',
    properties: {
      Name: { type: 'title', title: [{ plain_text: dbState[pid].title }] },
      'Assignee/Ejecutor Principal': { type: 'people', people: [{ id: 'john-id', name: dbState[pid].person }] },
      Estado: { type: 'status', status: { name: dbState[pid].status } },
      'Fecha POR Hacer': { type: 'date', date: { start: dbState[pid].start, end: dbState[pid].end } },
    },
  });

  let patchPayloads = [];
  let holdPatchA = null;
  let failNextPatch = false;
  global.fetch = async (url, options = {}) => {
    const target = String(url).split('/v1/')[1];
    if (target.startsWith('pages/') && (!options.method || options.method === 'GET')) {
      const pid = target.slice('pages/'.length);
      return new Response(JSON.stringify(makePage(pid)), { status: 200 });
    }
    if (target.endsWith('/query')) {
      return new Response(JSON.stringify({ results: [makePage(idA), makePage(idB)], has_more: false }), { status: 200 });
    }
    if (target.startsWith('data_sources/')) {
      return new Response(JSON.stringify({ properties: { 'Fecha POR Hacer': { type: 'date' } } }), { status: 200 });
    }
    if (target.startsWith('pages/') && options.method === 'PATCH') {
      const pid = target.slice('pages/'.length);
      if (pid === idA && holdPatchA) await holdPatchA;
      if (failNextPatch) {
        failNextPatch = false;
        return new Response(JSON.stringify({ message: 'Internal Notion error' }), { status: 500 });
      }
      const body = JSON.parse(options.body);
      patchPayloads.push({ pid, properties: body.properties });
      if (body.properties['Fecha POR Hacer']?.date) {
        dbState[pid].start = body.properties['Fecha POR Hacer'].date.start;
        dbState[pid].end = body.properties['Fecha POR Hacer'].date.end;
      }
      return new Response(JSON.stringify(makePage(pid)), { status: 200 });
    }
    if (target.startsWith('blocks/')) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    throw new Error('Unexpected fetch ' + target);
  };

  const settings = { notionToken: 'TEST_MOVE_ACCEPTANCE', currentUser: 'John' };
  // 5a. Move A to free slot 12:00-13:00; verify only Fecha POR Hacer is mutated (no title/person/status side effects)
  await mutateActivity(settings, 'John', idA, {
    start: at('12:00'),
    end: at('13:00'),
    expectedStart: at('08:00'),
    expectedEnd: at('09:00'),
  });
  assert.equal(dbState[idA].start, at('12:00'));
  assert.equal(dbState[idA].end, at('13:00'));
  assert.deepEqual(Object.keys(patchPayloads[0].properties), ['Fecha POR Hacer']);

  // 5b. Concurrent moves on A & B serialize cleanly; A -> 14:00, B -> 15:00
  const mA = mutateActivity(settings, 'John', idA, { start: at('14:00'), end: at('15:00'), expectedStart: at('12:00'), expectedEnd: at('13:00') });
  const mB = mutateActivity(settings, 'John', idB, { start: at('15:00'), end: at('16:00'), expectedStart: at('10:00'), expectedEnd: at('11:00') });
  await Promise.all([mA, mB]);
  assert.equal(dbState[idA].start, at('14:00'));
  assert.equal(dbState[idB].start, at('15:00'));

  // 5c. Moving A again while A is still actively saving -> ACTIVITY_SAVING (no duplicate write)
  let releaseHoldA;
  holdPatchA = new Promise(r => { releaseHoldA = r; });
  const slowA = mutateActivity(settings, 'John', idA, { start: at('16:00'), end: at('17:00'), expectedStart: at('14:00'), expectedEnd: at('15:00') });
  await new Promise(r => setTimeout(r, 20));
  await assert.rejects(
    () => mutateActivity(settings, 'John', idA, { start: at('17:00'), end: at('18:00') }),
    (err) => err.code === 'ACTIVITY_SAVING'
  );
  // While A is held, B with tiny scheduleWaitMs times out cleanly with SCHEDULE_WAIT_TIMEOUT without breaking A
  await assert.rejects(
    () => mutateActivity({ ...settings, scheduleWaitMs: 60 }, 'John', idB, { start: at('18:00'), end: at('19:00') }),
    (err) => err.code === 'SCHEDULE_WAIT_TIMEOUT'
  );
  releaseHoldA();
  holdPatchA = null;
  await slowA;
  assert.equal(dbState[idA].start, at('16:00'));

  // 5d. Error during PATCH releases all locks cleanly so subsequent move succeeds
  failNextPatch = true;
  await assert.rejects(
    () => mutateActivity(settings, 'John', idB, { start: at('18:00'), end: at('19:00'), expectedStart: at('15:00'), expectedEnd: at('16:00') }),
    /Internal Notion error/
  );
  assert.equal(dbState[idB].start, at('15:00'));
  // Subsequent move succeeds immediately (locks released!)
  await mutateActivity(settings, 'John', idB, { start: at('18:00'), end: at('19:00'), expectedStart: at('15:00'), expectedEnd: at('16:00') });
  assert.equal(dbState[idB].start, at('18:00'));
  assert.equal(leases.size, 0);

  console.log('OK calendar-schedule-move acceptance suite: zoom/scroll/grid geometry, duration preservation, FIFO queue & coalescing, duplicate-save guard, cross-session lease waiting, timeout reconciliation, conflict protection, error classification, and lock cleanup.');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
