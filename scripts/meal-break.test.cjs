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

const {
  DEFAULT_MEAL_BREAK,
  canUseMealBreak,
  getMealBreakConfig,
  resolveTeamMealBreak,
  formatHour12,
} = require(root + '/src/services/mealBreakService.ts');
const { resolvePersonMealBreak } = require(root + '/src/services/ftfDashboard.ts');

test('mealBreak: formato de hora 12h y valores predeterminados', () => {
  assert.equal(formatHour12(13, 0), '1:00 PM');
  assert.equal(formatHour12(14, 0), '2:00 PM');
  assert.equal(formatHour12(13, 30), '1:30 PM');
  assert.equal(formatHour12(12, 0), '12:00 PM');
  assert.equal(formatHour12(8, 0), '8:00 AM');
  assert.equal(formatHour12(0, 0), '12:00 AM');

  assert.equal(DEFAULT_MEAL_BREAK.enabled, true);
  assert.equal(DEFAULT_MEAL_BREAK.startHour, 13);
  assert.equal(DEFAULT_MEAL_BREAK.startMinute, 0);
  assert.equal(DEFAULT_MEAL_BREAK.endHour, 14);
  assert.equal(DEFAULT_MEAL_BREAK.endMinute, 0);
});

test('mealBreak: cálculo de posición y altura en canvas', () => {
  const startHour = 13;
  const startMinute = 0;
  const endHour = 14;
  const endMinute = 0;
  const pixelsPerHour = 72;
  const baseHour = 8;

  const startMin = startHour * 60 + startMinute;
  const endMin = endHour * 60 + endMinute;

  const top = ((startMin - baseHour * 60) / 60) * pixelsPerHour;
  const height = ((endMin - startMin) / 60) * pixelsPerHour;

  assert.equal(top, 360, 'El top para 13:00 con base 8:00 a 72px/h debe ser 360px');
  assert.equal(height, 72, 'La altura para 1 hora a 72px/h debe ser 72px');
});

test('mealBreak: habilitado por defecto (1:00 PM – 2:00 PM) para Neftali y Edwin', () => {
  assert.equal(canUseMealBreak('Neftali'), true);
  assert.equal(canUseMealBreak('neftali'), true);
  assert.equal(canUseMealBreak('nneft'), true);
  assert.equal(canUseMealBreak('Edwin'), true);
  assert.equal(canUseMealBreak('edwin'), true);
  assert.equal(canUseMealBreak('eedwi'), true);

  assert.equal(canUseMealBreak('John'), false);
  assert.equal(canUseMealBreak('Karla'), false);

  const edwinCfg = getMealBreakConfig('Edwin');
  assert.equal(edwinCfg.enabled, true);
  assert.equal(edwinCfg.startHour, 13);
  assert.equal(edwinCfg.startMinute, 0);
  assert.equal(edwinCfg.endHour, 14);
  assert.equal(edwinCfg.endMinute, 0);

  const johnCfg = getMealBreakConfig('John');
  assert.equal(johnCfg.enabled, false);

  const edwinFtfDefault = resolvePersonMealBreak('Edwin');
  assert.deepEqual(edwinFtfDefault, { enabled: true, startHour: 13, startMinute: 0, endHour: 14, endMinute: 0 });

  const edwinFtfCustom = resolvePersonMealBreak('Edwin', {
    Edwin: { enabled: true, startHour: 14, startMinute: 30, endHour: 15, endMinute: 30 },
  });
  assert.deepEqual(edwinFtfCustom, { enabled: true, startHour: 14, startMinute: 30, endHour: 15, endMinute: 30 });

  const edwinFtfDisabled = resolvePersonMealBreak('Edwin', {
    Edwin: { enabled: false, startHour: 13, startMinute: 0, endHour: 14, endMinute: 0 },
  });
  assert.equal(edwinFtfDisabled, null);

  // Visibilidad en columna del equipo para otros usuarios (ej. Neftali viendo la columna de Edwin)
  const teamEdwinDefault = resolveTeamMealBreak('Edwin', {});
  assert.equal(teamEdwinDefault?.enabled, true);
  assert.equal(teamEdwinDefault?.startHour, 13);
  assert.equal(teamEdwinDefault?.endHour, 14);

  const teamEdwinCustom = resolveTeamMealBreak('Edwin', {
    Edwin: { enabled: true, startHour: 14, startMinute: 0, endHour: 15, endMinute: 0, label: 'Comida Edwin' },
  });
  assert.equal(teamEdwinCustom?.startHour, 14);
  assert.equal(teamEdwinCustom?.endHour, 15);
  assert.equal(teamEdwinCustom?.label, 'Comida Edwin');

  const teamEdwinDisabled = resolveTeamMealBreak('Edwin', {
    Edwin: { enabled: false, startHour: 13, startMinute: 0, endHour: 14, endMinute: 0 },
  });
  assert.equal(teamEdwinDisabled?.enabled, false);

  assert.equal(resolveTeamMealBreak('John', {}), null);
});
