import type { WhatsappGroupItem } from "./whatsappDirectory";
import { normalizePerson, PERSON_ALIASES } from "../services/identityNormalizer";

export function normalizeProjectDomain(value: string): string | null {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(value.trim()) ? value.trim() : "https://" + value.trim());
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function projectDomains(text: string): string[] {
  const found =
    (text || "").match(
      /(?<![\p{L}\p{N}_@.\/-])(?:https?:\/\/)?(?:[\p{L}\p{N}][\p{L}\p{N}-]*\.)+[\p{L}]{2,63}(?::\d+)?(?:\/[^\s\]<>]*)?/giu
    ) || [];
  return [
    ...new Set(
      found
        .map((s) => normalizeProjectDomain(s.replace(/[),;]+$/, "")))
        .filter((s): s is string => !!s)
    ),
  ];
}

const COMPOUND_CCTLDS = new Set([
  "com.mx",
  "org.mx",
  "net.mx",
  "gob.mx",
  "edu.mx",
  "co.uk",
  "com.ar",
  "com.co",
  "com.es",
  "com.pe",
  "com.br",
]);

const KNOWN_TLDS = new Set([
  "com",
  "mx",
  "org",
  "net",
  "io",
  "app",
  "dev",
  "me",
  "tech",
  "co",
  "site",
  "online",
  "store",
  "ai",
  "es",
  "info",
  "biz",
  "edu",
  "gov",
  "gob",
]);

/**
 * Extracts the registrable root domain from hosts that include Weblab prefixes/suffixes:
 * - "webs.porkyhead.com" -> "porkyhead.com"
 * - "ads-seo.fortelite.com" -> "fortelite.com"
 * - "1.anfeta.com.web" -> "anfeta.com"
 * - "weblab.mx.prospectos.acalli" -> "weblab.mx"
 * - "cliente.com.mx" -> "cliente.com.mx" (keeps compound ccTLDs intact!)
 */
