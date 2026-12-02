import { projectDomains } from "./whatsappActivityLinks";
import { normalizePerson, PERSON_ALIASES } from "@/services/identityNormalizer";

export interface WhatsappGroupItem {
  id: string;
  name: string;
  domain?: string;
  inviteUrl?: string;
  lastSynced?: string;
  participantsCount?: number;
  unreadCount?: number;
  owner?: string;
  notes?: string;
  linkedActivityId?: string;
  linkedPageId?: string;
}

export interface WhatsappFetchResult {
  ok: boolean;
  groups: WhatsappGroupItem[];
  error?: string;
  offline?: boolean;
  status?: number;
  lastSynced?: string;
  source: "remote" | "local";
}

export interface WhatsappPersistResult {
  ok: boolean;
  error?: string;
  warning?: string;
  offline?: boolean;
  status?: number;
  groups?: WhatsappGroupItem[];
  addedCount?: number;
  updatedCount?: number;
  unchangedCount?: number;
  lastSynced?: string;
}

const STORAGE_KEY = "anfeta_whatsapp_groups_v1";
export const RAPIDOS_PINS_STORAGE_KEY = "anfeta_whatsapp_rapidos_pins_v1";
export const WHATSAPP_GROUPS_UPDATED_EVENT = "anfeta_whatsapp_groups_updated";

const JID_OWNER_RE = /@(?:c\.us|lid|g\.us|s\.whatsapp\.net)$/i;
const PHONE_ONLY_RE = /^\+?\d{7,}$/;

/**
 * Strips raw WhatsApp JIDs (e.g. "521811...@c.us", "12345@lid") or phone numbers
 * that must never be stored as an ANFETA team member owner.
 */
export function sanitizeWhatsappOwner(owner?: string | null): string | undefined {
  if (!owner || typeof owner !== "string") return undefined;
  const trimmed = owner.trim();
  if (!trimmed) return undefined;
  if (JID_OWNER_RE.test(trimmed) || PHONE_ONLY_RE.test(trimmed)) return undefined;
  const norm = normalizePerson(trimmed);
  if (!norm || norm === "Sin asignar") return undefined;
  return norm;
}

export function isSyntheticGroupId(id?: string | null): boolean {
  if (!id || typeof id !== "string") return true;
  const trimmed = id.trim();
  if (!trimmed) return true;
  return /^(?:manual_|dom_|group_)/i.test(trimmed) || !trimmed.includes("@g.us");
}

function normalizeGroupNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Builds a clean, reliable WhatsApp Web sidebar search query for a group name.
 * Strips decorative leading pipes/dashes (e.g. "|||||| EDWIN 13-Junio ||||||" -> "EDWIN 13-Junio")
 * so WhatsApp Web's search box locates the group immediately without failing on repeated symbols.
 */
export function buildWhatsappSearchQuery(name: string): string {
  const raw = String(name || "").trim();
  if (!raw) return "";
  // Strip repeated leading decorative characters like pipes/dashes/underscores
  let cleaned = raw.replace(/^[|\-_•·=\s]+/, "").trim();
  // If pipes/dashes appear again as a separator after the main label, take the distinctive first segment
  const beforeDecor = cleaned.split(/\s*[|]{3,}\s*/)[0]?.trim();
  if (beforeDecor && beforeDecor.length >= 4) {
    cleaned = beforeDecor;
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  if (!cleaned) cleaned = raw.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 48) return cleaned;
  // Cap at ~48 chars without slicing the last word in half
  const sliced = cleaned.slice(0, 48);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace >= 16 ? sliced.slice(0, lastSpace) : sliced).trim();
}

export interface OpenWhatsappGroupOptions {
  onStatus?: (message: string) => void;
  onCopied?: () => void;
}

/**
 * Opens a WhatsApp group directly when an inviteUrl exists, or triggers
 * automatic read-only sidebar search/open via the ANFETA Chrome extension
 * (with clipboard + web.whatsapp.com fallback when the extension is absent).
 * Strictly read/open only — never writes or sends WhatsApp messages.
 */
