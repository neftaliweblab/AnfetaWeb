const fs = require('fs');
const path = require('path');
const Module = require('module');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..').replace(/\\/g, '/');
process.env.NOTION_TOKEN = 'TEST_ONLY';
if (process.cwd().replace(/\\/g, '/') !== root) process.chdir(root);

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
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
      file
    );
}

const { parseVisualParts, formatAreaLabel, formatMonthBadgeLabel, formatDisplayOrderParts, resolveItemDomain, detectFinanceFlow } = require(root + '/src/lib/visualTitleParser.ts');
const { buildQuickOpenSelectionSummary } = require(root + '/src/lib/quickOpenPlan.ts');
const { resultMonth, itemMatchesMonthFilter } = require(root + '/src/lib/searchMonthOrder.ts');
const { getOrderNumericRank } = require(root + '/src/lib/searchResultOrder.ts');
const { buildPersonWorkQuery, passiveReviewerTag, scanActivityTags } = require(root + '/src/services/activityTags.ts');
const { extractPersonFromWorkQuery } = require(root + '/src/lib/searchTabsStorage.ts');
const { calendarDomain, calendarDisplayTitle } = require(root + '/src/services/calendarPresentation.ts');
const { contentClassification, classifiedDomain } = require(root + '/src/lib/contentClassification.ts');
const { isBillingItem, isCobroItem, isPagoItem, getItemGroupKey, sortResultGroups } = require(root + '/src/lib/activeResultsFirst.ts');
const { normalizeSearchTabConfig } = require(root + '/src/lib/searchTabConfig.ts');
const { quickRevisionTitle } = require(root + '/src/lib/quickRevisionTitle.ts');
const { workflowState, isTerminadoHoyStatus, workflowBadgePresentation } = require(root + '/src/services/activityWorkflow.ts');
const { parseChecklistBlockDate, applyChecklistDateToRuns } = require(root + '/src/lib/checklistBlockDates.ts');
const { detectMediaKind } = require(root + '/src/components/MediaViewerModal.tsx');

