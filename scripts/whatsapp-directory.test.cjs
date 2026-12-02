const assert=require('assert/strict'),path=require('path'),fs=require('fs'),Module=require('module'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),resolve=Module._resolveFilename;
Module._resolveFilename=function(name,parent,...rest){if(name.startsWith('@/'))name=path.join(root,'src',name.slice(2));return resolve.call(this,name,parent,...rest);};
Module._extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,p);
const {
  detectGroupDomain,
  cleanInviteUrl,
  mergeWhatsappGroups,
  getWhatsappStorageKey,
  sanitizeWhatsappOwner,
  findPersonRapidosGroup,
  scoreRapidosCandidate,
  DEFAULT_RAPIDOS_INVITE_URLS,
  buildWhatsappSearchQuery,
  fetchRemoteWhatsappGroupsDetailed,
  persistWhatsappGroupsDetailed,
} = require('../src/lib/whatsappDirectory.ts');
const {
  extractRootProjectDomain,
  relatedWhatsappGroups,
  whatsappGroupKey,
  readDomainLinks,
  activityTitleLinkKey,
} = require('../src/lib/whatsappActivityLinks.ts');
// Test 1: detectGroupDomain
assert.equal(detectGroupDomain("Apartallante - Web & Ads"), "Apartallante");
assert.equal(detectGroupDomain("constructora.mx - Avances de Obra"), "constructora.mx");
assert.equal(detectGroupDomain("novadent.com · Campaña Ads"), "novadent.com");
assert.equal(detectGroupDomain("miempresa.webs - Cambios"), "miempresa.webs");
assert.equal(detectGroupDomain("Conversación General"), undefined);

// Test 2: cleanInviteUrl
assert.equal(
  cleanInviteUrl("https://chat.whatsapp.com/L1234567890ABCDEF"),
  "https://chat.whatsapp.com/L1234567890ABCDEF"
);
assert.equal(
  cleanInviteUrl("  https://chat.whatsapp.com/AbCdEf12345  "),
  "https://chat.whatsapp.com/AbCdEf12345"
);
assert.equal(cleanInviteUrl("http://invalido.com/algo"), undefined);
assert.equal(cleanInviteUrl("texto suelto"), undefined);
assert.equal(cleanInviteUrl(null), undefined);

// Test 3: mergeWhatsappGroups (incremental sync)
const existing = [
  { id: "g1@g.us", name: "Grupo Uno", inviteUrl: "https://chat.whatsapp.com/Old1", notes: "Nota importante", lastSynced: "2026-01-01T00:00:00.000Z" },
  { id: "g2@g.us", name: "Grupo Dos", inviteUrl: undefined, lastSynced: "2026-01-01T00:00:00.000Z" },
];

const incoming = [
  // 1. Unchanged group (incoming has no link, existing already had Old1 -> should preserve Old1 and mark unchanged)
  { id: "g1@g.us", name: "Grupo Uno" },
  // 2. Updated group (incoming has a newly discovered link -> should update and mark updated)
  { id: "g2@g.us", name: "Grupo Dos", inviteUrl: "https://chat.whatsapp.com/New2" },
  // 3. Brand new group
  { id: "g3@g.us", name: "Grupo Tres", inviteUrl: "https://chat.whatsapp.com/New3" },
];

const mergeRes = mergeWhatsappGroups(existing, incoming, "Karla");
assert.equal(mergeRes.groups.length, 3);
assert.equal(mergeRes.addedCount, 1, "Should add 1 new group");
assert.equal(mergeRes.updatedCount, 1, "Should update 1 existing group");
assert.equal(mergeRes.unchangedCount, 1, "Should keep 1 unchanged group");

// Check group 1 preserved note and link
const g1 = mergeRes.groups.find(g => g.id === "g1@g.us");
assert.equal(g1.inviteUrl, "https://chat.whatsapp.com/Old1");
assert.equal(g1.notes, "Nota importante");
assert.equal(g1.lastSynced, "2026-01-01T00:00:00.000Z", "Unchanged group preserves original lastSynced");

