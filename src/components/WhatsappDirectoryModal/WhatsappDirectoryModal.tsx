"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Search,
  ExternalLink,
  Copy,
  Check,
  Plus,
  RotateCw,
  X,
  Globe,
  Users,
  Link as LinkIcon,
  Trash2,
  Edit2,
  Download,
  Upload,
  AlertCircle,
  Sparkles,
  ClipboardPaste,
  HelpCircle,
  BookOpen,
  ChevronDown,
  WifiOff,
  Pin,
} from "lucide-react";
import {
  WhatsappGroupItem,
  getLocalWhatsappGroups,
  saveLocalWhatsappGroups,
  fetchRemoteWhatsappGroupsDetailed,
  persistWhatsappGroupsDetailed,
  detectGroupDomain,
  cleanInviteUrl,
  mergeWhatsappGroups,
  findPersonRapidosGroup,
  getRapidosGroupPins,
  setRapidosGroupPin,
  buildWhatsappSearchQuery,
  openWhatsappGroupFromAnfeta,
} from "@/lib/whatsappDirectory";
import {
  normalizePerson,
  PERSON_METADATA,
  getPersonInitials,
  getPersonColor,
} from "@/services/identityNormalizer";
import { playCopyChime } from "@/services/windowsIntegration";
import { WhatsAppIcon } from "./WhatsAppIcon";
import { HelpGuideBanner } from "@/components/HelpGuideLink";

export { WhatsAppIcon };

export const SYNC_EXTRACTOR_SCRIPT = `(async()=>{
  try {
    const openReq = indexedDB.open('model-storage');
    openReq.onerror = () => alert('No se pudo abrir el almacenamiento de WhatsApp Web.');
    openReq.onsuccess = async () => {
      const db = openReq.result;
      const metadataMap = new Map();
      const messageLinksMap = new Map();

      const findInviteLink = (val) => {
        if (!val) return undefined;
        try {
          const text = typeof val === 'object' ? JSON.stringify(val) : String(val);
          const match = text.match(/https:\\/\\/chat\\.whatsapp\\.com\\/[a-zA-Z0-9_-]+/i);
          return match ? match[0] : undefined;
        } catch { return undefined; }
      };

      // 1. Escanear mensajes en busca de enlaces compartidos en el chat
      if (db.objectStoreNames.contains('message')) {
        try {
          const msgTx = db.transaction('message', 'readonly');
          const msgStore = msgTx.objectStore('message');
          const msgReq = msgStore.getAll();
          await new Promise((res) => {
            msgReq.onsuccess = () => {
              for (const m of msgReq.result || []) {
                const rawRemote = m.id?.remote || m.chatId || m.to || m.from;
                const remote = String(rawRemote?._serialized || (typeof rawRemote === 'string' ? rawRemote : '')).trim();
                if (!remote.includes('@g.us')) continue;
                const link = findInviteLink(m.body) || findInviteLink(m.caption) || findInviteLink(m.text) || findInviteLink(m.quotedMsg);
                if (link && !messageLinksMap.has(remote)) {
                  messageLinksMap.set(remote, link);
                }
              }
              res();
            };
            msgReq.onerror = () => res();
          });
        } catch {}
      }

      // 2. Leer metadatos de grupos
      if (db.objectStoreNames.contains('group-metadata')) {
        try {
          const metaTx = db.transaction('group-metadata', 'readonly');
          const metaStore = metaTx.objectStore('group-metadata');
          const metaReq = metaStore.getAll();
          await new Promise((res) => {
            metaReq.onsuccess = () => {
              for (const m of metaReq.result || []) {
                if (m && m.id) {
                  const mid = String(m.id?._serialized || (typeof m.id === 'string' ? m.id : '')).trim();
                  if (mid) metadataMap.set(mid, m);
                }
              }
              res();
            };
            metaReq.onerror = () => res();
          });
        } catch {}
      }

      // 3. Cruzar datos de chats y metadatos (incluyendo grupos no hidratados en chat)
      try {
        const tx = db.transaction('chat', 'readonly');
        const store = tx.objectStore('chat');
        const chatReq = store.getAll();
        chatReq.onsuccess = async () => {
          const rows = chatReq.result || [];
          const groups = [];
          const seenIds = new Set();

          const resolveInviteUrl = (id, rawId, c, meta) => {
            let inviteUrl = undefined;
            const rawCode = meta?.inviteCode || meta?.groupMetadata?.inviteCode || meta?.invite || c?.inviteCode;
            if (rawCode && typeof rawCode === 'string') {
              inviteUrl = 'https://chat.whatsapp.com/' + rawCode.replace(/^https:\\/\\/chat\\.whatsapp\\.com\\//i, '');
            }
            if (!inviteUrl) {
              inviteUrl = findInviteLink(meta?.desc) || findInviteLink(meta?.description) || findInviteLink(c?.desc);
            }
            if (!inviteUrl) {
              inviteUrl = messageLinksMap.get(id) || messageLinksMap.get(rawId?._serialized);
            }
            if (!inviteUrl && meta) {
              inviteUrl = findInviteLink(meta);
            }
            return inviteUrl;
          };

          for (const c of rows) {
            const rawId = c.id;
            const id = String(rawId?._serialized || (typeof rawId === 'string' ? rawId : '')).trim();
            const isGroup = c.isGroup === true || id.endsWith('@g.us') || id.includes('@g.us');
            if (!isGroup) continue;

            const bareId = id.replace(/@g\\.us$/i, '');
            const meta =
              metadataMap.get(id) ||
              metadataMap.get(rawId?._serialized) ||
              metadataMap.get(rawId?.user) ||
              metadataMap.get(bareId);

            const name = String(
              c.formattedTitle ||
              c.name ||
              c.subject ||
              c.contact?.name ||
              c.contact?.formattedName ||
              meta?.subject ||
              meta?.name ||
              ''
            ).trim();
            if (!name) continue;

            const finalId = id || ('group_' + Math.random().toString(36).slice(2, 8) + '@g.us');
            if (seenIds.has(finalId)) continue;
            seenIds.add(finalId);

            groups.push({
              id: finalId,
              name,
              inviteUrl: resolveInviteUrl(id, rawId, c, meta),
              participantsCount: Array.isArray(meta?.participants) ? meta.participants.length : undefined,
              unreadCount: typeof c.unreadCount === 'number' ? c.unreadCount : 0,
              lastSynced: new Date().toISOString()
            });
          }

          // 4. Agregar grupos presentes en group-metadata que no hayan aparecido en chat
          for (const [mid, meta] of metadataMap.entries()) {
            if (!mid || !mid.includes('@g.us') || seenIds.has(mid)) continue;
            const name = String(meta?.subject || meta?.name || '').trim();
            if (!name) continue;
            seenIds.add(mid);
            groups.push({
              id: mid,
              name,
              inviteUrl: resolveInviteUrl(mid, meta?.id, null, meta),
              participantsCount: Array.isArray(meta?.participants) ? meta.participants.length : undefined,
              unreadCount: 0,
              lastSynced: new Date().toISOString()
            });
          }

          const withLinks = groups.filter(g => g.inviteUrl).length;
          const dataStr = JSON.stringify({ groups, total: groups.length }, null, 2);

          // 1. Descarga automática de respaldo
          try {
            const blob = new Blob([dataStr], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'anfeta-whatsapp-grupos.json';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => a.remove(), 1000);
          } catch {}

          // 2. Tarjeta flotante visible en WhatsApp Web
          const oldBox = document.getElementById('anfeta-sync-overlay');
          if (oldBox) oldBox.remove();
          const overlay = document.createElement('div');
          overlay.id = 'anfeta-sync-overlay';
          overlay.style.cssText = 'position:fixed;top:24px;right:24px;z-index:999999;background:#111B21;border:2px solid #00A884;border-radius:12px;padding:16px;width:320px;box-shadow:0 12px 32px rgba(0,0,0,0.65);font-family:system-ui,-apple-system,sans-serif;color:#E9EDEF;';
          overlay.innerHTML =
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
            '<b style="color:#00A884;font-size:15px;">✅ ¡' + groups.length + ' grupos extraídos!</b>' +
            '<button id="anfeta-close-ov" style="background:transparent;border:none;color:#8696A0;cursor:pointer;font-size:18px;line-height:1;">✕</button>' +
            '</div>' +
            '<p style="margin:0 0 12px 0;font-size:12px;color:#AEBAC1;line-height:1.4;">' +
            'Se detectaron <b>' + withLinks + ' grupos con enlace directo</b>.<br>' +
            'Se descargó <b>anfeta-whatsapp-grupos.json</b> automáticamente.' +
            '</p>' +
            '<button id="anfeta-copy-btn" style="width:100%;padding:10px;background:#00A884;color:#111B21;border:none;border-radius:8px;font-weight:bold;cursor:pointer;font-size:13px;margin-bottom:8px;">' +
            '📋 Copiar datos al portapapeles' +
            '</button>';
          document.body.appendChild(overlay);

          document.getElementById('anfeta-close-ov').onclick = () => overlay.remove();
          document.getElementById('anfeta-copy-btn').onclick = async () => {
            try {
              await navigator.clipboard.writeText(dataStr);
            } catch {
              const ta = document.createElement('textarea');
              ta.value = dataStr;
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
            }
            const btn = document.getElementById('anfeta-copy-btn');
            if (btn) btn.textContent = '✓ ¡Copiado con éxito!';
            alert('✅ ¡Copiado al portapapeles!\\n\\nAhora ve a ANFETA y pulsa "Pegar Portapapeles" (o sube el archivo descargado).');
          };

          alert('✅ ¡' + groups.length + ' grupos extraídos (' + withLinks + ' con enlace directo)!\\n\\n1. Se descargó el archivo "anfeta-whatsapp-grupos.json".\\n2. Da clic en "Copiar datos al portapapeles" en la tarjeta verde de tu pantalla.\\n3. Ve a ANFETA y pulsa "Pegar Portapapeles" o "Importar JSON".');
        };
      } catch (e) {
        alert('Error leyendo chats: ' + e.message);
      }
    };
  } catch (e) {
    alert('Error al extraer grupos: ' + e.message);
  }
})();`;

