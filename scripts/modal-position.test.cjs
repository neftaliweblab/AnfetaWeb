const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return resolve.call(this, name, parent, ...rest);
};
Module._extensions['.ts'] = (m, p) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(p, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    p
  );

const {
  resolveModalInitialTop,
  clampModalBounds,
  getModalPositionConfig,
  saveModalPositionConfig,
} = require('../src/lib/modalPosition.ts');

// 1. Dragging a tall modal downward must NEVER teleport back to y=12 (laptop 1366x768)
const draggedLaptop = clampModalBounds(220, 180, 840, 1366, 768);
assert.equal(draggedLaptop.x, 220);
assert.equal(draggedLaptop.y, 180, 'Dragging to y=180 must preserve y=180 instead of snapping to top');
assert.equal(draggedLaptop.maxHeight, 768 - 180 - 12, 'Dynamic maxHeight must keep footer inside viewport');

// 2. Dragging above top edge clamps safely to y=8 (never negative / clipped)
const draggedAbove = clampModalBounds(-50, -100, 840, 1366, 768);
assert.equal(draggedAbove.x, 10);
assert.equal(draggedAbove.y, 8);
assert.ok(draggedAbove.y + draggedAbove.maxHeight <= 768);

// 3. Small mobile viewport (390x844) stays completely inside viewport
const mobileBounds = clampModalBounds(300, 500, 500, 390, 844);
assert.equal(mobileBounds.x, 8);
assert.ok(mobileBounds.y >= 8);
assert.ok(mobileBounds.y + mobileBounds.maxHeight <= 844);

// 4. Presets resolve safely on short laptop (1280x680)
assert.equal(resolveModalInitialTop({ mode: 'top_high', topOffset: 8, orientation: 'horizontal' }, 680, 540), 8);
assert.equal(resolveModalInitialTop({ mode: 'top', topOffset: 20, orientation: 'horizontal' }, 680, 540), 20);
assert.equal(resolveModalInitialTop({ mode: 'below_bar', topOffset: 64, orientation: 'horizontal' }, 680, 540), 64);
const centeredTop = resolveModalInitialTop({ mode: 'center', topOffset: 64, orientation: 'horizontal' }, 680, 540);
assert.equal(centeredTop, 70);

// 5. Persistence of orientation + mode + offset in localStorage
const store = new Map();
global.window = {
  dispatchEvent: () => true,
};
global.CustomEvent = class {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
};

saveModalPositionConfig({ mode: 'below_bar', orientation: 'horizontal' });
assert.deepEqual(getModalPositionConfig(), { mode: 'below_bar', topOffset: 64, orientation: 'horizontal' });

saveModalPositionConfig({ orientation: 'vertical' });
assert.deepEqual(getModalPositionConfig(), { mode: 'below_bar', topOffset: 64, orientation: 'vertical' });

saveModalPositionConfig({ mode: 'custom', topOffset: 110 });
assert.deepEqual(getModalPositionConfig(), { mode: 'custom', topOffset: 110, orientation: 'vertical' });

console.log('OK: Modal position, drag bounds (no top teleport), small-screen clamping & Vertical/Horizontal orientation persistence verified.');