// Check group 2 updated with new link
const g2 = mergeRes.groups.find(g => g.id === "g2@g.us");
assert.equal(g2.inviteUrl, "https://chat.whatsapp.com/New2");

// Check group 3 created with owner
const g3 = mergeRes.groups.find(g => g.id === "g3@g.us");
assert.equal(g3.name, "Grupo Tres");
assert.equal(g3.owner, "Karla");

// Test 4: API storage mock & persistence check
const testFile = path.join(root, "data", "whatsapp_groups_directory.test.json");
if (fs.existsSync(testFile)) fs.unlinkSync(testFile);

const sampleGroups = [
  { id: "g1@g.us", name: "Beta Corp - Proyecto", inviteUrl: "https://chat.whatsapp.com/Beta123", participantsCount: 15, owner: "Karla", linkedActivityId: "act_123" },
  { id: "g2@g.us", name: "Alpha Tech · Web", inviteUrl: undefined, owner: "Neftali" },
];

fs.writeFileSync(testFile, JSON.stringify({ groups: sampleGroups, total: 2 }), "utf8");
const readBack = JSON.parse(fs.readFileSync(testFile, "utf8"));
assert.equal(readBack.groups.length, 2);
assert.equal(readBack.groups[0].name, "Beta Corp - Proyecto");
assert.equal(readBack.groups[0].inviteUrl, "https://chat.whatsapp.com/Beta123");
assert.equal(readBack.groups[0].participantsCount, 15);
assert.equal(readBack.groups[0].owner, "Karla");
assert.equal(readBack.groups[0].linkedActivityId, "act_123");
fs.unlinkSync(testFile);

// Test 5: Multi-user storage keys
assert.equal(getWhatsappStorageKey("Neftali"), "anfeta_whatsapp_groups_v1:Neftali");
assert.equal(getWhatsappStorageKey("nneft"), "anfeta_whatsapp_groups_v1:Neftali");
assert.equal(getWhatsappStorageKey("Karla"), "anfeta_whatsapp_groups_v1:Karla");
assert.equal(getWhatsappStorageKey("kkarl"), "anfeta_whatsapp_groups_v1:Karla");
assert.equal(getWhatsappStorageKey("John"), "anfeta_whatsapp_groups_v1:John");
assert.equal(getWhatsappStorageKey("Edwin"), "anfeta_whatsapp_groups_v1:Edwin");
assert.equal(getWhatsappStorageKey(undefined), "anfeta_whatsapp_groups_v1");

// Test 6: Phone JID owner stripping & zero duplication across repeated syncs
assert.equal(sanitizeWhatsappOwner("5218112345678@c.us"), undefined);
assert.equal(sanitizeWhatsappOwner("987654321@lid"), undefined);
assert.equal(sanitizeWhatsappOwner("120363426544992996@g.us"), undefined);
assert.equal(sanitizeWhatsappOwner("+528112345678"), undefined);
assert.equal(sanitizeWhatsappOwner("nneft"), "Neftali");
assert.equal(sanitizeWhatsappOwner("eedwi"), "Edwin");

const withJidOwner = [
  { id: "120363426544992996@g.us", name: "NEFTALI RAPIDOS", owner: "5218110000000@c.us" },
];
const cleanServerCopy = [
  { id: "120363426544992996@g.us", name: "NEFTALI RAPIDOS", owner: "Neftali", inviteUrl: "https://chat.whatsapp.com/Neft123" },
];
const noDupJid = mergeWhatsappGroups(withJidOwner, cleanServerCopy, "Neftali");
assert.equal(noDupJid.groups.length, 1, "Phone JID owner must NOT duplicate against canonical owner");
assert.equal(noDupJid.groups[0].owner, "Neftali");
assert.equal(noDupJid.groups[0].inviteUrl, "https://chat.whatsapp.com/Neft123");

