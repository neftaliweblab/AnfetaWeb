"use client";
import {calendarDropSchedule,calendarSaveError} from "@/lib/calendarDrag";
import {
  BoundedScheduleQueue,
  CardMoveUiState,
  classifyScheduleError,
  formatScheduleRange,
  isNoOpScheduleMove,
  reconcileTimedOutSchedule,
} from "@/lib/calendarScheduleQueue";
import {mirrorVisibilityKey,calendarCopyVisible} from '@/lib/calendarMirrorVisibility';
import {CalendarDisplaySettings} from './CalendarDisplaySettings';
import {calendarGridInterval,calendarDisplayHeight,calendarDisplayWidth,calendarLabelDivisions} from '@/lib/calendarDisplayOptions';
import {isTemporaryCalendarResponse} from '@/services/calendarEntryPolicy';
import {DailyWorkspace} from '../DailyWorkspace';
import {rememberReviewFailure} from '@/lib/reviewOutcome';
import {dailyChecklist} from '@/lib/dailyChecklist';
import {recordAppLog} from '@/lib/appDiagnostics';
import {sharedCalendarFetch,calendarReadBoundary} from "@/lib/sharedCalendarFetch";
import {upsertCalendarActivity,applyCalendarStates,mergeCalendarSnapshot,applyIncrementalCalendarDelta} from '@/lib/calendarUpdates';
import {readCalendarLocalCache,writeCalendarLocalCache} from '@/lib/calendarLocalCache';
import {filterDeletedPages,isDeletedPagesEvent,DELETED_PAGES_EVENT,pageIdentity} from '@/lib/deletedPages';
import {useNotionPageWatch} from '@/components/useNotionPageWatch';
import {reviewPreflight} from '@/lib/reviewPreflight';
import {UpdateNotice} from '../UpdateNotice';
import {DiagnosticMessage} from '../Diagnostics/DiagnosticsLogs';
import {retainedReviewFlow,fixedReviewColumnPerson} from '@/lib/retainedReviewFlow';
import {confirmedCalendarActivity} from '@/lib/confirmedCalendarActivity';
import {calendarConflict,nearbyFreeCalendarSlots} from '@/services/calendarConflicts';
import {planDurationCascade} from '@/services/calendarPlanner';
import {CalendarHourGrid} from './CalendarHourGrid';
import {calendarThemes,parseCalendarTheme} from '@/lib/calendarTheme';
import {offlineAwareFetch} from '@/services/offlineQueue';
import {getSupabaseBrowserClient} from '@/lib/supabaseBrowser';
import {CalendarSummaryModal} from './CalendarSummaryModal';
import {financeSlot} from '@/lib/financeColumnOptions';
import {reviewTitle} from '@/services/reviewTitle';
import {CalendarLayoutCloud} from './CalendarLayoutCloud';
import {calendarLayoutPreference} from '@/lib/calendarLayoutPreferences';
import {CalendarRemindersColumn} from './CalendarRemindersColumn';
import {CalendarFinanceColumn} from './CalendarFinanceColumn';
import {CalendarSecondaryColumn} from './CalendarSecondaryColumn';
import {titlePriority} from '@/services/activityTags';
import {readApiJson} from '@/lib/readApiJson';
import {showCreationResult} from '@/components/CreationFeedback';
import {mexicoDate, mexicoMinutes} from '@/services/calendarPresentation';
import {
  buildMultiDeltaScheduleChanges,
  buildPushDownScheduleChanges,
  isMovableCalendarActivity,
  type BatchScheduleChange,
} from '@/lib/calendarMultiMove';
import {workflowState} from '@/services/activityWorkflow';
import {isFinalizedResult, isOperativeTerminatedResult} from '@/lib/activeResultsFirst';
import {CalendarBatchModal} from './CalendarBatchModal';
import {CalendarReviewNotifications} from './CalendarReviewNotifications';
import {CalendarFtfPanel} from './CalendarFtfPanel';
import {canViewFtfDashboard} from '@/services/ftfDashboard';
import {countedCalendarActivities} from '@/services/progressKpis';

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { NotionCalendarActivity, PendingTaskItem } from "@/types/anfeta";
import { PendientesColumn } from "../ResultsViewHost/PendientesColumn";
import { PendingTaskModal } from "../ResultsViewHost/PendingTaskModal";
import { buildAttendedStatePatch } from "@/lib/pendingRecurrence";
import { pendingActivityPageId } from "@/lib/pendingActivityTarget";
import { CalendarTopControls } from "./CalendarTopControls";
import { CalendarColHeader } from "./CalendarColHeader";
import { ActivityCard } from "./ActivityCard";
import { CalendarPeoplePickerModal } from "./CalendarPeoplePickerModal";
import { CalendarPersonPreviewPanel } from "./CalendarPersonPreviewPanel";
import { CalendarTemplatesModal } from "./CalendarTemplatesModal";
import { CalendarReorderModal } from "./CalendarReorderModal";
import { AutomationReportModal } from "../DailyProgressPanel/AutomationReportModal";
import { WhatsappDirectoryModal } from "@/components/WhatsappDirectoryModal/WhatsappDirectoryModal";
import {
  cleanInviteUrl,
  fetchRemoteWhatsappGroupsDetailed,
  findPersonRapidosGroup,
  getLocalWhatsappGroups,
  getRapidosGroupPins,
  WHATSAPP_GROUPS_UPDATED_EVENT,
  type WhatsappGroupItem,
} from "@/lib/whatsappDirectory";
import { normalizePerson } from "@/services/identityNormalizer";
import { computeActivityOverlaps } from "@/utils/calendarLayout";

import { canEditActivity, isDirection, isReviewer } from '@/services/activityPermissions';
import { matchesFlexibleOrQuotedQuery } from "@/services/advancedQuery";
import { ACTIVITY_TAGS } from "@/services/activityTags";
import { CreateActivityModal } from './CreateActivityModal';
import { CalendarDetailPanel } from './CalendarDetailPanel';
import { UnifiedActivityModal } from './UnifiedActivityModal';
import { PlanBContingencyModal } from './PlanBContingencyModal';
import { anfetaSync } from '@/lib/anfetaBroadcastSync';
import { Utensils, Settings2, ArrowDownToLine, CheckSquare, X, Clock } from "lucide-react";
import { MealBreakModal } from "./MealBreakModal";
import {
  DEFAULT_MEAL_BREAK,
  MealBreakConfig,
  canUseMealBreak,
  getMealBreakConfig,
  getMealBreakStorageKey,
  resolveTeamMealBreak,
  formatHour12,
  MEAL_BREAK_EVENT,
} from "@/services/mealBreakService";
interface CalendarHostProps {
  active?: boolean;
  currentUser: string;
  activities: NotionCalendarActivity[];
  currentDate: string;
  onSelectDate: (date: string) => void;
  availableDates: string[];
  onBackToSearch?: () => void;
  onSearchCollaborator?: (query: string) => void;
  automationReport?: any;
  searchFilterQuery?: string;
  onClearSearchFilter?: () => void;
  onOpenStandaloneWindow?: () => void;
  onRunAutomation?: () => void;
  onOpenDailyProgress?: () => void;
  onRefresh?: () => void;
  loadError?: string;
  initialCacheMeta?:any;
  onOpenAnnouncements?: () => void;
  initialSelectedActivityId?: string;
  initialSelectedActivity?: NotionCalendarActivity | null;
  pendingTasks?: PendingTaskItem[];
  onTogglePendingTask?: (id: string) => void;
  onAddPendingTask?: (task: Omit<PendingTaskItem, "id" | "createdAt">) => void;
  onEditPendingTask?: (id: string, updates: Partial<PendingTaskItem>) => void;
  onBatchEditPendingTasks?: (patches: Array<{ id: string; patch: Partial<PendingTaskItem> }>) => void;
  onDeletePendingTask?: (id: string) => void;
  onDeleteAllPendingTasks?: () => void;
  onReorderPendingTasks?: (orderedIds: string[]) => void;
}

const DEFAULT_COLLABORATORS = [
  "Oscar",
  "Edwin",
  "John",
  "Karla",
  "Isaias",
  "Sotelo",
  "Acalli",
  "Andrade",
  "Brian",
  "Genaro",
  "Neftali",
  "Sin asignar",
];

function matchesCalendarActivityFilter(act: NotionCalendarActivity, query: string): boolean {
  const q = (query || "").trim();
  if (!q) return true;

  const row: any = {
    id: act.pageId,
    name: act.title,
    displayName: act.title,
    assignedPerson: act.person,
    status: act.status,
    scheduledDate: (act as any).date || act.originalScheduledDate || (act.start ? act.start.split('T')[0] : ''),
    domainChip: act.domain,
    searchText: `${act.title} ${act.status} ${act.project || ""} ${act.domain || ""} ${act.person || ""}`,
    description: act.project || "",
    sourceName: (act as any).sourceName || "Revisiones",
  };

  if (matchesFlexibleOrQuotedQuery(row, q)) {
    return true;
  }

  const cleanQ = q.toLowerCase();
  const personNorm = normalizePerson(act.person).toLowerCase();
  if (personNorm && personNorm !== "sin asignar") {
    const words = cleanQ.split(/\s+/);
    if (words.some((w) => w === personNorm)) {
      const tagEntry = ACTIVITY_TAGS[normalizePerson(act.person) as keyof typeof ACTIVITY_TAGS];
      if (!tagEntry || cleanQ.includes(tagEntry.active.toLowerCase()) || cleanQ.includes(tagEntry.review.toLowerCase())) {
        return true;
      }
    }
  }

  return false;
}