test('§1 + §5: Nuevo formato 1./0., áreas visibles Aplicación/Software, f41.01, orden numérico, SEO y agrupación real por Dominio/Área', () => {
  const realExample =
    'prtuzR | 💻 AAPLI -- | 🌐 1.anfeta.com.aplicacion | 📅 11.a.f41.01 corregir anfeta | 🛠️ [CCORR AANFE NNOTI] | 👥 nne11 kka-11 gge-11 sso-11 aac-11 eed-11 jjo11 | ✅ jjo-000';
  const parsed = parseVisualParts(realExample);
  assert.equal(parsed.monthCode, '11');
  assert.equal(parsed.orderCode, 'f41.01');
  assert.equal(parsed.domain, 'anfeta.com');
  assert.equal(formatAreaLabel(parsed.area), 'Aplicación');
  assert.equal(formatAreaLabel('SOFTWARE'), 'Software');

  assert.equal(
    getOrderNumericRank({ name: '11.a.02.00 Tarea dos' }) <
      getOrderNumericRank({ name: '11.a.10.00 Tarea diez' }),
    true
  );
  assert.equal(
    getOrderNumericRank({ name: '11.a.01.00 Tarea uno' }) <
      getOrderNumericRank({ name: '11.a.02.00 Tarea dos' }),
    true
  );

  assert.equal(contentClassification('0.anfeta.com.03 Documentación SSOFT módulo'), 'documentation');
  assert.equal(contentClassification('1.anfeta.com.aplicacion'), 'project');
  assert.equal(classifiedDomain('0.anfeta.com'), 'anfeta.com');
  assert.equal(classifiedDomain('1.anfeta.com'), 'anfeta.com');

  // Versiones / IPs / años no deben convertirse accidentalmente en orderCode o truncar dominio
  const withIp = parseVisualParts('prtuzR 192.168.1.1 v2.0.1 2026 Revisar servidor');
  assert.equal(withIp.orderCode, '');

  // SEO descriptivo real no se pierde cuando el área dice SSEO
  const withSeo = parseVisualParts('11 | SSEO | anfeta.com | SEO Optimización técnica y sitemap');
  assert.match(withSeo.title, /SEO/i);
  assert.equal(calendarDomain('0.anfeta.com.03 Tutorial'), 'anfeta.com');
  assert.doesNotMatch(
    calendarDisplayTitle('prtuzR | 🌐 1.anfeta.com.aplicacion | 📅 11.a.f41.01 corregir anfeta', 'anfeta.com'),
    /^1\./
  );

  // SEO con formato 11.s.f11.00 no debe confundirse con Software/PROG y [SSEO OOPT TTEC] debe limpiarse completo
  const seoF11 = parseVisualParts('prtuzR | 🔎 SSEO -- | 🌐 1.opticayoftalmologia.com.seo | 📅 11.s.f11.00 SEO Optimización Técnica / Reporte Mes | 🛠️ [SSEO OOPT TTEC] | 👥 nne11');
  assert.equal(seoF11.area, 'SEO');
  assert.equal(seoF11.domain, 'opticayoftalmologia.com');
  assert.doesNotMatch(seoF11.title, /OOPT|TTEC|\[/);

  // Dominios con # prefijo (#d.anfeta.com.03 / #1.anfeta.com) se conservan y agrupan por dominio real, no por Revisiones (BD)
  const recQuick = parseVisualParts('prtuzR | 🌐 Actividad rápida | 📅 26-[11NOV] Grabacion_jjo11 | 🌐 #d.anfeta.com.03 | 👤 jjo11 | ✅');
  assert.equal(recQuick.domain, 'anfeta.com');
  assert.equal(getItemGroupKey({ name: '111 prompt notion IA', sourceName: 'Revisiones' }, 'domain'), '🌐 Sin dominio');
  assert.equal(getItemGroupKey({ name: 'prtuzR | 🌐 #d.anfeta.com.03 | Demo', sourceName: 'Revisiones' }, 'domain'), '🌐 anfeta.com');
  const sortedDomGroups = sortResultGroups(
    [
      { key: '🌐 Sin dominio', items: [{ id: '1', name: '111 prompt notion IA' }] },
      { key: '🌐 anfeta.com', items: [{ id: '2', name: 'prtuzR | 1.anfeta.com | Fix' }] },
    ],
    'domain'
  );
  assert.equal(sortedDomGroups[0].key, '🌐 anfeta.com');
  assert.equal(sortedDomGroups[1].key, '🌐 Sin dominio');

  // Encabezados de Área nunca muestran APP/PROG en bruto y limpian ffase00
  assert.equal(getItemGroupKey({ name: realExample }, 'project_type'), '🏷️ Área: Aplicación');
  assert.equal(getItemGroupKey({ name: 'prtuzR | 💻 SSOFT | 11.s.03.00 Usos-weblab | 0.anfeta.com.03' }, 'project_type'), '🏷️ Área: Software');
  assert.doesNotMatch(parseVisualParts('01.00 REQUERIMIENTOS CONTROL DE JORNADA ffase00').title, /ffase00/i);
});

test('§3: Consulta personal automática genera únicamente códigos canónicos sin nombre antepuesto e incluye a Edwin', () => {
  const neftQuery = buildPersonWorkQuery('Neftali');
  assert.equal(neftQuery, 'nne00 OR nne11 OR nne22 OR nne33 OR nne000');
  assert.equal(extractPersonFromWorkQuery(neftQuery), 'Neftali');

  const edwinQuery = buildPersonWorkQuery('Edwin');
  assert.equal(edwinQuery, 'eed00 OR eed11 OR eed22 OR eed33 OR eed000');
  assert.equal(extractPersonFromWorkQuery(edwinQuery), 'Edwin');

  const oscarQuery = buildPersonWorkQuery('Oscar');
  assert.equal(oscarQuery, 'oos00 OR oos11 OR oos22 OR oos33 OR oos000');
  assert.equal(extractPersonFromWorkQuery(oscarQuery), 'Oscar');
  assert.equal(passiveReviewerTag('Oscar'), 'oos-000');

  // Variantes vigentes con guion normalizadas correctamente sin confundir jjo-000 pasivo vs jjo000 activo
  const scan = scanActivityTags('👥 #nne-11 ✅ jjo-000');
  assert.ok(scan.some((t) => t.person === 'Neftali' && t.role === 'template'));
  assert.ok(scan.some((t) => t.person === 'John' && t.role === 'template' && t.suffix === '000'));
  const scanActiveRev = scanActivityTags('rtuzR | Revision | jjo000');
  assert.ok(scanActiveRev.some((t) => t.person === 'John' && t.role === 'review'));
});

test('§4: Exclusión predeterminada de Ingresos y Egresos en trabajo personal y recuperación en vistas financieras', () => {
  const defaults = normalizeSearchTabConfig({});
  assert.equal(defaults.billingFilter, 'exclude');
  assert.equal(defaults.paymentFilter, 'exclude');

  assert.equal(isBillingItem({ id: 'p1', name: 'Actividad normal de soporte', properties: { Fuente: 'Tareas' } }), false);
  assert.equal(isBillingItem({ id: 'p2', name: 'Llamar para cobrar cliente', properties: { Fuente: 'Tareas' } }), false);
  const cobro = { id: 'p3', name: 'zcobrar Factura mensual', properties: { Fuente: 'Cobrar y pagar', Tipo: 'Ingreso' } };
  const pago = { id: 'p4', name: 'zpagar Servidor VPS', properties: { Fuente: 'Cobrar y pagar', Tipo: 'Egreso' } };
  assert.equal(isCobroItem(cobro), true);
  assert.equal(isPagoItem(pago), true);
  assert.equal(isBillingItem(cobro), true);
  assert.equal(isBillingItem(pago), true);
});

test('§6: Asignación rápida usa 1. y revisor pasivo jjo-000', () => {
  const built = quickRevisionTitle({
    type: 'AAPLI',
    title: 'Revisión urgente',
    person: 'Neftali',
    domain: 'anfeta.com',
    reviewer: 'John',
    month: '11',
  });
  assert.match(built, /#1\.anfeta\.com/);
  assert.match(built, /jjo-000/);
  assert.doesNotMatch(built, /jjo000/);
  assert.equal(passiveReviewerTag('John'), 'jjo-000');
});

test('§9: PPRTUZ TERMINADO-HOY-(POR HACER) conserva flujo activo sin finalizar definitivamente', () => {
  assert.equal(isTerminadoHoyStatus('PPRTUZ TERMINADO-HOY-(POR HACER)'), true);
  assert.equal(workflowState('PPRTUZ TERMINADO-HOY-(POR HACER)', ''), 'pending');
  const badge = workflowBadgePresentation('PPRTUZ TERMINADO-HOY-(POR HACER)', '');
  assert.equal(badge.shortLabel, 'HOY✓');
  assert.equal(badge.isCompletedToday, true);
});

test('§10: Parser/serializer de fecha [YYYY-MM-DD] en bloques to_do de Notion conserva links y texto', () => {
  const parsed = parseChecklistBlockDate('Revisar endpoint [2026-11-18]');
  assert.equal(parsed.plannedDate, '2026-11-18');
  assert.equal(parsed.cleanText, 'Revisar endpoint');

  const runs = [
    { type: 'text', text: { content: 'Abrir ', link: null }, annotations: { bold: true } },
    { type: 'text', text: { content: 'docs [2026-11-17]', link: { url: 'https://anfeta.com' } }, annotations: {} },
  ];
  const updated = applyChecklistDateToRuns(runs, '2026-11-19');
  assert.equal(updated[1].text.link.url, 'https://anfeta.com');
  assert.match(updated.map((r) => r.text.content).join(''), /\[2026-11-19\]$/);
  const cleared = applyChecklistDateToRuns(updated, null);
  assert.doesNotMatch(cleared.map((r) => r.text.content).join(''), /\[\d{4}-\d{2}-\d{2}\]/);
});

test('§13: detectMediaKind distingue audio .ogg vs video .mp4/.mkv/.mov', () => {
  assert.equal(detectMediaKind('https://cdn.notion.so/nota-voz.ogg?X-Amz=1'), 'audio');
  assert.equal(detectMediaKind('https://cdn.notion.so/grabacion.mkv?X-Amz=1'), 'video');
  assert.equal(detectMediaKind('https://cdn.notion.so/clip.mov'), 'video');
});

test('Cotización plantilla: no duplica sufijo .cotizacion y maneja link_mention/advertencias', async () => {
  const { buildCalendarQuickTemplateFinalTitle } = require(root + '/src/lib/templateCatalog.ts');
  const built = buildCalendarQuickTemplateFinalTitle({
    projectToken: 'ccoti',
    selectedDate: new Date('2026-11-18T10:00:00-06:00'),
    description: 'Cotizacion Etapas',
    domain: 'p.djexcavation.com.cotizacion',
    personName: 'Karla',
    templateOriginalTitle: 'prtuzR | 💻 ccoti | 📅 00.c.00.00 Cotizacion Etapas | 🌐 #p.dominio.com.cotizacion | 🛠 #descripcion | 💬 #ffase 00',
  });
  assert.match(built, /#p\.djexcavation\.com\.cotizacion \|/);
  assert.doesNotMatch(built, /\.cotizacion\.cotizacion/);

  // Mock Notion reads/writes for notionTemplateBody tolerant warning flow
  let mockTree = {
    tplPage: [
      { id: 'p-valid', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'Paso 1' }, plain_text: 'Paso 1' }] } },
      { id: 'p-link-mention', type: 'paragraph', paragraph: { rich_text: [{ type: 'mention', mention: { type: 'link_mention', link_mention: { href: 'https://anfeta.com/cotizacion', title: 'Cotizador ANFETA' } }, plain_text: 'Cotizador ANFETA', href: 'https://anfeta.com/cotizacion' }] } },
      { id: 'p-empty-mention', type: 'paragraph', paragraph: { rich_text: [{ type: 'mention', mention: { type: 'link_preview', link_preview: { url: 'https://example.com/ref' } }, plain_text: 'https://example.com/ref' }] } },
      { id: 'p-restricted', type: 'meeting_notes', meeting_notes: { block_type: 'meeting_notes' } },
      { id: 'p-notion-400', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'Bloque que rechaza Notion al escribir' }, plain_text: 'Bloque que rechaza Notion al escribir' }] } },
      { id: 'p-todo', type: 'to_do', to_do: { rich_text: [{ type: 'text', text: { content: 'Enviar propuesta' }, plain_text: 'Enviar propuesta' }], checked: false } },
    ],
  };
  let appendedChildren = [];
  const origLoad = Module._load;
  Module._load = function (name, parent, ...rest) {
    if (parent?.filename.endsWith('notionTemplateBody.ts')) {
      if (name === './notionCalendar') return { readBlocks: async (_s, id) => structuredClone(mockTree[id] || []) };
      if (name === './notionMutations') {
        return {
          notionRequest: async (_s, _url, method, body) => {
            if (method === 'DELETE') return {};
            const hasFailingBlock = (body?.children || []).some((b) =>
              b?.paragraph?.rich_text?.[0]?.text?.content?.includes('rechaza Notion')
            );
            if (hasFailingBlock) {
              throw new Error('Notion API 400: invalid test block');
            }
            appendedChildren.push(...(body?.children || []));
            return { results: (body?.children || []).map((_, idx) => ({ id: 'created-' + appendedChildren.length + '-' + idx })) };
          },
        };
      }
    }
    return origLoad.call(this, name, parent, ...rest);
  };
  try {
    delete require.cache[require.resolve(root + '/src/services/notionTemplateBody.ts')];
    const { prepareTemplateBodyWithWarnings, appendTemplateBodyWithWarnings } = require(root + '/src/services/notionTemplateBody.ts');
    const prep = await prepareTemplateBodyWithWarnings({}, 'tplPage');
    // meeting_notes omitted with warning; link_mention & link_preview converted cleanly to text runs with links
    assert.equal(prep.warnings.length, 1);
    assert.match(prep.warnings[0], /meeting_notes/);
    assert.equal(prep.nodes.length, 5);
    assert.equal(prep.nodes[1].block.paragraph.rich_text[0].type, 'text');
    assert.equal(prep.nodes[1].block.paragraph.rich_text[0].text.link.url, 'https://anfeta.com/cotizacion');
    assert.equal(prep.nodes[2].block.paragraph.rich_text[0].type, 'text');
    assert.equal(prep.nodes[2].block.paragraph.rich_text[0].text.link.url, 'https://example.com/ref');

    const app = await appendTemplateBodyWithWarnings({}, 'destPage', prep.nodes);
    assert.equal(app.appendedCount, 4);
    assert.equal(app.warnings.length, 1);
    assert.match(app.warnings[0], /rechaza Notion/);
    assert.equal(appendedChildren.length, 4);
    assert.equal(appendedChildren[3].type, 'to_do');
  } finally {
    Module._load = origLoad;
  }
});

