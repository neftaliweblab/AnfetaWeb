import {parseVisualParts} from './visualTitleParser';
import { normalizePerson } from "@/services/identityNormalizer";
import { resultAssignedPerson } from "@/services/activityTags";
import { searchDatabaseName } from './searchDatabase';
import { formatNotionSourceDisplayName } from './notionBaseCatalog';

export interface ActiveSearchCriterion {
  id: string;
  type: "person" | "domain" | "type" | "tag" | "database";
  label: string;
  value: string;
  icon?: string;
}

export interface InlineSearchSuggestion {
  id: string;
  type: "person" | "domain" | "type" | "tag" | "database";
  label: string;
  value: string;
  count: number;
  icon?: string;
  /** True cuando esta base/fuente concentra la mayoría de los resultados actuales */
  isPrimaryLocation?: boolean;
  /** Porcentaje (0-100) de los resultados actuales que viven en esta base/fuente */
  share?: number;
}

export interface ItemLocationBase {
  label: string;
  value: string;
  icon: string;
  excludeToken: string;
  scopeId?: string;
}

const LOCATION_EXCLUDE_TOKENS: Record<string, string> = {
  bdzu: "-bdzu",
  "cobrar y pagar": "-bdzu",
  revisiones: "-revisiones",
  clientes: "-zclientes",
  dominios: "-zdominios",
  "programas y proyectos": "-zproyectos",
  "correos contraseñas": "-zcorreos",
  dropbox: "-source:dropbox",
};

const LOCATION_SCOPE_IDS: Record<string, string> = {
  bdzu: "BDzU",
  "cobrar y pagar": "BDzU",
  revisiones: "Revisiones",
  clientes: "zClientes",
  dominios: "zDominios",
  "programas y proyectos": "zProyectos",
  "correos contraseñas": "zCorreos",
  dropbox: "Dropbox",
};

/** Resuelve la base de Notion o fuente principal (ej. BDzU, Revisiones, Clientes, Dropbox) de un resultado. */
export function resolveItemLocationBase(item: any): ItemLocationBase | null {
  if (!item) return null;
  const src = String(item.source ?? "").toLowerCase();
  const srcName = String(item.sourceName || item.externalSourceName || item.ExternalSourceName || "").trim();
  const typeUpper = String(item.type || "").toUpperCase();
  if (src === "dropbox" || src === "1" || srcName.toLowerCase() === "dropbox" || typeUpper === "FILE" || typeUpper === "FOLDER") {
    return { label: "Dropbox", value: "Dropbox", icon: "📁", excludeToken: "-source:dropbox", scopeId: "Dropbox" };
  }
  const dbRaw = searchDatabaseName(item);
  if (!dbRaw) return null;
  const label = formatNotionSourceDisplayName(dbRaw);
  const key = label.toLowerCase();
  return {
    label,
    value: label,
    icon: "🗃️",
    excludeToken: LOCATION_EXCLUDE_TOKENS[key] || `-${label.toLowerCase().replace(/\s+/g, "")}`,
    scopeId: LOCATION_SCOPE_IDS[key],
  };
}

/** Comprueba simétricamente si un ítem pertenece a una base/ubicación seleccionada del predictivo. */
export function itemMatchesLocationBase(item: any, baseValue: string): boolean {
  if (!item || !baseValue) return false;
  const loc = resolveItemLocationBase(item);
  if (!loc) return false;
  const target = formatNotionSourceDisplayName(baseValue).toLowerCase();
  return loc.value.toLowerCase() === target || loc.label.toLowerCase() === target;
}

/** Token de exclusión seguro (1 sola palabra) para excluir una sugerencia del predictivo. */
export function predictiveExcludeToken(sug: Pick<InlineSearchSuggestion, "type" | "label" | "value">): string {
  if (sug.type === "database") {
    const key = formatNotionSourceDisplayName(sug.value || sug.label).toLowerCase();
    return LOCATION_EXCLUDE_TOKENS[key] || `-${key.replace(/\s+/g, "")}`;
  }
  return `-${sug.label.toLowerCase()}`;
}