const TEAM_MEMBERS = [
  "Neftali",
  "Karla",
  "Isaias",
  "Andrade",
  "Brian",
  "Genaro",
  "John",
  "Sotelo",
  "Acalli",
  "Edwin",
  "Oscar",
];

interface WhatsappDirectoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  currentUser?: string;
  /** Optional teammate name when opened from a Calendar column header to pin/inspect their "Los Rápidos" group */
  pinForPerson?: string;
}

export function WhatsappDirectoryModal({
  isOpen,
  onClose,
  initialQuery = "",
  currentUser,
  pinForPerson,
}: WhatsappDirectoryModalProps) {
  const normalizedCurrent = useMemo(() => normalizePerson(currentUser || "Neftali"), [currentUser]);
  const [selectedUser, setSelectedUser] = useState<string>(normalizedCurrent);
  const [viewMode, setViewMode] = useState<"user" | "all">("all");
  const [userSelectorOpen, setUserSelectorOpen] = useState(false);

  const [groups, setGroups] = useState<WhatsappGroupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );
  const [syncError, setSyncError] = useState<{
    message: string;
    offline?: boolean;
    status?: number;
  } | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [rapidosPins, setRapidosPins] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [filterType, setFilterType] = useState<"all" | "with_link" | "without_link">("all");
  const [visibleLimit, setVisibleLimit] = useState<number>(80);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const lastSelectedIdxRef = useRef<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editLinkValue, setEditLinkValue] = useState("");
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupLink, setNewGroupLink] = useState("");
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [showManualPaste, setShowManualPaste] = useState(false);
  const [manualPasteText, setManualPasteText] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const userSelectorRef = useRef<HTMLDivElement>(null);

  const loadDirectory = useCallback(
    async (opts?: { showFeedback?: boolean }) => {
      const targetUser = viewMode === "all" ? undefined : selectedUser;
      const local = getLocalWhatsappGroups(targetUser);
      if (local.length > 0) {
        setGroups(local);
      }

      if (opts?.showFeedback) {
        setSyncing(true);
      } else {
        setLoading(true);
      }
      setSyncError(null);
      setSyncWarning(null);

      const res = await fetchRemoteWhatsappGroupsDetailed(targetUser, {
        all: viewMode === "all",
      });

      setGroups(res.groups);
      setLoading(false);
      setSyncing(false);

      if (!res.ok) {
        setSyncError({
          message: res.error || "No se pudo sincronizar con ANFETA.",
          offline: res.offline,
          status: res.status,
        });
      } else {
        if (res.error) setSyncWarning(res.error);
        if (opts?.showFeedback) {
          playCopyChime?.();
          setStatusMessage(
            `Sincronización verificada: ${res.groups.length} grupos (${
              viewMode === "all" ? "Todo el equipo" : selectedUser
            }). Sin duplicados.`
          );
          setTimeout(() => setStatusMessage(null), 4000);
        }
      }
    },
    [viewMode, selectedUser]
  );

  // Track live browser online/offline connection status
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      setIsOnline(true);
      setSyncError((prev) => (prev?.offline ? null : prev));
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncError({
        message: "Conexión perdida. Sin acceso a internet o al servidor de ANFETA.",
        offline: true,
      });
    };
    setIsOnline(navigator.onLine !== false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Listen for live sync events sent from the ANFETA Chrome extension bridge
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const handleBridgeMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "ANFETA_WHATSAPP_GROUPS_SYNCED") {
        void loadDirectory({ showFeedback: true });
      }
    };
    window.addEventListener("message", handleBridgeMessage);
    return () => window.removeEventListener("message", handleBridgeMessage);
  }, [isOpen, loadDirectory]);

  // Sync selected user and pins when modal opens
  useEffect(() => {
    if (isOpen) {
      setSelectedUser(normalizedCurrent);
      setRapidosPins(getRapidosGroupPins());
      if (pinForPerson) {
        setViewMode("all");
      }
    }
  }, [isOpen, normalizedCurrent, pinForPerson]);

  // Click outside to close user selector
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (userSelectorRef.current && !userSelectorRef.current.contains(e.target as Node)) {
        setUserSelectorOpen(false);
      }
    };
    if (userSelectorOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
      return () => document.removeEventListener("mousedown", handleOutsideClick);
    }
  }, [userSelectorOpen]);

  // Load groups on open or user/view change
  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery(initialQuery);
    void loadDirectory();
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  }, [isOpen, initialQuery, loadDirectory]);

  // Handle ESC key to close and Ctrl+V to paste clipboard
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === "Escape") {
        if (showHelpModal) {
          setShowHelpModal(false);
        } else if (showManualPaste) {
          setShowManualPaste(false);
        } else if (editingGroupId) {
          setEditingGroupId(null);
        } else if (isAddingNew) {
          setIsAddingNew(false);
        } else if (userSelectorOpen) {
          setUserSelectorOpen(false);
        } else {
          onClose();
        }
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
        e.preventDefault();
        handlePasteClipboard();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editingGroupId, isAddingNew, showHelpModal, showManualPaste, userSelectorOpen, groups, onClose]);

  // Filtered and sorted groups
  const filteredGroups = useMemo(() => {
    let result = groups;
    const q = searchQuery.trim().toLowerCase();

    if (filterType === "with_link") {
      result = result.filter((g) => Boolean(g.inviteUrl));
    } else if (filterType === "without_link") {
      result = result.filter((g) => !g.inviteUrl);
    }

    if (q) {
      result = result.filter((g) => {
        const nameMatch = g.name.toLowerCase().includes(q);
        const domainMatch = (g.domain || "").toLowerCase().includes(q);
        const linkMatch = (g.inviteUrl || "").toLowerCase().includes(q);
        const ownerMatch = (g.owner || "").toLowerCase().includes(q);
        return nameMatch || domainMatch || linkMatch || ownerMatch;
      });
    }

    return result;
  }, [groups, searchQuery, filterType]);

  // Reset pagination window and confirm prompt whenever search/filter/view changes
  useEffect(() => {
    setVisibleLimit(80);
    setBulkDeleteConfirm(false);
  }, [searchQuery, filterType, viewMode, selectedUser, isOpen]);

  // Prune selected IDs that are no longer in groups
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(groups.map((g) => g.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [groups]);

  // Clear selection when switching modal open state or user/view mode
  useEffect(() => {
    setSelectedIds(new Set());
    setBulkDeleteConfirm(false);
    lastSelectedIdxRef.current = null;
  }, [isOpen, viewMode, selectedUser]);

  const visibleGroups = useMemo(
    () => filteredGroups.slice(0, visibleLimit),
    [filteredGroups, visibleLimit]
  );
  const remainingGroupsCount = Math.max(0, filteredGroups.length - visibleGroups.length);

  const handleCopyLink = (group: WhatsappGroupItem) => {
    const url = group.inviteUrl || `https://web.whatsapp.com/`;
    navigator.clipboard.writeText(url);
    playCopyChime?.();
    setCopiedId(group.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenGroup = (group: WhatsappGroupItem) => {
    openWhatsappGroupFromAnfeta(group, {
      onCopied: () => playCopyChime?.(),
      onStatus: (msg) => {
        setStatusMessage(msg);
        setTimeout(() => setStatusMessage(null), 5000);
      },
    });
  };

  const applyPersistFeedback = (
    res: { ok: boolean; error?: string; warning?: string; offline?: boolean; status?: number },
    successText: string
  ) => {
    if (!res.ok) {
      setSyncError({
        message: res.error || "No se pudo guardar en el servidor de ANFETA.",
        offline: res.offline,
        status: res.status,
      });
      setStatusMessage(null);
      return;
    }
    setSyncError(null);
    setSyncWarning(res.warning || null);
    setStatusMessage(successText);
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleSaveInviteUrl = async (groupId: string) => {
    const trimmed = editLinkValue.trim();
    const valid = cleanInviteUrl(trimmed);
    if (trimmed && !valid) {
      setSyncError({
        message: "El enlace debe ser una invitación válida de WhatsApp (https://chat.whatsapp.com/...).",
      });
      return;
    }
    const targetUser = viewMode === "all" ? normalizedCurrent : selectedUser;
    const updated = groups.map((g) => {
      if (g.id === groupId) {
        return {
          ...g,
          inviteUrl: valid || undefined,
          owner: g.owner || targetUser,
        };
      }
      return g;
    });
    setGroups(updated);
    setEditingGroupId(null);
    setEditLinkValue("");
    const targetItem = updated.find((g) => g.id === groupId);
    const localForTarget = getLocalWhatsappGroups(targetUser);
    const mergedForTarget = targetItem
      ? mergeWhatsappGroups(localForTarget, [targetItem], targetUser).groups
      : updated;
    saveLocalWhatsappGroups(updated, viewMode === "all" ? undefined : targetUser);
    const res = await persistWhatsappGroupsDetailed(mergedForTarget, targetUser);
    applyPersistFeedback(res, `Enlace actualizado y sincronizado para ${targetUser}.`);
  };

  const handleCreateNewGroup = async () => {
    if (!newGroupName.trim()) return;
    const trimmedLink = newGroupLink.trim();
    const validLink = cleanInviteUrl(trimmedLink);
    if (trimmedLink && !validLink) {
      setSyncError({
        message: "El enlace debe iniciar con https://chat.whatsapp.com/...",
      });
      return;
    }
    const detected = detectGroupDomain(newGroupName);
    const targetUser = viewMode === "all" ? normalizedCurrent : selectedUser;

    const newItem: WhatsappGroupItem = {
      id: `manual_${Date.now()}`,
      name: newGroupName.trim(),
      domain: detected,
      inviteUrl: validLink || undefined,
      owner: targetUser,
      lastSynced: new Date().toISOString(),
    };

    const merged = mergeWhatsappGroups(groups, [newItem], targetUser, {
      unifyByGroupId: viewMode === "all",
    });
    setGroups(merged.groups);
    setIsAddingNew(false);
    setNewGroupName("");
    setNewGroupLink("");
    saveLocalWhatsappGroups(merged.groups, viewMode === "all" ? undefined : targetUser);
    const res = await persistWhatsappGroupsDetailed([newItem], targetUser);
    applyPersistFeedback(
      res,
      merged.addedCount > 0
        ? `Grupo agregado y sincronizado en el catálogo de ${targetUser}.`
        : `Grupo existente actualizado (sin duplicar) en el catálogo de ${targetUser}.`
    );
  };

  const handleDeleteGroup = async (groupId: string) => {
    const targetUser = viewMode === "all" ? normalizedCurrent : selectedUser;
    const updated = groups.filter((g) => g.id !== groupId);
    setGroups(updated);
    setSelectedIds((prev) => {
      if (!prev.has(groupId)) return prev;
      const next = new Set(prev);
      next.delete(groupId);
      return next;
    });
    saveLocalWhatsappGroups(updated, viewMode === "all" ? undefined : targetUser);
    const res = await persistWhatsappGroupsDetailed([], targetUser, {
      removeGroupIds: [groupId],
      removeAllOwners: viewMode === "all",
      skipLocalSave: true,
    });
    applyPersistFeedback(res, "Grupo eliminado del directorio.");
  };

  const toggleSelectGroup = (groupId: string, index: number, shiftKey: boolean) => {
    setBulkDeleteConfirm(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdxRef.current !== null) {
        const start = Math.min(lastSelectedIdxRef.current, index);
        const end = Math.max(lastSelectedIdxRef.current, index);
        const shouldSelect = !prev.has(groupId);
        for (let i = start; i <= end; i++) {
          const item = visibleGroups[i];
          if (!item) continue;
          if (shouldSelect) next.add(item.id);
          else next.delete(item.id);
        }
      } else {
        if (next.has(groupId)) next.delete(groupId);
        else next.add(groupId);
      }
      return next;
    });
    lastSelectedIdxRef.current = index;
  };

  const selectAllVisible = () => {
    setBulkDeleteConfirm(false);
    setSelectedIds(new Set(visibleGroups.map((g) => g.id)));
  };

  const selectAllFiltered = () => {
    setBulkDeleteConfirm(false);
    setSelectedIds(new Set(filteredGroups.map((g) => g.id)));
  };

  const selectAllWithoutLink = () => {
    setBulkDeleteConfirm(false);
    setSelectedIds(new Set(filteredGroups.filter((g) => !g.inviteUrl).map((g) => g.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setBulkDeleteConfirm(false);
    lastSelectedIdxRef.current = null;
  };

  const handleBulkDeleteSelected = async () => {
    const idsToRemove = Array.from(selectedIds);
    if (idsToRemove.length === 0) return;
    setBulkDeleting(true);
    const removeSet = new Set(idsToRemove);
    const targetUser = viewMode === "all" ? normalizedCurrent : selectedUser;
    const updated = groups.filter((g) => !removeSet.has(g.id));
    setGroups(updated);
    setSelectedIds(new Set());
    setBulkDeleteConfirm(false);
    lastSelectedIdxRef.current = null;
    saveLocalWhatsappGroups(updated, viewMode === "all" ? undefined : targetUser);

    const res = await persistWhatsappGroupsDetailed([], targetUser, {
      removeGroupIds: idsToRemove,
      removeAllOwners: viewMode === "all",
      skipLocalSave: true,
    });
    setBulkDeleting(false);
    if (res.ok) playCopyChime?.();
    applyPersistFeedback(
      res,
      `${idsToRemove.length} ${idsToRemove.length === 1 ? "grupo eliminado" : "grupos eliminados"} del directorio.`
    );
  };

  const handleCopyGroupToMyDirectory = async (group: WhatsappGroupItem) => {
    const myGroups = getLocalWhatsappGroups(normalizedCurrent);
    const merged = mergeWhatsappGroups(
      myGroups,
      [{ ...group, owner: normalizedCurrent }],
      normalizedCurrent
    );
    saveLocalWhatsappGroups(merged.groups, normalizedCurrent);
    const res = await persistWhatsappGroupsDetailed(merged.groups, normalizedCurrent);
    if (res.ok) playCopyChime?.();
    applyPersistFeedback(
      res,
      `Grupo "${group.name}" guardado en tu catálogo (${normalizedCurrent}).`
    );
  };

  const handlePinRapidosGroup = (person: string, group: WhatsappGroupItem) => {
    const canonical = normalizePerson(person);
    const isAlreadyPinned = rapidosPins[canonical] === group.id;
    const nextPins = setRapidosGroupPin(canonical, isAlreadyPinned ? null : group.id);
    setRapidosPins(nextPins);
    playCopyChime?.();
    setStatusMessage(
      isAlreadyPinned
        ? `Se quitó el grupo fijado de Los Rápidos para ${canonical} (vuelve a detección automática).`
        : `"${group.name}" fijado como grupo Los Rápidos en el encabezado de ${canonical}.`
    );
    setTimeout(() => setStatusMessage(null), 4000);
  };

  const handleExportJson = () => {
    const targetUser = viewMode === "all" ? "equipo" : selectedUser.toLowerCase();
    const blob = new Blob(
      [JSON.stringify({ owner: selectedUser, groups, exportedAt: new Date().toISOString() }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `anfeta-whatsapp-${targetUser}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const syncIncomingGroups = async (incoming: WhatsappGroupItem[]) => {
    const targetUser = viewMode === "all" ? normalizedCurrent : selectedUser;
    const currentDisplay = viewMode === "all" ? groups : getLocalWhatsappGroups(targetUser);
    const result = mergeWhatsappGroups(currentDisplay, incoming, targetUser, {
      unifyByGroupId: viewMode === "all",
    });

    setGroups(result.groups);
    saveLocalWhatsappGroups(result.groups, viewMode === "all" ? undefined : targetUser);
    setSyncing(true);
    const res = await persistWhatsappGroupsDetailed(incoming, targetUser);
    setSyncing(false);

    const added = res.addedCount ?? result.addedCount;
    const updated = res.updatedCount ?? result.updatedCount;
    const unchanged = res.unchangedCount ?? result.unchangedCount;
    const parts: string[] = [];
    if (added > 0) parts.push(`${added} nuevos`);
    if (updated > 0) parts.push(`${updated} actualizados`);
    if (unchanged > 0) parts.push(`${unchanged} sin cambios`);
    const detail = parts.length > 0 ? parts.join(", ") : "sin novedades";

    if (res.ok) {
      playCopyChime?.();
      if (viewMode === "all") {
        // Refresh unified view cleanly so cross-user links stay consolidated
        const refreshed = await fetchRemoteWhatsappGroupsDetailed(undefined, { all: true });
        if (refreshed.ok) setGroups(refreshed.groups);
      } else if (Array.isArray(res.groups)) {
        setGroups(res.groups);
        saveLocalWhatsappGroups(res.groups, targetUser);
      }
    }

    applyPersistFeedback(
      res,
      `¡Sincronizado para ${targetUser}! (${detail}). Total: ${result.groups.length} grupos (sin duplicados).`
    );
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = evt.target?.result as string;
        const parsed = JSON.parse(text);
        const incoming = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.groups)
          ? parsed.groups
          : [];
        if (incoming.length === 0) {
          setSyncError({
            message: "El archivo JSON no contiene ningún grupo válido en la lista 'groups'.",
          });
          return;
        }
        await syncIncomingGroups(incoming);
      } catch {
        setSyncError({
          message:
            "El archivo seleccionado no tiene un formato JSON válido. Genera uno nuevo desde WhatsApp Web.",
        });
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handlePasteClipboard = async (pastedText?: string) => {
    let text = pastedText;
    if (!text) {
      if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.readText) {
        try {
          text = await navigator.clipboard.readText();
        } catch {
          setShowManualPaste(true);
          return;
        }
      } else {
        setShowManualPaste(true);
        return;
      }
    }

    if (!text || !text.trim()) {
      setShowManualPaste(true);
      return;
    }

    try {
      const parsed = JSON.parse(text);
      const incoming = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.groups)
        ? parsed.groups
        : [];
      if (incoming.length === 0) {
        setSyncError({
          message: "El texto pegado no contiene grupos válidos. Copia nuevamente desde WhatsApp Web.",
        });
        setShowManualPaste(true);
        return;
      }

      setShowManualPaste(false);
      setManualPasteText("");
      await syncIncomingGroups(incoming);
    } catch {
      if (pastedText) {
        setSyncError({
          message: "El texto pegado no es un JSON válido. Asegúrate de copiar todo el bloque de grupos.",
        });
      }
      setShowManualPaste(true);
    }
  };

  const copySyncScript = () => {
    navigator.clipboard.writeText(SYNC_EXTRACTOR_SCRIPT.trim());
    playCopyChime?.();
    setScriptCopied(true);
    setTimeout(() => setScriptCopied(false), 3500);
    setStatusMessage("¡Script copiado al portapapeles! Abre WhatsApp Web y presiona F12.");
    setTimeout(() => setStatusMessage(null), 4000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="relative flex flex-col w-full max-w-4xl h-[88vh] max-h-[820px] bg-[#0B0F17] border border-[#202E42] rounded-xl shadow-2xl overflow-hidden text-slate-200">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#0F1622] border-b border-[#1E293B] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 flex items-center justify-center shrink-0 shadow-[0_0_12px_rgba(37,211,102,0.25)]">
              <WhatsAppIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white tracking-wide truncate">
                  Grupos de WhatsApp de Proyectos
                </h2>

                {/* Multi-user Persona Selector */}
                <div className="relative inline-block text-left" ref={userSelectorRef}>
                  <button
                    type="button"
                    onClick={() => setUserSelectorOpen(!userSelectorOpen)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer shadow-sm hover:brightness-110"
                    style={{
                      backgroundColor: viewMode === "all" ? "rgba(56, 189, 248, 0.15)" : `${getPersonColor(selectedUser)}20`,
                      borderColor: viewMode === "all" ? "rgba(56, 189, 248, 0.6)" : `${getPersonColor(selectedUser)}60`,
                      color: viewMode === "all" ? "#7DD3FC" : getPersonColor(selectedUser),
                    }}
                    title="Cambiar usuario o ver catálogo de otro compañero"
                  >
                    <span
                      className="w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center text-slate-950 shrink-0"
                      style={{ backgroundColor: viewMode === "all" ? "#38BDF8" : getPersonColor(selectedUser) }}
                    >
                      {viewMode === "all" ? "★" : getPersonInitials(selectedUser)}
                    </span>
                    <span>{viewMode === "all" ? "Todo el equipo" : selectedUser}</span>
                    {selectedUser === normalizedCurrent && viewMode !== "all" && (
                      <span className="text-[10px] opacity-75">(Tú)</span>
                    )}
                    <ChevronDown className="w-3 h-3 opacity-70" />
                  </button>

                  {/* Dropdown Menu */}
                  {userSelectorOpen && (
                    <div className="absolute left-0 mt-1.5 w-64 rounded-xl bg-[#0F1622] border border-[#24354A] shadow-2xl py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                      <div className="px-3 py-1.5 border-b border-slate-800 text-[10px] uppercase font-bold tracking-wider text-slate-400">
                        Catálogo de Usuario
                      </div>
                      <div className="max-h-60 overflow-y-auto py-1 scrollbar-thin">
                        {TEAM_MEMBERS.map((member) => {
                          const isCurrent = member === normalizedCurrent;
                          const isSelected = viewMode === "user" && member === selectedUser;
                          const color = getPersonColor(member);
                          return (
                            <button
                              key={member}
                              type="button"
                              onClick={() => {
                                setSelectedUser(member);
                                setViewMode("user");
                                setUserSelectorOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                                isSelected ? "bg-[#1E2E42] text-white font-bold" : "text-slate-300 hover:bg-[#162232] hover:text-white"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center text-slate-950 shrink-0"
                                  style={{ backgroundColor: color }}
                                >
                                  {getPersonInitials(member)}
                                </span>
                                <span>{member}</span>
                                {isCurrent && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-400 font-mono">
                                    Tú
                                  </span>
                                )}
                              </div>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#38BDF8]" />}
                            </button>
                          );
                        })}
                      </div>
                      <div className="border-t border-slate-800 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode("all");
                            setUserSelectorOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs text-left transition-colors cursor-pointer ${
                            viewMode === "all" ? "bg-[#1E2E42] text-[#38BDF8] font-bold" : "text-[#7DD3FC] hover:bg-[#162232]"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-[#0284C7] text-white text-[10px] font-bold flex items-center justify-center">
                              ★
                            </span>
                            <span>Todo el equipo (Catálogo Unificado)</span>
                          </div>
                          {viewMode === "all" && <Check className="w-3.5 h-3.5 text-[#38BDF8]" />}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <span className="whitespace-nowrap shrink-0 text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#1E293B] border border-slate-700 text-[#38BDF8]">
                  {groups.length} grupos
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {viewMode === "all"
                  ? "Viendo enlaces y grupos compartidos de todos los compañeros"
                  : `Catálogo personal de enlaces de ${selectedUser}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              onClick={() => void loadDirectory({ showFeedback: true })}
              disabled={syncing || loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-slate-200 text-xs font-semibold cursor-pointer transition-colors shadow-sm disabled:opacity-60"
              title="Sincronizar y actualizar grupos desde ANFETA sin duplicar"
            >
              <RotateCw className={`w-3.5 h-3.5 text-[#38BDF8] ${syncing || loading ? "animate-spin" : ""}`} />
              <span>{syncing ? "Sincronizando…" : "Sincronizar"}</span>
            </button>
            <button
              onClick={() => setShowHelpModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0284C7]/20 hover:bg-[#0284C7]/30 border border-[#38BDF8]/60 text-[#7DD3FC] text-xs font-semibold cursor-pointer transition-colors shadow-sm"
              title="Guía detallada paso a paso para sincronizar los grupos"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>¿Cómo sincronizar?</span>
            </button>
            <button
              onClick={() => handlePasteClipboard()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20BD5A] text-slate-950 text-xs font-bold cursor-pointer transition-colors shadow-[0_0_10px_rgba(37,211,102,0.25)]"
              title={`Pegar los grupos de WhatsApp Web en el catálogo de ${viewMode === "all" ? normalizedCurrent : selectedUser} (Ctrl+V)`}
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-slate-950" />
              <span>Pegar Portapapeles</span>
            </button>
            <button
              onClick={() => setIsAddingNew(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-slate-200 text-xs font-semibold cursor-pointer transition-colors shadow-sm"
              title={`Registrar un nuevo grupo para ${viewMode === "all" ? normalizedCurrent : selectedUser}`}
            >
              <Plus className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Nuevo Grupo</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors ml-1"
              title="Cerrar (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-3 shrink-0">
          <HelpGuideBanner
            slug="config-whatsapp"
            prompt="¿Necesitas ayuda sincronizando tus grupos de WhatsApp?"
            description="Sigue la guía paso a paso (con extensión o con script en WhatsApp Web)."
            extraSlugs={[{ slug: "extension-navegador", label: "Extensión" }]}
          />
        </div>

        {/* Full Step-by-Step Guide Modal Dialog */}
        {showHelpModal && (
          <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 sm:p-6 animate-in fade-in duration-150">
            <div className="bg-[#0B121C] border border-[#223952] rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-slate-200">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 bg-[#0F1826] border-b border-[#1E2E42] shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#25D366]/15 border border-[#25D366]/40 flex items-center justify-center text-[#25D366] shrink-0 shadow-[0_0_10px_rgba(37,211,102,0.2)]">
                    <WhatsAppIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Guía de Sincronización Paso a Paso</h3>
                    <p className="text-[11px] text-slate-400">
                      Importa tus grupos a tu catálogo personal ({selectedUser}) sin complicaciones
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowHelpModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Cerrar guía (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body with clear steps */}
              <div className="p-6 overflow-y-auto space-y-4 text-xs scrollbar-thin">
                {/* Paso 1 */}
                <div className="bg-[#101A28] border border-[#1E2E42] rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#0284C7] text-white font-bold flex items-center justify-center text-xs">1</span>
                      <span className="font-bold text-white text-sm">Copiar el script extractor</span>
                    </div>
                    <button
                      onClick={copySyncScript}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm ${
                        scriptCopied
                          ? "bg-[#22C55E] text-slate-900 border border-[#4ADE80]"
                          : "bg-[#0284C7] hover:bg-[#0369A1] text-white border border-[#38BDF8]/50"
                      }`}
                    >
                      {scriptCopied ? <Check className="w-4 h-4 text-slate-900" /> : <Copy className="w-4 h-4" />}
                      <span>{scriptCopied ? "✓ ¡Script copiado al portapapeles!" : "📋 Copiar Script al Portapapeles"}</span>
                    </button>
                  </div>
                  <p className="text-slate-400 text-[11.5px] leading-relaxed">
                    Este script extrae tus grupos directamente en WhatsApp Web de forma 100% segura (solo lectura en memoria local, sin bots ni riesgo de bloqueo).
                  </p>
                  <div>
                    <button
                      onClick={() => setShowScriptCode(!showScriptCode)}
                      className="text-[11px] text-[#38BDF8] hover:underline cursor-pointer flex items-center gap-1 font-semibold"
                    >
                      <span>{showScriptCode ? "▲ Ocultar código del script" : "▼ Ver código completo del script"}</span>
                    </button>
                    {showScriptCode && (
                      <pre className="mt-2 max-h-40 overflow-y-auto p-3 bg-black/60 rounded-lg border border-slate-700 text-[10.5px] font-mono text-emerald-400 leading-snug">
                        <code>{SYNC_EXTRACTOR_SCRIPT}</code>
                      </pre>
                    )}
                  </div>
                </div>

                {/* Paso 2 */}
                <div className="bg-[#101A28] border border-[#1E2E42] rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#1E3A5F] text-[#38BDF8] border border-[#38BDF8]/40 font-bold flex items-center justify-center text-xs">2</span>
                      <span className="font-bold text-white text-sm">Abrir WhatsApp Web</span>
                    </div>
                    <a
                      href="https://web.whatsapp.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-[#162536] hover:bg-[#1E344C] border border-[#2C4A6B] text-[#7DD3FC] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Ir a web.whatsapp.com</span>
                    </a>
                  </div>
                  <p className="text-slate-400 text-[11.5px] leading-relaxed">
                    Abre tu sesión de WhatsApp Web en otra pestaña de este navegador y asegúrate de ver la lista de chats.
                  </p>
                </div>

                {/* Paso 3 */}
                <div className="bg-[#101A28] border border-[#1E2E42] rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#1E3A5F] text-[#38BDF8] border border-[#38BDF8]/40 font-bold flex items-center justify-center text-xs">3</span>
                    <span className="font-bold text-white text-sm">Abrir la Consola de Desarrollador</span>
                  </div>
                  <div className="text-slate-300 text-[11.5px] leading-relaxed space-y-1">
                    <p>En la pestaña de WhatsApp Web:</p>
                    <ul className="list-disc list-inside text-slate-400 space-y-1 pl-1">
                      <li>Presiona la tecla <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[#7DD3FC] font-mono font-bold">F12</kbd> (o <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[#7DD3FC] font-mono font-bold">Ctrl + Shift + I</kbd>).</li>
                      <li>O da clic derecho en cualquier espacio vacío y selecciona <b className="text-slate-200">Inspeccionar</b>.</li>
                      <li>Haz clic en la pestaña superior que dice <b className="text-[#38BDF8]">Consola</b> (o <i>Console</i>).</li>
                    </ul>
                  </div>
                </div>

                {/* Paso 4 */}
                <div className="bg-[#101A28] border border-[#1E2E42] rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#1E3A5F] text-[#38BDF8] border border-[#38BDF8]/40 font-bold flex items-center justify-center text-xs">4</span>
                    <span className="font-bold text-white text-sm">Pegar el script y presionar Enter</span>
                  </div>
                  <p className="text-slate-400 text-[11.5px] leading-relaxed">
                    Haz clic en el renglón inferior de la consola, pega el script con <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[#7DD3FC] font-mono font-bold">Ctrl + V</kbd> y presiona la tecla <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-[#7DD3FC] font-mono font-bold">Enter</kbd>.
                  </p>
                </div>

                {/* Paso 5 */}
                <div className="bg-[#101A28] border border-[#1E2E42] rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#25D366] text-slate-900 font-bold flex items-center justify-center text-xs">5</span>
                    <span className="font-bold text-white text-sm">Copiar datos en WhatsApp Web</span>
                  </div>
                  <p className="text-slate-400 text-[11.5px] leading-relaxed">
                    Verás aparecer una tarjeta verde en WhatsApp Web con el conteo de grupos extraídos. Haz clic en el botón verde <b className="text-[#4ADE80]">"📋 Copiar datos al portapapeles"</b>.<br/>
                    <span className="text-slate-500 text-[11px]">(Como respaldo, también se descargará automáticamente a tu carpeta de Descargas el archivo <i>anfeta-whatsapp-grupos.json</i>).</span>
                  </p>
                </div>

                {/* Paso 6 */}
                <div className="bg-[#0D2419] border border-[#1E523A] rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-[#22C55E] text-slate-900 font-bold flex items-center justify-center text-xs">6</span>
                      <span className="font-bold text-white text-sm">Guardar en tu perfil ({selectedUser})</span>
                    </div>
                    <button
                      onClick={() => {
                        setShowHelpModal(false);
                        handlePasteClipboard();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
                    >
                      <ClipboardPaste className="w-4 h-4 text-slate-950" />
                      <span>Pegar Portapapeles Ahora</span>
                    </button>
                  </div>
                  <p className="text-emerald-300/80 text-[11.5px] leading-relaxed">
                    Vuelve a esta ventana de ANFETA y pulsa el botón verde para registrar todo de inmediato.
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-[#1B4230] text-[11px] text-emerald-400/70">
                    <span>¿Prefieres subir el archivo descargado?</span>
                    <label className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#0A1A12] hover:bg-[#112E20] border border-[#1E523A] text-emerald-300 font-semibold cursor-pointer transition-colors">
                      <Upload className="w-3 h-3 text-[#22C55E]" />
                      <span>Subir anfeta-whatsapp-grupos.json</span>
                      <input
                        type="file"
                        accept=".json"
                        onChange={(e) => {
                          handleImportJson(e);
                          setShowHelpModal(false);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Nota informativa de sincronización incremental */}
                <div className="p-3.5 rounded-lg bg-[#111927] border border-[#1E2E42] text-[11px] text-slate-400 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <b className="text-white">Multi-Usuario & Sincronización Inteligente:</b> Los enlaces se guardan asociados a tu perfil. Solo agregará los grupos que falten y actualizará los nuevos datos (enlaces descubiertos o cambios en miembros), conservando tus enlaces previos y notas sin sobreescribir nada.
                  </span>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 bg-[#0F1826] border-t border-[#1E2E42] flex items-center justify-end shrink-0">
                <button
                  onClick={() => setShowHelpModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium text-xs cursor-pointer transition-colors"
                >
                  Entendido, cerrar guía
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Manual Paste Modal Dialog */}
        {showManualPaste && (
          <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150">
            <div className="bg-[#0F1622] border border-[#2B4058] rounded-xl max-w-lg w-full p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ClipboardPaste className="w-4 h-4 text-[#38BDF8]" />
                  <span className="text-sm font-bold text-white">
                    Pegar grupos para {viewMode === "all" ? normalizedCurrent : selectedUser}
                  </span>
                </div>
                <button
                  onClick={() => setShowManualPaste(false)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                El navegador bloqueó la lectura automática del portapapeles. Pega el texto aquí abajo (<kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono">Ctrl + V</kbd>) o sube el archivo descargado:
              </p>
              <textarea
                value={manualPasteText}
                onChange={(e) => setManualPasteText(e.target.value)}
                placeholder='Presiona Ctrl + V aquí para pegar el JSON de grupos...'
                className="w-full h-40 bg-[#070B11] border border-[#223348] focus:border-[#38BDF8] rounded-lg p-3 text-xs font-mono text-slate-200 focus:outline-none resize-none"
                autoFocus
              />
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-xs text-slate-300 font-medium cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Subir archivo .json</span>
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => {
                      handleImportJson(e);
                      setShowManualPaste(false);
                    }}
                    className="hidden"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowManualPaste(false)}
                    className="px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => handlePasteClipboard(manualPasteText)}
                    disabled={!manualPasteText.trim()}
                    className="px-4 py-1.5 rounded bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
                  >
                    Guardar grupos
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Offline / Connection Lost Banner */}
        {(!isOnline || syncError?.offline) && (
          <div
            role="alert"
            className="bg-amber-950/80 border-b border-amber-500/60 px-5 py-2.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2 animate-in fade-in"
          >
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-semibold text-amber-200">Conexión perdida:</span>
              <span className="text-amber-100/90">
                {syncError?.message || "Sin conexión a internet. Mostrando copia local guardada."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadDirectory({ showFeedback: true })}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-semibold cursor-pointer transition-colors shrink-0"
            >
              <RotateCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {/* Server / Validation Error Banner */}
        {syncError && !syncError.offline && (
          <div
            role="alert"
            className="bg-red-950/80 border-b border-red-500/60 px-5 py-2.5 text-xs text-red-100 flex flex-wrap items-center justify-between gap-2 animate-in fade-in"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span className="font-semibold text-red-200">Error de sincronización:</span>
              <span className="text-red-100/90">{syncError.message}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void loadDirectory({ showFeedback: true })}
                disabled={syncing}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 border border-red-400/50 text-red-100 font-semibold cursor-pointer transition-colors"
              >
                <RotateCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
                <span>Reintentar</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncError(null)}
                className="p-1 rounded text-red-300 hover:text-white cursor-pointer"
                title="Ocultar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Partial Warning Banner (e.g., Supabase backup notice) */}
        {syncWarning && !syncError && (
          <div
            role="status"
            className="bg-amber-950/50 border-b border-amber-600/40 px-5 py-2 text-xs text-amber-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{syncWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncWarning(null)}
              className="p-1 rounded text-amber-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Pin-for-person Context Banner (opened from Calendar Column Header) */}
        {pinForPerson && (
          <div className="bg-[#0B2318] border-b border-[#25D366]/40 px-5 py-2 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <WhatsAppIcon className="w-4 h-4 shrink-0" />
              <span>
                Configurando grupo <b className="text-[#4ADE80]">Los Rápidos</b> para el encabezado de{" "}
                <b className="text-white">{normalizePerson(pinForPerson)}</b>. Pulsa el pin o agrega su enlace de invitación.
              </span>
            </div>
            <span className="text-[11px] text-emerald-300/80 font-mono">
              Solo lectura / abrir grupo (no envía mensajes)
            </span>
          </div>
        )}

        {/* Status Toast */}
        {statusMessage && (
          <div className="bg-[#064E3B]/80 border-b border-[#059669] px-4 py-1.5 text-xs text-[#6EE7B7] flex items-center gap-2 animate-in fade-in">
            <Check className="w-3.5 h-3.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Search & Filters Bar */}
        <div className="px-5 py-3 bg-[#0E1520] border-b border-[#1A2636] flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por empresa, proyecto (ej. apartallante.com, webs), nombre o compañero…"
              className="w-full bg-[#131D2A] border border-[#223348] rounded-lg pl-9 pr-8 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#38BDF8] focus:ring-1 focus:ring-[#38BDF8] transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto shrink-0 text-xs">
            <button
              onClick={() => setFilterType("all")}
              className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                filterType === "all"
                  ? "bg-[#1E3046] border-[#38BDF8] text-[#38BDF8] font-bold"
                  : "bg-[#131D2A] border-[#223348] text-slate-400 hover:text-white"
              }`}
            >
              Todos ({groups.length})
            </button>
            <button
              onClick={() => setFilterType("with_link")}
              className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                filterType === "with_link"
                  ? "bg-[#1E3046] border-[#38BDF8] text-[#38BDF8] font-bold"
                  : "bg-[#131D2A] border-[#223348] text-slate-400 hover:text-white"
              }`}
            >
              Con enlace directo ({groups.filter((g) => g.inviteUrl).length})
            </button>
            <button
              onClick={() => setFilterType("without_link")}
              className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                filterType === "without_link"
                  ? "bg-[#1E3046] border-[#38BDF8] text-[#38BDF8] font-bold"
                  : "bg-[#131D2A] border-[#223348] text-slate-400 hover:text-white"
              }`}
            >
              Sin enlace ({groups.filter((g) => !g.inviteUrl).length})
            </button>
          </div>
        </div>

        {/* Bulk Selection & Mass Delete Bar */}
        {filteredGroups.length > 0 && (
          <div className="px-5 py-2 bg-[#0B121D] border-b border-[#1A2636] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400 mr-1">
                {selectedIds.size > 0 ? (
                  <b className="text-[#38BDF8]">{selectedIds.size} seleccionados</b>
                ) : (
                  "Selección rápida (Shift+clic para rango):"
                )}
              </span>
              <button
                type="button"
                onClick={selectAllVisible}
                className="px-2 py-0.5 rounded bg-[#131D2A] hover:bg-[#1E3046] border border-[#223348] text-slate-300 hover:text-white cursor-pointer transition-colors"
              >
                Visibles ({visibleGroups.length})
              </button>
              {filteredGroups.length > visibleGroups.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="px-2 py-0.5 rounded bg-[#131D2A] hover:bg-[#1E3046] border border-[#223348] text-slate-300 hover:text-white cursor-pointer transition-colors"
                >
                  Todos filtrados ({filteredGroups.length})
                </button>
              )}
              {filteredGroups.some((g) => !g.inviteUrl) && (
                <button
                  type="button"
                  onClick={selectAllWithoutLink}
                  className="px-2 py-0.5 rounded bg-amber-950/40 hover:bg-amber-900/50 border border-amber-600/40 text-amber-200 cursor-pointer transition-colors"
                >
                  Sin enlace ({filteredGroups.filter((g) => !g.inviteUrl).length})
                </button>
              )}
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="px-2 py-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                {!bulkDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => setBulkDeleteConfirm(true)}
                    disabled={bulkDeleting}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-red-600/20 hover:bg-red-600/35 border border-red-500/60 text-red-200 font-bold cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-400" />
                    <span>Borrar seleccionados ({selectedIds.size})</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 bg-red-950/70 border border-red-500/70 rounded-md px-2.5 py-1">
                    <span className="text-red-100 font-semibold">
                      ¿Eliminar {selectedIds.size} {selectedIds.size === 1 ? "grupo" : "grupos"}?
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleBulkDeleteSelected()}
                      disabled={bulkDeleting}
                      className="px-2.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white font-bold cursor-pointer disabled:opacity-60"
                    >
                      {bulkDeleting ? "Borrando…" : "Sí, borrar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkDeleteConfirm(false)}
                      disabled={bulkDeleting}
                      className="px-2 py-0.5 rounded border border-slate-600 text-slate-300 hover:text-white cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Modal Inline Add New Group */}
        {isAddingNew && (
          <div className="bg-[#121E2E] border-b border-[#254160] px-5 py-3 animate-in slide-in-from-top duration-150">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[#38BDF8]">
                Registrar nuevo grupo para {viewMode === "all" ? normalizedCurrent : selectedUser}
              </span>
              <button
                onClick={() => setIsAddingNew(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="Nombre del grupo (ej. Apartallante - Web & Ads)"
                className="bg-[#0B131E] border border-[#223348] rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                autoFocus
              />
              <input
                type="text"
                value={newGroupLink}
                onChange={(e) => setNewGroupLink(e.target.value)}
                placeholder="Enlace de invitación (https://chat.whatsapp.com/...)"
                className="bg-[#0B131E] border border-[#223348] rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setIsAddingNew(false)}
                className="px-3 py-1 rounded border border-slate-700 text-xs text-slate-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateNewGroup}
                className="px-3 py-1 rounded bg-[#0284C7] hover:bg-[#0369A1] text-xs text-white font-bold"
              >
                Guardar grupo
              </button>
            </div>
          </div>
        )}

        {/* Group Cards List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2 scrollbar-thin">
          {filteredGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-72 text-center p-6">
              <div className="w-14 h-14 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center mb-3 shadow-[0_0_20px_rgba(37,211,102,0.2)]">
                <WhatsAppIcon className="w-8 h-8" />
              </div>
              <h3 className="text-sm font-semibold text-slate-200">
                {searchQuery
                  ? "No se encontraron grupos que coincidan"
                  : viewMode === "all"
                  ? "No hay grupos registrados en el equipo todavía"
                  : `No hay grupos registrados todavía para ${selectedUser}`}
              </h3>
              <p className="text-xs text-slate-400 max-w-sm mt-1 leading-relaxed">
                {searchQuery
                  ? "Prueba buscando por otra palabra o registra el grupo manualmente."
                  : `Sincroniza tus grupos directamente desde WhatsApp Web para asociarlos a tu perfil de ${selectedUser}.`}
              </p>
              {!searchQuery && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                  <button
                    onClick={() => handlePasteClipboard()}
                    className="px-3.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#20BD5A] text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-[0_0_12px_rgba(37,211,102,0.3)] cursor-pointer transition-all"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-slate-950" />
                    <span>Pegar Portapapeles (Ctrl+V)</span>
                  </button>
                  <button
                    onClick={() => setShowHelpModal(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#0284C7]/20 hover:bg-[#0284C7]/30 border border-[#38BDF8]/50 text-[#7DD3FC] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#38BDF8] inline mr-1" />
                    <span>Ver cómo sincronizar paso a paso</span>
                  </button>
                  <button
                    onClick={() => setIsAddingNew(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-slate-300 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#38BDF8] inline mr-1" />
                    <span>Registrar grupo a mano</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {visibleGroups.map((group, groupIndex) => {
              const hasLink = Boolean(group.inviteUrl);
              const isEditing = editingGroupId === group.id;
              const isSelected = selectedIds.has(group.id);
              const ownerName = group.owner ? normalizePerson(group.owner) : undefined;
              const isMine = ownerName === normalizedCurrent;

              return (
                <div
                  key={group.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border transition-all gap-3 ${
                    isSelected
                      ? "bg-[#142235] border-[#38BDF8]/70 shadow-[0_0_0_1px_rgba(56,189,248,0.2)]"
                      : "bg-[#111824] hover:bg-[#141E2E] border-[#1E2C3E] hover:border-[#2D435E]"
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectGroup(group.id, groupIndex, e.shiftKey);
                      }}
                      aria-label={`Seleccionar ${group.name}`}
                      className="mt-1 sm:mt-0 w-4 h-4 rounded border-slate-600 bg-[#0B131E] accent-[#38BDF8] cursor-pointer shrink-0"
                    />
                    <div className="w-8 h-8 rounded-full bg-[#182638] border border-[#2B3F58] flex items-center justify-center text-[#38BDF8] shrink-0 font-bold text-xs">
                      {group.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white truncate max-w-md">
                          {group.name}
                        </span>
                        {group.domain && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#1E3A5F]/60 border border-[#38BDF8]/40 text-[#7DD3FC]">
                            <Globe className="w-2.5 h-2.5 text-[#38BDF8]" />
                            <span>{group.domain}</span>
                          </span>
                        )}
                        {ownerName && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border"
                            style={{
                              backgroundColor: `${getPersonColor(ownerName)}18`,
                              borderColor: `${getPersonColor(ownerName)}40`,
                              color: getPersonColor(ownerName),
                            }}
                            title={`Grupo en el catálogo de ${ownerName}`}
                          >
                            <span
                              className="w-3 h-3 rounded-full text-[8px] font-bold flex items-center justify-center text-slate-950"
                              style={{ backgroundColor: getPersonColor(ownerName) }}
                            >
                              {getPersonInitials(ownerName)}
                            </span>
                            <span>{ownerName}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-400 flex-wrap">
                        {hasLink ? (
                          <span className="text-[#34D399] flex items-center gap-1 font-mono text-[10.5px] truncate max-w-xs">
                            <Check className="w-3 h-3 shrink-0" />
                            <span className="truncate">{group.inviteUrl}</span>
                          </span>
                        ) : (
                          <span className="text-amber-400/80 flex items-center gap-1 text-[10.5px]">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>Sin enlace directo guardado</span>
                          </span>
                        )}
                        {typeof group.participantsCount === "number" && group.participantsCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-slate-400 text-[10.5px]">
                            <Users className="w-2.5 h-2.5 text-slate-500" />
                            <span>{group.participantsCount} miembros</span>
                          </span>
                        )}
                        {group.id && (
                          <span className="text-[10px] font-mono text-slate-600 truncate max-w-[140px]" title={`ID WhatsApp: ${group.id}`}>
                            {group.id.replace(/@g\.us$/, "")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    {/* Inline edit link */}
                    {isEditing ? (
                      <div className="flex items-center gap-1 bg-[#0B131E] p-1 rounded border border-[#38BDF8]">
                        <input
                          type="text"
                          value={editLinkValue}
                          onChange={(e) => setEditLinkValue(e.target.value)}
                          placeholder="https://chat.whatsapp.com/..."
                          className="w-48 bg-transparent text-xs text-white px-1.5 focus:outline-none"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveInviteUrl(group.id);
                            if (e.key === "Escape") setEditingGroupId(null);
                          }}
                        />
                        <button
                          onClick={() => handleSaveInviteUrl(group.id)}
                          className="px-2 py-0.5 rounded bg-[#0284C7] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Guardar
                        </button>
                        <button
                          onClick={() => setEditingGroupId(null)}
                          className="px-1.5 py-0.5 text-slate-400 hover:text-white text-[11px] cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Pin as Los Rápidos group when opened from a Calendar person header */}
                        {pinForPerson && (() => {
                          const targetPerson = normalizePerson(pinForPerson);
                          const isPinned = rapidosPins[targetPerson] === group.id;
                          const autoMatched =
                            !rapidosPins[targetPerson] &&
                            findPersonRapidosGroup(targetPerson, groups, rapidosPins)?.id === group.id;
                          return (
                            <button
                              onClick={() => handlePinRapidosGroup(targetPerson, group)}
                              className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer transition-all ${
                                isPinned
                                  ? "bg-[#25D366]/25 border-[#25D366] text-[#86EFAC]"
                                  : autoMatched
                                  ? "bg-[#25D366]/10 border-[#25D366]/50 text-[#4ADE80] hover:bg-[#25D366]/20"
                                  : "bg-[#162232] border-[#263A52] text-slate-300 hover:border-[#25D366]/60 hover:text-[#86EFAC]"
                              }`}
                              title={
                                isPinned
                                  ? `Quitar grupo fijado de ${targetPerson}`
                                  : `Fijar como grupo Los Rápidos de ${targetPerson} en el calendario`
                              }
                            >
                              <Pin className="w-3 h-3" />
                              <span>{isPinned ? "Fijado" : autoMatched ? "Auto · Fijar" : "Fijar"}</span>
                            </button>
                          );
                        })()}

                        {/* Copy to my catalog button if viewing a teammate's group */}
                        {!isMine && (
                          <button
                            onClick={() => handleCopyGroupToMyDirectory(group)}
                            className="p-1.5 rounded hover:bg-sky-500/20 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                            title={`Guardar copia en mi catálogo personal (${normalizedCurrent})`}
                          >
                            <Download className="w-3.5 h-3.5 text-sky-400" />
                          </button>
                        )}

                        <button
                          onClick={() => {
                            setEditingGroupId(group.id);
                            setEditLinkValue(group.inviteUrl || "");
                          }}
                          className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-[#38BDF8] transition-colors cursor-pointer"
                          title={hasLink ? "Editar enlace" : "Agregar enlace de invitación"}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        {hasLink && (
                          <button
                            onClick={() => handleCopyLink(group)}
                            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-[#38BDF8] transition-colors cursor-pointer"
                            title="Copiar enlace de invitación"
                          >
                            {copiedId === group.id ? (
                              <Check className="w-3.5 h-3.5 text-[#34D399]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          onClick={() => handleOpenGroup(group)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all shadow-sm ${
                            hasLink
                              ? "bg-[#25D366] hover:bg-[#20BD5A] text-slate-950 font-bold shadow-[0_0_10px_rgba(37,211,102,0.3)]"
                              : "bg-[#16273B] hover:bg-[#1E3A5F] border border-[#38BDF8]/40 text-[#7DD3FC]"
                          }`}
                          title={
                            hasLink
                              ? "Abrir grupo directamente en WhatsApp"
                              : `Abrir WhatsApp Web y buscar "${buildWhatsappSearchQuery(group.name)}" automáticamente`
                          }
                        >
                          <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{hasLink ? "Abrir Grupo" : "Buscar en WPP"}</span>
                        </button>

                        <button
                          onClick={() => handleDeleteGroup(group.id)}
                          className="p-1.5 rounded hover:bg-red-500/15 text-slate-500 hover:text-red-400 transition-colors cursor-pointer"
                          title="Eliminar del directorio"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
              {remainingGroupsCount > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2 pb-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 80)}
                    className="px-4 py-1.5 rounded-lg bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-xs font-semibold text-[#7DD3FC] cursor-pointer transition-colors"
                  >
                    Mostrar más grupos ({remainingGroupsCount} restantes)
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(filteredGroups.length)}
                    className="px-3 py-1.5 rounded-lg bg-transparent hover:bg-[#162232] border border-slate-700 text-xs text-slate-300 cursor-pointer transition-colors"
                  >
                    Mostrar todos ({filteredGroups.length})
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 bg-[#0F1622] border-t border-[#1E293B] text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] text-slate-500">
              Mostrando {visibleGroups.length} de {filteredGroups.length} grupos
              {filteredGroups.length !== groups.length ? ` (${groups.length} total)` : ""} ({viewMode === "all" ? "Equipo" : selectedUser})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-slate-300 text-xs font-medium cursor-pointer transition-colors">
              <Upload className="w-3 h-3 text-[#38BDF8]" />
              <span>Importar JSON</span>
              <input
                type="file"
                accept=".json"
                onChange={handleImportJson}
                className="hidden"
              />
            </label>

            {groups.length > 0 && (
              <button
                onClick={handleExportJson}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#162232] hover:bg-[#1E3046] border border-[#263A52] text-slate-300 text-xs font-medium cursor-pointer transition-colors"
                title="Exportar respaldo de grupos en archivo JSON"
              >
                <Download className="w-3 h-3 text-[#34D399]" />
                <span>Exportar</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="px-4 py-1 rounded bg-slate-800 hover:bg-slate-700 text-white font-medium cursor-pointer transition-colors"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
