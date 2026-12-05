const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..').replace(/\\/g, '/');
const ts = require(path.join(root, 'node_modules/typescript'));
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return origResolve.call(this, name, parent, ...rest);
};
for (const ext of ['.ts', '.tsx']) {
  Module._extensions[ext] = (mod, file) =>
    mod._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText,
      file
    );
}

const { retainSearchResults } = require(root + '/src/lib/retainSearchResults.ts');
const { applyNotionStates } = require(root + '/src/lib/applyNotionStates.ts');

test('retainSearchResults: conserva páginas recién creadas/editadas más nuevas que syncMeta.dataAsOf', () => {
  const freshPage = {
    id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    externalId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    source: 'Notion',
    sourceName: 'Cobrar y pagar',
    name: '[Cobrar y pagar] Nueva página recién creada',
    serverModified: '2026-12-05T18:20:00.000Z',
  };
  const deletedOldPage = {
    id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    externalId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    source: 'Notion',
    sourceName: 'Revisiones',
    name: '[Revisiones] Página vieja eliminada antes del corte',
    serverModified: '2026-12-05T10:00:00.000Z',
  };
  const snapshotPage = {
    id: 'cccccccccccccccccccccccccccccccc',
    externalId: 'cccccccccccccccccccccccccccccccc',
    source: 'Notion',
    sourceName: 'Revisiones',
    name: '[Revisiones] Página vigente en snapshot',
    serverModified: '2026-12-05T12:00:00.000Z',
  };

  const result = retainSearchResults([freshPage, deletedOldPage, snapshotPage], {
    items: [snapshotPage],
    syncMeta: { dataAsOf: '2026-12-05T12:26:00.000Z' },
    cacheMeta: { syncing: false },
  });

  const ids = result.map((r) => r.id);
  assert.ok(ids.includes(snapshotPage.id), 'Debe conservar la página del snapshot');
  assert.ok(ids.includes(freshPage.id), 'No debe desaparecer la página más nueva que dataAsOf');
  assert.ok(!ids.includes(deletedOldPage.id), 'Sí debe limpiar páginas viejas ya ausentes del snapshot completo');

  // Si además viene marcada en deletedPageIds, sí debe desaparecer aunque sea reciente
  const afterDelete = retainSearchResults([freshPage, snapshotPage], {
    items: [snapshotPage],
    deletedPageIds: [freshPage.id],
    syncMeta: { dataAsOf: '2026-12-05T12:26:00.000Z' },
    cacheMeta: { syncing: false },
  });
  assert.deepEqual(afterDelete.map((r) => r.id), [snapshotPage.id]);
});

test('applyNotionStates: conserva prefijo [Base], actualiza searchText y no borra estado con string vacío', () => {
  const existing = {
    id: '2eeabd7d91b78145ae6ce200e6589438',
    externalId: '2eeabd7d91b78145ae6ce200e6589438',
    source: 'Notion',
    sourceName: 'Cobrar y pagar',
    name: '[Cobrar y pagar] prtuzE 2026-12-18 SSEMA NNOMI AkaliMartinez',
    searchText: 'prtuzE 2026-12-18 SSEMA NNOMI AkaliMartinez',
    updateStatus: 'PRTUZ (POR HACER)',
    scheduledDate: '2026-12-18',
    assignedPerson: 'John',
    serverModified: '2026-12-05T12:00:00.000Z',
  };

  const updated = applyNotionStates([existing], [
    {
      id: '2eeabd7d91b78145ae6ce200e6589438',
      name: 'prtuzE | 💻 EEGRE -- | 🌐 1.acallimartinez.com AcalliMartinez',
      updateStatus: '',
      scheduledDate: '',
      serverModified: '2026-12-05T18:20:00.000Z',
    },
  ]);

  assert.equal(updated.length, 1);
  assert.equal(
    updated[0].name,
    '[Cobrar y pagar] prtuzE | 💻 EEGRE -- | 🌐 1.acallimartinez.com AcalliMartinez'
  );
  assert.ok(updated[0].searchText.includes('AcalliMartinez'), 'searchText debe incluir el nuevo título');
  assert.equal(updated[0].updateStatus, 'PRTUZ (POR HACER)', 'Un string vacío no debe borrar el estado existente');
  assert.equal(updated[0].scheduledDate, '2026-12-18', 'Un string vacío no debe borrar la fecha existente');
});