/** Calcula la base/fuente que concentra la mayoría de los resultados actuales (para resaltar ámbito/predictivo). */
export function computeDominantLocation(items: readonly any[]): { label: string; value: string; count: number; total: number; share: number; scopeId?: string } | null {
  if (!items || items.length === 0) return null;
  const counts = new Map<string, { loc: ItemLocationBase; count: number }>();
  for (const item of items) {
    const loc = resolveItemLocationBase(item);
    if (!loc) continue;
    const key = loc.value.toLowerCase();
    const cur = counts.get(key);
    if (cur) cur.count += 1;
    else counts.set(key, { loc, count: 1 });
  }
  if (counts.size === 0) return null;
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count);
  const top = ranked[0];
  const second = ranked[1];
  const share = Math.round((top.count / items.length) * 100);
  // Resaltar cuando concentra >= 50% o es claramente el líder único
  if (share < 50 && (!second || top.count <= second.count)) return null;
  return {
    label: top.loc.label,
    value: top.loc.value,
    count: top.count,
    total: items.length,
    share,
    scopeId: top.loc.scopeId,
  };
}

/**
 * Structured taxonomy for activity types and categories.
 * Symmetric between suggestion generation and filtering.
 */
export const STRUCTURED_TYPE_DEFINITIONS: Record<string, { regex: RegExp; icon: string }> = {
  PROGRAMAS: {
    regex: /\b(?:pprog|ssoft|software|programas?|desarrollo)\b|11\.s\.0[1-4]\.00/i,
    icon: "💻",
  },
  WEBS: {
    regex: /\b(?:wwebs|webs?|sitio|portal)\b|11\.w\./i,
    icon: "🌐",
  },
  ADS: {
    regex: /\b(?:aads|ads|campa[ñn]as?|adwords)\b|11\.a\./i,
    icon: "📈",
  },
  SEO: {
    regex: /\b(?:sseo|seo|posicionamiento|search\s*console)\b|11\.s\./i,
    icon: "🔍",
  },
  APP: {
    regex: /\b(?:aapli|apli|apps?|aplicaci[oó]n)\b|11\.a\./i,
    icon: "📱",
  },
  COTIZACIÓN: {
    regex: /\b(?:ccoti|coti|cotizaci[oó]n|presupuesto)\b|11\.c\./i,
    icon: "📄",
  },
  DISEÑO: {
    regex: /\b(?:ddise|dise[ñn]o|branding|flyer|logo|identidad)\b/i,
    icon: "🎨",
  },
  MAPS: {
    regex: /\b(?:mmaps|maps|gmb|google\s*maps)\b/i,
    icon: "📍",
  },
  REDES: {
    regex: /\b(?:rrede|redes|social|facebook|instagram)\b|11\.f\./i,
    icon: "💬",
  },
  COBROS: {
    regex: /\b(?:cobranza|cobros?|zcobrar|prtuzcobrar|factura|ingreso)\b/i,
    icon: "💰",
  },
  PAGOS: {
    regex: /\b(?:pagos?|zpagar|prtuzpagar|egreso|proveedor)\b/i,
    icon: "💳",
  },
};

/**
 * Checks if an item matches a structured type category.
 * Symmetric across suggestion counting and active criteria filtering.
 */
export function itemMatchesStructuredType(item:any,typeName:string):boolean {
 if(!item||!typeName)return false;
 const area=parseVisualParts(String(item.name||item.title||item.Name||''),String(item.updateStatus||item.status||'')).area.toUpperCase();
 const aliases:Record<string,string>={PROG:'PROGRAMAS',SOFTWARE:'PROGRAMAS',WEB:'WEBS',APLICACIÓN:'APP',COBRO:'COBROS',INGRESO:'COBROS',INGRESOS:'COBROS',PAGO:'PAGOS',EGRESO:'PAGOS',EGRESOS:'PAGOS'};
 const rawCanonical=typeName.trim().toUpperCase();
 const canonical=aliases[rawCanonical]||rawCanonical;
 return (aliases[area]||area)===canonical;
}

/**
 * Detects all structured types matching a single item.
 */
export function detectStructuredTypes(item: any): string[] {
  const matches: string[] = [];
  for (const typeName of Object.keys(STRUCTURED_TYPE_DEFINITIONS)) {
    if (itemMatchesStructuredType(item, typeName)) {
      matches.push(typeName);
    }
  }
  return matches;
}

/**
 * Computes live contextual suggestions based on current query and available filtered items.
 * Strictly calculates real counts from memory; no network calls per keystroke.
 * When items is empty, returns empty array without falling back to whole catalog.
 */
