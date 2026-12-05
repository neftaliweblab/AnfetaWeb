const fs = require('fs');
const path = require('path');
const Module = require('module');
const assert = require('assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
const load = Module._load;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return resolve.call(this, name, parent, ...rest);
};
require.extensions['.ts'] = (mod, file) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText,
    file
  );

delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;

const store = { revision: 4, values: { pendingTasks: [], receipts: {} } };
let saves = 0;
let failSave = null;
Module._load = function (name, parent, ...rest) {
  if (parent?.filename.replace(/\\/g, '/').endsWith('/src/app/api/data/route.ts')) {
    if (name === '@/services/serverAuth') return { requireActor: async () => 'John', assertSameOrigin() {} };
    if (name === '@/services/serverSettings') return { getSettings: () => ({ notionToken: 'TEST_ONLY', notionDataSourceId: 'source', currentUser: 'John' }), saveSettings() {} };
    if (name === '@/services/supabaseServer') return { supabaseConfigured: () => false };
    if (name === '@/services/userState') {
      return {
        readUserState: async () => structuredClone(store),
        updateUserState: async (_settings, _user, patch, revision) => {
          if (failSave) throw failSave;
          if (revision !== store.revision) throw new Error('La configuración cambió en otro dispositivo. Actualiza y vuelve a guardar.');
          saves += 1;
          store.revision = revision + 1;
          store.values = { ...store.values, ...patch };
          return structuredClone({ revision: store.revision, values: store.values });
        },
      };
    }
  }
  return load.call(this, name, parent, ...rest);
};

function task(index, archived) {
  const title = `Seguimiento ${index % 80}: revisar entrega con el cliente y dejar nota`;
  const item = {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    title,
    query: title,
    scheduledDate: '2026-12-05',
    isCompleted: false,
    isArchived: archived,
    isAttended: false,
    isRecurringDaily: false,
    isFtfBlock: false,
    isStarred: false,
    createdAt: '2026-06-15T14:30:00.000Z',
    note: index % 4 === 0 ? 'Llamar antes de las 11 y confirmar el archivo recibido.' : undefined,
    description: index % 6 === 0 ? 'Detalle de la tarea: revisar cambios del sitio y avisar en el grupo.' : undefined,
  };
  return item;
}

function list(total, activeCount) {
  return Array.from({ length: total }, (_, index) => task(index, index >= activeCount));
}

(async () => {
  const { NextRequest } = require('next/server');
  const api = require('../src/app/api/data/route.ts');
  const post = async (payload, revision = store.revision) => {
    const response = await api.POST(
      new NextRequest('https://anfeta.test/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save-pendientes', payload, expectedRevision: revision }),
      })
    );
    return { status: response.status, data: await response.json() };
  };

  const small = await post(list(12, 12));
  assert.equal(small.status, 200, JSON.stringify(small.data));
  assert.equal(small.data.success, true);
  assert.equal(small.data.items.length, 12);
  assert.equal(saves, 1);

  const archivedHeavy = await post(list(600, 40));
  assert.equal(archivedHeavy.status, 200, JSON.stringify(archivedHeavy.data));
  assert.equal(archivedHeavy.data.items.length, 600);
  assert.equal(archivedHeavy.data.items.filter((item) => !item.isArchived).length, 40);
  assert.equal(archivedHeavy.data.items.filter((item) => item.isArchived).length, 560);

  const realistic = await post(list(1200, 400));
  assert.equal(realistic.status, 200, JSON.stringify(realistic.data));
  assert.equal(realistic.data.items.length, 1200);
  assert.equal(realistic.data.items.filter((item) => !item.isArchived).length, 400);

  const beforeReject = saves;
  const tooManyActive = await post(list(601, 501));
  assert.equal(tooManyActive.status, 422);
  assert.match(tooManyActive.data.error, /601 elementos/);
  assert.equal(tooManyActive.data.count, 601);
  assert.equal(tooManyActive.data.activeCount, 501);
  assert.equal(saves, beforeReject, 'A rejected list must not be written');

  const notAList = await post({ title: 'no es una lista' });
  assert.equal(notAList.status, 422);
  assert.match(notAList.data.error, /0 elementos/);
  assert.equal(notAList.data.count, 0);

  failSave = Object.assign(new Error('invalid_patch'), { status: 422 });
  const persistedRejection = await post(list(20, 20));
  assert.equal(persistedRejection.status, 422);
  assert.match(persistedRejection.data.error, /20 elementos/);
  failSave = null;

  console.log('OK save-pendientes: más de 500 con archivados, 1200 realistas, y 422 con el total cuando la lista no es válida.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