test('Reunión 18/11 tarde: numeración visual sin f/cero inicial, área webs y transición pprtuz <-> prtuz', () => {
  assert.deepEqual(formatDisplayOrderParts('f01.01'), { full: '1.01', major: '1', minor: '.01' });
  assert.deepEqual(formatDisplayOrderParts('f12.01'), { full: '12.01', major: '12', minor: '.01' });
  assert.deepEqual(formatDisplayOrderParts('01.00'), { full: '1.00', major: '1', minor: '.00' });
  assert.deepEqual(formatDisplayOrderParts('f0.51'), { full: '0.51', major: '0', minor: '.51' });
  assert.deepEqual(formatDisplayOrderParts('f41.01'), { full: '41.01', major: '41', minor: '.01' });

  const webParsed = parseVisualParts('prtuzR | 💻 wwebs | 🌐 1.ejemplo.com.webs | 📅 11.w.f01.01 Header Menú');
  assert.equal(webParsed.orderCode, 'f01.01');
  assert.equal(formatAreaLabel(webParsed.area), 'webs');
  assert.equal(formatAreaLabel('WEB'), 'webs');

  const { progressiveStage, stripProgressiveStage, revisionPhaseTitle } = require(root + '/src/services/progressiveWorkflow.ts');
  const stage = progressiveStage('pprtuzR | 💻 wwebs | 📅 11.w.f01.01 Header Menú');
  assert.equal(stage?.code, 'pprtuzR');
  assert.equal(stage?.state, 'pending');
  assert.equal(stripProgressiveStage('pprtuzR | 💻 wwebs | 📅 11.w.f01.01 Header Menú').trim(), '| 💻 wwebs | 📅 11.w.f01.01 Header Menú');

  const toToday = revisionPhaseTitle('prtuzR | 💻 wwebs | 📅 11.w.f01.01 Header Menú | 👥 nne11', 'completed_today');
  assert.equal(toToday, 'pprtuzR | 💻 wwebs | 📅 11.w.f01.01 Header Menú | 👥 nne11');

  const backToPending = revisionPhaseTitle(toToday, 'pending');
  assert.equal(backToPending, 'prtuzR | 💻 wwebs | 📅 11.w.f01.01 Header Menú | 👥 nne11');

  const { pprtuzResetCandidate } = require(root + '/src/services/pprtuzDailyReset.ts');
  const makePage = (title, status, edited, locked = false) => ({
    id: 'page-1',
    last_edited_time: edited,
    archived: false,
    in_trash: false,
    properties: {
      Name: { type: 'title', title: [{ plain_text: title }] },
      Estado: { type: 'select', select: { name: status } },
      Responsable: { type: 'people', people: [{ name: 'Neftali' }] },
      Bloqueado: { type: 'checkbox', checkbox: locked },
    },
  });

  // Finished yesterday -> must reset at 01:00 AM next day
  assert.equal(
    pprtuzResetCandidate(makePage('pprtuzR | 💻 wwebs | Tarea', 'PPRTUZ TERMINADO-HOY-(POR HACER)', '2026-11-18T22:15:00-06:00'), 'Neftali', '2026-11-19'),
    true
  );
  // Already in review (rtuz) -> never reset back to pending
  assert.equal(
    pprtuzResetCandidate(makePage('rtuzR | 💻 wwebs | Tarea', 'EN REVISIÓN', '2026-11-18T22:15:00-06:00'), 'Neftali', '2026-11-19'),
    false
  );
  // Marked after 00:55 AM of current day -> protect current day's progress
  assert.equal(
    pprtuzResetCandidate(makePage('pprtuzR | 💻 wwebs | Tarea', 'PPRTUZ TERMINADO-HOY-(POR HACER)', '2026-11-19T01:30:00-06:00'), 'Neftali', '2026-11-19'),
    false
  );
  // A completion at 00:30 belongs to the new day, never reset at 01:00.
  assert.equal(pprtuzResetCandidate(makePage('pprtuzR Tarea', 'PPRTUZ TERMINADO-HOY-(POR HACER)', '2026-11-19T00:30:00-06:00'), 'Neftali', '2026-11-19'), false);
  assert.equal(pprtuzResetCandidate(makePage('pprtuzR Tarea', 'PPRTUZ TERMINADO-HOY-(POR HACER)', ''), 'Neftali', '2026-11-19'), false);
  // Locked page -> protected
  assert.equal(
    pprtuzResetCandidate(makePage('pprtuzR | 💻 wwebs | Tarea', 'PPRTUZ TERMINADO-HOY-(POR HACER)', '2026-11-18T22:15:00-06:00', true), 'Neftali', '2026-11-19'),
    false
  );
});