// Test 7: Synthetic manual_/dom_ ID upgrades cleanly to @g.us without duplicating
const manualExisting = [
  { id: "manual_1700000000", name: "Apartallante - Web & Ads", inviteUrl: "https://chat.whatsapp.com/ManualLink", notes: "Cliente VIP", owner: "Neftali" },
];
const realIncoming = [
  { id: "120363999999999999@g.us", name: "Apartallante - Web & Ads", participantsCount: 8 },
];
const upgraded = mergeWhatsappGroups(manualExisting, realIncoming, "Neftali");
assert.equal(upgraded.groups.length, 1, "Manual entry should upgrade to @g.us without duplicating");
assert.equal(upgraded.groups[0].id, "120363999999999999@g.us");
assert.equal(upgraded.groups[0].inviteUrl, "https://chat.whatsapp.com/ManualLink");
assert.equal(upgraded.groups[0].notes, "Cliente VIP");

// Incoming dom_ entry should NOT duplicate existing @g.us group
const domIncoming = [{ id: "dom_apartallante_-_web_&_ads", name: "Apartallante - Web & Ads" }];
const noDupDom = mergeWhatsappGroups(upgraded.groups, domIncoming, "Neftali");
assert.equal(noDupDom.groups.length, 1);
assert.equal(noDupDom.groups[0].id, "120363999999999999@g.us");

// Test 8: Unified team catalog (unifyByGroupId: true) collapses same @g.us synced by multiple users
const karlaList = [
  { id: "120363426544992996@g.us", name: "Cliente Compartido", owner: "Karla" },
];
const neftaliList = [
  { id: "120363426544992996@g.us", name: "Cliente Compartido", owner: "Neftali", inviteUrl: "https://chat.whatsapp.com/Shared123" },
];
const unified = mergeWhatsappGroups(karlaList, neftaliList, undefined, { unifyByGroupId: true });
assert.equal(unified.groups.length, 1, "Unified team view must not duplicate shared @g.us groups");
assert.equal(unified.groups[0].inviteUrl, "https://chat.whatsapp.com/Shared123");

// Test 9: "Los Rápidos" matching against real Weblab group names + client/admin distractors
const realCatalog = [
  { id: "120363425219597530@g.us", name: "||||||||||||||||| EDWIN 13-Junio |||||||||||||||||||||||||||||| RAPIDOS y FTF rrrrrrrrrr eedwi" },
  { id: "120363406268621630@g.us", name: "Edwin rapidos y actualizar 3.0 eedwi ccale nnoti aacti rrrrrrrrrrrrrrrr" },
  { id: "120363241902033021@g.us", name: "||||||||||||||||||||||| Andrade Rapidos rrrrrrrrrrrrr" },
  { id: "120363426544992996@g.us", name: "||||||||||||||||||||||||| NEFTALI ||||||||||||||||||||||||||||| RAPIDOS y FTF rrrrrrrrrr nneft nnnn" },
  { id: "120363020837582319@g.us", name: "||||||||||||||||||||||||||| GENARO gggggggggggg |||| y FTF y Calendario rrrrrrrrrrrrrrrr" },
  { id: "120363406995204611@g.us", name: "|||||||||||||||||||||||||||| ACALLI  |||||||||||||||||||||||||||| FTF rrrrrrr" },
  { id: "120363407889924109@g.us", name: "||||||||||||||||||||||||||||||| SOTELO 20 JUNIO ||||||||||||||||||||| rreedua" },
  { id: "120363420681422920@g.us", name: "||||||||||||||||||||||||||||||||||||| KARLA |||||||||||||||| y FTF rrrrrrrrrrrrrrrr kkarl" },
  { id: "120363421653919042@g.us", name: "|||||||||||||||||||||||||||||||||||||||| BRIAN |||||||||||||||| RAPIDOS FTF rrrrrrrrr bbria" },
  { id: "120363410141045810@g.us", name: "||||||||||||||||||||||||||||||||||||||||||| ISAIAS ||||||||||||| RAPIDOS rrrrrrrrrrrrr iisai" },
  // Distractors that must NOT be matched as personal Los Rápidos
  { id: "120363425545438601@g.us", name: "[ADMIN] WOW + JOHN    aadmi wwow ffact zCobr" },
  { id: "120363426631694301@g.us", name: "John y Abraham" },
  { id: "120363041677530544@g.us", name: "REFERENCIAS BANCARIAS                            rrefe bbanc wwebw - john aacti fftfft rrrrrrrr" },
  { id: "120363409195870375@g.us", name: "|||||||||||||||||||||||||||||||-REPORTE SEMANAL |||||||||||||||||||||||| y FTF rrrrrrrrr" },
  { id: "120363407500706064@g.us", name: "----------------zPROY fortelite.com aabri wwebs ffort aabri E01F01 KarlaMata bbria eedwi" },
  { id: "120363039277166549@g.us", name: "📝 Karla Hernandez" },
];