export function computeInlineSuggestions(
  query: string,
  items: any[],
  activeCriteria: ActiveSearchCriterion[] = []
): InlineSearchSuggestion[] {
  const trimmed = (query || "").trim();
  if (!trimmed) return [];
  // Point 4: If current filtered items is empty, do not substitute with full catalog!
  if (!items || items.length === 0) return [];

  const existingCriterionKeys = new Set(
    activeCriteria.map((c) => `${c.type}:${c.value.toLowerCase()}`)
  );

  const personCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const areaCounts = new Map<string, number>();
  const baseCounts = new Map<string, { loc: ItemLocationBase; count: number }>();

  const lowerQuery = trimmed.toLowerCase();

  for (const item of items) {
    // 0. Base / Ruta de origen (BDzU, Revisiones, Clientes, Dominios, Dropbox, etc.)
    const loc = resolveItemLocationBase(item);
    if (loc) {
      const key = loc.value.toLowerCase();
      const cur = baseCounts.get(key);
      if (cur) cur.count += 1;
      else baseCounts.set(key, { loc, count: 1 });
    }

    // 1. Person
    const person = resultAssignedPerson(item);
    if (person && (person as string) !== "Sin asignar") {
      const norm = normalizePerson(person);
      personCounts.set(norm, (personCounts.get(norm) || 0) + 1);
    }

    // 2. Domain
    const domain = (item.domain || item.domainChip || "").trim().toLowerCase();
    if (domain && domain.includes(".") && !domain.startsWith("http")) {
      domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
    } else {
      const match = String(item.name || item.title || "").match(
        /\b(?:[a-z0-9_-]+\.)+[a-z]{2,}\b/i
      );
      if (match) {
        const dom = match[0].toLowerCase();
        domainCounts.set(dom, (domainCounts.get(dom) || 0) + 1);
      }
    }

    // 3. Area / Structured Types
    const matchedTypes = detectStructuredTypes(item);
    for (const t of matchedTypes) {
      areaCounts.set(t, (areaCounts.get(t) || 0) + 1);
    }
  }

  const suggestions: InlineSearchSuggestion[] = [];

  // Add bases / locations (resaltando donde se concentra la mayoría de resultados)
  const rankedBases = [...baseCounts.values()].sort((a, b) => b.count - a.count);
  const topBase = rankedBases[0];
  const secondBase = rankedBases[1];
  for (const { loc, count } of rankedBases) {
    const key = loc.value.toLowerCase();
    if (!existingCriterionKeys.has(`database:${key}`) && count > 0) {
      const share = Math.round((count / items.length) * 100);
      const isPrimaryLocation =
        Boolean(topBase) &&
        loc.value === topBase.loc.value &&
        (share >= 50 || !secondBase || count > secondBase.count);
      suggestions.push({
        id: `database_${key}`,
        type: "database",
        label: loc.label,
        value: loc.value,
        count,
        icon: loc.icon,
        isPrimaryLocation,
        share,
      });
    }
  }

  // Add areas / types
  const displayTypeLabels: Record<string, string> = {
    PROGRAMAS: "SOFTWARE",
    COBROS: "INGRESOS",
    PAGOS: "EGRESOS",
  };
  for (const [area, count] of areaCounts.entries()) {
    if (!existingCriterionKeys.has(`type:${area.toLowerCase()}`) && count > 0) {
      const def = STRUCTURED_TYPE_DEFINITIONS[area];
      suggestions.push({
        id: `type_${area}`,
        type: "type",
        label: displayTypeLabels[area] || area,
        value: area,
        count,
        icon: def?.icon || "⚙",
      });
    }
  }

  // Add people
  for (const [person, count] of personCounts.entries()) {
    if (!existingCriterionKeys.has(`person:${person.toLowerCase()}`) && count > 0) {
      suggestions.push({
        id: `person_${person}`,
        type: "person",
        label: person,
        value: person,
        count,
        icon: "👤",
      });
    }
  }

  // Add top domains
  for (const [dom, count] of domainCounts.entries()) {
    if (!existingCriterionKeys.has(`domain:${dom.toLowerCase()}`) && count > 0) {
      suggestions.push({
        id: `domain_${dom}`,
        type: "domain",
        label: dom,
        value: dom,
        count,
        icon: "🌐",
      });
    }
  }

  // Sort by relevance: la base donde vive la mayoría de resultados va primero y resaltada; luego coincidencia directa con query y conteo
  return suggestions.sort((a, b) => {
    const aPrimary = a.isPrimaryLocation ? 100000 : 0;
    const bPrimary = b.isPrimaryLocation ? 100000 : 0;
    if (aPrimary !== bPrimary) return bPrimary - aPrimary;
    const aMatch = a.label.toLowerCase().includes(lowerQuery) ? 1000 : 0;
    const bMatch = b.label.toLowerCase().includes(lowerQuery) ? 1000 : 0;
    return bMatch + b.count - (aMatch + a.count);
  });
}
