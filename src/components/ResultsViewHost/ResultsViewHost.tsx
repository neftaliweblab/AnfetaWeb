"use client";
import {migrateGroupByPreference,normalizeSearchTabConfig} from '@/lib/searchTabConfig';
import {pendingActivityPageId} from '@/lib/pendingActivityTarget';
import {directActivitySearchRow} from '@/lib/activityDeepLink';
const cleanPageId = (id: unknown) => String(id || '').replace(/-/g, '').toLowerCase();
import type { NotionCalendarActivity } from '@/types/anfeta';
import { UnifiedActivityModal } from "@/components/CalendarHost/UnifiedActivityModal";
import {focusSearchField,closeSearchTab} from "@/lib/searchTabNavigation";
import {SearchShortcutSettings} from "./SearchShortcutSettings";
import {useSearchTabShortcuts} from "./useSearchTabShortcuts";
import {matchesResultStatus} from '@/lib/resultIndicators';
import {findSearchTab} from '@/lib/searchTabsStorage';
import {readApiJson} from '@/lib/readApiJson';
import {notionContentLookupTerm} from '@/lib/notionContentProperty';
import {applyNotionStates} from '@/lib/applyNotionStates';
import {useNotionPageWatch} from '@/components/useNotionPageWatch';
import {filterDeletedPages,isDeletedPagesEvent,rememberDeletedPages,pageIdentity,DELETED_PAGES_EVENT,deletedPages} from '@/lib/deletedPages';
import {scanActivityTags} from '@/services/activityTags';
import {resultAssignedPerson} from '@/services/activityTags';
import {QuickPendingCapture} from './QuickPendingCapture';
import {ScreenRecorder} from './ScreenRecorder';
import {readUploadDraft} from '@/lib/uploadDraft';
import {openNotionPage, openMultipleNotionPages} from '@/services/windowsIntegration';
import {notionPageUrl} from '@/lib/notionPageUrl';
import {buildQuickOpenSelectionSummary} from '@/lib/quickOpenPlan';
import {readSearchView,searchViewKey} from '@/lib/searchViewPreferences';
import {parseSearchTabs,personalFirstSearch,recoverSearchTabs,isExternalSearchChange,extractPersonFromWorkQuery} from '@/lib/searchTabsStorage';
import {readSearchDefaults,searchDefaultsKey,newSearchQuery,replaceInitialSearchTag,currentSearchMonth,effectiveSearchMonth} from '@/lib/searchDefaults';
import {CompactSearchAccess} from './CompactSearchAccess';
import {workflowState} from '@/services/activityWorkflow';
import {SearchActivityActions,type SearchActivityAction} from './SearchActivityActions';
import {DiagnosticMessage} from '../Diagnostics/DiagnosticsLogs';
import {anfetaSync} from '@/lib/anfetaBroadcastSync';
import {PersonalAgendaPane} from './PersonalAgendaPane';
import {ExportResults} from './ExportResults';
import {NotionConnectionCheck} from './NotionConnectionCheck';
import {sortSearchRows,lastSearchTerm,searchMexicoDay,itemMatchesScheduledDay} from '@/lib/searchPresentation';
import {activeResultsFirst, orderSearchResults, isCobroItem, isPagoItem, isBillingItem, isCompletedResult, isFinalizedResult} from '@/lib/activeResultsFirst';
import {type ActiveSearchCriterion, type InlineSearchSuggestion, itemMatchesStructuredType, itemMatchesLocationBase, predictiveExcludeToken, computeDominantLocation} from '@/lib/inlinePredictiveEngine';
import {retainSearchResults} from '@/lib/retainSearchResults';
import {loadSearchIndex} from '@/lib/loadSearchIndex';
import {PERSON_ALIASES,normalizePerson} from '@/services/identityNormalizer';


import React, { useState, useMemo, useEffect, useRef, useDeferredValue, useCallback } from "react";
import { SearchResultRow, PendingTaskItem, ActiveProjectItem } from "@/types/anfeta";
import { SearchTabsRow, SearchTab, SearchTabConfig } from "./SearchTabsRow";
import { FolderOpen, ChevronRight, ArrowUpLeft, X, FileText, Calendar, Sparkles, RefreshCw, CheckCircle2, AlertTriangle, Zap, ExternalLink, Eye } from "lucide-react";
import {loadAccountPreferences,saveAccountPreferences} from '@/lib/accountPreferences';
import { SearchInputBar } from "./SearchInputBar";
import {PersistentSearchAccess} from './PersistentSearchAccess';
import { ScopePillsRow } from "./ScopePillsRow";
import { SearchConfigRow } from "./SearchConfigRow";
import { PendientesColumn } from "./PendientesColumn";
import { QuickFiltersColumn } from "./QuickFiltersColumn";
import { ResultsVirtualTable, itemToActivity } from "./ResultsVirtualTable";
import { DetailsPane } from "./DetailsPane";
import { SearchBottomBar } from "./SearchBottomBar";
import { PendingTaskModal } from "./PendingTaskModal";
import { buildAttendedStatePatch } from "@/lib/pendingRecurrence";
import { isReviewOrSentPending } from "@/lib/pendingAlerts";
import { NotionTemplatesModal } from "./NotionTemplatesModal";
import {detectUpload} from '@/lib/drxUploadPlan';
import { DropboxUploadModal } from "./DropboxUploadModal";
import { DropboxConnectModal } from "@/components/DropboxConnectModal/DropboxConnectModal";
import { GlobalPasteModal, GlobalPasteImagePayload } from "./GlobalPasteModal";
import {installSearchTypingFocus,insertSearchText} from '@/lib/searchTypingFocus';
import {matchesContentClassification} from '@/lib/contentClassification';
import { searchDatabaseOptions } from "@/lib/searchDatabase";
import { isItemExcludedByYear, itemMatchesMonthFilter, resultYear } from "@/lib/searchMonthOrder";
import { resolveItemDomain } from "@/lib/visualTitleParser";
import { filterByNotionBase, isNotionItem, isDropboxItem, isLegacyDropboxDiskItem } from "@/lib/notionFilters";
import { matchesFlexibleOrQuotedQuery, type SearchMatchOptions } from "@/services/advancedQuery";
import { SearchHelpModal } from "./SearchHelpModal";
import { RenameModal, DuplicateModal, CreateFolderModal } from "./ActionDialogs";
import { BatchRenameModal } from "./BatchRenameModal";
import {runBatchRename} from "@/lib/batchRename";
import { WhatsappDirectoryModal } from "@/components/WhatsappDirectoryModal/WhatsappDirectoryModal";
import { ResponsePagesCleanupModal } from "./ResponsePagesCleanupModal";
import { isExpiredResponsePage } from "@/lib/responsePageRules";
import {
  playCheckChime,
  playCopyChime,
  playDeleteChime,
  sendWindowsNotification,
} from "@/services/windowsIntegration";

import { captureFromBlob, isTextEditing } from '@/services/globalPaste';
interface ResultsViewHostProps {
  isActive?: boolean;
  items: SearchResultRow[];
  pendingTasks: PendingTaskItem[];
  activeProjects: ActiveProjectItem[];
  onTogglePendingTask: (id: string) => void;
  onAddPendingTask: (task: Omit<PendingTaskItem, "id">) => void;
  onEditPendingTask?: (id: string, updatedData: Partial<PendingTaskItem>) => void;
  onBatchEditPendingTasks?: (patches: Array<{ id: string; patch: Partial<PendingTaskItem> }>) => void;
  onDeletePendingTask: (id: string) => void;
  onDeleteAllPendingTasks?: () => void;
  onReorderPendingTasks?: (ids: string[]) => void;
  searchFilter: (item: SearchResultRow) => boolean;
  onSelectDomain?: (domain: string) => void;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  onOpenSettings?: () => void;
  onShowResults?:()=>void;
  onToggleCalendarView?: () => void;
  isCalendarActive?: boolean;
  onOpenStandaloneCalendar?: () => void;
  onToggleMessagesView?: () => void;
  isMessagesActive?: boolean;
  messagesCount?: number;
  onToggleRemindersView?: () => void;
  isRemindersActive?: boolean;
  remindersCount?: number;
  currentUser?: string;
  onChangeCurrentUser?: (user: string) => void;
  onTriggerAutomation?: () => void;
  onOpenAnnouncements?: () => void;
  initialDirectActivity?: NotionCalendarActivity | null;
  initialSelectedPageId?: string;
}

export {migrateGroupByPreference} from '@/lib/searchTabConfig';

