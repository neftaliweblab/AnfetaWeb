"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchRemoteWhatsappGroupsDetailed,
  getLocalWhatsappGroups,
  openWhatsappGroupFromAnfeta,
  WHATSAPP_GROUPS_UPDATED_EVENT,
  type WhatsappGroupItem,
} from "@/lib/whatsappDirectory";
import {
  extractActivityNameKeywords,
  projectDomains,
  readDomainLinks,
  relatedWhatsappGroups,
  whatsappLinksKey,
  type DomainGroupLinks,
  type RelatedWhatsappResult,
} from "@/lib/whatsappActivityLinks";
import { normalizePerson } from "@/services/identityNormalizer";

interface SharedStore {
  groups: WhatsappGroupItem[];
  version: number;
  fetchedAt: number;
  inFlight: Promise<void> | null;
  listeners: Set<() => void>;
  initializedEvents: boolean;
}

const sharedStore: SharedStore = {
  groups: [],
  version: 0,
  fetchedAt: 0,
  inFlight: null,
  listeners: new Set(),
  initializedEvents: false,
};

function notifyListeners() {
  sharedStore.version++;
  for (const listener of sharedStore.listeners) {
    listener();
  }
}

function hydrateLocalSnapshot() {
  const local = getLocalWhatsappGroups();
  if (local.length > 0 && sharedStore.groups.length === 0) {
    sharedStore.groups = local;
    notifyListeners();
  }
}

async function refreshSharedWhatsappDirectory(force = false) {
  const now = Date.now();
  if (!force && sharedStore.fetchedAt > 0 && now - sharedStore.fetchedAt < 60_000) {
    return;
  }
  if (sharedStore.inFlight) return sharedStore.inFlight;

  sharedStore.inFlight = (async () => {
    try {
      const res = await fetchRemoteWhatsappGroupsDetailed(undefined, { all: true });
      if (res.groups.length > 0 || res.ok) {
        sharedStore.groups = res.groups;
        sharedStore.fetchedAt = Date.now();
        notifyListeners();
      }
    } catch {
      // Keep local snapshot cleanly on network failure
    } finally {
      sharedStore.inFlight = null;
    }
  })();

  return sharedStore.inFlight;
}

function ensureGlobalListeners() {
  if (typeof window === "undefined" || sharedStore.initializedEvents) return;
  sharedStore.initializedEvents = true;

  window.addEventListener(WHATSAPP_GROUPS_UPDATED_EVENT, () => {
    const local = getLocalWhatsappGroups();
    if (local.length > 0 || sharedStore.groups.length > 0) {
      sharedStore.groups = local;
    }
    notifyListeners();
  });

  window.addEventListener("message", (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "ANFETA_WHATSAPP_GROUPS_SYNCED") {
      void refreshSharedWhatsappDirectory(true);
    }
  });
}

// Per-owner+version match memoization so hundreds of rows match instantaneously
const matchCache = new Map<string, RelatedWhatsappResult>();
let matchCacheKeyPrefix = "";

function readOwnerLinks(owner: string): DomainGroupLinks {
  if (typeof window === "undefined") return {};
  try {
    return readDomainLinks(localStorage.getItem(whatsappLinksKey(owner)));
  } catch {
    return {};
  }
}

function resolveDefaultUser(): string {
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("anfeta_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.currentUser) return normalizePerson(parsed.currentUser);
      }
    } catch {}
  }
  return "Neftali";
}

export function buildFallbackActivityWhatsappSearch(title: string): string {
  const domains = projectDomains(title);
  if (domains.length > 0) return domains[0];
  const keywords = extractActivityNameKeywords(title);
  if (keywords.length > 0) return keywords.slice(0, 3).join(" ");
  return String(title || "").trim().slice(0, 40);
}

/**
 * Shared singleton hook that keeps the synced WhatsApp group catalog hot in memory
 * across Calendar cards, Results rows, context menus, and Detail panels with zero
 * duplicate API calls and instant automatic activity-to-group matching.
 */
export function useWhatsappDirectory(currentUser?: string) {
  const owner = useMemo(
    () => normalizePerson(currentUser || resolveDefaultUser()),
    [currentUser]
  );
  const [tick, setTick] = useState(() => sharedStore.version);

  useEffect(() => {
    ensureGlobalListeners();
    const onUpdate = () => setTick(sharedStore.version);
    sharedStore.listeners.add(onUpdate);
    hydrateLocalSnapshot();
    void refreshSharedWhatsappDirectory(false);
    return () => {
      sharedStore.listeners.delete(onUpdate);
    };
  }, []);

  const links = useMemo(() => {
    void tick;
    return readOwnerLinks(owner);
  }, [owner, tick]);

  const groups = sharedStore.groups;

  const matchActivity = useMemo(() => {
    const prefix = `${owner}:${sharedStore.version}:${JSON.stringify(links)}`;
    if (matchCacheKeyPrefix !== prefix) {
      matchCache.clear();
      matchCacheKeyPrefix = prefix;
    }

    return (title: string): RelatedWhatsappResult => {
      const cleanTitle = String(title || "").trim();
      if (!cleanTitle) {
        return {
          domains: [],
          keywords: [],
          linkKey: "",
          groups: [],
          matchReasons: {},
          state: "no-domain",
        };
      }
      const cached = matchCache.get(cleanTitle);
      if (cached) return cached;
      const result = relatedWhatsappGroups(cleanTitle, groups, links);
      if (matchCache.size > 2000) matchCache.clear();
      matchCache.set(cleanTitle, result);
      return result;
    };
  }, [groups, links, owner, tick]);

  const openActivityGroup = useMemo(() => {
    return (
      title: string,
      explicitGroup?: WhatsappGroupItem,
      onStatus?: (message: string) => void
    ) => {
      const target = explicitGroup || matchActivity(title).groups[0];
      if (target) {
        return openWhatsappGroupFromAnfeta(target, { onStatus });
      }
      const fallbackQuery = buildFallbackActivityWhatsappSearch(title);
      return openWhatsappGroupFromAnfeta(
        { id: `search_${Date.now()}`, name: fallbackQuery || title },
        { onStatus }
      );
    };
  }, [matchActivity]);

  return {
    owner,
    groups,
    links,
    matchActivity,
    openActivityGroup,
    refresh: () => refreshSharedWhatsappDirectory(true),
  };
}
