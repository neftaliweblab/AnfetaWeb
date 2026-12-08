"use client";

import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  ExternalLink,
  Clock,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Edit3,
  GripHorizontal,
  Link2,
  Check,
  Video,
  ListTodo,
  FileText,
  FolderGit2,
  MessageSquare,
  AlertTriangle,
  RotateCcw,
  Pin,
  CheckCircle2,
  Bookmark,
  Share2,
  Search,
  Columns2,
  Rows2,
} from "lucide-react";
import { NotionCalendarActivity } from "@/types/anfeta";
import { WorkflowStageBadge } from "../WorkflowStageBadge";
import { ActivityStatusSelect } from "./ActivityStatusSelect";
import { ActivityContentPanel } from "./ActivityContentPanel";
import {ChecklistGroupingControl} from "./ChecklistGroupingControl";
import { ReturnedObservations } from "./ReturnedObservations";
import { ReturnToOwnerModal } from "./ReturnToOwnerModal";
import { SendToReviewModal } from "./SendToReviewModal";
import { normalizePerson } from "@/services/identityNormalizer";
import { QuickAssigneeSelect } from "./QuickAssigneeSelect";
import { ActivityQuickEntry } from "./ActivityQuickEntry";
import { ActivityWhatsappGroups } from "../ActivityWhatsappGroups";
import { NotionDebatesPanel } from "../NotionDebatesPanel";
import { WhatsAppIcon } from "@/components/WhatsappDirectoryModal/WhatsAppIcon";
import { useWhatsappDirectory } from "@/hooks/useWhatsappDirectory";
import { requestActivityRecording, recordingTarget } from "@/lib/activityRecording";
import { canonicalActivityUrl } from "@/lib/activityCanonicalLink";
import { offlineAwareFetch } from "@/services/offlineQueue";
import {
  getModalPositionConfig,
  saveModalPositionConfig,
  resolveModalInitialTop,
  clampModalBounds,
  MODAL_POSITION_EVENT,
  type ModalOrientation,
  type ModalPositionConfig,
} from "@/lib/modalPosition";
import {
  calendarDisplayTitle,
  calendarType,
  calendarUrgent,
  calendarTime,
  mexicoDate,
  calendarDomain
} from "@/services/calendarPresentation";
import { workflowState } from "@/services/activityWorkflow";
import { openNotionPage } from "@/services/windowsIntegration";
import { notionPageUrl } from "@/lib/notionPageUrl";
import { canEditActivity, isActivityLocked } from "@/services/activityPermissions";
import { activityDescription, editActivityDescription } from "@/services/activityTitleEdit";
import {
  activePersonTag,
  pendingReviewTag,
  titlePriority,
  currentReviewTagPerson
} from "@/services/activityTags";
import { dailyChecklist, checklistTotals, shiftMexicoDay } from "@/lib/dailyChecklist";
import { filterChecklistItems } from "@/lib/checklistSearch";
import { detectActivityConflict } from "@/services/activityConflict";
import { formatSmartDate } from "@/lib/dateUtils";
import { anfetaSync } from "@/lib/anfetaBroadcastSync";

export type ModalSize = "small" | "medium" | "large" | "xl";

