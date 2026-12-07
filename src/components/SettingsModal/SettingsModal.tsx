"use client";

import React, { useState, useEffect, useRef } from "react";

import {

  Settings,

  Volume2,

  Key,

  Folder,

  Database,

  X,

  Check,

  RotateCw,

  Cloud,

  ChevronRight,

  CheckCircle2,

  AlertCircle,

  Link2,

  RefreshCw,

  Columns2,

  Rows2,

} from "lucide-react";

import {

  playTestChime,

  openWindowsSoundSettings,

} from "@/services/windowsIntegration";

import { normalizePerson } from "@/services/identityNormalizer";

import { DropboxConnectModal } from "@/components/DropboxConnectModal/DropboxConnectModal";
import { HelpGuideBanner, HelpGuideLink } from "@/components/HelpGuideLink";
import { CompanionHotkeysSection } from "./CompanionHotkeysSection";
import {
  ModalPositionMode,
  ModalOrientation,
  getModalPositionConfig,
  saveModalPositionConfig,
} from "@/lib/modalPosition";

interface SettingsModalProps {

  isOpen: boolean;

  onClose: () => void;

  currentUser: string;

  onSaveCurrentUser: (u: string) => Promise<void>;

}

const USERS_LIST = [

  { tag: "jjohn", name: "John", role: "Supervisor / Dirección" },

  { tag: "kkarl", name: "Karla", role: "Diseño & Web" },

  { tag: "nneft", name: "Neftali", role: "Desarrollo & Automatización" },

  { tag: "iisai", name: "Isaias", role: "SEO & Contenido" },

  { tag: "aandr", name: "Andrade", role: "ADS & Campañas" },

  { tag: "bbria", name: "Brian", role: "Desarrollo & Soporte" },

  { tag: "ggena", name: "Genaro", role: "Operaciones & Medios" },

  { tag: "ssote", name: "Sotelo", role: "Diseño & Creativo" },

  { tag: "aacal", name: "Acalli", role: "Gestión & Contenido" },
  { tag: "eedwin", name: "Edwin", role: "Integrante del equipo" },
  { tag: "oosca", name: "Oscar", role: "Integrante del equipo" },

];

function toUserTag(val: string): string {

  if (!val) return "nneft";

  const direct = USERS_LIST.find((u) => u.tag === val);

  if (direct) return direct.tag;

  const byName = USERS_LIST.find((u) => u.name.toLowerCase() === val.toLowerCase());

  if (byName) return byName.tag;

  const person = normalizePerson(val);

  const byPerson = USERS_LIST.find((u) => u.name.toLowerCase() === person.toLowerCase());

  return byPerson?.tag || "nneft";

}