export function ResultsViewHost({
  items: initialItems, isActive = true,
  pendingTasks,
  activeProjects,
  onTogglePendingTask,
  onAddPendingTask,
  onEditPendingTask,
  onBatchEditPendingTasks,
  onDeletePendingTask,
  onDeleteAllPendingTasks,
  onReorderPendingTasks,
  searchFilter,
  onSelectDomain,
  searchQuery: externalQuery = "",
  onSearchChange,
  onOpenSettings,
  onShowResults,
  onToggleCalendarView,
  isCalendarActive = false,
  onOpenStandaloneCalendar,
  onToggleMessagesView,
  isMessagesActive = false,
  messagesCount = 0,
  onToggleRemindersView,
  isRemindersActive = false,
  remindersCount = 0,
  currentUser = "nneft",
  onChangeCurrentUser,
  onTriggerAutomation,
  onOpenAnnouncements,
  initialDirectActivity,
  initialSelectedPageId,
}: ResultsViewHostProps) {
  // Tabs state
  const [tabs, setTabs] = useState<SearchTab[]>([
    { id: "tab_1", query: externalQuery ?? "", canClose: false },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab_1");
  const [tabsOwner,setTabsOwner]=useState('');
  const [hasLegacyTabs,setHasLegacyTabs]=useState(false);
  const tabsKey='anfeta_search_tabs_v2:'+normalizePerson(currentUser||'');
  useEffect(()=>{
    const owner=normalizePerson(currentUser||'');
    let defaults={selectedTag:'Ninguno',customTag:''};try{defaults=readSearchDefaults(localStorage,owner);}catch{}
    setStatusFilter('all');
    setSelectedTag(defaults.selectedTag);setCustomTag(defaults.customTag);
    let view=readSearchView({getItem:()=>null},owner);try{view=readSearchView(localStorage,owner);}catch{}setClassification(view.classification);setResultPerson(view.resultPerson);setSelectedScope(view.selectedScope);setFilterFavorites(view.filterFavorites);
    const migratedGroup = migrateGroupByPreference(view.groupBy);
    setGroupBy(migratedGroup.groupBy);
    if (migratedGroup.billingFilter) setBillingFilter(migratedGroup.billingFilter);
    if (migratedGroup.paymentFilter) setPaymentFilter(migratedGroup.paymentFilter);
    if (migratedGroup.hideTerminated) setHideTerminated(true);
    setSelectedMonth(view.monthSelection);setViewZoom(view.viewZoom as any);setTextScale(view.textScale);setResultSort(view.resultSort);setSearchOptions(view.searchOptions);
    let saved=null;try{const legacy=parseSearchTabs(localStorage.getItem('anfeta_search_tabs_v1:'+owner));setHasLegacyTabs(!!legacy);saved=parseSearchTabs(localStorage.getItem(tabsKey))||legacy;}catch{setHasLegacyTabs(false);}
    const next=personalFirstSearch(saved||{tabs:[{id:'tab_1',query:externalQuery||newSearchQuery(defaults.selectedTag,defaults.customTag),canClose:false}],activeTabId:'tab_1'},owner);
    setTabs(next.tabs);setActiveTabId(next.activeTabId);const restored=next.tabs.find(t=>t.id===next.activeTabId)?.query||'';
    applyTabConfig(next.tabs.find(t=>t.id===next.activeTabId)?.config||{...view,selectedMonth:view.monthSelection});setQuery(restored);onSearchChange?.(restored);setTabsOwner(tabsKey);
  },[tabsKey]);
  useEffect(()=>{if(tabsOwner!==tabsKey)return;try{localStorage.setItem(tabsKey,JSON.stringify({tabs,activeTabId}));}catch{}},[tabs,activeTabId,tabsOwner,tabsKey]);

  // Search input & scopes
  const [query, setQuery] = useState(externalQuery || "");
  const [settledQuery,setSettledQuery]=useState(query);
  useEffect(()=>{const timer=setTimeout(()=>setSettledQuery(query),400);return()=>clearTimeout(timer);},[query]);
  const deferredQuery = useDeferredValue(settledQuery);
  const [resultPerson,setResultPerson]=useState("__all__");
  const [selectedScope, setSelectedScope] = useState("Notion");
  const [liveDropboxItems, setLiveDropboxItems] = useState<any[]>([]);

  useEffect(() => {
    if (selectedScope !== "Dropbox") {
      setLiveDropboxItems([]);
      return;
    }

    let active = true;
    const timer = setTimeout(async () => {
      try {
        let clientToken = "";
        try {
          const saved = localStorage.getItem("anfeta_settings");
          if (saved) clientToken = JSON.parse(saved).dropboxToken || "";
        } catch {}
        const tokenQuery = clientToken ? `&token=${encodeURIComponent(clientToken)}` : "";
        const qParam = deferredQuery.trim() ? `&q=${encodeURIComponent(deferredQuery.trim())}` : "";
        const res = await fetch(`/api/data?type=dropbox-live-search${qParam}${tokenQuery}`);
        const data = await res.json();
        if (active && data.success && Array.isArray(data.items)) {
          setLiveDropboxItems(data.items);
        }
      } catch (err) {
        console.error("Live Dropbox search error:", err);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedScope, deferredQuery]);

  const [filterFavorites, setFilterFavorites] = useState(false);

  // Config & views (Deterministic initial states for SSR to prevent hydration errors)
  const [selectedTag, setSelectedTag] = useState("Ninguno");
  const [customTag, setCustomTag] = useState("");
  useEffect(()=>{if(tabsOwner!==tabsKey)return;try{localStorage.setItem(searchDefaultsKey(normalizePerson(currentUser||'')),JSON.stringify({selectedTag,customTag}));}catch{}},[selectedTag,customTag,tabsOwner,tabsKey,currentUser]);
  const [textScale, setTextScale] = useState("100%");
  const [classification,setClassification]=useState('all');
  const [groupBy, setGroupBy] = useState("domain");
  const [hideTerminated, setHideTerminated] = useState(false);
  const [hideTerminatedMode, setHideTerminatedMode] = useState<"none" | "finished" | "all">(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_hide_terminated_mode");
        if (saved === "none" || saved === "finished" || saved === "all") return saved;
        if (localStorage.getItem("anfeta_hide_terminated") === "1") return "all";
      } catch {}
    }
    return "none";
  });
  const [billingFilter, setBillingFilter] = useState<'include' | 'exclude' | 'only'>('exclude');
  const [paymentFilter, setPaymentFilter] = useState<'include' | 'exclude' | 'only'>('exclude');
  const [excludedYears, setExcludedYears] = useState<number[]>([]);
  const [excludeYearsOpen, setExcludeYearsOpen] = useState(false);
  const excludeYearsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!excludeYearsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (excludeYearsRef.current && !excludeYearsRef.current.contains(e.target as Node)) {
        setExcludeYearsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExcludeYearsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [excludeYearsOpen]);
  const [activeCriteria, setActiveCriteria] = useState<ActiveSearchCriterion[]>([]);

  const handleGroupByChange = (val: string) => {
    const migrated = migrateGroupByPreference(val);
    setGroupBy(migrated.groupBy);
    if (migrated.billingFilter) setBillingFilter(migrated.billingFilter);
    if (migrated.paymentFilter) setPaymentFilter(migrated.paymentFilter);
    if (migrated.hideTerminated) setHideTerminated(true);
    focusSearch();
  };

  const handleSelectSuggestion = (sug: InlineSearchSuggestion) => {
    setActiveCriteria(prev => {
      if (prev.some(c => c.id === sug.id)) return prev;
      return [...prev.filter(c=>(sug.type!=='person'||c.type!=='person')&&(sug.type!=='database'||c.type!=='database')), { id: sug.id, type: sug.type, label: sug.label, value: sug.value, icon: sug.icon }];
    });
    if (sug.type === 'person') {
      setResultPerson(sug.value);
    } else if (sug.type === 'database' && sug.value.toLowerCase() === 'bdzu') {
      if (billingFilter === 'exclude') setBillingFilter('include');
      if (paymentFilter === 'exclude') setPaymentFilter('include');
    }
    focusSearch();
  };

  const handleExcludeSuggestion = (sug: InlineSearchSuggestion) => {
    const excludeToken = predictiveExcludeToken(sug);
    setQuery(prev => {
      const trimmed = (prev || "").trim();
      if (!trimmed) return excludeToken;
      if (trimmed.toLowerCase().includes(excludeToken)) return prev;
      return `${trimmed} ${excludeToken}`;
    });
    focusSearch();
  };

  const handleRemoveCriterion = (id: string) => {
    setActiveCriteria(prev => {
      const removed = prev.find(c => c.id === id);
      if (removed && removed.type === 'person' && resultPerson !== '__all__') {
        setResultPerson('__all__');
      }
      return prev.filter(c => c.id !== id);
    });
    focusSearch();
  };
  const [monthSelection,setSelectedMonth]=useState('Actual');
  const [currentMonth,setCurrentMonth]=useState('');
  const [currentSearchDay,setCurrentSearchDay]=useState('');
  const [filterToday, setFilterToday] = useState(false);
  const [floatingModalActivity, setFloatingModalActivity] = useState<NotionCalendarActivity | null>(null);
  const [loadingModalId, setLoadingModalId] = useState<string | null>(null);

  const handleOpenUnifiedModal = useCallback(async (item: any) => {
    const pid = cleanPageId(item.pageId || item.id || item.PageId || item.externalId);
    if (!pid) return;
    setLoadingModalId(pid);
    try {
      const res = await fetch('/api/data?type=calendar-activity&pageId=' + encodeURIComponent(pid));
      const data = await res.json();
      if (data.success && data.activity) {
        setFloatingModalActivity(data.activity);
      } else {
        setFloatingModalActivity({
          pageId: pid,
          pageUrl: item.url || item.path || item.target || '',
          title: item.name || item.title || '',
          person: resultAssignedPerson(item),
          start: item.dateStart || item.start || new Date().toISOString(),
          end: item.dateEnd || item.end || new Date().toISOString(),
          status: item.updateStatus || item.status || '',
          domain: item.domain || '',
        } as any);
      }
    } catch {
      setFloatingModalActivity({
          pageId: pid,
          pageUrl: item.url || item.path || item.target || '',
          title: item.name || item.title || '',
          person: resultAssignedPerson(item),
          start: item.dateStart || item.start || new Date().toISOString(),
          end: item.dateEnd || item.end || new Date().toISOString(),
          status: item.updateStatus || item.status || '',
          domain: item.domain || '',
        } as any);
    } finally {
      setLoadingModalId(null);
    }
  }, []);

  useEffect(() => {
    if (!initialDirectActivity || tabsOwner!==tabsKey) return;
    const cleanId=cleanPageId(initialDirectActivity.pageId);
    const tabId='activity_'+cleanId;
    // A dedicated tab preserves the user's other search tabs.
    setTabs(previous=>previous.some(tab=>tab.id===tabId)?previous:[...previous,{id:tabId,query:'',canClose:true}]);
    applyTabConfig(null);setActiveTabId(tabId);setQuery('');setSettledQuery('');onSearchChange?.('');
    setSelectedScope('Notion');setResultPerson('__all__');setSelectedMonth('Todos');
    setFilterFavorites(false);setClassification('all');setFilterToday(false);setStatusFilter('all');
    const directRow=directActivitySearchRow(initialDirectActivity);
    setItems(previous=>[directRow,...previous.filter(item=>cleanPageId(item.externalId||item.id)!==cleanId)]);
    setSelectedItem(directRow);setSelectedIds(new Set([directRow.id]));
    setFloatingModalActivity(initialDirectActivity);setIsDetailsOpen(false);setCurrentPage(1);
  }, [initialDirectActivity,tabsOwner,tabsKey]);
  useEffect(()=>{const refresh=()=>{setCurrentMonth(currentSearchMonth());setCurrentSearchDay(searchMexicoDay(new Date()));};refresh();const timer=setInterval(refresh,60000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};},[]);
  const selectedMonth=effectiveSearchMonth(monthSelection,currentMonth,deferredQuery);
  const [viewZoom,setViewZoom]=useState<"list"|"small"|"medium"|"large">('list');
  const handleChangeViewZoom=(zoom:"list"|"small"|"medium"|"large")=>setViewZoom(zoom);

  const [statusFilter,setStatusFilter]=useState('all');
  const [resultSort,setResultSort]=useState("scheduled-today");
  const [searchOptions, setSearchOptions] = useState<SearchMatchOptions>({
    matchCase: false,
    matchWholeWord: false,
    matchRegex: false,
  });

  useEffect(()=>{if(tabsOwner!==tabsKey)return;try{localStorage.setItem(searchViewKey(currentUser),JSON.stringify({sortSchema:2,classification,resultPerson,selectedScope,filterFavorites,groupBy,monthSelection,viewZoom,textScale,resultSort,searchOptions}));}catch{}},[tabsOwner,tabsKey,currentUser,classification,resultPerson,selectedScope,filterFavorites,groupBy,monthSelection,viewZoom,textScale,resultSort,searchOptions]);

  const handleToggleSearchOption = (key: keyof SearchMatchOptions) => {
    setSearchOptions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  // Panel toggles & task editing (solo Pendientes abierto por defecto en escritorio)
  const [isPendientesOpen, setIsPendientesOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );
  const [editingTask, setEditingTask] = useState<PendingTaskItem | null>(null);
  const [prefilledTaskTitle, setPrefilledTaskTitle] = useState("");
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isSyncingNotion, setIsSyncingNotion] = useState(false);
  const [isSyncingDropbox, setIsSyncingDropbox] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isSimpleSearchView, setIsSimpleSearchView] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("anfeta_simple_search_view") === "1";
      } catch {}
    }
    return false;
  });
  const toggleSimpleSearchView = (next?: boolean) => {
    setIsSimpleSearchView((prev) => {
      const val = typeof next === "boolean" ? next : !prev;
      try {
        localStorage.setItem("anfeta_simple_search_view", val ? "1" : "0");
      } catch {}
      return val;
    });
  };
  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState(false);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [isDropboxModalOpen, setIsDropboxModalOpen] = useState(false);
  const [dropboxTargetDir, setDropboxTargetDir] = useState("");
  const [isGlobalPasteOpen, setIsGlobalPasteOpen] = useState(false);
  const [isBatchRenameOpen, setIsBatchRenameOpen] = useState(false);
  const [isResponseCleanupOpen, setIsResponseCleanupOpen] = useState(false);
  const [globalFiles, setGlobalFiles] = useState<GlobalPasteImagePayload[]>([]);
  const [recordingUpload,setRecordingUpload]=useState(false);
  const [recordingOptions,setRecordingOptions]=useState<{person?:string;domain?:string;attach?:boolean;addToPending?:boolean}>({});
  const [recordingDestination,setRecordingDestination]=useState<SearchResultRow|null>(null);
  const resultsRoot=useRef<HTMLDivElement>(null),keyboardStart=useRef(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [statusError, setStatusError] = useState('');
  useEffect(() => {
    if (!statusError) return;
    const timer = setTimeout(() => setStatusError(''), 5000);

  return () => clearTimeout(timer);
  }, [statusError]);

  
            const handleCopyName = useCallback((it: any) => {
    navigator.clipboard.writeText(it.name);
    playCopyChime();
  }, []);
  const handleCopyPath = useCallback((it: any) => {
    navigator.clipboard.writeText(it.target || it.path || it.name);
    playCopyChime();
  }, []);
  const handleCopyLink = useCallback((it: any) => {
    const url = it.externalUrl || it.url || (it.id ? `https://notion.so/${it.id.replace(/-/g, "")}` : "");
    if (url) navigator.clipboard.writeText(url);
    playCopyChime();
  }, []);
  const handleCopyDomain = useCallback((dom: string) => {
    navigator.clipboard.writeText(dom);
    playCopyChime();
  }, []);
  const handleCopyDomainType = useCallback((chatCode: string) => {
    navigator.clipboard.writeText(chatCode);
    playCopyChime();
  }, []);
  const handleCopyContent = useCallback((it: any) => {
    navigator.clipboard.writeText(it.contentSnippet || it.name);
    playCopyChime();
  }, []);
  const handleOpenDomain = useCallback((dom: string) => {
    if (dom) window.open(`https://${dom}`, "_blank");
  }, []);
  const handleRenamePrompt = useCallback((it: any) => {
    setRenameTargetItem(it);
    setIsRenameOpen(true);
  }, []);
  const handleDuplicatePrompt = useCallback((it: any) => {
    setDuplicateTargetItem(it);
    setIsDuplicateOpen(true);
  }, []);
  const handleCreateFolderPrompt = useCallback((targetDir?: string) => {
    setCreateFolderTargetDir(targetDir || "C:\\Users\\nanoc\\Dropbox\\DRX");
    setIsCreateFolderOpen(true);
  }, []);
  const handleActivityActionSelect = useCallback((item: any, mode: any, position: any) => {
    setActivityAction({ item, mode, position });
  }, []);
  const handleUnderstoodRow = useCallback((id: any, checked: boolean) => {
    setItems((previous) => previous.map((row) => (pageIdentity(row) === pageIdentity(id) ? { ...row, ftfVerified: checked, ftfAvailable: true } : row)));
  }, []);


  const [appNotification, setAppNotification] = useState<{
    type: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!appNotification) return;
    if (appNotification.type === 'warning' || appNotification.type === 'error') return;
    const timer = setTimeout(() => setAppNotification(null), 5000);
    return () => clearTimeout(timer);
  }, [appNotification]);

  const viewZoomRef = useRef(viewZoom);
  useEffect(() => {
    viewZoomRef.current = viewZoom;
  }, [viewZoom]);

  const lastGlobalWheelRef = useRef<number>(0);

  useEffect(() => {
    if (!isActive) return;

    const handleWindowWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      // Prevenir el zoom completo del navegador
      e.preventDefault();

      const now = Date.now();
      if (now - lastGlobalWheelRef.current < 160) return;
      if (Math.abs(e.deltaY) < 5) return;

      lastGlobalWheelRef.current = now;

      const levels: ("list" | "small" | "medium" | "large")[] = ["list", "small", "medium", "large"];
      const current = viewZoomRef.current;
      const idx = levels.indexOf(current);

      if (e.deltaY < 0) {
        if (idx < levels.length - 1) {
          handleChangeViewZoom(levels[idx + 1]);
        }
      } else if (e.deltaY > 0) {
        if (idx > 0) {
          handleChangeViewZoom(levels[idx - 1]);
        }
      }
    };

    window.addEventListener("wheel", handleWindowWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", handleWindowWheel);
    };
  }, [isActive]);

  const [hasNotionToken, setHasNotionToken] = useState<boolean | undefined>(undefined);
  const [hasDropboxToken, setHasDropboxToken] = useState<boolean | undefined>(undefined);
  const [isDropboxConnectOpen, setIsDropboxConnectOpen] = useState(false);

  useEffect(() => {
    const checkTokens = () => {
      try {
        const saved = localStorage.getItem("anfeta_settings");
        if (saved) {
          const parsed = JSON.parse(saved);
          setHasNotionToken(Boolean(parsed.notionToken?.trim()));
          setHasDropboxToken(Boolean(parsed.dropboxToken?.trim()));
        } else {
          setHasNotionToken(false);
          setHasDropboxToken(false);
        }
      } catch {
        setHasNotionToken(false);
        setHasDropboxToken(false);
      }
    };
    checkTokens();

    // Auto-detectar credenciales configuradas en el servidor
    fetch("/api/data?type=settings")
      .then((r) => r.json())
      .then((data) => {
        if (data) {
          if (typeof data.notionConfigured === "boolean") {
            setHasNotionToken((prev) => (prev !== undefined ? prev : data.notionConfigured));
          }
          if (data.dropboxToken || data.hasDropboxToken) {
            setHasDropboxToken(true);
            try {
              const prev = JSON.parse(localStorage.getItem("anfeta_settings") || "{}");
              if (!prev.dropboxToken && data.dropboxToken) {
                localStorage.setItem(
                  "anfeta_settings",
                  JSON.stringify({
                    ...prev,
                    dropboxToken: data.dropboxToken,
                    dropboxAccountName: data.dropboxAccountName || "",
                    dropboxAccountEmail: data.dropboxAccountEmail || "",
                  })
                );
              }
            } catch {}
          }
        }
      })
      .catch(() => {});

    window.addEventListener("anfeta_settings_changed", checkTokens);
    return () => window.removeEventListener("anfeta_settings_changed", checkTokens);
  }, []);
  const [globalPasteText, setGlobalPasteText] = useState("");
  const [globalPasteImage, setGlobalPasteImage] = useState<GlobalPasteImagePayload | null>(null);

  // Theme background (10 ANFETA themes)
  const [themeBg, setThemeBg] = useState("#080B0F");

  // Favorites / Bookmarks
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set<string>());

  // Carga e hidratación segura de configuraciones desde localStorage sin romper SSR
  useEffect(() => {
    try {
      const savedBg = localStorage.getItem("anfeta_theme_bg");
      if (savedBg) setThemeBg(savedBg);

    } catch (e) {
      console.warn("Error leyendo preferencias de localStorage:", e);
    }
  }, []);

  const handleSelectThemeBg = (color: string) => {
    setThemeBg(color);
    if (typeof window !== "undefined") {
      localStorage.setItem("anfeta_theme_bg", color);
    }
  };

  const favoriteBusy=useRef(false);
  const favoriteKey=(item:any)=>String(item.externalId||item.path||item.id);
  useEffect(()=>{let stopped=false,loading=false;const refresh=async()=>{if(loading||favoriteBusy.current||!isActive||document.hidden)return;loading=true;try{const state=await loadAccountPreferences();if(!stopped)setFavorites(previous=>{const next=new Set<string>((state.values?.favorites||[]).filter((id:any)=>typeof id==='string'));return previous.size===next.size&&[...next].every(id=>previous.has(id))?previous:next;});}catch(error){if(!stopped)setStatusError(error instanceof Error?error.message:'No se pudieron cargar los favoritos.');}finally{loading=false}};void refresh();const timer=setInterval(refresh,60000);window.addEventListener('focus',refresh);window.addEventListener('anfeta_preferences_changed',refresh);return()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('anfeta_preferences_changed',refresh)}},[isActive,currentUser]);
  const handleToggleBookmark=async(item:any)=>{if(favoriteBusy.current)return;favoriteBusy.current=true;try{const state=await loadAccountPreferences();const next=new Set<string>((state.values?.favorites||[]).filter((id:any)=>typeof id==='string'));const key=favoriteKey(item);if(next.has(key))next.delete(key);else next.add(key);const saved=await saveAccountPreferences({favorites:Array.from(next)},state.revision);setFavorites(new Set(saved.values.favorites));setStatusError('');playCheckChime();}catch(error){setStatusError(error instanceof Error?error.message:'No se pudo guardar el favorito.');}finally{favoriteBusy.current=false}};

  // Action Dialogs state
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [showWhatsappModal, setShowWhatsappModal] = useState(false);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [renameTargetItem, setRenameTargetItem] = useState<any | null>(null);
  const [isDuplicateOpen, setIsDuplicateOpen] = useState(false);
  const [duplicateTargetItem, setDuplicateTargetItem] = useState<any | null>(null);
  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [createFolderTargetDir, setCreateFolderTargetDir] = useState("C:\\Users\\nanoc\\Dropbox\\DRX");

  // Columns visibility with localStorage persistence
  const [visibleCols, setVisibleCols] = useState<{
    path: boolean;
    status: boolean;
    scheduledDate: boolean;
    modifiedDate: boolean;
  }>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_visible_columns");
        if (saved) {
          const parsed = JSON.parse(saved);
          return {
            path: parsed.path ?? true,
            status: parsed.status ?? true,
            scheduledDate: parsed.scheduledDate ?? true,
            modifiedDate: parsed.modifiedDate ?? true,
          };
        }
      } catch {}
    }
    return {
      path: true,
      status: true,
      scheduledDate: true,
      modifiedDate: true,
    };
  });

  const handleToggleCol = useCallback((col: "path" | "status" | "scheduledDate" | "modifiedDate") => {
    setVisibleCols((prev) => {
      const next = { ...prev, [col]: !prev[col] };
      try {
        localStorage.setItem("anfeta_visible_columns", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleMaximizeNameCol = useCallback(() => {
    const next = {
      path: false,
      status: false,
      scheduledDate: false,
      modifiedDate: false,
    };
    setVisibleCols(next);
    try {
      localStorage.setItem("anfeta_visible_columns", JSON.stringify(next));
    } catch {}
  }, []);

  const handleResetCols = useCallback(() => {
    const next = {
      path: true,
      status: true,
      scheduledDate: true,
      modifiedDate: true,
    };
    setVisibleCols(next);
    try {
      localStorage.setItem("anfeta_visible_columns", JSON.stringify(next));
    } catch {}
  }, []);

  const [activityAction,setActivityAction]=useState<{item:any;mode:SearchActivityAction;position:{x:number;y:number}}|null>(null);
  // Table selections
  const [items, setItems] = useState<SearchResultRow[]>(() => filterDeletedPages(initialItems,currentUser).filter((it) => !isExpiredResponsePage(it)));
  const [contentLookup, setContentLookup] = useState<{key: string; message: string} | null>(null);
  const [isContentSyncing, setIsContentSyncing] = useState(false);
  const [contentSyncStatus, setContentSyncStatus] = useState<'idle' | 'scanning' | 'syncing' | 'synced' | 'error'>('idle');
  const [contentSyncMessage, setContentSyncMessage] = useState<string>('');
  const lastContentSyncRef = useRef<string>(new Date(Date.now() - 300000).toISOString());
  const [lastContentSyncDisplay, setLastContentSyncDisplay] = useState<string>('');

  const liveContentQuery = isActive && tabsOwner === tabsKey && selectedScope === 'Contenido' &&
    query === deferredQuery && !searchOptions.matchRegex && notionContentLookupTerm(deferredQuery)
    ? deferredQuery.trim()
    : '';
  const liveContentKey = currentUser + ':' + liveContentQuery;

  const triggerIncrementalContentSync = useCallback(async (manual = false) => {
    if (isContentSyncing || document.hidden) return;
    setIsContentSyncing(true);
    setContentSyncStatus('scanning');
    setContentSyncMessage(manual ? 'Buscando cambios en Notion…' : 'Escaneando cambios recientes…');

    try {
      let token = '';
      try { token = JSON.parse(localStorage.getItem('anfeta_settings') || '{}').notionToken || ''; } catch {}
      const sinceParam = lastContentSyncRef.current ? '&since=' + encodeURIComponent(lastContentSyncRef.current) : '';

      const recentPromise = fetch('/api/data?type=notion-recent-changes' + sinceParam, {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
        headers: token ? { 'x-notion-token': token } : {},
      }).then(r => readApiJson(r)).catch(() => ({ items: [] }));

      const contentPromise = liveContentQuery
        ? fetch('/api/data?type=notion-content-lookup&q=' + encodeURIComponent(liveContentQuery) + (manual ? '&force=true' : ''), {
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
            headers: token ? { 'x-notion-token': token } : {},
          }).then(r => readApiJson(r)).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] });

      const [recentData, contentData] = await Promise.all([recentPromise, contentPromise]);

      const incomingRecent: SearchResultRow[] = Array.isArray(recentData?.items) ? recentData.items : [];
      const incomingContent: SearchResultRow[] = Array.isArray(contentData?.items) ? contentData.items : [];
      const allIncoming = [...incomingRecent, ...incomingContent];
      const deletedFromSync = [
        ...(Array.isArray(recentData?.deletedPageIds) ? recentData.deletedPageIds : []),
        ...(Array.isArray(contentData?.deletedPageIds) ? contentData.deletedPageIds : []),
      ];
      if (deletedFromSync.length > 0) {
        rememberDeletedPages(currentUser, deletedFromSync);
      }

      if (allIncoming.length > 0 || deletedFromSync.length > 0) {
        setContentSyncStatus('syncing');
        setContentSyncMessage(
          allIncoming.length > 0
            ? `⚡ ${allIncoming.length} página(s) modificada(s), actualizando…`
            : `🧹 Ocultando ${deletedFromSync.length} página(s) archivada(s)…`
        );

        const updates = allIncoming.map(row => ({
          id: row.externalId || row.id,
          name: row.name,
          aiContent: row.aiContent,
          assignedPerson: row.assignedPerson,
          scheduledDate: row.scheduledDate,
          scheduledEnd: row.scheduledEnd,
          updateStatus: row.updateStatus,
          serverModified: row.serverModified,
        }));

        setItems(previous => {
          const updated = updates.length > 0 ? applyNotionStates(previous, updates) : previous;
          const known = new Set(updated.filter(isNotionItem).map(row => cleanPageId(row.externalId || row.id)));
          return filterDeletedPages(
            [...updated, ...allIncoming.filter(row => !known.has(cleanPageId(row.externalId || row.id)))],
            currentUser
          );
        });
      }

      if (recentData?.scanTimestamp) {
        lastContentSyncRef.current = recentData.scanTimestamp;
      } else {
        lastContentSyncRef.current = new Date().toISOString();
      }

      const now = new Date();
      const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
      setLastContentSyncDisplay(timeStr);

      setContentSyncStatus('synced');
      if (allIncoming.length > 0) {
        setContentSyncMessage(`✓ Sincronizado: ${allIncoming.length} cambio(s) aplicado(s) • ${timeStr}`);
      } else {
        setContentSyncMessage(`✓ Al día (sin cambios nuevos) • ${timeStr}`);
      }

      setTimeout(() => {
        setContentSyncStatus(prev => prev === 'synced' ? 'idle' : prev);
      }, 4500);

    } catch (err) {
      console.warn('[ANFETA ContentSync] Error en escaneo incremental:', err);
      setContentSyncStatus('error');
      setContentSyncMessage('⚠️ Notion no respondió al escanear cambios.');
      setTimeout(() => {
        setContentSyncStatus(prev => prev === 'error' ? 'idle' : prev);
      }, 5000);
    } finally {
      setIsContentSyncing(false);
    }
  }, [currentUser, liveContentQuery, isContentSyncing]);

  useEffect(() => {
    if (!isActive) return;
    const interval = setInterval(() => {
      if (!document.hidden && !isContentSyncing) {
        void triggerIncrementalContentSync(false);
      }
    }, 45000);

    const onVisibility = () => {
      if (!document.hidden && !isContentSyncing) {
        void triggerIncrementalContentSync(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isActive, isContentSyncing, triggerIncrementalContentSync]);

  useEffect(() => {
    if (!liveContentQuery) return;
    const controller = new AbortController();
    let started = false;
    const lookup = async () => {
      if (started || controller.signal.aborted || document.hidden) return;
      started = true;
      setContentLookup({key: liveContentKey, message: 'Consultando palabras en Notion…'});
      try {
        let token = '';
        try {token = JSON.parse(localStorage.getItem('anfeta_settings') || '{}').notionToken || '';} catch {}
        const response = await fetch('/api/data?type=notion-content-lookup&q=' + encodeURIComponent(liveContentQuery), {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]),
          headers: token ? {'x-notion-token': token} : {},
        });
        const data = await readApiJson(response);
        if (controller.signal.aborted) return;
        const incoming: SearchResultRow[] = Array.isArray(data.items) ? data.items : [];
        if (incoming.length) {
          const updates = incoming.map(row => ({
            id: row.externalId || row.id,
            name: row.name,
            aiContent: row.aiContent,
            assignedPerson: row.assignedPerson,
            scheduledDate: row.scheduledDate,
            scheduledEnd: row.scheduledEnd,
            updateStatus: row.updateStatus,
            serverModified: row.serverModified,
          }));
          setItems(previous => {
            const updated = applyNotionStates(previous, updates);
            const known = new Set(updated.filter(isNotionItem).map(row => cleanPageId(row.externalId || row.id)));
            return filterDeletedPages([...updated, ...incoming.filter(row => !known.has(cleanPageId(row.externalId || row.id)))], currentUser);
          });
        }
        setContentLookup(data.partial ? {key: liveContentKey, message: 'Consulta parcial de Notion. Los resultados del índice siguen disponibles.'} : null);
      } catch {
        if (!controller.signal.aborted) setContentLookup({key: liveContentKey, message: 'Notion no respondió. Se muestran los resultados del índice.'});
      }
    };
    const timer = setTimeout(lookup, 450);
    document.addEventListener('visibilitychange', lookup);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', lookup);
    };
  }, [currentUser, liveContentQuery, liveContentKey]);
  useEffect(()=>{const receive=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.owner!==currentUser||!detail.row?.id)return;setItems(previous=>[detail.row,...previous.filter(row=>row.id!==detail.row.id)]);};window.addEventListener('anfeta_note_created',receive);return()=>window.removeEventListener('anfeta_note_created',receive);},[currentUser]);
  useEffect(() => {
    const handleRenamed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail?.id || !detail?.newName) return;
      const cleanTargetId = String(detail.id).replace(/-/g, '').toLowerCase();
      setItems((prev) =>
        prev.map((it) => {
          const itId = String(it.externalId || it.id || '').replace(/-/g, '').toLowerCase();
          return itId === cleanTargetId ? { ...it, name: detail.newName } : it;
        })
      );
      setSelectedItem((prev: any) => {
        if (!prev) return null;
        const prevId = String(prev.externalId || prev.id || '').replace(/-/g, '').toLowerCase();
        return prevId === cleanTargetId ? { ...prev, name: detail.newName } : prev;
      });
    };
    window.addEventListener('anfeta_item_renamed', handleRenamed);
    return () => window.removeEventListener('anfeta_item_renamed', handleRenamed);
  }, []);
  useEffect(() => {
    const onContentLoaded = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const pid = String(detail?.pageId || "").replace(/-/g, "").toLowerCase();
      const content = String(detail?.content || "").trim();
      if (!pid || !content) return;
      setItems((prev) =>
        prev.map((it) => {
          const itId = String(it.externalId || it.id || "").replace(/-/g, "").toLowerCase();
          if (itId === pid) {
            return {
              ...it,
              pageContent: content,
              pageContentFromBlocks: Array.isArray(detail.blocks) && detail.blocks.length > 0,
              contentSnippet: content.slice(0, 300),
            };
          }
          return it;
        })
      );
    };
    window.addEventListener("anfeta_page_content_loaded", onContentLoaded);
    return () => window.removeEventListener("anfeta_page_content_loaded", onContentLoaded);
  }, []);
  const databaseOptions=useMemo(()=>searchDatabaseOptions(items.filter(isNotionItem)),[items]);
  React.useEffect(() => {
    setItems(previous=>retainSearchResults(previous,{items:filterDeletedPages(initialItems,currentUser).filter(it=>!isExpiredResponsePage(it)),loadingIndex:true}));
  }, [initialItems,currentUser]);
  const deleteErrorIds=useRef<string[]>([]);
  const [deleteFeedback, setDeleteFeedback] = useState<{ type: 'success' | 'error'; message: string; missingIds?: string[] } | null>(null);
  const [previewModalItem, setPreviewModalItem] = useState<NotionCalendarActivity | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [pinnedDetail,setPinnedDetail]=useState<SearchResultRow|null>(null);
  useEffect(()=>{setPinnedDetail(old=>old?items.find(row=>row.id===old.id)||null:null);},[items]);
  const [selectedItem, setSelectedItem] = useState<SearchResultRow | null>(null);
  const [showPersonalAgenda,setShowPersonalAgenda]=useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dismissedSelectionKey, setDismissedSelectionKey] = useState<string | null>(null);
  const [bulkOpenWarning, setBulkOpenWarning] = useState<{ key: string; message: string } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  const externalSearchRef=useRef({owner:tabsKey,value:externalQuery});
  React.useEffect(() => {
    const previous=externalSearchRef.current;
    externalSearchRef.current={owner:tabsKey,value:externalQuery};
    if (isExternalSearchChange(previous,tabsKey,externalQuery) && externalQuery !== undefined && externalQuery !== query) {
      setQuery(externalQuery);
      setTabs(prev=>prev.map(t=>t.id===activeTabId?{...t,query:externalQuery}:t));
    }
  }, [externalQuery,tabsKey]);

  const handleQueryChange = (newQ: string) => {
    setQuery(newQ);
    onSearchChange?.(newQ);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, query: newQ } : t))
    );
  };

  const [searchFocusRequest,requestSearchFocus]=useState(0);
  const focusSearch=()=>requestSearchFocus(value=>value+1);
  useEffect(()=>{if(!isActive)return;const frame=requestAnimationFrame(()=>focusSearchField(resultsRoot.current));return()=>cancelAnimationFrame(frame);},[searchFocusRequest,isActive,currentUser]);

  function currentTabConfig(){return normalizeSearchTabConfig({hideTerminated,billingFilter,paymentFilter,activeCriteria,selectedScope,selectedMonth,resultPerson,groupBy,resultSort,classification,filterFavorites,filterToday,statusFilter,excludedYears,searchOptions});}
  function applyTabConfig(raw:unknown){
    const config=normalizeSearchTabConfig(raw);
    setHideTerminated(config.hideTerminated);setBillingFilter(config.billingFilter);setPaymentFilter(config.paymentFilter);setActiveCriteria(config.activeCriteria);
    setSelectedScope(config.selectedScope);setSelectedMonth(config.selectedMonth);setResultPerson(config.resultPerson);setGroupBy(config.groupBy);setResultSort(config.resultSort);
    setClassification(config.classification);setFilterFavorites(config.filterFavorites);setFilterToday(config.filterToday);setStatusFilter(config.statusFilter);setExcludedYears(config.excludedYears);setSearchOptions(config.searchOptions);
  }
  // Persist the active configuration too, even if the user reloads without changing tabs.
  useEffect(()=>{
    if(tabsOwner!==tabsKey)return;
    const config=currentTabConfig();
    setTabs(previous=>previous.map(tab=>tab.id===activeTabId&&JSON.stringify(tab.config)!==JSON.stringify(config)?{...tab,config}:tab));
  },[tabsOwner,tabsKey,activeTabId,hideTerminated,billingFilter,paymentFilter,activeCriteria,selectedScope,selectedMonth,resultPerson,groupBy,resultSort,classification,filterFavorites,filterToday,statusFilter,excludedYears,searchOptions]);
  const handleSelectTab=(tabId:string)=>{
    const target=tabs.find(tab=>tab.id===tabId);if(!target)return;
    focusSearch();if(tabId===activeTabId)return;
    const config=currentTabConfig();
    setTabs(previous=>previous.map(tab=>tab.id===activeTabId?{...tab,config}:tab.id===tabId?{...tab,unseen:false,pending:false,remindAt:undefined}:tab));
    applyTabConfig(target.config);setActiveTabId(tabId);setQuery(target.query);onSearchChange?.(target.query);
  };
  const handleCloseTab=(tabId:string)=>{
    const config=currentTabConfig();
    const saved=tabs.map(tab=>tab.id===activeTabId?{...tab,config}:tab);
    const next=closeSearchTab(saved,activeTabId,tabId);if(next.tabs===saved)return;
    focusSearch();setTabs(next.tabs);
    if(next.activeId!==activeTabId){const target=next.tabs.find(tab=>tab.id===next.activeId)!;applyTabConfig(target.config);setActiveTabId(target.id);setQuery(target.query);onSearchChange?.(target.query);}
  };
  const handleNewTab=()=>{
    focusSearch();if(tabs.length>=30){setStatusError('Puedes mantener hasta 30 búsquedas guardadas.');return;}
    const id='tab_'+crypto.randomUUID(),query=newSearchQuery(selectedTag,customTag),config=currentTabConfig(),newConfig=normalizeSearchTabConfig(null);
    setTabs(previous=>previous.map(tab=>tab.id===activeTabId?{...tab,config}:tab).concat({id,query,canClose:true,config:newConfig}));
    applyTabConfig(newConfig);setActiveTabId(id);setQuery(query);onSearchChange?.(query);
  };

  const shortcuts=useSearchTabShortcuts({root:resultsRoot,active:isActive,owner:normalizePerson(currentUser),onNew:handleNewTab,onClose:()=>handleCloseTab(activeTabId)});
  const handleCloseOtherTabs = () => {
    setTabs(previous => previous.filter(tab => tab.id === activeTabId || !tab.canClose || tab.pending || tab.remindAt));
  };

  const handleReorderTabs = (sourceId: string, targetId: string) => {
    setTabs(previous => {
      const fromIdx = previous.findIndex(t => t.id === sourceId);
      const toIdx = previous.findIndex(t => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return previous;
      const next = [...previous];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const openPersonSearch=(personQuery:string)=>{
    const cleanQ = personQuery.trim();
    let existing = findSearchTab(tabs, cleanQ);
    if (!existing) {
      const targetPerson = extractPersonFromWorkQuery(cleanQ);
      if (targetPerson) {
        existing = tabs.find(t => extractPersonFromWorkQuery(t.query) === targetPerson);
      } else {
        const personWord = cleanQ.split(/\s+/)[0]?.toLowerCase();
        if (personWord) {
          existing = tabs.find(t => t.query.trim().split(/\s+/)[0]?.toLowerCase() === personWord);
        }
      }
    }
    if (existing) {
      handleSelectTab(existing.id);
      if (existing.query.trim() !== cleanQ) {
        setQuery(cleanQ);
        onSearchChange?.(cleanQ);
        setTabs(previous => previous.map(tab => tab.id === existing!.id ? { ...tab, query: cleanQ } : tab));
      }
      return;
    }
    focusSearch();
    if (tabs.length >= 30) {
      setStatusError('Puedes mantener hasta 30 búsquedas. Cierra una antes de abrir otra.');
      return;
    }
    const id = 'tab_' + crypto.randomUUID(), config = currentTabConfig(), targetConfig = normalizeSearchTabConfig(null);
    setTabs(previous => previous.map(tab => tab.id === activeTabId ? { ...tab, config } : tab).concat({ id, query: cleanQ, canClose: true, config: targetConfig }));
    applyTabConfig(targetConfig);
    setActiveTabId(id);
    setQuery(cleanQ);
    onSearchChange?.(cleanQ);
  };

  useEffect(() => {
    const handleEvent = (event: Event) => {
      const q = (event as CustomEvent)?.detail?.query;
      if (typeof q === 'string' && q.trim()) {
        openPersonSearch(q.trim());
      }
    };
    window.addEventListener('anfeta_open_search_query', handleEvent);
    return () => window.removeEventListener('anfeta_open_search_query', handleEvent);
  }, [tabs, activeTabId]);  const handleTagChange = (newTag: string) => {
    focusSearch();
    const next={selectedTag:newTag,customTag};
    setSelectedTag(newTag);
    handleQueryChange(replaceInitialSearchTag(query,{selectedTag,customTag},next));
  };

  const handleCustomTagChange = (newCustom: string) => {
    const next={selectedTag:'Personalizado',customTag:newCustom};
    setCustomTag(newCustom);
    setSelectedTag('Personalizado');
    handleQueryChange(replaceInitialSearchTag(query,{selectedTag,customTag},next));
  };


  const handleTextScaleChange=(scale:string)=>setTextScale(scale);

  // Selection logic: When row is selected, toggle check and update selection
  const handleSelectRow = (item: SearchResultRow) => {
    setShowPersonalAgenda(false);
    playCheckChime();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        // Deseleccionar: se desmarca el check
        next.delete(item.id);
        if (selectedItem?.id === item.id) {
          const remaining = Array.from(next);
          if (remaining.length > 0) {
            const nextItem = items.find((it) => it.id === remaining[remaining.length - 1]);
            setSelectedItem(nextItem || null);
          } else {
            setSelectedItem(null);
          }
        }
      } else {
        // Seleccionar: se marca el check
        next.add(item.id);
        setSelectedItem(item);
      }
      return next;
    });
  };

  const handleToggleCheck = (id: string) => {
    playCheckChime();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (selectedItem?.id === id) {
          const remaining = Array.from(next);
          if (remaining.length > 0) {
            const nextItem = items.find((it) => it.id === remaining[remaining.length - 1]);
            setSelectedItem(nextItem || null);
          } else {
            setSelectedItem(null);
          }
        }
      } else {
        next.add(id);
        const target = items.find((it) => it.id === id);
        if (target) setSelectedItem(target);
      }
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    playCheckChime();
    const visibleIds = pagedItems.map((it) => it.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
        if (selectedItem && visibleIds.includes(selectedItem.id)) {
          setSelectedItem(null);
        }
      } else {
        visibleIds.forEach((id) => next.add(id));
        if (!selectedItem && pagedItems.length > 0) {
          setSelectedItem(pagedItems[0]);
        }
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
    setSelectedItem(null);
    setBulkOpenWarning(null);
  };

  const selectionKey = useMemo(() => Array.from(selectedIds).sort().join(","), [selectedIds]);
  const selectedItemsList = useMemo(() => {
    if (selectedIds.size === 0) return [];
    const byId = new Map(items.map((it) => [it.id, it]));
    return Array.from(selectedIds)
      .map((id) => byId.get(id))
      .filter((it): it is SearchResultRow => Boolean(it));
  }, [items, selectedIds]);
  const quickOpenSummary = useMemo(() => buildQuickOpenSelectionSummary(selectedItemsList), [selectedItemsList]);
  const showSelectionNotice =
    selectedIds.size > 0 &&
    dismissedSelectionKey !== selectionKey &&
    (quickOpenSummary.launchUrls.length > 0 || quickOpenSummary.otherItems.length > 0);
  const activeBulkOpenWarning = bulkOpenWarning?.key === selectionKey ? bulkOpenWarning.message : "";

  const handleOpenSelectedItems = () => {
    if (quickOpenSummary.launchUrls.length > 0) {
      const result = openMultipleNotionPages(quickOpenSummary.launchUrls);
      if (result.blocked > 0) {
        setBulkOpenWarning({
          key: selectionKey,
          message: `El navegador bloqueó ${result.blocked} pestaña(s). Permite ventanas emergentes para ANFETA o ábrelas de una en una.`,
        });
        return;
      }
      setBulkOpenWarning(
        quickOpenSummary.cappedWarning
          ? { key: selectionKey, message: quickOpenSummary.cappedWarning }
          : null
      );
      return;
    }
    if (quickOpenSummary.otherItems.length > 0) {
      handleOpenItem(quickOpenSummary.otherItems[0]);
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) {
      if (selectedItem) {
        await handleDeleteItem(selectedItem);
      }
      return;
    }
    const count = selectedIds.size;
    const selectedItemsList = items.filter((it) => selectedIds.has(it.id));
    if (!window.confirm(`¿Deseas eliminar permanentemente ${count} página${count > 1 ? "s" : ""} seleccionada${count > 1 ? "s" : ""} en Notion / fuente original?`)) {
      return;
    }

    setIsDeleting(true);
    setDeleteFeedback({ type: 'success', message: `Eliminando ${count} página${count > 1 ? 's' : ''} en Notion...` });

    try {
      let clientToken = "";
      if (typeof window !== "undefined") {
        try {
          const s = localStorage.getItem("anfeta_settings");
          if (s) clientToken = JSON.parse(s).notionToken || "";
        } catch {}
      }

      const res = await fetch("/api/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(clientToken ? { "x-notion-token": clientToken } : {}),
        },
        body: JSON.stringify({
          action: "delete-items",
          payload: {
            items: selectedItemsList.map((it) => ({
              id: it.externalId || it.id,
              source: it.source || it.sourceName,
              sourceName: it.sourceName,
              path: it.path || it.target,
              name: it.name,
              token: clientToken,
            })),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "No se pudo completar la eliminación en Notion.");
      }

      playDeleteChime();
      deleteErrorIds.current=selectedItemsList.filter(it=>!(data.removedIds||[]).map(pageIdentity).includes(pageIdentity(it))).map(it=>pageIdentity(it));
      const confirmed=new Set((data.removedIds||[]).map(pageIdentity));
      const removedIds = new Set(selectedItemsList.filter(it=>confirmed.has(pageIdentity(it))).map(it=>it.id));
      rememberDeletedPages(currentUser,data.removedIds||[]);
      setItems((prev) => prev.filter((it) => !removedIds.has(it.id)));
      if (selectedItem && removedIds.has(selectedItem.id)) {
        setSelectedItem(null);
      }
      setSelectedIds(new Set());
      const failedIds = selectedItemsList
        .filter((it) => !confirmed.has(pageIdentity(it)))
        .map((it) => String(it.externalId || it.id));
      const errorMsg = (data.errors || []).join(' · ');
      const canDismissMissing = failedIds.length > 0 && /no se puede verificar|404|faltar acceso|no existe|permisos/i.test(errorMsg);
      setDeleteFeedback({
        type: data.failed ? 'error' : 'success',
        message: data.failed ? errorMsg : `✅ Se eliminaron ${data.count || count} página${count > 1 ? 's' : ''} exitosamente en Notion.`,
        missingIds: canDismissMissing ? failedIds : undefined,
      });
      if(!data.failed)setTimeout(() => setDeleteFeedback(previous=>previous?.type==='success'?null:previous), 5000);
    } catch (err: any) {
      const errMsg = err.message || 'Fallo desconocido';
      const missingIds = selectedItemsList.map((it) => String(it.externalId || it.id));
      const canDismissMissing = missingIds.length > 0 && /no se puede verificar|404|faltar acceso|no existe|permisos/i.test(errMsg);
      setDeleteFeedback({
        type: 'error',
        message: `❌ Error al eliminar en Notion: ${errMsg}`,
        missingIds: canDismissMissing ? missingIds : undefined,
      });
      deleteErrorIds.current=selectedItemsList.map(it=>pageIdentity(it));
    } finally {
      setIsDeleting(false);
    }

  };

  const handleDeleteItem = async (item: any) => {
    if (!window.confirm(`¿Deseas eliminar permanentemente "${item.name}" en Notion / fuente original?`)) {
      return;
    }

    setIsDeleting(true);
    setDeleteFeedback({ type: 'success', message: `Eliminando "${item.name.slice(0, 30)}..." en Notion...` });

    try {
      let clientToken = "";
      if (typeof window !== "undefined") {
        try {
          const s = localStorage.getItem("anfeta_settings");
          if (s) clientToken = JSON.parse(s).notionToken || "";
        } catch {}
      }

      const res = await fetch("/api/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(clientToken ? { "x-notion-token": clientToken } : {}),
        },
        body: JSON.stringify({
          action: "delete-item",
          payload: {
            id: item.externalId || item.id,
            source: item.source || item.sourceName,
            sourceName: item.sourceName,
            path: item.path || item.target,
            name: item.name,
            token: clientToken,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "No se pudo eliminar en Notion.");
      }

      playDeleteChime();
      rememberDeletedPages(currentUser,[item.externalId||item.id]);
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      if (selectedItem?.id === item.id) setSelectedItem(null);
      setDeleteFeedback({
        type: 'success',
        message: `✅ Página eliminada exitosamente en Notion.`,
      });
      setTimeout(() => setDeleteFeedback(previous=>previous?.type==='success'?null:previous), 5000);
    } catch (err: any) {
      const errMsg = err.message || 'Fallo desconocido';
      const targetId = String(item.externalId || item.id || '');
      const canDismissMissing = !!targetId && /no se puede verificar|404|faltar acceso|no existe|permisos/i.test(errMsg);
      setDeleteFeedback({
        type: 'error',
        message: `❌ Error al eliminar en Notion: ${errMsg}`,
        missingIds: canDismissMissing ? [targetId] : undefined,
      });
      deleteErrorIds.current=[pageIdentity(item)];
    } finally {
      setIsDeleting(false);
    }
  };

  const handleArchiveItem = async (item: any) => {
    if (!window.confirm(`¿Deseas archivar "${item.name}"? La página se conservará en el archivo de Notion pero dejará de mostrarse como pendiente activo.`)) {
      return;
    }

    setIsDeleting(true);
    setDeleteFeedback({ type: 'success', message: `Archivando "${item.name.slice(0, 30)}..." en Notion...` });

    try {
      let clientToken = "";
      if (typeof window !== "undefined") {
        try {
          const s = localStorage.getItem("anfeta_settings");
          if (s) clientToken = JSON.parse(s).notionToken || "";
        } catch {}
      }

      const res = await fetch("/api/data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(clientToken ? { "x-notion-token": clientToken } : {}),
        },
        body: JSON.stringify({
          action: "archive-item",
          payload: {
            id: item.externalId || item.id,
            source: item.source || item.sourceName,
            token: clientToken,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "No se pudo archivar en Notion.");
      }

      playDeleteChime();
      rememberDeletedPages(currentUser, [item.externalId || item.id]);
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      if (selectedItem?.id === item.id) setSelectedItem(null);
      setDeleteFeedback({ type: 'success', message: `"${item.name.slice(0, 30)}..." archivada correctamente.` });
    } catch (err: any) {
      setDeleteFeedback({ type: 'error', message: err.message || "Error al archivar la página." });
    } finally {
      setIsDeleting(false);
    }
  };

  // Atajos de Teclado Globales (F5 refrescar, Enter abrir, Delete borrar)
  React.useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isGlobalPasteOpen || isDropboxModalOpen) return;
      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isInput = activeTag === "input" || activeTag === "textarea";

      if (e.key === "F5") {
        e.preventDefault();
        handleRefreshIndex();
        return;
      }

      if (e.key === "Enter" && !isInput && !(document.activeElement as HTMLElement)?.closest('button,a,select,[role="dialog"],[contenteditable="true"]') && selectedItem) {
        e.preventDefault();
        if (isNotionItem(selectedItem)) {
          openDirectNotionPreview(selectedItem, true);
        } else {
          handleOpenItem(selectedItem);
        }
        return;
      }

      if (e.key === "Delete" && !isInput) {
        if (selectedIds.size > 0 || selectedItem) {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIds, selectedItem, items, isActive, isGlobalPasteOpen, isDropboxModalOpen]);

  const handleOpenDropboxUpload = (targetDir?: string) => {
    if (targetDir) {
      setDropboxTargetDir(targetDir);
    } else if (selectedItem?.target || selectedItem?.path) {
      setDropboxTargetDir(selectedItem.target || selectedItem.path);
    } else {
      setDropboxTargetDir("C:\\Users\\nanoc\\Dropbox\\DRX");
    }
    setIsDropboxModalOpen(true);
  };

  // Flujo Global de Pegar en ANFETA con Ctrl + V (Abre Modal en el centro)
  const globalPasteOpening=useRef(false);
  const triggerGlobalPaste = async (clipboardData?: DataTransfer | null) => {
    if(globalPasteOpening.current)return;globalPasteOpening.current=true;
    try{
    setGlobalFiles([]);
    try {
      if (clipboardData) {
        const image = Array.from(clipboardData.items).find(item => item.type.startsWith('image/'))?.getAsFile();
        if (image) { setGlobalPasteImage(await captureFromBlob(image)); setGlobalPasteText(''); setIsGlobalPasteOpen(true); playCopyChime(); return; }
        const text = clipboardData.getData('text/plain');
        if (text.trim()) { setGlobalPasteImage(null); setGlobalPasteText(text.trim()); setIsGlobalPasteOpen(true); playCopyChime(); return; }
      } else {
        if (navigator.clipboard?.read) {
          const entries = await navigator.clipboard.read();
          for (const entry of entries) {
            const type = entry.types.find(type => type.startsWith('image/'));
            if (type) { setGlobalPasteImage(await captureFromBlob(await entry.getType(type))); setGlobalPasteText(''); setIsGlobalPasteOpen(true); return; }
          }
        }
        const text = await navigator.clipboard.readText(); setGlobalPasteImage(null); setGlobalPasteText(text); setIsGlobalPasteOpen(true); return;
      }
    } catch (error) { setStatusError(error instanceof Error ? error.message : 'No se pudo leer el portapapeles.'); }
    setGlobalPasteImage(null); setGlobalPasteText(''); setIsGlobalPasteOpen(true);
    }finally{globalPasteOpening.current=false;}
  };

  React.useEffect(() => {
    if (!isActive) return;
    // Listener de Paste nativo
    const handlePaste = (e: ClipboardEvent) => {
      if (isTextEditing(document.activeElement)) return;
      if (e.clipboardData?.files.length && !Array.from(e.clipboardData.files).some(file => file.type.startsWith("image/"))) { e.preventDefault(); void handleDropFiles(Array.from(e.clipboardData.files)).catch(error => setStatusError(error.message)); return; }
      e.preventDefault();
      setGlobalFiles([]);
      void triggerGlobalPaste(e.clipboardData);
    };

    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("paste", handlePaste);
    };
  }, [isActive]);

  // Arrastrar y soltar archivos directamente en la tabla (Drop Surface)
  const handleDropFiles = async (droppedFiles: File[]) => {
    if (!droppedFiles.length) return;
    if(droppedFiles.length>20)throw new Error('Selecciona hasta 20 archivos por lote.');
    const files:GlobalPasteImagePayload[] = droppedFiles.map(file=>({dataUrl:'',base64:'',filename:file.name,sizeBytes:file.size,contentType:file.type,blob:file}));
    setGlobalFiles(files); setGlobalPasteImage(null); setGlobalPasteText(''); setIsGlobalPasteOpen(true);
  };
  useEffect(() => {
    if (!isActive) return;
    const over = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); setDraggingFiles(true); } };
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setDraggingFiles(false); };
    const drop = (event: DragEvent) => { if (!event.dataTransfer?.files.length) return; event.preventDefault(); event.stopPropagation(); setDraggingFiles(false); void handleDropFiles(Array.from(event.dataTransfer.files)).catch(e => setStatusError(e.message)); };
    window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop, true);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop, true); };
  }, [isActive]);

  const openDirectNotionPreview = (item: any, openModal = false) => {
    if (!item) return;
    setShowPersonalAgenda(false);
    setSelectedItem(item);
    setIsDetailsOpen(true);
    if (openModal) {
      setPreviewModalItem(itemToActivity(item));
    }
  };

  const handleDismissUnverifiedFromList = (missingIds: string[]) => {
    if (!missingIds.length) return;
    rememberDeletedPages(currentUser, missingIds);
    setDeleteFeedback({
      type: 'success',
      message: `✅ ${missingIds.length === 1 ? 'Registro no encontrado quitado' : `${missingIds.length} registros no encontrados quitados`} de esta lista local.`,
    });
    setTimeout(() => setDeleteFeedback((previous) => (previous?.type === 'success' ? null : previous)), 4000);
  };

  const handleUpdatePreviewActivity = async (pageId: string, updates: any) => {
    if (!previewModalItem || previewModalItem.pageId !== pageId) return false;
    try {
      const action =
        updates.titleDescription !== undefined
          ? 'update-activity-details'
          : updates.start
          ? 'update-activity-schedule'
          : updates.reviewer || updates.person
          ? 'update-activity-assignee'
          : 'update-activity-status';
      const response = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          payload: {
            id: pageId,
            currentUser,
            expectedTitle: previewModalItem.title,
            expectedStart: previewModalItem.start,
            expectedEnd: previewModalItem.end,
            expectedStatus: previewModalItem.status,
            expectedPerson: previewModalItem.person,
            ...updates,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.activity) {
        setStatusError(data.error || 'No se pudo guardar en Notion.');
        return false;
      }
      const saved: NotionCalendarActivity = data.activity;
      setPreviewModalItem(saved);
      const states = [
        {
          id: pageId,
          name: saved.title,
          assignedPerson: saved.person,
          updateStatus: saved.status,
          scheduledDate: saved.start,
          scheduledEnd: saved.end,
          ftfVerified: saved.ftfVerified,
          ftfAvailable: saved.ftfAvailable,
          serverModified: saved.serverModified || new Date().toISOString(),
        },
      ];
      setItems((prev) => applyNotionStates(prev, states));
      setSelectedItem((prev: any) => (prev ? applyNotionStates([prev], states)[0] : prev));
      anfetaSync.broadcast({ type: 'ACTIVITY_UPDATED', confirmed: true, pageId, updates: saved });
      setStatusError('');
      return true;
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'No se pudo guardar en Notion.');
      return false;
    }
  };

  const handleOpenItem = (item: any) => {
    if (!item) return;

    const isDropbox =
      selectedScope === "Dropbox" ||
      selectedScope === "Carpetas" ||
      item.source === "Dropbox" ||
      item.sourceName === "Dropbox" ||
      item.externalSourceName === "Dropbox" ||
      item.type === "FILE" ||
      item.type === "FOLDER" ||
      (item.target && (item.target.startsWith("/") || item.target.includes(":\\")));

    // 1. Si es Notion: abrir en Notion
    if (!isDropbox || item.source === "Notion") {
      const notionUrl = notionPageUrl(item);
      if (notionUrl) {
        openNotionPage(notionUrl);
        return;
      }
      setStatusError('Este registro no tiene un enlace o ID válido de Notion. Actualiza el catálogo.');return;
    }

    // 2. Si es carpeta de Dropbox: entrar en la carpeta
    if (item.isFolder || item.type === "FOLDER") {
      const folderTarget = (item.target || item.path || item.name || "").trim();
      const folderName = folderTarget.replace(/\\/g, "/").split("/").filter(Boolean).pop() || item.name || "";
      const queryValue = folderName.includes(" ") ? `folder:"${folderName}"` : `folder:${folderName}`;
      handleQueryChange(queryValue);
      return;
    }

    // 3. Si es archivo de Dropbox:
    const targetPath = (item.target || item.path || item.name || "").trim();
    if (targetPath.startsWith("http")) {
      window.open(targetPath, "_blank");
      return;
    }

    let clientToken = "";
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_settings");
        if (saved) clientToken = JSON.parse(saved).dropboxToken || "";
      } catch {}
    }
    const tokenQuery = clientToken ? `&token=${encodeURIComponent(clientToken)}` : "";

    // Si tiene ruta local con letra de disco Windows, intentar abrir en app nativa de Windows
    if (targetPath.includes(":\\")) {
      fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open-file", payload: { path: targetPath } }),
      }).catch(() => {});
    }

    // Abrir vista previa / visor web en nueva pestaña
    const previewUrl = `/api/data?type=file-preview&path=${encodeURIComponent(targetPath)}${tokenQuery}`;
    window.open(previewUrl, "_blank");
  };

  const handleOpenLocation = (item: any) => {
    if (!item) return;

    const isDropbox =
      selectedScope === "Dropbox" ||
      selectedScope === "Carpetas" ||
      item.source === "Dropbox" ||
      item.sourceName === "Dropbox" ||
      item.externalSourceName === "Dropbox" ||
      item.type === "FILE" ||
      item.type === "FOLDER" ||
      (item.target && (item.target.startsWith("/") || item.target.includes(":\\")));

    // 1. Si es Notion: abrir la página en Notion
    if (!isDropbox || item.source === "Notion") {
      const notionUrl = notionPageUrl(item);
      if (notionUrl) {
        openNotionPage(notionUrl);
        return;
      }
    }

    // 2. Si es Dropbox: navegar a la carpeta en Anfeta o abrir en explorador Windows
    const targetPath = (item.target || item.path || "").trim();
    if (item.isFolder || item.type === "FOLDER") {
      const folderName = (item.name || targetPath).replace(/\\/g, "/").split("/").filter(Boolean).pop() || item.name;
      handleQueryChange(`folder:"${folderName}"`);
    } else {
      const folder = item.folder || (targetPath.includes("/") ? targetPath.split("/").slice(0, -1).join("/") : "");
      const folderName = folder.replace(/\\/g, "/").split("/").filter(Boolean).pop();
      if (folderName) {
        handleQueryChange(`folder:"${folderName}"`);
      }
    }

    if (targetPath && targetPath.includes(":\\")) {
      fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "open-explorer", payload: { path: targetPath } }),
      }).catch(() => {});
    }
  };

  const handleRefreshIndex = async () => {
    if (isSyncingNotion) return;
    setIsSyncingNotion(true);
    let token = "";
    try {
      const saved = localStorage.getItem("anfeta_settings");
      if (saved) token = JSON.parse(saved).notionToken || "";
    } catch {}

    window.dispatchEvent(new CustomEvent('anfeta_index_status', { detail: { cacheMeta: { syncing: true } } }));

    try {
      setAppNotification({
        type: 'info',
        text: '⏳ Cargando catálogo actualizado...'
      });

      const data = await loadSearchIndex({
        refresh: true,
        token: token.trim()||undefined,
        onPartial: (p) => {
          if (p?.items?.length) setItems((prev) => retainSearchResults(prev, p));
        },
      });
      window.dispatchEvent(new CustomEvent('anfeta_index_status', { detail: data }));
      if (data.items && data.items.length > 0) {
        setItems(previous => retainSearchResults(previous, data));
        window.dispatchEvent(new CustomEvent('anfeta_data_refreshed', { detail: data }));
        setAppNotification({
          type: data.warning?'warning':data.cacheMeta?.syncing?'info':'success',
          text: data.warning?'Resultados disponibles; '+data.warning:data.cacheMeta?.syncing?`Actualización en curso; ${data.items.length} registros disponibles.`:`Índice cargado: ${data.total??data.items.length} registros disponibles.`
        });
        sendWindowsNotification('ANFETA', data.warning ? 'Resultados disponibles; actualización pendiente.' : 'Índice actualizado.');
      } else {
        setAppNotification({
          type: 'info',
          text: data.warning|| (data.cacheMeta?.syncing?'Sincronización iniciada; todavía no se recibieron registros de Notion.':'La consulta devolvió 0 registros. Revisa la base, la persona y los filtros.')
        });
      }
    } catch(error) {
      const msg = error instanceof Error ? error.message : "Error al sincronizar con Notion.";
      setAppNotification({
        type: 'error',
        text: `❌ ${msg} (Catálogo local preservado: ${items.length} elementos)`
      });
      setStatusError(msg);
    } finally {
      setIsSyncingNotion(false);
    }
  };

  useEffect(() => {
    const handleTrigger = () => {
      void handleRefreshIndex();
    };
    window.addEventListener('anfeta_trigger_refresh_index', handleTrigger);
    return () => window.removeEventListener('anfeta_trigger_refresh_index', handleTrigger);
  }, []);

  const handleSyncDropbox = async () => {
    setIsSyncingDropbox(true);
    setStatusError("");
    let cloudFolder = "/DRX";
    let dropboxToken = "";
    try {
      const saved = localStorage.getItem("anfeta_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.cloudFolder) cloudFolder = parsed.cloudFolder;
        if (parsed.dropboxToken) dropboxToken = parsed.dropboxToken;
      }
    } catch {}

    if (!hasDropboxToken && !dropboxToken?.trim()) {
      setIsDropboxConnectOpen(true);
      setIsSyncingDropbox(false);
      return;
    }

    setAppNotification({
      type: 'info',
      text: '⏳ Conectando con Dropbox Cloud API...'
    });

    try {
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync-dropbox",
          payload: { folder: cloudFolder, dropboxToken: dropboxToken.trim() || undefined },
        }),
      });
      const data = await res.json();
      if (data.success) {
        const fresh = await loadSearchIndex({ fresh: true });
        if (fresh?.items) {
          setItems((prev) => retainSearchResults(prev, fresh));
          window.dispatchEvent(new CustomEvent("anfeta_data_refreshed", { detail: fresh }));
        }
        setAppNotification({
          type: 'success',
          text: `✅ Dropbox sincronizado: ${data.count || 0} archivos indexados.`
        });
        sendWindowsNotification("ANFETA Dropbox", data.message || `Indexados ${data.count} elementos.`);
      } else {
        if (data.error && (data.error.includes("token") || data.error.includes("vinculad") || data.error.includes("OAuth"))) {
          setIsDropboxConnectOpen(true);
        }
        setAppNotification({
          type: 'error',
          text: `❌ Error en Dropbox: ${data.error || 'No se pudo sincronizar'}`
        });
        setStatusError(`Error al sincronizar Dropbox: ${data.error}`);
      }
    } catch (e: any) {
      const msg = e.message || "Error al conectar con Dropbox Cloud API";
      setAppNotification({
        type: 'error',
        text: `❌ ${msg}`
      });
      setStatusError(msg);
    } finally {
      setIsSyncingDropbox(false);
    }
  };

  useEffect(()=>anfetaSync.subscribe(message=>{
    if(message.type==='ACTIVITY_CREATED'&&message.activity){setItems(previous=>applyNotionStates(previous,[{id:message.activity.pageId,calendarActivity:message.activity}]));return;}
    if(message.type!=='ACTIVITY_UPDATED'||!message.pageId||!message.updates)return;
    const a=message.updates;
    if(a.title===undefined&&a.person===undefined&&a.status===undefined&&a.start===undefined&&a.end===undefined&&a.ftfVerified===undefined&&a.ftfAvailable===undefined)return;
    const states=[{id:message.pageId,name:a.title,assignedPerson:a.person,updateStatus:a.status,scheduledDate:a.start,scheduledEnd:a.end,ftfVerified:a.ftfVerified,ftfAvailable:a.ftfAvailable,serverModified:a.serverModified||new Date().toISOString()}];
    setItems(previous=>applyNotionStates(previous,states));
    setSelectedItem((previous:any)=>previous?applyNotionStates([previous],states)[0]:previous);
  }),[currentUser]);

  const handleUpdateStatus = async (item: any, newStatus: string) => {
    const state=workflowState(newStatus);if(state==='review'||state==='completed'){setActivityAction({item,mode:state==='review'?'review':'finish',position:{x:window.innerWidth/2,y:120}});return;}
    try {
      playCheckChime();
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update-activity-status",
          payload: { id: item.externalId || item.id, status: newStatus, currentUser },
        }),
      });
      if (!res.ok) { const data = await res.json(); setStatusError(data.error || "No se pudo actualizar el estado"); return; }
      if (res.ok) {
        setStatusError("");
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? {
                  ...it,
                  updateStatus: newStatus,
                  projectUpdateStatus: newStatus,
                  statusLabel: newStatus,
                }
              : it
          )
        );
        if (selectedItem?.id === item.id) {
          setSelectedItem((prev: any) =>
            prev
              ? {
                  ...prev,
                  updateStatus: newStatus,
                  projectUpdateStatus: newStatus,
                  statusLabel: newStatus,
                }
              : null
          );
        }
        sendWindowsNotification(
          "Estado actualizado",
          `Actividad "${item.name}" cambiada a ${newStatus} ✅`
        );
        window.dispatchEvent(new CustomEvent('anfeta_data_refreshed'));
      }
    } catch (err) {
      console.error("Error updating status:", err);
    }
  };

  const handleRenameConfirm = async (item: any, newName: string) => {
    try {
      playCheckChime();
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename-item",
          payload: {
            id: item.externalId||item.id,
            source: item.source,
            oldName: item.name,
            newName,
            path: item.target || item.path,
          },
        }),
      });
      const data=await res.json();
      if(!res.ok||!data.success)throw Error(data.error||'No se confirmó el nombre en Notion.');
      if (res.ok) {
        if(data.activity)anfetaSync.broadcast({type:'ACTIVITY_UPDATED',confirmed:true,pageId:data.activity.pageId,updates:data.activity});
        setItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, name: newName } : it))
        );
        if (selectedItem?.id === item.id) {
          setSelectedItem((prev: any) => (prev ? { ...prev, name: newName } : null));
        }
        sendWindowsNotification("Elemento renombrado", `Nuevo nombre: ${newName}`);
      }
    } catch (err) {
      setStatusError(err instanceof Error?err.message:"No se pudo renombrar.");
    }
  };

  const handleBatchRenameConfirm = async (renames: Array<{ item: any; newName: string }>) => {
    const result=await runBatchRename(renames,({item,newName},data)=>{
      if(data.activity)anfetaSync.broadcast({type:'ACTIVITY_UPDATED',confirmed:true,pageId:data.activity.pageId,updates:data.activity});
      const confirmedName=data.newName||newName;
      setItems(prev=>prev.map(it=>it.id===item.id?{...it,name:confirmedName}:it));
      setSelectedItem((prev:any)=>prev?.id===item.id?{...prev,name:confirmedName}:prev);
    });
    if(result.failed.length){
      // Retry only failed rows: prefix/suffix must not be applied again to successes.
      setSelectedIds(new Set(result.failed.map(entry=>entry.item.id)));
      const message=`Se renombraron ${result.saved.length}. Con error (${result.failed.length}): ${result.failed[0].error}`;
      setStatusError(message);
      throw Error(message);
    }
    if(result.warnings.length)setStatusError(result.warnings[0]);
    if(result.saved.length)playCheckChime();
    sendWindowsNotification('Renombrado Masivo',`Se renombraron ${result.saved.length} elementos con éxito.`);
  };

  const handleDuplicateConfirm = async (item: any, newTitle: string) => {
    try {
      playCheckChime();
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "duplicate-item",
          payload: {
            id: item.id,
            source: item.source,
            title: newTitle,
            path: item.target || item.path,
          },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const duplicatedRow: SearchResultRow = {
          ...item,
          id: data.id || `dup-${Date.now()}`,
          name: newTitle,
          target: data.newPath || item.target,
          path: data.newPath || item.path,
        };
        setItems((prev) => [duplicatedRow, ...prev]);
        setSelectedItem(duplicatedRow);
        sendWindowsNotification("Elemento duplicado", `Creado duplicado: ${newTitle}`);
      }
    } catch (err) {
      console.error("Error duplicating:", err);
    }
  };

  const handleCreateFolderConfirm = async (folderName: string, targetDir: string) => {
    try {
      playCheckChime();
      const res = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create-dropbox-folder",
          payload: { folderName, targetDir },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const newFolderRow: SearchResultRow = {
          id: `folder-${Date.now()}`,
          name: folderName,
          type: "FOLDER",
          target: data.path,
          path: data.path,
          folder: targetDir,
          extension: "",
          sizeBytes: 0,
          modifiedLocalDate: new Date().toLocaleDateString(),
          source: "Dropbox",
          sourceName: "Dropbox",
          serverModified: new Date().toISOString(),
          isFolder: true,
        };
        setItems((prev) => [newFolderRow, ...prev]);
        setSelectedItem(newFolderRow);
        sendWindowsNotification("Carpeta creada", `Carpeta creada en: ${data.path}`);
      }
    } catch (err) {
      console.error("Error creating folder:", err);
    }
  };

  // Filter & scope processing
  const filteredItems = useMemo(() => {
    const isContentScope = selectedScope === "Contenido";
    let baseList = filterDeletedPages(items, currentUser).filter(item => !isLegacyDropboxDiskItem(item));
    if(initialDirectActivity&&activeTabId==='activity_'+cleanPageId(initialDirectActivity.pageId)&&!deferredQuery.trim()) {
      const indexed=baseList.find(item=>cleanPageId(item.externalId||item.id)===cleanPageId(initialDirectActivity.pageId));
      return filterDeletedPages([directActivitySearchRow(initialDirectActivity,indexed)],currentUser);
    }

    if (selectedScope && selectedScope !== "Todo") {
      baseList = filterByNotionBase(baseList as any, selectedScope) as any;
    }

    let res = baseList.filter((item) => {
      if (deferredQuery.trim()) {
        const queryOptions = isContentScope ? { ...searchOptions, contentOnly: true } : searchOptions;
        if (!matchesFlexibleOrQuotedQuery(item, deferredQuery, queryOptions)) {
          return false;
        }
      }
      if (filterFavorites && !favorites.has(favoriteKey(item))) return false;
      return true;
    });

    // Filtrado estricto por usuario activo si no es "__all__" y no está en Scope de carpetas/dropbox
    if (resultPerson && resultPerson !== "__all__" && selectedScope !== "Dropbox" && selectedScope !== "Carpetas") {
      res=res.filter(item=>resultAssignedPerson(item)===normalizePerson(resultPerson));
    }

    if (filterToday) {
      const todayStr = searchMexicoDay(new Date());
      res = res.filter(item => itemMatchesScheduledDay(item, todayStr));
    }
    if (selectedMonth && selectedMonth !== "Todos") {
      res = res.filter((it) => itemMatchesMonthFilter(it, selectedMonth));
    }
    if (excludedYears.length > 0) {
      res = res.filter((it) => !isItemExcludedByYear(it, excludedYears));
    }

    res=res.filter(item=>matchesResultStatus(item,statusFilter));
    if (hideTerminatedMode === "all" || (hideTerminatedMode === "none" && hideTerminated)) {
      res = res.filter(it => !isCompletedResult(it));
    } else if (hideTerminatedMode === "finished") {
      res = res.filter(it => !isFinalizedResult(it));
    }
    const scopeLower = String(selectedScope || '').toLowerCase();
    const isExplicitFinancialScope =
      scopeLower === 'zpagar' ||
      scopeLower === 'zcobrar' ||
      (scopeLower.startsWith('base:') && (scopeLower.includes('cobrar') || scopeLower.includes('pagar')));
    if (!isExplicitFinancialScope) {
      if (billingFilter === 'only' && paymentFilter === 'only') {
        res = res.filter(it => isCobroItem(it) || isPagoItem(it));
      } else if (billingFilter === 'exclude' && paymentFilter === 'exclude') {
        res = res.filter(it => !isCobroItem(it) && !isPagoItem(it) && !isBillingItem(it));
      } else {
        if (billingFilter === 'only') {
          res = res.filter(it => isCobroItem(it));
        } else if (billingFilter === 'exclude') {
          res = res.filter(it => !isCobroItem(it));
        }
        if (paymentFilter === 'only') {
          res = res.filter(it => isPagoItem(it));
        } else if (paymentFilter === 'exclude') {
          res = res.filter(it => !isPagoItem(it));
        }
      }
    } else if (billingFilter === 'only' || paymentFilter === 'only') {
      res = res.filter(it => (billingFilter === 'only' && isCobroItem(it)) || (paymentFilter === 'only' && isPagoItem(it)));
    }
    if (activeCriteria && activeCriteria.length > 0) {
      for (const crit of activeCriteria) {
        if (crit.type === 'person') {
          res = res.filter(it => resultAssignedPerson(it) === normalizePerson(crit.value));
        } else if (crit.type === 'domain') {
          const domLower = crit.value.toLowerCase();
          res = res.filter(it =>
            String(it.name || (it as any).title || '').toLowerCase().includes(domLower) ||
            String((it as any).domain || '').toLowerCase().includes(domLower) ||
            resolveItemDomain(it).toLowerCase().includes(domLower)
          );
        } else if (crit.type === 'type') {
          res = res.filter(it => itemMatchesStructuredType(it, crit.value));
        } else if (crit.type === 'database') {
          res = res.filter(it => itemMatchesLocationBase(it, crit.value));
        }
      }
    }
    res=res.filter(item=>matchesContentClassification(item.name,classification));

    // Deduplicar filas por identidad canónica y excluir copias de revisión
    const seenRowKeys = new Set<string>();
    res = res.filter((item) => {
      if (item.isReviewMirror || (item as any).IsReviewMirror) return false;
      const pid = pageIdentity(item);
      const k = pid && (item.source === 'Notion' || /^[a-f0-9]{32}$/.test(pid))
        ? 'notion:' + pid
        : String(item.source || '') + ':' + String(item.path || item.externalId || item.id);
      if (seenRowKeys.has(k)) return false;
      seenRowKeys.add(k);
      return true;
    });

    if (selectedScope === "Dropbox") {
      if (liveDropboxItems.length > 0) {
        return liveDropboxItems;
      }
      return res.filter(it => isDropboxItem(it) && !isNotionItem(it));
    }

    res = sortSearchRows(res, resultSort, new Date(), deferredQuery);
    return orderSearchResults(res, groupBy);
  }, [items, initialDirectActivity, activeTabId, deferredQuery, searchOptions, selectedScope, filterFavorites, favorites, selectedMonth, excludedYears, groupBy, resultPerson,currentMonth,resultSort,classification,currentSearchDay,statusFilter,filterToday,hideTerminated,hideTerminatedMode,billingFilter,paymentFilter,activeCriteria, liveDropboxItems]);

  useEffect(()=>{setCurrentPage(1);},[deferredQuery,selectedScope,resultPerson,pageSize,selectedMonth,excludedYears,filterFavorites,resultSort,classification,statusFilter,hideTerminated,hideTerminatedMode,billingFilter,paymentFilter,activeCriteria, liveDropboxItems]);
  useEffect(()=>{setCurrentPage(page=>Math.min(page,Math.max(1,Math.ceil(filteredItems.length/pageSize))));},[filteredItems.length,pageSize]);

  useEffect(()=>{const remove=(event?:Event)=>{if(!isDeletedPagesEvent(event,currentUser))return;setItems(prev=>filterDeletedPages(prev,currentUser));if(deleteErrorIds.current.length&&deleteErrorIds.current.every(id=>deletedPages(currentUser).has(pageIdentity(id)))){setDeleteFeedback(null);deleteErrorIds.current=[];}setSelectedItem(previous=>previous&&deletedPages(currentUser).has(pageIdentity(previous))?null:previous);setSelectedIds(previous=>new Set([...previous].filter(id=>!deletedPages(currentUser).has(pageIdentity(id)))));};window.addEventListener(DELETED_PAGES_EVENT,remove);window.addEventListener('storage',remove);return()=>{window.removeEventListener(DELETED_PAGES_EVENT,remove);window.removeEventListener('storage',remove);};},[currentUser]);
  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, currentPage, pageSize]);
  const watchPeople=new Set(scanActivityTags(deferredQuery).map(tag=>tag.person));
  const watchRows=pagedItems.length?pagedItems:items.filter(item=>watchPeople.size?watchPeople.has(resultAssignedPerson(item) as any):/\[RESPUESTA\]/i.test(item.name));
  useNotionPageWatch(currentUser,watchRows,isActive,states=>setItems(previous=>filterDeletedPages(applyNotionStates(previous,states),currentUser)));
  function focusResult(item:SearchResultRow){
    setSelectedItem(item);setSelectedIds(new Set([item.id]));
    requestAnimationFrame(()=>{const row=Array.from(resultsRoot.current?.querySelectorAll<HTMLElement>('[data-search-result]')||[]).find(el=>el.dataset.searchResult===item.id);row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});});
  }
  function focusFirstResult(){const first=resultsRoot.current?.querySelector<HTMLElement>('[data-search-result]');const item=pagedItems.find(item=>item.id===first?.dataset.searchResult);if(item)focusResult(item);else setStatusError('No hay resultados para recorrer.');}
  useEffect(()=>{if(!keyboardStart.current||deferredQuery!==query)return;keyboardStart.current=false;focusFirstResult();},[pagedItems,deferredQuery,query]);
  useEffect(()=>{if(!isActive)return;const start=()=>{keyboardStart.current=true;setSettledQuery(query);if(deferredQuery===query){keyboardStart.current=false;focusFirstResult();}};window.addEventListener('anfeta_focus_first_result',start);return()=>window.removeEventListener('anfeta_focus_first_result',start);},[isActive,query,deferredQuery,pagedItems]);
  const typingQueryRef=useRef(query);typingQueryRef.current=query;
  const typingChangeRef=useRef(handleQueryChange);typingChangeRef.current=handleQueryChange;
  useEffect(()=>{
    if(!isActive||tabsOwner!==tabsKey||!resultsRoot.current)return;
    return installSearchTypingFocus(resultsRoot.current,(text,input)=>{
      const next=insertSearchText(typingQueryRef.current,text,input.selectionStart,input.selectionEnd);
      input.focus({preventScroll:true});typingQueryRef.current=next.value;typingChangeRef.current(next.value);
      requestAnimationFrame(()=>{if(document.activeElement===input)input.setSelectionRange(next.caret,next.caret);});
    });
  },[isActive,tabsOwner,tabsKey]);
  function handleResultKeys(event:React.KeyboardEvent){
    if(!isActive||event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||event.nativeEvent.isComposing)return;
    const target=event.target as HTMLElement;
    if(event.key==='Tab'&&target.matches('[data-search-query]')&&!event.shiftKey){event.preventDefault();keyboardStart.current=true;setSettledQuery(query);if(deferredQuery===query){keyboardStart.current=false;focusFirstResult();}return;}
    if(event.key==='Enter'&&target.matches('[data-search-result]')){const item=pagedItems.find(item=>item.id===target.dataset.searchResult);if(item){event.preventDefault();event.stopPropagation();handleOpenItem(item);}return;}
    if(event.key!=='Tab'||!target.matches('[data-search-result]'))return;
    const rows=Array.from(resultsRoot.current?.querySelectorAll<HTMLElement>('[data-search-result]')||[]),index=rows.indexOf(target),next=rows[index+(event.shiftKey?-1:1)];
    if(next){const item=pagedItems.find(item=>item.id===next.dataset.searchResult);if(item){event.preventDefault();focusResult(item);}}
    else if(event.shiftKey){event.preventDefault();resultsRoot.current?.querySelector<HTMLInputElement>('[data-search-query]')?.focus();}
  }
  useEffect(()=>{setSelectedItem(previous=>previous&&filteredItems.some(row=>row.id===previous.id)?previous:null);setPinnedDetail(previous=>previous&&filteredItems.some(row=>row.id===previous.id)?previous:null);},[filteredItems]);

  const renderQuickFilters=(onSelected?:()=>void)=>(
          <QuickFiltersColumn
            onClose={()=>setIsFiltersOpen(false)}
            onQuickSearch={(term) => {
              const lower = term.trim().toLowerCase();
              if (lower === 'zpagar' || lower === 'zcobrar') {
                setSelectedScope(lower);
                if (lower === 'zpagar' && paymentFilter === 'exclude') setPaymentFilter('only');
                if (lower === 'zcobrar' && billingFilter === 'exclude') setBillingFilter('only');
              } else {
                handleQueryChange(term);
              }
              focusSearch();
              onSelected?.();
            }}
            activeTodayProjects={activeProjects}
            onFilterByProject={(domain) => {
              handleQueryChange(domain);
              onSelected?.();
              onSelectDomain?.(domain);
            }}
            onOpenProjectNotion={async (domain) => {
              try {
                const res = await fetch(`/api/data?type=project-view-url&domain=${encodeURIComponent(domain)}`);
                const data = await res.json();
                if (data.found && data.viewUrl) {
                  window.open(data.viewUrl, "_blank");
                } else if (data.fallbackUrl) {
                  window.open(data.fallbackUrl, "_blank");
                } else {
                  window.open(`https://www.notion.so/search?query=${encodeURIComponent(domain)}`, "_blank");
                }
              } catch (err) {
                console.error("Error opening Notion project view:", err);
                window.open(`https://www.notion.so/search?query=${encodeURIComponent(domain)}`, "_blank");
              }
            }}
            onGenerateDailyAiSummary={() => alert("Generando resumen de jornada mediante IA...")}
          />
  );

  const handleSelectScope = (scope: string) => {
    setSelectedScope(scope);
    const scopeLow = String(scope || '').toLowerCase();
    if (scopeLow === 'zpagar') {
      setPaymentFilter('only');
    } else if (scopeLow === 'zcobrar') {
      setBillingFilter('only');
    } else if (
      scopeLow === 'bdzu' ||
      scopeLow === 'bdzr' ||
      scopeLow === 'revisiones' ||
      (scopeLow.startsWith('base:') && (scopeLow.includes('bdzu') || scopeLow.includes('revisiones')))
    ) {
      // En BDZ / BDZR / Revisiones desactivar cobros y pagos por defecto
      setBillingFilter('exclude');
      setPaymentFilter('exclude');
    } else if (scopeLow === 'notion' || scopeLow === 'todo') {
      // En Notion / Todo incluir todo sin restricción de cobros y pagos
      setBillingFilter('include');
      setPaymentFilter('include');
    }
    focusSearch();
    if (scope === "Plantillas") {
      setResultPerson("__all__");
    }
    const userTags = Object.values(PERSON_ALIASES).flat().map(a => a.toLowerCase());
    if (scope === "Plantillas" && /^(?:eed|ed)?11$/.test(query.trim().toLowerCase())) {
      handleQueryChange("");
    } else if (userTags.includes(query.trim().toLowerCase())) {
      handleQueryChange("");
    }
  };

  return (
    <div
      ref={resultsRoot}
      onKeyDownCapture={handleResultKeys}
      className="flex-1 flex flex-col h-full text-[#F1F5F9] select-none overflow-hidden transition-colors duration-200"
      style={{ backgroundColor: themeBg }}
    >
      {/* Indicador de carga no invasivo cuando se sincroniza con Notion o Dropbox */}
      {(isSyncingNotion || isContentSyncing || isSyncingDropbox) && (
        <div className="relative w-full h-[2.5px] overflow-hidden bg-slate-900/60 z-30" role="progressbar" aria-label="Sincronizando datos">
          <div className="absolute top-0 bottom-0 left-0 right-0 bg-gradient-to-r from-cyan-500 via-sky-400 to-emerald-400 animate-pulse duration-700" />
        </div>
      )}

      {/* FRANJA D: Barra de Trabajo Unificada o Barra Simplificada */}
      {isSimpleSearchView ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#0F1520] border-b border-[#1E2A38] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-cyan-500/50 bg-cyan-950/60 px-2 py-0.5 text-[11px] font-semibold text-cyan-200">
              ✨ Buscador Simple
            </span>
            <button
              type="button"
              onClick={() => setIsPendientesOpen((p) => !p)}
              className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                isPendientesOpen
                  ? "border-amber-500/70 bg-amber-950/60 text-amber-200"
                  : "border-[#26354A] bg-[#141B26] text-slate-300 hover:text-white"
              }`}
            >
              📌 Pendientes ({pendingTasks.filter((t) => !t.isCompleted && !t.isArchived).length})
            </button>
            <button
              type="button"
              onClick={() => {
                applyTabConfig(null);
                handleQueryChange("");
                focusSearch();
              }}
              className="rounded border border-[#26354A] bg-[#141B26] px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
            >
              Limpiar búsqueda
            </button>
          </div>
          <button
            type="button"
            onClick={() => toggleSimpleSearchView(false)}
            className="rounded border border-cyan-600/70 bg-cyan-950/60 hover:bg-cyan-900/70 px-2.5 py-1 text-[11px] font-semibold text-cyan-100 cursor-pointer transition-colors"
          >
            Cambiar a Vista Completa
          </button>
        </div>
      ) : (
        <div className="flex flex-col">
          <div className="flex items-center justify-end px-3 pt-1 bg-[#0D131D] border-b border-[#182232]">
            <button
              type="button"
              onClick={() => toggleSimpleSearchView(true)}
              className="mb-1 inline-flex items-center gap-1 rounded border border-cyan-700/60 bg-cyan-950/40 hover:bg-cyan-900/60 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 cursor-pointer transition-colors"
              title="Cambiar a una vista sencilla enfocada únicamente en buscar"
            >
              ✨ Vista Simple
            </button>
          </div>
          <SearchConfigRow
          onResetFilters={()=>{applyTabConfig(null);focusSearch();}}
        resultSort={resultSort}
        onChangeResultSort={(value) => {
          setResultSort(value);
          focusSearch();
        }}
        currentUser={resultPerson}
        onChangeCurrentUser={(person) => {
          setResultPerson(person);setActiveCriteria(previous=>previous.filter(c=>c.type!=='person'));
          focusSearch();
        }}
        selectedMonth={monthSelection}
        currentMonth={currentMonth}
        onChangeMonth={(value) => {
          setSelectedMonth(value);
          focusSearch();
        }}
        groupBy={groupBy}
        onChangeGroupBy={handleGroupByChange}
        hideTerminated={hideTerminatedMode !== "none" || hideTerminated}
        hideTerminatedMode={hideTerminatedMode}
        onChangeHideTerminatedMode={(mode) => {
          setHideTerminatedMode(mode);
          setHideTerminated(mode !== "none");
          try {
            localStorage.setItem("anfeta_hide_terminated_mode", mode);
            localStorage.setItem("anfeta_hide_terminated", mode !== "none" ? "1" : "0");
          } catch {}
        }}
        onToggleHideTerminated={() => {
          const next = hideTerminatedMode === "none" ? "finished" : hideTerminatedMode === "finished" ? "all" : "none";
          setHideTerminatedMode(next);
          setHideTerminated(next !== "none");
          try {
            localStorage.setItem("anfeta_hide_terminated_mode", next);
            localStorage.setItem("anfeta_hide_terminated", next !== "none" ? "1" : "0");
          } catch {}
        }}
        billingFilter={billingFilter}
        onChangeBillingFilter={(b) => setBillingFilter(b)}
        paymentFilter={paymentFilter}
        onChangePaymentFilter={(p) => setPaymentFilter(p)}
        onSyncNotion={handleRefreshIndex}
        isSyncingNotion={isSyncingNotion}
        onOpenResponseCleanup={() => setIsResponseCleanupOpen(true)}
        onSyncDropbox={handleSyncDropbox}
        isSyncingDropbox={isSyncingDropbox}
        onOpenHelp={() => setIsHelpOpen(true)}
        selectedTag={selectedTag}
        onChangeTag={handleTagChange}
        customTag={customTag}
        onChangeCustomTag={handleCustomTagChange}
        textScale={textScale}
        onChangeTextScale={handleTextScaleChange}
        viewZoom={viewZoom}
        onChangeViewZoom={handleChangeViewZoom}
        visibleCols={visibleCols}
        onToggleCol={handleToggleCol}
        onMaximizeNameCol={handleMaximizeNameCol}
        onResetCols={handleResetCols}
        isPendientesOpen={isPendientesOpen}
        onTogglePendientes={() => setIsPendientesOpen(!isPendientesOpen)}
        pendingCount={pendingTasks.filter((t) => !t.isCompleted).length}
        reviewAlertCount={pendingTasks.filter((t) => !t.isCompleted && !t.isAttended && !t.isArchived && (isReviewOrSentPending(t) || (t.assignedTo && normalizePerson(t.assignedTo) === normalizePerson(currentUser || "") && t.assignedBy && normalizePerson(t.assignedBy) !== normalizePerson(currentUser || "")))).length}
        isFiltersOpen={isFiltersOpen}
        onToggleFilters={() => setIsFiltersOpen(!isFiltersOpen)}
        isDetailsOpen={isDetailsOpen}
        onToggleDetails={() => setIsDetailsOpen(!isDetailsOpen)}
        hasNotionToken={hasNotionToken}
        hasDropboxToken={hasDropboxToken}
        onOpenSettings={onOpenSettings}
        onOpenDropboxConnect={() => setIsDropboxConnectOpen(true)}
        notification={appNotification}
        onDismissNotification={() => setAppNotification(null)}
      />
        </div>
      )}

      {lastSearchTerm(deferredQuery)&&<p className="px-3 py-1 text-[11px] text-cyan-300" role="status">Resaltado: coincidencias del último término «{lastSearchTerm(deferredQuery)}». Las terminadas siguen visibles; el orden conserva las agrupaciones y las activas primero.</p>}
      {/* 4. Contenedor de 4 Columnas Dinámicas */}
      <div className="flex-1 flex overflow-hidden p-2 gap-2">
        {/* Col 0: PENDIENTES (260px) */}
        {isPendientesOpen && (
          <PendientesColumn
            onClose={()=>setIsPendientesOpen(false)}
            pendingTasks={pendingTasks}
            currentUser={currentUser}
            onToggleTask={onTogglePendingTask}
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
            onDeleteTask={onDeletePendingTask}
            onDeleteAllTasks={onDeleteAllPendingTasks}
            onReorderTasks={onReorderPendingTasks}
            onSelectTaskQuery={(q) => handleQueryChange(q)}
            onOpenTask={(task) => {
              const pageId = pendingActivityPageId(task);
              if (pageId) {
                onShowResults?.();
                window.dispatchEvent(new CustomEvent('anfeta_open_activity', {detail:{pageId}}));
              } else if (isReviewOrSentPending(task)) {
                setStatusError('Este pendiente no tiene un enlace válido a su actividad. Edita el pendiente y agrega su enlace de Notion para abrir la página exacta.');
              } else {
                handleQueryChange(task.query || task.title);
              }
            }}
            onDuplicateTask={(task) => {
              onAddPendingTask({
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
        )}

        {/* Col 1: FILTROS Y ACCESOS RÁPIDOS (225px) */}
        {!isSimpleSearchView && isFiltersOpen && (
          renderQuickFilters()
        )}

        {/* Col 2: RESULTADOS (Central) */}
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Bloque de Búsqueda movido dentro de la columna central de Resultados */}
          <div className="shrink-0 min-w-0 border-b border-slate-800/80">
            {isSimpleSearchView ? (
              <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-[#0A0E17] border-b border-[#1E2836]/60 text-[11px]">
                <span className="text-[10px] font-mono text-slate-400 mr-1">Buscar en:</span>
                {[
                  { id: "Todo", label: "Todo" },
                  { id: "Notion", label: "Notion" },
                  { id: "Dropbox", label: "Dropbox" },
                  { id: "Revisiones", label: "Revisiones" },
                  { id: "BDzU", label: "BDzU" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectScope(opt.id)}
                    className={`px-2.5 py-1 rounded border font-medium transition-colors cursor-pointer ${
                      selectedScope === opt.id
                        ? "bg-[#0284C7] border-[#38BDF8] text-white font-semibold"
                        : "bg-[#141B26] border-[#26354A] text-slate-300 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : (
              <>
                <ScopePillsRow
                  selectedScope={selectedScope}
                  onSelectScope={handleSelectScope}
                  filterFavorites={filterFavorites}
                  onToggleFavorites={() => setFilterFavorites(!filterFavorites)}
                  onOpenSettings={onOpenSettings}
                  textScale={textScale}
                  dominantScope={query.trim() && deferredQuery === query ? computeDominantLocation(filteredItems) : null}
                />
                <SearchTabsRow
                  tabs={tabs}
                  activeTabId={activeTabId}
                  onSelectTab={handleSelectTab}
                  onMarkPending={(id, pending, minutes) =>
                    setTabs(previous => {
                      const updated = previous.map(tab =>
                        tab.id === id
                          ? { ...tab, pending, unseen: pending && tab.id !== activeTabId, remindAt: pending && minutes ? Date.now() + minutes * 60000 : undefined }
                          : tab
                      );
                      if (!pending) return updated;
                      const target = updated.find(t => t.id === id);
                      if (!target || !target.canClose) return updated;
                      const permanent = updated.filter(t => !t.canClose && t.id !== id);
                      const rest = updated.filter(t => t.canClose && t.id !== id);
                      return [...permanent, target, ...rest];
                    })
                  }
                  onUpdateTabNote={(id, note) =>
                    setTabs(previous =>
                      previous.map(tab =>
                        tab.id === id ? { ...tab, note: note.trim() ? note.trim().slice(0, 300) : undefined } : tab
                      )
                    )
                  }
                  onCloseTab={handleCloseTab}
                  onCloseOtherTabs={handleCloseOtherTabs}
                  onReorderTabs={handleReorderTabs}
                  onNewTab={handleNewTab}
                  shortcutMode={shortcuts.mode}
                  shortcutBindings={shortcuts.effectiveBindings}
                  onRestorePrevious={
                    hasLegacyTabs
                      ? () => {
                          try {
                            const legacy = parseSearchTabs(localStorage.getItem('anfeta_search_tabs_v1:' + normalizePerson(currentUser)));
                            if (legacy) setTabs(current => recoverSearchTabs(current, legacy));
                          } catch {
                            setStatusError('No se pudo leer el respaldo de búsquedas.');
                          }
                        }
                      : undefined
                  }
                  textScale={textScale}
                  currentUser={currentUser}
                  onTriggerAutomation={onTriggerAutomation}
                  onOpenAnnouncements={onOpenAnnouncements}
                />
              </>
            )}
            <SearchInputBar
              shortcutControl={<SearchShortcutSettings mode={shortcuts.mode} onChange={shortcuts.setMode} bindings={shortcuts.bindings} onChangeBindings={shortcuts.setBindings} />}
              currentUser={currentUser}
              onSubmitSearch={() => setSettledQuery(query)}
              query={query}
              onChangeQuery={handleQueryChange}
              searchOptions={searchOptions}
              onToggleSearchOption={handleToggleSearchOption}
              searchIndex={items}
              filteredItems={deferredQuery===query?filteredItems:[]}
              activeCriteria={activeCriteria}
              onRemoveCriterion={handleRemoveCriterion}
              onSelectSuggestion={handleSelectSuggestion}
              onExcludeSuggestion={handleExcludeSuggestion}
              onSaveToPending={() => {
                setIsPendientesOpen(true);
                setIsNewTaskModalOpen(true);
              }}
              onOpenTemplates={() => setIsTemplatesModalOpen(true)}
              onRefreshIndex={handleRefreshIndex}
              isSyncingNotion={isSyncingNotion}
              onOpenHelp={() => setIsHelpOpen(true)}
              onSelectThemeBg={handleSelectThemeBg}
              onSelectSavedView={(v) => {
                setSelectedScope(v);
                focusSearch();
              }}
              textScale={textScale}
              onToggleCalendarView={onToggleCalendarView}
              isCalendarActive={isCalendarActive}
              onOpenStandaloneCalendar={onOpenStandaloneCalendar}
              onToggleMessagesView={onToggleMessagesView}
              isMessagesActive={isMessagesActive}
              messagesCount={messagesCount}
              onToggleRemindersView={onToggleRemindersView}
              isRemindersActive={isRemindersActive}
              remindersCount={remindersCount}
              onOpenWhatsappGroups={() => setShowWhatsappModal(true)}
              onOpenResponseCleanup={() => setIsResponseCleanupOpen(true)}
              isContentScope={selectedScope === "Contenido"}
              onToggleContentScope={() => {
                setSelectedScope((prev) => (prev === "Contenido" ? "Todo" : "Contenido"));
                focusSearch();
              }}
            />
          </div>
          {!isSimpleSearchView && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-2 py-1 bg-[#0B0F15]">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <PersistentSearchAccess
                onSearch={openPersonSearch}
                currentUser={currentUser}
                selectedScope={selectedScope}
                onSelectScope={handleSelectScope}
                dominantScope={query.trim() && deferredQuery === query ? computeDominantLocation(filteredItems) : null}
              />
              {query.includes("folder:") && (
                <div className="flex items-center gap-1.5 text-xs bg-[#161F2C] border border-[#223848] px-2 py-0.5 rounded text-amber-300">
                  <FolderOpen className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span className="font-mono text-[11px] truncate max-w-[280px]">
                    {query.match(/folder:(?:"([^"]+)"|(\S+))/)?.[1] || query.match(/folder:(?:"([^"]+)"|(\S+))/)?.[2] || "Carpeta"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      // Subir de nivel o quitar filtro de carpeta
                      const cleanQ = query.replace(/folder:(?:"[^"]+"|"[^"]*|\S+)/g, "").trim();
                      handleQueryChange(cleanQ);
                    }}
                    className="ml-1 text-[10px] text-sky-400 hover:text-sky-200 flex items-center gap-0.5 underline cursor-pointer"
                    title="Subir de nivel / Salir de la carpeta"
                  >
                    <ArrowUpLeft className="w-3 h-3" />
                    <span>Subir nivel</span>
                  </button>
                </div>
              )}
              {selectedIds.size > 1 && (
                <button
                  type="button"
                  onClick={() => setIsBatchRenameOpen(true)}
                  className="rounded border border-sky-800 bg-sky-950/40 text-sky-300 px-2 py-1 text-xs hover:bg-sky-900/60 transition-colors font-medium cursor-pointer"
                  title="Renombrar en lote todos los elementos seleccionados"
                >
                  ✎ Renombrar masivo ({selectedIds.size})
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-start sm:justify-end gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setIsResponseCleanupOpen(true)}
                className="rounded border border-indigo-800/60 bg-indigo-950/40 text-indigo-300 px-2 py-1 text-xs hover:bg-indigo-900/60 transition-colors font-medium cursor-pointer flex items-center gap-1.5"
                title="Escanear y previsualizar páginas [RESPUESTA] para archivarlas en Notion"
              >
                <span>🧹</span>
                <span>Limpiar [RESPUESTA]</span>
              </button>
              <NotionConnectionCheck/>
              <button
                type="button"
                onClick={() => void triggerIncrementalContentSync(true)}
                disabled={isContentSyncing}
                className="rounded border border-sky-800/60 bg-sky-950/40 text-sky-300 px-2 py-1 text-xs hover:bg-sky-900/60 transition-colors font-medium cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                title="Escanear y sincronizar únicamente páginas con cambios recientes en Notion sin recargar todo el índice"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${isContentSyncing ? 'animate-spin' : ''}`} />
                <span>Sincronizar cambios</span>
              </button>
              {contentSyncStatus !== 'idle' && (
                <span
                  role="status"
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-all ${
                    contentSyncStatus === 'scanning' || contentSyncStatus === 'syncing'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse'
                      : contentSyncStatus === 'synced'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  {contentSyncStatus === 'scanning' || contentSyncStatus === 'syncing' ? (
                    <RefreshCw className="h-3 w-3 animate-spin text-amber-400" />
                  ) : contentSyncStatus === 'synced' ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="h-3 w-3 text-rose-400" />
                  )}
                  <span>{contentSyncMessage}</span>
                </span>
              )}
              <ExportResults rows={filteredItems}/>
            </div>
          </div>
          )}
            {selectedScope === "Contenido" && (
              <div className="mx-2 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-800/60 bg-[#0B1E33]/70 px-3 py-2 text-xs text-cyan-200">
                <div className="flex items-center gap-2 flex-wrap">
                  <FileText className="h-4 w-4 text-cyan-400 shrink-0" />
                  <span>
                    {deferredQuery.trim()
                      ? `Búsqueda en cuerpo interno: buscando "${deferredQuery}" en notas, descripciones y texto indexado.`
                      : "Mostrando páginas y archivos que tienen texto indexado."}
                  </span>
                  {contentSyncStatus !== 'idle' ? (
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-all ${
                        contentSyncStatus === 'scanning' || contentSyncStatus === 'syncing'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse'
                          : contentSyncStatus === 'synced'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {contentSyncStatus === 'scanning' || contentSyncStatus === 'syncing' ? (
                        <RefreshCw className="h-3 w-3 animate-spin text-amber-400" />
                      ) : contentSyncStatus === 'synced' ? (
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="h-3 w-3 text-rose-400" />
                      )}
                      <span>{contentSyncMessage}</span>
                    </span>
                  ) : lastContentSyncDisplay ? (
                    <span className="text-[11px] text-cyan-400/80 font-mono">
                      ✓ Al día ({lastContentSyncDisplay})
                    </span>
                  ) : null}
                  {liveContentQuery && contentLookup?.key === liveContentKey && !contentSyncMessage && (
                    <span role="status" className="text-slate-300">{contentLookup.message}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void triggerIncrementalContentSync(true)}
                    disabled={isContentSyncing}
                    className="flex items-center gap-1.5 rounded border border-cyan-500/70 bg-cyan-900/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-700 transition cursor-pointer disabled:opacity-50 shadow-sm"
                    title="Escanear Notion en busca de cambios recientes y actualizar la lista de resultados"
                  >
                    <RefreshCw className={`h-3 w-3 text-cyan-200 ${isContentSyncing ? 'animate-spin' : ''}`} />
                    <span>↻ Sincronizar cambios recientes</span>
                  </button>
                  {deferredQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScope("Notion");
                        focusSearch();
                      }}
                      className="rounded border border-cyan-600 bg-cyan-900/60 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-cyan-800 transition cursor-pointer"
                      title="Buscar este término en todo el catálogo de Notion por título, dominio y tags"
                    >
                      Buscar &quot;{deferredQuery}&quot; por título en Notion →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedScope("Todo");
                      focusSearch();
                    }}
                    className="text-[11px] text-cyan-300 underline hover:text-cyan-100 cursor-pointer"
                  >
                    Ver Todo
                  </button>
                </div>
              </div>
            )}
            {items.length > 0 && filteredItems.length === 0 && (
              <div role="status" className="m-2 rounded border border-amber-900 bg-amber-950/30 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {selectedScope === "Contenido"
                    ? deferredQuery.trim()
                      ? `No se encontraron resultados con "${deferredQuery}" dentro del contenido interno o notas indexadas. Si la actividad aún no descarga sus bloques de Notion, búscala por título:`
                      : "No hay actividades con contenido interno indexado que coincidan con la persona y los filtros actuales."
                    : `Hay ${items.length} registros cargados, pero ninguno coincide con la persona ${resultPerson === "__all__" ? "Todas las personas" : normalizePerson(resultPerson)} y los filtros actuales.`}
                </span>
                <div className="flex items-center gap-2">
                  {selectedScope !== "Contenido" && deferredQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScope("Contenido");
                        focusSearch();
                      }}
                      className="flex items-center gap-1.5 rounded border border-cyan-600 bg-cyan-950/80 px-3 py-1 text-xs font-bold text-cyan-200 hover:bg-cyan-900 transition cursor-pointer shadow-md"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                      <span>¿Buscar en contenido y notas? →</span>
                    </button>
                  )}
                  {selectedScope === "Contenido" && deferredQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedScope("Notion");
                        focusSearch();
                      }}
                      className="rounded border border-amber-700 bg-amber-900/60 px-2.5 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-800 transition cursor-pointer"
                    >
                      Buscar &quot;{deferredQuery}&quot; por título en Notion →
                    </button>
                  )}
                  <button
                    type="button"
                    className="underline cursor-pointer"
                    onClick={() => {
                      setSelectedScope('Todo');
                      setResultPerson('__all__');
                      setStatusFilter('all');
                      setClassification('all');
                      setFilterFavorites(false);
                      setFilterToday(false);
                      setSelectedMonth('Todos');
                      setExcludedYears([]);
                      setActiveCriteria([]);
                      focusSearch();
                    }}
                  >
                    Limpiar filtros
                  </button>
                </div>
              </div>
            )}
