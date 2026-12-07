"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  Send,
  RefreshCw,
  Reply,
  X,
  AtSign,
  ExternalLink,
  Loader2,
  Paperclip,
  Mic,
  Square,
  Film,
  Music,
  FileText,
  Image as ImageIcon,
  Maximize2,
} from "lucide-react";
import { getPersonColor, getPersonInitials, PERSON_ALIASES } from "@/services/identityNormalizer";
import { readApiJson } from "@/lib/readApiJson";
import { uploadFileDirectToNotion, normalizeUploadContentType } from "@/lib/notionDirectUpload";
import { MediaViewerModal, type MediaKind } from "@/components/MediaViewerModal";

export interface DebateAttachmentItem {
  category: "image" | "video" | "audio" | "pdf" | "file";
  name: string;
  url: string;
  expiryTime?: string;
}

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
  attachments?: DebateAttachmentItem[];
}

export interface DebateThreadItem {
  discussionId: string;
  comments: DebateCommentItem[];
  latestTime: string;
  mentions: string[];
}

interface PendingDebateAttachment {
  id: string;
  file: Blob;
  filename: string;
  contentType: string;
  previewUrl?: string;
  kind: MediaKind;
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
const MAX_COMMENT_ATTACHMENTS = 3;

function cleanNotionPageId(raw?: string): string {
  return String(raw || "")
    .replace(/^notion:/i, "")
    .replace(/^review-mirror-/i, "")
    .replace(/-/g, "")
    .toLowerCase();
}

function classifyLocalMediaKind(contentType: string, filename: string): MediaKind {
  const mime = String(contentType || "").toLowerCase();
  const lower = String(filename || "").toLowerCase();
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(lower)) return "image";
  if (mime.startsWith("audio/") || /\.(mp3|wav|ogg|oga|m4a|aac|flac)$/i.test(lower)) return "audio";
  if (mime.startsWith("video/") || /\.(mp4|webm|mov|mkv|ogv|m4v)$/i.test(lower)) return "video";
  if (mime === "application/pdf" || /\.pdf$/i.test(lower)) return "pdf";
  return "file";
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

function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
  maxHeightClass = "max-h-[280px]",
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
  const [uploadProgress, setUploadProgress] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [showMentionBar, setShowMentionBar] = useState(false);

  const [pendingAttachments, setPendingAttachments] = useState<PendingDebateAttachment[]>([]);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [mediaViewer, setMediaViewer] = useState<{ url: string; title: string; kind: MediaKind } | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingRef = useRef<PendingDebateAttachment[]>([]);
  pendingRef.current = pendingAttachments;

  useEffect(() => {
    return () => {
      for (const att of pendingRef.current) {
        if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
      }
      if (audioTimerRef.current) clearInterval(audioTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {}
      }
    };
  }, []);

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

