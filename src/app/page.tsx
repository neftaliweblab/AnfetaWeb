"use client";
import {activityLinkPageId} from '@/lib/activityDeepLink';
import {NotesPanel} from '@/components/ResultsViewHost/NotesPanel';
import {recordAppLog} from '@/lib/appDiagnostics';
import {applyNotionStates} from '@/lib/applyNotionStates';
import {upsertCalendarActivity,mergeCalendarSnapshot} from "@/lib/calendarUpdates";
import {readCalendarLocalCache,writeCalendarLocalCache} from "@/lib/calendarLocalCache";
import {resolveGlobalViewShortcut,resolveExtensionModuleAction} from "@/lib/viewToggleShortcut";
import {sharedCalendarFetch,calendarReadBoundary} from "@/lib/sharedCalendarFetch";
import {filterDeletedPages,isDeletedPagesEvent,DELETED_PAGES_EVENT} from '@/lib/deletedPages';
import {usePendingTasks} from "@/components/usePendingTasks";
import {DiagnosticMessage} from '@/components/Diagnostics/DiagnosticsLogs';
import {openCalendarWindow} from '@/services/windowsIntegration';
import {indexSyncPolling} from '@/lib/indexSyncPolling';
import {indexAvailability} from '@/lib/indexAvailability';
import {retainSearchResults} from '@/lib/retainSearchResults';
import {loadSearchIndex} from '@/lib/loadSearchIndex';
import {loadCachedIndex,saveCachedIndex} from '@/lib/clientIndexCache';

import {readApiJson} from '@/lib/readApiJson';
import { mexicoDate } from "@/services/calendarPresentation";


import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { TopBar } from "@/components/TopBar";
import { ResultsViewHost } from "@/components/ResultsViewHost/ResultsViewHost";
import { CalendarHost } from "@/components/CalendarHost/CalendarHost";
import { DailyProgressPanel } from "@/components/DailyProgressPanel/DailyProgressPanel";
import { MessagesHost } from "@/components/MessagesHost/MessagesHost";
import { RemindersCalendarHost } from "@/components/RemindersCalendarHost/RemindersCalendarHost";
import { SettingsModal } from "@/components/SettingsModal/SettingsModal";
import { WhatsNewModal } from "@/components/Announcements/WhatsNewModal";
import { PublishAnnouncementModal } from "@/components/Announcements/PublishAnnouncementModal";
import { normalizePerson } from "@/services/identityNormalizer";
import {PersonSelector} from '@/components/LoginModal/PersonSelector';
import { LoginModal } from "@/components/LoginModal/LoginModal";
import { StatusBar } from "@/components/StatusBar";
import {
  ActiveHostView,
  SearchResultRow,
  NotionCalendarActivity,
  PendingTaskItem,
  ActiveProjectItem,
} from "@/types/anfeta";
import { parseAdvancedQuery, evaluateQueryAST, matchesFlexibleOrQuotedQuery } from "@/services/advancedQuery";
import {runCalendarAutomation} from '@/services/runCalendarAutomation';
import {mexicoMinutes} from '@/services/calendarPresentation';
import { CalendarAutomationModal } from "@/components/CalendarHost/CalendarAutomationModal";
import { anfetaSync, AnfetaSyncMessage } from "@/lib/anfetaBroadcastSync";