<ResultsVirtualTable
          headerActions={
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              <CompactSearchAccess isOpen={isFiltersOpen} onOpenFilters={() => setIsFiltersOpen((prev) => !prev)} />
              <div
                className="flex flex-wrap items-center gap-1 min-w-0 rounded-md border border-[#1E2A38] bg-[#0D131E] px-1.5 py-0.5"
                role="group"
                aria-label="Agrupación rápida"
              >
                <span className="text-[9.5px] font-mono text-cyan-300/80 pr-0.5 hidden lg:inline">Agrupar:</span>
                {([
                  { value: "none", label: "Sin agrupar" },
                  { value: "domain", label: "Dominio / Persona" },
                  { value: "project_type", label: "Tipo / área" },
                  { value: "person", label: "Responsable" },
                  { value: "status", label: "Estado" },
                  { value: "month", label: "Mes" },
                  { value: "database", label: "Base" },
                  { value: "completed", label: "Terminados" },
                ] as const).map((opt) => {
                  const active = opt.value === "none" ? !groupBy || groupBy === "none" : groupBy === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleGroupByChange(opt.value)}
                      className={`px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? "bg-cyan-950/90 text-cyan-200 border-cyan-500/80 shadow-xs"
                          : "bg-[#141B26] text-slate-300 border-[#26354A] hover:text-white hover:bg-[#1A2536] hover:border-[#38BDF8]/50"
                      }`}
                      title={`Agrupar resultados por ${opt.label} (sincronizado con Agrupar arriba)`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <div
                className="flex flex-wrap items-center gap-1 rounded-md border border-[#1E2A38] bg-[#0D131E] px-1.5 py-0.5"
                role="group"
                aria-label="Filtro de terminados y no terminados"
              >
                <span className="text-[9.5px] font-mono text-slate-400 pr-0.5 hidden lg:inline">Mostrar:</span>
                {(() => {
                  const isCompletedOnly = statusFilter === "completed";
                  const isActiveOnly =
                    !isCompletedOnly && (hideTerminatedMode === "all" || (hideTerminatedMode === "none" && hideTerminated));
                  const isAllTerm = !isCompletedOnly && !isActiveOnly;
                  return (
                    <>
                      <button
                        type="button"
                        aria-pressed={isAllTerm}
                        onClick={() => {
                          setStatusFilter("all");
                          setHideTerminated(false);
                          setHideTerminatedMode("none");
                        }}
                        className={`px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isAllTerm
                            ? "bg-slate-800 text-white border-slate-500"
                            : "bg-[#141B26] text-slate-400 border-[#26354A] hover:text-white"
                        }`}
                        title="Mostrar actividades terminadas y no terminadas"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        aria-pressed={isActiveOnly}
                        onClick={() => {
                          setStatusFilter("all");
                          setHideTerminated(true);
                          setHideTerminatedMode("all");
                        }}
                        className={`px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isActiveOnly
                            ? "bg-emerald-950/90 text-emerald-200 border-emerald-500/80"
                            : "bg-[#141B26] text-slate-300 border-[#26354A] hover:text-white hover:border-emerald-500/50"
                        }`}
                        title="Mostrar solo actividades no terminadas (pendientes/activas)"
                      >
                        No terminados
                      </button>
                      <button
                        type="button"
                        aria-pressed={isCompletedOnly}
                        onClick={() => {
                          setHideTerminated(false);
                          setHideTerminatedMode("none");
                          setStatusFilter("completed");
                        }}
                        className={`px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isCompletedOnly
                            ? "bg-violet-950/90 text-violet-200 border-violet-500/80"
                            : "bg-[#141B26] text-slate-300 border-[#26354A] hover:text-white hover:border-violet-500/50"
                        }`}
                        title="Mostrar solo actividades terminadas"
                      >
                        Terminados
                      </button>
                    </>
                  );
                })()}
              </div>
              <span className="h-4 w-px bg-[#26354A] hidden sm:inline-block" aria-hidden="true" />
              <div
                ref={excludeYearsRef}
                className="relative"
              >
                <button
                  type="button"
                  aria-expanded={excludeYearsOpen}
                  aria-haspopup="menu"
                  onClick={() => setExcludeYearsOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    excludedYears.length > 0
                      ? "bg-rose-950/90 text-rose-200 border-rose-500/80"
                      : "bg-[#141B26] text-slate-300 border-[#26354A] hover:text-white hover:border-rose-500/50"
                  }`}
                  title="Ocultar resultados de años específicos (ej. 2027)"
                >
                  <span>
                    {excludedYears.length > 0
                      ? `🚫 Sin ${excludedYears.join(", ")}`
                      : "Excluir años"}
                  </span>
                  <span className="text-[9px] opacity-75">{excludeYearsOpen ? "▲" : "▾"}</span>
                </button>
                {excludeYearsOpen && (
                  <div
                    role="menu"
                    aria-label="Excluir años"
                    className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-50 min-w-[185px] max-w-[90vw] rounded-lg border border-[#26354A] bg-[#0B121B] p-2 shadow-xl space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#1E2A38] text-[10px]">
                      <span className="font-semibold text-slate-300">Ocultar años</span>
                      {excludedYears.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExcludedYears([])}
                          className="text-rose-300 hover:text-rose-200 cursor-pointer font-mono"
                        >
                          Limpiar
                        </button>
                      )}
                    </div>
                    <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                      {Array.from(
                        new Set<number>([
                          2027,
                          2026,
                          ...excludedYears,
                          ...items.map((it) => resultYear(it)).filter((y) => y >= 2020 && y <= 2039),
                        ])
                      )
                        .sort((a, b) => b - a)
                        .map((yr) => {
                          const isExcluded = excludedYears.includes(yr);
                          return (
                            <label
                              key={yr}
                              className={`flex items-center justify-between gap-2 px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                                isExcluded
                                  ? "bg-rose-950/70 text-rose-200 border border-rose-500/50"
                                  : "text-slate-300 hover:bg-[#141B26] border border-transparent"
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={isExcluded}
                                  onChange={() =>
                                    setExcludedYears((prev) =>
                                      prev.includes(yr)
                                        ? prev.filter((y) => y !== yr)
                                        : [...prev, yr].sort((a, b) => a - b)
                                    )
                                  }
                                  className="accent-rose-500 cursor-pointer"
                                />
                                <span className={isExcluded ? "line-through decoration-rose-300/80" : ""}>
                                  {yr}
                                </span>
                              </span>
                              {isExcluded && <span className="text-[9px] text-rose-300">Oculto</span>}
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
              </div>
            </div>
          }
          currentUser={currentUser}
          resultSort={resultSort}
          onChangeResultSort={setResultSort}
          items={pagedItems}
          currentPage={currentPage}
          totalFilteredCount={filteredItems.length}
          onNextPage={() => {
            const totalPages = Math.ceil(filteredItems.length / pageSize);
            if (currentPage < totalPages) setCurrentPage(p => p + 1);
          }}
          selectedId={selectedItem?.id || null}
          selectedIds={selectedIds}
          searchQuery={deferredQuery}
          searchOptions={searchOptions}
          favorites={favorites}
          selectedScope={selectedScope}
          onSelect={handleSelectRow}
          onToggleCheck={handleToggleCheck}
          onToggleBookmark={handleToggleBookmark}
          onDelete={handleDeleteItem}
          onArchive={handleArchiveItem}
          onOpenDetailModal={(item) => {
            if (isNotionItem(item)) {
              openDirectNotionPreview(item, true);
            } else {
              handleOpenItem(item);
            }
          }}
          onDoubleClick={(item) => {
            if (isNotionItem(item)) {
              openDirectNotionPreview(item, true);
            } else {
              handleOpenItem(item);
            }
          }}
          onOpenExternal={handleOpenItem}
          onOpenLocation={handleOpenLocation}
          onCopyName={handleCopyName}
          onCopyPath={handleCopyPath}
          onCopyLink={handleCopyLink}
          onCopyDomain={handleCopyDomain}
          onCopyDomainType={handleCopyDomainType}
          onCopyContent={handleCopyContent}
          onOpenDomain={(dom) => {
            if (dom) window.open(`https://${dom}`, "_blank");
          }}
          onRename={handleRenamePrompt}
          onDuplicate={handleDuplicatePrompt}
          onCreateFolder={handleCreateFolderPrompt}
          onUpdateStatus={handleUpdateStatus}
          onActivityAction={handleActivityActionSelect}
          onToggleSelectAll={handleToggleSelectAll}
          onClearSelection={handleClearSelection}
          onOpenSelected={handleOpenSelectedItems}
          onDeleteSelected={handleDeleteSelected}
          onOpenUploadDropbox={handleOpenDropboxUpload}
          onDropFiles={handleDropFiles}
          visibleCols={visibleCols}
          onToggleCol={handleToggleCol}
          onMaximizeNameCol={handleMaximizeNameCol}
          onResetCols={handleResetCols}
          showPath={visibleCols.path}
          statusFilter={statusFilter} onStatusFilterChange={value=>{setStatusFilter(value);focusSearch();}}
          onUnderstood={handleUnderstoodRow}
          showStatus={visibleCols.status}
          showScheduledDate={visibleCols.scheduledDate}
          showModifiedDate={visibleCols.modifiedDate}
          viewZoom={viewZoom}
          onChangeViewZoom={handleChangeViewZoom}
          textScale={textScale}
          groupBy={groupBy}
        />
        {showSelectionNotice && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex justify-center">
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2.5 rounded-xl border border-[#38BDF8]/60 bg-[#0B1726]/95 px-3.5 py-2 text-xs text-slate-100 shadow-2xl shadow-cyan-950/60 backdrop-blur-md"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
              <div className="min-w-0 flex flex-col">
                <span className="font-semibold text-cyan-100 truncate max-w-[420px]">
                  {quickOpenSummary.headline}
                </span>
                {(activeBulkOpenWarning || quickOpenSummary.cappedWarning) && (
                  <span className="text-[10.5px] text-amber-300">
                    {activeBulkOpenWarning || quickOpenSummary.cappedWarning}
                  </span>
                )}
              </div>
              {quickOpenSummary.launchUrls.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedItemsList.find((it): it is SearchResultRow => Boolean(it) && isNotionItem(it)) || selectedItem || selectedItemsList[0];
                      if (target) openDirectNotionPreview(target, true);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] px-3 py-1 font-semibold text-white shadow-sm transition-colors cursor-pointer"
                    title="1ra opción: vista previa directa desde Notion dentro de ANFETA"
                  >
                    <Eye className="h-3 w-3" />
                    <span>Vista previa Notion</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenSelectedItems}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-600 bg-[#152232] hover:bg-[#1E2E42] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                    title="2da opción (respaldo): abrir enlace externo en Notion"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Respaldo: {quickOpenSummary.buttonLabel}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenSelectedItems}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] px-3 py-1 font-semibold text-white shadow-sm transition-colors cursor-pointer"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{quickOpenSummary.buttonLabel}</span>
                </button>
              )}
              {selectedIds.size === 1 && selectedItem && (!isDetailsOpen || showPersonalAgenda) && (
                <button
                  type="button"
                  onClick={() => {
                    setIsDetailsOpen(true);
                    setShowPersonalAgenda(false);
                  }}
                  className="inline-flex shrink-0 items-center rounded-lg border border-slate-600 bg-[#152232] hover:bg-[#1E2E42] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors cursor-pointer"
                >
                  Ver detalles
                </button>
              )}
              <button
                type="button"
                onClick={handleClearSelection}
                className="shrink-0 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
                title="Deseleccionar todos"
              >
                Limpiar
              </button>
              <button
                type="button"
                onClick={() => setDismissedSelectionKey(selectionKey)}
                aria-label="Cerrar aviso rápido"
                title="Ocultar aviso"
                className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        </div>

        {activityAction&&<SearchActivityActions item={activityAction.item} currentUser={currentUser} mode={activityAction.mode} position={activityAction.position} onClose={()=>setActivityAction(null)} onSaved={()=>setStatusError('')}/>}
        {/* Col 4: DETALLES (320px) */}
        {isDetailsOpen && (
          <div className="shrink-0 h-full flex flex-col"><div className="flex gap-2 border-b border-slate-800 bg-[#0F141C] p-2 text-xs"><button type="button" aria-pressed={showPersonalAgenda||!(pinnedDetail||selectedItem)} className="text-cyan-300" onClick={()=>setShowPersonalAgenda(true)}>Calendario individual</button><button type="button" disabled={!(pinnedDetail||selectedItem)} aria-pressed={!showPersonalAgenda&&!!(pinnedDetail||selectedItem)} className="text-slate-300 disabled:opacity-40" onClick={()=>setShowPersonalAgenda(false)}>Detalles</button><button type="button" aria-label="Cerrar detalles y calendario individual" title="Cerrar panel" className="ml-auto rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-white" onClick={()=>setIsDetailsOpen(false)}>✕</button></div><div className="flex-1 min-h-0">
          <DetailsPane
            emptyContent={<PersonalAgendaPane active={isActive} currentUser={currentUser} onOpenCalendar={onToggleCalendarView}/>}
            item={showPersonalAgenda?null:(pinnedDetail||selectedItem)}
            currentUser={currentUser}
            isPinned={!!pinnedDetail}
            onTogglePin={()=>setPinnedDetail(old=>old?null:selectedItem)}
            onOpen={handleOpenItem}
            onOpenDetailModal={(item) => openDirectNotionPreview(item, true)}
            onOpenLocation={handleOpenLocation}
            onSearchDomain={(domain) => handleQueryChange(domain)}
            onOpenUploadDropbox={handleOpenDropboxUpload}
            onOpenGlobalPaste={() => triggerGlobalPaste(null)}
            onRename={handleRenamePrompt}
            onDelete={handleDeleteItem}
            textScale={textScale}
            searchQuery={deferredQuery}
          />
          </div></div>
        )}
      </div>

      {/* 5. Barra Inferior Global */}
      <SearchBottomBar
        currentPage={currentPage}
        pageSize={pageSize}
        onChangePageSize={setPageSize}
        totalItems={filteredItems.length}
        onPageChange={setCurrentPage}
        statusText={`Índice: ${items.length} · Notion: ${filterByNotionBase(items as any, 'Notion').length} · Visibles: ${filteredItems.length}`} 
        selectedItem={selectedItem}
        selectedCount={selectedIds.size}
        onBatchRenameSelected={() => setIsBatchRenameOpen(true)}
        onOpenSelected={handleOpenSelectedItems}
        onDeleteSelected={handleDeleteSelected}
        onOpenItem={handleOpenItem}
        onOpenLocation={handleOpenLocation}
        onCopyName={(it) => {
          navigator.clipboard.writeText(it.name);
          playCopyChime();
        }}
        onCopyContent={(it) => {
          navigator.clipboard.writeText(it.contentSnippet || it.name);
          playCopyChime();
        }}
        onOpenUploadDropbox={() => handleOpenDropboxUpload()}
        onOpenGlobalPaste={() => triggerGlobalPaste(null)}
        textScale={textScale}
      />

      {/* Grabador flotante persistente entre módulos */}
      <ScreenRecorder onOpenDetailed={()=>void triggerGlobalPaste(null)} disabled={isGlobalPasteOpen||isDropboxModalOpen} onReady={async (file,target,options)=>{onShowResults?.();setRecordingOptions(options||{});setRecordingDestination(target?{id:target.id,externalId:target.id,name:target.title,source:'Notion',type:'PAGE'} as SearchResultRow:null);setRecordingUpload(true);setGlobalFiles([file]);setGlobalPasteText('');setGlobalPasteImage(null);setIsGlobalPasteOpen(true);return true;}}/>

      {/* Modal Editor para Nuevo/Editar Pendiente */}
      <QuickPendingCapture active={isActive} onSave={onAddPendingTask}/>
      <PendingTaskModal
        isOpen={isNewTaskModalOpen}
        onClose={() => {
          setIsNewTaskModalOpen(false);
          setEditingTask(null);
          setPrefilledTaskTitle("");
        }}
        taskToEdit={editingTask}
        initialQuery={query}
        initialTitle={prefilledTaskTitle}
        currentUser={currentUser}
        onSave={(taskData, editId) => {
          if (editId && onEditPendingTask) {
            onEditPendingTask(editId, taskData);
          } else {
            onAddPendingTask(taskData);
          }
          setEditingTask(null);
          setPrefilledTaskTitle("");
        }}
      />

      {/* Modal de Plantillas Rápidas Notion */}
      <NotionTemplatesModal
        isOpen={isTemplatesModalOpen}
        onClose={() => setIsTemplatesModalOpen(false)}
        onApplyTemplate={(tplTitle) => handleQueryChange(tplTitle)}
        onActivitiesCreated={(created) => {
          const newRows: SearchResultRow[] = created.map((act, idx) => ({
            id: act.pageId || `tpl-new-${Date.now()}-${idx}`,
            name: act.title,
            path: act.title,
            folder: "Revisiones",
            extension: "",
            sizeBytes: 0,
            modifiedLocalDate: new Date().toISOString().slice(0, 10),
            serverModified: new Date().toISOString(),
            source: "Notion",
            sourceName: "Revisiones",
            type: "Notion",
            scheduledDate: act.start ? act.start.slice(0, 10) : "",
            assignedPerson: act.person,
            statusLabel: act.status || "rtuzREVISION",
            domainChip: act.domain,
            url: act.pageUrl,
          }));
          setItems((prev) => [...newRows, ...prev]);
          if (newRows.length > 0) {
            setSelectedItem(newRows[0]);
            playCheckChime();
            sendWindowsNotification(
              "Actividad Duplicada en Notion",
              `Estructura duplicada sin contenido: ${newRows[0].name}`
            );
          }
        }}
      />

      {/* Modal Subir a Dropbox */}
      <DropboxUploadModal
        isOpen={isDropboxModalOpen}
        onClose={() => setIsDropboxModalOpen(false)}
        currentUser={currentUser}
        defaultDomain={detectUpload([selectedItem?.name,dropboxTargetDir,query].filter(Boolean).join(' ')).domain}
        defaultTargetDir={dropboxTargetDir}
        onUploadSuccess={(newRow) => {
          setItems((prev) => [newRow, ...prev]);
          setSelectedItem(newRow);
        }}
      />

      {/* Modal Pegar Texto / Captura Global (Ctrl+V) */}
      <DiagnosticMessage owner={currentUser} source="Buscador · acción" message={statusError} level="error"/>
      {draggingFiles && <div className="pointer-events-none fixed inset-4 z-[100] flex items-center justify-center rounded-2xl border-2 border-dashed border-cyan-300 bg-slate-950/80 text-xl text-cyan-200">📥 Soltar archivo aquí para Pegado Global ANFETA (Dropbox / Notion)</div>}
      <GlobalPasteModal
        isOpen={isGlobalPasteOpen}
        onClose={() => {
          setIsGlobalPasteOpen(false);
          setGlobalPasteImage(null);
          setGlobalFiles([]);
          setRecordingUpload(false);
          setRecordingDestination(null);
        }}
        currentUser={currentUser}
        initialFiles={globalFiles}
        initialDestination={recordingUpload?'both':undefined}
        initialDomain={recordingUpload?recordingOptions.domain:undefined}
        initialPerson={recordingUpload?recordingOptions.person:undefined}
        initialAction={recordingUpload&&recordingOptions.attach?'attach':undefined}
        initialAddToPending={recordingUpload ? recordingOptions.addToPending !== false : false}
        initialText={globalPasteText}
        initialImage={globalPasteImage}
        attachmentOnly={recordingUpload&&!!recordingDestination}
        suggestedTarget={recordingUpload?recordingDestination:selectedItem}
        onSuccess={(newRow) => {
          setItems((prev) => [newRow, ...prev]);
          setSelectedItem(newRow);
          if (newRow.source === 'Notion') window.dispatchEvent(new CustomEvent('anfeta_data_refreshed'));
        }}
      />

      {/* Modal de Ayuda Avanzada V2 (ANFETA) */}
      <SearchHelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onInsertCommand={(cmd) => {
          handleQueryChange(query ? `${query} ${cmd}` : cmd);
          setIsHelpOpen(false);
        }}
      />

      {/* Modal Renombrar */}
      <RenameModal
        isOpen={isRenameOpen}
        item={renameTargetItem}
        onClose={() => {
          setIsRenameOpen(false);
          setRenameTargetItem(null);
        }}
        onConfirm={handleRenameConfirm}
      />

      {/* Modal Duplicar */}
      <DuplicateModal
        isOpen={isDuplicateOpen}
        item={duplicateTargetItem}
        onClose={() => {
          setIsDuplicateOpen(false);
          setDuplicateTargetItem(null);
        }}
        onConfirm={handleDuplicateConfirm}
      />

      {/* Modal Crear Carpeta en Dropbox */}
      <CreateFolderModal
        isOpen={isCreateFolderOpen}
        targetDir={createFolderTargetDir}
        onClose={() => setIsCreateFolderOpen(false)}
        onConfirm={handleCreateFolderConfirm}
      />

      {/* Modal Renombrado Masivo */}
      <BatchRenameModal
        isOpen={isBatchRenameOpen}
        selectedItems={items.filter((it) => selectedIds.has(it.id))}
        onClose={() => setIsBatchRenameOpen(false)}
        onConfirm={handleBatchRenameConfirm}
      />

      {/* Modal Conectar Dropbox OAuth */}
      <DropboxConnectModal
        isOpen={isDropboxConnectOpen}
        onClose={() => setIsDropboxConnectOpen(false)}
        onConnected={(info) => {
          setHasDropboxToken(true);
          setAppNotification({
            type: "success",
            text: `✓ Dropbox conectado: ${info.account}`,
          });
        }}
        onDisconnected={() => {
          setHasDropboxToken(false);
          setAppNotification({
            type: "info",
            text: "Dropbox desvinculado",
          });
        }}
      />

      {/* Modal Directorio de Grupos de WhatsApp */}
      {showWhatsappModal && (
        <WhatsappDirectoryModal
          isOpen={showWhatsappModal}
          currentUser={currentUser}
          onClose={() => setShowWhatsappModal(false)}
        />
      )}

      {/* Modal de Limpieza y Escaneo de Páginas [RESPUESTA] */}
      {isResponseCleanupOpen && (
        <ResponsePagesCleanupModal
          isOpen={isResponseCleanupOpen}
          onClose={() => setIsResponseCleanupOpen(false)}
          localItems={items}
          onDeleted={(deletedIds) => {
            rememberDeletedPages(currentUser,deletedIds);
            const removed = new Set(deletedIds);
            setItems((prev) => prev.filter((it) => !removed.has(it.id) && (!it.externalId || !removed.has(it.externalId))));
            setSelectedIds((prev) => {
              const next = new Set(prev);
              for (const id of deletedIds) next.delete(id);
              return next;
            });
            if (selectedItem && (removed.has(selectedItem.id) || (selectedItem.externalId && removed.has(selectedItem.externalId)))) {
              setSelectedItem(null);
            }
            playDeleteChime();
            setDeleteFeedback({
              type: "success",
              message: `✅ Se eliminaron ${deletedIds.length} página(s) de [RESPUESTA] en Notion con éxito.`,
            });
            setTimeout(() => setDeleteFeedback(previous=>previous?.type==='success'?null:previous), 5000);
          }}
        />
      )}

      {/* Modal interactivo de Vista Previa directa desde Notion (1ra opción) */}
      {previewModalItem && (
        <UnifiedActivityModal
          activity={previewModalItem}
          currentUser={currentUser}
          mode="pinned"
          onClose={() => setPreviewModalItem(null)}
          onUpdateActivity={handleUpdatePreviewActivity}
          onChecklistUpdated={(pageId, updates) => {
            setPreviewModalItem((prev) => (prev && prev.pageId === pageId ? { ...prev, ...updates } : prev));
          }}
        />
      )}

      {/* Mensaje de confirmación / error de eliminación (centrado para no tapar FABs abajo a la derecha) */}
      {deleteFeedback && (
        <div
          role={deleteFeedback.type === "error" ? "alert" : "status"}
          className={`fixed bottom-14 left-1/2 -translate-x-1/2 z-[160] w-[min(92vw,720px)] flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-2xl transition-all animate-in fade-in slide-in-from-bottom-2 ${
            deleteFeedback.type === "success"
              ? "bg-[#091E16] border-[#059669] text-[#34D399]"
              : "bg-[#200D11] border-[#E11D48] text-[#FDA4AF]"
          }`}
        >
          <span className="min-w-0 flex-1 break-words">{deleteFeedback.message}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {deleteFeedback.missingIds && deleteFeedback.missingIds.length > 0 && (
              <button
                type="button"
                onClick={() => handleDismissUnverifiedFromList(deleteFeedback.missingIds || [])}
                className="px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/50 text-rose-100 text-[11px] font-semibold transition-colors cursor-pointer"
                title="Si la página ya fue eliminada en Notion o no es accesible, quítala de tu catálogo local"
              >
                Quitar de esta lista
              </button>
            )}
            <button
              type="button"
              onClick={() => setDeleteFeedback(null)}
              aria-label="Cerrar notificación"
              className="p-1 rounded hover:bg-white/10 opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