  const queueFiles = useCallback((files: Array<{ blob: Blob; name: string; type?: string }>) => {
    if (!files.length) return;
    setError("");
    setPendingAttachments((prev) => {
      const remainingSlots = MAX_COMMENT_ATTACHMENTS - prev.length;
      if (remainingSlots <= 0) {
        setError(`Notion permite máximo ${MAX_COMMENT_ATTACHMENTS} archivos adjuntos por comentario.`);
        return prev;
      }
      const next = [...prev];
      for (const item of files.slice(0, remainingSlots)) {
        const mime = normalizeUploadContentType(item.type || item.blob.type, item.name);
        const kind = classifyLocalMediaKind(mime, item.name);
        const previewUrl = kind === "image" ? URL.createObjectURL(item.blob) : undefined;
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file: item.blob,
          filename: item.name,
          contentType: mime,
          previewUrl,
          kind,
        });
      }
      if (files.length > remainingSlots) {
        setError(`Se adjuntaron los primeros ${remainingSlots} (máximo ${MAX_COMMENT_ATTACHMENTS} por comentario).`);
      }
      return next;
    });
  }, []);

  const removePendingAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const fileBlobs: Array<{ blob: Blob; name: string; type?: string }> = [];
    for (const item of items) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) {
          const ext = f.type.split("/")[1]?.split(";")[0] || "bin";
          const name = f.name && f.name !== "image.png" ? f.name : `captura-${Date.now()}.${ext}`;
          fileBlobs.push({ blob: f, name, type: f.type });
        }
      }
    }
    if (fileBlobs.length > 0) {
      e.preventDefault();
      queueFiles(fileBlobs);
    }
  };

  const toggleAudioRecording = async () => {
    if (isRecordingAudio) {
      if (audioTimerRef.current) {
        clearInterval(audioTimerRef.current);
        audioTimerRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      setIsRecordingAudio(false);
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Tu navegador no soporta grabación de nota de voz.");
      return;
    }
    if (pendingAttachments.length >= MAX_COMMENT_ATTACHMENTS) {
      setError(`Máximo ${MAX_COMMENT_ATTACHMENTS} adjuntos por comentario.`);
      return;
    }

    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) =>
        MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || preferredMime || "audio/webm";
        const ext = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : "webm";
        const blob = new Blob(audioChunksRef.current, { type: mime });
        if (blob.size > 0) {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          queueFiles([{ blob, name: `nota-voz-${stamp}.${ext}`, type: mime }]);
        }
        setRecordingSeconds(0);
      };
      recorderRef.current = recorder;
      setRecordingSeconds(0);
      setIsRecordingAudio(true);
      recorder.start(250);
      audioTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError("No se pudo acceder al micrófono. Revisa los permisos del navegador.");
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if ((!trimmed && pendingAttachments.length === 0) || sending || !validPageId) return;
    setSending(true);
    setError("");
    setNotice("");
    setUploadProgress("");
    try {
      const uploadedAttachments: Array<{ fileUploadId: string; notionReceipt?: string; filename: string }> = [];
      for (let i = 0; i < pendingAttachments.length; i++) {
        const item = pendingAttachments[i];
        const uploaded = await uploadFileDirectToNotion(item.file, item.filename, item.contentType, {
          onProgress: ({ label }) => setUploadProgress(label),
        });
        uploadedAttachments.push({
          fileUploadId: uploaded.fileUploadId,
          notionReceipt: uploaded.notionReceipt,
          filename: uploaded.filename,
        });
      }

      setUploadProgress(uploadedAttachments.length ? "Publicando comentario en Notion…" : "");
      const data = await readApiJson(
        await fetch("/api/notion-comments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pageId: cleanId,
            discussionId: replyDiscussionId || undefined,
            text: trimmed,
            attachments: uploadedAttachments,
            pageTitle,
            pageUrl: pageUrl || `https://www.notion.so/${cleanId}`,
          }),
        })
      );

      for (const att of pendingAttachments) {
        if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
      }
      setPendingAttachments([]);
      setDraft("");
      setReplyDiscussionId(null);
      setMentionQuery(null);
      setShowMentionBar(false);
      setUploadProgress("");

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
      setUploadProgress("");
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
                Sin debates en esta página todavía. Escribe, pega una captura, graba audio o adjunta video/archivo y usa <span className="font-mono text-cyan-400">@nombre</span>.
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
                      const atts = Array.isArray(comment.attachments) ? comment.attachments : [];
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
                          {comment.text && (
                            <p className="text-[11.5px] leading-relaxed text-slate-200 whitespace-pre-wrap break-words select-text pl-6">
                              {renderCommentWithMentions(comment.text)}
                            </p>
                          )}
                          {atts.length > 0 && (
                            <div className="pl-6 mt-1.5 flex flex-wrap gap-2">
                              {atts.map((att, aIdx) => {
                                if (att.category === "image") {
                                  return (
                                    <button
                                      key={aIdx}
                                      type="button"
                                      onClick={() =>
                                        setMediaViewer({ url: att.url, title: att.name, kind: "image" })
                                      }
                                      className="group relative rounded-lg overflow-hidden border border-slate-700/80 bg-[#0A1019] hover:border-cyan-400/80 cursor-pointer"
                                      title={`Ver ${att.name}`}
                                    >
                                      <img
                                        src={att.url}
                                        alt={att.name}
                                        className="max-h-32 max-w-[200px] object-cover"
                                      />
                                      <span className="absolute bottom-1 right-1 rounded bg-black/70 p-0.5 text-cyan-300 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Maximize2 className="w-3 h-3" />
                                      </span>
                                    </button>
                                  );
                                }
                                if (att.category === "audio") {
                                  return (
                                    <div
                                      key={aIdx}
                                      className="rounded-lg border border-cyan-800/60 bg-[#0A131F] px-2.5 py-1.5 flex flex-col gap-1 max-w-[280px]"
                                    >
                                      <span className="text-[10px] text-cyan-300 flex items-center gap-1 truncate">
                                        <Music className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{att.name}</span>
                                      </span>
                                      <audio controls preload="metadata" src={att.url} className="h-7 w-56" />
                                    </div>
                                  );
                                }
                                if (att.category === "video") {
                                  return (
                                    <div
                                      key={aIdx}
                                      className="rounded-lg border border-slate-700/80 bg-[#0A1019] p-1.5 space-y-1 max-w-[260px]"
                                    >
                                      <video
                                        controls
                                        preload="metadata"
                                        src={att.url}
                                        className="max-h-36 w-full rounded bg-black"
                                      />
                                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                                        <span className="truncate flex items-center gap-1">
                                          <Film className="w-3 h-3 text-cyan-400 shrink-0" />
                                          <span className="truncate">{att.name}</span>
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setMediaViewer({ url: att.url, title: att.name, kind: "video" })
                                          }
                                          className="text-cyan-300 hover:underline shrink-0 cursor-pointer"
                                        >
                                          Ampliar
                                        </button>
                                      </div>
                                    </div>
                                  );
                                }
                                return (
                                  <button
                                    key={aIdx}
                                    type="button"
                                    onClick={() =>
                                      setMediaViewer({
                                        url: att.url,
                                        title: att.name,
                                        kind: att.category === "pdf" ? "pdf" : "file",
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#121D2E] hover:border-cyan-400/70 px-2.5 py-1.5 text-[11px] text-slate-200 cursor-pointer transition-colors"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                    <span className="truncate max-w-[180px]">{att.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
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
          {uploadProgress && (
            <div className="flex items-center gap-2 rounded border border-cyan-800/60 bg-cyan-950/40 px-2.5 py-1 text-[11px] text-cyan-200">
              <Loader2 className="w-3 h-3 animate-spin text-cyan-400 shrink-0" />
              <span className="truncate">{uploadProgress}</span>
            </div>
          )}

          {/* Compositor */}
          <form onSubmit={handleSend} className="space-y-1.5 shrink-0 relative">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip"
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files || []).map((f) => ({
                  blob: f,
                  name: f.name,
                  type: f.type,
                }));
                queueFiles(list);
                e.currentTarget.value = "";
              }}
            />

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

            {/* Adjuntos pendientes por enviar */}
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-cyan-800/50 bg-[#0D1724] p-1.5">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 rounded border border-slate-700/80 bg-[#142031] px-2 py-1 text-[10.5px] text-slate-200 max-w-[230px]"
                  >
                    {att.previewUrl ? (
                      <img src={att.previewUrl} alt={att.filename} className="w-5 h-5 rounded object-cover shrink-0" />
                    ) : att.kind === "video" ? (
                      <Film className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    ) : att.kind === "audio" ? (
                      <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : att.kind === "image" ? (
                      <ImageIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    )}
                    <span className="truncate">{att.filename}</span>
                    <span className="text-[9.5px] text-slate-400 font-mono shrink-0">
                      {formatBytesShort(att.file.size)}
                    </span>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => removePendingAttachment(att.id)}
                      className="text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                      title="Quitar adjunto"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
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
              <button
                type="button"
                disabled={sending || pendingAttachments.length >= MAX_COMMENT_ATTACHMENTS}
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 rounded-lg border border-[#26354A] bg-[#121C2A] p-2 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/60 disabled:opacity-40 cursor-pointer transition-colors"
                title="Adjuntar imagen, video, audio o archivo (máx. 3 por comentario, hasta 128 MB)"
                aria-label="Adjuntar archivo"
              >
                <Paperclip className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={sending || (!isRecordingAudio && pendingAttachments.length >= MAX_COMMENT_ATTACHMENTS)}
                onClick={() => void toggleAudioRecording()}
                className={`shrink-0 rounded-lg border p-2 cursor-pointer transition-colors flex items-center gap-1 ${
                  isRecordingAudio
                    ? "bg-rose-950/90 border-rose-500 text-rose-200 animate-pulse"
                    : "bg-[#121C2A] border-[#26354A] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/60 disabled:opacity-40"
                }`}
                title={isRecordingAudio ? "Detener grabación de nota de voz" : "Grabar nota de voz para el debate"}
                aria-label={isRecordingAudio ? "Detener nota de voz" : "Grabar nota de voz"}
              >
                {isRecordingAudio ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    <span className="text-[10px] font-mono">{recordingSeconds}s</span>
                  </>
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
              </button>
              <textarea
                ref={inputRef}
                rows={compact ? 1 : 2}
                disabled={sending}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                maxLength={1800}
                placeholder={
                  replyDiscussionId
                    ? "Responder… (pega imagen, adjunta video/audio o usa @nombre)"
                    : "Comentar en Debates… (pega imagen, adjunta video/audio o usa @nombre)"
                }
                className="min-w-0 flex-1 resize-none rounded-lg border border-[#26354A] bg-[#121C2A] px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || (!draft.trim() && pendingAttachments.length === 0)}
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

      {mediaViewer && (
        <MediaViewerModal
          url={mediaViewer.url}
          title={mediaViewer.title}
          kind={mediaViewer.kind}
          onClose={() => setMediaViewer(null)}
          onRefreshUrl={() => loadComments()}
        />
      )}
    </section>
  );
}