export interface UnifiedActivityModalProps {
  activity: NotionCalendarActivity;
  currentUser: string;
  mode: "hover" | "pinned";
  hoverPos?: { x: number; y: number } | null;
  onClose: () => void;
  onPin?: () => void;
  onUpdateActivity?: (pageId: string, updates: any) => Promise<boolean | any> | void;
  onChecklistUpdated?: (pageId: string, updates: any) => void;
  onDayPhaseCompleted?: (result: {
    movedActivity: NotionCalendarActivity;
    snapshotActivity: NotionCalendarActivity | null;
    originalPageId: string;
  }) => void;
  displayDate?: string;
  overlapIndex?: number;
  overlapTotal?: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export function UnifiedActivityModal({
  activity,
  currentUser,
  mode,
  hoverPos,
  onClose,
  onPin,
  onUpdateActivity,
  onChecklistUpdated,
  onDayPhaseCompleted,
  displayDate,
  overlapIndex = 0,
  overlapTotal = 1,
  onMouseEnter,
  onMouseLeave,
}: UnifiedActivityModalProps) {
  const editable = canEditActivity(currentUser, activity) && !activity.isDaySnapshot;
  const isPinned = mode === "pinned";

  // Tab selection in modal
  const [activeTab, setActiveTab] = useState<"checklist" | "content" | "project" | "notes">("checklist");

  // Size state (S / M / L / XL) persisted in localStorage
  const [size, setSize] = useState<ModalSize>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_preview_size");
        if (saved === "small" || saved === "medium" || saved === "large" || saved === "xl") {
          return saved as ModalSize;
        }
      } catch {}
    }
    return "medium";
  });

  // Custom user-resized dimensions persisted in localStorage
  const [customSize, setCustomSize] = useState<{ w: number; h: number } | null>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("anfeta_preview_custom_size");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Number(parsed?.w) >= 340 && Number(parsed?.h) >= 280) {
            return { w: Number(parsed.w), h: Number(parsed.h) };
          }
        }
      } catch {}
    }
    return null;
  });

  const handleSizeChange = (newSize: ModalSize) => {
    setSize(newSize);
    setCustomSize(null);
    try {
      localStorage.setItem("anfeta_preview_size", newSize);
      localStorage.removeItem("anfeta_preview_custom_size");
    } catch {}
  };

  // Orientation & position config (persisted globally for hover + pinned)
  const [posConfig, setPosConfig] = useState<ModalPositionConfig>(() => getModalPositionConfig());
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== "undefined"
      ? { w: window.innerWidth, h: window.innerHeight }
      : { w: 1280, h: 800 }
  );

  const orientation: ModalOrientation = posConfig.orientation;
  const isNarrowScreen = viewport.w < 768;
  const effectiveHorizontal = orientation === "horizontal" && !isNarrowScreen;

  const expectedWidth = useMemo(() => {
    if (isNarrowScreen) return Math.max(280, viewport.w - 16);
    if (customSize) {
      return Math.min(Math.max(360, Math.round(customSize.w)), Math.max(300, viewport.w - 16));
    }
    const desired = effectiveHorizontal
      ? size === "small"
        ? 680
        : size === "large"
        ? 980
        : size === "xl"
        ? 1120
        : 840
      : size === "small"
      ? 380
      : size === "large"
      ? 620
      : size === "xl"
      ? 800
      : 500;
    return Math.min(desired, Math.max(300, viewport.w - 20));
  }, [isNarrowScreen, viewport.w, effectiveHorizontal, size, customSize]);

  const preferredMaxHeight = useMemo(() => {
    if (isNarrowScreen) return Math.max(260, viewport.h - 16);
    if (customSize) {
      return Math.min(Math.max(300, Math.round(customSize.h)), Math.max(280, viewport.h - 16));
    }
    const ratio = effectiveHorizontal ? 0.80 : 0.82;
    const cap = effectiveHorizontal ? 660 : 720;
    return Math.min(cap, Math.max(300, Math.round(viewport.h * ratio)));
  }, [isNarrowScreen, viewport.h, effectiveHorizontal, customSize]);

  const handleToggleOrientation = (next: ModalOrientation) => {
    const saved = saveModalPositionConfig({ orientation: next });
    setPosConfig(saved);
  };

  // Dragging state in pinned mode
  const hasManuallyMoved = useRef(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== "undefined") {
      const cfg = getModalPositionConfig();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const narrow = vw < 768;
      const horiz = cfg.orientation === "horizontal" && !narrow;
      const initW = narrow ? Math.max(280, vw - 16) : Math.min(horiz ? 840 : 500, vw - 20);
      const initH = narrow ? Math.max(260, vh - 16) : Math.min(horiz ? 660 : 720, Math.round(vh * 0.82));
      const defaultY = resolveModalInitialTop(cfg, vh, initH);
      const centeredX = Math.max(8, Math.round((vw - initW) / 2));

      if (hoverPos && !narrow) {
        const clamped = clampModalBounds(
          hoverPos.x,
          cfg.mode === "center" ? hoverPos.y : defaultY,
          initW,
          vw,
          vh
        );
        return { x: clamped.x, y: clamped.y };
      }
      return { x: narrow ? 8 : centeredX, y: narrow ? 8 : defaultY };
    }
    return { x: 40, y: 64 };
  });

  const isDragging = useRef(false);
  const dragStartOffset = useRef({ x: 0, y: 0 });
  const modalRef = useRef<HTMLDivElement | null>(null);

  // Clamp position to viewport bounds without ever teleporting to top
  const clampPosition = useCallback(
    (x: number, y: number, overrideWidth?: number) => {
      if (typeof window === "undefined") return { x, y };
      const width = overrideWidth ?? modalRef.current?.offsetWidth ?? expectedWidth;
      const bounds = clampModalBounds(x, y, width, window.innerWidth, window.innerHeight);
      return { x: bounds.x, y: bounds.y };
    },
    [expectedWidth]
  );

  // Escuchar cambios de posición/orientación en tiempo real desde Configuración o desde otro modal
  useEffect(() => {
    const handlePosChange = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as Partial<ModalPositionConfig> | undefined;
      const fresh = getModalPositionConfig();
      const nextCfg: ModalPositionConfig = {
        mode: detail?.mode ?? fresh.mode,
        topOffset: detail?.topOffset ?? fresh.topOffset,
        orientation: detail?.orientation ?? fresh.orientation,
      };
      setPosConfig(nextCfg);
      if (!hasManuallyMoved.current && typeof window !== "undefined") {
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        const horiz = nextCfg.orientation === "horizontal" && vw >= 768;
        const nextW = vw < 768 ? vw - 16 : Math.min(horiz ? 840 : 500, vw - 20);
        const nextH = vw < 768 ? vh - 16 : Math.min(horiz ? 660 : 720, Math.round(vh * 0.82));
        const newY = resolveModalInitialTop(nextCfg, vh, nextH);
        setPosition((prev) => {
          const bounds = clampModalBounds(
            vw < 768 ? 8 : Math.round((vw - nextW) / 2),
            vw < 768 ? 8 : newY,
            nextW,
            vw,
            vh
          );
          return { x: bounds.x, y: bounds.y };
        });
      }
    };
    window.addEventListener(MODAL_POSITION_EVENT, handlePosChange);
    return () => window.removeEventListener(MODAL_POSITION_EVENT, handlePosChange);
  }, []);

  // Re-clamp cleanly whenever size, orientation, or viewport changes
  useEffect(() => {
    if (!isPinned || typeof window === "undefined") return;
    if (isNarrowScreen) {
      setPosition({ x: 8, y: 8 });
      return;
    }
    setPosition((prev) => clampPosition(prev.x, prev.y, expectedWidth));
  }, [isPinned, isNarrowScreen, expectedWidth, clampPosition]);

  // Al abrir otra actividad, posicionar según la configuración activa si no se arrastró manualmente
  useEffect(() => {
    if (!hasManuallyMoved.current && typeof window !== "undefined") {
      const cfg = getModalPositionConfig();
      setPosConfig(cfg);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw < 768) {
        setPosition({ x: 8, y: 8 });
        return;
      }
      const defaultY = resolveModalInitialTop(cfg, vh, preferredMaxHeight);
      const targetX = hoverPos ? hoverPos.x : Math.round((vw - expectedWidth) / 2);
      const targetY = hoverPos && cfg.mode === "center" ? hoverPos.y : defaultY;
      const bounds = clampModalBounds(targetX, targetY, expectedWidth, vw, vh);
      setPosition({ x: bounds.x, y: bounds.y });
    }
  }, [activity.pageId, hoverPos, expectedWidth, preferredMaxHeight]);

  const { matchActivity: matchWhatsappActivity, openActivityGroup: openActivityWhatsapp } =
    useWhatsappDirectory(currentUser);

  // Ajustar viewport y posición al redimensionar ventana o zoom
  useEffect(() => {
    const handleResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });
      if (isPinned) {
        setPosition((prev) =>
          vw < 768 ? { x: 8, y: 8 } : clampModalBounds(prev.x, prev.y, expectedWidth, vw, vh)
        );
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isPinned, expectedWidth]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!isPinned || isNarrowScreen) return;
    // Don't drag if target is a button, input, or interactive element
    if ((e.target as HTMLElement).closest("button, input, select, textarea, a")) return;
    const rect = modalRef.current?.getBoundingClientRect();
    const startX = rect ? rect.left : position.x;
    const startY = rect ? rect.top : position.y;
    isDragging.current = true;
    dragStartOffset.current = {
      x: e.clientX - startX,
      y: e.clientY - startY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging.current) return;
    hasManuallyMoved.current = true;
    const newX = e.clientX - dragStartOffset.current.x;
    const newY = e.clientY - dragStartOffset.current.y;
    setPosition(clampPosition(newX, newY));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging.current) return;
    isDragging.current = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch {}
  };

  // Structured Title Editing
  const rawTitle = activity.title || "";
  const currentDescription = useMemo(() => activityDescription(rawTitle), [rawTitle]);
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [editedDescriptionText, setEditedDescriptionText] = useState(currentDescription);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const contentEditingRef = useRef(false);

  useEffect(() => {
    setEditedDescriptionText(activityDescription(activity.title || ""));
    setIsEditingDescription(false);
    setEditError("");
  }, [activity.title, activity.pageId]);

  const previewRebuiltTitle = useMemo(() => {
    try {
      return editActivityDescription(rawTitle, editedDescriptionText || currentDescription);
    } catch {
      return rawTitle;
    }
  }, [rawTitle, editedDescriptionText, currentDescription]);

  const handleSaveDescription = async () => {
    if (!editedDescriptionText.trim()) {
      setEditError("Escribe una descripción.");
      return;
    }
    setEditSaving(true);
    setEditError("");
    try {
      const ok = await onUpdateActivity?.(activity.pageId, {
        titleDescription: editedDescriptionText.trim(),
        expectedEditedAt: (activity as any).serverModified || (activity as any).lastEditedTime,
      });
      if (ok === false) {
        setEditError("Notion no confirmó el guardado. Verifica si la actividad cambió en otro dispositivo.");
      } else {
        setIsEditingDescription(false);
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Error al guardar el nombre.");
    } finally {
      setEditSaving(false);
    }
  };

  // Unsaved changes check on close
  const handleRequestClose = () => {
    if (isEditingDescription && editedDescriptionText.trim() !== currentDescription.trim()) {
      if (window.confirm("Tienes cambios sin guardar en la descripción. ¿Deseas descartarlos y cerrar?")) {
        setIsEditingDescription(false);
        onClose();
      }
      return;
    }
    onClose();
  };

  // Escuchar tecla Escape global para cerrar modal tanto fijado como en hover
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        handleRequestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [handleRequestClose]);

  // Direct Link Copy & Notion Save
  const [copiedLink, setCopiedLink] = useState(false);
  const [savingLinkToNotion, setSavingLinkToNotion] = useState(false);
  const [linkSaveMessage, setLinkSaveMessage] = useState("");

  const directAnfetaLink = useMemo(() => {
    return canonicalActivityUrl(activity.pageId);
  }, [activity.pageId]);

  const handleCopyDirectLink = async () => {
    try {
      if (navigator.clipboard && directAnfetaLink) {
        await navigator.clipboard.writeText(directAnfetaLink);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
      }
    } catch {
      setLinkSaveMessage("No se pudo copiar automáticamente al portapapeles.");
    }
  };

  const handleSaveLinkToNotion = async () => {
    if (!directAnfetaLink) return;
    setSavingLinkToNotion(true);
    setLinkSaveMessage("");
    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-activity-link",
          payload: { pageId: activity.pageId, linkUrl: directAnfetaLink },
        }),
      });
      const data = await res.json();
      if (data.success) {
        setLinkSaveMessage(data.message || "Enlace guardado en Notion.");
      } else if (data.reason === "schema_missing") {
        setLinkSaveMessage("No hay propiedad URL en Notion; el enlace quedó en tu portapapeles.");
        await handleCopyDirectLink();
      } else {
        setLinkSaveMessage(data.error || "No se pudo guardar en Notion.");
      }
    } catch (e) {
      setLinkSaveMessage(e instanceof Error ? e.message : "Error al conectar con Notion.");
    } finally {
      setSavingLinkToNotion(false);
    }
  };

  // Checklist Data State
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [checkFilter, setCheckFilter] = useState<"all" | "today" | "overdue" | "upcoming" | "backlog">("all");
  const [checkSearch, setCheckSearch] = useState("");
  const [collapsedCheckGroups, setCollapsedCheckGroups] = useState<Record<string, boolean>>({});
  const [selectedCheckIds, setSelectedCheckIds] = useState<string[]>([]);
  const [includeDatedPending, setIncludeDatedPending] = useState(false);
  const [batchDateValue, setBatchDateValue] = useState<string>("");
  const [checkSaving, setCheckSaving] = useState(false);
  const [advancingPhase, setAdvancingPhase] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
  const checkBusy = useRef(false);

  const toggleCheckSelection = useCallback((blockId: string) => {
    if (!blockId) return;
    setSelectedCheckIds((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId]
    );
  }, []);

  const effectiveTotal = activity.checklistTotal ?? 0;
  const effectiveCompleted = activity.checklistCompleted ?? 0;
  const effectiveToday = activity.todayChecklistCompleted ?? 0;
  const effectiveItems = activity.checklistItems || [];

  const checklistDay = displayDate || (activity.start ? mexicoDate(activity.start) : mexicoDate());
  const tomorrowDay = shiftMexicoDay(checklistDay, 1);

  useEffect(() => {
    setSelectedCheckIds([]);
    setBatchDateValue(checklistDay);
  }, [activity.pageId, checklistDay]);
  useEffect(() => {
    setCheckSearch("");
  }, [activity.pageId]);
  const hasCheckSearch = checkSearch.trim().length > 0;
  const searchedItems = useMemo(
    () => filterChecklistItems(effectiveItems, checkSearch),
    [effectiveItems, checkSearch]
  );
  const searchedDaily = useMemo(
    () => (hasCheckSearch ? dailyChecklist(searchedItems, checklistDay) : null),
    [hasCheckSearch, searchedItems, checklistDay]
  );
  const daily = dailyChecklist(effectiveItems, checklistDay);
  const cumulative = checklistTotals({
    checklistItems: effectiveItems,
    checklistTotal: effectiveTotal,
    checklistCompleted: effectiveCompleted,
  });
  const totalChecks = cumulative.total;
  const completedChecks = cumulative.done;
  const remainingGlobalChecks = Math.max(0, totalChecks - completedChecks);
  const pct = totalChecks > 0 ? Math.round((completedChecks / totalChecks) * 100) : 0;
  const todayPlanPct = daily.plannedTotal > 0 ? Math.round((daily.plannedDone / daily.plannedTotal) * 100) : 0;

  const toggleCheckItem = async (chk: any) => {
    if (!editable || checkBusy.current || !(chk.blockId || chk.id)) return;
    checkBusy.current = true;
    setCheckSaving(true);
    setCheckMessage("");
    try {
      const response = await offlineAwareFetch("/api/data", {
        action: "toggle-checklist",
        payload: {
          pageId: activity.pageId,
          blockId: chk.blockId || chk.id,
          checked: !chk.isChecked,
          expectedChecked: !!chk.isChecked,
          workDate: checklistDay,
          currentUser,
        },
      });
      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        throw new Error(
          data?.error ||
            data?.message ||
            (rawText && !rawText.trim().startsWith("<")
              ? rawText.slice(0, 220)
              : `Error HTTP ${response.status} al guardar el check en Notion.`)
        );
      }
      if (!data) {
        throw new Error("El servidor devolvió una respuesta vacía al programar el check.");
      }
      if (data.queued) {
        setCheckMessage("Guardado local; se sincronizará con Notion al conectar.");
        return;
      }
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Notion rechazó el check.");
      }
      const nextItems =
        data.stats?.checklistItems ||
        effectiveItems.map((i: any) =>
          (i.id || i.blockId) === (chk.id || chk.blockId)
            ? {
                ...i,
                isChecked: !chk.isChecked,
                markedAt: !chk.isChecked ? new Date().toISOString() : undefined,
                markingSource: !chk.isChecked ? "verified" : undefined,
              }
            : i
        );
      const nextSummary = dailyChecklist(nextItems, checklistDay);
      const updates = {
        checklistScanned: true,
        checklistTotal: data.stats?.checklistTotal ?? effectiveTotal,
        checklistCompleted: data.stats?.checklistCompleted ?? (effectiveCompleted + (chk.isChecked ? -1 : 1)),
        checklistItems: nextItems,
        todayChecklistCompleted: data.stats?.todayChecklistCompleted ?? effectiveToday,
        completedChecks: data.stats?.completedChecks || activity.completedChecks || [],
        completedForDay: data.stats?.completedForDay ?? nextSummary.completedForDay,
        pendingFutureChecksCount: data.stats?.pendingFutureChecksCount ?? nextSummary.pendingFutureCount,
        pendingCheckValidation: data.stats?.pendingCheckValidation ?? nextSummary.pendingCheckValidation,
        nextPlannedChecklistDate: data.stats?.nextPlannedChecklistDate ?? nextSummary.nextPlannedDate,
        ...(data.activity ? { title: data.activity.title, status: data.activity.status, ...(data.activity.serverModified ? { serverModified: data.activity.serverModified } : {}) } : {}),
      };
      onChecklistUpdated?.(activity.pageId, updates);
      anfetaSync.broadcast({ type: "ACTIVITY_UPDATED", confirmed: true, pageId: activity.pageId, updates });
      const toggledId = chk.blockId || chk.id;
      if (toggledId) {
        setSelectedCheckIds((prev) => prev.filter((id) => id !== toggledId));
      }
    } catch (e) {
      setCheckMessage(e instanceof Error ? e.message : "Error al guardar el check.");
    } finally {
      checkBusy.current = false;
      setCheckSaving(false);
    }
  };

  const planChecklistItems = async (blockIds: string[], plannedDate: string | null, onlyUnplanned = false, pendingOnly = false) => {
    const cleanIds = blockIds.filter(Boolean);
    if (!editable) {
      setCheckMessage("No tienes permiso para editar o programar checks en esta actividad.");
      return;
    }
    if (checkBusy.current) {
      setCheckMessage("Hay un guardado de checks en curso; espera un momento.");
      return;
    }
    if (cleanIds.length === 0) {
      setCheckMessage("No se encontró el identificador del bloque de Notion para programar este check.");
      return;
    }
    checkBusy.current = true;
    setCheckSaving(true);
    setCheckMessage("");
    let confirmedCount = 0;
    try {
      for (let offset = 0; offset < cleanIds.length; offset += 5) {
      const batchIds = cleanIds.slice(offset, offset + 5);
      const response = await offlineAwareFetch("/api/data", {
        action: "plan-checklist-item",
        payload: {
          pageId: activity.pageId,
          blockIds: batchIds,
          onlyUnplanned,
          pendingOnly,
          plannedDate,
          workDate: checklistDay,
          currentUser,
        },
      });
      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        throw new Error(
          data?.error ||
            data?.message ||
            (rawText && !rawText.trim().startsWith("<")
              ? rawText.slice(0, 220)
              : `Error HTTP ${response.status} al guardar el check en Notion.`)
        );
      }
      if (!data) {
        throw new Error("El servidor devolvió una respuesta vacía al programar el check.");
      }
      if (data.queued) {
        setCheckMessage(`${confirmedCount} checks confirmados. Este lote quedó localmente; los restantes no se enviaron. Revisa al reconectar antes de continuar.`);
        return;
      }
      if (!response.ok || !data.success) {
        throw new Error(data.error || "No se pudo guardar la fecha del check.");
      }
      const nextItems = Array.isArray(data.items)
        ? data.items
        : effectiveItems.map((i: any) =>
            batchIds.includes(i.blockId || i.id) ? { ...i, plannedDate: plannedDate || undefined } : i
          );
      const nextSummary = dailyChecklist(nextItems, checklistDay);
      const updates = {
        checklistScanned: true,
        checklistTotal: data.stats?.checklistTotal ?? effectiveTotal,
        checklistCompleted: data.stats?.checklistCompleted ?? effectiveCompleted,
        todayChecklistCompleted: data.stats?.todayChecklistCompleted ?? effectiveToday,
        checklistItems: nextItems,
        completedForDay: data.stats?.completedForDay ?? nextSummary.completedForDay,
        pendingFutureChecksCount: data.stats?.pendingFutureChecksCount ?? nextSummary.pendingFutureCount,
        pendingCheckValidation: data.stats?.pendingCheckValidation ?? nextSummary.pendingCheckValidation,
        nextPlannedChecklistDate: data.stats?.nextPlannedChecklistDate ?? nextSummary.nextPlannedDate,
        ...(data.activity ? { title: data.activity.title, status: data.activity.status, ...(data.activity.serverModified ? { serverModified: data.activity.serverModified } : {}) } : {}),
      };
      onChecklistUpdated?.(activity.pageId, updates);
      anfetaSync.broadcast({ type: "ACTIVITY_UPDATED", confirmed: true, pageId: activity.pageId, updates });
      setSelectedCheckIds((prev) => prev.filter((id) => !batchIds.includes(id)));
      confirmedCount += data.appliedCount ?? batchIds.length;
      setCheckMessage(`Confirmados ${confirmedCount} de ${cleanIds.length} checks…`);
      }
      setCheckMessage(
        plannedDate
          ? `${confirmedCount} checks programados para ${plannedDate}.`
          : "Fecha del check limpiada."
      );
    } catch (e) {
      const reason = e instanceof Error ? e.message : "No se pudo programar el check.";
      setCheckMessage(
        confirmedCount > 0
          ? `${confirmedCount} checks confirmados. ${reason} Los lotes restantes no se enviaron; actualiza antes de reintentar.`
          : `Error al guardar en Notion: ${reason}`
      );
    } finally {
      checkBusy.current = false;
      setCheckSaving(false);
    }
  };

  const handleCompleteDayAndAdvance = async (advance = true) => {
    if (!editable || checkBusy.current || advancingPhase) return;
    checkBusy.current = true;
    setAdvancingPhase(true);
    setCheckMessage("");
    try {
      const targetDate = daily.nextPlannedDate || tomorrowDay;
      const response = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: advance ? "complete-day-and-advance" : "confirm-activity-day",
          payload: {
            pageId: activity.pageId,
            workDate: checklistDay,
            targetDate,
            currentUser,
          },
        }),
      });
      const rawText = await response.text();
      let data: any = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        throw new Error(
          data?.error ||
            data?.message ||
            (rawText && !rawText.trim().startsWith("<")
              ? rawText.slice(0, 220)
              : `Error HTTP ${response.status} al guardar el check en Notion.`)
        );
      }
      if (!data) {
        throw new Error("El servidor devolvió una respuesta vacía al programar el check.");
      }
      if (!response.ok || !data.success) {
        throw new Error(data.error || "No se pudo cerrar la fase de hoy.");
      }
      if (!advance && data.stats) {
        onChecklistUpdated?.(activity.pageId, data.stats);
        anfetaSync.broadcast({type:"ACTIVITY_UPDATED",confirmed:true,pageId:activity.pageId,updates:data.stats});
      }
      if (data.movedActivity) {
        anfetaSync.broadcast({
          type: "ACTIVITY_UPDATED",
          confirmed: true,
          pageId: activity.pageId,
          updates: data.movedActivity,
        });
        onDayPhaseCompleted?.({
          movedActivity: data.movedActivity,
          snapshotActivity: data.snapshotActivity || null,
          originalPageId: activity.pageId,
        });
      }
      setCheckMessage(
        advance ? `Fase guardada en ${checklistDay} y actividad movida al ${data.targetDate || targetDate}. ${data.warning || ""}` : `Cierre de hoy confirmado. ${data.warning || "Aviso guardado para John. El horario se conserva."}`
      );
    } catch (e) {
      setCheckMessage(e instanceof Error ? e.message : "No se pudo cerrar la fase de hoy.");
    } finally {
      checkBusy.current = false;
      setAdvancingPhase(false);
    }
  };

  // FTF Verification
  const [ftfSaving, setFtfSaving] = useState(false);
  const [ftfMessage, setFtfMessage] = useState("");
  const ftfBusy = useRef(false);

  const handleToggleFtf = async (checked: boolean) => {
    if (ftfBusy.current || !onUpdateActivity) return;
    ftfBusy.current = true;
    setFtfSaving(true);
    setFtfMessage("");
    try {
      const saved = await onUpdateActivity(activity.pageId, {
        ftfVerified: checked,
        expectedFtfVerified: !!activity.ftfVerified,
      });
      setFtfMessage(
        saved === false
          ? "No se confirmó la verificación FTF."
          : checked
          ? "Pasos revisados: actividad entendida."
          : "Se retiró la verificación FTF."
      );
    } catch (error) {
      setFtfMessage(error instanceof Error ? error.message : "Error al actualizar FTF.");
    } finally {
      ftfBusy.current = false;
      setFtfSaving(false);
    }
  };

  // Review & Return Modals
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);

  // Presentation metadata
  const typeLabel = calendarType(rawTitle, activity.domain);
  const isUrgent = calendarUrgent(rawTitle);
  const priority = titlePriority(rawTitle, activity.person) || "11";
  const priorityLabel = priority === "00" ? "Urgente" : priority === "11" ? "Primaria" : priority === "22" ? "Secundaria" : "Práctica";
  const domain = calendarDomain(rawTitle, activity.domain) || activity.domain || "general";
  const monthTagMatch = rawTitle.match(/\[?\d{2,4}(?:ENER|FEBR|MARZ|ABRI|MAYO|JUNI|JULI|AGOS|SEPT|OCTU|NOVI|DICI|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\]?/i);
  const monthTag = monthTagMatch ? monthTagMatch[0].replace(/[\[\]]/g, "") : null;
  const isCompleted = workflowState(activity.status, rawTitle) === "completed";
  const isReview = workflowState(activity.status, rawTitle) === "review";
  const isSuspended = workflowState(activity.status, rawTitle) === "suspended";
  const reviewTarget = isReview
    ? (activity.reviewFlow?.ReviewAssignee && normalizePerson(String(activity.reviewFlow.ReviewAssignee)) !== "Sin asignar"
        ? normalizePerson(String(activity.reviewFlow.ReviewAssignee))
        : currentReviewTagPerson(rawTitle, activity.status || ""))
    : "";
  const conflict = detectActivityConflict({
    name: rawTitle,
    title: rawTitle,
    updateStatus: activity.status,
    status: activity.status,
    assignedPerson: activity.person,
    person: activity.person,
  });

  const durationMinutes = useMemo(() => {
    if (!activity.start || !activity.end) return null;
    const s = Date.parse(activity.start);
    const e = Date.parse(activity.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
    return Math.round((e - s) / 60000);
  }, [activity.start, activity.end]);

  const durationFormatted = durationMinutes !== null ? `${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60 ? `${durationMinutes % 60}m` : ""}`.trim() : "";

  // Style positioning con clamp seguro a la pantalla (sin cortarse arriba ni abajo)
  const fallbackTop = resolveModalInitialTop(posConfig, viewport.h, preferredMaxHeight);
  const hoverBounds = hoverPos
    ? clampModalBounds(
        hoverPos.x,
        posConfig.mode === "center" ? hoverPos.y : fallbackTop,
        expectedWidth,
        viewport.w,
        viewport.h
      )
    : clampModalBounds(
        Math.round((viewport.w - expectedWidth) / 2),
        fallbackTop,
        expectedWidth,
        viewport.w,
        viewport.h
      );

  const activeTop = isPinned ? (isNarrowScreen ? 8 : position.y) : isNarrowScreen ? 8 : hoverBounds.y;
  const activeLeft = isPinned ? (isNarrowScreen ? 8 : position.x) : isNarrowScreen ? 8 : hoverBounds.x;
  const computedMaxHeight = Math.max(
    240,
    Math.min(preferredMaxHeight, viewport.h - activeTop - 12)
  );

  const resizeDrag = useRef<{
    edge: "r" | "l" | "b" | "br";
    startX: number;
    startY: number;
    startW: number;
    startH: number;
    startLeft: number;
    latest: { w: number; h: number } | null;
  } | null>(null);

  const handleResizePointerDown = (edge: "r" | "l" | "b" | "br") => (e: React.PointerEvent) => {
    if (isNarrowScreen) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = modalRef.current?.getBoundingClientRect();
    resizeDrag.current = {
      edge,
      startX: e.clientX,
      startY: e.clientY,
      startW: rect?.width || expectedWidth,
      startH: rect?.height || computedMaxHeight,
      startLeft: activeLeft,
      latest: null,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: React.PointerEvent) => {
    const st = resizeDrag.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    let nextW = st.startW;
    let nextH = st.startH;
    if (st.edge === "r" || st.edge === "br") {
      nextW = Math.min(viewport.w - st.startLeft - 8, Math.max(360, st.startW + dx));
    } else if (st.edge === "l") {
      const maxExpandLeft = st.startLeft - 8;
      const clampedDx = Math.max(-maxExpandLeft, Math.min(st.startW - 360, dx));
      nextW = st.startW - clampedDx;
      hasManuallyMoved.current = true;
      setPosition((prev) => ({ ...prev, x: Math.round(st.startLeft + clampedDx) }));
    }
    if (st.edge === "b" || st.edge === "br") {
      nextH = Math.min(viewport.h - activeTop - 8, Math.max(300, st.startH + dy));
    }
    const rounded = { w: Math.round(nextW), h: Math.round(nextH) };
    st.latest = rounded;
    setCustomSize(rounded);
  };

  const handleResizePointerUp = (e: React.PointerEvent) => {
    const st = resizeDrag.current;
    if (!st) return;
    if (st.latest) {
      try {
        localStorage.setItem("anfeta_preview_custom_size", JSON.stringify(st.latest));
      } catch {}
    }
    resizeDrag.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleToggleMaximize = () => {
    const isMax = Boolean(customSize && customSize.w >= viewport.w - 40 && customSize.h >= viewport.h - 40);
    if (isMax) {
      setCustomSize(null);
      try {
        localStorage.removeItem("anfeta_preview_custom_size");
      } catch {}
      return;
    }
    const next = { w: Math.max(420, viewport.w - 24), h: Math.max(360, viewport.h - 24) };
    hasManuallyMoved.current = true;
    setPosition({ x: 12, y: 12 });
    setCustomSize(next);
    try {
      localStorage.setItem("anfeta_preview_custom_size", JSON.stringify(next));
    } catch {}
  };

  const stylePos: React.CSSProperties = {
    top: `${activeTop}px`,
    left: `${activeLeft}px`,
    width: `${expectedWidth}px`,
    maxWidth: "calc(100vw - 16px)",
    maxHeight: `${computedMaxHeight}px`,
    ...(customSize && !isNarrowScreen ? { height: `${computedMaxHeight}px` } : {}),
  };

  const modalContent = (
    <>
      {isPinned && (
        <div
          data-activity-modal-backdrop="true"
          onClick={handleRequestClose}
          aria-hidden="true"
          className="fixed inset-0 z-[299] bg-black/40 backdrop-blur-[1px]"
        />
      )}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal={isPinned ? "true" : undefined}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onClick={(e) => e.stopPropagation()}
        data-activity-card="true"
        data-activity-modal={isPinned ? "pinned" : "hover"}
        data-activity-orientation={effectiveHorizontal ? "horizontal" : "vertical"}
        style={stylePos}
        className={`fixed ${isPinned ? "z-[300]" : "z-[290]"} rounded-xl border border-[#2B3B4E] bg-[#0E1520]/98 backdrop-blur-md shadow-2xl text-xs text-[#E2E8F0] pointer-events-auto animate-in fade-in zoom-in-95 flex flex-col overflow-hidden`}
      >
        {/* ================= HEADER BAR (DRAGGABLE, ALWAYS VISIBLE) ================= */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`shrink-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 border-b border-[#223246] bg-[#121A26] select-none ${
            isPinned && !isNarrowScreen ? "cursor-grab active:cursor-grabbing" : "cursor-default"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {isPinned && !isNarrowScreen && (
              <span title="Arrastrar ventana desde aquí" className="text-slate-500 hover:text-cyan-400 shrink-0">
                <GripHorizontal className="w-4 h-4" />
              </span>
            )}
            <WorkflowStageBadge status={activity.status} title={rawTitle} />
            {typeLabel && (
              <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold font-mono tracking-wider border bg-[#1E293B] border-[#38BDF8]/40 text-[#38BDF8]">
                {typeLabel}
              </span>
            )}
            {monthTag && (
              <span className="hidden sm:inline-block shrink-0 px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                {monthTag}
              </span>
            )}
            {isUrgent && (
              <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-950 text-rose-200 border border-rose-800">
                URG
              </span>
            )}
            <span className="font-mono font-bold text-[11px] text-[#38BDF8] truncate min-w-0" title={domain}>
              {domain}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Orientation Toggle: Horizontal (2 columnas) vs Vertical (1 columna) */}
            {!isNarrowScreen && (
              <div
                className="flex items-center rounded border border-[#253549] bg-[#0E1520] p-0.5 text-[9.5px] font-medium"
                title="Cambiar orientación de la ventana (aplica en modo hover y fijado)"
              >
                <button
                  type="button"
                  onClick={() => handleToggleOrientation("vertical")}
                  aria-pressed={orientation === "vertical"}
                  title="Modo vertical (1 columna compacta)"
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                    orientation === "vertical"
                      ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Rows2 className="w-3 h-3" />
                  <span className="hidden lg:inline">Vert</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleOrientation("horizontal")}
                  aria-pressed={orientation === "horizontal"}
                  title="Modo horizontal (2 columnas lado a lado, más cómodo en laptops)"
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                    orientation === "horizontal"
                      ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Columns2 className="w-3 h-3" />
                  <span className="hidden lg:inline">Horiz</span>
                </button>
              </div>
            )}

            {/* Size Selector S / M / L / XL + Max */}
            {!isNarrowScreen && (
              <div className="flex items-center rounded border border-[#253549] bg-[#0E1520] p-0.5 text-[9.5px] font-mono">
                {(["small", "medium", "large", "xl"] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => handleSizeChange(sz)}
                    title={`Tamaño ${sz === "small" ? "S (Compacto)" : sz === "large" ? "L (Grande)" : sz === "xl" ? "XL (Extra)" : "M (Normal)"}`}
                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                      !customSize && size === sz
                        ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {sz === "small" ? "S" : sz === "large" ? "L" : sz === "xl" ? "XL" : "M"}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleToggleMaximize}
                  title="Expandir / restaurar ventana al máximo"
                  className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                    customSize && customSize.w >= viewport.w - 40
                      ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  ⤢
                </button>
              </div>
            )}

            {/* In hover mode: Pin button */}
            {!isPinned && onPin && (
              <button
                type="button"
                onClick={onPin}
                title="Fijar ventana flotante en el calendario"
                className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950/80 border border-cyan-700 text-cyan-300 hover:bg-cyan-900 text-[10px] font-medium transition-colors cursor-pointer"
              >
                <Pin className="w-3 h-3" />
                <span>Fijar</span>
              </button>
            )}

            {/* Botón de cierre siempre visible en ambos modos (fijado y hover) */}
            <button
              type="button"
              aria-label="Cerrar ventana"
              onClick={handleRequestClose}
              title="Cerrar (Esc)"
              className="p-1 rounded bg-slate-800/80 border border-slate-700 text-slate-200 hover:text-white hover:bg-rose-600/80 hover:border-rose-400 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ================= SCROLLABLE CONTENT BODY (VERTICAL OR HORIZONTAL 2-COL) ================= */}
        <div
          className={
            effectiveHorizontal
              ? "flex-1 min-h-0 flex flex-row overflow-hidden"
              : "flex-1 min-h-0 overflow-y-auto p-3 space-y-3 scrollbar-thin"
          }
        >
          <div
            className={
              effectiveHorizontal
                ? "w-[43%] shrink-0 overflow-y-auto p-3 space-y-2.5 border-r border-[#1E2E40] scrollbar-thin"
                : "space-y-3"
            }
          >
          {/* Conflict Alert Banner if any */}
          {conflict && (
            <div className="flex items-center gap-2 p-2 rounded-lg bg-amber-950/70 border border-amber-600/60 text-amber-200 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              <span className="flex-1">{conflict.description}</span>
            </div>
          )}

                    {activity.isReviewMirror && (
            <div className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs shadow-sm ${
              activity.isDaySnapshot
                ? "bg-emerald-950/60 border-emerald-600/70 text-emerald-100"
                : "bg-cyan-950/60 border-cyan-600/70 text-cyan-200"
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                <span className={`shrink-0 font-bold px-1.5 py-0.5 rounded border text-[10px] uppercase ${
                  activity.isDaySnapshot
                    ? "bg-emerald-900 border-emerald-500 text-emerald-100"
                    : "bg-cyan-900 border-cyan-500 text-cyan-100"
                }`}>
                  {activity.isDaySnapshot ? "Fase del día" : activity.isHandoffMirror ? "Transferida" : "Copia Revisión"}
                </span>
                <span className="truncate">
                  {activity.isDaySnapshot
                    ? activity.daySnapshotSummary || `Copia visual de solo lectura (${activity.daySnapshotDate || checklistDay}).`
                    : "Copia visual de seguimiento. La actividad original está con su revisor."}
                </span>
              </div>
              {activity.pageUrl && (
                <a
                  href={activity.pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 flex items-center gap-1 font-semibold text-cyan-300 hover:text-white underline text-[11px]"
                  title="Abrir la actividad original en Notion"
                >
                  <span>Ver original</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* ================= 4-LINE STRUCTURED PRESENTATION & EDITING ================= */}
          <div className="rounded-xl bg-[#131D2A] border border-[#213244] p-3 space-y-2 text-xs">
            {/* Line 1: State & Priority & Type */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C2C3D] pb-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400">Estado:</span>
                <ActivityStatusSelect
                  pageId={activity.pageId}
                  status={activity.status}
                  disabled={!editable || !!activity.isReviewMirror}
                  onReview={() => setShowReviewModal(true)}
                  onSave={async (newStatus: string) => {
                    await onUpdateActivity?.(activity.pageId, { status: newStatus });
                  }}
                />
                {isReview && !activity.isReviewMirror && (
                  <span
                    title={reviewTarget ? `Enviada a revisión con ${reviewTarget} (notificada en Pendientes)` : "Enviada a revisión"}
                    className="inline-flex items-center gap-1 rounded border border-sky-500/60 bg-sky-950/75 px-2 py-0.5 text-[10.5px] font-semibold text-sky-200"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                    <span>{reviewTarget ? `En revisión → ${reviewTarget}` : "En revisión"}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-400">Prioridad:</span>
                <span
                  className={`font-semibold px-1.5 py-0.5 rounded font-mono ${
                    priority === "00"
                      ? "bg-rose-950 text-rose-300 border border-rose-800"
                      : priority === "11"
                      ? "bg-amber-950 text-amber-300 border border-amber-800"
                      : priority === "22"
                      ? "bg-sky-950 text-sky-300 border border-sky-800"
                      : "bg-slate-800 text-slate-300"
                  }`}
                >
                  {priorityLabel} ({priority})
                </span>
              </div>
            </div>

            {/* Line 2: Clean Name / Editable Description */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400">
                  Descripción de la Actividad:
                </span>
                {editable && !activity.isReviewMirror && !isEditingDescription && (
                  <button
                    type="button"
                    onClick={() => setIsEditingDescription(true)}
                    className="flex items-center gap-1 text-[10px] text-cyan-400 hover:text-cyan-200 underline cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Editar nombre</span>
                  </button>
                )}
              </div>

              {!isEditingDescription ? (
                <div
                  onDoubleClick={() => editable && setIsEditingDescription(true)}
                  className="font-semibold text-slate-100 text-sm leading-snug break-words"
                  title="Doble clic para editar la descripción"
                >
                  {calendarDisplayTitle(rawTitle,domain)}
                </div>
              ) : (
                <div className="space-y-2 pt-1 animate-in fade-in duration-150">
                  <input
                    type="text"
                    value={editedDescriptionText}
                    onChange={(e) => setEditedDescriptionText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveDescription();
                      if (e.key === "Escape") {
                        setEditedDescriptionText(currentDescription);
                        setIsEditingDescription(false);
                      }
                    }}
                    placeholder="Escribe la descripción de la actividad…"
                    className="w-full rounded-lg border border-cyan-700 bg-[#0B1119] px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
                    autoFocus
                  />
                  {previewRebuiltTitle && previewRebuiltTitle !== rawTitle && (
                    <div className="rounded bg-slate-900/80 p-1.5 text-[10px] font-mono text-cyan-300 border border-cyan-950">
                      <span className="text-slate-400">Vista previa del título: </span>
                      {previewRebuiltTitle}
                    </div>
                  )}
                  {editError && <p className="text-[11px] text-rose-300">{editError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={editSaving}
                      onClick={() => {
                        setEditedDescriptionText(currentDescription);
                        setIsEditingDescription(false);
                      }}
                      className="px-2.5 py-1 rounded text-xs text-slate-400 hover:text-white border border-slate-700"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={editSaving}
                      onClick={handleSaveDescription}
                      className="px-3 py-1 rounded text-xs font-bold bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-50"
                    >
                      {editSaving ? "Guardando…" : "Guardar nombre"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Line 3: Assignee & Schedule & Notion Link */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-[#1C2C3D]">
              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400 text-[10.5px]">Responsable:</span>
                <QuickAssigneeSelect
                  activity={activity}
                  currentUser={currentUser}
                  onConfirm={(updates) => onUpdateActivity?.(activity.pageId, updates)}
                />
              </div>

              <div className="flex items-center justify-between text-slate-300">
                <span className="text-slate-400 text-[10.5px]">Horario:</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-cyan-300 font-semibold text-[11px]">
                    {activity.start ? (
                      <>
                        {calendarTime(activity.start)}
                        {activity.end ? ` – ${calendarTime(activity.end)}` : ""}
                        {durationFormatted ? ` (${durationFormatted})` : ""}
                      </>
                    ) : (
                      <span className="text-slate-400 font-sans italic text-[10.5px]">Sin fecha programada</span>
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Line 4: Direct Link & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1C2C3D]/80 text-[10.5px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(() => {
                  const wppMatch = matchWhatsappActivity(rawTitle);
                  const primaryWpp = wppMatch.groups[0];
                  return (
                    <button
                      type="button"
                      onClick={() => openActivityWhatsapp(rawTitle, primaryWpp)}
                      title={
                        primaryWpp
                          ? `Abrir grupo WhatsApp: ${primaryWpp.name}`
                          : "Buscar grupo de esta actividad en WhatsApp Web"
                      }
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded border font-semibold transition-colors cursor-pointer ${
                        primaryWpp
                          ? "bg-[#25D366]/20 border-[#25D366]/75 text-[#86EFAC] hover:bg-[#25D366]/35 hover:text-white shadow-[0_0_8px_rgba(37,211,102,0.25)]"
                          : "bg-[#13251E] border-[#25D366]/40 text-emerald-200 hover:bg-[#193528]"
                      }`}
                    >
                      <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate max-w-[180px]">
                        {primaryWpp ? "Abrir WhatsApp" : "Buscar en WhatsApp"}
                      </span>
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={handleCopyDirectLink}
                  title="Copiar enlace único estable de esta actividad para abrir directamente en ANFETA"
                  className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors cursor-pointer ${
                    copiedLink
                      ? "bg-emerald-950/80 border-emerald-500 text-emerald-300 font-bold"
                      : "bg-[#182638] border-[#29425E] text-cyan-300 hover:bg-[#1E324A]"
                  }`}
                >
                  {copiedLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Link2 className="w-3 h-3" />}
                  <span>{copiedLink ? "¡Enlace copiado!" : "Copiar enlace de ANFETA"}</span>
                </button>

                <button
                  type="button"
                  disabled={savingLinkToNotion}
                  onClick={handleSaveLinkToNotion}
                  title="Guardar este enlace de ANFETA en una propiedad URL de la página de Notion"
                  className="flex items-center gap-1 px-2 py-1 rounded border border-[#23384D] bg-[#111A24] text-slate-300 hover:text-white text-[10px] cursor-pointer"
                >
                  <Bookmark className="w-3 h-3 text-sky-400" />
                  <span>{savingLinkToNotion ? "Guardando…" : "Guardar en Notion"}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => openNotionPage(notionPageUrl(activity))}
                className="flex items-center gap-1 text-sky-400 hover:text-sky-200 font-medium cursor-pointer"
              >
                <span>Abrir en Notion</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            {linkSaveMessage && (
              <p className="text-[10px] text-cyan-200 font-mono pt-1">{linkSaveMessage}</p>
            )}
          </div>

          {/* ================= FTF PASOS VERIFICADOS CHECKBOX ================= */}
          <label
            className={`flex items-start gap-2.5 rounded-lg border p-2.5 transition-colors ${
              activity.ftfVerified
                ? "border-emerald-500/70 bg-emerald-950/40"
                : "border-slate-700 bg-slate-900/40"
            }`}
          >
            <input
              type="checkbox"
              aria-label="Pasos FTF verificados para hoy"
              checked={!!activity.ftfVerified}
              disabled={!editable || !activity.ftfAvailable || ftfSaving || !onUpdateActivity}
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-400"
              onChange={(e) => void handleToggleFtf(e.target.checked)}
            />
            <div className="flex-1 min-w-0">
              <span
                className={`block font-semibold text-xs ${
                  activity.ftfVerified ? "text-emerald-300" : "text-slate-200"
                }`}
              >
                {ftfSaving ? "Guardando…" : "Pasos revisados y actividad entendida"}
              </span>
              <span className="mt-0.5 block text-[10px] text-slate-400 leading-relaxed">
                {activity.ftfAvailable
                  ? "Activa la verificación FTF diaria para marcar los pasos como comprendidos."
                  : "Esta página no cuenta con la casilla FTF en su esquema de Notion."}
              </span>
              {ftfMessage && <p className="text-[10px] text-cyan-200 pt-1">{ftfMessage}</p>}
            </div>
          </label>

          {/* ================= GRUPOS DE WHATSAPP (DETECCIÓN AUTOMÁTICA) ================= */}
          <ActivityWhatsappGroups title={rawTitle} currentUser={currentUser} />

          {/* ================= DEBATES DE NOTION (COMENTARIOS INTERNOS + @MENCIONES) ================= */}
          {activity.pageId && (
            <NotionDebatesPanel
              pageId={activity.pageId}
              pageTitle={rawTitle}
              pageUrl={activity.pageUrl}
              currentUser={currentUser}
              compact={true}
              defaultOpen={true}
              maxHeightClass="max-h-[220px]"
            />
          )}

          {/* ================= REVIEW FLOW CONTROLS ================= */}
          <ReturnedObservations activity={activity} />
          {isReview && !activity.isReviewMirror && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!editable}
                onClick={() => setShowReturnModal(true)}
                className="rounded border border-amber-600 bg-amber-950/60 p-2 text-xs font-semibold text-amber-200 hover:bg-amber-900 transition-colors disabled:opacity-40"
              >
                ↩ Regresar a responsable
              </button>
              <button
                type="button"
                disabled={!editable}
                onClick={() => void onUpdateActivity?.(activity.pageId, { status: "zREVISION" })}
                className="rounded border border-emerald-700 bg-emerald-950/60 p-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-900 transition-colors disabled:opacity-40"
              >
                ✓ Terminar revisión (Aprobar)
              </button>
            </div>
          )}

          </div>

          {/* ================= RIGHT PANE (OR LOWER SECTION IN VERTICAL): TABS + CONTENT ================= */}
          <div
            className={
              effectiveHorizontal
                ? "flex-1 min-w-0 flex flex-col overflow-hidden"
                : "space-y-2.5"
            }
          >
          {/* ================= TABS NAVIGATION ================= */}
          <div
            className={`flex items-center gap-1 border-b border-[#223246] overflow-x-auto scrollbar-none ${
              effectiveHorizontal ? "shrink-0 px-3 pt-2 bg-[#0D141F]" : "pt-1"
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab("checklist")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === "checklist"
                  ? "border-cyan-400 text-cyan-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>Checklist ({totalChecks})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("content")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === "content"
                  ? "border-cyan-400 text-cyan-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Contenido & Medios</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("notes")}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === "notes"
                  ? "border-cyan-400 text-cyan-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Observaciones</span>
            </button>
          </div>

          <div
            className={
              effectiveHorizontal
                ? "flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 scrollbar-thin"
                : "space-y-2.5"
            }
          >
          {/* ================= TAB 1: CHECKLIST ================= */}
          {activeTab === "checklist" && (
            <div className="space-y-2.5">
              {totalChecks > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300 font-semibold flex items-center gap-1">
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                      Progreso de tareas en Notion:
                    </span>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-emerald-400 font-bold">
                        {completedChecks} / {totalChecks} ({pct}%)
                      </span>
                      {effectiveToday > 0 && (
                        <span className="px-1.5 py-0.2 text-[9px] font-bold rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300">
                          +{effectiveToday} hoy
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0D1520]">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {/* Meta de hoy + Advertencia de checks futuros */}
                  {(daily.hasDailyPlan || activity.completedForDay || activity.isDaySnapshot) && (
                    <div className="rounded-lg border border-[#1E3448] bg-[#0B1420] p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-semibold text-cyan-200">
                          Meta de hoy ({checklistDay}): {daily.plannedDone} / {daily.plannedTotal || daily.done} ({daily.hasDailyPlan ? `${todayPlanPct}%` : '100%'})
                        </span>
                        {(daily.completedForDay || activity.completedForDay || activity.isDaySnapshot) && (
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                              (daily.pendingFutureCount > 0 || activity.pendingCheckValidation)
                                ? "border-amber-500/60 bg-amber-950/70 text-amber-200"
                                : "border-emerald-500/60 bg-emerald-950/70 text-emerald-200"
                            }`}
                          >
                            {(daily.pendingFutureCount > 0 || activity.pendingCheckValidation)
                              ? `✓ Terminado por hoy · Pendiente validar ${daily.pendingFutureCount || activity.pendingFutureChecksCount || remainingGlobalChecks} futuros`
                              : "✓ Terminado por hoy"}
                          </span>
                        )}
                      </div>
                      {daily.hasDailyPlan && (
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[#132030]">
                          <div
                            className={`h-full transition-all duration-300 ${
                              daily.completedForDay ? "bg-emerald-400" : "bg-cyan-400"
                            }`}
                            style={{ width: `${todayPlanPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Filtros y ayuda rápida para planificar checks largos */}
                  {(() => {
                    const isItemCompletedOrPlannedToday = (item: any) => {
                      const p = item.plannedDate ? String(item.plannedDate).slice(0, 10) : "";
                      if (p === checklistDay) return true;
                      if (!item.isChecked) return false;
                      const m = item.markedAt ? mexicoDate(item.markedAt) : "";
                      const c = item.createdAt ? mexicoDate(item.createdAt) : "";
                      return m === checklistDay || c === checklistDay;
                    };
                    const isItemOverdue = (item: any) => {
                      const p = item.plannedDate ? String(item.plannedDate).slice(0, 10) : "";
                      return Boolean(!item.isChecked && p && p < checklistDay);
                    };
                    const todayFilterCount = effectiveItems.filter(isItemCompletedOrPlannedToday).length;
                    const overdueFilterCount = effectiveItems.filter(isItemOverdue).length;
                    const validSelectedIds = selectedCheckIds.filter((id) =>
                      effectiveItems.some((item: any) => (item.blockId || item.id) === id)
                    );
                    const batchSelectableBacklog = daily.backlogPending
                      .map((i: any) => i.blockId || i.id)
                      .filter(Boolean);
                    const batchSelectablePending = effectiveItems
                      .filter((i: any) => !i.isChecked)
                      .map((i: any) => i.blockId || i.id)
                      .filter(Boolean);
                    return (
                  <div className="space-y-1.5">
                    {editable && !activity.isDaySnapshot && !activity.isReviewMirror && !activity.isHandoffMirror && <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={checkSaving || !effectiveItems.some((i:any)=>!i.isChecked && (includeDatedPending || !i.plannedDate))} onClick={()=>void planChecklistItems(effectiveItems.filter((i:any)=>!i.isChecked && (includeDatedPending || !i.plannedDate)).map((i:any)=>i.blockId || i.id),checklistDay,!includeDatedPending,true)} className="rounded border border-cyan-500 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40">{includeDatedPending ? "Todos los pendientes para hoy" : "Todos sin fecha para hoy"}</button>
                      <label className="flex items-center gap-2 text-[11px] text-slate-300"><input type="checkbox" disabled={checkSaving} checked={includeDatedPending} onChange={e=>setIncludeDatedPending(e.target.checked)}/>Incluir pendientes que ya tienen fecha</label>
                      <p className="w-full text-[10px] text-slate-400">{includeDatedPending ? `Se cambiará a hoy la fecha de ${effectiveItems.filter((i:any)=>!i.isChecked && i.plannedDate && i.plannedDate!==checklistDay).length} pendientes programados. Los completados se conservan.` : "Conserva los completados y las fechas ya asignadas."} Puedes cambiar después algunos a mañana.</p>
                      <details className="w-full text-xs text-violet-200"><summary className="cursor-pointer">Ayuda para organizar los pasos en Notion</summary><p className="select-text mt-2 text-slate-300">Convierte únicamente las tareas pendientes en casillas de verificación sin marcar. Conserva los checks completados, los textos, enlaces, imágenes y demás contenido. A las tareas pendientes sin fecha agrega al final la fecha de hoy en formato YYYY-MM-DD; conserva las fechas ya asignadas. Agrupa los checks por su fecha en desplegables con fecha fija y deja sin fecha los que no deban programarse todavía. Revisa la propuesta antes de aplicarla.</p></details>
                    </div>}
                    {editable&&!activity.isDaySnapshot&&!activity.isReviewMirror&&!activity.isHandoffMirror&&<ChecklistGroupingControl key={activity.pageId} pageId={activity.pageId} workDate={checklistDay} onBusyChange={value=>{checkBusy.current=value;setCheckSaving(value);}} onUpdated={stats=>{setSelectedCheckIds([]);onChecklistUpdated?.(activity.pageId,stats);anfetaSync.broadcast({type:'ACTIVITY_UPDATED',confirmed:true,pageId:activity.pageId,updates:stats});}}/>}
                    {/* Buscador de checks dentro del modal */}
                    <div className="relative flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={checkSearch}
                          onChange={(e) => setCheckSearch(e.target.value)}
                          placeholder="Buscar check por texto o fecha (ej. 25/11)…"
                          aria-label="Buscar checks dentro de la actividad"
                          className="w-full rounded-lg border border-[#223549] bg-[#0B121B] pl-8 pr-16 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/80 focus:outline-none"
                        />
                        {hasCheckSearch && (
                          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                            <span className="text-[9.5px] font-mono text-cyan-300 bg-cyan-950/70 border border-cyan-500/30 rounded px-1 py-0.2">
                              {searchedItems.length}/{effectiveItems.length}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCheckSearch("")}
                              aria-label="Limpiar búsqueda de checks"
                              title="Limpiar búsqueda"
                              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {([
                          { id: "all", label: `Todos (${effectiveItems.length})` },
                          { id: "today", label: `Para hoy (${todayFilterCount})` },
                          ...(overdueFilterCount > 0
                            ? [{ id: "overdue" as const, label: `Atrasados (${overdueFilterCount})` }]
                            : []),
                          { id: "upcoming", label: `Próximas (${daily.upcomingPending.length})` },
                          { id: "backlog", label: `Sin fecha (${daily.backlogPending.length})` },
                        ] as const).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setCheckFilter(tab.id)}
                            className={`px-2 py-0.5 rounded border font-mono transition-colors cursor-pointer ${
                              checkFilter === tab.id
                                ? tab.id === "overdue"
                                  ? "border-rose-400 bg-rose-950/80 text-rose-200 font-semibold"
                                  : "border-cyan-400 bg-cyan-950/80 text-cyan-200 font-semibold"
                                : tab.id === "overdue"
                                  ? "border-rose-500/40 bg-rose-950/30 text-rose-300 hover:border-rose-400"
                                  : "border-[#223549] bg-[#0D1622] text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {editable && !activity.isDaySnapshot && (batchSelectablePending.length > 0 || validSelectedIds.length > 0) && (
                        <div className="flex flex-wrap items-center gap-1">
                          {batchSelectableBacklog.length > 0 && validSelectedIds.length === 0 && (
                            <button
                              type="button"
                              disabled={checkSaving}
                              onClick={() => setSelectedCheckIds(batchSelectableBacklog)}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-[#0D1622] hover:border-cyan-500/70 text-slate-200 font-mono transition-colors cursor-pointer disabled:opacity-40"
                              title="Seleccionar todos los checks pendientes sin fecha para programarlos en lote"
                            >
                              Sel. sin fecha ({batchSelectableBacklog.length})
                            </button>
                          )}
                          {batchSelectablePending.length > 0 && validSelectedIds.length < batchSelectablePending.length && (
                            <button
                              type="button"
                              disabled={checkSaving}
                              onClick={() => setSelectedCheckIds(batchSelectablePending)}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-[#0D1622] hover:border-cyan-500/70 text-slate-300 font-mono transition-colors cursor-pointer disabled:opacity-40"
                              title="Seleccionar todos los checks pendientes para cambiar su fecha en lote"
                            >
                              Sel. pendientes ({batchSelectablePending.length})
                            </button>
                          )}
                          {daily.backlogPending.length > 0 && (
                            <button
                              type="button"
                              disabled={checkSaving}
                              onClick={() =>
                                void planChecklistItems(
                                  daily.backlogPending.slice(0, 5).map((i) => i.blockId || i.id),
                                  checklistDay
                                )
                              }
                              className="px-2 py-0.5 rounded border border-cyan-700/70 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-200 font-mono transition-colors cursor-pointer disabled:opacity-40"
                              title="Asignar para hoy los primeros 5 checks pendientes sin fecha"
                            >
                              +5 a Hoy
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {editable && !activity.isDaySnapshot && validSelectedIds.length > 0 && (
                      <div
                        role="status"
                        className="rounded-xl border border-cyan-400/60 bg-gradient-to-r from-cyan-950/80 via-[#0D2134] to-indigo-950/70 p-3 shadow-lg shadow-cyan-950/30 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center rounded-full bg-cyan-400/20 border border-cyan-400/50 px-2 py-0.5 text-[10px] font-mono font-semibold text-cyan-100">
                                {validSelectedIds.length} {validSelectedIds.length === 1 ? "check seleccionado" : "checks seleccionados"}
                              </span>
                              <span className="text-xs font-semibold text-white">
                                Elige qué hacer con tu selección
                              </span>
                            </div>
                            <p className="text-[11px] text-cyan-100/80 leading-snug">
                              Aquí puedes pasarlos a <strong className="text-cyan-200">Hoy</strong>, moverlos a <strong className="text-indigo-200">Mañana</strong>, elegir <strong className="text-amber-200">otra fecha</strong> en el calendario o quitarles la fecha en Notion.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={checkSaving}
                            onClick={() => setSelectedCheckIds([])}
                            className="shrink-0 rounded-lg border border-slate-600/80 bg-slate-900/80 px-2 py-1 text-[10px] font-mono text-slate-300 hover:text-white hover:border-slate-400 cursor-pointer disabled:opacity-40"
                            title="Limpiar selección"
                          >
                            Deseleccionar
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                          <button
                            type="button"
                            disabled={checkSaving}
                            onClick={() => void planChecklistItems(validSelectedIds, checklistDay)}
                            className="px-2.5 py-1 rounded-lg border border-cyan-400/80 bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-100 font-semibold transition-colors cursor-pointer disabled:opacity-40"
                            title="Asignar los checks seleccionados para hoy"
                          >
                            Para hoy
                          </button>
                          <button
                            type="button"
                            disabled={checkSaving}
                            onClick={() => void planChecklistItems(validSelectedIds, tomorrowDay)}
                            className="px-2.5 py-1 rounded-lg border border-indigo-400/80 bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-100 transition-colors cursor-pointer disabled:opacity-40"
                            title="Mover los checks seleccionados a mañana"
                          >
                            Mañana
                          </button>
                          <label
                            className="relative px-2.5 py-1 rounded-lg border border-amber-400/70 bg-amber-500/15 hover:bg-amber-500/30 text-amber-100 transition-colors cursor-pointer"
                            title="Elegir una fecha específica en el calendario"
                          >
                            <span>📅 Cambiar fecha</span>
                            <input
                              type="date"
                              value={batchDateValue || checklistDay}
                              disabled={checkSaving}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val) {
                                  setBatchDateValue(val);
                                  void planChecklistItems(validSelectedIds, val);
                                }
                              }}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={checkSaving}
                            onClick={() => void planChecklistItems(validSelectedIds, null)}
                            className="px-2.5 py-1 rounded-lg border border-slate-600 bg-slate-900/80 hover:border-rose-400/70 hover:bg-rose-950/40 text-slate-300 hover:text-rose-200 transition-colors cursor-pointer disabled:opacity-40"
                            title="Dejar los checks seleccionados sin fecha asignada"
                          >
                            Quitar fecha
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 font-mono">
                    <span>Confirmados para hoy: {daily.done} de {daily.total}.</span>
                    {editable && !activity.isDaySnapshot && effectiveItems.length > 0 && (
                      <span className="text-[10px] text-slate-400/90">
                        <span className="text-cyan-300">● Seleccionar para fecha</span>
                        <span className="mx-1.5 text-slate-600">·</span>
                        <span className="text-emerald-300">☑ Completar check</span>
                      </span>
                    )}
                  </div>

                  {checkMessage && (
          <div
            role="alert"
            className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-100 shadow-sm"
          >
            {checkMessage}
          </div>
        )}

                  {/* List of Checklist items (Agrupado visual por fecha en 'Todos') */}
                  {(() => {
                    const formatGroupShort = (isoDate: string) => {
                      const [, mm, dd] = String(isoDate || "").split("-");
                      if (!mm || !dd) return isoDate;
                      return `${dd}/${mm}`;
                    };

                    const getCheckDayFlags = (chk: any) => {
                      const planned = chk.plannedDate ? String(chk.plannedDate).slice(0, 10) : "";
                      const isDone = Boolean(chk.isChecked);
                      const isTodayPlan = planned === checklistDay;
                      const isTomorrowPlan = planned === tomorrowDay;
                      const isOverduePlan = Boolean(!isDone && planned && planned < checklistDay);
                      const isCustomPlan = Boolean(planned && !isTodayPlan && !isTomorrowPlan);
                      const markedDay = chk.markedAt ? mexicoDate(chk.markedAt) : "";
                      const createdDay = chk.createdAt ? mexicoDate(chk.createdAt) : "";
                      const isCompletedToday =
                        isDone && (isTodayPlan || markedDay === checklistDay || createdDay === checklistDay);
                      const belongsToTodayGroup = isTodayPlan || isCompletedToday;
                      return {
                        planned,
                        isDone,
                        isTodayPlan,
                        isTomorrowPlan,
                        isOverduePlan,
                        isCustomPlan,
                        markedDay,
                        isCompletedToday,
                        belongsToTodayGroup,
                      };
                    };

                    const renderCheckItemRow = (chk: any, idx: number) => {
                      const {
                        planned,
                        isDone,
                        isTodayPlan,
                        isTomorrowPlan,
                        isOverduePlan,
                        isCustomPlan,
                        isCompletedToday,
                      } = getCheckDayFlags(chk);
                      const bid = chk.blockId || chk.id || "";
                      const isSelected = Boolean(bid && selectedCheckIds.includes(bid));
                      const addedDate = chk.createdAt ? formatSmartDate(chk.createdAt) : null;
                      const doneDate = chk.markingSource === "verified" && chk.markedAt ? formatSmartDate(chk.markedAt) : null;

                      return (
                        <div
                          key={bid || idx}
                          className={`flex items-start justify-between gap-2 p-1.5 rounded-lg border text-[11px] transition-colors ${
                            isSelected
                              ? "bg-[#10253A]/95 border-cyan-400/75"
                              : isCompletedToday
                                ? "bg-[#0D1D1A]/90 border-emerald-600/50 hover:border-emerald-400/70"
                                : isOverduePlan
                                  ? "bg-[#1F1016]/90 border-rose-500/50 hover:border-rose-400/70"
                                  : isTodayPlan
                                    ? "bg-[#0F1E2E]/95 border-cyan-600/50 hover:border-cyan-400/70"
                                    : "bg-[#0D1520]/85 border-[#1E2A38]/80 hover:border-[#2C3F54]"
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {editable && !activity.isDaySnapshot && bid && (
                              <button
                                type="button"
                                disabled={checkSaving}
                                aria-pressed={isSelected}
                                aria-label={`Seleccionar ${chk.text || "check"} para asignar fecha en lote`}
                                title={isSelected ? "Quitar de la selección de fecha" : "Seleccionar para cambiar o asignar fecha"}
                                onClick={() => toggleCheckSelection(bid)}
                                className={`mt-0.5 shrink-0 w-4 h-4 rounded-full border flex items-center justify-center text-[9px] font-mono transition-all cursor-pointer ${
                                  isSelected
                                    ? "border-cyan-300 bg-cyan-400 text-slate-950 font-bold shadow-sm shadow-cyan-500/50"
                                    : "border-cyan-500/40 bg-[#09111B] text-cyan-400/50 hover:border-cyan-300 hover:text-cyan-200"
                                }`}
                              >
                                {isSelected ? "✓" : "•"}
                              </button>
                            )}
                            <input
                              type="checkbox"
                              aria-label={`Completar ${chk.text || "tarea"}`}
                              title="Marcar o desmarcar como completado en Notion"
                              checked={isDone}
                              disabled={!editable || checkSaving}
                              onChange={() => void toggleCheckItem(chk)}
                              className="mt-0.5 shrink-0 accent-emerald-400 cursor-pointer"
                            />
                            <div className="min-w-0 flex-1">
                              <span
                                className={`leading-tight block ${
                                  isDone ? "text-slate-400 line-through opacity-80" : "text-slate-100"
                                }`}
                              >
                                {chk.text || "Tarea sin título"}
                              </span>
                              {(planned || isCompletedToday || (isDone && doneDate) || addedDate) && (
                                <span className="mt-0.5 inline-flex flex-wrap items-center gap-1.5 font-mono text-[9px] text-slate-400">
                                  {isCompletedToday ? (
                                    <span className="px-1.5 rounded border border-emerald-500/60 bg-emerald-950/80 text-emerald-200 font-semibold">
                                      ✓ Completado hoy{doneDate ? ` · ${doneDate}` : ""}
                                    </span>
                                  ) : (
                                    <>
                                      {planned && (
                                        <span
                                          className={`px-1 rounded border ${
                                            isTodayPlan
                                              ? "border-cyan-500/60 bg-cyan-950/70 text-cyan-200"
                                              : isOverduePlan
                                                ? "border-rose-500/60 bg-rose-950/70 text-rose-200"
                                                : isTomorrowPlan
                                                  ? "border-indigo-500/60 bg-indigo-950/70 text-indigo-200"
                                                  : "border-amber-500/50 bg-amber-950/60 text-amber-200"
                                          }`}
                                        >
                                          {isTodayPlan
                                            ? "Para hoy"
                                            : isOverduePlan
                                              ? `Atrasado · ${formatGroupShort(planned)}`
                                              : isTomorrowPlan
                                                ? "Mañana"
                                                : formatGroupShort(planned)}
                                        </span>
                                      )}
                                      {isDone && doneDate ? (
                                        <span className="text-emerald-400 font-medium">✓ {doneDate}</span>
                                      ) : addedDate ? (
                                        <span className="text-slate-500">+{addedDate}</span>
                                      ) : null}
                                    </>
                                  )}
                                  {isCompletedToday && addedDate && !doneDate && (
                                    <span className="text-slate-500">+{addedDate}</span>
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          {editable && !activity.isDaySnapshot && bid && (
                            <div className="shrink-0 flex items-center gap-1 font-mono text-[9px]">
                              <button
                                type="button"
                                disabled={checkSaving}
                                onClick={() => void planChecklistItems([bid], isTodayPlan ? null : checklistDay)}
                                className={`px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                                  isTodayPlan
                                    ? "border-cyan-400 bg-cyan-900/80 text-cyan-100 font-bold"
                                    : "border-[#25384B] bg-[#0B131E] text-slate-300 hover:border-cyan-500"
                                }`}
                                title="Planear este check para hoy"
                              >
                                Hoy
                              </button>
                              <button
                                type="button"
                                disabled={checkSaving}
                                onClick={() => void planChecklistItems([bid], isTomorrowPlan ? null : tomorrowDay)}
                                className={`px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                                  isTomorrowPlan
                                    ? "border-indigo-400 bg-indigo-900/80 text-indigo-100 font-bold"
                                    : "border-[#25384B] bg-[#0B131E] text-slate-300 hover:border-indigo-500"
                                }`}
                                title="Planear este check para mañana"
                              >
                                Mañ.
                              </button>
                              <label
                                className={`relative px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                                  isCustomPlan
                                    ? "border-amber-400 bg-amber-950/70 text-amber-200 font-bold"
                                    : "border-[#25384B] bg-[#0B131E] text-slate-300 hover:border-slate-400"
                                }`}
                                title="Elegir fecha específica para este check"
                              >
                                <span>{isCustomPlan ? formatGroupShort(planned) : "📅"}</span>
                                <input
                                  type="date"
                                  value={planned || checklistDay}
                                  disabled={checkSaving}
                                  onChange={(e) => {
                                    if (e.target.value) void planChecklistItems([bid], e.target.value);
                                  }}
                                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                                />
                              </label>
                              {planned && (
                                <button
                                  type="button"
                                  disabled={checkSaving}
                                  onClick={() => void planChecklistItems([bid], null)}
                                  className="px-1 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-400 hover:text-rose-300 hover:border-rose-500/60 cursor-pointer"
                                  title="Quitar fecha programada"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    };

                    const activeCheckPool = searchedItems;
                    const activeDaily = searchedDaily || daily;

                    if (checkFilter !== "all") {
                      const overdueSorted = activeCheckPool
                        .filter((i: any) => getCheckDayFlags(i).isOverduePlan)
                        .slice()
                        .sort((a: any, b: any) => String(a.plannedDate || "").localeCompare(String(b.plannedDate || "")));
                      const filteredItems =
                        checkFilter === "today"
                          ? activeCheckPool.filter((i: any) => getCheckDayFlags(i).belongsToTodayGroup)
                          : checkFilter === "overdue"
                            ? overdueSorted
                            : checkFilter === "upcoming"
                              ? activeDaily.upcomingPending
                              : activeDaily.backlogPending;
                      return (
                        <div className="space-y-1 overflow-y-auto pr-0.5 scrollbar-thin max-h-72">
                          {filteredItems.length === 0 ? (
                            <div className="py-3 text-center text-[10.5px] text-slate-500 font-mono space-y-1.5">
                              <p>
                                {hasCheckSearch
                                  ? `No hay checks en esta vista que coincidan con “${checkSearch.trim()}”.`
                                  : "No hay checks en esta vista."}
                              </p>
                              {hasCheckSearch && (
                                <div className="flex items-center justify-center gap-2">
                                  {searchedItems.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setCheckFilter("all")}
                                      className="px-2 py-0.5 rounded border border-cyan-500/50 bg-cyan-950/60 text-cyan-200 hover:bg-cyan-900/60 cursor-pointer"
                                    >
                                      Ver {searchedItems.length} en Todos
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setCheckSearch("")}
                                    className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                                  >
                                    Limpiar búsqueda
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            filteredItems.map((chk: any, idx: number) => renderCheckItemRow(chk, idx))
                          )}
                        </div>
                      );
                    }

                    // Vista 'Todos': Agrupado visual por Atrasados, Hoy (incl. completados hoy), Mañana, cada Fecha específica (orden cronológico), Sin fecha y Completados previos
                    const overdueGroupItems = activeCheckPool
                      .filter((i: any) => getCheckDayFlags(i).isOverduePlan)
                      .slice()
                      .sort((a: any, b: any) => String(a.plannedDate || "").localeCompare(String(b.plannedDate || "")));
                    const todayGroupItems = activeCheckPool.filter(
                      (i: any) => getCheckDayFlags(i).belongsToTodayGroup
                    );
                    const tomorrowGroupItems = activeCheckPool.filter((i: any) => {
                      const f = getCheckDayFlags(i);
                      return f.isTomorrowPlan && !f.belongsToTodayGroup;
                    });
                    const futureDateMap = new Map<string, any[]>();
                    for (const i of activeCheckPool) {
                      const f = getCheckDayFlags(i);
                      if (f.planned && f.planned > tomorrowDay && !f.belongsToTodayGroup) {
                        const list = futureDateMap.get(f.planned) || [];
                        list.push(i);
                        futureDateMap.set(f.planned, list);
                      }
                    }
                    const futureDatesSorted = Array.from(futureDateMap.keys()).sort();
                    const backlogGroupItems = activeCheckPool.filter(
                      (i: any) => !i.isChecked && !i.plannedDate
                    );
                    const prevDoneGroupItems = activeCheckPool.filter((i: any) => {
                      const f = getCheckDayFlags(i);
                      return f.isDone && !f.belongsToTodayGroup && !(f.planned && f.planned > checklistDay);
                    });

                    type CheckGroup = {
                      key: string;
                      title: string;
                      subtitle: string;
                      accentClass: string;
                      headerBgClass: string;
                      badgeClass: string;
                      items: any[];
                      defaultCollapsed?: boolean;
                    };

                    const groups: CheckGroup[] = [];
                    if (overdueGroupItems.length > 0) {
                      groups.push({
                        key: "overdue",
                        title: "Atrasados",
                        subtitle: "Fechas anteriores pendientes por reprogramar",
                        accentClass: "border-rose-500/60",
                        headerBgClass: "bg-gradient-to-r from-rose-950/75 via-[#221218] to-[#0B1420]",
                        badgeClass: "border-rose-400/70 bg-rose-900/70 text-rose-100",
                        items: overdueGroupItems,
                      });
                    }
                    if (todayGroupItems.length > 0) {
                      const todayDoneCount = todayGroupItems.filter((i: any) => i.isChecked).length;
                      const todayComplete = todayDoneCount === todayGroupItems.length;
                      groups.push({
                        key: "today",
                        title: `Para hoy · ${formatGroupShort(checklistDay)}`,
                        subtitle: todayComplete
                          ? `✓ Completado hoy (${todayDoneCount}/${todayGroupItems.length})`
                          : todayDoneCount > 0
                            ? `${todayDoneCount}/${todayGroupItems.length} · Completado hoy`
                            : `${todayDoneCount}/${todayGroupItems.length} completados`,
                        accentClass: todayComplete ? "border-emerald-500/60" : "border-cyan-500/60",
                        headerBgClass: todayComplete
                          ? "bg-gradient-to-r from-emerald-950/75 via-[#0E1E24] to-[#0B1420]"
                          : "bg-gradient-to-r from-cyan-950/75 via-[#0E1B2B] to-[#0B1420]",
                        badgeClass: todayComplete
                          ? "border-emerald-400/70 bg-emerald-900/70 text-emerald-100"
                          : "border-cyan-400/70 bg-cyan-900/70 text-cyan-100",
                        items: todayGroupItems,
                      });
                    }
                    if (tomorrowGroupItems.length > 0) {
                      groups.push({
                        key: "tomorrow",
                        title: `Mañana · ${formatGroupShort(tomorrowDay)}`,
                        subtitle: "Planeados / movidos",
                        accentClass: "border-indigo-500/50",
                        headerBgClass: "bg-gradient-to-r from-indigo-950/70 via-[#12192E] to-[#0B1420]",
                        badgeClass: "border-indigo-400/60 bg-indigo-900/70 text-indigo-100",
                        items: tomorrowGroupItems,
                      });
                    }
                    for (const fDate of futureDatesSorted) {
                      const fItems = futureDateMap.get(fDate) || [];
                      groups.push({
                        key: `date:${fDate}`,
                        title: `Para el ${formatGroupShort(fDate)}`,
                        subtitle: "Planeados / movidos a esta fecha",
                        accentClass: "border-amber-500/50",
                        headerBgClass: "bg-gradient-to-r from-amber-950/60 via-[#1D1814] to-[#0B1420]",
                        badgeClass: "border-amber-400/60 bg-amber-900/70 text-amber-100",
                        items: fItems,
                      });
                    }
                    if (backlogGroupItems.length > 0) {
                      groups.push({
                        key: "backlog",
                        title: "Sin fecha asignada",
                        subtitle: "Pendientes por programar",
                        accentClass: "border-slate-700/80",
                        headerBgClass: "bg-[#0F1824]",
                        badgeClass: "border-slate-600 bg-slate-800 text-slate-200",
                        items: backlogGroupItems,
                      });
                    }
                    if (prevDoneGroupItems.length > 0) {
                      const hasPendingGroups =
                        overdueGroupItems.length > 0 ||
                        todayGroupItems.length > 0 ||
                        tomorrowGroupItems.length > 0 ||
                        futureDatesSorted.length > 0 ||
                        backlogGroupItems.length > 0;
                      groups.push({
                        key: "completed_prev",
                        title: "Completados",
                        subtitle: "Checks cerrados",
                        accentClass: "border-emerald-800/60",
                        headerBgClass: "bg-emerald-950/30",
                        badgeClass: "border-emerald-700/60 bg-emerald-950 text-emerald-300",
                        items: prevDoneGroupItems,
                        defaultCollapsed: hasPendingGroups && prevDoneGroupItems.length > 4,
                      });
                    }

                    const toggleGroupCollapsed = (key: string, currentVal: boolean) => {
                      setCollapsedCheckGroups((prev) => ({ ...prev, [key]: !currentVal }));
                    };

                    return (
                      <div
                        className={`space-y-2.5 overflow-y-auto pr-0.5 scrollbar-thin ${
                          size === "xl" ? "max-h-96" : "max-h-72"
                        }`}
                      >
                        {groups.length === 0 && hasCheckSearch && (
                          <div className="py-3 text-center text-[10.5px] text-slate-500 font-mono space-y-1.5">
                            <p>Ningún check coincide con “{checkSearch.trim()}”.</p>
                            <button
                              type="button"
                              onClick={() => setCheckSearch("")}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
                            >
                              Limpiar búsqueda
                            </button>
                          </div>
                        )}
                        {groups.map((grp) => {
                          const isCollapsed = hasCheckSearch ? false : (collapsedCheckGroups[grp.key] ?? Boolean(grp.defaultCollapsed));
                          const isBacklogLimited = !hasCheckSearch && grp.key === "backlog" && !showAllChecks && size !== "xl" && grp.items.length > 6;
                          const shownItems = isBacklogLimited ? grp.items.slice(0, 6) : grp.items;

                          return (
                            <div
                              key={grp.key}
                              className={`rounded-xl border ${grp.accentClass} bg-[#091019]/90 overflow-hidden shadow-sm`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleGroupCollapsed(grp.key, isCollapsed)}
                                className={`w-full px-2.5 py-1.5 ${grp.headerBgClass} flex items-center justify-between gap-2 text-left cursor-pointer hover:brightness-110 transition-all`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Calendar className="w-3.5 h-3.5 shrink-0 text-slate-200/80" />
                                  <div className="min-w-0">
                                    <span className="text-[11px] font-bold text-slate-100 block leading-tight truncate">
                                      {grp.title}
                                    </span>
                                    <span className="text-[9.5px] text-slate-400 font-mono block leading-tight">
                                      {grp.subtitle}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-mono font-bold ${grp.badgeClass}`}>
                                    {grp.items.length}
                                  </span>
                                  {isCollapsed ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                                  ) : (
                                    <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                </div>
                              </button>

                              {!isCollapsed && (
                                <div className="p-1.5 space-y-1">
                                  {shownItems.map((chk: any, idx: number) => renderCheckItemRow(chk, idx))}
                                  {grp.key === "backlog" && grp.items.length > 6 && size !== "xl" && (
                                    <button
                                      type="button"
                                      onClick={() => setShowAllChecks((prev) => !prev)}
                                      className="w-full py-1 text-[10px] text-cyan-300 bg-[#122132] hover:bg-[#182C42] border border-[#234360] rounded flex items-center justify-center gap-1 font-mono transition-colors cursor-pointer"
                                    >
                                      {showAllChecks ? (
                                        <>
                                          <ChevronUp className="w-3 h-3" />
                                          <span>Mostrar menos sin fecha</span>
                                        </>
                                      ) : (
                                        <>
                                          <ChevronDown className="w-3 h-3" />
                                          <span>Ver todos los sin fecha ({grp.items.length})</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {editable && !activity.isDaySnapshot && !activity.isReviewMirror && !activity.isHandoffMirror && <div className="rounded-lg border border-emerald-500/50 p-3 space-y-1">
                    <button type="button" disabled={advancingPhase || checkSaving || !(daily.completedForDay || (!daily.hasDailyPlan && daily.done > 0))} onClick={()=>void handleCompleteDayAndAdvance(false)} className="w-full rounded-lg bg-emerald-700 py-3 text-sm font-semibold text-white disabled:opacity-40">{advancingPhase ? "Confirmando…" : "✓ Confirmar terminado por hoy y avisar"}</button>
                    <p className="text-[10px] text-slate-400">Confirma los pasos de hoy y avisa a John. Conserva el horario, el responsable y los pendientes futuros; no aprueba la revisión final.</p>
                  </div>}
                  {editable && !activity.isDaySnapshot && remainingGlobalChecks > 0 && (daily.completedForDay || (!daily.hasDailyPlan && daily.done > 0)) && (
                    <div className="pt-1.5 border-t border-[#1D2D3E]">
                      <button
                        type="button"
                        disabled={advancingPhase || checkSaving}
                        onClick={() => void handleCompleteDayAndAdvance()}
                        className="w-full py-2 px-3 rounded-lg border border-emerald-500/70 bg-emerald-950/75 hover:bg-emerald-900/80 text-emerald-100 text-xs font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span>
                          {advancingPhase
                            ? "Guardando fase y moviendo al siguiente día…"
                            : `✓ Guardar fase de hoy y pasar a ${daily.nextPlannedDate || tomorrowDay}`}
                        </span>
                        <span className="text-[10px] font-normal text-emerald-300/90">
                          Deja copia visual de solo lectura hoy y conserva el horario (permite empalme)
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-4 text-center text-slate-400 font-mono text-xs">
                  Sin tareas en el checklist de esta actividad.
                </div>
              )}

              {/* Quick Entry to add checks */}
              {!activity.isDaySnapshot && (
                <ActivityQuickEntry
                  pageId={activity.pageId}
                  workDate={checklistDay}
                  disabled={!editable}
                  onChecklistAdded={(newItem) => {
                    if (onChecklistUpdated) {
                      const nextItems = [...(activity.checklistItems || []), newItem];
                      const nextSummary = dailyChecklist(nextItems, checklistDay);
                      onChecklistUpdated(activity.pageId, {
                        checklistScanned: true,
                        checklistTotal: (activity.checklistTotal || 0) + 1,
                        checklistItems: nextItems,
                        completedForDay: nextSummary.completedForDay,
                        pendingFutureChecksCount: nextSummary.pendingFutureCount,
                        pendingCheckValidation: nextSummary.pendingCheckValidation,
                        nextPlannedChecklistDate: nextSummary.nextPlannedDate,
                      });
                    }
                  }}
                />
              )}
            </div>
          )}

          {/* ================= TAB 2: CONTENT & MEDIA ================= */}
          {activeTab === "content" && (
            <div className="space-y-3">
              <ActivityContentPanel
                cleanActivityTitle
                activity={activity}
                currentUser={currentUser}
                defaultOpen={true}
                onEditingChange={(isEd) => {
                  contentEditingRef.current = isEd;
                }}
              />

              {/* Recording Action Button */}
              <div className="pt-2 border-t border-[#1E2E40] flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                  const target = recordingTarget({ id: activity.pageId, title: rawTitle });
                  if (target) requestActivityRecording(target);
                }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-800 hover:bg-sky-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Grabar video explicativo</span>
                </button>
              </div>
            </div>
          )}

          {/* ================= TAB 3: NOTES & WHATSAPP ================= */}
          {activeTab === "notes" && (
            <div className="space-y-3">
              <div className="rounded-lg bg-[#141E2B] p-3 text-xs text-slate-300 border border-[#1E2E40] space-y-1">
                <h5 className="font-semibold text-slate-200">Historial de Revisiones</h5>
                <p className="text-[11px] text-slate-400">
                  {(activity.reviewFlow as any)?.Reviewer || (activity.reviewFlow as any)?.ReviewAssignee
                    ? `Revisor: ${String((activity.reviewFlow as any)?.Reviewer || (activity.reviewFlow as any)?.ReviewAssignee)}. Estado de flujo: ${String((activity.reviewFlow as any)?.State || "Normal")}.`
                    : "No hay ciclo de revisión pendiente en esta actividad."}
                </p>
                {Boolean((activity.reviewFlow as any)?.Note) && (
                  <div className="mt-2 rounded bg-amber-950/40 border border-amber-600/40 p-2 text-amber-200 font-mono text-[10.5px]">
                    {String((activity.reviewFlow as any)?.Note)}
                  </div>
                )}
              </div>
            </div>
          )}
          </div>
          </div>
        </div>

        {/* ================= FOOTER / STATUS BAR (ALWAYS VISIBLE) ================= */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-[#1C2C3D] bg-[#0E1520] text-[10.5px] text-slate-400 font-mono">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRequestClose}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-sans font-medium transition-colors cursor-pointer border border-slate-700 shadow-sm"
              title="Cerrar ventana (Esc)"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cerrar</span>
            </button>
            <span className="truncate hidden sm:inline">
              ID: {String(activity.pageId || "").slice(0, 16)}…
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCopyDirectLink}
              className="text-cyan-400 hover:underline cursor-pointer"
            >
              {copiedLink ? "✓ Copiado" : "Copiar enlace directo"}
            </button>
            <button
              type="button"
              onClick={() => openNotionPage(notionPageUrl(activity))}
              className="text-sky-400 hover:underline cursor-pointer"
            >
              ↗ Notion
            </button>
          </div>
        </div>
        {!isNarrowScreen && (
          <>
            <div
              onPointerDown={handleResizePointerDown("l")}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              title="Arrastra para estirar el borde izquierdo"
              className="absolute left-0 top-10 bottom-3 w-1.5 cursor-ew-resize hover:bg-cyan-400/25 transition-colors z-20"
            />
            <div
              onPointerDown={handleResizePointerDown("r")}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              title="Arrastra para estirar el borde derecho"
              className="absolute right-0 top-10 bottom-3 w-1.5 cursor-ew-resize hover:bg-cyan-400/25 transition-colors z-20"
            />
            <div
              onPointerDown={handleResizePointerDown("b")}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              title="Arrastra para estirar hacia abajo"
              className="absolute left-3 right-3 bottom-0 h-1.5 cursor-ns-resize hover:bg-cyan-400/25 transition-colors z-20"
            />
            <div
              onPointerDown={handleResizePointerDown("br")}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              title="Arrastra para estirar y agrandar la ventana"
              className="absolute right-0.5 bottom-0.5 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-slate-400 hover:text-cyan-300 z-30 select-none"
            >
              <svg viewBox="0 0 12 12" className="w-3 h-3" aria-hidden="true">
                <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>
          </>
        )}
      </div>

      {/* Return to Owner Modal if active */}
            {showReviewModal && (
        <SendToReviewModal
          activity={activity}
          currentUser={currentUser}
          onClose={() => setShowReviewModal(false)}
          onConfirm={async (targetReviewer, leaveVisualCopy) => {
            const saved = await onUpdateActivity?.(activity.pageId, {
              status: "rtuzREVISION",
              reviewer: targetReviewer,
              leaveVisualCopy,
            } as any);
            if (saved === false) return false;
            setShowReviewModal(false);
          }}
        />
      )}
      {showReturnModal && (
        <ReturnToOwnerModal
          activity={activity}
          onClose={() => setShowReturnModal(false)}
          onConfirm={async (updates) => {
            await onUpdateActivity?.(activity.pageId, updates);
            setShowReturnModal(false);
          }}
        />
      )}
    </>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