export function openWhatsappGroupFromAnfeta(
  group: Pick<WhatsappGroupItem, "id" | "name" | "inviteUrl">,
  options: OpenWhatsappGroupOptions = {}
): { mode: "direct" | "extension_or_fallback"; query?: string; url?: string } {
  const directUrl = cleanInviteUrl(group.inviteUrl);
  if (directUrl) {
    if (typeof window !== "undefined") {
      window.open(directUrl, "_blank", "noopener,noreferrer");
    }
    return { mode: "direct", url: directUrl };
  }

  const query = buildWhatsappSearchQuery(group.name) || String(group.name || "").trim();
  if (typeof window === "undefined") {
    return { mode: "extension_or_fallback", query };
  }

  try {
    if (query && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(query).catch(() => {});
      options.onCopied?.();
    }
  } catch {}

  const requestId = `wpp_search_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  let acked = false;

  const onAck = (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    if (
      event.data?.type === "ANFETA_OPEN_WHATSAPP_SEARCH_ACK" &&
      event.data?.requestId === requestId
    ) {
      acked = true;
      window.removeEventListener("message", onAck);
      options.onStatus?.(`Abriendo "${query}" automáticamente en WhatsApp Web…`);
    }
  };

  window.addEventListener("message", onAck);
  window.postMessage(
    {
      type: "ANFETA_OPEN_WHATSAPP_SEARCH",
      requestId,
      query,
      groupName: group.name,
      groupId: group.id,
    },
    window.location.origin
  );

  setTimeout(() => {
    window.removeEventListener("message", onAck);
    if (acked) return;
    const params = new URLSearchParams();
    if (query) params.set("anfeta_search", query);
    if (group.name) params.set("anfeta_group", group.name);
    const searchUrl = `https://web.whatsapp.com/?${params.toString()}`;
    window.open(searchUrl, "_blank", "noopener,noreferrer");
    options.onStatus?.(
      `Copiado "${query}". Se abrió WhatsApp Web (con la extensión ANFETA v1.1.9 abre el grupo solo; si no, pega con Ctrl+V).`
    );
  }, 220);

  return { mode: "extension_or_fallback", query };
}

export function getWhatsappStorageKey(user?: string): string {
  const norm = normalizePerson(user);
  if (norm && norm !== "Sin asignar") {
    return `${STORAGE_KEY}:${norm}`;
  }
  return STORAGE_KEY;
}

export function detectGroupDomain(name: string): string | undefined {
  const exact = projectDomains(name)[0];
  if (exact) return exact;
  if (!name) return undefined;
  // Check for domain pattern like domain.com, domain.mx, domain.app, etc.
  const domainMatch = name.match(
    /\b([a-zA-Z0-9-]+\.(?:com|mx|org|net|io|app|dev|me|tech|co|site|online|store))\b/i
  );
  if (domainMatch) return domainMatch[1].toLowerCase();

  // Check for project suffix pattern like .webs, .ads, .seo
  const suffixMatch = name.match(/\b([a-zA-Z0-9-]+)\.(webs|ads|seo|app|prog)\b/i);
  if (suffixMatch) return `${suffixMatch[1].toLowerCase()}.${suffixMatch[2].toLowerCase()}`;

  // Check for clean enterprise names in common formats: "[Empresa] - Proyecto" or "Empresa · Proyecto"
  const splitMatch = name.split(/[-–—·|:]/);
  if (splitMatch.length > 1 && splitMatch[0].trim().length >= 3) {
    return splitMatch[0].trim();
  }

  return undefined;
}

