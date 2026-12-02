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
  const [domain, setDomain] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const related = useMemo(() => relatedWhatsappGroups(title, groups, links), [title, groups, links]);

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
    setDomain(related.domains[0] || "");
    setSelected("");
    setEditing(false);
    setStatus("");
  }, [title, related.domains]);

  if (!related.domains.length) return null;

  function save() {
    if (!domain || !selected) return;
    const next = { ...links, [domain]: [...new Set([...(links[domain] || []), selected])] };
    try {
      localStorage.setItem(whatsappLinksKey(owner), JSON.stringify(next));
      setLinks(next);
      setEditing(false);
      setError("");
    } catch {
      setError("El navegador no permitió guardar la relación.");
    }
  }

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
        {related.domains.join(" · ")} ·{" "}
        {related.state === "unlinked"
          ? "Sin grupo relacionado"
          : related.groups.length + " grupo(s)"}
        {related.state === "multiple" ? " · Elige el correspondiente" : ""}
      </p>
      {related.groups.map((g) => {
        const url = cleanInviteUrl(g.inviteUrl);
        return (
          <div key={whatsappGroupKey(g)} className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="break-words text-slate-200">{g.name}</span>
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
            {(links[domain] || []).includes(whatsappGroupKey(g)) && (
              <button
                type="button"
                className="cursor-pointer text-slate-400 underline"
                onClick={() => {
                  const next = {
                    ...links,
                    [domain]: (links[domain] || []).filter((k) => k !== whatsappGroupKey(g)),
                  };
                  try {
                    localStorage.setItem(whatsappLinksKey(owner), JSON.stringify(next));
                    setLinks(next);
                  } catch {
                    setError("No se pudo quitar la relación.");
                  }
                }}
              >
                Quitar vínculo local
              </button>
            )}
          </div>
        );
      })}
      {editing && (
        <div className="mt-2 space-y-2">
          <select
            aria-label="Dominio de la actividad"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            className="w-full rounded bg-slate-900 p-1"
          >
            {related.domains.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select
            aria-label="Grupo de WhatsApp"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="w-full rounded bg-slate-900 p-1"
          >
            <option value="">Selecciona un grupo del directorio</option>
            {groups.map((g) => (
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