export function CalendarHost({
  activities: initialActivities, currentUser, active = true,
  currentDate,
  onSelectDate,
  availableDates,
  onBackToSearch,
  onSearchCollaborator,
  automationReport,
  searchFilterQuery = "",
  onClearSearchFilter,
  onOpenStandaloneWindow,
  onRunAutomation,
  onOpenDailyProgress,
  onRefresh,
  loadError,initialCacheMeta,onOpenAnnouncements,
  initialSelectedActivityId,
  initialSelectedActivity,
  pendingTasks = [],
  onTogglePendingTask,
  onAddPendingTask,
  onEditPendingTask,
  onBatchEditPendingTasks,
  onDeletePendingTask,
  onDeleteAllPendingTasks,
  onReorderPendingTasks,
}: CalendarHostProps) {
  const [activitiesList, setActivitiesList] = useState<NotionCalendarActivity[]>(() => {
    if (initialActivities.length > 0) return initialActivities;
    return readCalendarLocalCache(currentDate, currentUser)?.activities || [];
  });
  const activitiesListRef = React.useRef(activitiesList); activitiesListRef.current = activitiesList;
  const syncCursorRef = React.useRef<string | undefined>(readCalendarLocalCache(currentDate, currentUser)?.syncCursor);
  const [incrementalSyncing, setIncrementalSyncing] = useState(false);
  const [incrementalStatus, setIncrementalStatus] = useState<{ kind: 'syncing' | 'updated' | 'idle' | 'error'; text: string } | null>(null);
  const manualSyncRef = React.useRef<(() => Promise<void>) | null>(null);
  const statusClearTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [liveSync, setLiveSync] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try { return localStorage.getItem('anfeta_calendar_live_sync_v1') !== '0'; } catch { return true; }
  });
  const [liveStatus, setLiveStatus] = useState<'off' | 'connecting' | 'connected' | 'error'>('off');
  const toggleLiveSync = () => {
    setLiveSync(prev => {
      const next = !prev;
      try { localStorage.setItem('anfeta_calendar_live_sync_v1', next ? '1' : '0'); } catch {}
      return next;
    });
  };
  useEffect(() => {
    const cached = readCalendarLocalCache(currentDate, currentUser);
    syncCursorRef.current = cached?.syncCursor;
    if (cached && cached.activities.length > 0) {
      setActivitiesList(prev => {
        const hasCurrentDay = prev.some(a => mexicoDate(a.start) === currentDate);
        return hasCurrentDay ? prev : cached.activities;
      });
    }
  }, [currentDate, currentUser]);
  const [error, setError] = useState('');
  const [scheduleConflict, setScheduleConflict] = useState<{pageId:string;conflictTitle:string;suggestedSlot?:{start:string;end:string};updates?:any;newSchedule?:{start:string;end:string};targetPerson?:string;reassignment?:boolean}|null>(null);
  const [refreshWarning,setRefreshWarning]=useState('');
  const [gridTheme,setGridTheme]=useState(calendarThemes.soft),[themeOwner,setThemeOwner]=useState('');
  const themeKey='anfeta_calendar_theme_v1:'+normalizePerson(currentUser);
  useEffect(()=>{let raw=null;try{raw=localStorage.getItem(themeKey);}catch{}setGridTheme(parseCalendarTheme(raw));setThemeOwner(themeKey);},[themeKey]);
  useEffect(()=>{if(themeOwner!==themeKey)return;try{localStorage.setItem(themeKey,JSON.stringify(gridTheme));}catch{}},[gridTheme,themeOwner,themeKey]);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(timer);
  }, [error]);
  const [headerSummary,setHeaderSummary]=useState<{person:string|null}|null>(null),[previewTab,setPreviewTab]=useState<'checks'|'activities'>('checks'),[batchDefaults,setBatchDefaults]=useState<{person:string;day:string}|null>(null);const [showBatch,setShowBatch]=useState(false);
  const [showReorderModal, setShowReorderModal] = useState(false);
  const [reorderPerson, setReorderPerson] = useState('');
  const [showWhatsappModal, setShowWhatsappModal] = useState(false);
  const [whatsappModalInitialQuery, setWhatsappModalInitialQuery] = useState("");
  const [whatsappModalPinPerson, setWhatsappModalPinPerson] = useState<string | undefined>(undefined);
  const [whatsappDirectoryGroups, setWhatsappDirectoryGroups] = useState<WhatsappGroupItem[]>([]);
  const [whatsappRapidosPins, setWhatsappRapidosPins] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const refreshLocal = () => {
      if (cancelled) return;
      setWhatsappDirectoryGroups(getLocalWhatsappGroups());
      setWhatsappRapidosPins(getRapidosGroupPins());
    };
    const refreshRemote = async () => {
      refreshLocal();
      const res = await fetchRemoteWhatsappGroupsDetailed(undefined, { all: true });
      if (!cancelled && res.groups.length > 0) {
        setWhatsappDirectoryGroups(res.groups);
      }
    };
    void refreshRemote();
    const handleBridge = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "ANFETA_WHATSAPP_GROUPS_SYNCED") {
        void refreshRemote();
      }
    };
    window.addEventListener(WHATSAPP_GROUPS_UPDATED_EVENT, refreshLocal);
    window.addEventListener("message", handleBridge);
    return () => {
      cancelled = true;
      window.removeEventListener(WHATSAPP_GROUPS_UPDATED_EVENT, refreshLocal);
      window.removeEventListener("message", handleBridge);
    };
  }, [currentUser]);

  const handleOpenPersonRapidosWhatsapp = useCallback(
    (person: string, group?: WhatsappGroupItem, configureOnly = false) => {
      const directUrl = cleanInviteUrl(group?.inviteUrl);
      if (!configureOnly && directUrl) {
        window.open(directUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (group?.name && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(group.name).catch(() => {});
      }
      setWhatsappModalPinPerson(person);
      setWhatsappModalInitialQuery(person);
      setShowWhatsappModal(true);
    },
    []
  );
  const [showCreate, setShowCreate] = useState(false);
  const [durationProposal,setDurationProposal]=useState<any[]|undefined>();

  // Horario Especial / Comida (Configurable para Neftali y Edwin; visible en columnas del equipo)
  const normCurrentUser = normalizePerson(currentUser);
  const hasMealBreakOption = canUseMealBreak(currentUser);
  const canEditOtherMealBreaks = normCurrentUser === "Neftali" || normCurrentUser === "John";
  const [mealBreak, setMealBreak] = useState<MealBreakConfig>(() => getMealBreakConfig(currentUser));
  const [teamMealBreaks, setTeamMealBreaks] = useState<Record<string, Partial<MealBreakConfig>>>({});
  const [showMealModal, setShowMealModal] = useState(false);
  const [mealModalUser, setMealModalUser] = useState<string>(currentUser);

  useEffect(() => {
    setMealBreak(getMealBreakConfig(currentUser));
    setMealModalUser(currentUser);
  }, [currentUser]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/data?type=meal-breaks", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.mealBreaks || typeof data.mealBreaks !== "object") return;
        const map = data.mealBreaks as Record<string, Partial<MealBreakConfig>>;
        setTeamMealBreaks(map);
        const serverSelf = map[normCurrentUser];
        if (serverSelf && typeof window !== "undefined") {
          const hasLocal = Boolean(localStorage.getItem(getMealBreakStorageKey(currentUser)));
          if (!hasLocal) {
            const merged = resolveTeamMealBreak(currentUser, map);
            if (merged) setMealBreak(merged);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser, normCurrentUser]);

  useEffect(() => {
    const onMealBreakUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.user && detail?.config) {
        setTeamMealBreaks((prev) => ({ ...prev, [detail.user]: detail.config }));
      }
      if (!detail || detail.user === normCurrentUser) {
        setMealBreak(getMealBreakConfig(currentUser));
      }
    };
    window.addEventListener(MEAL_BREAK_EVENT, onMealBreakUpdate);
    return () => window.removeEventListener(MEAL_BREAK_EVENT, onMealBreakUpdate);
  }, [currentUser, normCurrentUser]);
  const mutationVersion = React.useRef(0);
  const pending = React.useRef(new Set<string>());
  const [,setSaveRevision]=useState(0);
  const recentSaves=React.useRef(new Map<string,{activity:NotionCalendarActivity,until:number}>());
  const recentHandoffs=React.useRef(new Map<string,{activity:NotionCalendarActivity,until:number}>());
  const scheduleQueueRef = React.useRef<BoundedScheduleQueue<boolean> | null>(null);
  if (!scheduleQueueRef.current) {
    scheduleQueueRef.current = new BoundedScheduleQueue<boolean>(8, () => setSaveRevision(v => v + 1));
  }
  const [cardMoveStates, setCardMoveStates] = useState<Record<string, CardMoveUiState>>({});
  const cardMoveTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [liveCardNotices, setLiveCardNotices] = useState<Record<string, { kind: 'applying' | 'updated'; text: string }>>({});
  const liveNoticeTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const setLiveCardNotice = React.useCallback((pageId: string, notice: { kind: 'applying' | 'updated'; text: string } | null, autoClearMs = 4500) => {
    const key = pageIdentity(pageId);
    if (!key) return;
    const existing = liveNoticeTimersRef.current.get(key);
    if (existing) {
      clearTimeout(existing);
      liveNoticeTimersRef.current.delete(key);
    }
    setLiveCardNotices(prev => {
      if (!notice) {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: notice };
    });
    if (notice && autoClearMs > 0) {
      const timer = setTimeout(() => {
        liveNoticeTimersRef.current.delete(key);
        setLiveCardNotices(prev => {
          if (!(key in prev)) return prev;
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
      }, autoClearMs);
      liveNoticeTimersRef.current.set(key, timer);
    }
  }, []);
  const cardConfirmedRef = React.useRef<Map<string, NotionCalendarActivity>>(new Map());
  const latestCardSeqRef = React.useRef<Map<string, number>>(new Map());
  const [activeDrag, setActiveDrag] = useState<{ pageId: string; person: string; durationMinutes: number; offsetY: number; title: string } | null>(null);
  const activeDragRef = React.useRef(activeDrag);
  activeDragRef.current = activeDrag;
  const [dragPreview, setDragPreview] = useState<{ person: string; start: string; end: string; conflictTitle?: string } | null>(null);

  const setCardMoveState = React.useCallback((pageId: string, state: CardMoveUiState | null, autoClearMs = 0) => {
    const existingTimer = cardMoveTimersRef.current.get(pageId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      cardMoveTimersRef.current.delete(pageId);
    }
    setCardMoveStates(prev => {
      if (!state) {
        if (!(pageId in prev)) return prev;
        const copy = { ...prev };
        delete copy[pageId];
        return copy;
      }
      return { ...prev, [pageId]: state };
    });
    if (state && autoClearMs > 0) {
      const seq = state.seq;
      const timer = setTimeout(() => {
        cardMoveTimersRef.current.delete(pageId);
        setCardMoveStates(prev => {
          if (prev[pageId]?.seq !== seq) return prev;
          const copy = { ...prev };
          delete copy[pageId];
          return copy;
        });
      }, autoClearMs);
      cardMoveTimersRef.current.set(pageId, timer);
    }
  }, []);

  React.useEffect(() => {
    return () => {
      for (const timer of cardMoveTimersRef.current.values()) clearTimeout(timer);
      cardMoveTimersRef.current.clear();
      for (const timer of liveNoticeTimersRef.current.values()) clearTimeout(timer);
      liveNoticeTimersRef.current.clear();
    };
  }, []);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const autoScrollRaf = React.useRef<number | null>(null);
  const autoScrollSpeed = React.useRef<number>(0);

  const stopAutoScroll = React.useCallback(() => {
    if (autoScrollRaf.current !== null) {
      cancelAnimationFrame(autoScrollRaf.current);
      autoScrollRaf.current = null;
    }
    autoScrollSpeed.current = 0;
  }, []);

  const startAutoScroll = React.useCallback((speed: number) => {
    autoScrollSpeed.current = speed;
    if (autoScrollRaf.current !== null) return;

    const scrollLoop = () => {
      const container = scrollContainerRef.current;
      if (!container || autoScrollSpeed.current === 0) {
        autoScrollRaf.current = null;
        return;
      }
      const prev = container.scrollTop;
      container.scrollTop += autoScrollSpeed.current;
      if (container.scrollTop === prev && ((autoScrollSpeed.current < 0 && container.scrollTop <= 0) || (autoScrollSpeed.current > 0 && container.scrollTop + container.clientHeight >= container.scrollHeight))) {
        stopAutoScroll();
        return;
      }
      autoScrollRaf.current = requestAnimationFrame(scrollLoop);
    };
    autoScrollRaf.current = requestAnimationFrame(scrollLoop);
  }, [stopAutoScroll]);

  const handleContainerDragOver = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const container = scrollContainerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const clientY = e.clientY;
    const threshold = 70;
    const maxSpeed = 16;

    const distTop = clientY - rect.top;
    const distBottom = rect.bottom - clientY;

    if (distTop >= 0 && distTop < threshold) {
      const intensity = Math.max(0, Math.min(1, (threshold - distTop) / threshold));
      const speed = -Math.round(intensity * maxSpeed + 2);
      startAutoScroll(speed);
    } else if (distBottom >= 0 && distBottom < threshold) {
      const intensity = Math.max(0, Math.min(1, (threshold - distBottom) / threshold));
      const speed = Math.round(intensity * maxSpeed + 2);
      startAutoScroll(speed);
    } else {
      stopAutoScroll();
    }
  }, [startAutoScroll, stopAutoScroll]);

  React.useEffect(() => {
    const onDragEnd = () => {
      stopAutoScroll();
      setActiveDrag(null);
      setDragPreview(null);
    };
    window.addEventListener('dragend', onDragEnd);
    return () => {
      window.removeEventListener('dragend', onDragEnd);
      stopAutoScroll();
    };
  }, [stopAutoScroll]);
  const protectSaved=(incoming:NotionCalendarActivity[])=>{
    const historical=new Map(incoming.filter(a=>a.isHandoffMirror||a.isDaySnapshot).map(a=>[a.pageId,a]));
    for(const [id,saved] of recentHandoffs.current){if(saved.until<Date.now()){recentHandoffs.current.delete(id);continue;}if(mexicoDate(saved.activity.start)===currentDate)historical.set(id,saved.activity);}
    const originals=incoming.filter(a=>!a.isReviewMirror&&!a.isDaySnapshot).map(a=>{const saved=recentSaves.current.get(a.pageId);if(!saved)return a;if(saved.until<Date.now()){recentSaves.current.delete(a.pageId);return a;}return confirmedCalendarActivity(a,saved.activity);});
    for(const saved of recentSaves.current.values())if(saved.until>Date.now()&&mexicoDate(saved.activity.start)===currentDate&&!originals.some(a=>pageIdentity(a)===pageIdentity(saved.activity)))originals.push(saved.activity);
    const mirrors=originals.filter(a=>a.reviewFlow?.State==='pending'&&a.reviewFlow.LeaveVisualCopy===true&&normalizePerson(a.reviewFlow.OriginalPerson)!==normalizePerson(a.person)).map(a=>({...a,pageId:'review-mirror-'+a.pageId,person:normalizePerson(a.reviewFlow!.OriginalPerson),isReviewMirror:true,title:'[COPIA REVISIÓN] '+a.title}));return [...originals,...mirrors,...historical.values()];
  };
  const [pixelsPerHour, setPixelsPerHour] = useState(72);
  const [gridInterval,setGridInterval]=useState(30);
  const [expandedCalendar,setExpandedCalendar]=useState(false);
  useEffect(()=>{if(!expandedCalendar)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog[open],[role="dialog"]'))setExpandedCalendar(false);};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[expandedCalendar]);

  // Presencia en tiempo real de quién está viendo o editando una actividad
  const [activeViewers, setActiveViewers] = useState<Record<string, { user: string; timestamp: number }>>({});

  // Historial de cambios para Deshacer (Undo Ctrl+Z)
  type UndoEntry =
    | { pageId: string; previousSchedule: { start?: string; end?: string; person?: string; status?: string }; title: string; batch?: undefined }
    | { batch: { pageId: string; previousSchedule: { start?: string; end?: string; person?: string }; title: string }[]; title: string; pageId?: undefined; previousSchedule?: undefined };
  const undoStackRef = useRef<UndoEntry[]>([]);
  const isUndoingRef = useRef(false);
  const [undoCount, setUndoCount] = useState(0);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(new Set());
  const multiSelectedIdsRef = useRef<Set<string>>(multiSelectedIds);
  multiSelectedIdsRef.current = multiSelectedIds;
  const lastMultiSelectedIdRef = useRef<string | null>(null);
  const [pushDownDialog, setPushDownDialog] = useState<{
    person: string;
    normalizeOneHour: boolean;
    onlyPending: boolean;
  } | null>(null);
  const [pushDownSaving, setPushDownSaving] = useState(false);

  useEffect(() => {
    setMultiSelectedIds(new Set());
    lastMultiSelectedIdRef.current = null;
  }, [currentDate]);
  const [showPeoplePicker, setShowPeoplePicker] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showPlanBModal, setShowPlanBModal] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [phaseFilter,setPhaseFilter]=useState('');
  const [calendarPalette, setCalendarPalette] = useState<"web" | "desktop">(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_calendar_palette");
        if (saved === "web" || saved === "desktop") return saved;
      } catch {}
    }
    return "web";
  });
  const handleTogglePalette = () => {
    setCalendarPalette((prev) => {
      const next = prev === "web" ? "desktop" : "web";
      try {
        localStorage.setItem("anfeta_calendar_palette", next);
      } catch {}
      return next;
    });
  };
  const [extraHours,setExtraHours]=useState(false);
  const [financeItems,setFinanceItems]=useState<any[]>([]);
  const [financeWarning,setFinanceWarning]=useState('');
  const [financeSlots,setFinanceSlots]=useState({cobro:DEFAULT_COLLABORATORS.length,pago:DEFAULT_COLLABORATORS.length});const [financePosition,setFinancePosition]=useState<'before'|'after'>('after');
  const [cacheMeta,setCacheMeta]=useState<any>(initialCacheMeta);
  useEffect(()=>setCacheMeta(initialCacheMeta),[initialCacheMeta,currentDate]);
  const [showReminders,setShowReminders]=useState(false);
  const [isPendientesOpen, setIsPendientesOpen] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_calendar_pendientes_open");
        if (saved === "1" || saved === "true") return true;
        if (saved === "0" || saved === "false") return false;
        return window.innerWidth >= 1024;
      } catch {}
    }
    return false;
  });
  const toggleCalendarPendientes = (next?: boolean) => {
    setIsPendientesOpen((prev) => {
      const value = typeof next === "boolean" ? next : !prev;
      try {
        localStorage.setItem("anfeta_calendar_pendientes_open", value ? "1" : "0");
      } catch {}
      return value;
    });
  };
  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<PendingTaskItem | null>(null);
  const [prefilledTaskTitle, setPrefilledTaskTitle] = useState("");
  const [financeLoading,setFinanceLoading]=useState(false);const [filterCobros, setFilterCobros] = useState(false);
  const [filterPagos, setFilterPagos] = useState(false);
  const [filterSecondary, setFilterSecondary] = useState(false);
  const [layoutUpdatedAt, setLayoutUpdatedAt] = useState(0);
  const [visiblePeople, setVisiblePeople] = useState<string[]>(DEFAULT_COLLABORATORS);
  const [peopleOrder, setPeopleOrder] = useState<string[]>(DEFAULT_COLLABORATORS);
  const [columnWidth, setColumnWidth] = useState(260);
  const [preferencesLoaded, setPreferencesLoaded] = useState('');
  const [hasWindowLayout,setHasWindowLayout]=useState(false);
  const preferencesKey = 'anfeta-calendar-layout-v1:' + normalizePerson(currentUser);
  useEffect(() => {
    let visible = DEFAULT_COLLABORATORS, order = DEFAULT_COLLABORATORS, width = 260, height = 72;
    try {
      const saved = JSON.parse(sessionStorage.getItem(preferencesKey+':window') || localStorage.getItem(preferencesKey) || 'null');
      if (saved) {
        const valid = (value: unknown): string[] => Array.isArray(value) ? [...new Set(value.filter((p): p is string => typeof p === 'string' && DEFAULT_COLLABORATORS.includes(p)))] : DEFAULT_COLLABORATORS;
        order = valid(saved.order);
        order = [...order, ...DEFAULT_COLLABORATORS.filter(p => !order.includes(p))];
        visible = valid(saved.visible);
        if (Number.isFinite(saved.width)) width = calendarDisplayWidth(saved.width);
        if (Number.isFinite(saved.height)) height = calendarDisplayHeight(saved.height);
      }
    } catch { /* Invalid or unavailable storage falls back to defaults. */ }
    try {const saved=JSON.parse(sessionStorage.getItem(preferencesKey+':window')||localStorage.getItem(preferencesKey)||'null');setGridInterval(calendarGridInterval(saved?.gridInterval));setPhaseFilter(typeof saved?.phase==='string'?saved.phase:'');setExtraHours(saved?.extraHours===true);setShowReminders(saved?.reminders===true);setFilterCobros(saved?.cobros===true);setFilterPagos(saved?.pagos===true);setFilterSecondary(saved?.secondary===true);setLayoutUpdatedAt(Number.isFinite(saved?.updatedAt)?Number(saved.updatedAt):0);setFinancePosition(saved?.financePosition==='before'?'before':'after');setFinanceSlots({cobro:financeSlot(saved?.financeSlots?.cobro,DEFAULT_COLLABORATORS.length,saved?.financePosition),pago:financeSlot(saved?.financeSlots?.pago,DEFAULT_COLLABORATORS.length,saved?.financePosition)});}catch{}
    setPeopleOrder(order); setVisiblePeople(visible); setColumnWidth(width); setPixelsPerHour(height);
    try{setHasWindowLayout(!!sessionStorage.getItem(preferencesKey+':window'));}catch{setHasWindowLayout(false);}
    setPreferencesLoaded(preferencesKey);
  }, [preferencesKey]);
  useEffect(() => {
    if (preferencesLoaded !== preferencesKey) return;
    try { const nowTs = Date.now(); const snapshot=JSON.stringify({order:peopleOrder, visible:visiblePeople, width:columnWidth, height:pixelsPerHour,gridInterval,phase:phaseFilter,extraHours,cobros:filterCobros,pagos:filterPagos,secondary:filterSecondary,financePosition,financeSlots,reminders:showReminders,updatedAt:nowTs});sessionStorage.setItem(preferencesKey+':window',snapshot);localStorage.setItem(preferencesKey,snapshot); }
    catch { /* Layout remains usable when browser storage is unavailable. */ }
  }, [preferencesKey, preferencesLoaded, peopleOrder, visiblePeople, columnWidth, pixelsPerHour, gridInterval, phaseFilter, extraHours, filterCobros, filterPagos, filterSecondary, financePosition,financeSlots,showReminders]);
  const movePerson = (person: string, direction: number) => setPeopleOrder(prev => {
    const index = prev.indexOf(person), target = index + direction;
    if (index < 0 || target < 0 || target >= prev.length) return prev;
    const next = [...prev]; [next[index], next[target]] = [next[target], next[index]]; return next;
  });
  const [selectedPersonPreview, setSelectedPersonPreview] = useState<string | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<NotionCalendarActivity | null>(() => initialSelectedActivity || null);

  useEffect(() => {
    if (initialSelectedActivity) {
      setSelectedActivity(initialSelectedActivity);
      setIsDetailOpen(true);
    }
  }, [initialSelectedActivity]);
  useEffect(()=>{const remove=(event?:Event)=>{if(!isDeletedPagesEvent(event,currentUser))return;setActivitiesList(prev=>filterDeletedPages(prev,currentUser));setSelectedActivity(prev=>prev&&filterDeletedPages([prev],currentUser).length?prev:null);};window.addEventListener(DELETED_PAGES_EVENT,remove);window.addEventListener('storage',remove);return()=>{window.removeEventListener(DELETED_PAGES_EVENT,remove);window.removeEventListener('storage',remove);};},[currentUser]);
  const watchCalendarRows = useMemo(() => {
    const list = selectedActivity ? [selectedActivity] : [];
    for (const a of activitiesList) {
      if (list.length >= 10) break;
      if (!list.some(x => x.pageId === a.pageId)) list.push(a);
    }
    return list;
  }, [selectedActivity, activitiesList]);

  useNotionPageWatch(currentUser, watchCalendarRows, active, (states) => {
    const ready=states.filter(state=>![...pending.current.keys()].some(id=>pageIdentity(id)===pageIdentity(state.id)));
    if(!ready.length)return [];
    setActivitiesList(prev => filterDeletedPages(applyCalendarStates(prev, ready,currentDate), currentUser));
    setSelectedActivity(prev => {
      if (!prev) return null;
      const updated = applyCalendarStates([prev], ready,currentDate);
      if (!updated.length) {
        setIsDetailOpen(false);
        return null;
      }
      return updated[0];
    });
    return ready.map(state=>pageIdentity(state.id));
  },true);
  const [isDetailOpen, setIsDetailOpen] = useState(() => Boolean(initialSelectedActivity || initialSelectedActivityId));
  const [notificationTarget,setNotificationTarget]=useState<NotionCalendarActivity|null>(null);
  const openNotificationActivity=(activity:NotionCalendarActivity)=>{
    const day=mexicoDate(activity.start);
    if(!day){setError('La actividad no tiene una fecha válida.');return;}
    setPhaseFilter('');onClearSearchFilter?.();
    const person=normalizePerson(activity.person);
    setVisiblePeople(prev=>prev.includes(person)?prev:[...prev,person]);
    setPeopleOrder(prev=>prev.includes(person)?prev:[...prev,person]);
    if(day!==currentDate)onSelectDate(day);
    setNotificationTarget(activity);
  };
  useEffect(()=>{
    if(!notificationTarget||mexicoDate(notificationTarget.start)!==currentDate)return;
    const target=notificationTarget;
    setActivitiesList(prev=>prev.some(a=>a.pageId===target.pageId)?prev.map(a=>a.pageId===target.pageId?{...a,...target}:a):[...prev,target]);
    setSelectedActivity(target);setIsDetailOpen(true);
    const timer=setTimeout(()=>{
      const card=Array.from(scrollContainerRef.current?.querySelectorAll<HTMLElement>('[data-activity-id]')||[]).find(el=>el.dataset.activityId===target.pageId);
      card?.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});
      setNotificationTarget(null);
    },250);
    return ()=>clearTimeout(timer);
  },[notificationTarget,currentDate]);

  useEffect(() => {
    setActivitiesList(prev=>pending.current.size?[...mergeCalendarSnapshot(prev,protectSaved(initialActivities),currentDate,initialCacheMeta?.readStartedAt||Date.parse(initialCacheMeta?.updatedAt||'')||undefined).filter(a=>!pending.current.has(a.pageId)&&!pending.current.has(a.pageId.replace(/^review-mirror-/,''))),...prev.filter(a=>pending.current.has(a.pageId)||pending.current.has(a.pageId.replace(/^review-mirror-/,'')))]:mergeCalendarSnapshot(prev,protectSaved(initialActivities),currentDate,initialCacheMeta?.readStartedAt||Date.parse(initialCacheMeta?.updatedAt||'')||undefined));
  }, [initialActivities]);
  useEffect(() => {setRefreshWarning(loadError||'');}, [loadError]);

  // Listener en tiempo real multi-ventana y multi-pestaña
  useEffect(() => {
    const unsubscribe = anfetaSync.subscribe((msg) => {
      if (msg.type === "CALENDAR_REFRESHED" && msg.date === currentDate && msg.activities) {
        if(!pending.current.size)setActivitiesList(prev=>mergeCalendarSnapshot(prev,protectSaved(msg.activities!),currentDate,msg.readStartedAt));
      } else if (msg.type === "ACTIVITY_UPDATED" && msg.pageId && msg.updates) {
        if(msg.confirmed)mutationVersion.current++;
        setActivitiesList(prev=>upsertCalendarActivity(prev,msg.pageId!,msg.updates,currentDate));
        setSelectedActivity((prev) =>
          prev && prev.pageId === msg.pageId ? upsertCalendarActivity([prev],msg.pageId!,msg.updates!,currentDate)[0]||null : prev
        );
      } else if (msg.type === "ACTIVITY_CREATED" && msg.activity) {
        mutationVersion.current++;
        setActivitiesList(prev=>upsertCalendarActivity(prev,msg.activity.pageId,msg.activity,currentDate));
      } else if (msg.type === "ACTIVITY_VIEWING" && msg.pageId && msg.user) {
        setActiveViewers(prev => ({
          ...prev,
          [msg.pageId!]: { user: msg.user!, timestamp: Date.now() },
        }));
      } else if (msg.type === "ACTIVITY_CLOSED" && msg.pageId) {
        setActiveViewers(prev => {
          if (!prev[msg.pageId!]) return prev;
          const copy = { ...prev };
          delete copy[msg.pageId!];
          return copy;
        });
      }
    });
    return () => unsubscribe();
  }, [currentDate]);

  useEffect(() => {
    if(!active)return;
    let stopped = false, busy = false, lightBusy=false, deltaBusy=false, enrichOffset=0, basic=true, sequence=0, appliedSequence=0, refreshQueued=false;
    let enrichmentTimer:ReturnType<typeof setTimeout>|undefined;
    let supabaseDeltaTimer:ReturnType<typeof setTimeout>|undefined;
    let deltaTimer:ReturnType<typeof setInterval>|undefined;
    const controller = new AbortController();
    const setTransientStatus = (status: { kind: 'syncing' | 'updated' | 'idle' | 'error'; text: string } | null, autoHideMs = 0) => {
      if (statusClearTimerRef.current) {
        clearTimeout(statusClearTimerRef.current);
        statusClearTimerRef.current = null;
      }
      setIncrementalStatus(status);
      if (autoHideMs > 0 && !stopped) {
        statusClearTimerRef.current = setTimeout(() => {
          if (!stopped) setIncrementalStatus(null);
        }, autoHideMs);
      }
    };
    setIncrementalSyncing(false);
    const syncIncremental = async (manual = false) => {
      if (stopped || (!manual && document.hidden)) return;
      if (manual && typeof navigator !== 'undefined' && navigator.onLine === false) {
        setTransientStatus({ kind: 'error', text: 'Sin conexión a internet' }, 4000);
        return;
      }
      if (deltaBusy || (!manual && busy)) {
        if (manual) {
          refreshQueued = true;
          setTransientStatus({ kind: 'syncing', text: 'Ya sincronizando…' }, 3000);
        }
        return;
      }
      if (pending.current.size) {
        refreshQueued = true;
        if (manual) setTransientStatus({ kind: 'idle', text: 'Guardando cambio local…' }, 3000);
        return;
      }
      const effectiveSince = syncCursorRef.current || new Date(Date.now() - 15 * 60 * 1000).toISOString();
      deltaBusy = true;
      if (manual) {
        setIncrementalSyncing(true);
        setTransientStatus({ kind: 'syncing', text: 'Buscando cambios…' });
      }
      const version = mutationVersion.current;
      try {
        let token = '';
        try { token = JSON.parse(localStorage.getItem('anfeta_settings') || '{}').notionToken || ''; } catch {}
        const url = '/api/data?type=calendar-changes&date=' + encodeURIComponent(currentDate) + '&since=' + encodeURIComponent(effectiveSince);
        const response = await fetch(url, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
          headers: token ? { 'x-notion-token': token } : {},
        });
        const data = await readApiJson(response);
        if (!response.ok || data.error) throw new Error(data.error || 'No se pudo sincronizar cambios.');
        if (stopped) return;
        if (pending.current.size || version !== mutationVersion.current) {
          refreshQueued = true;
          if (manual) setTransientStatus({ kind: 'idle', text: 'Cambio local en curso; reintentando…' }, 3000);
          return;
        }
        if (data.scanTimestamp) syncCursorRef.current = data.scanTimestamp;
        const upserts: NotionCalendarActivity[] = Array.isArray(data.upserts) ? data.upserts : [];
        const removedIds: string[] = Array.isArray(data.removedIds) ? data.removedIds : [];
        const changedCount = upserts.length + removedIds.length;
        if (changedCount > 0) {
          for (const u of upserts) {
            if (u?.pageId) setLiveCardNotice(u.pageId, { kind: 'updated', text: '⚡ Actualización recibida · Aplicada' }, 4000);
          }
          setActivitiesList(prev => {
            const safeUpserts = protectSaved(upserts);
            const deltaApplied = filterDeletedPages(
              applyIncrementalCalendarDelta(prev, safeUpserts, removedIds, currentDate),
              currentUser
            );
            if (deltaApplied !== prev) {
              writeCalendarLocalCache(currentDate, deltaApplied, syncCursorRef.current);
              queueMicrotask(() => anfetaSync.broadcast({ type: 'CALENDAR_REFRESHED', date: currentDate, activities: deltaApplied, readStartedAt: Date.now() }));
            } else {
              writeCalendarLocalCache(currentDate, prev, syncCursorRef.current);
            }
            return deltaApplied;
          });
        } else {
          writeCalendarLocalCache(currentDate, activitiesListRef.current, syncCursorRef.current);
        }
        setCacheMeta((prev: any) => ({ ...(prev || {}), source: 'notion-delta', updatedAt: new Date().toISOString() }));
        if (manual) {
          setTransientStatus(
            changedCount > 0
              ? { kind: 'updated', text: `✓ ${upserts.length > 0 ? `+${upserts.length} act.` : ''}${upserts.length > 0 && removedIds.length > 0 ? ' · ' : ''}${removedIds.length > 0 ? `${removedIds.length} mov./quit.` : ''}` }
              : { kind: 'idle', text: '✓ Al día (sin cambios)' },
            4000
          );
        }
      } catch (err) {
        if (manual && !stopped) {
          const isTimeout = err instanceof Error && err.name === 'TimeoutError';
          const msg = isTimeout
            ? 'Notion tardó más de 20s en responder; intenta nuevamente.'
            : err instanceof Error
            ? err.message
            : 'No se pudo sincronizar.';
          setTransientStatus(
            { kind: 'error', text: isTimeout ? '⏱ Tiempo agotado (reintenta)' : '⚠️ Error al sincronizar' },
            5000
          );
          setRefreshWarning(msg);
        }
      } finally {
        deltaBusy = false;
        if (manual) setIncrementalSyncing(false);
      }
    };
    manualSyncRef.current = () => syncIncremental(true);
    const refresh = async (light=false) => {
      if(stopped||document.hidden)return;
      if(pending.current.size||(light?lightBusy:(busy||lightBusy))){if(light)refreshQueued=true;return;}
      if(light)lightBusy=true;else busy = true;
      const startedAt=Date.now();
      const version = mutationVersion.current;
      const requestSequence=++sequence;
      try {
        const response = await sharedCalendarFetch('/api/data?type=calendar&'+(light||basic?'basic=1&':'')+'date='+encodeURIComponent(currentDate)+(light||basic?'':'&enrichOffset='+enrichOffset),currentUser, {cache:'no-store', signal:AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])});
        const data = await readApiJson(response);
        const readBoundary=calendarReadBoundary(response,data.cacheMeta,startedAt);
        if (!response.ok || data.error) throw new Error(data.error || 'No se pudo actualizar el calendario.');
        if(!stopped&&Date.now()-startedAt>30000)recordAppLog(currentUser,'Calendario · sincronización','Lectura '+(light||basic?'básica':'de enriquecimiento')+' del '+currentDate+' demoró '+Math.round((Date.now()-startedAt)/1000)+' s y finalizó correctamente; origen '+String(data.cacheMeta?.source||'Notion')+'. Se conservan los cambios confirmados.');
        if (stopped || pending.current.size || version !== mutationVersion.current) return;
        const snapshotTs = Date.parse(data.cacheMeta?.updatedAt || '');
        const scanTs = Date.parse(data.scanTimestamp || '');
        if (Number.isFinite(snapshotTs) && Number.isFinite(scanTs)) {
          syncCursorRef.current = new Date(Math.min(snapshotTs, scanTs)).toISOString();
        } else if (data.scanTimestamp) {
          syncCursorRef.current = data.scanTimestamp;
        } else if (Number.isFinite(snapshotTs)) {
          syncCursorRef.current = new Date(snapshotTs).toISOString();
        }
        // Una lectura lenta de metadatos no debe reemplazar una lectura reciente del horario.
        if(requestSequence<appliedSequence){
          if(!light){
            setActivitiesList(prev=>{
              const next = prev.map(old=>{const read=(data.activities||[]).find((a:NotionCalendarActivity)=>a.pageId===old.pageId);if(!read?.checklistScanned||confirmedCalendarActivity(read,old)!==read)return old;return {...old,checklistScanned:read.checklistScanned,checklistTotal:read.checklistTotal,checklistCompleted:read.checklistCompleted,todayChecklistCompleted:read.todayChecklistCompleted,completedForDay:read.completedForDay,pendingFutureChecksCount:read.pendingFutureChecksCount,pendingCheckValidation:read.pendingCheckValidation,nextPlannedChecklistDate:read.nextPlannedChecklistDate,completedChecks:read.completedChecks,checklistItems:read.checklistItems};});
              writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
              return next;
            });
            const wasBasic=basic;basic=false;enrichOffset=data.nextEnrichOffset||0;
            const needsMoreEnrich = activitiesListRef.current.some(a => !a.isReviewMirror && !a.isHandoffMirror && !a.isDaySnapshot && !a.checklistScanned);
            if((wasBasic||enrichOffset) && needsMoreEnrich)enrichmentTimer=setTimeout(()=>void refresh(),500);
          }
          return;
        }
        appliedSequence=requestSequence;
        setRefreshWarning('');
        let hasUnscannedAfterMerge = false;
        setActivitiesList(prev=>{
          const oldById=new Map(prev.map(row=>[row.pageId,row]));
          const merged=protectSaved(data.activities || []).map((activity:NotionCalendarActivity)=>{
            const old=oldById.get(activity.pageId);
            const rf=retainedReviewFlow(activity,old);
            const person=fixedReviewColumnPerson(activity.person,activity.status,activity.title,rf,Boolean(activity.isReviewMirror||activity.isHandoffMirror||activity.isDaySnapshot));
            return !activity.checklistScanned && old?.checklistScanned
              ? {...activity,person,checklistScanned:old.checklistScanned,checklistTotal:old.checklistTotal,checklistCompleted:old.checklistCompleted,todayChecklistCompleted:old.todayChecklistCompleted,completedForDay:old.completedForDay,pendingFutureChecksCount:old.pendingFutureChecksCount,pendingCheckValidation:old.pendingCheckValidation,nextPlannedChecklistDate:old.nextPlannedChecklistDate,completedChecks:old.completedChecks,checklistItems:old.checklistItems,reviewFlow:rf}
              : {...activity,person,reviewFlow:rf};
          });
          const historicalMirrors=merged.filter((a:NotionCalendarActivity)=>a.isHandoffMirror||a.isDaySnapshot);
          const originals=merged.filter((a:NotionCalendarActivity)=>!a.isReviewMirror&&!a.isHandoffMirror&&!a.isDaySnapshot);
          const mirrors=originals.filter((a:NotionCalendarActivity)=>a.reviewFlow?.State==='pending'&&a.reviewFlow.LeaveVisualCopy===true&&normalizePerson(a.reviewFlow.OriginalPerson)!==normalizePerson(a.person)).map((a:NotionCalendarActivity)=>({...a,pageId:'review-mirror-'+a.pageId,person:normalizePerson(a.reviewFlow!.OriginalPerson),isReviewMirror:true,title:'[COPIA REVISIÓN] '+a.title}));
          const combined=[...originals,...mirrors,...historicalMirrors];const confirmed=mergeCalendarSnapshot(prev,combined,currentDate,readBoundary);
          hasUnscannedAfterMerge = confirmed.some(a => !a.isReviewMirror && !a.isHandoffMirror && !a.isDaySnapshot && !a.checklistScanned);
          writeCalendarLocalCache(currentDate, confirmed, syncCursorRef.current);
          queueMicrotask(()=>anfetaSync.broadcast({type:'CALENDAR_REFRESHED',date:currentDate,activities:confirmed,readStartedAt:readBoundary}));return confirmed;
        });
        setCacheMeta(data.cacheMeta||{source:'notion',updatedAt:new Date().toISOString()});
        if (data.cacheMeta?.source === 'supabase' && syncCursorRef.current && !stopped) {
          if (supabaseDeltaTimer) clearTimeout(supabaseDeltaTimer);
          supabaseDeltaTimer = setTimeout(() => void syncIncremental(false), 120);
        }
        if(!light){const wasBasic=basic;basic=false;
          enrichOffset=data.nextEnrichOffset || 0;
          if((wasBasic||enrichOffset) && hasUnscannedAfterMerge)enrichmentTimer=setTimeout(()=>void refresh(),wasBasic?1200:400);
        }
        const isBgSyncWarning = data.warning && /copia Supabase|copia disponible/i.test(data.warning);
        if (!isBgSyncWarning) setRefreshWarning(data.warning || '');
      } catch (e) { if (!stopped) {const message=e instanceof Error && e.name==='TimeoutError'?'Actualización demorada; se conserva el calendario y se volverá a intentar.':e instanceof Error ? e.message : 'No se pudo actualizar el calendario.';setRefreshWarning(message);} }
      finally {if(light)lightBusy=false;else busy = false;if(refreshQueued&&!stopped){refreshQueued=false;enrichmentTimer=setTimeout(()=>void syncIncremental(false),250);}}
    };
    const hydrated = readCalendarLocalCache(currentDate, currentUser);
    if (hydrated && hydrated.activities.length > 0 && hydrated.syncCursor) {
      syncCursorRef.current = hydrated.syncCursor;
      void syncIncremental(false);
      void refresh();
    } else {
      void refresh();
    }
    const fastRefresh=()=>{void syncIncremental(false);};
    const resumeRefresh=()=>{if(refreshQueued)void syncIncremental(false);};
    const onVisibility=()=>{if(!document.hidden)void syncIncremental(false);};
    deltaTimer = setInterval(()=>{if(!document.hidden)void syncIncremental(false);}, liveSync ? 90000 : 20000);

    // Suscripción en tiempo real (solo en vista Calendario) vía Supabase Realtime
    let realtimeFallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const supabase = liveSync ? getSupabaseBrowserClient() : null;
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (liveSync && supabase) {
      setLiveStatus('connecting');
      channel = supabase
        .channel(`calendar-live:${currentDate}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notion_page_events' },
          (payload: any) => {
            if (stopped) return;
            const row = payload?.new || payload?.old;
            const pageId = typeof row?.page_id === 'string' ? row.page_id : '';
            if (!pageId) return;
            if (pending.current.size > 0) {
              refreshQueued = true;
              return;
            }
            if (row?.state === 'deleted' || payload?.eventType === 'DELETE') {
              setActivitiesList(prev => {
                const next = filterDeletedPages(applyIncrementalCalendarDelta(prev, [], [pageId], currentDate), currentUser);
                if (next !== prev) writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
                return next;
              });
              setTransientStatus({ kind: 'updated', text: '⚡ Actualizado en vivo' }, 3000);
              return;
            }
            const cal = row?.properties?.calendarActivity as NotionCalendarActivity | undefined;
            if (cal && typeof cal === 'object' && cal.start) {
              if (mexicoDate(cal.start) === currentDate) {
                setActivitiesList(prev => {
                  const next = filterDeletedPages(applyIncrementalCalendarDelta(prev, protectSaved([cal]), [], currentDate), currentUser);
                  if (next !== prev) {
                    writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
                    queueMicrotask(() => anfetaSync.broadcast({ type: 'CALENDAR_REFRESHED', date: currentDate, activities: next, readStartedAt: Date.now() }));
                  }
                  return next;
                });
              } else {
                setActivitiesList(prev => {
                  const next = filterDeletedPages(applyIncrementalCalendarDelta(prev, [], [pageId], currentDate), currentUser);
                  if (next !== prev) writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
                  return next;
                });
              }
              setCacheMeta((prev: any) => ({ ...(prev || {}), source: 'notion-realtime', updatedAt: new Date().toISOString() }));
              setLiveCardNotice(pageId, { kind: 'updated', text: '⚡ Actualización recibida · Aplicada' }, 4500);
              setTransientStatus({ kind: 'updated', text: '⚡ Actualizado en vivo' }, 3000);
            } else {
              setLiveCardNotice(pageId, { kind: 'applying', text: '⚡ Actualización recibida · Aplicando cambios…' }, 6000);
              if (realtimeFallbackTimer) clearTimeout(realtimeFallbackTimer);
              realtimeFallbackTimer = setTimeout(() => { if (!stopped && !document.hidden) void syncIncremental(false); }, 150);
            }
          }
        )
        .subscribe((status: string) => {
          if (stopped) return;
          if (status === 'SUBSCRIBED') setLiveStatus('connected');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setLiveStatus('error');
          else if (status === 'CLOSED') setLiveStatus('off');
        });
    } else {
      setLiveStatus('off');
    }

    window.addEventListener('anfeta_calendar_idle',resumeRefresh);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('anfeta_data_refreshed',fastRefresh);window.addEventListener('online',fastRefresh);window.addEventListener('anfeta_calendar_refresh',fastRefresh);
    return () => {stopped = true; manualSyncRef.current = null; setIncrementalSyncing(false); setLiveStatus('off'); if (statusClearTimerRef.current) { clearTimeout(statusClearTimerRef.current); statusClearTimerRef.current = null; } controller.abort(); if(enrichmentTimer)clearTimeout(enrichmentTimer); if(supabaseDeltaTimer)clearTimeout(supabaseDeltaTimer); if(realtimeFallbackTimer)clearTimeout(realtimeFallbackTimer); if(deltaTimer)clearInterval(deltaTimer); if (channel && supabase) { void supabase.removeChannel(channel); } window.removeEventListener('anfeta_data_refreshed',fastRefresh);window.removeEventListener('online',fastRefresh);window.removeEventListener('anfeta_calendar_refresh',fastRefresh);window.removeEventListener('anfeta_calendar_idle',resumeRefresh);document.removeEventListener('visibilitychange', onVisibility);};
  }, [currentDate, currentUser, active, liveSync]);

  useEffect(()=>{
    if(!active || (!filterCobros && !filterPagos))return;
    const controller=new AbortController();let running=false;setFinanceItems([]);setFinanceWarning('');setFinanceLoading(true);
    const load=async(force=false)=>{if(running||controller.signal.aborted)return;running=true;try{const response=await fetch('/api/data?type=calendar-finance&date='+currentDate+(force?'&fresh=1':''),{signal:controller.signal});const data=await readApiJson(response);if(!controller.signal.aborted){setFinanceItems(data.items || []);setFinanceWarning(data.warning || '');}}catch(error){if(!controller.signal.aborted)setFinanceWarning(error instanceof Error?error.message:'No se pudo cargar Cobros/Pagos.');}finally{running=false;if(!controller.signal.aborted)setFinanceLoading(false);}};
    const refresh=(event?:Event)=>{if(!document.hidden)void load(event?.type==='anfeta_finance_refresh'||event?.type==='anfeta_data_refreshed');};void load();window.addEventListener('anfeta_finance_refresh',refresh);window.addEventListener('anfeta_data_refreshed',refresh);window.addEventListener('online',refresh);return()=>{controller.abort();window.removeEventListener('anfeta_finance_refresh',refresh);window.removeEventListener('anfeta_data_refreshed',refresh);window.removeEventListener('online',refresh);};
  },[currentDate,currentUser,filterCobros,filterPagos,active]);

  const handleChangeZoom = (delta: number) => {
    setPixelsPerHour((prev) => calendarDisplayHeight(prev + delta));
  };

  const handleGridIntervalChange = (newInterval:number) => setGridInterval(calendarGridInterval(newInterval));

  const handleUpdateActivity = React.useCallback(async (pageId: string, updates: Partial<NotionCalendarActivity> & { reviewer?: string; handoff?:boolean; reviewAction?:'return'|'reassign';note?:string;leaveVisualCopy?: boolean;titleDescription?:string;expectedTitle?:string;expectedStart?:string;expectedEnd?:string;allowOverlap?:boolean }) => {
    const original = activitiesListRef.current.find((a: NotionCalendarActivity) => a.pageId === pageId);
    if (!original || !canEditActivity(currentUser, original)) { setError('No puedes modificar esta actividad o está bloqueada.'); return false; }

    const isScheduleMove =
      Boolean(updates.start) &&
      !updates.reviewer &&
      !updates.reviewAction &&
      !updates.handoff &&
      updates.titleDescription === undefined &&
      updates.ftfVerified === undefined &&
      updates.status === undefined;

    if (isScheduleMove && updates.start) {
      const queue = scheduleQueueRef.current!;
      const confirmedBase = cardConfirmedRef.current.get(pageId) || original;
      const target = {
        start: updates.start,
        end: updates.end || confirmedBase.end,
        ...(updates.person ? { person: updates.person } : {}),
        ...(updates.allowOverlap ? { allowOverlap: true } : {}),
      };

      if (isNoOpScheduleMove(confirmedBase, target)) {
        if (!queue.hasPending(pageId)) setCardMoveState(pageId, null);
        return true;
      }

      const retryMove = () => {
        void handleUpdateActivity(pageId, {
          start: target.start,
          end: target.end,
          ...(target.person ? { person: target.person } : {}),
          ...(target.allowOverlap ? { allowOverlap: true } : {}),
        });
      };

      const applyRestored = (fallback: NotionCalendarActivity, seq: number) => {
        if (latestCardSeqRef.current.get(pageId) !== seq) return;
        setActivitiesList(prev => prev.map(a => a.pageId === pageId ? fallback : a));
        setSelectedActivity(prev => prev?.pageId === pageId ? fallback : prev);
      };

      const commitConfirmed = (saved: NotionCalendarActivity, base: NotionCalendarActivity, seq: number, warning?: string) => {
        if (latestCardSeqRef.current.get(pageId) !== seq) return;
        if (!isUndoingRef.current && base && (saved.start !== base.start || saved.end !== base.end || saved.person !== base.person)) {
          undoStackRef.current.push({
            pageId,
            previousSchedule: {
              start: base.start,
              end: base.end,
              person: base.person,
              status: base.status,
            },
            title: base.title || 'Actividad',
          });
          if (undoStackRef.current.length > 25) undoStackRef.current.shift();
          setUndoCount(undoStackRef.current.length);
        }
        cardConfirmedRef.current.delete(pageId);
        recentSaves.current.set(pageId, { activity: saved, until: Date.now() + 60000 });
        setActivitiesList(prev => {
          const next = prev.filter(a => a.pageId !== pageId && a.pageId !== 'review-mirror-' + pageId);
          next.push(saved);
          if (saved.reviewFlow?.State === 'pending' && saved.reviewFlow.LeaveVisualCopy === true && normalizePerson(saved.reviewFlow.OriginalPerson) !== normalizePerson(saved.person)) {
            next.push({ ...saved, pageId: 'review-mirror-' + pageId, person: normalizePerson(saved.reviewFlow.OriginalPerson), isReviewMirror: true, title: '[COPIA REVISIÓN] ' + saved.title });
          }
          writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
          return next;
        });
        setSelectedActivity(prev => prev?.pageId === pageId ? saved : prev);
        anfetaSync.broadcast({ type: 'ACTIVITY_UPDATED', confirmed: true, pageId, updates: saved });
        const rangeLabel = formatScheduleRange(saved.start, saved.end);
        setCardMoveState(pageId, {
          status: 'saved',
          label: rangeLabel ? `✓ Horario guardado: ${rangeLabel}` : '✓ Horario guardado',
          detail: saved.title,
          seq,
        }, 4200);
        showCreationResult(
          true,
          rangeLabel ? `Horario guardado: ${rangeLabel}` : 'Horario guardado',
          saved.title,
          saved.pageUrl,
          pageId,
          false,
          { tone: 'success' }
        );
        const isBgWarning = warning && /copia Supabase|copia disponible/i.test(warning);
        if (!isBgWarning) setError(warning || '');
        window.dispatchEvent(new Event('anfeta_review_saved'));
        if (saved.start) {
          const date = mexicoDate(saved.start);
          if (date !== currentDate) onSelectDate(date);
        }
      };

      const enqueued = queue.enqueue(pageId, target, async (queuedTarget, seq) => {
        const base = cardConfirmedRef.current.get(pageId) || confirmedBase;
        const rangeLabel = formatScheduleRange(queuedTarget.start, queuedTarget.end);
        setCardMoveState(pageId, {
          status: 'saving',
          label: 'Guardando horario…',
          detail: rangeLabel ? `Guardando ${rangeLabel} en Notion` : 'Guardando en Notion…',
          seq,
          target: queuedTarget,
        });
        try {
          const response = await offlineAwareFetch('/api/data', {
            action: 'update-activity-schedule',
            payload: {
              id: pageId,
              currentUser,
              expectedTitle: base.title,
              expectedStart: updates.expectedStart || base.start,
              expectedEnd: updates.expectedEnd || base.end,
              expectedStatus: base.status,
              expectedPerson: base.person,
              start: queuedTarget.start,
              end: queuedTarget.end,
              ...(queuedTarget.person ? { person: queuedTarget.person } : {}),
              ...(queuedTarget.allowOverlap ? { allowOverlap: true } : {}),
            },
          });
          const data = await readApiJson(response);
          if (data.queued) {
            applyRestored(base, seq);
            cardConfirmedRef.current.delete(pageId);
            setCardMoveState(pageId, null);
            setError('Cambio guardado localmente. Se confirmará al recuperar conexión; la tarjeta conserva los datos del servidor.');
            return false;
          }
          if (!response.ok || !data.success || !data.activity) {
            throw calendarSaveError(data, response.status);
          }
          commitConfirmed(data.activity, base, seq, data.warning);
          return true;
        } catch (err: any) {
          const classified = classifyScheduleError(err);

          if (classified.shouldVerifyPersisted) {
            setCardMoveState(pageId, {
              status: 'verifying',
              label: 'Comprobando en Notion…',
              detail: 'La respuesta tardó; verificando si el horario se guardó.',
              seq,
              target: queuedTarget,
            });
            try {
              const snapRes = await fetch('/api/data', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'activity-edit-snapshot', payload: { pageId } }),
                signal: AbortSignal.timeout(15000),
              });
              const snapData = await readApiJson(snapRes);
              if (snapRes.ok && snapData?.activity) {
                const persisted: NotionCalendarActivity = { ...base, ...snapData.activity };
                const outcome = reconcileTimedOutSchedule(queuedTarget, persisted);
                if (outcome === 'persisted') {
                  commitConfirmed(persisted, base, seq);
                  return true;
                }
                applyRestored(persisted, seq);
                cardConfirmedRef.current.delete(pageId);
                recentSaves.current.delete(pageId);
                setCardMoveState(pageId, {
                  status: 'error',
                  label: 'Tiempo agotado · sin guardar',
                  detail: 'Comprobado en Notion: se conservó el horario anterior.',
                  errorKind: 'timeout',
                  canRetry: true,
                  seq,
                  target: queuedTarget,
                });
                showCreationResult(
                  false,
                  'No se confirmó a tiempo',
                  'Comprobamos en Notion y el horario anterior sigue activo. Puedes reintentar.',
                  undefined,
                  pageId,
                  false,
                  { tone: 'warning', onRetry: retryMove, retryLabel: 'Reintentar movimiento' }
                );
                return false;
              }
            } catch {
              // Verification itself timed out or failed; restore previous visible state with explicit uncertainty.
            }
            applyRestored(base, seq);
            cardConfirmedRef.current.delete(pageId);
            recentSaves.current.delete(pageId);
            setCardMoveState(pageId, {
              status: 'error',
              label: 'Sin confirmar en Notion',
              detail: 'Tiempo de espera agotado. Actualiza el calendario para comprobar o reintenta.',
              errorKind: 'timeout',
              canRetry: true,
              seq,
              target: queuedTarget,
            });
            showCreationResult(
              false,
              'Tiempo de espera agotado',
              'No se pudo comprobar en Notion si el horario cambió. Actualiza o vuelve a intentar.',
              undefined,
              pageId,
              false,
              { tone: 'warning', onRetry: retryMove, retryLabel: 'Reintentar' }
            );
            return false;
          }

          applyRestored(base, seq);
          if (!queue.isQueued(pageId)) cardConfirmedRef.current.delete(pageId);
          recentSaves.current.delete(pageId);

          if (classified.isConflict) {
            setCardMoveState(pageId, null);
            const match = typeof classified.message === 'string'
              ? classified.message.match(/El horario se empalma con «([^»]+)».+Horario libre sugerido:\s*(\d{2}:\d{2})[–-](\d{2}:\d{2})/i)
              : null;
            const freeMatch = match
              ? {
                  start: mexicoDate(queuedTarget.start || base.start) + 'T' + match[2] + ':00-06:00',
                  end: mexicoDate(queuedTarget.end || base.end) + 'T' + match[3] + ':00-06:00',
                }
              : undefined;
            setScheduleConflict({
              pageId,
              conflictTitle: classified.conflictTitle || (match ? match[1] : 'otra actividad'),
              suggestedSlot: classified.suggestedSlot || freeMatch,
              updates: {
                start: queuedTarget.start,
                end: queuedTarget.end,
                ...(queuedTarget.person ? { person: queuedTarget.person } : {}),
              },
            });
            return false;
          }

          if (classified.kind === 'stale') {
            window.dispatchEvent(new Event('anfeta_calendar_refresh'));
          }

          setCardMoveState(pageId, {
            status: 'error',
            label: classified.title,
            detail: classified.message,
            errorKind: classified.kind,
            canRetry: classified.canRetry,
            seq,
            target: queuedTarget,
          });
          setError(classified.message);
          showCreationResult(
            false,
            classified.title,
            classified.message,
            undefined,
            pageId,
            false,
            {
              tone: classified.kind === 'wait' ? 'warning' : 'error',
              ...(classified.canRetry ? { onRetry: retryMove, retryLabel: 'Reintentar' } : {}),
            }
          );
          return false;
        } finally {
          if (!queue.isQueued(pageId)) {
            pending.current.delete(pageId);
          }
          setSaveRevision(v => v + 1);
          if (!pending.current.size) window.dispatchEvent(new Event('anfeta_calendar_idle'));
        }
      });

      if (!enqueued.accepted) {
        const notice =
          enqueued.reason === 'ALREADY_SAVING'
            ? 'Esta actividad ya está guardando su horario. Espera un momento antes de moverla otra vez.'
            : 'Hay varios movimientos en fila. Espera a que terminen antes de mover otra actividad.';
        showCreationResult(true, 'Movimiento en espera', notice, undefined, pageId, false, { tone: 'warning' });
        return false;
      }

      if (!cardConfirmedRef.current.has(pageId)) {
        cardConfirmedRef.current.set(pageId, confirmedBase);
      }
      latestCardSeqRef.current.set(pageId, enqueued.seq);
      pending.current.add(pageId);
      mutationVersion.current++;
      setError('');
      setSaveRevision(v => v + 1);

      const optimistic: NotionCalendarActivity = {
        ...confirmedBase,
        start: target.start,
        end: target.end,
        ...(target.person ? { person: target.person } : {}),
      };
      setActivitiesList(prev => prev.map(a => a.pageId === pageId ? optimistic : a));
      setSelectedActivity(prev => prev?.pageId === pageId ? optimistic : prev);

      if (enqueued.queuedImmediately) {
        const rangeLabel = formatScheduleRange(target.start, target.end);
        setCardMoveState(pageId, {
          status: 'queued',
          label: 'En espera…',
          detail: rangeLabel ? `En fila para guardar ${rangeLabel}` : 'En fila para guardar horario',
          seq: enqueued.seq,
          target,
        });
        showCreationResult(
          true,
          'En espera para guardar',
          `${confirmedBase.title}${rangeLabel ? ` → ${rangeLabel}` : ''}`,
          undefined,
          pageId,
          true,
          { tone: 'info' }
        );
      } else {
        setCardMoveState(pageId, {
          status: 'saving',
          label: 'Guardando horario…',
          detail: formatScheduleRange(target.start, target.end),
          seq: enqueued.seq,
          target,
        });
      }

      return await enqueued.promise;
    }

    if (pending.current.has(pageId)) { setError('Espera a que termine el guardado de esta actividad.'); return false; }
    pending.current.add(pageId); mutationVersion.current++; setError('');
    let expectedReviewUpdatedAt=original.reviewFlow?.UpdatedAt||null;
    if(updates.reviewer||updates.reviewAction||updates.handoff){
      try{
        const response=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'activity-edit-snapshot',payload:{pageId}})}),data=await response.json();
        if(!response.ok||!data.activity)throw Error(data.error||'No se pudo verificar el estado actual.');
        const fresh=data.activity;
        const preflight=reviewPreflight(original,fresh);
        if(preflight.changed){setActivitiesList(prev=>prev.map(a=>a.pageId===pageId?{...a,...fresh}:a));setSelectedActivity(prev=>prev?.pageId===pageId?{...prev,...fresh}:prev);throw Error('Se actualizaron los datos de la actividad porque cambiaron. Conserva tu selección, revisa el cambio y confirma de nuevo.');}
        expectedReviewUpdatedAt=preflight.expectedReviewUpdatedAt;
      }catch(e){pending.current.delete(pageId);setSaveRevision(v=>v+1);setError(e instanceof Error?e.message:'No se pudo verificar el flujo.');if(updates.reviewer)rememberReviewFailure(pageId,e);return false;}
    }
    const originalMirror=activitiesListRef.current.find((a: NotionCalendarActivity)=>a.pageId==='review-mirror-'+pageId);
    const restoreSchedule=()=>{if(updates.start){setActivitiesList(prev=>prev.map(a=>a.pageId===pageId?original:a));setSelectedActivity(prev=>prev?.pageId===pageId?original:prev);}};
    if(updates.start){const moving={...original,...updates};setActivitiesList(prev=>prev.map(a=>a.pageId===pageId?moving:a));setSelectedActivity(prev=>prev?.pageId===pageId?moving:prev);}
    if (!isUndoingRef.current && original && (updates.start || updates.end || updates.person)) {
      undoStackRef.current.push({
        pageId,
        previousSchedule: {
          start: original.start,
          end: original.end,
          person: original.person,
          status: original.status,
        },
        title: original.title || 'Actividad',
      });
      if (undoStackRef.current.length > 25) undoStackRef.current.shift();
      setUndoCount(undoStackRef.current.length);
    }
    try {
      const response = await offlineAwareFetch('/api/data', { action:updates.titleDescription!==undefined?'update-activity-details':updates.start ? 'update-activity-schedule' : updates.reviewer || updates.person ? 'update-activity-assignee' : 'update-activity-status', payload:{id:pageId,currentUser,expectedTitle:original.title,expectedStart:original.start,expectedEnd:original.end,expectedStatus:original.status,expectedPerson:original.person,...((updates.reviewer||updates.reviewAction||updates.handoff)?{expectedReviewUpdatedAt}:{}),...updates,...(updates.start?{expectedStart:updates.expectedStart||original.start,expectedEnd:updates.expectedEnd||original.end}:{})} });
      const data = await response.json();
      if(data.queued){restoreSchedule();setError('Cambio guardado localmente. Se confirmará al recuperar conexión; la tarjeta conserva los datos del servidor.');return false;}
      if (!response.ok || !data.success || !data.activity) throw calendarSaveError(data, response.status);
      showCreationResult(true, 'Actividad guardada en Notion', original.title, data.activity?.pageUrl, pageId, false, { tone: 'success' });
      const saved: NotionCalendarActivity = updates.ftfVerified!==undefined?{...data.activity,checklistTotal:original.checklistTotal,checklistCompleted:original.checklistCompleted,checklistScanned:original.checklistScanned,checklistItems:original.checklistItems,completedChecks:original.completedChecks,todayChecklistCompleted:original.todayChecklistCompleted}:data.activity;
      if(updates.handoff){setVisiblePeople(prev=>prev.includes(saved.person)?prev:[...prev,saved.person]);if(Array.isArray(data.handoffCopies))for(const copy of data.handoffCopies)recentHandoffs.current.set(copy.pageId,{activity:copy,until:Date.now()+120000});}
      recentSaves.current.set(pageId,{activity:saved,until:Date.now()+60000});
      setActivitiesList(prev => {
        const next = prev.filter(a => a.pageId !== pageId && a.pageId !== 'review-mirror-' + pageId);
        next.push(saved);
        if(Array.isArray(data.handoffCopies)){for(const copy of data.handoffCopies){if(!next.some(a=>a.pageId===copy.pageId))next.push(copy);}}
        if (saved.reviewFlow?.State === 'pending' && saved.reviewFlow.LeaveVisualCopy === true && normalizePerson(saved.reviewFlow.OriginalPerson) !== normalizePerson(saved.person)) next.push({...saved, pageId:'review-mirror-' + pageId, person:normalizePerson(saved.reviewFlow.OriginalPerson), isReviewMirror:true, title:'[COPIA REVISIÓN] ' + saved.title});
        writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
        return next;
      });
      setSelectedActivity(prev => prev?.pageId === pageId ? saved : prev);
      // Broadcast only the state confirmed by Notion.
      anfetaSync.broadcast({type:'ACTIVITY_UPDATED',confirmed:true,pageId,updates:saved});
      const isBgWarning = data.warning && /copia Supabase|copia disponible/i.test(data.warning);
      if (!isBgWarning) setError(data.warning || '');
      window.dispatchEvent(new Event('anfeta_review_saved'));
      if(updates.start&&saved.start){const date=mexicoDate(saved.start);if(date!==currentDate)onSelectDate(date);}
      return true;
    } catch (error: any) {
      restoreSchedule();
      recentSaves.current.delete(pageId);
      const msg = error instanceof Error ? error.message : 'No se pudo guardar la actividad.';
      const isConflict = error?.code === 'SCHEDULE_CONFLICT' || (typeof msg === 'string' && msg.includes('El horario se empalma con'));
      if (isConflict) {
        const match = typeof msg === 'string' ? msg.match(/El horario se empalma con «([^»]+)».+Horario libre sugerido:\s*(\d{2}:\d{2})[–-](\d{2}:\d{2})/i) : null;
        const freeMatch = match ? { start: mexicoDate(updates.start || original.start) + 'T' + match[2] + ':00-06:00', end: mexicoDate(updates.end || original.end) + 'T' + match[3] + ':00-06:00' } : undefined;
        setScheduleConflict({ pageId, conflictTitle: error?.conflictTitle || (match ? match[1] : 'otra actividad'), suggestedSlot: error?.suggestedSlot || freeMatch, updates });
      }
      if(updates.reviewer)setActivitiesList(prev=>[...prev.filter(a=>a.pageId!==pageId&&a.pageId!=='review-mirror-'+pageId),original,...(originalMirror?[originalMirror]:[])]);
      setError(error instanceof Error ? error.message : 'Error de conexión.');
      if(!isConflict)showCreationResult(false, 'Error al guardar en Notion', error instanceof Error ? error.message : 'No se pudo guardar la actividad.');
      if(updates.reviewer)rememberReviewFailure(pageId,error);
      return false;
    } finally { pending.current.delete(pageId);setSaveRevision(v=>v+1);if(!pending.current.size)window.dispatchEvent(new Event('anfeta_calendar_idle')); }
  }, [currentUser, currentDate, onSelectDate, setCardMoveState]);

  const handleBatchScheduleChanges = React.useCallback(async (changes: BatchScheduleChange[], undoLabel: string) => {
    if (!changes.length) return false;
    const originalsById = new Map(activitiesListRef.current.map(a => [a.pageId, a]));
    const lockedIds = changes.filter(c => pending.current.has(c.pageId));
    if (lockedIds.length > 0) {
      setError('Espera a que termine el guardado de las actividades seleccionadas.');
      return false;
    }

    const previousBatch = changes
      .map((c) => {
        const orig = originalsById.get(c.pageId);
        if (!orig) return null;
        return {
          pageId: c.pageId,
          title: orig.title || 'Actividad',
          previousSchedule: { start: orig.start, end: orig.end, person: orig.person },
        };
      })
      .filter((x): x is { pageId: string; title: string; previousSchedule: { start: string; end: string; person: string } } => Boolean(x));

    changes.forEach(c => pending.current.add(c.pageId));
    mutationVersion.current++;
    setError('');
    setSaveRevision(v => v + 1);

    const changeMap = new Map(changes.map(c => [c.pageId, c]));
    setActivitiesList(prev => prev.map(a => {
      const ch = changeMap.get(a.pageId);
      if (!ch) return a;
      return { ...a, start: ch.start, end: ch.end, ...(ch.person ? { person: ch.person } : {}) };
    }));

    const restoreAll = () => {
      setActivitiesList(prev => prev.map(a => originalsById.get(a.pageId) || a));
    };

    try {
      const confirmed: NotionCalendarActivity[] = [];
      for (let i = 0; i < changes.length; i += 25) {
        const chunk = changes.slice(i, i + 25);
        const res = await fetch('/api/data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(115000),
          body: JSON.stringify({
            action: 'calendar-batch-schedule',
            payload: { currentUser, changes: chunk },
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo completar el movimiento en lote.');
        }
        const chunkResults = Array.isArray(data.results) ? data.results : [];
        const failed = chunkResults.find((r: any) => !r.success);
        for (const item of chunkResults) {
          if (item.success && item.activity) {
            confirmed.push(item.activity);
          }
        }
        if (!data.success || failed) {
          throw new Error(failed?.error || data.error || 'No se confirmaron todos los movimientos.');
        }
      }

      if (!isUndoingRef.current && previousBatch.length > 0) {
        undoStackRef.current.push({ batch: previousBatch, title: undoLabel });
        if (undoStackRef.current.length > 25) undoStackRef.current.shift();
        setUndoCount(undoStackRef.current.length);
      }

      const confirmedMap = new Map(confirmed.map(a => [a.pageId, a]));
      confirmed.forEach((act) => {
        recentSaves.current.set(act.pageId, { activity: act, until: Date.now() + 60000 });
        anfetaSync.broadcast({ type: 'ACTIVITY_UPDATED', confirmed: true, pageId: act.pageId, updates: act });
      });

      setActivitiesList((prev) => {
        const next = prev.map((a) => confirmedMap.get(a.pageId) || a);
        writeCalendarLocalCache(currentDate, next, syncCursorRef.current);
        return next;
      });
      setSelectedActivity((prev) => (prev && confirmedMap.get(prev.pageId)) || prev);
      showCreationResult(
        true,
        `${changes.length} actividades movidas en Notion`,
        undoLabel,
        confirmed[0]?.pageUrl,
        confirmed[0]?.pageId
      );
      return true;
    } catch (err: any) {
      restoreAll();
      const msg = err instanceof Error ? err.message : 'No se pudieron mover las actividades.';
      setError(msg);
      showCreationResult(false, 'Error al mover varias actividades', msg);
      return false;
    } finally {
      changes.forEach(c => pending.current.delete(c.pageId));
      setSaveRevision(v => v + 1);
      if (!pending.current.size) window.dispatchEvent(new Event('anfeta_calendar_idle'));
    }
  }, [currentUser, currentDate]);

  const handleUndo = React.useCallback(async () => {
    const last = undoStackRef.current.pop();
    setUndoCount(undoStackRef.current.length);
    if (!last) return;
    isUndoingRef.current = true;
    try {
      if (last.batch && last.batch.length > 0) {
        const byId = new Map(activitiesListRef.current.map(a => [a.pageId, a]));
        const restoreChanges: BatchScheduleChange[] = last.batch
          .map((item) => {
            const current = byId.get(item.pageId);
            if (!current || !item.previousSchedule.start || !item.previousSchedule.end) return null;
            return {
              pageId: item.pageId,
              title: current.title,
              expectedTitle: current.title,
              expectedStart: current.start,
              expectedEnd: current.end,
              start: item.previousSchedule.start,
              end: item.previousSchedule.end,
              ...(item.previousSchedule.person && normalizePerson(item.previousSchedule.person) !== normalizePerson(current.person)
                ? { person: item.previousSchedule.person }
                : {}),
              allowOverlap: true as const,
            };
          })
          .filter((x): x is BatchScheduleChange => Boolean(x));
        await handleBatchScheduleChanges(restoreChanges, `Deshacer: ${last.title}`);
        return;
      }
      if (last.pageId) {
        await handleUpdateActivity(last.pageId, {
          ...last.previousSchedule,
          allowOverlap: true,
        });
      }
    } finally {
      isUndoingRef.current = false;
    }
  }, [handleUpdateActivity, handleBatchScheduleChanges]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && multiSelectedIdsRef.current.size > 0 && !document.querySelector('dialog[open],[role="dialog"]')) {
        setMultiSelectedIds(new Set());
        lastMultiSelectedIdRef.current = null;
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const activeEl = document.activeElement;
        const isInput = activeEl && (
          activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable
        );
        if (isInput) return;
        if (undoStackRef.current.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo]);

  useEffect(() => {
    if (selectedActivity?.pageId && isDetailOpen) {
      anfetaSync.broadcast({
        type: 'ACTIVITY_VIEWING',
        pageId: selectedActivity.pageId,
        user: currentUser,
      });
      return () => {
        anfetaSync.broadcast({
          type: 'ACTIVITY_CLOSED',
          pageId: selectedActivity.pageId,
          user: currentUser,
        });
      };
    }
  }, [selectedActivity?.pageId, isDetailOpen, currentUser]);

  const handleCardChecklistUpdated = React.useCallback((pageId: string, updates: Partial<NotionCalendarActivity>) => {
    mutationVersion.current++;
    setActivitiesList(prev => prev.map(a => a.pageId === pageId ? { ...a, ...updates } : a));
    const saved = recentSaves.current.get(pageId);
    if (saved) saved.activity = { ...saved.activity, ...updates };
  }, []);

  const handleCardSelectActivity = React.useCallback((selected: NotionCalendarActivity) => {
    setSelectedActivity(selected);
    setIsDetailOpen(true);
  }, []);

  const startHour = 8;
  const endHour = 22;
  const totalHours = endHour - startHour;
  const canvasHeight = totalHours * pixelsPerHour;

  const hoursList = useMemo(() => {
    const list = [];
    for (let h = startHour; h <= endHour; h++) {
      list.push(`${h.toString().padStart(2, "0")}:00`);
    }
    return list;
  }, [startHour, endHour]);

  const [copyPreference,setCopyPreference]=useState<{owner:string;show:boolean}>({owner:'',show:true});
  const copyOwner=normalizePerson(currentUser),showCopies=copyPreference.owner===copyOwner?copyPreference.show:true;
  useEffect(()=>{
    const key=mirrorVisibilityKey(copyOwner);
    const restore=()=>{let show=true;try{show=localStorage.getItem(key)!=='hidden';}catch{}setCopyPreference({owner:copyOwner,show});};
    restore();const storage=(event:StorageEvent)=>{if(event.key===key||event.key===null)restore();};
    window.addEventListener('storage',storage);return()=>window.removeEventListener('storage',storage);
  },[copyOwner]);
  const toggleCopies=()=>{const show=!showCopies;setCopyPreference({owner:copyOwner,show});try{localStorage.setItem(mirrorVisibilityKey(copyOwner),show?'visible':'hidden');}catch{}};

  const filteredActivities = useMemo(() => {
    return filterDeletedPages(activitiesList,currentUser).filter((act) => {
      if(isTemporaryCalendarResponse(act)||!calendarCopyVisible(act,showCopies))return false;
      if(!act.start||mexicoDate(act.start)!==currentDate)return false;
      if (phaseFilter) {
        if (phaseFilter === 'terminated' && !isOperativeTerminatedResult(act)) return false;
        else if (phaseFilter === 'finalized' && !isFinalizedResult(act)) return false;
        else if (phaseFilter === 'completed' && workflowState(act.status, act.title) !== 'completed') return false;
        else if (phaseFilter !== 'terminated' && phaseFilter !== 'finalized' && phaseFilter !== 'completed' && workflowState(act.status, act.title) !== phaseFilter) return false;
      }
      if (searchFilterQuery && searchFilterQuery.trim()) {
        if (!matchesCalendarActivityFilter(act, searchFilterQuery)) return false;
      }
      return true;
    });
  }, [activitiesList, searchFilterQuery, phaseFilter,currentDate,currentUser,showCopies]);

  useEffect(()=>{const available=filteredActivities.filter(a=>visiblePeople.includes(normalizePerson(a.person)));setSelectedActivity(old=>(old&&available.find(a=>a.pageId===old.pageId))||available[0]||null);},[filteredActivities,visiblePeople]);
  const secondaryActivities = useMemo(() => {
    if (!filterSecondary) return [];
    return filteredActivities.filter(
      (act) => !act.isReviewMirror && titlePriority(act.title, act.person) === '22'
    );
  }, [filteredActivities, filterSecondary]);

  const activitiesByPerson = useMemo(() => {
    const map: Record<string, NotionCalendarActivity[]> = {};
    visiblePeople.forEach((p) => {
      map[p] = [];
    });
    filteredActivities.forEach((act) => {
      if (filterSecondary && !act.isReviewMirror && titlePriority(act.title, act.person) === '22') {
        return;
      }
      const canonical = normalizePerson(act.person);
      if (!map[canonical]) map[canonical] = [];
      map[canonical].push(act);
    });
    return map;
  }, [filteredActivities, visiblePeople, filterSecondary]);

  const positionedByPerson=useMemo(()=>Object.fromEntries(Object.entries(activitiesByPerson).map(([person,rows])=>[person,computeActivityOverlaps(rows,currentDate)])),[activitiesByPerson,currentDate]);

  const handleToggleMultiSelect = React.useCallback((activity: NotionCalendarActivity, shiftKey = false) => {
    if (!isMovableCalendarActivity(activity, currentUser)) return;
    const personKey = normalizePerson(activity.person);
    setMultiSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastMultiSelectedIdRef.current) {
        const colItems = (activitiesByPerson[personKey] || [])
          .filter((a) => isMovableCalendarActivity(a, currentUser))
          .sort((a, b) => mexicoMinutes(a.start) - mexicoMinutes(b.start));
        const idxA = colItems.findIndex((a) => a.pageId === lastMultiSelectedIdRef.current);
        const idxB = colItems.findIndex((a) => a.pageId === activity.pageId);
        if (idxA !== -1 && idxB !== -1) {
          const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
          for (let i = lo; i <= hi; i++) next.add(colItems[i].pageId);
          lastMultiSelectedIdRef.current = activity.pageId;
          return next;
        }
      }
      if (next.has(activity.pageId)) {
        next.delete(activity.pageId);
      } else {
        next.add(activity.pageId);
      }
      lastMultiSelectedIdRef.current = activity.pageId;
      return next;
    });
  }, [activitiesByPerson, currentUser]);

  const handleSelectPersonDay = React.useCallback((colPerson: string) => {
    const colItems = (activitiesByPerson[colPerson] || []).filter((a) =>
      isMovableCalendarActivity(a, currentUser)
    );
    if (!colItems.length) {
      setError(`No hay actividades móviles para ${colPerson} en este día.`);
      return;
    }
    setMultiSelectedIds((prev) => {
      const next = new Set(prev);
      colItems.forEach((a) => next.add(a.pageId));
      return next;
    });
    lastMultiSelectedIdRef.current = colItems[colItems.length - 1]?.pageId || null;
  }, [activitiesByPerson, currentUser]);

  const multiSelectedActivities = useMemo(() => {
    if (multiSelectedIds.size === 0) return [];
    return filteredActivities.filter(
      (a) => multiSelectedIds.has(a.pageId) && isMovableCalendarActivity(a, currentUser)
    );
  }, [filteredActivities, multiSelectedIds, currentUser]);

  const handleShiftMultiSelected = React.useCallback(async (deltaMinutes: number) => {
    const changes = buildMultiDeltaScheduleChanges(multiSelectedActivities, currentDate, deltaMinutes, currentUser);
    if (!changes.length) {
      setError('Las actividades seleccionadas ya están en el límite del horario (08:00–22:00).');
      return;
    }
    await handleBatchScheduleChanges(changes, `Desplazar ${changes.length} actividades (${deltaMinutes > 0 ? '+' : ''}${deltaMinutes} min)`);
  }, [multiSelectedActivities, currentDate, currentUser, handleBatchScheduleChanges]);

  const handlePushDownSelected = React.useCallback(async (normalizeOneHour = true) => {
    const changes = buildPushDownScheduleChanges(multiSelectedActivities, currentDate, currentUser, {
      normalizeOneHour,
    });
    if (!changes.length) {
      setError('Las actividades seleccionadas ya están abajo (21:00–22:00).');
      return;
    }
    await handleBatchScheduleChanges(changes, `Pasar ${changes.length} actividades abajo`);
  }, [multiSelectedActivities, currentDate, currentUser, handleBatchScheduleChanges]);

  const pushDownPreviewChanges = useMemo(() => {
    if (!pushDownDialog) return [];
    const colItems = activitiesByPerson[pushDownDialog.person] || [];
    return buildPushDownScheduleChanges(colItems, currentDate, currentUser, {
      normalizeOneHour: pushDownDialog.normalizeOneHour,
      onlyPending: pushDownDialog.onlyPending,
    });
  }, [pushDownDialog, activitiesByPerson, currentDate, currentUser]);

  const handleConfirmPushDown = React.useCallback(async () => {
    if (!pushDownDialog || !pushDownPreviewChanges.length || pushDownSaving) return;
    setPushDownSaving(true);
    try {
      const ok = await handleBatchScheduleChanges(
        pushDownPreviewChanges,
        `Pasar abajo (${pushDownDialog.person})`
      );
      if (ok) {
        setPushDownDialog(null);
      }
    } finally {
      setPushDownSaving(false);
    }
  }, [pushDownDialog, pushDownPreviewChanges, pushDownSaving, handleBatchScheduleChanges]);

  const [createSlotSeed, setCreateSlotSeed] = useState<{
    person: string;
    start: string;
    end: string;
  } | null>(null);

  // Current time tracking
  const [currentDateMinutes, setCurrentDateMinutes] = useState<number | null>(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (currentDate === todayStr) {
      return (now.getHours() - startHour) * 60 + now.getMinutes();
    }
    return null;
  });

  useEffect(() => {
    if(!active)return;
    const updateTime = () => {
      if(document.hidden)return;
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      if (currentDate === todayStr) {
        setCurrentDateMinutes((now.getHours() - startHour) * 60 + now.getMinutes());
      } else {
        setCurrentDateMinutes(null);
      }
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, [currentDate, startHour,active]);

  // Double click on an empty slot; one click must not open a modal.
  const handleColumnCanvasDoubleClick = (e: React.MouseEvent<HTMLDivElement>, colPerson: string) => {
    // Only trigger if clicking on the background canvas, not a child card
    if ((e.target as HTMLElement).closest('[data-activity-card="true"]')) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = Math.max(0, e.clientY - rect.top);
    const rawMinutes = (offsetY / pixelsPerHour) * 60;
    // Round to nearest 15 minutes
    let snappedMinutes = Math.round(rawMinutes / 15) * 15;
    const maxStartMinutes = (endHour - startHour) * 60 - 15;
    snappedMinutes = Math.min(Math.max(0, snappedMinutes), maxStartMinutes);

    const startTotalMinutes = startHour * 60 + snappedMinutes;
    const startH = Math.floor(startTotalMinutes / 60);
    const startM = startTotalMinutes % 60;

    // Default duration 60 mins (or up to 22:00)
    const endTotalMinutes = Math.min(endHour * 60, startTotalMinutes + 60);
    const endH = Math.floor(endTotalMinutes / 60);
    const endM = endTotalMinutes % 60;

    const startFormatted = `${String(startH).padStart(2, "0")}:${String(startM).padStart(2, "0")}`;
    const endFormatted = `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;

    setCreateSlotSeed({
      person: colPerson,
      start: startFormatted,
      end: endFormatted,
    });
    setShowCreate(true);
  };

  const cleanDragId=(id:unknown)=>String(id||'').replace(/-/g,'').toLowerCase();
  const handleCardDragStateChange = React.useCallback(
    (payload: { pageId: string; person: string; durationMinutes: number; offsetY: number; title: string } | null) => {
      setActiveDrag(payload);
      if (!payload) setDragPreview(null);
    },
    []
  );
  const handleColumnDragOver = (e: React.DragEvent, colPerson: string) => {
    if (e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const dragging = activeDragRef.current;
    if (!dragging) return;
    const canvas = e.currentTarget.querySelector<HTMLElement>('[data-calendar-canvas]');
    if (!canvas) return;
    const activity = activitiesListRef.current.find(a => cleanDragId(a.pageId) === cleanDragId(dragging.pageId));
    if (!activity) return;
    try {
      const rect = canvas.getBoundingClientRect();
      const proposed = calendarDropSchedule(activity, currentDate, {
        clientY: e.clientY,
        canvasTop: rect.top,
        offsetY: dragging.offsetY,
        pixelsPerHour,
        gridInterval,
        canvasHeight: rect.height,
        totalHours,
      });
      const conflict = calendarConflict(activitiesListRef.current, { ...activity, ...proposed, person: colPerson });
      const conflictTitle = conflict?.title;
      setDragPreview(prev => {
        if (
          prev &&
          prev.person === colPerson &&
          prev.start === proposed.start &&
          prev.end === proposed.end &&
          prev.conflictTitle === conflictTitle
        ) {
          return prev;
        }
        return { person: colPerson, start: proposed.start, end: proposed.end, conflictTitle };
      });
    } catch {
      // Ignore transient dragover geometry errors
    }
  };
  const handleDropOnColumn = (e: React.DragEvent, colPerson: string) => {
    e.preventDefault();
    stopAutoScroll();
    setDragPreview(null);
    setActiveDrag(null);
    try {
      const dataStr = e.dataTransfer.getData('application/x-anfeta-activity') || e.dataTransfer.getData('text/plain');
      if (!dataStr) return;
      const { pageId:dragPageId, offsetY = 0 } = JSON.parse(dataStr);
      const activity = activitiesListRef.current.find(a => cleanDragId(a.pageId) === cleanDragId(dragPageId));
      if (!activity || !canEditActivity(currentUser, activity)) {setError('No tienes permiso para mover esta actividad o está bloqueada.');return;}
      const pageId=activity.pageId;
      if(workflowState(activity.status,activity.title)==='completed'){setError('Esta revisión es histórica. Reactívala antes de cambiar su horario.');return;}
      const reassignment=normalizePerson(activity.person)!==colPerson;

      const canvas=e.currentTarget.querySelector<HTMLElement>('[data-calendar-canvas]');
      if(!canvas)throw Error('No se encontró el área del calendario para mover la actividad.');
      const canvasRect = canvas.getBoundingClientRect();
      const newSchedule=calendarDropSchedule(activity,currentDate,{clientY:e.clientY,canvasTop:canvasRect.top,offsetY:Number(offsetY),pixelsPerHour,gridInterval,canvasHeight:canvasRect.height,totalHours});

      if (multiSelectedIdsRef.current.has(pageId) && multiSelectedIdsRef.current.size > 1) {
        const selectedCards = activitiesListRef.current.filter(
          (a) =>
            multiSelectedIdsRef.current.has(a.pageId) &&
            mexicoDate(a.start) === currentDate &&
            isMovableCalendarActivity(a, currentUser)
        );
        if (selectedCards.length > 1) {
          const deltaMinutes = mexicoMinutes(newSchedule.start) - mexicoMinutes(activity.start);
          const changes = buildMultiDeltaScheduleChanges(
            selectedCards,
            currentDate,
            deltaMinutes,
            currentUser,
            reassignment ? colPerson : undefined
          );
          if (changes.length > 0) {
            void handleBatchScheduleChanges(
              changes,
              `Mover ${changes.length} actividades${reassignment ? ` a ${colPerson}` : ''}`
            );
          }
          return;
        }
      }

      if (isNoOpScheduleMove(cardConfirmedRef.current.get(pageId) || activity, { ...newSchedule, person: reassignment ? colPerson : undefined })) {
        return;
      }

      const moving={...activity,...newSchedule,person:colPerson};
      const conflict=calendarConflict(activitiesListRef.current,moving);
      if(conflict){const free=nearbyFreeCalendarSlots(activitiesListRef.current,moving)[0];setScheduleConflict({pageId,conflictTitle:conflict.title,suggestedSlot:free?{start:free.start,end:free.end}:undefined,newSchedule,targetPerson:colPerson,reassignment});return;}

      void handleUpdateActivity(pageId, {...newSchedule,...(reassignment?{person:colPerson}:{})});
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Movimiento inválido');
    }
  };

  // Red line Y position
  const currentTimeTop = currentDateMinutes !== null && currentDateMinutes >= 0 && currentDateMinutes <= totalHours * 60
    ? (currentDateMinutes / 60) * pixelsPerHour
    : null;

  const displayedPeople=peopleOrder.filter(person=>visiblePeople.includes(person));
  const currentLayout={order:peopleOrder,visible:visiblePeople,width:columnWidth,height:pixelsPerHour,gridInterval,phase:phaseFilter,extraHours,cobros:filterCobros,pagos:filterPagos,secondary:filterSecondary,financePosition,financeSlots,reminders:showReminders,updatedAt:layoutUpdatedAt};
  const applyCalendarLayout=(raw:any)=>{
    const saved=calendarLayoutPreference(raw,DEFAULT_COLLABORATORS);if(!saved)return;
    setHasWindowLayout(true);
    setPeopleOrder(saved.order as string[]);setVisiblePeople(saved.visible as string[]);
    setColumnWidth(saved.width);setPixelsPerHour(saved.height);setGridInterval(saved.gridInterval);
    setPhaseFilter(saved.phase);setExtraHours(saved.extraHours);setFilterCobros(saved.cobros);setFilterPagos(saved.pagos);setFilterSecondary(saved.secondary);setLayoutUpdatedAt(saved.updatedAt||Date.now());
    setFinancePosition(saved.financePosition as 'before'|'after');setFinanceSlots(saved.financeSlots);setShowReminders(saved.reminders);
  };
  const financeColumns=<>{(['cobro','pago'] as const).filter(kind=>kind==='cobro'?filterCobros:filterPagos).map(kind=><CalendarFinanceColumn key={kind} kind={kind} items={financeItems.filter(item=>item.kind===kind)} warning={financeWarning} loading={financeLoading} width={columnWidth} height={canvasHeight} pixelsPerHour={pixelsPerHour} date={currentDate} order={financeSlot(financeSlots[kind],displayedPeople.length)*3+(kind==='cobro'?0:1)} slot={financeSlot(financeSlots[kind],displayedPeople.length)} people={displayedPeople} onPosition={slot=>setFinanceSlots(prev=>({...prev,[kind]:slot}))} onWidth={setColumnWidth} onRefresh={()=>window.dispatchEvent(new Event('anfeta_finance_refresh'))} onClose={()=>kind==='cobro'?setFilterCobros(false):setFilterPagos(false)} />)}</>;


  return (
    <div className={"flex flex-col overflow-hidden bg-[#080B0F] "+(expandedCalendar?"fixed inset-0 z-[90]":"relative h-full flex-1")} style={{'--anfeta-grid-step':`${pixelsPerHour*gridInterval/60}px`,'--anfeta-calendar-bg':gridTheme.background,'--anfeta-hour-line':gridTheme.lines,'--anfeta-half-line':gridTheme.lines+'88','--anfeta-quarter-line':gridTheme.lines+'33','--anfeta-hour-text':gridTheme.hours} as React.CSSProperties}>
      <DailyWorkspace currentUser={currentUser}/>
      <UpdateNotice message={refreshWarning} owner={currentUser}/>
      {/* Notificación de Error / Alerta Visible y Elegante */}
      <DiagnosticMessage owner={currentUser} source="Calendario · acción" message={error} level="error"/>
      {headerSummary&&<CalendarSummaryModal activities={activitiesList} date={currentDate} person={headerSummary.person} onClose={()=>setHeaderSummary(null)}/>}
      {scheduleConflict && (<div className="fixed inset-0 z-[350] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-in fade-in duration-150"><div className="w-full max-w-md rounded-2xl border border-amber-500/60 bg-[#0C121D] p-5 shadow-2xl text-slate-100"><div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 font-bold text-lg">⚠️</span><div className="min-w-0 flex-1"><h3 className="font-semibold text-amber-200 text-sm">Conflicto de Horario (Empalme)</h3><p className="mt-1 text-xs text-slate-300 leading-relaxed">El horario propuesto coincide con <strong className="text-white">«{scheduleConflict.conflictTitle}»</strong>.</p></div></div><div className="mt-5 flex flex-col gap-2.5"><button type="button" onClick={()=>{const sc=scheduleConflict;setScheduleConflict(null);if(sc.updates){void handleUpdateActivity(sc.pageId,{...sc.updates,allowOverlap:true});}else if(sc.newSchedule){void handleUpdateActivity(sc.pageId,{...sc.newSchedule,...(sc.reassignment?{person:sc.targetPerson}:{}),allowOverlap:true});}}} className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/60 bg-amber-500/20 hover:bg-amber-500/30 px-3 py-2.5 text-xs font-semibold text-amber-200 transition-colors cursor-pointer">⚡ Aceptar que se empalme (Permitir traslape)</button>{scheduleConflict.suggestedSlot&&<button type="button" onClick={()=>{const sc=scheduleConflict;setScheduleConflict(null);const free=sc.suggestedSlot!;if(sc.updates){void handleUpdateActivity(sc.pageId,{...sc.updates,start:free.start,end:free.end});}else if(sc.newSchedule){void handleUpdateActivity(sc.pageId,{start:free.start,end:free.end,...(sc.reassignment?{person:sc.targetPerson}:{})});}}} className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/60 bg-cyan-500/20 hover:bg-cyan-500/30 px-3 py-2.5 text-xs font-semibold text-cyan-200 transition-colors cursor-pointer">🕒 Mover a hora más cercana ({scheduleConflict.suggestedSlot.start.slice(11,16)} – {scheduleConflict.suggestedSlot.end.slice(11,16)})</button>}<button type="button" onClick={()=>setScheduleConflict(null)} className="w-full rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-700/80 px-3 py-2 text-xs font-medium text-slate-300 transition-colors cursor-pointer">Cancelar movimiento</button></div></div></div>)}
      {selectedActivity&&canEditActivity(currentUser,selectedActivity)&&workflowState(selectedActivity.status,selectedActivity.title)!=='completed'&&<div className="flex gap-2 px-3 py-1 text-xs text-cyan-200"><span>Ajustar duración de actividad seleccionada:</span>{[-15,15].map(delta=><button key={delta} disabled={pending.current.has(selectedActivity.pageId)} onClick={()=>{try{setDurationProposal(planDurationCascade(activitiesList,selectedActivity.pageId,currentUser,delta));setShowBatch(true);}catch(e){setError(e instanceof Error?e.message:'No se pudo preparar el ajuste.');}}} className="rounded border border-cyan-900 px-2 disabled:opacity-40">{delta>0?'+15 en cadena':'−15 minutos'}</button>)}</div>}
      {showBatch && <CalendarBatchModal initialChanges={durationProposal} initialPerson={batchDefaults?.person} initialDay={batchDefaults?.day} activities={activitiesList} currentUser={currentUser} date={currentDate} onClose={()=>{setShowBatch(false);setBatchDefaults(null);setDurationProposal(undefined);}} onSaved={items=>{items.forEach(activity=>{recentSaves.current.set(activity.pageId,{activity,until:Date.now()+60000});});setActivitiesList(prev=>prev.map(a=>items.find(item=>item.pageId===a.pageId)||a));items.forEach(activity=>anfetaSync.broadcast({type:'ACTIVITY_UPDATED',confirmed:true,pageId:activity.pageId,updates:activity}));}} />}
      {showCreate && (
        <CreateActivityModal
          currentUser={currentUser}
          date={currentDate}
          initialPerson={createSlotSeed?.person}
          initialStart={createSlotSeed?.start}
          initialEnd={createSlotSeed?.end}
          onOpenTemplates={() => {
            setShowCreate(false);
            setShowTemplates(true);
          }}
          onClose={() => {
            setShowCreate(false);
            setCreateSlotSeed(null);
          }}
          onCreated={(activity) => {
            setActivitiesList(prev=>upsertCalendarActivity(prev,activity.pageId,activity,currentDate));
            anfetaSync.broadcast({
              type: "ACTIVITY_CREATED",confirmed:true,
              activity,
            });
            setShowCreate(false);
            setCreateSlotSeed(null);
          }}
        />
      )}
      {preferencesLoaded===preferencesKey&&<CalendarLayoutCloud key={preferencesKey} value={currentLayout} onRestore={applyCalendarLayout} autoRestore={!hasWindowLayout} currentUser={currentUser} onTriggerAutomation={onRunAutomation} onOpenAnnouncements={onOpenAnnouncements} cacheMeta={cacheMeta} />}
      <CalendarTopControls
        currentUser={currentUser}
        phaseFilter={phaseFilter}
        onPhaseFilter={setPhaseFilter}
        extraHours={extraHours}
        onExtraHours={()=>setExtraHours(prev=>!prev)}
        onOpenBatch={()=>{setBatchDefaults(null);setShowBatch(true);}}
        reviewNotifications={
          <CalendarReviewNotifications
            currentUser={currentUser}
            activities={activitiesList}
            onSelectActivity={openNotificationActivity}
            onSelectDate={onSelectDate}
          />
        }
        onCreateActivity={() => {
          setCreateSlotSeed(null);
          setShowCreate(true);
        }}
        currentDate={currentDate}
        onSelectDate={onSelectDate}
        availableDates={availableDates}
        visiblePeople={visiblePeople}
        onSoloPerson={(name) => setVisiblePeople([name])}
        onShowAllPeople={() => setVisiblePeople(DEFAULT_COLLABORATORS)}
        onOpenPeoplePicker={() => setShowPeoplePicker(true)}
        totalActivitiesCount={countedCalendarActivities(filteredActivities).length}
        pixelsPerHour={pixelsPerHour}
        gridInterval={gridInterval} onGridInterval={handleGridIntervalChange}
        displayControls={<>
          {hasMealBreakOption && (
            <button
              type="button"
              onClick={() => {
                setMealModalUser(currentUser);
                setShowMealModal(true);
              }}
              className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs transition-all cursor-pointer font-sans ${
                mealBreak.enabled
                  ? "bg-amber-950/70 border-amber-500/60 text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.25)] hover:bg-amber-900/60"
                  : "bg-slate-900/60 border-slate-700 text-slate-400 hover:text-slate-200"
              }`}
              title="Configurar u ocultar hora de comida / horario especial (1:00 PM – 2:00 PM)"
            >
              <Utensils className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-semibold">
                {mealBreak.enabled ? `Comida: ${formatHour12(mealBreak.startHour, mealBreak.startMinute)} – ${formatHour12(mealBreak.endHour, mealBreak.endMinute)}` : "Comida desactivada"}
              </span>
            </button>
          )}
          <button type="button" aria-pressed={showCopies} onClick={toggleCopies} title="Mostrar u ocultar solo las copias visuales transferidas; no cambia actividades originales ni la vista de otros usuarios" className="rounded border border-cyan-900 px-2 py-1 text-xs text-cyan-200">Copias transferidas: {showCopies?'visibles':'ocultas'}</button><button type="button" onClick={() => void handleUndo()} disabled={undoCount === 0} title="Deshacer último movimiento en calendario (Ctrl+Z)" className="rounded border border-cyan-800 bg-cyan-950/40 px-2 py-1 text-xs text-cyan-200 hover:bg-cyan-900/60 transition-colors disabled:opacity-40 flex items-center gap-1 cursor-pointer"><span>↶ Deshacer</span>{undoCount > 0 && <span className="text-[10px] bg-cyan-800 px-1 py-0.2 rounded-full font-mono">{undoCount}</span>}</button><CalendarDisplaySettings currentUser={normalizePerson(currentUser)} value={currentLayout} onChange={applyCalendarLayout} expanded={expandedCalendar} onToggleExpanded={()=>setExpandedCalendar(previous=>!previous)}/></>}
        onChangeZoom={handleChangeZoom}
        onResetZoom={() => setPixelsPerHour(72)}
        filterCobros={filterCobros}
        onToggleCobros={() => setFilterCobros(!filterCobros)}
        filterPagos={filterPagos}
        onTogglePagos={() => setFilterPagos(!filterPagos)}
        filterSecondary={filterSecondary}
        onToggleSecondary={() => setFilterSecondary(!filterSecondary)}
        onOpenReorder={() => {
          setReorderPerson(displayedPeople[0] || 'Neftali');
          setShowReorderModal(true);
        }}
        multiSelectMode={multiSelectMode}
        multiSelectCount={multiSelectedActivities.length}
        onToggleMultiSelectMode={() => setMultiSelectMode((prev) => !prev)}
        onOpenPushDown={() => {
          if (multiSelectedActivities.length > 0) {
            void handlePushDownSelected(true);
            return;
          }
          const defaultPerson =
            displayedPeople.length === 1
              ? displayedPeople[0]
              : displayedPeople.includes(normalizePerson(currentUser))
              ? normalizePerson(currentUser)
              : displayedPeople[0] || 'Neftali';
          setPushDownDialog({ person: defaultPerson, normalizeOneHour: true, onlyPending: true });
        }}
        onOpenTemplates={() => setShowTemplates(true)}
        onOpenReport={() => setShowReport(true)}
        onBackToSearch={() => onBackToSearch?.()}
        onSearchCollaborator={onSearchCollaborator}
        searchFilterQuery={searchFilterQuery}
        onClearSearchFilter={onClearSearchFilter}
        onRunAutomation={onRunAutomation}
        onOpenDailyProgress={onOpenDailyProgress}
        onRefresh={() => {
          if (manualSyncRef.current) void manualSyncRef.current();
          else onRefresh?.();
        }}
        isRefreshing={incrementalSyncing}
        refreshStatus={incrementalStatus}
        onOpenStandaloneWindow={onOpenStandaloneWindow}
        calendarPalette={calendarPalette}
        onTogglePalette={handleTogglePalette}
        onOpenWhatsappGroups={() => {
          setWhatsappModalPinPerson(undefined);
          setWhatsappModalInitialQuery("");
          setShowWhatsappModal(true);
        }}
      />
      {active&&canViewFtfDashboard(currentUser)&&<CalendarFtfPanel key={currentUser+':'+currentDate} currentUser={currentUser} date={currentDate} onOpenActivity={openNotificationActivity} onSelectDate={onSelectDate} onOpenDailyProgress={onOpenDailyProgress} />}

      <div className="px-3 py-1 border-b border-slate-800 text-xs flex flex-wrap items-center gap-4">
        <button
          type="button"
          aria-pressed={isPendientesOpen}
          onClick={() => toggleCalendarPendientes()}
          className={`cursor-pointer font-medium transition-colors ${
            isPendientesOpen ? "text-amber-300" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          📋 {isPendientesOpen ? "Ocultar" : "Mostrar"} Pendientes ({pendingTasks.filter((t) => !t.isCompleted && !t.isArchived).length})
        </button>
        <button aria-pressed={showReminders} onClick={()=>setShowReminders(v=>!v)} className={`cursor-pointer ${showReminders?"text-cyan-300":"text-slate-400 hover:text-slate-200"}`}>🔔 {showReminders?"Ocultar":"Mostrar"} recordatorios del día</button>
        <button
          type="button"
          aria-pressed={liveSync}
          onClick={toggleLiveSync}
          title="Sincronización en tiempo real vía Webhook + Supabase Realtime (solo en el Calendario; reduce el polling de respaldo a 90 s)"
          className={`cursor-pointer inline-flex items-center gap-1.5 rounded border px-2 py-0.5 transition-colors ${
            liveSync
              ? liveStatus === 'connected'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : liveStatus === 'error'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
              : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>⚡ En vivo</span>
          <span className="text-[10px] opacity-80">
            {!liveSync ? 'Apagado' : liveStatus === 'connected' ? 'Conectado' : liveStatus === 'error' ? 'Reintentando' : 'Conectando…'}
          </span>
        </button>
      </div>
      <details className="px-3 py-1 text-xs border-b border-slate-800"><summary className="cursor-pointer text-cyan-200">Diseño del calendario · fondo, líneas y horas</summary><div className="flex flex-wrap items-center gap-3 py-2">{Object.entries(calendarThemes).map(([key,value])=><button key={key} onClick={()=>setGridTheme(value)} className="rounded border border-slate-600 px-2 py-1">{key==='soft'?'Suave':key==='blue'?'Azul':'Alto contraste'}</button>)}{(['background','lines','hours'] as const).map(key=><label key={key} className="flex items-center gap-2">{key==='background'?'Fondo':key==='lines'?'Líneas':'Horas'}<input aria-label={'Color de '+key} type="color" value={gridTheme[key]} onChange={e=>setGridTheme(old=>({...old,[key]:e.target.value}))}/></label>)}</div></details>
      <div className="flex-1 flex overflow-hidden relative">
        {isPendientesOpen && (
          <div className="shrink-0 p-2 pr-0 flex overflow-hidden">
            <PendientesColumn
              onClose={() => toggleCalendarPendientes(false)}
              pendingTasks={pendingTasks}
              currentUser={currentUser}
              onToggleTask={(id) => onTogglePendingTask?.(id)}
              onToggleAttended={(id) => {
                const t = pendingTasks.find((x) => x.id === id);
                if (t && onEditPendingTask) {
                  onEditPendingTask(id, buildAttendedStatePatch(t, !t.isAttended, new Date()));
                }
              }}
              onOpenNewTaskModal={() => {
                setEditingTask(null);
                setPrefilledTaskTitle("");
                setIsNewTaskModalOpen(true);
              }}
              onOpenNewTaskModalWithTime={(timeStr) => {
                setEditingTask(null);
                setPrefilledTaskTitle(timeStr + " ");
                setIsNewTaskModalOpen(true);
              }}
              onEditTask={(task) => {
                setEditingTask(task);
                setIsNewTaskModalOpen(true);
              }}
              onUpdateTask={onEditPendingTask}
              onBatchUpdateTasks={onBatchEditPendingTasks}
              onDeleteTask={(id) => onDeletePendingTask?.(id)}
              onDeleteAllTasks={onDeleteAllPendingTasks}
              onReorderTasks={onReorderPendingTasks}
              onSelectTaskQuery={(q) => onSearchCollaborator?.(q)}
              onOpenTask={(task) => {
                const pageId = pendingActivityPageId(task);
                if (pageId) {
                  const cleanTarget = pageId.replace(/-/g, "").toLowerCase();
                  const match = activitiesList.find(
                    (a) => String(a.pageId || "").replace(/-/g, "").toLowerCase() === cleanTarget
                  );
                  if (match) {
                    handleCardSelectActivity(match);
                    return;
                  }
                  onBackToSearch?.();
                  window.dispatchEvent(new CustomEvent("anfeta_open_activity", { detail: { pageId } }));
                } else {
                  onSearchCollaborator?.(task.query || task.title);
                }
              }}
              onDuplicateTask={(task) => {
                onAddPendingTask?.({
                  title: `${task.title} (Copia)`,
                  description: task.description,
                  query: task.query || task.title,
                  scheduledDate: task.scheduledDate,
                  startTime: task.startTime,
                  endTime: task.endTime,
                  isPostMidnight: task.isPostMidnight,
                  url: task.url,
                  assignedTo: task.assignedTo,
                  assignedBy: task.assignedBy,
                  assignedAt: task.assignedAt,
                  isCompleted: false,
                  isAttended: false,
                  isArchived: false,
                });
              }}
            />
          </div>
        )}
        <div
          ref={scrollContainerRef}
          onDragOver={handleContainerDragOver}
          onDragLeave={(e) => {
            if (!scrollContainerRef.current?.contains(e.relatedTarget as Node)) {
              stopAutoScroll();
            }
          }}
          className="flex-1 flex overflow-auto scrollbar-thin relative select-none"
        >
          {/* Sticky Left Time Rail */}
          <div
            className="w-16 bg-[#0F141A] border-r border-[#26323E] flex-shrink-0 sticky left-0 z-45"
            style={{ height: `${canvasHeight + 56}px`,backgroundColor:'var(--anfeta-calendar-bg)' }}
          >
            <div className="h-14 border-b-2 border-[#496278] flex items-center justify-center text-xs font-bold font-mono text-cyan-100">
              HORA
            </div>
            <div className="relative overflow-hidden" style={{ height: `${canvasHeight}px` }}>
              <CalendarHourGrid pixelsPerHour={pixelsPerHour} />
              {hoursList.map((hour, idx) => {
                const isCurrentHour = currentTimeTop !== null && currentDateMinutes !== null && Math.floor(currentDateMinutes / 60) === idx;
                return (
                  <div key={hour}>
                    <div
                      style={{ top: `${idx * pixelsPerHour}px`,transform:idx===0?'translateY(0)':idx===hoursList.length-1?'translateY(-100%)':'translateY(-50%)',color:isCurrentHour?'#38BDF8':'var(--anfeta-hour-text)',backgroundColor:'var(--anfeta-calendar-bg)' }}
                      className={`absolute w-full text-right pr-4 text-xs font-semibold font-mono select-none z-10 ${
                        isCurrentHour ? 'text-[#38BDF8] font-bold drop-shadow-[0_0_6px_rgba(56,189,248,0.7)]' : 'text-cyan-100/90'
                      }`}
                    >
                      {hour}
                    </div>
                    {/* Tick conector de hora completa */}
                    <div
                      style={{ top: `${idx * pixelsPerHour}px` }}
                      className="absolute right-0 w-2.5 h-[2px] bg-[#496278] pointer-events-none z-10"
                    />
                    {/* Divisiones visuales, independientes de los horarios guardados */}
                    {idx<hoursList.length-1&&calendarLabelDivisions(gridInterval,pixelsPerHour).map(minute=><div key={minute} style={{top:`${idx*pixelsPerHour+minute*pixelsPerHour/60}px`}} className="absolute right-0 flex -translate-y-1/2 items-center text-right pr-2 text-[9px] font-mono text-cyan-300/80"><span>:{String(minute).padStart(2,'0')}</span><span className="ml-1 h-px w-2 bg-cyan-800"/></div>)}
                  </div>
                );
              })}
              {/* Current time red tag on time rail */}
              {currentTimeTop !== null && (
                <div
                  style={{ top: `${currentTimeTop}px` }}
                  className="absolute right-0 -translate-y-1/2 z-50 flex items-center"
                >
                  <span className="bg-[#EF4444] text-white text-[11px] font-bold px-1 rounded-l shadow-sm font-mono">
                    {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
                  </span>
                </div>
              )}
              {/* Indicador de Horario Especial / Comida en la regla de horas */}
              {hasMealBreakOption && mealBreak.enabled && (() => {
                const startMin = mealBreak.startHour * 60 + (mealBreak.startMinute || 0);
                const endMin = mealBreak.endHour * 60 + (mealBreak.endMinute || 0);
                const railTop = Math.max(0, ((startMin - 8 * 60) / 60) * pixelsPerHour);
                const railHeight = Math.max(20, ((endMin - startMin) / 60) * pixelsPerHour);
                return (
                  <div
                    style={{ top: `${railTop}px`, height: `${railHeight}px` }}
                    className="absolute left-0 right-0 border-r-2 border-amber-400 bg-amber-500/15 pointer-events-none z-20 flex flex-col justify-center items-end pr-1 select-none shadow-[inset_0_0_10px_rgba(245,158,11,0.2)]"
                    title={`Horario especial · Comida (${formatHour12(mealBreak.startHour, mealBreak.startMinute)} – ${formatHour12(mealBreak.endHour, mealBreak.endMinute)})`}
                  >
                    <span className="text-[10px] font-mono font-bold text-amber-300 drop-shadow-[0_0_4px_rgba(245,158,11,0.8)]">🍽️</span>
                  </div>
                );
              })()}
              {/* Indicadores de Horarios Especiales FTF en la regla de horas (visibles para todos) */}
              {[
                { key: "ftf-start", startMin: 9 * 60, endMin: 9 * 60 + 30, label: "FTF Inicial (9:00 AM – 9:30 AM)", short: "FTF" },
                { key: "ftf-final", startMin: 17 * 60 + 30, endMin: 18 * 60, label: "FTF Final (5:30 PM – 6:00 PM)", short: "FTF" },
              ].map((win) => {
                const railTop = Math.max(0, ((win.startMin - 8 * 60) / 60) * pixelsPerHour);
                const railHeight = Math.max(18, ((win.endMin - win.startMin) / 60) * pixelsPerHour);
                return (
                  <div
                    key={win.key}
                    style={{ top: `${railTop}px`, height: `${railHeight}px` }}
                    className="absolute left-0 right-0 border-r-2 border-cyan-400 bg-cyan-500/15 pointer-events-none z-20 flex flex-col justify-center items-end pr-1 select-none"
                    title={`Horario especial · ${win.label}`}
                  >
                    <span className="text-[9px] font-mono font-bold text-cyan-300">{win.short}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collaborators Columns - Fluid and Auto-expanding with min width guarantee */}
          <div className="flex flex-1 relative" style={{ minWidth: Math.max(1, visiblePeople.length + Number(filterCobros) + Number(filterPagos) + Number(filterSecondary) + Number(showReminders)) * columnWidth }}>
            {/* Zona de revisión reciente (1 a 2 horas previas a la hora actual) */}
            {currentTimeTop !== null && (
              <div
                style={{
                  top: `${Math.max(56, currentTimeTop + 56 - (2 * pixelsPerHour))}px`,
                  height: `${Math.min(currentTimeTop, 2 * pixelsPerHour)}px`,
                }}
                className="absolute left-0 right-0 bg-gradient-to-b from-rose-500/[0.14] to-rose-500/[0.06] border-t-2 border-dashed border-rose-500/60 z-20 pointer-events-none flex items-start px-2.5 py-1.5 select-none shadow-[inset_0_2px_10px_rgba(244,63,94,0.12)]"
                title="Zona de revisión reciente (últimas 2 horas de actividades)"
              >
                <span className="text-[10px] font-mono font-bold text-rose-300 bg-rose-950/90 px-2 py-0.5 rounded-md border border-rose-500/60 shadow-sm flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                  <span>⏱ Zona de revisión reciente (últimas 2 hrs)</span>
                </span>
              </div>
            )}

            {/* Global red line across all columns */}
            {currentTimeTop !== null && (
              <div
                style={{ top: `${currentTimeTop + 56}px` }}
                className="absolute left-0 right-0 h-[2px] bg-[#EF4444] z-30 pointer-events-none shadow-[0_0_8px_rgba(239,68,68,0.7)]"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-[#EF4444] -translate-y-[4px] -translate-x-1 ring-2 ring-white/50" />
              </div>
            )}

            {financeColumns}
            {visiblePeople.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 text-[#64748B]">
                <p className="text-sm font-medium text-[#94A3B8]">No hay colaboradores visibles en el calendario</p>
                <p className="text-xs text-[#64748B] mt-1">Haz clic en el selector para activar columnas</p>
                <button
                  onClick={() => setShowPeoplePicker(true)}
                  className="mt-3 px-3 py-1.5 rounded bg-[#131A22] hover:bg-[#18212B] text-[#38BDF8] border border-[#223848] text-xs font-medium"
                >
                  Configurar colaboradores
                </button>
              </div>
            ) : (
              displayedPeople.map((person,columnIndex) => {
                const personActivities = activitiesByPerson[person] || [];
                const countedActivities=countedCalendarActivities(personActivities);
                const positioned = positionedByPerson[person] || [];

                // Compute person KPIs
                let totalChecks = 0;
                let doneChecks = 0;
                let totalCoverageHours = 0;

                countedActivities.forEach((act) => {
                  if (act.isReviewMirror) return;
                  const dayChecks=dailyChecklist(act.checklistItems||[],currentDate);
                  totalChecks += dayChecks.total;
                  doneChecks += dayChecks.done;
                  if (act.start && act.end) {
                    const st = new Date(act.start).getTime();
                    const en = new Date(act.end).getTime();
                    if (en > st) {
                      totalCoverageHours += (en - st) / 3600000;
                    }
                  }
                });

                const checklistPercent = totalChecks > 0 ? Math.round((doneChecks / totalChecks) * 100) : 0;

                return (
                  <div
                    key={person}
                    onDragOver={(e) => handleColumnDragOver(e, person)}
                    onDrop={(e) => handleDropOnColumn(e, person)}
                    className={`min-w-0 border-r border-[#202832] flex flex-col transition-colors ${
                      dragPreview?.person === person ? 'bg-cyan-950/15' : ''
                    }`}
                    style={{ order:columnIndex*3+2,height: `${canvasHeight + 56}px`, flex: `1 0 ${columnWidth}px`, width: columnWidth }}
                  >
                    <CalendarColHeader
                      personName={person}
                      rapidosGroup={findPersonRapidosGroup(person, whatsappDirectoryGroups, whatsappRapidosPins)}
                      onOpenRapidosWhatsapp={handleOpenPersonRapidosWhatsapp}
                      onAction={action=>{if(action==='whatsapp-rapidos'){handleOpenPersonRapidosWhatsapp(person,findPersonRapidosGroup(person,whatsappDirectoryGroups,whatsappRapidosPins),true);}else if(action==='organize'){setReorderPerson(person);setShowReorderModal(true);}else if(action==='select-day'){handleSelectPersonDay(person);}else if(action==='push-down'){setPushDownDialog({person,normalizeOneHour:true,onlyPending:true});}else if(action==='activities'||action==='progress'){setPreviewTab(action==='activities'?'activities':'checks');setSelectedPersonPreview(person);}else if(action==='summary'||action==='team')setHeaderSummary({person:action==='team'?null:person});else if(action==='left'||action==='right')movePerson(person,action==='left'?-1:1);else if(action==='first'||action==='last')setPeopleOrder(prev=>action==='first'?[person,...prev.filter(p=>p!==person)]:[...prev.filter(p=>p!==person),person]);else if(['small','normal','large','reset'].includes(action))setColumnWidth(action==='small'?180:action==='large'?360:240);else if(action==='hide')setVisiblePeople(prev=>prev.filter(p=>p!==person));else if(action==='return'){const previous=new Date(currentDate+'T12:00:00Z');previous.setUTCDate(previous.getUTCDate()-1);setBatchDefaults({person,day:previous.toISOString().slice(0,10)});setShowBatch(true);}}}
                      activityCount={countedActivities.length}
                      checklistPercent={checklistPercent}
                      totalChecklistItems={totalChecks}
                      completedChecklistItems={doneChecks}
                      coverageHours={totalCoverageHours}
                      onSelectPerson={(p) => {setPreviewTab('activities');setSelectedPersonPreview(p);}}
                    />
                    <div
                      data-calendar-canvas="true"
                      onDoubleClick={(e) => handleColumnCanvasDoubleClick(e, person)}
                      className="relative flex-1 overflow-hidden bg-[#080B0F] cursor-pointer"
                      style={{ height: `${canvasHeight}px`,backgroundColor:columnIndex%2?'color-mix(in srgb, var(--anfeta-calendar-bg) 92%, #4338ca 8%)':'color-mix(in srgb, var(--anfeta-calendar-bg) 96%, #0284c7 4%)' }}
                    >
                      <CalendarHourGrid pixelsPerHour={pixelsPerHour} interval={gridInterval}/>
                      {/* Franja visual de Horario Especial / Comida (Visible en columna de Neftali y Edwin) */}
                      {/* Horarios Especiales FTF (9:00-9:30 AM y 5:30-6:00 PM, visibles para todos) */}
                      {[
                        {
                          key: "ftf-start",
                          startMin: 9 * 60,
                          endMin: 9 * 60 + 30,
                          title: "Horario Especial · FTF",
                          range: "9:00 AM – 9:30 AM",
                          subtitle: "Horario especial reservado · Revisión diaria de agenda",
                        },
                        {
                          key: "ftf-final",
                          startMin: 17 * 60 + 30,
                          endMin: 18 * 60,
                          title: "Horario Especial · FTF Final",
                          range: "5:30 PM – 6:00 PM",
                          subtitle: "Horario especial reservado · Avance y cierre del día",
                        },
                      ].map((ftfWin) => {
                        const ftfTop = Math.max(0, ((ftfWin.startMin - 8 * 60) / 60) * pixelsPerHour);
                        const ftfHeight = Math.max(24, ((ftfWin.endMin - ftfWin.startMin) / 60) * pixelsPerHour);
                        return (
                          <div
                            key={ftfWin.key}
                            style={{ top: `${ftfTop}px`, height: `${ftfHeight}px` }}
                            className="absolute inset-x-0 z-5 pointer-events-none border-y-2 border-dashed border-cyan-500/55 bg-gradient-to-r from-cyan-950/45 via-sky-950/30 to-cyan-950/45 backdrop-blur-[1px] select-none flex items-center justify-between px-2.5 shadow-[inset_0_0_12px_rgba(56,189,248,0.12)]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-5 h-5 rounded-md bg-cyan-500/25 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shrink-0 text-[10px] font-bold">
                                FTF
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10.5px] font-bold text-cyan-200 tracking-wide font-sans">
                                    {ftfWin.title}
                                  </span>
                                  <span className="text-[9px] font-mono font-bold bg-cyan-500/20 text-cyan-300 px-1.5 py-0.2 rounded border border-cyan-500/40">
                                    {ftfWin.range}
                                  </span>
                                </div>
                                <div className="text-[9px] text-cyan-300/80 font-sans truncate">
                                  {ftfWin.subtitle}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {(() => {
                        const normPerson = normalizePerson(person);
                        const isOwnCol = normPerson === normCurrentUser;
                        const personMealBreak = isOwnCol
                          ? (hasMealBreakOption ? mealBreak : null)
                          : resolveTeamMealBreak(person, teamMealBreaks);
                        if (!personMealBreak?.enabled) return null;

                        const startMin = personMealBreak.startHour * 60 + (personMealBreak.startMinute || 0);
                        const endMin = personMealBreak.endHour * 60 + (personMealBreak.endMinute || 0);
                        if (endMin <= startMin) return null;
                        const mealTop = Math.max(0, ((startMin - 8 * 60) / 60) * pixelsPerHour);
                        const mealHeight = Math.max(28, ((endMin - startMin) / 60) * pixelsPerHour);
                        const canAdjust = isOwnCol || canEditOtherMealBreaks;
                        const timeRangeText = `${formatHour12(personMealBreak.startHour, personMealBreak.startMinute)} – ${formatHour12(personMealBreak.endHour, personMealBreak.endMinute)}`;

                        const hasOverlappingCard = positioned.some(({ activity: act }) => {
                          if (!act.start || !act.end) return false;
                          const aStart = mexicoMinutes(act.start);
                          const aEnd = mexicoMinutes(act.end);
                          return aEnd > startMin && aStart < endMin;
                        });

                        return (
                          <>
                            <div
                              style={{
                                top: `${mealTop}px`,
                                height: `${mealHeight}px`,
                              }}
                              className="absolute inset-x-0 z-5 pointer-events-none border-y-2 border-dashed border-amber-500/60 bg-gradient-to-r from-amber-950/45 via-orange-950/30 to-amber-950/45 backdrop-blur-[1px] select-none flex items-center justify-between px-2.5 shadow-[inset_0_0_15px_rgba(245,158,11,0.12)]"
                            >
                              <div className="flex items-center gap-2 pointer-events-auto min-w-0">
                                <div className="w-6 h-6 rounded-md bg-amber-500/25 border border-amber-500/40 flex items-center justify-center text-amber-300 shadow-[0_0_8px_rgba(245,158,11,0.25)] shrink-0">
                                  <Utensils className="w-3.5 h-3.5 text-amber-400" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[11px] font-bold text-amber-200 tracking-wide font-sans">
                                      {personMealBreak.label}
                                    </span>
                                    <span className="text-[9px] font-mono font-bold bg-amber-500/25 text-amber-300 px-1.5 py-0.2 rounded border border-amber-500/40">
                                      {timeRangeText}
                                    </span>
                                  </div>
                                  <div className="text-[9.5px] text-amber-400/80 font-sans truncate">
                                    Horario especial reservado · Pausa de comida
                                  </div>
                                </div>
                              </div>
                              {canAdjust && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMealModalUser(normPerson);
                                    setShowMealModal(true);
                                  }}
                                  className="pointer-events-auto shrink-0 ml-2 px-2 py-1 rounded-md bg-amber-950/85 hover:bg-amber-900 border border-amber-600/60 text-[10px] text-amber-200 transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                                  title={`Configurar horario de comida de ${normPerson}`}
                                >
                                  <Settings2 className="w-3 h-3 text-amber-300" />
                                  <span>Ajustar</span>
                                </button>
                              )}
                            </div>

                            {hasOverlappingCard && (
                              <div
                                style={{
                                  top: `${mealTop}px`,
                                  height: `${mealHeight}px`,
                                }}
                                className="absolute inset-x-0 z-25 pointer-events-none border-y border-dashed border-amber-400/75"
                              >
                                <div className="flex justify-end px-1.5 pt-0.5">
                                  {canAdjust ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setMealModalUser(normPerson);
                                        setShowMealModal(true);
                                      }}
                                      className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-amber-400/70 bg-amber-950/90 hover:bg-amber-900 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200 shadow-md backdrop-blur-xs cursor-pointer"
                                      title={`${personMealBreak.label} (${timeRangeText}) · Clic para ajustar`}
                                    >
                                      <Utensils className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                      <span>Comida {timeRangeText}</span>
                                    </button>
                                  ) : (
                                    <span
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/70 bg-amber-950/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200 shadow-md backdrop-blur-xs"
                                      title={`${personMealBreak.label} (${timeRangeText})`}
                                    >
                                      <Utensils className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                      <span>Comida {timeRangeText}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {dragPreview && dragPreview.person === person && (() => {
                        const startMin = mexicoMinutes(dragPreview.start);
                        const endMin = mexicoMinutes(dragPreview.end);
                        const previewTop = Math.max(0, ((startMin - 8 * 60) / 60) * pixelsPerHour);
                        const previewHeight = Math.max(22, ((endMin - startMin) / 60) * pixelsPerHour);
                        const rangeLabel = formatScheduleRange(dragPreview.start, dragPreview.end);
                        const hasConflict = Boolean(dragPreview.conflictTitle);
                        return (
                          <div
                            data-calendar-drop-preview="true"
                            style={{ top: `${previewTop + 2}px`, height: `${previewHeight - 4}px` }}
                            className={`pointer-events-none absolute inset-x-1 z-40 rounded-md border-2 border-dashed px-2 py-1 flex flex-col justify-between shadow-lg backdrop-blur-[1px] ${
                              hasConflict
                                ? 'border-amber-400 bg-amber-950/55 text-amber-100'
                                : 'border-cyan-400 bg-cyan-950/50 text-cyan-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[10px] font-mono font-bold">
                              <span>{hasConflict ? '⚠ Empalme' : 'Mover aquí'}</span>
                              <span className="rounded bg-black/50 px-1.5 py-0.2">{rangeLabel}</span>
                            </div>
                            {activeDrag?.title && previewHeight >= 40 && (
                              <span className="truncate text-[10px] opacity-90">
                                {hasConflict ? `Coincide con «${dragPreview.conflictTitle}»` : activeDrag.title}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                      {positioned.map(({ activity: act, overlapIndex, overlapTotal }, idx) => {
                        const rawMove = cardMoveStates[act.pageId];
                        const cardMoveProp = rawMove
                          ? {
                              status: rawMove.status,
                              label: rawMove.label,
                              detail: rawMove.detail,
                              canRetry: rawMove.canRetry,
                              onRetry:
                                rawMove.canRetry && rawMove.target
                                  ? () => {
                                      const t = rawMove.target!;
                                      void handleUpdateActivity(act.pageId, {
                                        start: t.start,
                                        end: t.end,
                                        ...(t.person ? { person: t.person } : {}),
                                        ...(t.allowOverlap ? { allowOverlap: true } : {}),
                                      });
                                    }
                                  : undefined,
                              onDismiss: () => setCardMoveState(act.pageId, null),
                            }
                          : undefined;
                        return (
                          <ActivityCard
                            key={act.pageId || idx}
                            activity={act}
                            isSaving={pending.current.has(act.pageId)}
                            isDraggingAny={Boolean(activeDrag)}
                            moveState={cardMoveProp}
                            liveNotice={liveCardNotices[pageIdentity(act.pageId)]}
                            onDragStateChange={handleCardDragStateChange}
                            onChecklistUpdated={handleCardChecklistUpdated}
                            displayDate={currentDate}
                            currentUser={currentUser}
                            pixelsPerHour={pixelsPerHour}
                            overlapIndex={overlapIndex}
                            overlapTotal={overlapTotal}
                            palette={calendarPalette}
                            isSelected={selectedActivity?.pageId === act.pageId && isDetailOpen}
                            isMultiSelected={multiSelectedIds.has(act.pageId)}
                            multiSelectCount={multiSelectedActivities.length}
                            multiSelectMode={multiSelectMode}
                            activeViewer={activeViewers[act.pageId]?.user && normalizePerson(activeViewers[act.pageId]?.user) !== normalizePerson(currentUser) ? activeViewers[act.pageId]?.user : null}
                            onSelectActivity={handleCardSelectActivity}
                            onToggleMultiSelect={handleToggleMultiSelect}
                            onUpdateActivity={handleUpdateActivity}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
            {filterSecondary && (
              <CalendarSecondaryColumn
                items={secondaryActivities}
                width={columnWidth}
                height={canvasHeight}
                pixelsPerHour={pixelsPerHour}
                gridInterval={gridInterval}
                date={currentDate}
                currentUser={currentUser}
                palette={calendarPalette}
                selectedPageId={selectedActivity?.pageId}
                pendingIds={pending.current}
                onSelectActivity={handleCardSelectActivity}
                onUpdateActivity={handleUpdateActivity}
                onChecklistUpdated={handleCardChecklistUpdated}
                onClose={() => setFilterSecondary(false)}
              />
            )}
            {showReminders&&<div style={{order:999}} className="flex"><CalendarRemindersColumn date={currentDate} width={columnWidth} height={canvasHeight} pixelsPerHour={pixelsPerHour} onClose={()=>setShowReminders(false)}/></div>}
          </div>
        </div>

        {/* Panel Lateral de Detalle y Checklist (WPF Parity) */}
        {selectedActivity && isDetailOpen && (
          <UnifiedActivityModal
            activity={selectedActivity}
            currentUser={currentUser}
            mode="pinned"
            onClose={() => {
              setSelectedActivity(null);
              setIsDetailOpen(false);
            }}
            onUpdateActivity={handleUpdateActivity}
            onChecklistUpdated={(pageId, updates) => {
              setActivitiesList(prev => prev.map(a => a.pageId === pageId ? { ...a, ...updates } : a));
              setSelectedActivity(prev => prev ? { ...prev, ...updates } : prev);
            }}
            onDayPhaseCompleted={({ movedActivity, snapshotActivity, originalPageId }) => {
              mutationVersion.current++;
              recentSaves.current.set(movedActivity.pageId, { until: Date.now() + 90000, activity: movedActivity });
              if (snapshotActivity) {
                recentHandoffs.current.set(snapshotActivity.pageId, { until: Date.now() + 90000, activity: snapshotActivity });
              }
              setActivitiesList(prev => {
                const withoutMoved = prev.filter(a => pageIdentity(a) !== pageIdentity(originalPageId) && a.pageId !== snapshotActivity?.pageId);
                return snapshotActivity ? [...withoutMoved, movedActivity, snapshotActivity] : [...withoutMoved, movedActivity];
              });
              setSelectedActivity(snapshotActivity || movedActivity);
            }}
            displayDate={currentDate}
          />
        )}
      </div>

      {showPeoplePicker && (
        <CalendarPeoplePickerModal
          allPeople={peopleOrder}
          columnWidth={columnWidth}
          onChangeWidth={setColumnWidth}
          onMovePerson={movePerson}
          visiblePeople={visiblePeople}
          onTogglePerson={(p) => {
            setVisiblePeople((prev) =>
              prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
            );
          }}
          onClose={() => setShowPeoplePicker(false)}
        />
      )}

      {selectedPersonPreview && (
        <CalendarPersonPreviewPanel key={selectedPersonPreview+previewTab} initialTab={previewTab}
          personName={selectedPersonPreview}
          activities={activitiesByPerson[selectedPersonPreview] || []}
          currentDate={currentDate}
          onClose={() => setSelectedPersonPreview(null)}
        />
      )}

      {showPlanBModal && (
        <PlanBContingencyModal
          currentUser={currentUser}
          onClose={() => setShowPlanBModal(false)}
          lastSyncTime={typeof window !== 'undefined' ? localStorage.getItem('anfeta_last_sync_time') || Date.now() : null}
          cachedActivitiesCount={activitiesList.length}
        />
      )}

      {showTemplates && (
        <CalendarTemplatesModal
          currentUser={currentUser}
          isOpen={showTemplates}
          onClose={() => {
            setShowTemplates(false);
            setCreateSlotSeed(null);
          }}
          currentDate={currentDate}
          initialPerson={createSlotSeed?.person}
          initialTime={createSlotSeed?.start || "10:00"}
          onActivitiesCreated={(created) => {
            setActivitiesList((prev) => [...prev, ...created]);
            created.forEach(activity=>anfetaSync.broadcast({type:"ACTIVITY_CREATED",confirmed:true,activity}));
          }}
        />
      )}

      {showReport && (
        <AutomationReportModal report={automationReport} onClose={() => setShowReport(false)} />
      )}

      {showWhatsappModal && (
        <WhatsappDirectoryModal
          isOpen={showWhatsappModal}
          currentUser={currentUser}
          initialQuery={whatsappModalInitialQuery}
          pinForPerson={whatsappModalPinPerson}
          onClose={() => {
            setShowWhatsappModal(false);
            setWhatsappModalPinPerson(undefined);
            setWhatsappModalInitialQuery("");
          }}
        />
      )}

      {showReorderModal && (
        <CalendarReorderModal
          activities={activitiesList}
          date={currentDate}
          currentUser={currentUser}
          initialPerson={reorderPerson}
          availablePeople={displayedPeople}
          onClose={() => setShowReorderModal(false)}
          onSaved={(updated) => {
            setActivitiesList((prev) => {
              const map = new Map(prev.map((a) => [a.pageId, a]));
              updated.forEach((u) => map.set(u.pageId, { ...map.get(u.pageId), ...u }));
              return Array.from(map.values());
            });
          }}
        />
      )}

      {multiSelectedActivities.length > 0 && (
        <div
          role="region"
          aria-label="Acciones de selección múltiple"
          className="fixed bottom-12 left-1/2 -translate-x-1/2 z-[150] flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/60 bg-[#0A1622]/95 px-3.5 py-2 text-xs text-slate-100 shadow-2xl shadow-emerald-950/60 backdrop-blur-md"
        >
          <span className="flex items-center gap-1.5 font-bold text-emerald-300">
            <CheckSquare className="w-4 h-4" />
            <span>{multiSelectedActivities.length} seleccionada{multiSelectedActivities.length > 1 ? 's' : ''}</span>
          </span>
          <span className="hidden md:inline text-[11px] text-slate-400">
            Arrastra cualquiera para moverlas juntas o ajusta:
          </span>
          <div className="flex items-center gap-1">
            {[-60, -30, 30, 60].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => void handleShiftMultiSelected(delta)}
                className="rounded-lg border border-slate-700 bg-slate-900 hover:border-cyan-400 hover:text-cyan-200 px-2 py-1 text-[11px] font-mono font-semibold transition-colors cursor-pointer"
                title={`Mover todas las seleccionadas ${delta > 0 ? `+${delta}` : delta} minutos`}
              >
                {delta === -60 ? '-1h' : delta === 60 ? '+1h' : `${delta > 0 ? '+' : ''}${delta}m`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handlePushDownSelected(true)}
            className="flex items-center gap-1 rounded-lg border border-indigo-400/70 bg-indigo-600/30 hover:bg-indigo-500/45 px-2.5 py-1 text-[11px] font-bold text-indigo-100 transition-colors cursor-pointer"
            title="Pasar todas las seleccionadas abajo (21:00–22:00, 1h) para ordenarlas"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Pasar abajo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMultiSelectedIds(new Set());
              lastMultiSelectedIdRef.current = null;
            }}
            className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            title="Limpiar selección (Esc)"
          >
            <X className="w-3.5 h-3.5" />
            <span>Limpiar</span>
          </button>
        </div>
      )}

      {pushDownDialog && (
        <div className="fixed inset-0 z-[350] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pasar actividades abajo"
            className="w-full max-w-md rounded-2xl border border-indigo-500/50 bg-[#0C1420] p-5 text-slate-100 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-indigo-300">
                <ArrowDownToLine className="w-5 h-5" />
                <h3 className="text-sm font-bold text-white">Pasar actividades abajo (21:00–22:00)</h3>
              </div>
              <button
                type="button"
                onClick={() => setPushDownDialog(null)}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Manda las actividades al final del día (21:00–22:00) para dejar libre la jornada y volver a subirlas en orden (puedes revertirlo con <span className="font-mono text-cyan-300">Ctrl+Z</span>).
            </p>
            <label className="block text-xs text-slate-300">
              Colaborador
              <select
                value={pushDownDialog.person}
                onChange={(e) => setPushDownDialog({ ...pushDownDialog, person: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-xs text-white"
              >
                {displayedPeople.map((p) => (
                  <option key={p} value={p}>
                    {p} ({(activitiesByPerson[p] || []).filter((a) => isMovableCalendarActivity(a, currentUser)).length} móviles)
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pushDownDialog.normalizeOneHour}
                onChange={(e) => setPushDownDialog({ ...pushDownDialog, normalizeOneHour: e.target.checked })}
                className="rounded border-slate-600 accent-indigo-500"
              />
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-indigo-300" />
                Ajustar todas a duración de 1 hora (21:00 – 22:00)
              </span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!pushDownDialog.onlyPending}
                onChange={(e) => setPushDownDialog({ ...pushDownDialog, onlyPending: !e.target.checked })}
                className="rounded border-slate-600 accent-indigo-500"
              />
              <span>Incluir también actividades en revisión (rtuzR)</span>
            </label>
            <div className="rounded-lg border border-indigo-900/60 bg-indigo-950/30 px-3 py-2 text-xs text-indigo-200">
              {pushDownPreviewChanges.length > 0
                ? `Se moverán ${pushDownPreviewChanges.length} actividad(es) de ${pushDownDialog.person} a la zona inferior.`
                : `No hay actividades para bajar en ${pushDownDialog.person} (o ya están en 21:00–22:00).`}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPushDownDialog(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={pushDownSaving || pushDownPreviewChanges.length === 0}
                onClick={() => void handleConfirmPushDown()}
                className="flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>{pushDownSaving ? 'Moviendo…' : `Pasar ${pushDownPreviewChanges.length} abajo`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showMealModal && (
        <MealBreakModal
          currentUser={mealModalUser}
          config={
            normalizePerson(mealModalUser) === normCurrentUser
              ? mealBreak
              : resolveTeamMealBreak(mealModalUser, teamMealBreaks) || DEFAULT_MEAL_BREAK
          }
          isOpen={showMealModal}
          onClose={() => setShowMealModal(false)}
          onSaved={(updated) => {
            const normTarget = normalizePerson(mealModalUser);
            setTeamMealBreaks((prev) => ({ ...prev, [normTarget]: updated }));
            if (normTarget === normCurrentUser) {
              setMealBreak(updated);
            }
          }}
        />
      )}

      <PendingTaskModal
        isOpen={isNewTaskModalOpen}
        onClose={() => {
          setIsNewTaskModalOpen(false);
          setEditingTask(null);
          setPrefilledTaskTitle("");
        }}
        taskToEdit={editingTask}
        initialQuery=""
        initialTitle={prefilledTaskTitle}
        currentUser={currentUser}
        onSave={(taskData, editId) => {
          if (editId && onEditPendingTask) {
            onEditPendingTask(editId, taskData);
          } else {
            onAddPendingTask?.(taskData);
          }
          setEditingTask(null);
          setPrefilledTaskTitle("");
        }}
      />
    </div>
  );
}