export function cleanInviteUrl(url?: string | null): string | undefined {
  if (!url || typeof url !== "string") return undefined;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" &&
      parsed.hostname === "chat.whatsapp.com" &&
      !parsed.username &&
      !parsed.password &&
      /^\/[a-zA-Z0-9_-]+\/?$/.test(parsed.pathname)
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export interface MergeResult {
  groups: WhatsappGroupItem[];
  addedCount: number;
  updatedCount: number;
  unchangedCount: number;
}

export interface MergeOptions {
  /** When true (e.g. unified "Todo el equipo" view), deduplicates identical group IDs across owners. */
  unifyByGroupId?: boolean;
}

export function mergeWhatsappGroups(
  existingList: WhatsappGroupItem[],
  incomingList: WhatsappGroupItem[],
  defaultOwner?: string,
  options: MergeOptions = {}
): MergeResult {
  const unify = Boolean(options.unifyByGroupId);
  const cleanDefaultOwner = sanitizeWhatsappOwner(defaultOwner);
  const map = new Map<string, WhatsappGroupItem>();

  const makeKey = (id: string, owner?: string): string => {
    if (unify) return id;
    return `${sanitizeWhatsappOwner(owner) || cleanDefaultOwner || "Sin asignar"}:${id}`;
  };

  const findExistingMatch = (
    incomingId: string,
    normalizedName: string,
    owner?: string
  ): { key: string; item: WhatsappGroupItem } | undefined => {
    const ownerBucket = sanitizeWhatsappOwner(owner) || cleanDefaultOwner || "Sin asignar";

    // 1. Direct match by ID (same owner or unified)
    if (incomingId) {
      const directKey = makeKey(incomingId, owner);
      const direct = map.get(directKey);
      if (direct) return { key: directKey, item: direct };
    }

    // 2. Fallback match by normalized group name within same bucket (handles manual_/dom_ <-> @g.us upgrades)
    const incomingSynthetic = isSyntheticGroupId(incomingId);
    for (const [k, existing] of map.entries()) {
      if (!unify) {
        const existingBucket = sanitizeWhatsappOwner(existing.owner) || cleanDefaultOwner || "Sin asignar";
        if (existingBucket !== ownerBucket) continue;
      }
      if (normalizeGroupNameKey(existing.name) !== normalizedName) continue;
      // Match when either side has a synthetic/missing ID (avoid colliding two genuinely distinct @g.us groups)
      if (!incomingId || incomingSynthetic || isSyntheticGroupId(existing.id)) {
        return { key: k, item: existing };
      }
    }

    return undefined;
  };

  // Seed & self-heal existingList (strips legacy phone-JID owners and collapses duplicates)
  for (const raw of existingList || []) {
    if (!raw || !String(raw.name || "").trim()) continue;
    const id = String(raw.id || "").trim();
    if (!id) continue;
    const name = String(raw.name).trim();
    const cleanedOwner = sanitizeWhatsappOwner(raw.owner);
    const cleaned: WhatsappGroupItem = {
      ...raw,
      id,
      name,
      owner: cleanedOwner,
      inviteUrl: cleanInviteUrl(raw.inviteUrl),
    };
    const match = findExistingMatch(id, normalizeGroupNameKey(name), cleanedOwner);
    if (match) {
      const preferredId = !isSyntheticGroupId(id) ? id : match.item.id;
      const mergedExisting: WhatsappGroupItem = {
        ...match.item,
        ...cleaned,
        id: preferredId,
        owner: cleanedOwner || match.item.owner,
        domain: cleaned.domain || match.item.domain || detectGroupDomain(name),
        inviteUrl: cleaned.inviteUrl || match.item.inviteUrl,
        notes: cleaned.notes ?? match.item.notes,
        linkedActivityId: cleaned.linkedActivityId || match.item.linkedActivityId,
        linkedPageId: cleaned.linkedPageId || match.item.linkedPageId,
        participantsCount: cleaned.participantsCount ?? match.item.participantsCount,
        unreadCount: cleaned.unreadCount ?? match.item.unreadCount,
      };
      map.delete(match.key);
      map.set(makeKey(mergedExisting.id, mergedExisting.owner), mergedExisting);
    } else {
      map.set(makeKey(id, cleanedOwner), cleaned);
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  for (const item of incomingList || []) {
    if (!item || !String(item.name || "").trim()) continue;
    const name = String(item.name).trim();
    const incomingId = String(item.id || "").trim();
    const incomingOwner = sanitizeWhatsappOwner(item.owner);
    const resolvedOwner = incomingOwner || cleanDefaultOwner;
    const match = findExistingMatch(incomingId, normalizeGroupNameKey(name), resolvedOwner);
    const prev = match?.item;

    // Prefer real @g.us ID when upgrading from a synthetic manual_/dom_ entry
    const finalId =
      prev && !isSyntheticGroupId(prev.id)
        ? prev.id
        : incomingId ||
          prev?.id ||
          `group_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const next: WhatsappGroupItem = {
      ...prev,
      ...item,
      id: finalId,
      name,
      owner: incomingOwner || prev?.owner || (!prev ? cleanDefaultOwner : undefined),
      domain: item.domain || detectGroupDomain(name) || prev?.domain,
      inviteUrl: cleanInviteUrl(item.inviteUrl) || prev?.inviteUrl,
      notes: item.notes ?? prev?.notes,
      linkedActivityId: item.linkedActivityId || prev?.linkedActivityId,
      linkedPageId: item.linkedPageId || prev?.linkedPageId,
    };

    for (const field of ["participantsCount", "unreadCount"] as const) {
      if (item[field] === undefined) next[field] = prev?.[field];
    }

    const changed =
      !prev ||
      Object.keys(next).some(
        (k) => k !== "lastSynced" && (next as unknown as Record<string, unknown>)[k] !== (prev as unknown as Record<string, unknown>)[k]
      );

    if (!prev) addedCount++;
    else if (changed) updatedCount++;
    else unchangedCount++;

    if (match) {
      map.delete(match.key);
    }
    const finalKey = makeKey(next.id, next.owner);
    map.set(finalKey, changed ? { ...next, lastSynced: new Date().toISOString() } : prev!);
  }

  return {
    groups: [...map.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "es", { sensitivity: "base" })
    ),
    addedCount,
    updatedCount,
    unchangedCount,
  };
}

function foldAscii(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const EXTRA_RAPIDOS_TOKENS: Record<string, string[]> = {
  Neftali: ["neftali", "nneft", "neft"],
  Karla: ["karla", "kkarl"],
  Isaias: ["isaias", "iisai"],
  Andrade: ["andrade", "aandr", "diego"],
  Brian: ["brian", "bbria", "bryan"],
  Genaro: ["genaro", "ggena", "ggggg"],
  John: ["john", "jjohn"],
  Sotelo: ["sotelo", "ssote", "eduardo", "rreedua", "eedua"],
  Acalli: ["acalli", "aacal"],
  Edwin: ["edwin", "eedwi"],
};

function getPersonMatchTokens(person: string): string[] {
  const canonical = normalizePerson(person);
  const aliases = PERSON_ALIASES[canonical] || [];
  const extras = EXTRA_RAPIDOS_TOKENS[canonical] || [];
  const set = new Set<string>();
  for (const raw of [canonical, ...aliases, ...extras]) {
    const folded = foldAscii(raw).trim();
    if (folded.length >= 4) set.add(folded);
  }
  return Array.from(set);
}

const CLIENT_OR_ADMIN_GROUP_RE =
  /(\[admin|zproy\b|\btzp\b|\bzzp\b|\bstzp\b|cotizacion|reporte semanal|referencias bancarias|prospectos|\b[a-z0-9-]+\.(?:com|mx|org|net|io|app|dev|webs)\b)/i;

/**
 * Scores how strongly a WhatsApp group matches a team member's personal
 * "Los Rápidos" group (e.g. "|||||| NEFTALI |||||| RAPIDOS y FTF rrrrrr nneft").
 * Returns 0 when the group does not belong to that person.
 */
export function scoreRapidosCandidate(person: string, group: WhatsappGroupItem): number {
  const rawName = String(group?.name || "").trim();
  if (!rawName) return 0;

  const canonical = normalizePerson(person);
  if (!canonical || canonical === "Sin asignar") return 0;

  const folded = foldAscii(rawName);
  const tokens = getPersonMatchTokens(canonical);

  let matchedToken = false;
  let matchedCanonicalWord = false;
  const canonicalFolded = foldAscii(canonical);

  for (const token of tokens) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    if (wordRe.test(folded)) {
      matchedToken = true;
      if (token === canonicalFolded) matchedCanonicalWord = true;
    }
  }

  if (!matchedToken) return 0;

  // Exclude client/admin/project groups even when a teammate's tag appears at the end
  if (CLIENT_OR_ADMIN_GROUP_RE.test(folded)) return 0;

  let score = matchedCanonicalWord ? 30 : 20;
  if (/^(?:\|{3,}|i{5,})/i.test(rawName)) score += 100;
  if (/\brapidos?\b/i.test(folded)) score += 45;
  if (/r{4,}|\brrr\b|rreedua/i.test(folded)) score += 35;
  if (/\bftf\b/i.test(folded)) score += 25;
  if (cleanInviteUrl(group.inviteUrl)) score += 5;

  return score;
}

export const DEFAULT_RAPIDOS_INVITE_URLS: Record<string, string> = {
  Acalli: "https://chat.whatsapp.com/ExkDSBYotkr3SsoAcQoeGs",
  Karla: "https://chat.whatsapp.com/DibSTlWvF8WHo7FHVUocsh",
  Andrade: "https://chat.whatsapp.com/BS2c6DgbzlZKdcnNTLGX0O",
  Edwin: "https://chat.whatsapp.com/FDIxyF0RaYPG4BvkZ8L5Kg",
  Neftali: "https://chat.whatsapp.com/EPyTcbICIWs1b5NeMv4ayv",
  Genaro: "https://chat.whatsapp.com/EI5hi7VXf7bAW7hoDR3CDa",
  Sotelo: "https://chat.whatsapp.com/DFcHqql4Nk6BHUBlpWsJpi",
};

/**
 * Finds the best "Los Rápidos" WhatsApp group for a team member, respecting
 * any user-pinned override first, then high-confidence directory matching,
 * and enriching/falling back with known official invite links.
 */
export function findPersonRapidosGroup(
  person: string,
  groups: WhatsappGroupItem[],
  pins?: Record<string, string>
): WhatsappGroupItem | undefined {
  const canonical = normalizePerson(person);
  if (!canonical || canonical === "Sin asignar") return undefined;
  const fallbackInvite = cleanInviteUrl(DEFAULT_RAPIDOS_INVITE_URLS[canonical]);
  const list = Array.isArray(groups) ? groups : [];

  const enrich = (group: WhatsappGroupItem): WhatsappGroupItem => {
    if (cleanInviteUrl(group.inviteUrl) || !fallbackInvite) return group;
    return { ...group, inviteUrl: fallbackInvite };
  };

  const pinnedId = pins?.[canonical];
  if (pinnedId) {
    const exact = list.find((g) => g.id === pinnedId);
    if (exact) return exact;
  }

  let best: WhatsappGroupItem | undefined;
  let bestScore = 59; // Minimum threshold: must look like a real Rápidos/FTF/pipe group
  for (const g of list) {
    const score = scoreRapidosCandidate(canonical, g);
    if (score > bestScore) {
      bestScore = score;
      best = g;
    }
  }
  if (best) return enrich(best);

  if (fallbackInvite) {
    return {
      id: `rapidos_default_${canonical.toLowerCase()}`,
      name: `Los Rápidos · ${canonical}`,
      inviteUrl: fallbackInvite,
      owner: canonical,
    };
  }
  return undefined;
}

export function getRapidosGroupPins(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(RAPIDOS_PINS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {}
  return {};
}

export function setRapidosGroupPin(person: string, groupId: string | null): Record<string, string> {
  const canonical = normalizePerson(person);
  const current = getRapidosGroupPins();
  if (!canonical || canonical === "Sin asignar") return current;
  const next = { ...current };
  if (groupId) {
    next[canonical] = groupId;
  } else {
    delete next[canonical];
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(RAPIDOS_PINS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(WHATSAPP_GROUPS_UPDATED_EVENT));
    } catch {}
  }
  return next;
}

export function getLocalWhatsappGroups(user?: string): WhatsappGroupItem[] {
  if (typeof window === "undefined") return [];
  const key = getWhatsappStorageKey(user);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
    // Fallback: check legacy key if user-specific key was empty
    if (key !== STORAGE_KEY) {
      const legacyRaw = localStorage.getItem(STORAGE_KEY);
      if (legacyRaw) {
        const legacyParsed = JSON.parse(legacyRaw);
        if (Array.isArray(legacyParsed) && legacyParsed.length > 0) {
          try {
            localStorage.setItem(key, legacyRaw);
          } catch {}
          return legacyParsed;
        }
      }
    }
  } catch {}
  return [];
}

export function saveLocalWhatsappGroups(groups: WhatsappGroupItem[], user?: string): void {
  if (typeof window === "undefined") return;
  const key = getWhatsappStorageKey(user);
  try {
    localStorage.setItem(key, JSON.stringify(groups));
    // Also maintain legacy key updated for backwards compatibility
    if (!user || normalizePerson(user) === "Neftali" || normalizePerson(user) === "John") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(groups));
    }
    window.dispatchEvent(new CustomEvent(WHATSAPP_GROUPS_UPDATED_EVENT));
  } catch {}
}

function classifyHttpError(status: number, serverMessage?: string): string {
  if (serverMessage && serverMessage.trim()) return serverMessage.trim();
  if (status === 401) return "Sesión expirada o sin autenticar. Inicia sesión en ANFETA para sincronizar.";
  if (status === 403) return "No tienes permisos para modificar el catálogo de este usuario.";
  if (status >= 500) return `El servidor de ANFETA devolvió un error (${status}). Intenta nuevamente.`;
  return `Error al comunicar con ANFETA (HTTP ${status}).`;
}

export async function fetchRemoteWhatsappGroupsDetailed(
  user?: string,
  options: { all?: boolean; syncLocal?: boolean } = {}
): Promise<WhatsappFetchResult> {
  const local = getLocalWhatsappGroups(user);
  const norm = normalizePerson(user);
  const useAll = options.all !== false;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      groups: local,
      error: "Sin conexión a internet. Mostrando la copia local guardada.",
      source: "local",
    };
  }

  const endpoint = useAll
    ? "/api/whatsapp-directory?all=1"
    : `/api/whatsapp-directory?user=${encodeURIComponent(norm)}`;

  try {
    const res = await fetch(endpoint, { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        groups: local,
        error: classifyHttpError(res.status, data?.error),
        source: "local",
      };
    }

    const remoteGroups: WhatsappGroupItem[] = Array.isArray(data?.groups) ? data.groups : [];
    if (remoteGroups.length > 0) {
      const merged = mergeWhatsappGroups(
        useAll ? [] : local,
        remoteGroups,
        useAll ? undefined : norm,
        { unifyByGroupId: useAll }
      );
      if (useAll) {
        saveLocalWhatsappGroups(merged.groups);
      } else {
        saveLocalWhatsappGroups(merged.groups, user);
      }
      return {
        ok: true,
        groups: merged.groups,
        lastSynced: data?.lastSynced || merged.groups[0]?.lastSynced,
        error: data?.warning,
        source: "remote",
      };
    }

    if (!useAll && local.length > 0 && options.syncLocal !== false) {
      const pushRes = await persistWhatsappGroupsDetailed(local, norm);
      return {
        ok: pushRes.ok,
        offline: pushRes.offline,
        status: pushRes.status,
        groups: pushRes.groups || local,
        error: pushRes.error,
        lastSynced: pushRes.lastSynced,
        source: pushRes.ok ? "remote" : "local",
      };
    }

    return {
      ok: true,
      groups: useAll ? [] : local,
      lastSynced: data?.lastSynced,
      source: "remote",
    };
  } catch {
    return {
      ok: false,
      offline: true,
      groups: local,
      error: "Conexión perdida con el servidor de ANFETA. Mostrando copia local guardada.",
      source: "local",
    };
  }
}

export async function fetchRemoteWhatsappGroups(
  user?: string,
  options: { syncLocal?: boolean } = {}
): Promise<WhatsappGroupItem[]> {
  const result = await fetchRemoteWhatsappGroupsDetailed(user, {
    all: true,
    syncLocal: options.syncLocal,
  });
  return result.groups;
}

export async function persistWhatsappGroupsDetailed(
  groups: WhatsappGroupItem[],
  user?: string,
  extra?: { removeGroupId?: string; removeGroupIds?: string[]; removeAllOwners?: boolean; skipLocalSave?: boolean }
): Promise<WhatsappPersistResult> {
  if (!extra?.skipLocalSave) {
    saveLocalWhatsappGroups(groups, user);
  }
  const norm = normalizePerson(user);

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      ok: false,
      offline: true,
      error:
        "Sin conexión a internet. Los cambios se guardaron en este navegador; sincroniza de nuevo cuando regrese la conexión.",
    };
  }

  try {
    const res = await fetch("/api/whatsapp-directory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user: norm,
        groups,
        ...(extra?.removeGroupId ? { removeGroupId: extra.removeGroupId } : {}),
        ...(Array.isArray(extra?.removeGroupIds) && extra.removeGroupIds.length > 0
          ? { removeGroupIds: extra.removeGroupIds }
          : {}),
        ...(extra?.removeAllOwners ? { removeAllOwners: true } : {}),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: classifyHttpError(res.status, data?.error),
      };
    }
    return {
      ok: true,
      warning: data?.warning,
      groups: Array.isArray(data?.groups) ? data.groups : groups,
      addedCount: typeof data?.addedCount === "number" ? data.addedCount : undefined,
      updatedCount: typeof data?.updatedCount === "number" ? data.updatedCount : undefined,
      unchangedCount: typeof data?.unchangedCount === "number" ? data.unchangedCount : undefined,
      lastSynced: data?.lastSynced,
    };
  } catch {
    return {
      ok: false,
      offline: true,
      error:
        "Conexión perdida al guardar en ANFETA. Los cambios quedaron en caché local; pulsa Reintentar cuando vuelva la red.",
    };
  }
}

export async function persistWhatsappGroups(
  groups: WhatsappGroupItem[],
  user?: string
): Promise<boolean> {
  const res = await persistWhatsappGroupsDetailed(groups, user);
  return res.ok;
}

export async function fetchAllTeamWhatsappGroups(): Promise<{
  groups: WhatsappGroupItem[];
  total: number;
  ok: boolean;
  error?: string;
  offline?: boolean;
  status?: number;
}> {
  const res = await fetchRemoteWhatsappGroupsDetailed(undefined, { all: true });
  return {
    groups: res.groups,
    total: res.groups.length,
    ok: res.ok,
    error: res.error,
    offline: res.offline,
    status: res.status,
  };
}