test('10) Visual month badges format 11 -> 11NOV and parse both 11.a.f41.00 and 11NOV.a.f41.00 cleanly', () => {
  assert.equal(formatMonthBadgeLabel('11'), '11NOV');
  assert.equal(formatMonthBadgeLabel('01'), '01ENE');
  assert.equal(formatMonthBadgeLabel('12'), '12DIC');
  assert.equal(formatMonthBadgeLabel('09SEPT'), '09SEP');

  const longPrefixed =
    'pprtuzD | 💻 AAPLI -- | 🌐 0.anfeta.com.aplicacion | 📅 11NOV.a.f41.00 Asistente recurrente: corregir funciones';
  const parsedLong = parseVisualParts(longPrefixed);
  assert.equal(formatMonthBadgeLabel(parsedLong.monthCode), '11NOV');
  assert.equal(parsedLong.orderCode, 'f41.00');
  assert.equal(parsedLong.area, 'APP');
  assert.equal(parsedLong.domain, 'anfeta.com');
  assert.equal(parsedLong.title, 'Asistente recurrente: corregir funciones');

  const parsedNumeric = parseVisualParts('11.a.f43.00 Asistente recurrente');
  assert.equal(parsedNumeric.monthCode, '11');
  assert.equal(formatMonthBadgeLabel(parsedNumeric.monthCode), '11NOV');
  assert.equal(parsedNumeric.orderCode, 'f43.00');
  assert.equal(parsedNumeric.area, 'APP');
  assert.equal(parsedNumeric.title, 'Asistente recurrente');

  assert.deepEqual(resultMonth({ name: '11.a.f41.00 Tarea' }), { year: 0, month: 11 });
  assert.equal(itemMatchesMonthFilter({ name: '11.a.f41.00 Tarea' }, '11NOV'), true);
  assert.equal(itemMatchesMonthFilter({ name: '11NOV.a.f43.00 Tarea' }, '11NOV'), true);
  assert.equal(itemMatchesMonthFilter({ name: '10.a.f41.00 Tarea' }, '11NOV'), false);

  assert.ok(
    getOrderNumericRank({ name: '11NOV.a.f41.00' }) < getOrderNumericRank({ name: '11NOV.a.f43.00' })
  );
});