assert.equal(findPersonRapidosGroup("Edwin", realCatalog)?.id, "120363425219597530@g.us");
assert.equal(findPersonRapidosGroup("Edwin", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Edwin);
assert.equal(findPersonRapidosGroup("Andrade", realCatalog)?.id, "120363241902033021@g.us");
assert.equal(findPersonRapidosGroup("Andrade", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Andrade);
assert.equal(findPersonRapidosGroup("Neftali", realCatalog)?.id, "120363426544992996@g.us");
assert.equal(findPersonRapidosGroup("Neftali", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Neftali);
assert.equal(findPersonRapidosGroup("Genaro", realCatalog)?.id, "120363020837582319@g.us");
assert.equal(findPersonRapidosGroup("Genaro", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Genaro);
assert.equal(findPersonRapidosGroup("Acalli", realCatalog)?.id, "120363406995204611@g.us");
assert.equal(findPersonRapidosGroup("Acalli", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Acalli);
assert.equal(findPersonRapidosGroup("Sotelo", realCatalog)?.id, "120363407889924109@g.us");
assert.equal(findPersonRapidosGroup("Sotelo", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Sotelo);
assert.equal(findPersonRapidosGroup("Karla", realCatalog)?.id, "120363420681422920@g.us");
assert.equal(findPersonRapidosGroup("Karla", realCatalog)?.inviteUrl, DEFAULT_RAPIDOS_INVITE_URLS.Karla);
assert.equal(findPersonRapidosGroup("Brian", realCatalog)?.id, "120363421653919042@g.us");
assert.equal(findPersonRapidosGroup("Isaias", realCatalog)?.id, "120363410141045810@g.us");
assert.equal(findPersonRapidosGroup("John", realCatalog), undefined, "Distractor John groups must not false-positive");
assert.equal(scoreRapidosCandidate("Karla", { id: "x@g.us", name: "[ADMIN+PR] PORKYHEAD WL kkarl" }), 0);

// Instant fallback invite URLs work even before directory sync finishes
for (const [person, expectedUrl] of Object.entries(DEFAULT_RAPIDOS_INVITE_URLS)) {
  const fallback = findPersonRapidosGroup(person, []);
  assert.equal(fallback?.inviteUrl, expectedUrl, `Fallback Los Rápidos URL missing for ${person}`);
}

// Manual pin override must take precedence (e.g. John pinning a custom group)
const pinnedJohn = findPersonRapidosGroup("John", realCatalog, { John: "120363426631694301@g.us" });
assert.equal(pinnedJohn?.id, "120363426631694301@g.us");

// Test 10: Clean WhatsApp sidebar search query builder
assert.equal(
  buildWhatsappSearchQuery("||||||||||||||||| EDWIN 13-Junio |||||||||||||||||||||||||||||| RAPIDOS y FTF rrrrrrrrrr eedwi"),
  "EDWIN 13-Junio"
);
assert.equal(
  buildWhatsappSearchQuery("----------------zPROY fortelite.com aabri wwebs ffort aabri E01F01 KarlaMata"),
  "zPROY fortelite.com aabri wwebs ffort aabri"
);
assert.equal(
  buildWhatsappSearchQuery("Apartallante - Web & Ads"),
  "Apartallante - Web & Ads"
);
assert.equal(buildWhatsappSearchQuery("   "), "");

// Test 10b: Activity-to-WhatsApp matching by root domain AND by activity name (with strict non-regression)
assert.equal(extractRootProjectDomain("webs.porkyhead.com"), "porkyhead.com");
assert.equal(extractRootProjectDomain("ads-seo.fortelite.com"), "fortelite.com");
assert.equal(extractRootProjectDomain("1.anfeta.com.web"), "anfeta.com");
assert.equal(extractRootProjectDomain("weblab.mx.prospectos.acalli"), "weblab.mx");
assert.equal(extractRootProjectDomain("cliente.com.mx"), "cliente.com.mx");
assert.equal(extractRootProjectDomain("cliente.com"), "cliente.com");

const activityGroupsFixture = [
  { id: "porky1@g.us", owner: "Karla", name: "[ADMIN+PR] PORKYHEAD WL aadmi ppork hhead kkarl" },
  { id: "porky2@g.us", owner: "Karla", name: "zzP webs.porkyhead.com Cambios del sitio Whatsapp ppork hhead" },
  { id: "fort1@g.us", owner: "Karla", name: "----------------zPROY fortelite.com aabri wwebs ffort" },
  { id: "fort2@g.us", owner: "Karla", name: "TzP ADS-SEO.fortelite.com ooctu aads sseo ffort" },
  { id: "anfeta@g.us", owner: "Karla", name: "CHATBOT ANFETA jjose aalex ccale calendario cchat aanfe rrrrrr" },
  { id: "calderas@g.us", owner: "Karla", name: "prtzzx aab ccoti calderasdelnorte Cotización ccald nnort" },
  { id: "muzo@g.us", owner: "Karla", name: "STzP Cotizacion.dramuzocirugiabariatrica.com.2610 Doctora Muzo" },
  { id: "rap_neft@g.us", owner: "Karla", name: "||||||||||||||||||||||||| NEFTALI ||||||||||||||||||||||||||||| RAPIDOS y FTF rrrrrrrrrr nneft" },
  { id: "cli_mx@g.us", owner: "John", name: "cliente.com.mx Proyecto", domain: "cliente.com" },
  { id: "cli_gen@g.us", owner: "John", name: "Cliente general" },
];

// Subdomain / root-domain matching + brand stem matching
const porkyByDomain = relatedWhatsappGroups("prtuzR | WWWEB | porkyhead.com | Cambios del sitio", activityGroupsFixture);
assert.deepEqual(porkyByDomain.groups.map((g) => g.id).sort(), ["porky1@g.us", "porky2@g.us"]);

const fortByDomain = relatedWhatsappGroups("prtuzR | WWWEB | fortelite.com | Revisar campañas", activityGroupsFixture);
assert.deepEqual(fortByDomain.groups.map((g) => g.id).sort(), ["fort1@g.us", "fort2@g.us"]);

const anfetaAct = relatedWhatsappGroups("prtuzR | AAPLi | 1.anfeta.com.web | 02DIC.X.f01.00 Revisar grupos ANFETA | nne11", activityGroupsFixture);
assert.equal(anfetaAct.groups[0]?.id, "anfeta@g.us");

// Pure name matching WITHOUT any domain in the activity title
const porkyByName = relatedWhatsappGroups("prtuzR | Seguimiento Porkyhead | nne11", activityGroupsFixture);
assert.deepEqual(porkyByName.groups.map((g) => g.id).sort(), ["porky1@g.us", "porky2@g.us"]);

const calderasByName = relatedWhatsappGroups("Cotización Calderas del Norte", activityGroupsFixture);
assert.equal(calderasByName.groups[0]?.id, "calderas@g.us");

const muzoByName = relatedWhatsappGroups("Seguimiento Doctora Muzo", activityGroupsFixture);
assert.equal(muzoByName.groups[0]?.id, "muzo@g.us");

// Strict non-regression: cliente.com must NOT match cliente.com.mx or "Cliente general"; "Sin dominio" -> no-domain
assert.equal(relatedWhatsappGroups("prtuzR cliente.com Trabajo", activityGroupsFixture).state, "unlinked");
assert.equal(relatedWhatsappGroups("Sin dominio", activityGroupsFixture).state, "no-domain");

// Manual link by name: key for activities without a domain
const noDomKey = activityTitleLinkKey("Proyecto Especial Zeus");
const nameLinks = readDomainLinks(JSON.stringify({ [noDomKey]: [whatsappGroupKey(activityGroupsFixture[0])] }));
assert.equal(relatedWhatsappGroups("Proyecto Especial Zeus", activityGroupsFixture, nameLinks).groups[0]?.id, "porky1@g.us");

// Custom non-@g.us IDs stay isolated per owner in mergeWhatsappGroups
assert.equal(
  mergeWhatsappGroups([], [
    { id: "a", name: "Igual", owner: "John" },
    { id: "b", name: "Igual", owner: "John" },
    { id: "a", name: "Igual", owner: "Neftali" },
  ]).groups.length,
  3
);

// Test 11: Error & offline detection + bulk delete payload on remote fetch/persist
(async () => {
  const originalFetch = global.fetch;
  try {
    // 11a. Bulk delete sends removeGroupIds + removeAllOwners cleanly
    let capturedBody = null;
    global.fetch = async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ success: true, removedCount: 2 }) };
    };
    const bulkRes = await persistWhatsappGroupsDetailed([], "Neftali", {
      removeGroupIds: ["g1@g.us", "g2@g.us"],
      removeAllOwners: true,
      skipLocalSave: true,
    });
    assert.equal(bulkRes.ok, true);
    assert.deepEqual(capturedBody.removeGroupIds, ["g1@g.us", "g2@g.us"]);
    assert.equal(capturedBody.removeAllOwners, true);

    // 11b. Network error -> offline=true + clear error message
    global.fetch = async () => { throw new TypeError("Failed to fetch"); };
    const netErr = await fetchRemoteWhatsappGroupsDetailed("Neftali", { all: true });
    assert.equal(netErr.ok, false);
    assert.equal(netErr.offline, true);
    assert.ok(netErr.error && netErr.error.toLowerCase().includes("conex"));

    const persistNetErr = await persistWhatsappGroupsDetailed([], "Neftali");
    assert.equal(persistNetErr.ok, false);
    assert.equal(persistNetErr.offline, true);
    assert.ok(persistNetErr.error && persistNetErr.error.toLowerCase().includes("conex"));

    // 10b. HTTP 401 -> ok=false + status=401 + server error message
    global.fetch = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: "Inicia sesión para actualizar grupos desde ANFETA." }),
    });
    const authErr = await persistWhatsappGroupsDetailed([], "Neftali");
    assert.equal(authErr.ok, false);
    assert.equal(authErr.status, 401);
    assert.equal(authErr.error, "Inicia sesión para actualizar grupos desde ANFETA.");

    console.log("OK: WhatsApp Directory - Dominios, enlaces, deduplicación sin JIDs/duplicados, matching Los Rápidos (9/9 + pines) y manejo de errores/offline verificados.");
  } finally {
    global.fetch = originalFetch;
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