import {OfflineMutationQueue} from '@/services/offlineQueue';
import {authErrorMessage} from '@/lib/authErrorMessage';
export default function AnfetaApp() {
  const [sharedMode,setSharedMode]=useState(true),[personPickerOpen,setPersonPickerOpen]=useState(false);
  const [isAuthenticated,setIsAuthenticated]=useState(false),[authChecking,setAuthChecking]=useState(true),[authError,setAuthError]=useState('');
  const isAuthRef = useRef(false);
  isAuthRef.current = isAuthenticated;
  const refreshAuthRef = useRef<() => void>(() => {});
  const [debouncedAuthError, setDebouncedAuthError] = useState('');
  useEffect(() => {
    if (!authError) {
      setDebouncedAuthError('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedAuthError(authError);
    }, 2800);
    return () => clearTimeout(timer);
  }, [authError]);

  useEffect(()=>{
    let stopped=false,busy=false,generation=0;
    let controller=new AbortController();
    const changed=()=>{generation++;controller.abort();controller=new AbortController();busy=false;};

    const refresh=async(manualRetry=false, isInitial=false)=>{
      if(stopped||(busy&&!manualRetry)||(!manualRetry&&document.hidden))return;
      busy=true;
      if(manualRetry){
        controller.abort();
        controller=new AbortController();
      }
      const request=++generation;
      for(let attempt=0;attempt<1;attempt++){
        try{
          const response=await fetch('/api/auth',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(28000)])});
          if(stopped||request!==generation)return;
          if([400,401,403].includes(response.status)){
            OfflineMutationQueue.setOwner('');
            setIsAuthenticated(false);
          }
          const data=await readApiJson(response);
          if(stopped||request!==generation)return;
          OfflineMutationQueue.setOwner(data.authenticated?data.ownerId||'':'');
          setIsAuthenticated(data.authenticated===true);
          setSharedMode(data.sharedMode===true);
          if(data.authenticated)setCurrentUser(data.user||'');
          setAuthError('');
          break;
        }catch(error){
          if(stopped||request!==generation)return;
          const msg=authErrorMessage(error);
          const isTransient=/tardó|timeout|network|503|fetch|abort/i.test(msg);
          if(isAuthRef.current&&!manualRetry&&isTransient){
            break;
          }
          setAuthError(msg);
        }
      }
      busy=false;
      if(!stopped)setAuthChecking(false);
    };

    refreshAuthRef.current=()=>{
      setAuthError('');
      if(!isAuthRef.current)setAuthChecking(true);
      void refresh(true);
    };

    void refresh(false,true);
    const timer=setInterval(()=>void refresh(false),120000);
    const onFocus=()=>void refresh(false);
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    window.addEventListener('anfeta_auth_changed',changed);
    return()=>{
      stopped=true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus',onFocus);
      document.removeEventListener('visibilitychange',onFocus);
      window.removeEventListener('anfeta_auth_changed',changed);
    };
  },[]);

  const [activeView, setActiveView] = useState<ActiveHostView>(() => {
    if (typeof window === "undefined") return "results";
    try {
      const urlP = new URLSearchParams(window.location.search);
      if(urlP.get('activity') || urlP.get('pageId')) return 'results';
      const viewParam = urlP.get('view') as ActiveHostView | null;
      if (viewParam && ["results", "calendar", "dailyProgress", "messages", "reminders"].includes(viewParam)) {
        return viewParam;
      }
      const savedView = localStorage.getItem("anfeta_active_view") as ActiveHostView;
      if (savedView && ["results", "calendar", "dailyProgress", "messages", "reminders"].includes(savedView)) {
        return savedView;
      }
    } catch {}
    return "results";
  });

  useEffect(() => {
    const open = () => setActiveView('calendar');
    window.addEventListener('anfeta_open_calendar_from_notice', open);
    return () => window.removeEventListener('anfeta_open_calendar_from_notice', open);
  }, []);

  const [searchQuery, setSearchQuery] = useState("");
  const [calendarPopupBlocked,setCalendarPopupBlocked]=useState(false);
  const [currentUser, setCurrentUser] = useState(() => {
    if (typeof window === "undefined") return "nneft";
    try {
      const auth = localStorage.getItem("anfeta_auth_session");
      if (auth) {
        const parsed = JSON.parse(auth);
        if (parsed.user) return parsed.user;
      }
      const saved = localStorage.getItem("anfeta_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.currentUser) return parsed.currentUser;
      }
    } catch {}
    return "nneft";
  });
  const [directSelectedActivity, setDirectSelectedActivity] = useState<NotionCalendarActivity | null>(null);
  const [directActivityError, setDirectActivityError] = useState("");
  const [directActivityLoading,setDirectActivityLoading]=useState(false);
  const [directActivityRetry,setDirectActivityRetry]=useState(0);
  const requestedDirectActivity=useRef({owner:"",pageId:""});

  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;
    let controller: AbortController | null = null;
    const openActivity = (requested: unknown) => {
      if (!requested) return;
      controller?.abort();
      const targetId=activityLinkPageId(requested);
      if(!targetId) {setDirectActivityLoading(false);setDirectActivityError('El enlace de actividad no es válido.');return;}
      requestedDirectActivity.current={owner:currentUser,pageId:targetId};
      const activeController=new AbortController();
      controller=activeController;
      setDirectActivityError('');setDirectActivityLoading(true);setActiveView('results');
      void fetch('/api/data?type=calendar-activity&pageId='+targetId,{signal:AbortSignal.any([activeController.signal,AbortSignal.timeout(40000)])})
        .then(async response=>{
          const data=await response.json();
          if(activeController.signal.aborted)return;
          if(!response.ok||!data.success||!data.activity)throw Error(data.error||'No se pudo abrir la actividad enlazada. No se buscaron otras páginas.');
          if(activityLinkPageId(data.activity.pageId)!==targetId)throw Error('La página recibida no coincide con el enlace. No se abrió otra actividad.');
          if(data.date)setCurrentDate(data.date);
          setActiveView('results');
          setCalendarActivities(previous=>previous.some(item=>item.pageId===data.activity.pageId)?previous:[data.activity,...previous]);
          setDirectSelectedActivity(data.activity);
        })
        .catch(error=>{if(!activeController.signal.aborted)setDirectActivityError(error instanceof Error?error.message:'No se pudo abrir la actividad.');})
        .finally(()=>{if(!activeController.signal.aborted)setDirectActivityLoading(false);});
    };
    const requestedActivity = (event: Event) => openActivity((event as CustomEvent).detail?.pageId);
    window.addEventListener('anfeta_open_activity', requestedActivity);
    const params = new URLSearchParams(window.location.search);
    const previousTarget=requestedDirectActivity.current;
    openActivity(directActivityRetry > 0 && previousTarget.owner === currentUser ? previousTarget.pageId : params.get('activity')||params.get('pageId'));
    return()=>{controller?.abort();window.removeEventListener('anfeta_open_activity',requestedActivity);};
  }, [isAuthenticated,currentUser,directActivityRetry]);
  const [indexSyncLabel,setIndexSyncLabel]=useState('Iniciando catálogo...');
  useEffect(()=>{
    const update=(event:Event)=>{
      const data=(event as CustomEvent).detail||{};
      setIndexSyncLabel(indexAvailability(data));
    };
    window.addEventListener('anfeta_index_status',update);
    return()=>window.removeEventListener('anfeta_index_status',update);
  },[]);


  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAnnounceOpen, setIsAnnounceOpen] = useState(false);
  const [previewAnnouncement, setPreviewAnnouncement] = useState<any>(null);

  // Data states
  const [searchIndex, setSearchIndex] = useState<SearchResultRow[]>([]);
  useEffect(()=>{let stopped=false;setSearchIndex([]);if(isAuthenticated&&currentUser)void loadCachedIndex(currentUser).then(cached=>{if(!stopped&&cached?.items){setSearchIndex(old=>old.length?old:cached.items);setIndexSyncLabel(indexAvailability(cached));}});return()=>{stopped=true;};},[isAuthenticated,currentUser]);
  const [calendarCacheMeta,setCalendarCacheMeta]=useState<any>(null);
  const [calendarLoadError, setCalendarLoadError] = useState("");
  const [calendarActivities, setCalendarActivities] = useState<NotionCalendarActivity[]>([]);
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [currentDate, setCurrentDate] = useState(() => mexicoDate());
  const calendarContextRef=useRef('');calendarContextRef.current=currentUser+':'+currentDate;
  useEffect(()=>{const remove=(event?:Event)=>{if(!isDeletedPagesEvent(event,currentUser))return;setSearchIndex(previous=>filterDeletedPages(previous,currentUser));setCalendarActivities(previous=>filterDeletedPages(previous,currentUser));};window.addEventListener(DELETED_PAGES_EVENT,remove);window.addEventListener('storage',remove);return()=>{window.removeEventListener(DELETED_PAGES_EVENT,remove);window.removeEventListener('storage',remove);};},[currentUser]);
  const {pendingTasks,pendingError,handleTogglePendingTask,handleAddPendingTask,handleEditPendingTask,handleBatchEditPendingTasks,handleDeletePendingTask,handleDeleteAllPendingTasks,handleReorderPendingTasks}=usePendingTasks(currentUser,isAuthenticated);
  const [showAutomation, setShowAutomation] = useState(false);
  const [automationReport, setAutomationReport] = useState<any>(null);

  const indexMutationRevision=useRef(0);
  // Load the catalog once per account; changing the calendar day must not reload it.
  useEffect(() => {
    if(!isAuthenticated||!currentUser)return;
    let stopped=false,indexTimer:ReturnType<typeof setTimeout>|undefined,indexFocus:(()=>void)|undefined,indexBusy=false,indexPolling=false,indexStarted=Date.now(),indexVersion:string|undefined;const initialController=new AbortController();
    async function loadInitialData() {
      try {
        const loadIndex=async()=>{
          if(stopped||indexBusy||document.hidden)return;
          indexBusy=true;const revision=indexMutationRevision.current;
          if(indexTimer)clearTimeout(indexTimer);
          try{
            const data=await loadSearchIndex({signal:initialController.signal,knownVersion:indexVersion,onPartial:partial=>{
              if(!stopped&&revision===indexMutationRevision.current&&partial?.items?.length){setSearchIndex(previous=>retainSearchResults(previous,partial));setIndexSyncLabel(`Cargando catálogo (${partial.items.length.toLocaleString()}...`);}
            }});
            indexVersion=data.indexVersion;if(stopped)return;
            if(Array.isArray(data.items)){
              setSearchIndex(previous=>filterDeletedPages(retainSearchResults(previous,{...data,...(revision!==indexMutationRevision.current?{loadingIndex:true}:{})}),currentUser));
              void saveCachedIndex(data,currentUser);
            }
            if(data.cacheMeta?.syncing&&!indexPolling){indexPolling=true;indexStarted=Date.now();}
            const poll=indexSyncPolling(data,Date.now()-indexStarted);
            window.dispatchEvent(new CustomEvent('anfeta_index_status',{detail:poll.status}));
            if(poll.delay!==null)indexTimer=setTimeout(()=>void loadIndex(),poll.delay);
            else indexPolling=false; // Manual refresh gets a fresh bounded checking window.
          }catch(error){
            if(!stopped)window.dispatchEvent(new CustomEvent('anfeta_index_status',{detail:{warning:error instanceof Error?error.message:'No se pudo actualizar el índice.'}}));
          }finally{indexBusy=false;}
        };
        void loadIndex();indexFocus=()=>void loadIndex();window.addEventListener('anfeta_settings_changed',indexFocus);

        // Daily automation report
        const repRes = await fetch("/api/data?type=daily-report");
        if (repRes.ok) {
          const repData = await repRes.json();
          try {const local=JSON.parse(localStorage.getItem('anfeta-calendar-automation-report') || 'null');setAutomationReport(local && Date.parse(local.generatedAt)>Date.parse(repData.generatedAt || repData.GeneratedAt || '1970-01-01') ? local : repData);}catch{setAutomationReport(repData);}
        }

      } catch (err) {
        setCalendarLoadError(err instanceof Error ? err.message : "No se pudieron cargar los datos.");
      }
    }
    loadInitialData();

    const handleSettingsChanged = () => {
      // Configuraciones actualizadas sin forzar selector de persona
    };

    const handleDataRefreshed = (event:Event) => {
      const detail=(event as CustomEvent).detail;
      if(Array.isArray(detail?.items)){
        setSearchIndex(previous=>retainSearchResults(previous,detail));
        return;
      }
      if(detail?.activity||detail?.pageId||detail?.ids)return;
      // Only imports/creation/manual refresh without an affected record need a catalog check.
      indexFocus?.();
    };

    window.addEventListener("anfeta_settings_changed", handleSettingsChanged);
    window.addEventListener("anfeta_data_refreshed", handleDataRefreshed);

    return () => {
      stopped = true;
      initialController.abort();
      if (indexTimer) clearTimeout(indexTimer);
      if(indexFocus)window.removeEventListener("anfeta_settings_changed",indexFocus);
      window.removeEventListener("anfeta_settings_changed", handleSettingsChanged);
      window.removeEventListener("anfeta_data_refreshed", handleDataRefreshed);
    };
  }, [isAuthenticated,currentUser]);

  useEffect(()=>{const changed=(event:StorageEvent)=>{if(event.key==='anfeta_person_changed')window.location.reload();};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);

  // One calendar read per day; CalendarHost owns its explicit refreshes.
  useEffect(() => {
    if(!isAuthenticated||!currentUser)return;
    const controller = new AbortController();
    const localCached = readCalendarLocalCache(currentDate, currentUser);
    setCalendarActivities(localCached ? localCached.activities : []);
    async function fetchCalendarForDate() {
      try {
        let token = "";
        try {
          const s = localStorage.getItem("anfeta_settings");
          if (s) token = JSON.parse(s).notionToken || "";
        } catch {}
        const res = await sharedCalendarFetch(`/api/data?type=calendar&basic=1&date=${currentDate}`,currentUser, {
          signal: controller.signal,
          headers: token ? { "x-notion-token": token } : {},
        });
        {
          const data = await readApiJson(res);
          if(controller.signal.aborted)return;
          if (!res.ok || data.error) throw new Error(data.error || 'No se pudo cargar el calendario.');
          const boundary = calendarReadBoundary(res, data.cacheMeta);
          setCalendarLoadError(data.warning || '');setCalendarCacheMeta({...data.cacheMeta,readStartedAt:boundary});
          if (data.activities) {
            setCalendarActivities(previous => {
              const merged = mergeCalendarSnapshot(previous, data.activities, currentDate, boundary);
              writeCalendarLocalCache(currentDate, merged, data.scanTimestamp);
              return merged;
            });
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) setCalendarLoadError(err instanceof Error ? err.message : "No se pudo cargar el calendario.");
      }
    }
    fetchCalendarForDate();
    return () => controller.abort();
  }, [currentDate, isAuthenticated,currentUser]);

  useEffect(()=>{
    if(!currentUser || !isAuthenticated) return;
    let running=false,stopped=false,lastAttempt=0;
    const check=async()=>{
      if(running||stopped||document.hidden||Date.now()-lastAttempt<300000) return;
      const today=mexicoDate(),key='anfeta-robot-confirmed:'+currentUser+':'+today;
      if(mexicoMinutes(new Date().toISOString())<300) return;
      try {if(localStorage.getItem(key)) return;} catch{}
      running=true;lastAttempt=Date.now();
      try {
        const report=await runCalendarAutomation(currentUser,today,partial=>{if(!stopped)setAutomationReport(partial);},true);
        if(!stopped){setAutomationReport(report);if(report.moved||report.ftfReset)window.dispatchEvent(new Event('anfeta_calendar_refresh'));}
        if(!report.failed&&!report.remaining)try{localStorage.setItem(key,'done');localStorage.setItem('anfeta-calendar-automation-report',JSON.stringify(report));}catch{}
        if(report.skippedNoSpace&&!stopped)recordAppLog(currentUser,'Robot 05:00',`${report.skippedNoSpace} actividades sin espacio entre 08:00 y 22:00. Se conservan en su fecha y no se reintentan automáticamente durante esta jornada. Consulta el Reporte para ver el detalle y reprogramarlas.`, 'warning');
        if(report.failed&&!stopped)setCalendarLoadError(report.errors.join(' · '));
      }catch(e){if(!stopped)setCalendarLoadError('Robot 05:00: '+(e instanceof Error?e.message:'No se pudo preparar la jornada.'));}
      finally{running=false;}
    };
    void check();const timer=setInterval(check,60000);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
    return()=>{stopped=true;clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
  },[currentUser,isAuthenticated]);

  // Persistir activeView en localStorage
  const handleSelectView = useCallback((view: ActiveHostView) => {
    setActiveView(view);
    try {
      localStorage.setItem("anfeta_active_view", view);
    } catch {}
  }, []);

  const activeViewRef = useRef<ActiveHostView>(activeView);
  activeViewRef.current = activeView;

  // Global hotkeys (without extension) & anfeta-hotkey extension module bridge
  useEffect(() => {
    const applyModuleTarget = (action: { targetView: ActiveHostView; focusSearch: boolean } | null) => {
      if (!action) return;
      handleSelectView(action.targetView);
      if (action.focusSearch) {
        requestAnimationFrame(() => {
          const el = document.getElementById("anfeta-search-input") as HTMLInputElement | null;
          if (el) {
            el.focus();
            el.select();
          }
        });
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.dataset?.anfetaHotkeyCapture === "true") return;
      const action = resolveGlobalViewShortcut(e, activeViewRef.current);
      if (!action) return;
      e.preventDefault();
      e.stopPropagation();
      applyModuleTarget(action);
    };
    const handleExtensionModule = (e: Event) => {
      const mode = (e as CustomEvent)?.detail?.mode;
      applyModuleTarget(resolveExtensionModuleAction(mode, activeViewRef.current));
    };
    const handleExtensionWindowMessage = (e: MessageEvent) => {
      if (e.source !== window || e.data?.type !== "ANFETA_EXTENSION_MODULE") return;
      applyModuleTarget(resolveExtensionModuleAction(e.data?.mode, activeViewRef.current));
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("anfeta:extension-module", handleExtensionModule);
    window.addEventListener("message", handleExtensionWindowMessage);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("anfeta:extension-module", handleExtensionModule);
      window.removeEventListener("message", handleExtensionWindowMessage);
    };
  }, [handleSelectView]);

  // Sincronización multi-monitor en tiempo real con la ventana independiente de Calendario y actividades
  useEffect(() => {
    const unsubscribe = anfetaSync.subscribe((msg: AnfetaSyncMessage) => {
      if (msg.type === "CALENDAR_REFRESHED" && msg.date === currentDate && msg.activities) {
        setCalendarActivities(prev=>mergeCalendarSnapshot(prev,msg.activities!,currentDate,msg.readStartedAt));
        setSearchIndex(prev=>applyNotionStates(prev,msg.activities!.filter(a=>!a.isReviewMirror&&!a.IsReviewMirror).map(a=>({id:a.pageId,name:a.title,assignedPerson:a.person,scheduledDate:a.start,updateStatus:a.status,serverModified:a.serverModified}))));
      } else if (msg.type === "ACTIVITY_UPDATED" && msg.pageId && msg.updates) {
        if(msg.updates.title!==undefined||msg.updates.person!==undefined||msg.updates.status!==undefined||msg.updates.start!==undefined){
        indexMutationRevision.current++;
        setSearchIndex(prev=>applyNotionStates(prev,[{id:msg.pageId,name:msg.updates!.title,assignedPerson:msg.updates!.person,updateStatus:msg.updates!.status,scheduledDate:msg.updates!.start,serverModified:msg.updates!.serverModified}]));
        }
        setCalendarActivities(prev=>upsertCalendarActivity(prev,msg.pageId!,msg.updates,currentDate));
      } else if (msg.type === "ACTIVITY_CREATED" && msg.activity) {
        indexMutationRevision.current++;
        setSearchIndex(previous=>applyNotionStates(previous,[{id:msg.activity.pageId,calendarActivity:msg.activity}]));
        setCalendarActivities(prev=>upsertCalendarActivity(prev,msg.activity.pageId,msg.activity,currentDate));
      } else if (msg.sourceWindow === "calendar") {
        if (msg.type === "SYNC_QUERY" && typeof msg.query === "string") {
          setSearchQuery(msg.query);
        } else if (msg.type === "SYNC_DATE" && msg.date) {
          setCurrentDate(msg.date);
        }
      } else if (msg.type === "CALENDAR_STANDALONE_READY") {
        // Enviar estado actual a la ventana de calendario que acaba de abrirse
        anfetaSync.broadcast({
          type: "SYNC_QUERY",
          query: searchQuery,
          date: currentDate,
          sourceWindow: "main",
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [searchQuery, currentDate]);

  const handleSearchChange = useCallback((newQuery: string) => {
    setSearchQuery(newQuery);
    anfetaSync.broadcast({
      type: "SYNC_QUERY",
      query: newQuery,
      sourceWindow: "main",
    });
  }, []);

  const handleSelectDate = useCallback((newDate: string) => {
    setCurrentDate(newDate);
    anfetaSync.broadcast({
      type: "SYNC_DATE",
      date: newDate,
      sourceWindow: "main",
    });
  }, []);

  const handleOpenStandaloneCalendar = useCallback(() => {
    const url = `/calendar?standalone=true&q=${encodeURIComponent(searchQuery)}&date=${encodeURIComponent(currentDate)}`;
    setCalendarPopupBlocked(openCalendarWindow(url)==='blocked');
  }, [searchQuery, currentDate]);

  // Compute active projects today strictly from calendar (1:1 ANFETA WinUI)
  const activeProjects: ActiveProjectItem[] = useMemo(() => {
    const projectMap: Record<
      string,
      { count: number; activities: { title: string; rawTitle?: string; type: string; pageUrl?: string; activity?: any }[] }
    > = {};

    const domainPattern =
      /(?<![\w@])(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com\.mx|org\.mx|gob\.mx|edu\.mx|net\.mx|com|mx|org|net|io|co|app|dev|vip))(?=$|[/:?#\s)\]}>.,;!])/i;

    const isPlaceholderDomain = (d: string) => {
      if (!d) return true;
      const clean = d.trim().toLowerCase();
      const genericPlatforms = [
        "facebook.com", "instagram.com", "google.com", "youtube.com", "twitter.com",
        "tiktok.com", "notion.so", "dropbox.com", "canva.com", "whatsapp.com",
        "linkedin.com", "pinterest.com", "github.com", "p.facebook.com", "p.facebook",
      ];
      if (genericPlatforms.includes(clean) || clean.endsWith(".facebook.com") || clean.endsWith(".instagram.com") || clean.includes("facebook") || clean.includes("plantilla")) {
        return true;
      }
      return (
        [
          "dominio.com",
          "dominio.com.mx",
          "dominio.mx",
          "dominio.org",
          "dominio.net",
          "ejemplo.com",
          "ejemplo.com.mx",
          "ejemplo.mx",
          "example.com",
          "example.org",
          "example.net",
          "tudominio.com",
          "midominio.com",
          "midominio.com.mx",
          "general",
          "no content",
        ].includes(clean) || clean.includes("sin programas")
      );
    };

    const cleanProjectDomain = (rawDomain: string): { domain: string; detectedType: string } => {
      if (!rawDomain) return { domain: "", detectedType: "" };
      let d = rawDomain.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
      if (d.startsWith("tzp.")) d = d.slice(4);
      else if (d.startsWith("tzs.")) d = d.slice(4);

      let detectedType = "";
      const prefixes = [
        { prefix: "ads.", area: "ADS" },
        { prefix: "ad.", area: "ADS" },
        { prefix: "aads.", area: "ADS" },
        { prefix: "seo.", area: "SEO" },
        { prefix: "sseo.", area: "SEO" },
        { prefix: "webs.", area: "WEB" },
        { prefix: "web.", area: "WEB" },
        { prefix: "wwebs.", area: "WEB" },
        { prefix: "maps.", area: "MAPS" },
        { prefix: "mmaps.", area: "MAPS" },
        { prefix: "app.", area: "APLICACION" },
        { prefix: "apli.", area: "APLICACION" },
        { prefix: "aapli.", area: "APLICACION" },
        { prefix: "software.", area: "PROGRAMAS" },
        { prefix: "prog.", area: "PROGRAMAS" },
        { prefix: "pprog.", area: "PROGRAMAS" },
        { prefix: "coti.", area: "COTIZACION" },
        { prefix: "ccoti.", area: "COTIZACION" },
        { prefix: "redes.", area: "REDES" },
        { prefix: "rrede.", area: "REDES" },
        { prefix: "bibl.", area: "BIBLIOTECA" },
        { prefix: "bbibl.", area: "BIBLIOTECA" },
      ];

      for (const p of prefixes) {
        if (d.startsWith(p.prefix)) {
          detectedType = p.area;
          d = d.slice(p.prefix.length);
          break;
        }
      }

      return { domain: d, detectedType };
    };

    const detectAreaFromTitle = (title: string): string => {
      const t = (title || "").toLowerCase();
      if (t.includes("seo") || t.includes("sseo")) return "SEO";
      if (t.includes("ads") || t.includes("aads")) return "ADS";
      if (t.includes("web") || t.includes("wweb")) return "WEB";
      if (t.includes("coti") || t.includes("cotiz")) return "COTI";
      if (t.includes("map") || t.includes("mmap")) return "MAPS";
      if (t.includes("red") || t.includes("rred") || t.includes("facebook") || t.includes("instagram")) return "REDES";
      if (t.includes("app") || t.includes("apli") || t.includes("aapli")) return "APP";
      if (t.includes("prog") || t.includes("pprog")) return "PROG";
      if (t.includes("bibl") || t.includes("bbibl")) return "BIBL";
      return "ACT";
    };

    const getCompactTitle = (title: string, domain: string): string => {
      if (!title) return "";
      let clean = title;
      if (domain) {
        const escapedDomain = domain.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
        clean = clean.replace(new RegExp("(?:[a-z0-9_-]+\\.)*" + escapedDomain, "gi"), "").trim();
      }
      clean = clean.replace(/(?:a?prtuz|sprtuz|rtuz|z)REVISION/gi, "").trim();
      clean = clean.replace(/\d*-?\[[^\]]+\]/gi, "").trim();
      clean = clean.replace(/\b(?:tzp|tzs|ads|aads|seo|sseo|webs?|wwebs|maps?|mmaps|app|apli|aapli|prog|pprog|coti|redes)\.\s*/gi, "").trim();
      clean = clean.replace(/^[\s\-_:.]+|[\s\-_:.]+$/g, "").replace(/\s+/g, " ").trim();
      return clean || title;
    };

    // 1. Process ONLY calendar activities for the selected date
    calendarActivities.forEach((act) => {
      if (act.isReviewMirror) return;

      const title = act?.title || (act as any)?.Title || "";
      if (title.toLowerCase().includes("plantilla") || title.includes("#ffase00")) return;

      const rawDomainCandidate = act?.domain || (act as any)?.ParsedDomain || "";
      const pageUrl = act?.pageUrl || (act as any)?.PageUrl || "";

      let rawDomain = "";
      const matchDomain = rawDomainCandidate.match(domainPattern);
      const matchTitle = title.match(domainPattern);

      if (matchDomain) {
        rawDomain = matchDomain[1];
      } else if (matchTitle) {
        rawDomain = matchTitle[1];
      }

      if (!rawDomain) return;

      const { domain, detectedType } = cleanProjectDomain(rawDomain);
      if (isPlaceholderDomain(domain)) return;

      const area = detectedType && detectedType !== "ACT" ? detectedType : detectAreaFromTitle(title);
      const compactTitle = getCompactTitle(title, domain);

      if (!projectMap[domain]) {
        projectMap[domain] = { count: 0, activities: [] };
      }
      projectMap[domain].count += 1;
      projectMap[domain].activities.push({
        title: compactTitle,
        rawTitle: title,
        type: area,
        pageUrl,
        activity: act,
      });
    });

    return Object.entries(projectMap)
      .sort((a, b) => {
        const aInternal = a[0].includes("anfeta") || a[0].includes("weblab") || a[0].includes("tzp");
        const bInternal = b[0].includes("anfeta") || b[0].includes("weblab") || b[0].includes("tzp");
        if (aInternal !== bInternal) return aInternal ? -1 : 1;
        return a[0].localeCompare(b[0], "es", { sensitivity: "base" });
      })
      .map(([domain, data]) => ({
        domain,
        count: data.count,
        activities: data.activities,
        isInternal: domain.includes("anfeta") || domain.includes("weblab") || domain.includes("tzp"),
      }));
  }, [calendarActivities]);

  // AST parsed query
  const queryAst = useMemo(() => {
    return parseAdvancedQuery(searchQuery);
  }, [searchQuery]);

  const searchFilter = useCallback(
    (item: SearchResultRow) => {
      return matchesFlexibleOrQuotedQuery(item, searchQuery);
    },
    [searchQuery]
  );

  // Pending tasks handlers
  // Persistent Pending tasks handlers (manuales del usuario)
  if(authChecking)return <main className="grid min-h-screen place-items-center bg-[#080B0F] text-cyan-200" role="status">Verificando acceso…</main>;
  if (!isAuthenticated) return <><div>{authError&&<p role="alert" className="fixed inset-x-4 top-4 z-[400] rounded border border-red-800 bg-red-950 p-3 text-sm text-red-100 flex items-center justify-between"><span>{authError}</span> <button onClick={()=>refreshAuthRef.current()} className="ml-2 underline font-medium">Reintentar conexión</button></p>}</div><LoginModal sharedMode={sharedMode} onSuccess={(userTag,options)=>{window.dispatchEvent(new Event("anfeta_auth_changed"));setCurrentUser(userTag);setSharedMode(options?.sharedMode===true);setAuthError("");setIsAuthenticated(true);}} /></>;

  if(sharedMode&&!currentUser)return <PersonSelector/>;
  return (
    <div className="flex flex-col h-screen w-screen bg-[#080B0F] text-[#F1F5F9] overflow-hidden select-none">
      <DiagnosticMessage owner={currentUser} source="Pendientes" message={pendingError} level="error"/>
      {calendarPopupBlocked&&<div role="alert" className="px-4 py-2 bg-amber-950 text-amber-100 text-sm">El navegador bloqueó la ventana del calendario. Permite ventanas emergentes para ANFETA. <a href={'/calendar?date='+encodeURIComponent(currentDate)} target="_blank" rel="noopener noreferrer" className="underline">Abrir en otra pestaña</a> <button onClick={()=>setCalendarPopupBlocked(false)}>Cerrar aviso</button></div>}
      {debouncedAuthError&&<div role="alert" className="bg-amber-950 text-amber-100 px-4 py-2 text-sm flex items-center justify-between animate-in fade-in duration-200"><span>{debouncedAuthError}</span> <button className="ml-2 underline font-medium" onClick={()=>refreshAuthRef.current()}>Reintentar conexión</button></div>}
      {sharedMode&&personPickerOpen&&<PersonSelector currentUser={currentUser} onClose={()=>setPersonPickerOpen(false)}/>}
      {/* Top Bar with Navigation and Global Search */}
      <TopBar
        activeView={activeView}
        onSelectView={handleSelectView}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        onClearSearch={() => handleSearchChange("")}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenAnnouncements={() => setIsAnnounceOpen(true)}
        onChangePerson={sharedMode?()=>setPersonPickerOpen(true):undefined}
        currentUser={currentUser}
        onLogout={async () => {
          try {
            OfflineMutationQueue.setOwner('');
            localStorage.removeItem("anfeta_auth_session");
            localStorage.removeItem("anfeta_settings");
            localStorage.removeItem("anfeta_last_user");
          } catch {}
          try {
            await fetch('/api/auth', { method: 'DELETE' });
          } catch {}
          setSearchIndex([]);
          setCalendarActivities([]);
          setIsAuthenticated(false);window.dispatchEvent(new Event("anfeta_auth_changed"));
          window.location.reload();
        }}
        unreadCount={pendingTasks.filter((p) => !p.isCompleted).length}
        searchIndex={searchIndex}
        onTriggerAutomation={() => setShowAutomation(true)}
      />

      {directActivityLoading&&<div role="status" className="border-b border-cyan-900 bg-cyan-950/50 px-4 py-2 text-xs text-cyan-200">Abriendo la página enlazada en el buscador…</div>}
      {directActivityError&&<div role="alert" className="flex flex-wrap items-center gap-3 border-b border-amber-800 bg-amber-950/40 px-4 py-2 text-xs text-amber-200"><span>{directActivityError}</span><button type="button" onClick={()=>setDirectActivityRetry(previous=>previous+1)} className="rounded border border-amber-700 px-2 py-1">Reintentar enlace</button><button type="button" aria-label="Cerrar aviso del enlace" onClick={()=>setDirectActivityError('')} className="rounded px-2 py-1">Cerrar</button></div>}
      {/* Multi-Host Container (0ms latency, persistent in memory) */}
      <main className="flex-1 relative overflow-hidden">
        {/* Layer 1: ResultsViewHost (Search & Files) */}
        <div
          className={`absolute inset-0 z-10 ${
            activeView === "results" ? "block pointer-events-auto" : "hidden pointer-events-none"
          }`} aria-hidden={activeView !== "results"}
        >
          <ResultsViewHost
            initialDirectActivity={directSelectedActivity}
            initialSelectedPageId={directSelectedActivity?.pageId}
            onShowResults={()=>setActiveView('results')}
            isActive={activeView === "results"}
            items={searchIndex}
            pendingTasks={pendingTasks}
            activeProjects={activeProjects}
            onTogglePendingTask={handleTogglePendingTask}
            onAddPendingTask={handleAddPendingTask}
            onEditPendingTask={handleEditPendingTask}
            onBatchEditPendingTasks={handleBatchEditPendingTasks}
            onDeletePendingTask={handleDeletePendingTask}
            onDeleteAllPendingTasks={handleDeleteAllPendingTasks}
            onReorderPendingTasks={handleReorderPendingTasks}
            searchFilter={searchFilter}
            onSelectDomain={(domain) => handleSearchChange(domain)}
            searchQuery={searchQuery}
            onSearchChange={handleSearchChange}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onToggleCalendarView={() => setActiveView((prev) => (prev === "calendar" ? "results" : "calendar"))}
            isCalendarActive={activeView === "calendar"}
            onOpenStandaloneCalendar={handleOpenStandaloneCalendar}
            onToggleMessagesView={() => setActiveView((prev) => (prev === "messages" ? "results" : "messages"))}
            isMessagesActive={activeView === "messages"}
            messagesCount={0}
            onToggleRemindersView={() => setActiveView((prev) => (prev === "reminders" ? "results" : "reminders"))}
            isRemindersActive={activeView === "reminders"}
            remindersCount={0}
            currentUser={currentUser}
            onChangeCurrentUser={()=>setPersonPickerOpen(true)}
            onTriggerAutomation={() => setShowAutomation(true)}
            onOpenAnnouncements={() => setIsAnnounceOpen(true)}
          />
        </div>

        {/* Layer 2: CalendarHost (Timeline Canvas) */}
        <div
          className={`absolute inset-0 z-20 ${
            activeView === "calendar" ? "block pointer-events-auto" : "hidden pointer-events-none"
          }`} aria-hidden={activeView !== "calendar"}
        >
          {showAutomation && <CalendarAutomationModal currentUser={currentUser} date={currentDate} onClose={()=>setShowAutomation(false)} onComplete={report=>{setAutomationReport(report);try{localStorage.setItem('anfeta-calendar-automation-report',JSON.stringify(report));}catch{}window.dispatchEvent(new Event('anfeta_data_refreshed'));}} />}
          <CalendarHost active={activeView === "calendar"}
            initialSelectedActivity={directSelectedActivity}
            pendingTasks={pendingTasks}
            onTogglePendingTask={handleTogglePendingTask}
            onAddPendingTask={handleAddPendingTask}
            onEditPendingTask={handleEditPendingTask}
            onBatchEditPendingTasks={handleBatchEditPendingTasks}
            onDeletePendingTask={handleDeletePendingTask}
            onDeleteAllPendingTasks={handleDeleteAllPendingTasks}
            onReorderPendingTasks={handleReorderPendingTasks}
                loadError={calendarLoadError} initialCacheMeta={calendarCacheMeta}
            currentUser={currentUser}
            activities={calendarActivities}
            currentDate={currentDate}
            onSelectDate={handleSelectDate}
            availableDates={availableDates}
            onBackToSearch={() => setActiveView("results")}
            onSearchCollaborator={(q) => {
              setActiveView("results");
              window.dispatchEvent(new CustomEvent('anfeta_open_search_query', { detail: { query: q } }));
            }}
            automationReport={automationReport}
            searchFilterQuery={searchQuery}
            onClearSearchFilter={() => handleSearchChange("")}
            onOpenStandaloneWindow={handleOpenStandaloneCalendar}
            onRunAutomation={() => setShowAutomation(true)}
            onOpenAnnouncements={() => setIsAnnounceOpen(true)}
            onOpenDailyProgress={() => setActiveView("dailyProgress")}
            onRefresh={async () => {
              const context=currentUser+':'+currentDate;
              try {
                let token = "";
                try {
                  const s = localStorage.getItem("anfeta_settings");
                  if (s) token = JSON.parse(s).notionToken || "";
                } catch {}
                const res = await sharedCalendarFetch(`/api/data?type=calendar&basic=1&fresh=1&date=${currentDate}`,currentUser, {
                  headers: token ? { "x-notion-token": token } : {},
                });
                {
                  const data = await readApiJson(res);
                  if(calendarContextRef.current!==context)return;
                  if (!res.ok || data.error) throw new Error(data.error || 'No se pudo cargar el calendario.');
                  const boundary = calendarReadBoundary(res,data.cacheMeta);
                  setCalendarLoadError(data.warning || '');setCalendarCacheMeta({...data.cacheMeta,readStartedAt:boundary});
                  if (data.activities) {
                    setCalendarActivities(previous => {
                      const merged = mergeCalendarSnapshot(previous,data.activities,currentDate,boundary);
                      writeCalendarLocalCache(currentDate, merged, data.scanTimestamp);
                      return merged;
                    });
                  }
                }
              } catch (e) {
                setCalendarLoadError(e instanceof Error ? e.message : "No se pudo cargar el calendario.");
              }
            }}
          />
        </div>

        {/* Layer 3: DailyProgressPanel (KPIs & Lagging) */}
        <div
          className={`absolute inset-0 z-30 ${
            activeView === "dailyProgress" ? "block pointer-events-auto" : "hidden pointer-events-none"
          }`} aria-hidden={activeView !== "dailyProgress"}
        >
          <DailyProgressPanel
            currentUser={currentUser}
            onSelectDate={handleSelectDate}
            activities={calendarActivities}
            currentDate={currentDate}
            automationReport={automationReport}
          />
        </div>

        {/* Layer 4: MessagesHost (Notes & Chat) */}
        <div
          className={`absolute inset-0 z-40 ${
            activeView === "messages" ? "block pointer-events-auto" : "hidden pointer-events-none"
          }`} aria-hidden={activeView !== "messages"}
        >
          <MessagesHost />
        </div>

        {/* Layer 5: RemindersCalendarHost (24h Canvas) */}
        <div
          className={`absolute inset-0 z-45 ${
            activeView === "reminders" ? "block pointer-events-auto" : "hidden pointer-events-none"
          }`} aria-hidden={activeView !== "reminders"}
        >
          <RemindersCalendarHost />
        </div>
      </main>

      {/* Persistent Bottom Status Bar */}
      <StatusBar
        indexedCount={searchIndex.length}
        currentUser={currentUser}
        lastSyncTime={indexSyncLabel}
      />

      {/* Settings Dialog */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        currentUser={currentUser}
        onSaveCurrentUser={async (tag) => {
          const person = normalizePerson(tag);
          if (person !== currentUser) {
            const confirmed=await readApiJson(await fetch('/api/auth',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({person}),signal:AbortSignal.timeout(30000)}));
            if(!confirmed.success||normalizePerson(confirmed.user)!==person)throw new Error('No se confirmó la persona.');
            OfflineMutationQueue.setOwner('');window.dispatchEvent(new Event('anfeta_auth_changed'));setCurrentUser(person);
            try {
              localStorage.setItem("anfeta_last_user", person);
              const prev = JSON.parse(localStorage.getItem("anfeta_settings") || "{}");
              localStorage.setItem("anfeta_settings", JSON.stringify({ ...prev, currentUser: person }));

            } catch {}
            window.location.reload();
          }
        }}
      />

      {/* Novedades / What's New Modal para el equipo */}
      <WhatsNewModal
        currentUser={currentUser}
        previewData={previewAnnouncement}
        onClosePreview={() => setPreviewAnnouncement(null)}
      />

      {/* Editor & Panel de Novedades (exclusivo para Neftalí) */}
      {normalizePerson(currentUser) === "Neftali" && (
        <PublishAnnouncementModal
          isOpen={isAnnounceOpen}
          onClose={() => setIsAnnounceOpen(false)}
          currentUser={currentUser}
          onPreview={(data) => setPreviewAnnouncement(data)}
        />
      )}

      {isAuthenticated&&<NotesPanel key={currentUser} currentUser={currentUser} showTrigger={false} onCreated={row=>window.dispatchEvent(new CustomEvent('anfeta_note_created',{detail:{owner:currentUser,row}}))}/>}

      {/* Login Corporativo Modal */}
      {!isAuthenticated && (
        <LoginModal
          sharedMode={sharedMode}
          onSuccess={(userTag) => {
            const person = normalizePerson(userTag);
            setCurrentUser(person);
            setIsAuthenticated(true);
            try {
              localStorage.setItem("anfeta_last_user", person);
              const prev = JSON.parse(localStorage.getItem("anfeta_settings") || "{}");
              localStorage.setItem("anfeta_settings", JSON.stringify({ ...prev, currentUser: person }));
            } catch {}
          }}
        />
      )}
    </div>
  );
}
