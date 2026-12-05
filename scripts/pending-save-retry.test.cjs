const fs = require('fs');
const path = require('path');
const Module = require('module');
const assert = require('assert/strict');
const ts = require('typescript');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return resolve.call(this, name, parent, ...rest);
};
Module._extensions['.ts'] = (mod, file) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    file
  );

const nodeRequire = require;
const code = ts.transpileModule(fs.readFileSync(root + '/src/components/usePendingTasks.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const data = new Map();
const storage = {
  getItem: (key) => data.get(key) || null,
  setItem: (key, value) => data.set(key, value),
  removeItem: (key) => data.delete(key),
  key: (index) => [...data.keys()][index],
  get length() {
    return data.size;
  },
};

let posts = 0;
let status = 422;
const fetchMock = async (_url, init = {}) => {
  if (!init.method) return { ok: true, status: 200, json: async () => ({ items: [], revision: 3 }) };
  posts += 1;
  const error = status === 409 ? 'La configuración cambió en otro dispositivo' : 'Lista de pendientes inválida (612 elementos).';
  return { ok: false, status, json: async () => ({ error, count: status === 422 ? 612 : undefined }) };
};

function mount() {
  const effects = [];
  const events = new Map();
  let interval = null;
  const react = {
    useState: (initial) => [initial, () => {}],
    useRef: (initial) => ({ current: initial }),
    useCallback: (fn) => fn,
    useEffect: (fn) => effects.push(fn),
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (name) => (name === 'react' ? react : nodeRequire(name)),
    fetch: fetchMock,
    localStorage: storage,
    crypto: { randomUUID: () => 'id-' + posts + '-' + Math.random().toString(16).slice(2) },
    Date,
    Error,
    setInterval: (fn) => {
      interval = fn;
      return 1;
    },
    clearInterval: () => {
      interval = null;
    },
    document: { hidden: false },
    window: {
      addEventListener: (name, fn) => events.set(name, fn),
      removeEventListener: (name) => events.delete(name),
      dispatchEvent() {},
    },
  });
  const api = exports.usePendingTasks('John', true);
  const cleanups = effects.map((fn) => fn());
  return { api, interval: () => interval, retry: () => events.get('anfeta_retry_pending')?.(), close: () => cleanups.forEach((fn) => fn?.()) };
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise(setImmediate);
};

(async () => {
  const app = mount();
  await flush();
  app.api.handleAddPendingTask({ title: 'Nuevo pendiente', query: 'anfeta.com', isCompleted: false });
  await flush();
  assert.equal(posts, 1, 'The invalid save is attempted once');
  const afterFailure = posts;
  app.interval()();
  await flush();
  assert.equal(posts, afterFailure, 'A 4xx must not be retried on the automatic timer');
  app.retry();
  await flush();
  assert.equal(posts, afterFailure + 1, 'A manual retry can try the save again');
  status = 409;
  const beforeConflict = posts;
  app.api.handleEditPendingTask('missing', { title: 'Conflicto' });
  await flush();
  assert.equal(posts, beforeConflict + 3, 'A 409 conflict still retries inside one save');
  app.close();
  console.log('OK pendientes: un 4xx no entra en bucle; el reintento manual y el 409 siguen disponibles.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
