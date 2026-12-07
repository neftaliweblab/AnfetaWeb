"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageSquare, Send, RefreshCw, Reply, X, AtSign, ExternalLink, Loader2 } from "lucide-react";
import { getPersonColor, getPersonInitials, PERSON_ALIASES } from "@/services/identityNormalizer";
import { readApiJson } from "@/lib/readApiJson";

export interface DebateCommentItem {
  id: string;
  discussionId: string;
  pageId: string;
  author: string;
  authorIsAnfeta: boolean;
  mentions: string[];
  text: string;
  rawText: string;
  createdTime: string;
}

export interface DebateThreadItem {
  discussionId: string;
  comments: DebateCommentItem[];
  latestTime: string;
  mentions: string[];
}

interface NotionDebatesPanelProps {
  pageId: string;
  pageTitle?: string;
  pageUrl?: string;
  currentUser?: string;
  compact?: boolean;
  defaultOpen?: boolean;
  maxHeightClass?: string;
  onCountChange?: (count: number) => void;
}

const TEAM_MENTION_LIST = ["todos", ...Object.keys(PERSON_ALIASES)];

function cleanNotionPageId(raw?: string): string {
  return String(raw || "")
    .replace(/^notion:/i, "")
    .replace(/^review-mirror-/i, "")
    .replace(/-/g, "")
    .toLowerCase();
}

