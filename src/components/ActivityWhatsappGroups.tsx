"use client";
import { useEffect, useMemo, useState } from "react";
import {
  fetchRemoteWhatsappGroups,
  getLocalWhatsappGroups,
  mergeWhatsappGroups,
  cleanInviteUrl,
  buildWhatsappSearchQuery,
  openWhatsappGroupFromAnfeta,
  WHATSAPP_GROUPS_UPDATED_EVENT,
  type WhatsappGroupItem,
} from "@/lib/whatsappDirectory";
import {
  relatedWhatsappGroups,
  whatsappGroupKey,
  whatsappLinksKey,
  readDomainLinks,
  type DomainGroupLinks,
} from "@/lib/whatsappActivityLinks";
import { WhatsAppIcon } from "@/components/WhatsappDirectoryModal/WhatsAppIcon";
import { normalizePerson } from "@/services/identityNormalizer";

const cache = new Map<string, { until: number; promise: Promise<WhatsappGroupItem[]> }>();

function directory(owner: string, force = false) {
  const old = cache.get(owner);
  if (!force && old && old.until > Date.now()) return old.promise;
  const promise = fetchRemoteWhatsappGroups(owner, { syncLocal: false }).then((remote) =>
    mergeWhatsappGroups(getLocalWhatsappGroups(owner), remote || [], owner, {
      unifyByGroupId: true,
    }).groups.map((g) => ({ ...g, owner: g.owner || owner }))
  );
  cache.set(owner, { until: Date.now() + 60000, promise });
  return promise;
}

const REASON_LABELS: Record<"manual" | "domain" | "root-domain" | "name", string> = {
  manual: "Vinculado",
  domain: "Por dominio",
  "root-domain": "Por dominio",
  name: "Por nombre",
};