export function extractRootProjectDomain(domain: string): string {
  const norm = normalizeProjectDomain(domain);
  if (!norm) return domain.toLowerCase();
  const parts = norm.split(".");
  if (parts.length <= 2) return norm;

  // Check if a compound ccTLD appears anywhere inside (e.g. "dicarre.com.mx.webs" or "app.dicarre.com.mx")
  for (let i = 1; i < parts.length - 1; i++) {
    const pair = `${parts[i]}.${parts[i + 1]}`;
    if (COMPOUND_CCTLDS.has(pair)) {
      return `${parts[i - 1]}.${pair}`;
    }
  }

  // Check if a known single TLD appears before a trailing suffix (e.g. "1.anfeta.com.web", "weblab.mx.prospectos.acalli")
  for (let i = parts.length - 1; i >= 1; i--) {
    if (KNOWN_TLDS.has(parts[i])) {
      return `${parts[i - 1]}.${parts[i]}`;
    }
  }

  return `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
}

function foldAscii(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const TEAM_TOKENS = new Set(
  Object.entries(PERSON_ALIASES).flatMap(([canonical, aliases]) =>
    [canonical, ...aliases].map((v) => foldAscii(v).trim()).filter(Boolean)
  )
);

const GENERIC_STOP_WORDS = new Set([
  // Spanish stop words & generic work verbs
  "para", "como", "pero", "este", "esta", "estos", "estas", "todo", "toda", "todos", "todas",
  "desde", "hasta", "entre", "sobre", "bajo", "contra", "hacia", "segun", "cuando", "donde",
  "quien", "cual", "porque", "aunque", "mientras", "tambien", "solo", "mas", "menos", "muy",
  "sin", "con", "del", "las", "los", "una", "uno", "unos", "unas", "por", "que", "sus",
  "revisar", "revision", "actualizar", "actualizacion", "cambios", "cambio", "sitio", "pagina",
  "paginas", "grupos", "grupo", "extraer", "extraccion", "sincronizar", "sincronizacion",
  "seguimiento", "proyecto", "proyectos", "cliente", "clientes", "cotizacion", "cotizaciones",
  "reporte", "reportes", "semanal", "mensual", "mensuales", "diario", "diaria", "whatsapp",
  "notion", "calendario", "actividad", "actividades", "reunion", "llamada", "pendiente",
  "pendientes", "nuevo", "nueva", "nuevos", "nuevas", "general", "admin", "administracion",
  "trabajo", "soporte", "hacer", "crear", "enviar", "validar", "probar", "corregir", "agregar",
  "quitar", "borrar", "eliminar", "editar", "ver", "abrir", "cerrar", "configurar", "configuracion",
  "dominio", "dominios", "enlace", "enlaces", "link", "links", "lista", "listar", "buscar",
  "busqueda", "modulo", "panel", "vista", "modal", "boton", "encabezado", "encabezados",
  "correo", "email", "google", "dropbox", "weblab", "webs", "web", "app", "ads", "seo", "proy",
  "zproy", "coti", "cobr", "cobro", "pago", "pagos", "fact", "factura", "facturacion",
  "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic",
  "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre",
  "octubre", "noviembre", "diciembre", "lunes", "martes", "miercoles", "jueves", "viernes",
  "sabado", "domingo", "hoy", "ayer", "manana", "semana", "mes", "ano", "horas", "hora",
  "equipo", "persona", "personas", "usuario", "usuarios", "cuenta", "cuentas", "datos",
  "archivo", "archivos", "carpeta", "carpetas", "imagen", "imagenes", "video", "videos",
  "captura", "capturas", "evidencia", "checklist", "titulo", "estado", "error", "errores",
  "aviso", "conexion", "perdida", "mensaje", "mensajes", "master", "comandante", "encargo",
  "parte", "paso", "pasos", "guia", "ayuda", "atajo", "atajos", "extension", "navegador",
  "actual", "anteriores", "anterior", "siguiente", "final", "inicio", "rapido", "rapidos", "ftf",
]);

const ANFETA_NOISE_TOKEN_RE =
  /^(?:p?r?t?u?z+r?|stzp|tzp|zzp|zproy|aapli|wwweb|ddese|aads|sseo|ccoti|aadmi|e\d+f\d+|f\d+e\d+|\d{2}[a-z]{3}(?:\.[a-z0-9]+)*|[a-z]{2,3}-?\d{2,3}|([a-z])\1[a-z]{2,3}|r{4,})$/i;

export function extractBrandStemFromDomain(rootDomain: string): string | null {
  const firstLabel = foldAscii(rootDomain.split(".")[0] || "").trim();
  if (firstLabel.length < 5) return null;
  if (GENERIC_STOP_WORDS.has(firstLabel) || TEAM_TOKENS.has(firstLabel)) return null;
  return firstLabel;
}

/**
 * Extracts distinctive project / brand keywords from an ANFETA activity title
 * (ignoring status codes like prtuzR, date codes like 02DIC.X.f01.00, person tags like nne11,
 * and generic Spanish verbs/stop words).
 */
export function extractActivityNameKeywords(title: string): string[] {
  if (!title) return [];
  // Remove URLs/domains first so we don't duplicate domain segments as bare words
  const withoutDomains = String(title).replace(
    /(?:https?:\/\/)?(?:[\p{L}\p{N}][\p{L}\p{N}-]*\.)+[\p{L}]{2,63}(?::\d+)?(?:\/[^\s\]<>]*)?/giu,
    " "
  );
  // Remove hyphenated tag chains like AANFE-WWHAT-GGRUP-EEXTR-SSINC
  const withoutTagChains = withoutDomains.replace(/\b[A-Z]{4,}(?:-[A-Z]{4,})+\b/g, " ");

  const rawTokens = foldAscii(withoutTagChains)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const keywords: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (tok.length < 4) continue;
    if (/^\d+$/.test(tok)) continue;
    if (GENERIC_STOP_WORDS.has(tok)) continue;
    if (TEAM_TOKENS.has(tok)) continue;
    if (ANFETA_NOISE_TOKEN_RE.test(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      keywords.push(tok);
    }
  }
  return keywords;
}

export function activityTitleLinkKey(title: string): string {
  const domains = projectDomains(title);
  if (domains.length > 0) return extractRootProjectDomain(domains[0]);
  const keywords = extractActivityNameKeywords(title);
  if (keywords.length > 0) return `name:${keywords.slice(0, 4).join("-")}`;
  const clean = foldAscii(title).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return clean ? `name:${clean}` : "";
}

export function whatsappGroupKey(group: Pick<WhatsappGroupItem, "id" | "owner">): string {
  return normalizePerson(group.owner || "") + ":" + group.id;
}

export type DomainGroupLinks = Record<string, string[]>;

export interface RelatedWhatsappResult {
  domains: string[];
  keywords: string[];
  linkKey: string;
  groups: WhatsappGroupItem[];
  matchReasons: Record<string, "manual" | "domain" | "root-domain" | "name">;
  state: "no-domain" | "unlinked" | "matched" | "multiple";
}

function hasWholeWord(haystack: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(haystack);
}

export function relatedWhatsappGroups(
  title: string,
  groups: WhatsappGroupItem[],
  links: DomainGroupLinks = {}
): RelatedWhatsappResult {
  const domains = projectDomains(title);
  const activityRoots = [...new Set(domains.map(extractRootProjectDomain))];
  const brandStems = [
    ...new Set(
      activityRoots.map(extractBrandStemFromDomain).filter((s): s is string => Boolean(s))
    ),
  ];
  const keywords = extractActivityNameKeywords(title);
  const linkKey = activityTitleLinkKey(title);
  const foldedTitle = foldAscii(title);
  const titleMentionsRapidos = /\b(?:rapidos?|ftf)\b/.test(foldedTitle);

  // Build compacted bigram/trigram phrases (e.g. "calderas del norte" -> "calderasdelnorte")
  const compactPhrases: string[] = [];
  for (let i = 0; i < keywords.length - 1; i++) {
    const joined2 = keywords[i] + keywords[i + 1];
    if (joined2.length >= 8) compactPhrases.push(joined2);
    if (i < keywords.length - 2) {
      const joined3 = keywords[i] + keywords[i + 1] + keywords[i + 2];
      if (joined3.length >= 10) compactPhrases.push(joined3);
    }
  }

  const scored: Array<{
    group: WhatsappGroupItem;
    score: number;
    reason: "manual" | "domain" | "root-domain" | "name";
  }> = [];

  for (const group of groups || []) {
    if (!group || !group.name) continue;
    const gKey = whatsappGroupKey(group);
    const namedDomains = projectDomains(group.name);
    const groupDomainProp = normalizeProjectDomain(group.domain || "");
    const effectiveGroupDomains = namedDomains.length > 0 ? namedDomains : groupDomainProp ? [groupDomainProp] : [];
    const groupRoots = [...new Set(effectiveGroupDomains.map(extractRootProjectDomain))];

    // 1. Manual link check (by exact domain, root domain, or activity title link key)
    const manualKeys = [...domains, ...activityRoots, ...(linkKey ? [linkKey] : [])];
    const isManuallyLinked = manualKeys.some((k) => (links[k] || []).includes(gKey));
    if (isManuallyLinked) {
      scored.push({ group, score: 1000, reason: "manual" });
      continue;
    }

    // 2. Exact domain match
    if (domains.length > 0 && domains.some((d) => effectiveGroupDomains.includes(d))) {
      scored.push({ group, score: 500, reason: "domain" });
      continue;
    }

    // 3. Root domain match (e.g. webs.porkyhead.com <-> porkyhead.com, 1.anfeta.com.web <-> anfeta.com)
    if (activityRoots.length > 0 && activityRoots.some((r) => groupRoots.includes(r))) {
      scored.push({ group, score: 400, reason: "root-domain" });
      continue;
    }

    // Never fuzzy-match if both sides have explicit DIFFERENT domains (e.g. cliente.com vs cliente.com.mx)
    const hasConflictingDomain =
      activityRoots.length > 0 &&
      groupRoots.length > 0 &&
      !activityRoots.some((r) => groupRoots.includes(r));
    if (hasConflictingDomain) continue;

    // Avoid pulling personal "||||| PERSONA RAPIDOS" groups into regular project activities
    const isPersonalRapidosGroup = /^(?:\|{3,}|i{5,})/i.test(group.name.trim());
    if (isPersonalRapidosGroup && !titleMentionsRapidos) continue;

    const foldedGroup = foldAscii(group.name);
    const compactGroup = foldedGroup.replace(/[^a-z0-9]/g, "");

    // 4. Brand stem from domain against group name (e.g. "porkyhead.com" -> "[ADMIN+PR] PORKYHEAD WL", "1.anfeta.com.web" -> "CHATBOT ANFETA")
    if (brandStems.length > 0 && brandStems.some((stem) => hasWholeWord(foldedGroup, stem))) {
      scored.push({ group, score: 260, reason: "name" });
      continue;
    }

    // 5. Activity name keyword matching (works with or without a domain in the title!)
    if (keywords.length > 0) {
      let matchedKeywords = 0;
      let strongKeywordMatched = false;
      for (const kw of keywords) {
        if (hasWholeWord(foldedGroup, kw) || (kw.length >= 7 && compactGroup.includes(kw))) {
          matchedKeywords++;
          if (kw.length >= 6) strongKeywordMatched = true;
        }
      }
      const phraseMatched = compactPhrases.some((p) => compactGroup.includes(p));

      if (phraseMatched || matchedKeywords >= 2 || (strongKeywordMatched && matchedKeywords >= 1)) {
        const score = 140 * Math.max(1, matchedKeywords) + (phraseMatched ? 120 : 0);
        scored.push({ group, score, reason: "name" });
      }
    }
  }

  // Sort best matches first (manual -> exact domain -> root domain -> strongest name match)
  scored.sort((a, b) => b.score - a.score || a.group.name.localeCompare(b.group.name, "es", { sensitivity: "base" }));

  // Deduplicate by group key; cap purely fuzzy name matches at 6 so the card stays scannable
  const uniqueMap = new Map<string, { group: WhatsappGroupItem; reason: "manual" | "domain" | "root-domain" | "name" }>();
  let nameOnlyCount = 0;
  for (const entry of scored) {
    const key = whatsappGroupKey(entry.group);
    if (uniqueMap.has(key)) continue;
    if (entry.reason === "name") {
      if (nameOnlyCount >= 6) continue;
      nameOnlyCount++;
    }
    uniqueMap.set(key, { group: entry.group, reason: entry.reason });
  }

  const uniqueGroups = Array.from(uniqueMap.values()).map((e) => e.group);
  const matchReasons: Record<string, "manual" | "domain" | "root-domain" | "name"> = {};
  for (const [k, v] of uniqueMap.entries()) {
    matchReasons[k] = v.reason;
  }

  const state: RelatedWhatsappResult["state"] =
    uniqueGroups.length === 0
      ? domains.length === 0
        ? "no-domain"
        : "unlinked"
      : uniqueGroups.length === 1
      ? "matched"
      : "multiple";

  return {
    domains,
    keywords,
    linkKey,
    groups: uniqueGroups,
    matchReasons,
    state,
  };
}

export const whatsappLinksKey = (owner: string) =>
  "anfeta_whatsapp_domain_links_v1:" + normalizePerson(owner);

export function readDomainLinks(raw: string | null): DomainGroupLinks {
  try {
    const data = JSON.parse(raw || "{}");
    return Object.fromEntries(
      Object.entries(data).flatMap(([key, value]) => {
        if (!Array.isArray(value)) return [];
        const cleanedValues = [...new Set(value.filter((v): v is string => typeof v === "string" && v.length < 300))];
        if (cleanedValues.length === 0) return [];
        if (key.startsWith("name:") && key.length <= 80) {
          return [[key, cleanedValues]];
        }
        const domain = normalizeProjectDomain(key);
        return domain ? [[domain, cleanedValues]] : [];
      })
    );
  } catch {
    return {};
  }
}