export function SettingsModal({

  isOpen,

  onClose,

  currentUser,

  onSaveCurrentUser,

}: SettingsModalProps) {

  const [settingsSection, setSettingsSection] = useState("general");
  const [notionConfigured, setNotionConfigured] = useState(false);
  const [externalReports, setExternalReports] = useState(false);
  const [saveError,setSaveError]=useState(''),[saving,setSaving]=useState(false);

  const [modalSize, setModalSize] = useState<"small" | "medium" | "large">("medium");
  const [settingsLayout, setSettingsLayout] = useState<"horizontal" | "vertical">(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_settings_layout");
        if (saved === "horizontal" || saved === "vertical") return saved;
      } catch {}
    }
    return "horizontal";
  });

  const handleSettingsLayoutChange = (next: "horizontal" | "vertical") => {
    setSettingsLayout(next);
    try {
      localStorage.setItem("anfeta_settings_layout", next);
    } catch {}
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const [modalPosition, setModalPosition] = useState<ModalPositionMode>("below_bar");
  const [modalTopOffset, setModalTopOffset] = useState<number>(64);
  const [modalOrientation, setModalOrientation] = useState<ModalOrientation>("horizontal");

  const [userTag, setUserTag] = useState(() => toUserTag(currentUser));

  const [volume, setVolume] = useState(80);

  const [dropboxPath, setDropboxPath] = useState("C:\\Users\\nanoc\\Dropbox");

  const [dropboxToken, setDropboxToken] = useState("");

  const [cloudFolder, setCloudFolder] = useState("/DRX");

  const [showCloudFolderPicker, setShowCloudFolderPicker] = useState(false);

  const [cloudFolders, setCloudFolders] = useState<Array<{ name: string; path: string }>>([]);

  const [browseCloudPath, setBrowseCloudPath] = useState("");

  const [loadingCloudFolders, setLoadingCloudFolders] = useState(false);

  const [cloudFolderError, setCloudFolderError] = useState("");

  const [notionToken, setNotionToken] = useState("");

  const [notionDatabaseId, setNotionDatabaseId] = useState("");
  const [ftfJournalPageId, setFtfJournalPageId] = useState("");
  const [ftfEmailTo, setFtfEmailTo] = useState("");

  const [notionOpenMode,setNotionOpenMode]=useState('web');

  const [isTestingToken, setIsTestingToken] = useState(false);

  const [testStatus, setTestStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const [isTestingDropbox, setIsTestingDropbox] = useState(false);

  const [dropboxTestStatus, setDropboxTestStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [notionSyncStatus,setNotionSyncStatus]=useState<{ok:boolean;msg:string}|null>(null);

  const [isSyncingDropbox, setIsSyncingDropbox] = useState(false);

  const [showDropboxOAuthModal, setShowDropboxOAuthModal] = useState(false);
  const companionSaveRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {

    if (isOpen) {

      if (currentUser) {

        setUserTag(toUserTag(currentUser));

      }

      // 1. Leer inmediatamente de localStorage (para persistencia 100% confiable en la web/Vercel)

      try {

        const stored = localStorage.getItem("anfeta_settings");

        setNotionOpenMode(localStorage.getItem('anfeta_notion_open_mode')==='desktop'?'desktop':'web');

        const posConfig = getModalPositionConfig();
        setModalPosition(posConfig.mode);
        setModalTopOffset(posConfig.topOffset);
        setModalOrientation(posConfig.orientation);

        if (stored) {

          const parsed = JSON.parse(stored);

          if (parsed.notionToken) setNotionToken(parsed.notionToken);

          if (parsed.notionDatabaseId) setNotionDatabaseId(parsed.notionDatabaseId);
          if (parsed.ftfJournalPageId) setFtfJournalPageId(parsed.ftfJournalPageId);
          if (parsed.ftfEmailTo) setFtfEmailTo(parsed.ftfEmailTo);

          if (parsed.dropboxToken) setDropboxToken(parsed.dropboxToken);

          if (parsed.cloudFolder) setCloudFolder(parsed.cloudFolder);

          if (parsed.dropboxPath) setDropboxPath(parsed.dropboxPath);

          if (parsed.currentUser) setUserTag(toUserTag(parsed.currentUser));

        }

      } catch (err) {

        console.warn("Error leyendo localStorage anfeta_settings:", err);

      }

      // 2. Complementar con datos del backend solo si no existen en localStorage

      fetch("/api/data?type=settings")

        .then((res) => res.json())

        .then((data) => { setNotionConfigured(data.notionConfigured === true); setExternalReports(data.reportEmailManagedExternally === true); if (data.ftfJournalPageId) setFtfJournalPageId((p) => p || data.ftfJournalPageId); if (data.ftfEmailTo) setFtfEmailTo((p) => p || data.ftfEmailTo);

          try {

            const stored = localStorage.getItem("anfeta_settings");

            if (stored) return; // Si el usuario ya tiene configuración guardada en su cliente, respetarla

            if (data.notionToken) setNotionToken(data.notionToken);

            if (data.notionDatabaseId) setNotionDatabaseId(data.notionDatabaseId);

            if (data.dropboxToken) setDropboxToken(data.dropboxToken);

            if (data.cloudFolder) setCloudFolder(data.cloudFolder);

            if (data.dropboxPath) setDropboxPath(data.dropboxPath);

            if (data.currentUser) setUserTag(toUserTag(data.currentUser));

          } catch {

            if (data.notionToken) setNotionToken(data.notionToken);

            if (data.notionDatabaseId) setNotionDatabaseId(data.notionDatabaseId);

            if (data.dropboxToken) setDropboxToken(data.dropboxToken);

            if (data.cloudFolder) setCloudFolder(data.cloudFolder);

            if (data.dropboxPath) setDropboxPath(data.dropboxPath);

            if (data.currentUser) setUserTag(toUserTag(data.currentUser));

          }

        })

        .catch(() => {});

    }

  }, [isOpen, currentUser]);

  const loadCloudFolders = async (targetPath = "") => {

    setLoadingCloudFolders(true);

    setCloudFolderError("");

    setBrowseCloudPath(targetPath);

    try {

      const q = targetPath ? `&path=${encodeURIComponent(targetPath)}` : "";

      const res = await fetch(`/api/data?type=dropbox-folders${q}`);

      const data = await res.json();

      if (data.success) {

        setCloudFolders(data.folders || []);

      } else {

        setCloudFolderError(data.error || "No se pudo conectar a Dropbox Cloud API");

      }

    } catch (e: any) {

      setCloudFolderError(e.message || "Error al explorar carpetas en Dropbox");

    } finally {

      setLoadingCloudFolders(false);

    }

  };

  const handleTestToken = async () => {

    const token = notionToken.trim();

    if (!token && !notionConfigured) {

      setTestStatus({ ok: false, msg: "Ingresa el token de Notion antes de probar" });

      return;

    }

    setIsTestingToken(true);

    setTestStatus(null);

    try {

      const res = await fetch("/api/data", {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ action: "test-notion-token", payload: { token } }),

        signal: AbortSignal.timeout(30000),

      });

      const data = await res.json().catch(() => ({

        success: false,

        error: `Respuesta del servidor no válida (HTTP ${res.status})`,

      }));

      if (data.success) {

        setTestStatus({ ok: true, msg: `✓ Conectado: ${data.bot}` });

      } else {

        setTestStatus({ ok: false, msg: `✕ ${data.error || "No se pudo conectar a Notion"}` });

      }

    } catch (e: any) {

      const msg = e.name === "TimeoutError" || e.name === "AbortError"

        ? "ANFETA no completó la prueba a tiempo. La validación quedó pendiente; esto no confirma que el token sea inválido."

        : (e.message || "Error de red al conectar");

      setTestStatus({ ok: false, msg: `✕ ${msg}` });

    } finally {

      setIsTestingToken(false);

    }

  };

  const handleTestDropbox = async () => {

    setIsTestingDropbox(true);

    setDropboxTestStatus(null);

    try {

      const res = await fetch("/api/data", {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ action: "test-dropbox-token", payload: { token: dropboxToken.trim() } }),

        signal: AbortSignal.timeout(12000),

      });

      const data = await res.json().catch(() => ({

        success: false,

        error: `Respuesta del servidor no válida (HTTP ${res.status})`,

      }));

      if (data.success) {

        setDropboxTestStatus({ ok: true, msg: `✓ Conectado a Dropbox: ${data.account || data.email}` });

      } else {

        setDropboxTestStatus({ ok: false, msg: `✕ ${data.error || "No se pudo conectar a Dropbox"}` });

      }

    } catch (e: any) {

      const msg = e.name === "TimeoutError" || e.name === "AbortError"

        ? "Tiempo de espera agotado al conectar con Dropbox (12s)."

        : (e.message || "Error de red al conectar");

      setDropboxTestStatus({ ok: false, msg: `✕ ${msg}` });

    } finally {

      setIsTestingDropbox(false);

    }

  };

  const handleSyncNotion = async () => {

    if(isSyncing)return;
    setNotionSyncStatus(null);
    setIsSyncing(true);

    try {

      const res = await fetch("/api/data", {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({ action: "sync-notion", payload: { token: notionToken.trim() } }),

        signal: AbortSignal.timeout(30000),

      });

      const data = await res.json().catch(() => ({

        success: false,

        error: `Respuesta del servidor no válida (HTTP ${res.status})`,

      }));

      if (data.success) {

        // Disparar evento para que la vista recargue los datos actualizados de Notion

        window.dispatchEvent(new CustomEvent("anfeta_data_refreshed", { detail: data }));

        setNotionSyncStatus({ok:true,msg:data.message || `Actualizadas ${data.count} páginas recientes con Notion.`});

      } else {

        setNotionSyncStatus({ok:false,msg:`No se pudo sincronizar: ${data.error || "Error desconocido"}. La información visible se conserva.`});

      }

    } catch (e: any) {

      const msg = e.name === "TimeoutError" || e.name === "AbortError"

        ? "Tiempo de espera agotado al sincronizar con Notion."

        : (e.message || "Error de red");

      setNotionSyncStatus({ok:false,msg:`${msg} La información visible se conserva; puedes reintentar.`});

    } finally {

      setIsSyncing(false);

    }

  };

  const [isBackfillingLinks, setIsBackfillingLinks] = useState(false);

  const [linkBackfillReport, setLinkBackfillReport] = useState<any>(null);

  const handleBackfillLinks = async () => {

    if (!notionToken.trim() && !notionConfigured) {

      alert("Por favor ingresa primero el Token de Notion.");

      return;

    }

    setIsBackfillingLinks(true);

    setLinkBackfillReport(null);

    try {

      const res = await fetch("/api/data", {

        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({

          action: "run-backfill-activity-links",

          payload: { token: notionToken.trim(), limit: 50, dryRun: false },

        }),

        signal: AbortSignal.timeout(45000),

      });

      const data = await res.json().catch(() => ({

        success: false,

        error: `Respuesta del servidor no válida (HTTP ${res.status})`,

      }));

      if (data.success && data.report) {

        setLinkBackfillReport(data.report);

        const report = data.report;

        const msg = `Sincronización de enlaces completada:\n• ${report.filled} enlace(s) completado(s)\n• ${report.repaired} enlace(s) reparado(s)\n• ${report.alreadyCorrect} enlace(s) ya al día` +

          (report.foreignCount > 0 ? `\n• ${report.foreignCount} enlace(s) externos conservados` : "");

        alert(msg);

      } else {

        alert(`Error al sincronizar enlaces: ${data.error || "Error desconocido"}`);

      }

    } catch (e: any) {

      const msg = e.name === "TimeoutError" || e.name === "AbortError"

        ? "Tiempo de espera agotado al sincronizar enlaces de Notion."

        : (e.message || "Error de red");

      alert(`Error de red: ${msg}`);

    } finally {

      setIsBackfillingLinks(false);

    }

  };

  const updateModalPosition = (mode: ModalPositionMode, offset?: number) => {
    let newOffset =
      offset !== undefined
        ? offset
        : mode === "top_high"
        ? 8
        : mode === "top"
        ? 20
        : mode === "below_bar"
        ? 64
        : modalTopOffset;
    newOffset = Math.max(8, Math.min(220, newOffset));
    setModalPosition(mode);
    setModalTopOffset(newOffset);
    saveModalPositionConfig({ mode, topOffset: newOffset, orientation: modalOrientation });
  };

  const updateModalOrientation = (orientation: ModalOrientation) => {
    setModalOrientation(orientation);
    saveModalPositionConfig({
      mode: modalPosition,
      topOffset: modalTopOffset,
      orientation,
    });
  };

  const handleSave = async () => {

    if(saving)return;setSaving(true);setSaveError('');

    try{if(normalizePerson(userTag)!==normalizePerson(currentUser))await onSaveCurrentUser(userTag);}catch(e){setSaveError(e instanceof Error?e.message:'No se pudo cambiar la persona.');setSaving(false);return;}

    const savedConfig = {

      ...(notionToken.trim() ? {notionToken: notionToken.trim()} : {}),

      notionDatabaseId: notionDatabaseId.trim(), ftfJournalPageId: ftfJournalPageId.trim(), ...(externalReports ? {} : {ftfEmailTo: ftfEmailTo.trim()}),

      dropboxToken: dropboxToken.trim(),

      cloudFolder: cloudFolder.trim() || "/DRX",

      dropboxPath: dropboxPath.trim(),

      currentUser: userTag,

    };

    try {
      if (companionSaveRef.current) {
        await companionSaveRef.current();
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : "No se pudieron guardar los atajos en el complemento de Windows."
      );
      setSaving(false);
      return;
    }

    try {
      const response = await fetch("/api/data", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({action: "save-settings", payload: savedConfig}),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "El servidor no confirmó el guardado.");
    } catch (err) {
      setSaveError(
        err instanceof Error && err.message
          ? `No se pudo guardar la configuración: ${err.message}`
          : "No se pudo guardar la configuración. Revisa la conexión e inténtalo de nuevo; tus campos siguen aquí."
      );
      setSaving(false);
      return;
    }
    try {
      const previous = JSON.parse(localStorage.getItem("anfeta_settings") || "{}");
      localStorage.setItem("anfeta_settings", JSON.stringify({...previous, ...savedConfig}));
      saveModalPositionConfig({
        mode: modalPosition,
        topOffset: modalTopOffset,
        orientation: modalOrientation,
      });
    } catch {
      setSaveError("Se guardó en el servidor, pero este navegador no permitió guardar las preferencias locales.");
      setSaving(false);
      return;
    }
    window.dispatchEvent(new CustomEvent("anfeta_settings_changed", {detail: savedConfig}));

    if (userTag && userTag !== currentUser) {

      // Persona confirmada antes de guardar ajustes.

    }

    setSaving(false);onClose();

  };

  if (!isOpen) return null;

  return (

    <>

      <div

        className="fixed inset-0 z-[260] bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 select-none"

        onClick={onClose}

      >

      <div

        role="dialog" aria-modal="true" aria-labelledby="anfeta-settings-title"
        className={`w-full max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] sm:max-h-[calc(100dvh-32px)] flex flex-col bg-[#0F141A] border border-[#26323E] rounded-xl shadow-2xl overflow-hidden transition-all ${
          settingsLayout === "horizontal"
            ? modalSize === "small"
              ? "lg:max-w-4xl"
              : modalSize === "large"
              ? "lg:max-w-6xl"
              : "lg:max-w-5xl"
            : modalSize === "small"
            ? "max-w-md"
            : modalSize === "large"
            ? "max-w-3xl"
            : "max-w-xl"
        }`}

        onClick={(e) => e.stopPropagation()}

      >

        {/* Header */}

        <div className="min-h-14 shrink-0 px-4 sm:px-5 border-b border-[#26323E] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 py-2 sm:py-0">

          <div className="flex items-center gap-2">

            <Settings className="w-4 h-4 text-[#00A8FF]" />

            <h3 id="anfeta-settings-title" className="text-sm font-bold text-[#F1F5F9]">

              Configuración de ANFETA

            </h3>

          </div>

          <div className="flex items-center gap-2">

            <div
              className="hidden lg:flex items-center rounded border border-[#253549] bg-[#111822] p-0.5 text-[9.5px] font-medium"
              title="Cambiar orientación de la ventana de Configuración"
            >
              <button
                type="button"
                onClick={() => handleSettingsLayoutChange("vertical")}
                aria-pressed={settingsLayout === "vertical"}
                title="Vista vertical (1 columna)"
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                  settingsLayout === "vertical"
                    ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Rows2 className="w-3 h-3" />
                <span>Vert</span>
              </button>
              <button
                type="button"
                onClick={() => handleSettingsLayoutChange("horizontal")}
                aria-pressed={settingsLayout === "horizontal"}
                title="Vista horizontal (2 columnas, menos altura vertical)"
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                  settingsLayout === "horizontal"
                    ? "bg-[#0C4A6E] text-[#38BDF8] font-bold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Columns2 className="w-3 h-3" />
                <span>Horiz</span>
              </button>
            </div>

            <div className="flex items-center rounded border border-[#253549] bg-[#111822] p-0.5 text-[9.5px] font-mono">

              {(["small", "medium", "large"] as const).map((sz) => (

                <button

                  key={sz}

                  type="button"

                  onClick={() => setModalSize(sz)}

                  title={`Tamaño ${sz === "small" ? "Compacto" : sz === "large" ? "Amplio" : "Normal"}`}

                  className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${

                    modalSize === sz ? "bg-[#0C4A6E] text-[#38BDF8] font-bold" : "text-slate-400 hover:text-slate-200"

                  }`}

                >

                  {sz === "small" ? "S" : sz === "large" ? "L" : "M"}

                </button>

              ))}

            </div>

            <button type="button" aria-label="Cerrar configuración" onClick={onClose} className="text-[#94A3B8] hover:text-[#F1F5F9] p-1 cursor-pointer">

              <X className="w-4 h-4" />

            </button>

          </div>

        </div>

        <nav aria-label="Secciones de configuración" className="shrink-0 flex gap-1 overflow-x-auto border-b border-[#26323E] bg-[#0A111A] px-4 py-2">
          {([{id:"general",label:"General"},{id:"notion",label:"Notion y reportes"},{id:"dropbox",label:"Dropbox"},{id:"audio",label:"Audio"}]).map(section => (
            <button type="button" key={section.id} aria-pressed={settingsSection === section.id} aria-controls={"settings-" + section.id}
              onClick={() => {setSettingsSection(section.id); setSaveError("");}}
              className={"shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-colors " + (settingsSection === section.id ? "bg-cyan-950 text-cyan-200 ring-1 ring-cyan-700" : "text-slate-400 hover:bg-slate-800 hover:text-white")}>
              {section.label}
            </button>
          ))}
        </nav>
        {/* Form Body */}

        <div className="p-5 min-h-0 flex-1 overflow-y-auto space-y-4 text-xs text-[#CBD5E1] scrollbar-thin">

          {saveError&&<p role="alert" className="text-red-300">{saveError}</p>}

          <section id="settings-general" hidden={settingsSection !== "general"} className="space-y-4">
          <HelpGuideBanner
            slug="extension-navegador"
            prompt="¿Necesitas ayuda configurando ANFETA?"
            description="Consulta la guía de la extensión, tu usuario, posición de ventanas o atajos."
            buttonLabel="Guía de extensión"
            alert={Boolean(saveError)}
            extraSlugs={[
              { slug: "acceso-persona", label: "Usuario" },
              { slug: "posicion-modales", label: "Ventanas" },
              { slug: "atajos-teclado", label: "Atajos" },
            ]}
          />
          <p className="text-slate-400 leading-relaxed">Personaliza tu usuario, la posición de las ventanas y el acceso rápido.</p>
          <div className={settingsLayout === "horizontal" ? "grid grid-cols-1 lg:grid-cols-2 gap-4 items-start" : "space-y-4"}>
          <div className="space-y-4 min-w-0">
          {/* Identidad de Usuario en Windows */}

          <div className="space-y-1.5">

            <label className="font-semibold text-[#F1F5F9] flex items-center justify-between">

              <span className="flex items-center gap-2">

                <Key className="w-3.5 h-3.5 text-[#38BDF8]" />

                Usuario en este dispositivo

              </span>

              <span className="flex items-center gap-2">
                <HelpGuideLink slug="acceso-persona" glow={false} />
                <span className="text-[10px] font-mono text-[#38BDF8] bg-[#111822] px-2 py-0.5 rounded border border-[#223848]">
                  Tag: {userTag}
                </span>
              </span>

            </label>

            <select

              value={userTag}

              onChange={(e) => setUserTag(e.target.value)}

              className="w-full h-8 px-3 bg-[#080B0F] border border-[#26323E] rounded text-[#F1F5F9] text-xs focus:outline-none focus:border-[#00A8FF] cursor-pointer"

            >

              {USERS_LIST.map((u) => (

                <option key={u.tag} value={u.tag} className="bg-[#0F141A] text-[#F1F5F9] py-1">

                  {u.name} ({u.tag}) — {u.role}

                </option>

              ))}

            </select>

          </div>

          {/* Posición, altura y orientación de ventanas de actividades (Hover y Fijado) */}
          <div className="bg-[#131B26] border border-[#253549] rounded-xl p-3.5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-xs font-bold text-cyan-300 block">
                  Ventana de actividades (orientación y altura)
                </label>
                <p className="text-[10.5px] text-slate-400 mt-0.5 leading-relaxed">
                  Aplica a las tarjetas de actividades en el <b>Calendario</b> y <b>Resultados</b>, tanto al pasar el cursor (<b>hover</b>) como cuando la dejas <b>fijada</b>.
                </p>
              </div>
              <HelpGuideLink slug="posicion-modales" glow={false} />
            </div>

            {/* 1. Selector de Orientación: Horizontal (2 columnas) vs Vertical (1 columna) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-200 block">
                1. Orientación de la tarjeta
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => updateModalOrientation("horizontal")}
                  aria-pressed={modalOrientation === "horizontal"}
                  className={`p-2.5 rounded-lg border text-left transition cursor-pointer flex items-start gap-2.5 ${
                    modalOrientation === "horizontal"
                      ? "bg-cyan-950/70 border-cyan-400 text-cyan-100 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                      : "bg-[#0E1622] border-[#253549] text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {/* Mini icono visual 2 columnas */}
                  <div className="w-10 h-7 rounded border border-cyan-400/50 bg-[#080D14] p-0.5 grid grid-cols-2 gap-0.5 shrink-0 mt-0.5">
                    <div className="rounded-[2px] bg-cyan-500/35" />
                    <div className="rounded-[2px] bg-emerald-500/35" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold flex items-center gap-1.5">
                      <span>Horizontal (Ancha)</span>
                      <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        Laptop
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
                      Datos y WhatsApp a la izquierda; Checklist y Contenido a la derecha. Más cómoda en pantallas bajas.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => updateModalOrientation("vertical")}
                  aria-pressed={modalOrientation === "vertical"}
                  className={`p-2.5 rounded-lg border text-left transition cursor-pointer flex items-start gap-2.5 ${
                    modalOrientation === "vertical"
                      ? "bg-cyan-950/70 border-cyan-400 text-cyan-100 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                      : "bg-[#0E1622] border-[#253549] text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {/* Mini icono visual 1 columna */}
                  <div className="w-7 h-9 rounded border border-cyan-400/50 bg-[#080D14] p-0.5 flex flex-col gap-0.5 shrink-0">
                    <div className="h-2.5 rounded-[2px] bg-cyan-500/35" />
                    <div className="flex-1 rounded-[2px] bg-emerald-500/35" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold">Vertical (1 columna)</div>
                    <p className="text-[10px] text-slate-400 leading-snug mt-0.5">
                      Todo apilado con scroll interno. Ideal si trabajas en ventanas estrechas o monitores verticales.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* 2. Selector de Altura de apertura con descripción clara + vista previa en vivo */}
            <div className="space-y-2">
              <span className="text-[11px] font-semibold text-slate-200 block">
                2. Altura donde aparece la tarjeta al abrirse
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {([
                  {
                    mode: "below_bar" as const,
                    offset: 64,
                    title: "⬇ Debajo de la barra (64 px)",
                    desc: "Abre justo debajo del menú superior de ANFETA sin taparlo.",
                  },
                  {
                    mode: "top_high" as const,
                    offset: 8,
                    title: "⬆ Pegada arriba (8 px)",
                    desc: "Aprovecha toda la altura vertical en pantallas pequeñas.",
                  },
                  {
                    mode: "top" as const,
                    offset: 20,
                    title: "↗ Arriba con margen (20 px)",
                    desc: "Deja un pequeño respiro arriba manteniendo espacio para checks.",
                  },
                  {
                    mode: "center" as const,
                    offset: undefined,
                    title: "⏹ Centrada en pantalla",
                    desc: "Abre centrada verticalmente (modo clásico).",
                  },
                ]).map((preset) => {
                  const active = modalPosition === preset.mode;
                  return (
                    <button
                      key={preset.mode}
                      type="button"
                      onClick={() => updateModalPosition(preset.mode, preset.offset)}
                      aria-pressed={active}
                      className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                        active
                          ? "bg-cyan-950/70 border-cyan-400 text-cyan-100 shadow-[0_0_8px_rgba(34,211,238,0.2)]"
                          : "bg-[#0E1622] border-[#253549] text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      <div className="text-[11.5px] font-bold">{preset.title}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">{preset.desc}</div>
                    </button>
                  );
                })}
              </div>

              {/* Ajuste fino + mini vista previa visual en vivo */}
              <div className="bg-[#0B111A] border border-[#1E293B] rounded-lg p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                {/* Mini pantalla simulada en vivo */}
                <div
                  className="relative w-full sm:w-32 h-20 rounded-md border border-slate-700 bg-[#070B11] overflow-hidden shrink-0"
                  title="Vista previa aproximada de dónde y cómo abrirá la tarjeta"
                >
                  {/* Barra superior simulada de ANFETA */}
                  <div className="h-2.5 bg-slate-800/90 border-b border-slate-700/80 flex items-center gap-0.5 px-1">
                    <span className="w-1 h-1 rounded-full bg-cyan-400" />
                    <span className="w-4 h-1 rounded bg-slate-600" />
                  </div>
                  {/* Tarjeta simulada */}
                  <div
                    style={{
                      top:
                        modalPosition === "center"
                          ? "50%"
                          : `${Math.min(46, Math.max(3, Math.round((modalTopOffset / 220) * 40)))}px`,
                      transform: modalPosition === "center" ? "translate(-50%, -50%)" : "translateX(-50%)",
                    }}
                    className={`absolute left-1/2 rounded border border-cyan-400/80 bg-cyan-950/90 shadow-md transition-all duration-150 ${
                      modalOrientation === "horizontal"
                        ? "w-20 h-11 grid grid-cols-2 gap-0.5 p-0.5"
                        : "w-11 h-14 flex flex-col gap-0.5 p-0.5"
                    }`}
                  >
                    <div className="rounded-[1px] bg-cyan-400/35" />
                    <div className="rounded-[1px] bg-emerald-400/35 flex-1" />
                  </div>
                </div>

                {/* Slider de ajuste fino */}
                <div className="flex-1 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-200 font-medium flex items-center gap-1.5 flex-wrap">
                      <span>🎚️ Ajuste fino de altura:</span>
                      <span className="text-cyan-300 font-mono font-bold bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-800">
                        {modalPosition === "center" ? "Centrada" : `${modalTopOffset} px`}
                      </span>
                      {modalPosition === "custom" && (
                        <span className="text-[10px] text-emerald-400 font-semibold">(Personalizada)</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[10px] text-slate-400 font-mono">8px</span>
                    <input
                      type="range"
                      min="8"
                      max="220"
                      step="2"
                      value={modalTopOffset}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 8;
                        updateModalPosition("custom", val);
                      }}
                      className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    />
                    <span className="text-[10px] text-slate-400 font-mono">220px</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-snug">
                    También puedes cambiar entre <b>Vert / Horiz</b> directo en el encabezado de cualquier tarjeta abierta y arrastrarla libremente sin que se corte arriba.
                  </p>
                </div>
              </div>
            </div>
          </div>
          </div>

          <div className="space-y-4 min-w-0">
          {/* Complemento nativo Windows (Atajos Globales sin extensión) */}
          <CompanionHotkeysSection
            onRegisterSave={(fn) => {
              companionSaveRef.current = fn;
            }}
          />

          {/* Alternativa: Extensión del navegador */}

          <details className="rounded border border-slate-700 bg-slate-900/70 p-3 space-y-2.5" aria-label="Atajo global de ANFETA Web">

            <summary className="cursor-pointer font-semibold text-slate-300">Alternativa: Extensión del navegador (v1.1.10) y atajos internos</summary>

            <HelpGuideBanner
              slug="extension-navegador"
              prompt="¿Necesitas ayuda instalando la extensión o activando Global?"
              description="Sigue el paso a paso ilustrado para Chrome, Edge o Brave."
              buttonLabel="Consulta la guía"
              extraSlugs={[{ slug: "atajos-teclado", label: "Atajos sin extensión" }]}
            />

            <div className="rounded border border-emerald-800 bg-emerald-950/20 p-3 space-y-1"><div className="flex items-center justify-between gap-2"><strong>Sin extensión: atajos internos de módulos y acceso nativo de Windows</strong><HelpGuideLink slug="atajos-teclado" label="Guía atajos" /></div><p>Dentro de ANFETA (sin extensión): <kbd>Alt+C</kbd> o <kbd>Alt+Q</kbd> alternan Buscador ↔ Calendario, y <kbd>Alt+1</kbd> (Buscador), <kbd>Alt+2</kbd> (Calendario), <kbd>Alt+3</kbd> (Avance Diario), <kbd>Alt+4</kbd> (Mensajes), <kbd>Alt+5</kbd> (Recordatorios) cambian directo de módulo.</p><p>Para abrir/cambiar a la app desde Windows sin extensión: ancla ANFETA a la barra y usa Win + su número; Win + flecha abajo minimiza la ventana.</p></div>

            <details className="rounded border border-amber-800 p-3"><summary className="cursor-pointer">¿La extensión desapareció o dejó de responder?</summary><p>Una extensión descomprimida usa los archivos de la carpeta seleccionada: no muevas ni borres esa carpeta. Extrae el ZIP y ejecuta Preparar-carpeta.ps1 para copiarlo a %LOCALAPPDATA%\ANFETA\Extension. El script solo prepara archivos; después debes seleccionar esa carpeta en Cargar descomprimida. No desinstales la anterior antes de revisar sus atajos.</p><p>Si sigue listada: habilítala, pulsa Recargar y revisa Atajos de extensiones → Global. Usa el mismo perfil y mantén el navegador abierto. Que el service worker aparezca inactivo es normal: se reactiva al pulsar el atajo. Si realmente falta, revisa el perfil y las políticas del equipo; la app no puede reinstalarla automáticamente.</p></details>

            <aside className="rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-100"><strong>Elige «Global», no «En Chrome»</strong><p>Abre Atajos de extensiones en tu navegador. Junto a la combinación de ANFETA cambia el alcance a <b>Global</b>. Así funcionará aunque estés en otra aplicación.</p><div aria-label="Ejemplo del alcance del atajo" className="mt-2 flex flex-wrap gap-3 rounded bg-slate-950 p-3 font-mono"><span>ANFETA · Abrir / ocultar</span><span>Ctrl + Shift + 8</span><span className="rounded border border-emerald-500 px-2 text-emerald-300">Alcance: Global ✓</span></div><p className="mt-2 text-xs">Comprueba la combinación real asignada en tu navegador; el ejemplo puede variar. Prueba el atajo desde otra aplicación.</p></aside>

            <p><strong>Ctrl+Shift+8</strong> abre, enfoca o minimiza ANFETA; <strong>Ctrl+Shift+9</strong> alterna Buscador ↔ Calendario y <strong>Alt+Shift+M</strong> avanza al siguiente módulo. Requiere instalar la extensión y mantener el navegador ejecutándose.</p>

            <div className="flex flex-wrap items-center gap-2">
              <a href="/downloads/anfeta-hotkey.zip?v=1.1.10" download="anfeta-hotkey-1.1.10.zip" className="inline-block rounded bg-cyan-900 px-3 py-2 text-white">Descargar extensión v1.1.10</a>
              <HelpGuideLink slug="extension-navegador" label="Guía de instalación" className="py-1.5 px-2.5" />
            </div>

            <details className="text-slate-300"><summary className="cursor-pointer">Cómo instalarla</summary><ol className="list-decimal pl-5 space-y-1 mt-2"><li>Descarga el ZIP nuevo (v1.1.10) y extráelo en una carpeta permanente. No lo cargues directamente desde el ZIP.</li><li>Abre la página de extensiones de Chrome, Edge o Brave y activa Modo de desarrollador.</li><li>Pulsa Cargar descomprimida y selecciona la carpeta que contiene manifest.json (si ya la tenías, reemplaza los archivos y pulsa Recargar).</li><li>En Atajos de extensiones, verifica la combinación asignada y el alcance Global.</li><li>Usa el mismo perfil que tu sesión de ANFETA. Si la PWA no se puede detectar, se abrirá una ventana Web dedicada.</li></ol></details>

          </details>

          </div>
          </div>

          </section>
          <section id="settings-notion" hidden={settingsSection !== "notion"} className="space-y-4">
          <HelpGuideBanner
            slug="config-notion"
            prompt={
              (testStatus && !testStatus.ok) || (notionSyncStatus && !notionSyncStatus.ok)
                ? "¿Te atoraste conectando Notion?"
                : "¿Necesitas ayuda configurando Notion o reportes FTF?"
            }
            description="Consulta cómo validar el token, abrir en la app de Notion o configurar reportes."
            buttonLabel="Consulta la guía"
            alert={Boolean((testStatus && !testStatus.ok) || (notionSyncStatus && !notionSyncStatus.ok))}
            extraSlugs={[{ slug: "config-reportes-ftf", label: "Reportes FTF" }]}
          />
          <p className="text-slate-400 leading-relaxed">Conecta Notion y administra los enlaces de tus actividades. Los reportes por correo se gestionan por separado.</p>
          <div className="space-y-2.5 pt-2 border-t border-[#1C2735]">

            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Database className="w-3.5 h-3.5 text-[#A855F7]" />
                Conexión con Notion
              </span>
              <HelpGuideLink slug="config-notion" glow={false} />
            </div>

            <div className="space-y-1">

              <label className="block text-xs text-slate-300">Abrir actividades de Notion en

                <select value={notionOpenMode} onChange={e=>{setNotionOpenMode(e.target.value);try{localStorage.setItem('anfeta_notion_open_mode',e.target.value);}catch{setTestStatus({ok:false,msg:'No se pudo guardar la preferencia de apertura.'});}}} className="ml-2 rounded bg-slate-800 p-1"><option value="web">Navegador web</option><option value="desktop">Aplicación de Notion</option></select>

              </label>

              <p className="text-[10px] text-slate-400">Se guarda como predeterminado en este dispositivo. La aplicación requiere Notion instalado y permitir su apertura en el navegador.</p>

              <label className="text-[10.5px] text-[#94A3B8] block">

                Token de Notion {notionConfigured ? "· configurado en el servidor" : ""}:

              </label>

              <div className="flex gap-2">

                <input

                  type="password"

                  value={notionToken}

                  onChange={(e) => setNotionToken(e.target.value)}

                  placeholder={notionConfigured ? "Deja vacío para conservar la conexión actual" : "Pega el token de integración"}

                  className="flex-1 h-8 px-3 bg-[#080B0F] border border-[#26323E] rounded text-[#F1F5F9] font-mono text-[11px] focus:outline-none focus:border-[#38BDF8]"

                />

                <button

                  type="button"

                  onClick={handleTestToken}

                  disabled={isTestingToken}

                  className="px-3 h-8 bg-[#161F2C] hover:bg-[#1E2836] border border-[#26354A] text-[#38BDF8] text-[11px] font-semibold rounded shrink-0 transition-colors"

                >

                  {isTestingToken ? "Probando..." : "Probar"}

                </button>

                <button

                  type="button"

                  onClick={handleSyncNotion}

                  disabled={isSyncing}

                  className="px-3 h-8 bg-[#0C4A6E] hover:bg-[#0284C7] border border-[#38BDF8] text-white text-[11px] font-semibold rounded shrink-0 flex items-center gap-1 transition-colors"

                >

                  <RotateCw className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`} />

                  <span>Sincronizar</span>

                </button>

              </div>

              {notionSyncStatus && <div role="status" aria-live="polite" className={`p-2 rounded text-[11px] border ${notionSyncStatus.ok?'bg-[#10251B] border-[#4ADE80]/40 text-[#4ADE80]':'bg-[#2B1419] border-[#FB7185]/40 text-[#FB7185]'}`}>{notionSyncStatus.msg}</div>}

              {testStatus && (

                <div

                  className={`p-2 rounded text-[11px] font-medium ${

                    testStatus.ok

                      ? "bg-[#10251B] border border-[#4ADE80]/40 text-[#4ADE80]"

                      : "bg-[#2B1419] border border-[#FB7185]/40 text-[#FB7185]"

                  }`}

                >

                  {testStatus.msg}

                </div>

              )}

              <div className="pt-2">

                <label className="text-[10.5px] text-[#94A3B8] block">

                  Base de Datos Notion para Páginas y Subidas (NOTION_DATABASE_ID):

                </label>

                <input

                  type="text"

                  value={notionDatabaseId}

                  onChange={(e) => setNotionDatabaseId(e.target.value)}

                  placeholder="ID de base de datos (UUID o 32 caracteres hex)"

                  className="w-full h-8 px-3 bg-[#080B0F] border border-[#26323E] rounded text-[#F1F5F9] font-mono text-[11px] focus:outline-none focus:border-[#38BDF8] mt-1"

                />

                <p className="text-[10px] text-slate-400 mt-1">Requerido para crear páginas sin horario o subir lotes a Notion. También se puede configurar como NOTION_DATABASE_ID en el servidor.</p>

              </div>

              {/* Sincronización de Enlaces "Abrir en ANFETA" */}

              <div className="pt-2 border-t border-[#1C2735] space-y-2">

                <div className="flex items-center justify-between">

                  <span className="text-[11px] font-semibold text-[#F1F5F9] flex items-center gap-1.5">

                    <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />

                    Propiedad Notion: "Abrir en ANFETA"

                  </span>

                  <button

                    type="button"

                    onClick={handleBackfillLinks}

                    disabled={isBackfillingLinks}

                    className="px-2.5 py-1 bg-[#0369A1] hover:bg-[#0284C7] disabled:opacity-50 text-white text-[10.5px] font-medium rounded flex items-center gap-1 transition-colors cursor-pointer"

                    title="Verificar y completar automáticamente la propiedad Abrir en ANFETA en páginas de Notion"

                  >

                    <RefreshCw className={`w-3 h-3 ${isBackfillingLinks ? "animate-spin" : ""}`} />

                    <span>{isBackfillingLinks ? "Sincronizando enlaces..." : "Sincronizar enlaces en Notion"}</span>

                  </button>

                </div>

                <p className="text-[10px] text-slate-400">

                  Rellena y sincroniza automáticamente el enlace canónico directo (?activity=id) en la propiedad de tipo URL de Notion sin alterar títulos, fechas ni responsables.

                </p>

                {linkBackfillReport && (

                  <div className="p-2 rounded bg-[#0D1929] border border-[#1E3A5F] text-[10.5px] text-slate-200 space-y-1">

                    <div className="flex items-center gap-2 font-medium text-[#38BDF8]">

                      <span>✓ Sincronización completada:</span>

                      <span className="text-emerald-400 font-semibold">{linkBackfillReport.filled} completado{linkBackfillReport.filled === 1 ? '' : 's'}</span>

                      {linkBackfillReport.repaired > 0 && <span className="text-amber-400 font-semibold">{linkBackfillReport.repaired} reparado{linkBackfillReport.repaired === 1 ? '' : 's'}</span>}

                      <span className="text-slate-400">{linkBackfillReport.alreadyCorrect} ya al día</span>

                    </div>

                    {linkBackfillReport.errors?.length > 0 && (

                      <p className="text-rose-400 text-[10px]">

                        {linkBackfillReport.errors.length} error(es): {linkBackfillReport.errors[0]?.error}

                      </p>

                    )}

                  </div>

                )}

              </div>

            </div>

              <section className="rounded-xl border border-[#26384C] bg-[#111B27] p-4 space-y-3" aria-label="Reportes FTF">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-slate-100">Reportes y bitácora FTF</h4>
                  <div className="flex items-center gap-2">
                    <HelpGuideLink slug="config-reportes-ftf" glow={false} />
                    <span className="shrink-0 whitespace-nowrap rounded-full border border-cyan-800 bg-cyan-950/50 px-2 py-1 text-[10px] text-cyan-200">Gmail · sin dominio propio</span>
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">Reporte diario: lunes a viernes, 18:30. Reporte semanal: viernes, 18:30. Horario de CDMX; la ejecución puede demorarse.</p>
                {externalReports ? (
                  <div className="rounded-lg border border-[#29435A] bg-[#0B1520] p-3 text-[11px] leading-relaxed text-slate-300">
                    <strong className="text-cyan-200">Envío administrado fuera de ANFETA</strong>
                    <p className="mt-1">El remitente, los destinatarios y la contraseña de aplicación de Gmail se administran en la configuración del envío automático. No necesitas introducir claves aquí.</p>
                    <p className="mt-1 text-slate-400">Esta pantalla no comprueba el último envío. Consulta el historial del reporte para confirmar su entrega.</p>
                  </div>
                ) : <label className="block text-[11px] text-slate-400">Destinatarios de reportes locales
                  <input type="text" value={ftfEmailTo} onChange={e => setFtfEmailTo(e.target.value)} placeholder="correo@empresa.com, otro@empresa.com" className="mt-1 h-8 w-full rounded border border-[#26323E] bg-[#080B0F] px-3 text-slate-100" />
                </label>}
                <details className="rounded-lg border border-[#26323E] p-3">
                  <summary className="cursor-pointer text-[11px] font-medium text-slate-300">Publicar también en Notion (opcional)</summary>
                  <label className="mt-3 block text-[11px] text-slate-400">Página de bitácora en Notion
                    <input type="text" value={ftfJournalPageId} onChange={e => setFtfJournalPageId(e.target.value)} placeholder="Enlace o ID de la página" className="mt-1 h-8 w-full rounded border border-[#26323E] bg-[#080B0F] px-3 text-slate-100" />
                  </label>
                  <p className="mt-2 text-[10px] text-slate-500">Solo para publicar el corte en una página de Notion; no configura el correo.</p>
                </details>
              </section>
          </div>
          </section>
          <section id="settings-dropbox" hidden={settingsSection !== "dropbox"} className="space-y-4">
            <HelpGuideBanner
              slug="config-dropbox"
              prompt={
                (dropboxTestStatus && !dropboxTestStatus.ok) || cloudFolderError
                  ? "¿Te atoraste vinculando Dropbox?"
                  : "¿Necesitas ayuda configurando Dropbox?"
              }
              description="Consulta el paso a paso de autorización OAuth 2.0 y selección de carpeta remota."
              buttonLabel="Consulta la guía"
              alert={Boolean((dropboxTestStatus && !dropboxTestStatus.ok) || cloudFolderError)}
            />
            <p className="text-slate-400 leading-relaxed">Vincula tu cuenta y elige la carpeta que ANFETA consultará en Dropbox web.</p>
            {/* Dropbox Cloud API (Predeterminado) */}

            <div className="space-y-2 pt-2 border-t border-[#1C2735]">

              <div className="flex items-center justify-between">

                <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">

                  <Cloud className="w-3.5 h-3.5 text-[#38BDF8]" />

                  Dropbox web

                </span>

                <div className="flex items-center gap-2">
                  <HelpGuideLink slug="config-dropbox" glow={false} />
                  <span className="text-[10px] text-emerald-400 bg-emerald-950/60 border border-emerald-700/60 px-2 py-0.5 rounded font-mono">
                    Consulta en la nube
                  </span>
                </div>

              </div>

              {/* Selector de Carpeta Cloud */}

              <div className="space-y-1">

                <label className="text-[10.5px] text-[#94A3B8] flex items-center justify-between">

                  <span className="flex items-center gap-1">

                    <Folder className="w-3 h-3 text-[#38BDF8]" />

                    Carpeta Remota en Dropbox:

                  </span>

                  <button

                    type="button"

                    onClick={() => {

                      if (!showCloudFolderPicker) {

                        loadCloudFolders(cloudFolder === "/" ? "" : cloudFolder);

                      }

                      setShowCloudFolderPicker(!showCloudFolderPicker);

                    }}

                    className="text-[10px] text-[#38BDF8] hover:text-[#7DD3FC] underline cursor-pointer"

                  >

                    {showCloudFolderPicker ? "Ocultar explorador" : "📁 Explorar carpetas de Dropbox (API)..."}

                  </button>

                </label>

                <div className="flex gap-2">

                  <input

                    type="text"

                    value={cloudFolder}

                    onChange={(e) => setCloudFolder(e.target.value)}

                    placeholder="/DRX o /"
                    aria-label="Carpeta remota de Dropbox"

                    className="flex-1 h-8 px-3 bg-[#080B0F] border border-[#26323E] rounded text-[#F1F5F9] font-mono text-[11px] focus:outline-none focus:border-[#38BDF8]"

                  />

                  <button

                    type="button"

                    onClick={() => {

                      setShowCloudFolderPicker(true);

                      loadCloudFolders("");

                    }}

                    className="px-2.5 h-8 bg-[#161F2C] hover:bg-[#1E2836] border border-[#26354A] text-[#38BDF8] text-[11px] font-semibold rounded shrink-0 flex items-center gap-1 transition-colors cursor-pointer"

                    title="Explorar árbol de carpetas de Dropbox en vivo"

                  >

                    <Folder className="w-3 h-3" />

                    <span>Examinar...</span>

                  </button>

                  <button

                    type="button"

                    onClick={async () => {

                      setIsSyncingDropbox(true);

                      try {

                        const res = await fetch("/api/data", {

                          method: "POST",

                          headers: { "Content-Type": "application/json" },

                          body: JSON.stringify({

                            action: "sync-dropbox",

                            payload: {

                              folder: cloudFolder.trim() || "/DRX",

                              dropboxToken: dropboxToken.trim(),

                              dropboxPath: dropboxPath.trim(),

                            },

                          }),

                        });

                        const data = await res.json();

                        if (data.success) {

                          window.dispatchEvent(new CustomEvent("anfeta_data_refreshed", { detail: data }));

                          alert(data.message || `Indexados ${data.count} elementos desde Dropbox Cloud.`);

                        } else {

                          alert(`Error al indexar Dropbox: ${data.error}`);

                        }

                      } catch (e: any) {

                        alert(`Error: ${e.message}`);

                      } finally {

                        setIsSyncingDropbox(false);

                      }

                    }}

                    disabled={isSyncingDropbox}

                    className="px-3 h-8 bg-[#0C4A6E] hover:bg-[#0284C7] border border-[#38BDF8] text-white text-[11px] font-semibold rounded shrink-0 flex items-center gap-1 transition-colors cursor-pointer"

                    title="Indexar archivos desde Dropbox Cloud (API)"

                  >

                    <RotateCw className={`w-3 h-3 ${isSyncingDropbox ? "animate-spin" : ""}`} />

                    <span>Indexar Cloud</span>

                  </button>

                </div>

              </div>

              {/* Explorador interactivo de carpetas de Dropbox */}

              {showCloudFolderPicker && (

                <div className="rounded-xl border border-[#203348] bg-[#0A1018] p-3 space-y-2 text-xs">

                  <div className="flex items-center justify-between border-b border-[#1A2838] pb-2">

                    <div className="flex items-center gap-1 text-[11px] text-slate-300 overflow-x-auto scrollbar-none font-mono">

                      <button

                        type="button"

                        onClick={() => loadCloudFolders("")}

                        className="text-cyan-400 hover:underline cursor-pointer"

                      >

                        Dropbox /

                      </button>

                      {browseCloudPath

                        .split("/")

                        .filter(Boolean)

                        .map((part, idx, arr) => {

                          const subPath = "/" + arr.slice(0, idx + 1).join("/");

                          return (

                            <React.Fragment key={subPath}>

                              <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />

                              <button

                                type="button"

                                onClick={() => loadCloudFolders(subPath)}

                                className="text-cyan-300 hover:underline shrink-0 cursor-pointer"

                              >

                                {part}

                              </button>

                            </React.Fragment>

                          );

                        })}

                    </div>

                    <button

                      type="button"

                      onClick={() => {

                        setCloudFolder(browseCloudPath || "/");

                        setShowCloudFolderPicker(false);

                      }}

                      className="px-2.5 py-1 rounded bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold cursor-pointer shrink-0"

                    >

                      Usar esta carpeta

                    </button>

                  </div>

                  {loadingCloudFolders && (

                    <div className="py-4 text-center text-slate-400 text-xs flex items-center justify-center gap-2">

                      <RotateCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />

                      <span>Consultando carpetas en Dropbox API...</span>

                    </div>

                  )}

                  {cloudFolderError && (

                    <div className="flex items-center gap-1.5 p-2 rounded bg-rose-950/40 border border-rose-800/60 text-rose-300 text-[11px]">

                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />

                      <span>{cloudFolderError}</span>

                    </div>

                  )}

                  {!loadingCloudFolders && !cloudFolderError && cloudFolders.length === 0 && (

                    <div className="py-3 text-center text-slate-400 text-[11px]">

                      No hay subcarpetas en este nivel.

                    </div>

                  )}

                  {!loadingCloudFolders && !cloudFolderError && cloudFolders.length > 0 && (

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">

                      {cloudFolders.map((f) => (

                        <div

                          key={f.path}

                          className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[#0F1722] hover:bg-[#162335] border border-slate-800 transition-colors"

                        >

                          <button

                            type="button"

                            onClick={() => loadCloudFolders(f.path)}

                            className="flex items-center gap-1.5 text-left text-slate-200 hover:text-cyan-300 truncate cursor-pointer flex-1"

                            title={`Entrar a ${f.path}`}

                          >

                            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />

                            <span className="truncate">{f.name}</span>

                          </button>

                          <button

                            type="button"

                            onClick={() => {

                              setCloudFolder(f.path);

                              setShowCloudFolderPicker(false);

                            }}

                            className="px-2 py-0.5 rounded bg-cyan-950 border border-cyan-700/60 text-[10px] text-cyan-300 hover:bg-cyan-900 shrink-0 cursor-pointer"

                          >

                            Elegir

                          </button>

                        </div>

                      ))}

                    </div>

                  )}

                </div>

              )}

              {/* Conexión OAuth recomendada */}

              <div className="p-3 rounded-lg bg-[#0E1722] border border-[#23384D] space-y-2">

                <div className="flex items-center justify-between">

                  <span className="text-[11px] font-semibold text-[#F1F5F9] flex items-center gap-1.5">

                    <Cloud className="w-3.5 h-3.5 text-[#38BDF8]" />

                    Conexión Directa con Dropbox (OAuth 2.0)

                  </span>

                  <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1">

                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>

                    Renovación automática

                  </span>

                </div>

                <p className="text-[10.5px] text-[#94A3B8]">

                  Solicita el permiso en Dropbox mediante código de autorización sin necesidad de tokens manuales ni expiración de 4 horas.

                </p>

                <div className="flex items-center gap-2 pt-0.5">

                  <button

                    type="button"

                    onClick={() => setShowDropboxOAuthModal(true)}

                    className="px-3 py-1.5 bg-[#00A8FF] hover:bg-[#1FB6FF] text-[#080B0F] text-[11px] font-bold rounded flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"

                  >

                    <Key className="w-3 h-3" />

                    <span>{dropboxToken ? "Administrar / Re-vincular Dropbox" : "Conectar con Dropbox"}</span>

                  </button>

                  {dropboxToken && (

                    <button

                      type="button"

                      onClick={handleTestDropbox}

                      disabled={isTestingDropbox}

                      className="px-3 py-1.5 bg-[#161F2C] hover:bg-[#1E2836] border border-[#26354A] text-[#38BDF8] text-[11px] font-semibold rounded flex items-center gap-1.5 cursor-pointer transition-colors"

                    >

                      <RotateCw className={`w-3 h-3 ${isTestingDropbox ? "animate-spin" : ""}`} />

                      <span>{isTestingDropbox ? "Probando..." : "Probar Conexión"}</span>

                    </button>

                  )}

                </div>

              </div>

                {dropboxTestStatus && (

                  <div

                    className={`p-2 rounded text-[11px] font-medium ${

                      dropboxTestStatus.ok

                        ? "bg-[#10251B] border border-[#4ADE80]/40 text-[#4ADE80]"

                        : "bg-[#2B1419] border border-[#FB7185]/40 text-[#FB7185]"

                    }`}

                  >

                    {dropboxTestStatus.msg}

                  </div>

                )}

            </div>
          </section>
          {/* Audio WASAPI & Notifications */}

          <div id="settings-audio" hidden={settingsSection !== "audio"} className="space-y-3">
            <HelpGuideBanner
              slug="config-audio"
              prompt="¿No escuchas sonidos o notificaciones?"
              description="Revisa el volumen de prueba y la salida de audio en Windows paso a paso."
              buttonLabel="Consulta la guía"
            />

            <div className="flex items-center justify-between">

              <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">

                <Volume2 className="w-3.5 h-3.5 text-[#4ADE80]" />

                Sonidos y notificaciones

              </span>

              <div className="flex items-center gap-2">
                <HelpGuideLink slug="config-audio" glow={false} />
                <button onClick={openWindowsSoundSettings} className="text-[10px] text-[#38BDF8] hover:underline">
                  Panel Windows
                </button>
              </div>

            </div>

            <div className="flex items-center justify-between bg-[#131A22] p-2 rounded border border-[#223848]">

              <span className="text-[11px]">Volumen de prueba ({volume}%)</span>

              <div className="flex items-center gap-2">

                <input

                  type="range"

                  min="0"

                  max="100"

                  value={volume}
                  aria-label="Volumen del sonido de prueba"

                  onChange={(e) => setVolume(Number(e.target.value))}

                  className="w-20 accent-[#00A8FF]"

                />

                <button

                  type="button"

                  onClick={() => playTestChime(volume / 100)}
                  aria-label="Reproducir sonido de prueba"

                  className="px-2 py-0.5 bg-[#18212B] text-[#38BDF8] border border-[#2A3E50] rounded text-[10px]"

                >

                  Probar

                </button>

              </div>

            </div>

          </div>

        </div>

        {/* Footer */}

        <div className="shrink-0 p-3.5 border-t border-[#26323E] flex justify-end gap-2 bg-[#080B0F]">

          <button onClick={onClose} className="px-4 py-1.5 rounded text-[#94A3B8] hover:bg-[#131A22] text-xs">

            Cancelar

          </button>

          <button

            disabled={saving}

            onClick={handleSave}

            className="px-4 py-1.5 bg-[#00A8FF] hover:bg-[#1FB6FF] text-[#080B0F] text-xs font-bold rounded flex items-center gap-1"

          >

            <Check className="w-3.5 h-3.5" />

            <span>{saving ? "Guardando…" : "Guardar cambios"}</span>

          </button>

        </div>

      </div>

    </div>

      {/* Modal Conectar Dropbox OAuth (hermano independiente, fuera del backdrop de SettingsModal) */}

      <DropboxConnectModal

        isOpen={showDropboxOAuthModal}

        onClose={() => setShowDropboxOAuthModal(false)}

        onConnected={(info) => {

          setDropboxToken(info.token || "");

          setDropboxTestStatus({ ok: true, msg: `✓ Conectado a Dropbox: ${info.account}` });

        }}

        onDisconnected={() => {

          setDropboxToken("");

          setDropboxTestStatus(null);

        }}

      />

    </>

  );

}

