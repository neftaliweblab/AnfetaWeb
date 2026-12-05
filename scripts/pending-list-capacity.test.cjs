const fs = require('fs');
const path = require('path');
const Module = require('module');
const assert = require('assert/strict');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return resolve.call(this, name, parent, ...rest);
};
Module._extensions['.ts'] = (mod, file) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText,
    file
  );

function realistic(index, archived) {
  const title = `Seguimiento ${index % 80}: revisar entrega con el cliente y dejar nota`;
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    title,
    query: title,
    scheduledDate: `2026-12-${String((index % 27) + 1).padStart(2, '0')}`,
    isCompleted: index % 7 === 0,
    isArchived: archived,
    isAttended: false,
    isRecurringDaily: false,
    isFtfBlock: false,
    isStarred: index % 11 === 0,
    isPostMidnight: false,
    isReviewNotice: false,
    needsReview: false,
    isVideoTask: false,
    createdAt: '2026-06-15T14:30:00.000Z',
    note: index % 4 === 0 ? 'Llamar antes de las 11 y confirmar el archivo recibido.' : undefined,
    description: index % 6 === 0 ? 'Detalle de la tarea: revisar cambios del sitio, comparar con la captura y avisar en el grupo.' : undefined,
    url: index % 9 === 0 ? 'https://ejemplo.anfeta.test/proyecto/revision' : undefined,
    startTime: index % 5 === 0 ? '09:30' : undefined,
    endTime: index % 5 === 0 ? '10:15' : undefined,
  };
}

(async () => {
  const limits = require('../src/lib/pendingListLimits.ts');
  const sqlPath = path.join(root, 'supabase/migrations/202612050001_pending_list_capacity.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.match(sql, new RegExp(String(limits.MAX_PREFERENCE_JSON_BYTES)));
  assert.match(sql, /coalesce\(task_row->>'isArchived', 'false'\) is distinct from 'true'/);
  assert.match(sql, new RegExp('> ' + limits.MAX_ACTIVE_PENDING_TASKS));
  assert.match(sql, new RegExp('> ' + limits.MAX_TOTAL_PENDING_TASKS));

  const db = new PGlite();
  const user = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;");
    for (const file of ['202610060001_accounts_preferences.sql', '202610060008_pending_preferences.sql', '202612050001_pending_list_capacity.sql']) {
      await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8'));
    }
    await db.query('insert into auth.users values($1)', [user]);
    await db.query("insert into public.profiles(id,login_email,person_tag) values($1,'john@test.invalid','jjohn')", [user]);
    await db.exec('set role service_role');
    const update = (tasks, revision) =>
      db.query('select public.update_anfeta_preferences($1,$2::jsonb,$3) as state', [user, JSON.stringify({ pendingTasks: tasks }), revision]);

    const large = Array.from({ length: 1200 }, (_, index) => realistic(index, index >= 400));
    assert.ok(Buffer.byteLength(JSON.stringify({ pendingTasks: large })) > 100000, 'The fixture must exceed the old 100000 octet cap');
    const saved = await update(large, 0);
    const state = saved.rows[0].state;
    assert.equal(state.values.pendingTasks.length, 1200);
    assert.equal(state.values.pendingTasks.filter((item) => !item.isArchived).length, 400);
    const stored = await db.query('select octet_length(values::text) as bytes from public.user_preferences where user_id=$1', [user]);
    assert.ok(Number(stored.rows[0].bytes) > 100000);
    assert.ok(Number(stored.rows[0].bytes) <= limits.MAX_PREFERENCE_JSON_BYTES);

    await assert.rejects(() => update(Array.from({ length: 501 }, (_, index) => realistic(index, false)), state.revision), /invalid_pending_tasks/);
    const archivedOnly = Array.from({ length: 800 }, (_, index) => realistic(index, true));
    const archived = await update(archivedOnly, state.revision);
    assert.equal(archived.rows[0].state.values.pendingTasks.length, 800);
    await assert.rejects(
      () => update(Array.from({ length: limits.MAX_TOTAL_PENDING_TASKS + 1 }, (_, index) => ({ id: 'id-' + index, title: 'T', query: 'T', scheduledDate: '2026-12-05', isArchived: true })), archived.rows[0].state.revision),
      /invalid_pending_tasks/
    );
    console.log('OK Supabase: 1200 pendientes realistas persisten; el tope de 500 cuenta solo activos y el exceso responde invalid_pending_tasks.');
  } finally {
    await db.close();
  }

  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  const mutations = require('../src/services/notionMutations.ts');
  const calendar = require('../src/services/notionCalendar.ts');
  let blocks = [];
  let created = false;
  mutations.notionRequest = async (_settings, target, method, body) => {
    if (target === 'data_sources/source') return { properties: { Name: { type: 'title' } } };
    if (target.endsWith('/query')) return { results: created ? [{ id: 'prefs' }] : [], has_more: false };
    if (target === 'pages' && method === 'POST') {
      created = true;
      blocks.push(...body.children);
      return { id: 'prefs' };
    }
    if (target === 'blocks/prefs/children') {
      blocks.push(...body.children);
      return {};
    }
    throw new Error('Solicitud inesperada: ' + target);
  };
  calendar.readBlocks = async () => blocks;
  const preferences = require('../src/services/userState.ts');
  const settings = { notionToken: 'MOCK_ONLY', notionDataSourceId: 'source' };
  const large = Array.from({ length: 1200 }, (_, index) => realistic(index, index >= 400));
  await preferences.updateUserState(settings, 'John', { pendingTasks: large }, 0);
  const encoded = blocks.at(-1).paragraph.rich_text.map((part) => part.text.content).join('');
  assert.ok(encoded.length <= 100000, 'Notion state encoding must stay within 100000 characters');
  assert.match(encoded, /GZ1\./);
  const roundtrip = await preferences.readUserState(settings, 'John');
  assert.equal(roundtrip.values.pendingTasks.length, 1200);
  assert.equal(roundtrip.values.pendingTasks[0].title, large[0].title);
  assert.equal(roundtrip.values.pendingTasks.filter((item) => item.isArchived).length, 800);
  console.log('OK Notion: 1200 pendientes se codifican bajo el límite de 100000 caracteres y se leen de vuelta. No se escribió en Notion.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