export function ActivityWhatsappGroups({
  title,
  currentUser,
}: {
  title: string;
  currentUser: string;
}) {
  const owner = normalizePerson(currentUser);
  const [groups, setGroups] = useState<WhatsappGroupItem[]>([]);
  const [links, setLinks] = useState<DomainGroupLinks>({});
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState("");
  const [linkTargetKey, setLinkTargetKey] = useState("");
  const [pickerSearch, setPickerSearch] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const related = useMemo(() => relatedWhatsappGroups(title, groups, links), [title, groups, links]);

  const filteredPickerGroups = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return groups.slice(0, 120);
    return groups.filter((g) => g.name.toLowerCase().includes(q)).slice(0, 120);
  }, [groups, pickerSearch]);

  useEffect(() => {
    let stopped = false;
    const load = (force = false) => {
      try {
        setLinks(readDomainLinks(localStorage.getItem(whatsappLinksKey(owner))));
      } catch {}
      directory(owner, force)
        .then((items) => {
          if (!stopped) setGroups(items);
        })
        .catch(() => {
          if (!stopped) setError("No se pudo consultar el directorio.");
        });
    };
    setGroups([]);
    setLinks({});
    setEditing(false);
    setError("");
    setStatus("");
    load(false);

    const onUpdated = () => load(true);
    window.addEventListener(WHATSAPP_GROUPS_UPDATED_EVENT, onUpdated);
    return () => {
      stopped = true;
      window.removeEventListener(WHATSAPP_GROUPS_UPDATED_EVENT, onUpdated);
    };
  }, [owner]);

  useEffect(() => {
    setLinkTargetKey(related.domains[0] || related.linkKey || "");
    setSelected("");
    setPickerSearch("");
    setEditing(false);
    setStatus("");
  }, [title, related.domains, related.linkKey]);

  if (!String(title || "").trim()) return null;

  const activeKey = linkTargetKey || related.domains[0] || related.linkKey;

  function save() {
    if (!activeKey || !selected) return;
    const next = { ...links, [activeKey]: [...new Set([...(links[activeKey] || []), selected])] };
    try {
      localStorage.setItem(whatsappLinksKey(owner), JSON.stringify(next));
      setLinks(next);
      setEditing(false);
      setPickerSearch("");
      setError("");
    } catch {
      setError("El navegador no permitió guardar la relación.");
    }
  }

  function removeManualLink(groupKey: string) {
    const keysToClean = new Set([activeKey, ...related.domains, related.linkKey].filter(Boolean));
    const next: DomainGroupLinks = { ...links };
    for (const k of keysToClean) {
      if (next[k]) {
        next[k] = next[k].filter((entry) => entry !== groupKey);
        if (next[k].length === 0) delete next[k];
      }
    }
    try {
      localStorage.setItem(whatsappLinksKey(owner), JSON.stringify(next));
      setLinks(next);
    } catch {
      setError("No se pudo quitar la relación.");
    }
  }

  const contextLabel =
    related.domains.length > 0
      ? related.domains.join(" · ")
      : related.keywords.length > 0
      ? `Nombre: ${related.keywords.slice(0, 3).join(", ")}`
      : "Por nombre de actividad";

  return (
    <section className="rounded border border-emerald-900/60 bg-emerald-950/10 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <strong className="flex items-center gap-1.5 text-emerald-300">
          <WhatsAppIcon className="h-3.5 w-3.5 shrink-0" />
          <span>Grupos de WhatsApp</span>
        </strong>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="cursor-pointer text-cyan-300 underline"
        >
          {editing ? "Cerrar" : "Relacionar grupo"}
        </button>
      </div>
      <p className="my-1 break-words text-slate-400">
        {contextLabel} ·{" "}
        {related.groups.length === 0
          ? "Sin grupo relacionado"
          : related.groups.length + " grupo(s)"}
        {related.state === "multiple" ? " · Elige el correspondiente" : ""}
      </p>
      {related.groups.map((g) => {
        const gKey = whatsappGroupKey(g);
        const url = cleanInviteUrl(g.inviteUrl);
        const reason = related.matchReasons[gKey];
        const isManual = reason === "manual";
        return (
          <div key={gKey} className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="break-words text-slate-200">{g.name}</span>
            {reason && (
              <span className="rounded bg-slate-800/80 border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300">
                {REASON_LABELS[reason]}
              </span>
            )}
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded bg-[#25D366]/20 border border-[#25D366]/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-[#25D366]/35 transition-colors"
              >
                <WhatsAppIcon className="h-3 w-3 shrink-0" />
                <span>Abrir grupo ↗</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() =>
                  openWhatsappGroupFromAnfeta(g, {
                    onStatus: (msg) => {
                      setStatus(msg);
                      setTimeout(() => setStatus(""), 5000);
                    },
                  })
                }
                title={`Abrir WhatsApp Web y buscar "${buildWhatsappSearchQuery(g.name)}" automáticamente`}
                className="inline-flex items-center gap-1 rounded bg-[#16273B] hover:bg-[#1E3A5F] border border-[#38BDF8]/45 px-2 py-0.5 text-[11px] font-semibold text-[#7DD3FC] cursor-pointer transition-colors"
              >
                <WhatsAppIcon className="h-3 w-3 shrink-0" />
                <span>Abrir en WPP</span>
              </button>
            )}
            {isManual && (
              <button
                type="button"
                className="cursor-pointer text-slate-400 underline"
                onClick={() => removeManualLink(gKey)}
              >
                Quitar vínculo local
              </button>
            )}
          </div>
        );
      })}
      {editing && (
        <div className="mt-2 space-y-2">
          {related.domains.length > 1 && (
            <select
              aria-label="Dominio de la actividad"
              value={activeKey}
              onChange={(e) => setLinkTargetKey(e.target.value)}
              className="w-full rounded bg-slate-900 p-1"
            >
              {related.domains.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            aria-label="Filtrar grupos de WhatsApp"
            value={pickerSearch}
            onChange={(e) => setPickerSearch(e.target.value)}
            placeholder="Filtrar grupo por nombre o dominio…"
            className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          />
          <select
            aria-label="Grupo de WhatsApp"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="w-full rounded bg-slate-900 p-1"
          >
            <option value="">
              Selecciona un grupo ({filteredPickerGroups.length}
              {groups.length > filteredPickerGroups.length ? ` de ${groups.length}` : ""})
            </option>
            {filteredPickerGroups.map((g) => (
              <option key={whatsappGroupKey(g)} value={whatsappGroupKey(g)}>
                {g.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selected}
            onClick={save}
            className="cursor-pointer rounded bg-emerald-900 px-2 py-1 disabled:opacity-40"
          >
            Guardar vínculo en este navegador
          </button>
          <p className="text-[10px] text-slate-400">
            Solo vincula y abre el grupo del directorio. No modifica Notion ni envía mensajes.
          </p>
        </div>
      )}
      {status && (
        <p role="status" className="mt-1.5 text-[11px] text-emerald-300">
          {status}
        </p>
      )}
      {error && (
        <p role="status" className="mt-1 text-amber-200">
          {error}
        </p>
      )}
    </section>
  );
}