function formatDebateTimestamp(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return "Ahora";
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `hace ${diffH} h`;
  try {
    return new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Mexico_City",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function renderCommentWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[a-zA-Z0-9._áéíóúñÁÉÍÓÚÑ-]+(?:@[a-zA-Z0-9.-]+)?)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("@") && part.length > 1) {
      return (
        <span
          key={idx}
          className="inline-block rounded bg-cyan-950/90 border border-cyan-500/40 px-1 py-0.2 text-cyan-200 font-semibold"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function NotionDebatesPanel({
  pageId,
  pageTitle = "",
  pageUrl,
  compact = true,
  defaultOpen = true,
  maxHeightClass = "max-h-[260px]",
  onCountChange,
}: NotionDebatesPanelProps) {
  const cleanId = cleanNotionPageId(pageId);
  const validPageId = /^[a-f0-9]{32}$/.test(cleanId);

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [threads, setThreads] = useState<DebateThreadItem[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [draft, setDraft] = useState("");
  const [replyDiscussionId, setReplyDiscussionId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [showMentionBar, setShowMentionBar] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadComments = useCallback(
    async (signal?: AbortSignal) => {
      if (!validPageId) return;
      setLoading(true);
      setError("");
      try {
        const qs = new URLSearchParams({ pageId: cleanId });
        if (pageTitle) qs.set("pageTitle", pageTitle.slice(0, 140));
        const data = await readApiJson(
          await fetch(`/api/notion-comments?${qs.toString()}`, {
            cache: "no-store",
            signal,
          })
        );
        if (signal?.aborted) return;
        const nextThreads: DebateThreadItem[] = Array.isArray(data.threads) ? data.threads : [];
        const nextCount = typeof data.count === "number" ? data.count : 0;
        setThreads(nextThreads);
        setCount(nextCount);
        onCountChange?.(nextCount);
      } catch (err: any) {
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los debates.");
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [cleanId, validPageId, pageTitle, onCountChange]
  );

  useEffect(() => {
    if (!validPageId) return;
    const controller = new AbortController();
    void loadComments(controller.signal);
    return () => controller.abort();
  }, [validPageId, cleanId, loadComments]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return TEAM_MENTION_LIST.filter((name) => name.toLowerCase().includes(q)).slice(0, 8);
  }, [mentionQuery]);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    const tail = value.match(/(?:^|\s)@([a-zA-Z0-9._áéíóúñÁÉÍÓÚÑ-]{0,20})$/);
    if (tail) {
      setMentionQuery(tail[1]);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMention = (name: string) => {
    const tag = `@${name} `;
    setDraft((prev) => {
      if (/(?:^|\s)@[a-zA-Z0-9._áéíóúñÁÉÍÓÚÑ-]{0,20}$/.test(prev)) {
        return prev.replace(/@[a-zA-Z0-9._áéíóúñÁÉÍÓÚÑ-]{0,20}$/, tag);
      }
      const sep = prev && !/\s$/.test(prev) ? " " : "";
      return `${prev}${sep}${tag}`;
    });
    setMentionQuery(null);
    setShowMentionBar(false);
    inputRef.current?.focus();
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending || !validPageId) return;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const data = await readApiJson(
        await fetch("/api/notion-comments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pageId: cleanId,
            discussionId: replyDiscussionId || undefined,
            text: trimmed,
            pageTitle,
            pageUrl: pageUrl || `https://www.notion.so/${cleanId}`,
          }),
        })
      );
      setDraft("");
      setReplyDiscussionId(null);
      setMentionQuery(null);
      setShowMentionBar(false);
      if (Array.isArray(data.threads)) {
        setThreads(data.threads);
        const nextCount = typeof data.count === "number" ? data.count : data.threads.length;
        setCount(nextCount);
        onCountChange?.(nextCount);
      } else {
        await loadComments();
      }
      const notified: string[] = Array.isArray(data.notified) ? data.notified : [];
      setNotice(
        notified.length > 0
          ? `Guardado en Notion · Notificado a ${notified.map((n) => `@${n}`).join(", ")}`
          : "Guardado en Debates de Notion."
      );
      setTimeout(() => setNotice(""), 4500);
    } catch (err: any) {
      setError(err instanceof Error ? err.message : "No se pudo publicar el comentario.");
    } finally {
      setSending(false);
    }
  };

  if (!validPageId) return null;

  return (
    <section
      aria-label="Debates de Notion"
      className={
        compact
          ? "rounded-lg border border-cyan-900/50 bg-[#0B121D] text-slate-200 overflow-hidden"
          : "flex h-full flex-col bg-[#080C12] text-slate-200"
      }
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 border-b border-[#1A2636] bg-[#101927] ${
          compact ? "" : "shrink-0"
        }`}
      >
        <button
          type="button"
          onClick={() => compact && setIsOpen((v) => !v)}
          className={`flex items-center gap-2 text-left min-w-0 ${compact ? "cursor-pointer" : "cursor-default"}`}
        >
          <MessageSquare className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-[11.5px] font-semibold text-cyan-100 truncate">
            Debates de Notion
          </span>
          <span className="rounded-full bg-cyan-950 border border-cyan-700/70 px-1.5 py-0.2 text-[10px] font-mono text-cyan-300 shrink-0">
            {count}
          </span>
          {compact && (
            <span className="text-[10px] text-slate-400">
              {isOpen ? "▼" : "▶"}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {!compact && (
            <a
              href={pageUrl || `https://www.notion.so/${cleanId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#142030] px-2 py-0.5 text-[10.5px] text-cyan-300 hover:border-cyan-400 hover:text-white transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Abrir en Notion</span>
            </a>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadComments()}
            className="rounded border border-slate-700/80 bg-[#142030] p-1 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200 disabled:opacity-40 cursor-pointer transition-colors"
            title="Actualizar debates desde Notion"
            aria-label="Actualizar debates"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin text-cyan-400" : ""}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className={compact ? "p-2.5 space-y-2.5" : "flex flex-1 min-h-0 flex-col p-3 gap-3"}>
          {/* Lista de hilos */}
          <div
            className={`${
              compact ? `${maxHeightClass} overflow-y-auto` : "flex-1 min-h-0 overflow-y-auto"
            } space-y-2.5 pr-1 scrollbar-thin`}
          >
            {loading && threads.length === 0 ? (
              <div className="flex items-center gap-2 py-4 justify-center text-xs text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                <span>Cargando debates de Notion…</span>
              </div>
            ) : threads.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-slate-500">
                Sin debates en esta página todavía. Escribe abajo y usa <span className="font-mono text-cyan-400">@nombre</span> para avisar a alguien del equipo.
              </p>
            ) : (
              threads.map((thread) => {
                const isReplyingHere = replyDiscussionId === thread.discussionId;
                return (
                  <div
                    key={thread.discussionId}
                    className={`rounded-lg border p-2 space-y-2 transition-colors ${
                      isReplyingHere
                        ? "border-cyan-400/80 bg-cyan-950/25"
                        : "border-[#1E2B3D] bg-[#0F1724]"
                    }`}
                  >
                    {thread.comments.map((comment, idx) => {
                      const color = getPersonColor(comment.author);
                      const initials = comment.author === "ANFETA" ? "AN" : getPersonInitials(comment.author);
                      return (
                        <div
                          key={comment.id}
                          className={idx > 0 ? "pl-3 border-l-2 border-cyan-800/50 pt-1.5" : ""}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                style={{
                                  color,
                                  backgroundColor: `${color}1f`,
                                  borderColor: `${color}66`,
                                }}
                                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold"
                              >
                                {initials}
                              </span>
                              <span className="text-[11px] font-semibold text-slate-100 truncate">
                                {comment.author}
                              </span>
                              <span className="text-[10px] text-slate-500 shrink-0">
                                {formatDebateTimestamp(comment.createdTime)}
                              </span>
                            </div>
                            {idx === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyDiscussionId(
                                    isReplyingHere ? null : thread.discussionId
                                  );
                                  inputRef.current?.focus();
                                }}
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] border cursor-pointer transition-colors ${
                                  isReplyingHere
                                    ? "bg-cyan-900/70 border-cyan-400 text-cyan-100"
                                    : "bg-[#142030] border-slate-700/70 text-slate-300 hover:border-cyan-500/60 hover:text-cyan-200"
                                }`}
                                title="Responder dentro de este mismo hilo de Notion"
                              >
                                <Reply className="w-2.5 h-2.5" />
                                <span>{isReplyingHere ? "Respondiendo" : "Responder"}</span>
                              </button>
                            )}
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words select-text pl-6">
                            {renderCommentWithMentions(comment.text)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded border border-rose-700/70 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-200"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="rounded border border-emerald-700/70 bg-emerald-950/50 px-2.5 py-1.5 text-[11px] text-emerald-200"
            >
              ✓ {notice}
            </div>
          )}

          {/* Compositor */}
          <form onSubmit={handleSend} className="space-y-1.5 shrink-0 relative">
            {replyDiscussionId && (
              <div className="flex items-center justify-between rounded bg-cyan-950/60 border border-cyan-700/60 px-2 py-1 text-[10.5px] text-cyan-200">
                <span className="flex items-center gap-1">
                  <Reply className="w-3 h-3 text-cyan-400" />
                  Respondiendo en el hilo seleccionado
                </span>
                <button
                  type="button"
                  onClick={() => setReplyDiscussionId(null)}
                  className="text-cyan-300 hover:text-white cursor-pointer"
                  title="Cancelar respuesta y crear nuevo debate"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Autocompletado de @menciones */}
            {mentionCandidates.length > 0 && (
              <div className="flex flex-wrap gap-1 rounded-lg border border-cyan-700/70 bg-[#0D1928] p-1.5 shadow-lg">
                {mentionCandidates.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => insertMention(name)}
                    className="rounded bg-[#16273B] hover:bg-cyan-900 border border-cyan-700/60 px-2 py-0.5 text-[11px] text-cyan-200 cursor-pointer transition-colors"
                  >
                    @{name}
                  </button>
                ))}
              </div>
            )}

            {showMentionBar && mentionCandidates.length === 0 && (
              <div className="flex flex-wrap gap-1 rounded-lg border border-[#24344A] bg-[#0D1724] p-1.5">
                {TEAM_MENTION_LIST.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => insertMention(name)}
                    className="rounded bg-[#142234] hover:bg-cyan-900/70 border border-slate-700/70 px-1.5 py-0.5 text-[10.5px] text-slate-200 hover:text-cyan-200 cursor-pointer transition-colors"
                  >
                    @{name}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-end gap-1.5">
              <button
                type="button"
                onClick={() => setShowMentionBar((v) => !v)}
                className={`shrink-0 rounded-lg border p-2 cursor-pointer transition-colors ${
                  showMentionBar
                    ? "bg-cyan-950 border-cyan-400 text-cyan-300"
                    : "bg-[#121C2A] border-[#26354A] text-slate-400 hover:text-cyan-300 hover:border-cyan-500/60"
                }`}
                title="Mencionar a un integrante (@nombre) para enviarle aviso en ANFETA"
                aria-label="Mencionar integrante"
              >
                <AtSign className="w-3.5 h-3.5" />
              </button>
              <textarea
                ref={inputRef}
                rows={compact ? 1 : 2}
                disabled={sending}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                maxLength={1800}
                placeholder={
                  replyDiscussionId
                    ? "Responder en este debate… (usa @nombre para avisar)"
                    : "Agregar un comentario en Debates… (usa @nombre para avisar)"
                }
                className="min-w-0 flex-1 resize-none rounded-lg border border-[#26354A] bg-[#121C2A] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 px-2.5 py-2 text-[11px] font-semibold text-slate-950 cursor-pointer transition-colors"
                title="Publicar en Debates de Notion (Enter)"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {!compact && <span>Enviar</span>}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