test('11) FTFs normalizan dominios de persona o sin dominio a anfeta.com y badges Formato/En contenido van en fila', () => {
  const grokFtfTitle = 'Calendario CCALE NNOTI AACTI FTF FFFTFF JJOFTF INCIAL 0.john.com Grok bot --- FTF JJOFTF-FF';
  assert.equal(calendarDomain(grokFtfTitle), 'anfeta.com');
  assert.ok(!calendarDisplayTitle(grokFtfTitle).includes('john.com'));
  assert.equal(resolveItemDomain({ name: grokFtfTitle }), 'anfeta.com');
  assert.equal(getItemGroupKey({ name: grokFtfTitle }, 'domain'), '🌐 anfeta.com');

  for (const [title, chip] of [
    ['Final Grok bot --- FTF jjofTF final', 'john.com'],
    ['GGSTF Calendario 0000000 CCALE NNOTI AACTI FTF - MOVER AL TERMINAR JJOFF', 'genaro.com'],
    ['[p] 1.00 FTF | TERMINADO 12 Calendario 0000000 CCALE NNOTI AACTI FTF | prtuzR MOVER AL TERMINAR KKAFF', 'karla.com'],
    ['tuzCalendario AANDRADE Calendario 0000000 CCALE NNOTI AACTI FTF AANFF', 'andrade.com'],
    ['NNEFT FTF JJOFTF', 'neftali.com'],
    ['TERMINADO FTF Calendario 0000000 CCALE NNOTI AACTI FTF - MOVER AL TERMINAR', ''],
  ]) {
    assert.equal(resolveItemDomain({ name: title, domainChip: chip }), 'anfeta.com', `${title} (${chip})`);
    assert.equal(getItemGroupKey({ name: title, domainChip: chip }, 'domain'), '🌐 anfeta.com');
  }

  // Dominio explícito no personal en un item distinto (ej. weblab.mx) o actividad sin FTF se conservan
  assert.equal(resolveItemDomain({ name: 'PRACTICANTES FTF --- QAATITUD', domainChip: 'weblab.mx' }), 'weblab.mx');
  assert.equal(resolveItemDomain({ name: 'Proyecto cliente', domainChip: 'novakid.com' }), 'novakid.com');

  const badgesSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ResultIdentityBadges.tsx'), 'utf8');
  assert.match(badgesSrc, /shrink-0 whitespace-nowrap[^>]*>⚠️ Formato/);
  assert.match(badgesSrc, /shrink-0 whitespace-nowrap[^>]*>En contenido/);

  const tableSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ResultsVirtualTable.tsx'), 'utf8');
  assert.match(tableSrc, /border-\[#60A5FA\]\/30[^"]*\{highlightMatch|rounded bg-\[#1E293B\]\/70 border border-\[#60A5FA\]\/30/);
});

test('12) Aviso rápido para abrir 1 o varios resultados seleccionados en Notion', () => {
  const one = buildQuickOpenSelectionSummary([
    {
      id: '11111111111111111111111111111111',
      name: '[Revisiones] Configuracion inicial WordPress',
      source: 'Notion',
      externalUrl: 'https://www.notion.so/11111111111111111111111111111111',
    },
  ]);
  assert.equal(one.totalSelected, 1);
  assert.equal(one.notionUrls.length, 1);
  assert.match(one.headline, /¿Quieres verlo en Notion\?/);
  assert.equal(one.buttonLabel, 'Abrir en Notion ↗');

  const multi = buildQuickOpenSelectionSummary([
    { id: 'a1', name: 'Uno', source: 'Notion', externalId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    { id: 'a2', name: 'Dos', source: 'Notion', externalId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    { id: 'a3', name: 'Duplicado', source: 'Notion', externalId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  ]);
  assert.equal(multi.totalSelected, 3);
  assert.equal(multi.notionUrls.length, 2);
  assert.match(multi.headline, /3 resultados seleccionados/);
  assert.equal(multi.buttonLabel, 'Abrir 2 en Notion ↗');
  assert.equal(multi.cappedWarning, '');

  const capped = buildQuickOpenSelectionSummary(
    Array.from({ length: 18 }, (_, i) => ({
      id: `item-${i}`,
      name: `Act ${i}`,
      source: 'Notion',
      externalId: `${String(i + 10).padStart(32, '0')}`,
    })),
    15
  );
  assert.equal(capped.launchUrls.length, 15);
  assert.match(capped.buttonLabel, /Abrir primeros 15 de 18 en Notion/);
  assert.match(capped.cappedWarning, /15 pestañas/);

  const tableSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ResultsVirtualTable.tsx'), 'utf8');
  assert.match(tableSrc, /Abrir rápido en Notion \(1 clic\)/);
});

test('13) Códigos con año completo de 4 dígitos (11NOV.E.f27.2026) y finanzas de 2 dígitos (11NOV.E.f27.26) muestran año 2026 completo', () => {
  const fullYearTitle =
    'prtuzE | 💻 EEGRE -- | 🌐 0.acallimartinez.com AcalliMartinez | 📅 11NOV.E.f27.2026 2026 Pago Semana | 🛠️ [SSEMA NNOMI] | 👥 | ✅ jjo-000';
  const parsedFull = parseVisualParts(fullYearTitle);
  assert.equal(formatMonthBadgeLabel(parsedFull.monthCode), '11NOV');
  assert.equal(parsedFull.orderCode, 'f27.2026');
  assert.deepEqual(formatDisplayOrderParts(parsedFull.orderCode), { full: '27.2026', major: '27', minor: '.2026' });
  assert.equal(parsedFull.domain, 'acallimartinez.com');
  assert.doesNotMatch(parsedFull.title, /11NOV\.E\.f27\.2026|\.E\.f27|\bEEGRE\b/i);
  assert.match(parsedFull.rawTitle, /\bEEGRE\b/);
  assert.doesNotMatch(calendarDisplayTitle(fullYearTitle, 'acallimartinez.com'), /11NOV\.E\.f27\.2026|\bEEGRE\b/i);
  assert.deepEqual(resultMonth({ name: fullYearTitle }), { year: 2026, month: 11 });
  assert.equal(itemMatchesMonthFilter({ name: fullYearTitle }, '11NOV'), true);

  // En finanzas (.E. / .I.), el año de 2 dígitos (.26) también muestra el año completo 2026
  const shortYearEgreso =
    'prtuzE | 💻 EEGRE -- | 🌐 0.acallimartinez.com AcalliMartinez | 📅 11NOV.E.f27.26 2026 Pago Semana | 🛠️ [SSEMA NNOMI] | 👥 | ✅ jjo-000';
  const parsedShort = parseVisualParts(shortYearEgreso);
  assert.equal(formatMonthBadgeLabel(parsedShort.monthCode), '11NOV');
  assert.equal(parsedShort.orderCode, 'f27.2026');
  assert.deepEqual(formatDisplayOrderParts(parsedShort.orderCode), { full: '27.2026', major: '27', minor: '.2026' });
  assert.deepEqual(resultMonth({ name: shortYearEgreso }), { year: 2026, month: 11 });

  const shortYearIngreso = 'prtuzI | 💻 IINGR -- | 🌐 1.cliente.com | 📅 12DIC.I.f05.26 Cobro mensual';
  const parsedIngreso = parseVisualParts(shortYearIngreso);
  assert.equal(formatMonthBadgeLabel(parsedIngreso.monthCode), '12DIC');
  assert.equal(parsedIngreso.orderCode, 'f05.2026');
  assert.deepEqual(formatDisplayOrderParts(parsedIngreso.orderCode), { full: '5.2026', major: '5', minor: '.2026' });
  assert.doesNotMatch(parsedIngreso.title, /\bIINGR(?:E)?\b/i);
  assert.doesNotMatch(parseVisualParts('prtuzI | 💻 IINGRE -- | 🌐 1.cliente.com | 📅 11NOV.I.f27.26 Cobro cliente').title, /\bIINGRE\b/i);
  assert.doesNotMatch(calendarDisplayTitle('prtuzI | 💻 IINGRE -- | 🌐 1.cliente.com | 📅 11NOV.I.f27.26 Cobro cliente', 'cliente.com'), /\bIINGRE\b/i);
  assert.deepEqual(resultMonth({ name: shortYearIngreso }), { year: 2026, month: 12 });

  // Otras ramas (.a., .w., .s.) conservan subfases de 2 dígitos sin alterarlas, pero sí aceptan año explícito de 4 dígitos
  const nonFinanceSubphase = parseVisualParts('prtuzR | 💻 AAPLI | 📅 11NOV.a.f27.26 Subfase veintiseis');
  assert.equal(nonFinanceSubphase.orderCode, 'f27.26');
  assert.deepEqual(resultMonth({ name: '11NOV.a.f27.26 Subfase' }), { year: 0, month: 11 });

  const nonFinanceFullYear = parseVisualParts('prtuzR | 💻 AAPLI | 📅 11NOV.a.f27.2026 Entrega anual');
  assert.equal(nonFinanceFullYear.orderCode, 'f27.2026');
  assert.deepEqual(resultMonth({ name: '11NOV.a.f27.2026 Entrega anual' }), { year: 2026, month: 11 });

  // Orden numérico consistente y finito para 4 dígitos
  assert.equal(getOrderNumericRank({ name: fullYearTitle }), getOrderNumericRank({ name: shortYearEgreso }));
  assert.ok(getOrderNumericRank({ name: '11NOV.E.f01.2026 Pago 1' }) < getOrderNumericRank({ name: fullYearTitle }));
  assert.ok(getOrderNumericRank({ name: fullYearTitle }) < getOrderNumericRank({ name: '11NOV.E.f30.2026 Pago 30' }));
  assert.ok(getOrderNumericRank({ name: '11NOV.E.f27.2026 Pago' }) < getOrderNumericRank({ name: '11NOV.E.f27.2027 Pago' }));

  // Flujo financiero: EEGRE -> egreso (cruz roja), IINGRE/IINGR -> ingreso (cruz verde)
  assert.equal(parsedFull.financeFlow, 'egreso');
  assert.equal(parsedShort.financeFlow, 'egreso');
  assert.equal(parsedIngreso.financeFlow, 'ingreso');
  assert.equal(detectFinanceFlow('prtuzI | 💻 IINGRE -- | 🌐 1.cliente.com | 📅 11NOV.I.f27.26 Cobro'), 'ingreso');
  assert.equal(detectFinanceFlow('EEGRE Pago de hosting mensual'), 'egreso');
  assert.equal(detectFinanceFlow('IINGRE Cobro cliente'), 'ingreso');
  assert.equal(detectFinanceFlow('IINGR Cobro cliente'), 'ingreso');
  assert.equal(detectFinanceFlow('prtuzR | 💻 AAPLI -- | 🌐 1.anfeta.com.aplicacion | 📅 11.a.f41.01 corregir anfeta'), '');
  assert.equal(detectFinanceFlow('Llamar para cobrar cliente'), '');

  const financeBadgeSrc = fs.readFileSync(path.join(root, 'src/components/FinanceFlowBadge.tsx'), 'utf8');
  assert.match(financeBadgeSrc, /text-red-400/);
  assert.match(financeBadgeSrc, /text-emerald-400/);
  const scopePillsSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ScopePillsRow.tsx'), 'utf8');
  assert.match(scopePillsSrc, /label: "zE".*financeFlow: "egreso"/);
  assert.match(scopePillsSrc, /label: "zI".*financeFlow: "ingreso"/);
  assert.equal(isPagoItem({ name: fullYearTitle, source: 'Notion', sourceName: 'Cobrar y pagar' }), true);
  assert.equal(isCobroItem({ name: fullYearTitle, source: 'Notion', sourceName: 'Cobrar y pagar' }), false);
  assert.equal(isCobroItem({ name: shortYearIngreso, source: 'Notion', sourceName: 'Cobrar y pagar' }), true);
  assert.equal(isPagoItem({ name: shortYearIngreso, source: 'Notion', sourceName: 'Cobrar y pagar' }), false);

  // Filtro Vistas detecta "vsz" en cualquier parte del título (ej. VsZProyectos)
  const { isNotionViewItem } = require(root + '/src/lib/notionViewsCatalog.ts');
  assert.equal(
    isNotionViewItem({
      name: 'prtuzR | 💻 PPROY MMANG | 🌐 0.weblab.mx | 📅 11NOV.f01.00 Proyectos mensuales noviembre SEO y Ads | 🛠️ PPROY-MMENS-SSEO-AADS | 👥 jjo00 jjo VsZProyectos pproy',
    }),
    true
  );
  assert.equal(isNotionViewItem({ name: 'prtuzR | 💻 AAPLI | Tarea normal sin vista' }), false);
  const tableSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ResultsVirtualTable.tsx'), 'utf8');
  assert.match(tableSrc, /FinanceFlowBadge/);
  assert.match(tableSrc, /toggleGroupCollapsed/);
  assert.match(tableSrc, /Ocultar grupos/);
  assert.match(tableSrc, /data-selected-full-title/);

  // Ruta visible de "Cobrar y pagar" (base 2eeabd7d-91b7-81a5-a2ee-c9a20d3d656a) se muestra como BDzU
  const { formatNotionSourceDisplayName, formatNotionDisplayPathText, NOTION_BASE_DATABASE_IDS } = require(root + '/src/lib/notionBaseCatalog.ts');
  assert.equal(NOTION_BASE_DATABASE_IDS['2eeabd7d-91b7-815f-b649-000bfdc93a2b'], '2eeabd7d-91b7-81a5-a2ee-c9a20d3d656a');
  assert.equal(formatNotionSourceDisplayName('Cobrar y pagar'), 'BDzU');
  assert.equal(formatNotionSourceDisplayName('Revisiones'), 'Revisiones');
  assert.equal(formatNotionDisplayPathText('[Cobrar y pagar] prtuzE | 💻 EEGRE --'), '[BDzU] prtuzE | 💻 EEGRE --');
  assert.equal(getItemGroupKey({ name: fullYearTitle, source: 'Notion', sourceName: 'Cobrar y pagar' }, 'database'), '🗃️ BDzU');
});

test('14) Predictivo resalta en primer lugar la base/ubicación donde vive la mayoría de resultados (BDzU, Revisiones, Dropbox, etc.)', () => {
  const {
    computeInlineSuggestions,
    computeDominantLocation,
    itemMatchesLocationBase,
    predictiveExcludeToken,
  } = require(root + '/src/lib/inlinePredictiveEngine.ts');

  const bdzuRows = [
    { id: '1', name: 'prtuzI | 💻 IINGRE | 🌐 1.cliente1.com | 📅 11NOV.I.f10.2026 Cobro 1', source: 'Notion', sourceName: 'Cobrar y pagar', assignedPerson: 'John' },
    { id: '2', name: 'prtuzI | 💻 IINGRE | 🌐 1.cliente2.com | 📅 11NOV.I.f15.2026 Cobro 2', source: 'Notion', sourceName: 'Cobrar y pagar', assignedPerson: 'John' },
    { id: '3', name: 'prtuzI | 💻 IINGRE | 🌐 1.cliente3.com | 📅 11NOV.I.f20.2026 Cobro 3', source: 'Notion', sourceName: 'Cobrar y pagar', assignedPerson: 'John' },
  ];
  const bdzuSugs = computeInlineSuggestions('prtuzi', bdzuRows, []);
  assert.equal(bdzuSugs[0].type, 'database');
  assert.equal(bdzuSugs[0].label, 'BDzU');
  assert.equal(bdzuSugs[0].count, 3);
  assert.equal(bdzuSugs[0].share, 100);
  assert.equal(bdzuSugs[0].isPrimaryLocation, true);
  assert.equal(predictiveExcludeToken(bdzuSugs[0]), '-bdzu');
  assert.equal(itemMatchesLocationBase(bdzuRows[0], 'BDzU'), true);
  assert.equal(itemMatchesLocationBase(bdzuRows[0], 'Revisiones'), false);

  const domBdzu = computeDominantLocation(bdzuRows);
  assert.equal(domBdzu?.label, 'BDzU');
  assert.equal(domBdzu?.scopeId, 'BDzU');
  assert.equal(domBdzu?.share, 100);

  // Mezcla de bases donde Revisiones tiene mayoría (4 de 6 = 67%)
  const mixedRows = [
    { id: 'r1', name: 'prtuzR | 💻 AAPLI | 🌐 1.anfeta.com | Fix 1', source: 'Notion', sourceName: 'Revisiones' },
    { id: 'r2', name: 'prtuzR | 💻 AAPLI | 🌐 1.anfeta.com | Fix 2', source: 'Notion', sourceName: 'Revisiones' },
    { id: 'r3', name: 'prtuzR | 💻 AAPLI | 🌐 1.anfeta.com | Fix 3', source: 'Notion', sourceName: 'Revisiones' },
    { id: 'r4', name: 'prtuzR | 💻 AAPLI | 🌐 1.anfeta.com | Fix 4', source: 'Notion', sourceName: 'Revisiones' },
    { id: 'c1', name: 'Cliente anfeta.com', source: 'Notion', sourceName: 'Clientes' },
    { id: 'd1', name: 'anfeta-logo.png', source: 'Dropbox', sourceName: 'Dropbox', type: 'FILE' },
  ];
  const mixedSugs = computeInlineSuggestions('anfeta', mixedRows, []);
  assert.equal(mixedSugs[0].type, 'database');
  assert.equal(mixedSugs[0].label, 'Revisiones');
  assert.equal(mixedSugs[0].share, 67);
  assert.equal(mixedSugs[0].isPrimaryLocation, true);
  assert.equal(computeDominantLocation(mixedRows)?.scopeId, 'Revisiones');

  // Archivos mayoritariamente en Dropbox
  const dropboxRows = [
    { id: 'f1', name: 'logo-final.png', source: 'Dropbox', sourceName: 'Dropbox', type: 'FILE' },
    { id: 'f2', name: 'logo-dark.png', source: 'Dropbox', sourceName: 'Dropbox', type: 'FILE' },
  ];
  const dbxSugs = computeInlineSuggestions('logo', dropboxRows, []);
  assert.equal(dbxSugs[0].type, 'database');
  assert.equal(dbxSugs[0].label, 'Dropbox');
  assert.equal(dbxSugs[0].isPrimaryLocation, true);
  assert.equal(predictiveExcludeToken(dbxSugs[0]), '-source:dropbox');

  // normalizeSearchTabConfig conserva criterios de tipo database
  const cfg = normalizeSearchTabConfig({
    activeCriteria: [{ id: 'database_bdzu', type: 'database', label: 'BDzU', value: 'BDzU', icon: '🗃️' }],
  });
  assert.equal(cfg.activeCriteria.length, 1);
  assert.equal(cfg.activeCriteria[0].type, 'database');
});

test('15) Debates de Notion: firmas de autor, extracción de @menciones (@iisai@pprin.com, @Oscar, @todos) y agrupación de hilos', () => {
  const {
    extractDebateMentions,
    parseSignedDebateBody,
    formatSignedDebateBody,
    groupDebateThreads,
  } = require(root + '/src/services/notionComments.ts');

  const sample = 'Revisar con John que todos los titulos esten correctos @iisai@pprin.com @Oscar @jjohn';
  const mentions = extractDebateMentions(sample);
  assert.deepEqual(mentions.sort(), ['Isaias', 'John', 'Oscar']);

  const allMentions = extractDebateMentions('Aviso general @todos revisar hoy');
  assert.ok(allMentions.includes('Neftali'));
  assert.ok(allMentions.includes('Oscar'));
  assert.ok(allMentions.includes('John'));

  const signed = formatSignedDebateBody('Neftali', 'Ya quedó revisado @Isaias');
  assert.equal(signed, '[Neftali] Ya quedó revisado @Isaias');
  // Idempotente si ya trae firma
  assert.equal(formatSignedDebateBody('Neftali', signed), signed);

  const parsedSigned = parseSignedDebateBody(signed);
  assert.equal(parsedSigned.author, 'Neftali');
  assert.equal(parsedSigned.authorIsAnfeta, true);
  assert.equal(parsedSigned.text, 'Ya quedó revisado @Isaias');

  const parsedRaw = parseSignedDebateBody('Comentario directo desde Notion @iisai@pprin.com');
  assert.equal(parsedRaw.author, 'ANFETA');
  assert.equal(parsedRaw.authorIsAnfeta, false);

  const threads = groupDebateThreads([
    { id: 'c2', discussionId: 'd1', pageId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', author: 'Isaias', authorIsAnfeta: true, mentions: ['John'], text: 'Listo @John', rawText: '[Isaias] Listo @John', createdTime: '2026-12-07T21:40:00.000Z' },
    { id: 'c1', discussionId: 'd1', pageId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', author: 'ANFETA', authorIsAnfeta: false, mentions: ['Isaias'], text: 'Revisar @iisai@pprin.com', rawText: 'Revisar @iisai@pprin.com', createdTime: '2026-12-07T21:34:00.000Z' },
    { id: 'c3', discussionId: 'd2', pageId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', author: 'John', authorIsAnfeta: true, mentions: ['Neftali'], text: 'Nuevo hilo @Neftali', rawText: '[John] Nuevo hilo @Neftali', createdTime: '2026-12-07T21:45:00.000Z' },
  ]);
  assert.equal(threads.length, 2);
  assert.equal(threads[0].discussionId, 'd2');
  assert.equal(threads[1].discussionId, 'd1');
  assert.equal(threads[1].comments[0].id, 'c1');
  assert.equal(threads[1].comments[1].id, 'c2');

  const debatesSrc = fs.readFileSync(path.join(root, 'src/components/NotionDebatesPanel.tsx'), 'utf8');
  assert.match(debatesSrc, /uploadFileDirectToNotion/);
  assert.match(debatesSrc, /toggleAudioRecording/);
  assert.match(debatesSrc, /onPaste=\{handlePaste\}/);
});

test('16) Checklist dentro de desplegables: cache de padre en toggle, rich_text y errores visibles al fallar Notion', async () => {
  const { applyChecklistDateToRuns } = require(root + '/src/lib/checklistBlockDates.ts');
  const { updateChecklistBlocksPlannedDate } = require(root + '/src/services/notionBlockEditor.ts');

  const runs = [
    { type: 'text', text: { content: 'Solicitar ' }, annotations: { bold: true } },
    { type: 'text', text: { content: 'redes', link: { url: 'https://jdexcavations.com' } } },
  ];
  const withDate = applyChecklistDateToRuns(runs, '2026-12-08');
  assert.equal(withDate[withDate.length - 1].text.content, ' [2026-12-08]');
  assert.equal(withDate[1].text.link.url, 'https://jdexcavations.com');

  const pageId = '42fabd7d91b781bab2bce767176998c4';
  const toggleId = '11111111111111111111111111111111';
  const todo1 = '22222222222222222222222222222221';
  const todo2 = '22222222222222222222222222222222';
  const settings = { notionToken: 'secret_test_token' };

  const calls = [];
  const origFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ url: String(url), method });
    if (String(url).includes('/pages/' + pageId) && method === 'GET') {
      return new Response(JSON.stringify({
        object: 'page',
        id: pageId,
        archived: false,
        in_trash: false,
        properties: {
          'Assignee/ Ejecutor Principal': { type: 'people', people: [{ email: 'eedwi@practicante.com' }] },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).includes('/blocks/' + toggleId) && method === 'GET') {
      return new Response(JSON.stringify({
        object: 'block',
        id: toggleId,
        type: 'toggle',
        archived: false,
        in_trash: false,
        parent: { type: 'page_id', page_id: pageId },
        toggle: { rich_text: [{ type: 'text', plain_text: 'Pasos', text: { content: 'Pasos' } }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if ((String(url).includes('/blocks/' + todo1) || String(url).includes('/blocks/' + todo2)) && method === 'GET') {
      const id = String(url).includes(todo1) ? todo1 : todo2;
      return new Response(JSON.stringify({
        object: 'block',
        id,
        type: 'to_do',
        archived: false,
        in_trash: false,
        parent: { type: 'block_id', block_id: toggleId },
        to_do: { checked: false, rich_text: [{ type: 'text', plain_text: 'Check en toggle', text: { content: 'Check en toggle' } }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if ((String(url).includes('/blocks/' + todo1) || String(url).includes('/blocks/' + todo2)) && method === 'PATCH') {
      const id = String(url).includes(todo1) ? todo1 : todo2;
      return new Response(JSON.stringify({ object: 'block', id, type: 'to_do' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ message: 'Unexpected URL: ' + url }), { status: 404 });
  };

  try {
    await updateChecklistBlocksPlannedDate(settings, 'John', pageId, [
      { blockId: todo1, plannedDate: '2026-12-08' },
      { blockId: todo2, plannedDate: '2026-12-08' },
    ]);
    const pageGets = calls.filter((c) => c.method === 'GET' && c.url.includes('/pages/' + pageId));
    const toggleGets = calls.filter((c) => c.method === 'GET' && c.url.includes('/blocks/' + toggleId));
    const patches = calls.filter((c) => c.method === 'PATCH');
    assert.equal(pageGets.length, 1, 'Debe validar acceso a la página una sola vez por lote');
    assert.equal(toggleGets.length, 1, 'Debe reutilizar la verificación del toggle padre entre checks hermanos');
    assert.equal(patches.length, 2, 'Debe actualizar ambos to_do dentro del desplegable');

    await assert.rejects(
      () => updateChecklistBlocksPlannedDate(settings, 'John', pageId, []),
      /No se recibieron checks válidos/
    );
  } finally {
    global.fetch = origFetch;
  }

  const modalSrc = fs.readFileSync(path.join(root, 'src/components/CalendarHost/UnifiedActivityModal.tsx'), 'utf8');
  assert.match(modalSrc, /role="alert"/);
  assert.match(modalSrc, /No tienes permiso para editar o programar checks/);
  assert.match(modalSrc, /daily\.backlogPending\.slice\(0,\s*5\)\.map\(\(i\)\s*=>\s*i\.blockId\s*\|\|\s*i\.id\)/);
});

test('17) Buscador: agrupación Dominio/Persona, Terminados/No terminados y exclusión de años (2027)', () => {
  const { getItemGroupKey } = require(root + '/src/lib/activeResultsFirst.ts');
  const { resultYear, isItemExcludedByYear } = require(root + '/src/lib/searchMonthOrder.ts');
  const { normalizeSearchTabConfig } = require(root + '/src/lib/searchTabConfig.ts');

  assert.equal(getItemGroupKey({ name: 'prtuz | 💻 WWEBS | 12DIC.w.f01.01 Tarea', updateStatus: 'Por hacer' }, 'completed'), '⏳ No terminados');
  assert.equal(getItemGroupKey({ name: 'tuz | 💻 WWEBS | 12DIC.w.f01.01 Tarea', updateStatus: 'Terminada' }, 'completed'), '✅ Terminados');
  assert.equal(getItemGroupKey({ name: 'prtuz | 💻 WWEBS | 12DIC.w.f01.01 Sin web | 👥 eed11', assignee: 'Edwin' }, 'domain'), '👤 Edwin');
  assert.equal(getItemGroupKey({ name: 'prtuz | 🌐 calderasdelnorte.com | 12DIC.w.f01.01 SEO' }, 'domain'), '🌐 calderasdelnorte.com');

  const row2027 = { name: 'aprtuzE | 📅 12DIC.E.f01.2027 Pago futuro' };
  const row2026 = { name: 'aprtuzE | 📅 12DIC.E.f01.2026 Pago actual' };
  assert.equal(resultYear(row2027), 2027);
  assert.equal(isItemExcludedByYear(row2027, [2027]), true);
  assert.equal(isItemExcludedByYear(row2026, [2027]), false);

  const cfg = normalizeSearchTabConfig({ excludedYears: [2027, '2027', 1999] });
  assert.deepEqual(cfg.excludedYears, [2027]);
});

test('18) Páginas archivadas: archive-page y cleanupExpiredResponsePages registran tombstone, invalidan snapshot y ResultsViewHost filtra deletedPageIds', () => {
  const routeSrc = fs.readFileSync(path.join(root, 'src/app/api/data/route.ts'), 'utf8');
  assert.match(routeSrc, /eventType:\s*'response_cleanup'/);
  assert.match(routeSrc, /eventType:\s*'manual_archive'/);
  assert.match(routeSrc, /body\?\.action==='archive-page'\|\|body\?\.action==='archive-item'/);

  const hostSrc = fs.readFileSync(path.join(root, 'src/components/ResultsViewHost/ResultsViewHost.tsx'), 'utf8');
  assert.match(hostSrc, /recentData\?\.deletedPageIds/);
  assert.match(hostSrc, /rememberDeletedPages\(currentUser,\s*deletedFromSync\)/);
});
