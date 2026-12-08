"use client";

import { SearchChoice, type SearchChoiceOption } from "./SearchChoice";
import { BotLinks } from "./BotLinks";
import { SEARCH_SORTS, SEARCH_SORT_DESCRIPTIONS } from "@/lib/searchPresentation";
import { normalizePerson, PERSON_ALIASES } from "@/services/identityNormalizer";
import React, { useState, useRef, useEffect } from "react";
import {
  Check,
  User,
  RefreshCw,
  Loader2,
  Sparkles,
  ChevronDown,
  Cloud,
  Layers,
  Calendar,
  X,
  Eye,
  EyeOff,
  Columns,
  Bell,
} from "lucide-react";

export interface UserOption {
  code: string;
  name: string;
  email?: string;
}

interface SearchConfigRowProps {
  onResetFilters?:()=>void;
  // Ordenar
  resultSort?: string;
  onChangeResultSort?: (value: string) => void;
  // Persona
  currentUser?: string;
  onChangeCurrentUser?: (user: string) => void;
  // Mes
  selectedMonth: string;
  currentMonth?: string;
  onChangeMonth: (m: string) => void;
  // Agrupar
  groupBy: string;
  onChangeGroupBy: (group: string) => void;
  // Ocultar terminadas (3 Estados: none, finished, all)
  hideTerminated?: boolean;
  onToggleHideTerminated?: () => void;
  hideTerminatedMode?: "none" | "finished" | "all";
  onChangeHideTerminatedMode?: (mode: "none" | "finished" | "all") => void;
  // Cobros y Pagos
  billingFilter?: "include" | "exclude" | "only";
  onChangeBillingFilter?: (val: "include" | "exclude" | "only") => void;
  paymentFilter?: "include" | "exclude" | "only";
  onChangePaymentFilter?: (val: "include" | "exclude" | "only") => void;
  // Herramientas
  onSyncNotion?: () => Promise<void> | void;
  isSyncingNotion?: boolean;
  onOpenResponseCleanup?: () => void;
  onSyncDropbox?: () => Promise<void> | void;
  isSyncingDropbox?: boolean;
  onOpenHelp?: () => void;
  hasNotionToken?: boolean;
  hasDropboxToken?: boolean;
  onOpenSettings?: () => void;
  onOpenDropboxConnect?: () => void;
  selectedTag?: string;
  onChangeTag?: (tag: string) => void;
  customTag?: string;
  onChangeCustomTag?: (tag: string) => void;
  // Columnas visibles
  visibleCols?: { path: boolean; status: boolean; scheduledDate: boolean; modifiedDate: boolean };
  onToggleCol?: (col: "path" | "status" | "scheduledDate" | "modifiedDate") => void;
  onMaximizeNameCol?: () => void;
  onResetCols?: () => void;
  // Toggles de paneles
  isPendientesOpen: boolean;
  onTogglePendientes: () => void;
  pendingCount: number;
  reviewAlertCount?: number;
  isFiltersOpen: boolean;
  onToggleFilters: () => void;
  isDetailsOpen: boolean;
  onToggleDetails: () => void;
  // Zoom & Vista
  viewZoom: "list" | "small" | "medium" | "large";
  onChangeViewZoom: (zoom: "list" | "small" | "medium" | "large") => void;
  textScale?: string;
  onChangeTextScale?: (scale: string) => void;
  notification?: { type: "info" | "success" | "warning" | "error"; text: string } | null;
  onDismissNotification?: () => void;
}

const MONTHS = [
  "Todos",
  "01ENE",
  "02FEB",
  "03MAR",
  "04ABR",
  "05MAY",
  "06JUN",
  "07JUL",
  "08AGO",
  "09SEP",
  "10OCT",
  "11NOV",
  "12DIC",
];

const VIEW_ZOOM_LEVELS: ("list" | "small" | "medium" | "large")[] = [
  "list",
  "small",
  "medium",
  "large",
];

const VIEW_ZOOM_LABELS: Record<string, string> = {
  list: "Lista",
  small: "Pequeña",
  medium: "Mediana",
  large: "Grande",
};

const TEXT_SCALE_LEVELS = ["80%", "90%", "100%", "110%", "120%", "130%", "140%", "150%"];

function computeClampedDropdownLeft(
  anchorEl: HTMLElement | null,
  menuWidth: number,
  preferRight: boolean
): number | undefined {
  if (typeof window === "undefined" || !anchorEl) return undefined;
  const rect = anchorEl.getBoundingClientRect();
  const margin = 8;
  const effectiveWidth = Math.min(menuWidth, Math.max(180, window.innerWidth - margin * 2));
  const preferred = preferRight ? rect.width - effectiveWidth : 0;
  const minLeft = margin - rect.left;
  const maxLeft = window.innerWidth - margin - rect.left - effectiveWidth;
  return Math.round(Math.max(minLeft, Math.min(preferred, Math.max(minLeft, maxLeft))));
}

// 7 opciones de agrupación limpias, sin variantes híbridas ni exclusiones ocultas
const CLEAN_GROUP_OPTIONS = [
  { value: "none", label: "Ninguno", desc: "Lista continua ordenada por relevancia y activas primero" },
  { value: "database", label: "Base de datos", desc: "Separa Revisiones, Clientes, Dominios y demás bases" },
  { value: "domain", label: "Dominio / Persona", desc: "Agrupa por sitio web, dominio o persona" },
  { value: "status", label: "Estado", desc: "Por hacer, En revisión, Terminadas, Suspendidas" },
  { value: "person", label: "Responsable", desc: "Separado por cada ejecutor asignado" },
  { value: "project_type", label: "Tipo / área", desc: "WEB (.webs), ADS (.ads), SEO, Aplicación, Software..." },
  { value: "month", label: "Mes", desc: "Conserva todos los meses; actual primero" },
  { value: "completed", label: "Terminados / No terminados", desc: "Separa actividades pendientes/activas de las terminadas" },
];

function SearchConfigRowComponent({
  onResetFilters,
  resultSort = "scheduled-today",
  onChangeResultSort,
  currentUser,
  onChangeCurrentUser,
  selectedMonth,
  currentMonth,
  onChangeMonth,
  groupBy,
  onChangeGroupBy,
  hideTerminated = false,
  onToggleHideTerminated,
  hideTerminatedMode = "none",
  onChangeHideTerminatedMode,
  billingFilter = "include",
  onChangeBillingFilter,
  paymentFilter = "include",
  onChangePaymentFilter,
  onSyncNotion,
  isSyncingNotion = false,
  onOpenResponseCleanup,
  onSyncDropbox,
  isSyncingDropbox = false,
  onOpenHelp,
  hasNotionToken,
  hasDropboxToken,
  onOpenSettings,
  onOpenDropboxConnect,
  selectedTag = "Ninguno",
  onChangeTag,
  customTag,
  onChangeCustomTag,
  visibleCols,
  onToggleCol,
  onMaximizeNameCol,
  onResetCols,
  isPendientesOpen,
  onTogglePendientes,
  pendingCount,
  reviewAlertCount = 0,
  isFiltersOpen,
  onToggleFilters,
  isDetailsOpen,
  onToggleDetails,
  viewZoom,
  onChangeViewZoom,
  textScale = "100%",
  onChangeTextScale,
  notification,
  onDismissNotification,
}: SearchConfigRowProps) {
  const [showAgruparMenu, setShowAgruparMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showColsMenu, setShowColsMenu] = useState(false);
  const [menuLeft, setMenuLeft] = useState<{ agrupar?: number; tools?: number; cols?: number }>({});
  const agruparRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);

  const TEAM_USERS = [
    { code: "oosca", name: "Oscar" },
    { code: "eedwin", name: "Edwin" },
    { code: "nneft", name: "Neftali" },
    { code: "jjohn", name: "John" },
    { code: "kkarl", name: "Karla" },
    { code: "aandr", name: "Andrade" },
    { code: "bbria", name: "Brian" },
    { code: "ggena", name: "Genaro" },
    { code: "iisai", name: "Isaias" },
    { code: "ssote", name: "Sotelo" },
    { code: "aacal", name: "Acalli" },
  ];

  const scale = (() => {
    if (!textScale) return 1.0;
    const num = parseFloat(textScale.replace("%", "").trim());
    return !isNaN(num) && num > 0 ? num / 100 : 1.0;
  })();

  // Cerrar menús al hacer clic fuera o presionar Escape
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (agruparRef.current && !agruparRef.current.contains(event.target as Node)) {
        setShowAgruparMenu(false);
      }
      if (toolsRef.current && !toolsRef.current.contains(event.target as Node)) {
        setShowToolsMenu(false);
      }
      if (colsRef.current && !colsRef.current.contains(event.target as Node)) {
        setShowColsMenu(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setShowAgruparMenu(false);
        setShowToolsMenu(false);
        setShowColsMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!showAgruparMenu && !showToolsMenu && !showColsMenu) return;
    const updatePositions = () => {
      setMenuLeft({
        agrupar: showAgruparMenu ? computeClampedDropdownLeft(agruparRef.current, 256, false) : undefined,
        tools: showToolsMenu ? computeClampedDropdownLeft(toolsRef.current, 224, true) : undefined,
        cols: showColsMenu ? computeClampedDropdownLeft(colsRef.current, 240, true) : undefined,
      });
    };
    updatePositions();
    window.addEventListener("resize", updatePositions);
    return () => window.removeEventListener("resize", updatePositions);
  }, [showAgruparMenu, showToolsMenu, showColsMenu]);

  useEffect(()=>{if(showAgruparMenu){const frame=requestAnimationFrame(()=>agruparRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')?.focus());return()=>cancelAnimationFrame(frame);}},[showAgruparMenu]);
  const handleZoomOut = () => {
    const idx = VIEW_ZOOM_LEVELS.indexOf(viewZoom);
    if (idx > 0) onChangeViewZoom(VIEW_ZOOM_LEVELS[idx - 1]);
  };

  const handleZoomIn = () => {
    const idx = VIEW_ZOOM_LEVELS.indexOf(viewZoom);
    if (idx < VIEW_ZOOM_LEVELS.length - 1) onChangeViewZoom(VIEW_ZOOM_LEVELS[idx + 1]);
  };

  const textScaleOptions = TEXT_SCALE_LEVELS.includes(textScale)
    ? TEXT_SCALE_LEVELS
    : [...TEXT_SCALE_LEVELS, textScale].sort((a, b) => parseFloat(a) - parseFloat(b));
  const currentScaleIdx = textScaleOptions.indexOf(textScale);
  const stepTextScale = (delta: number) => {
    if (!onChangeTextScale || currentScaleIdx < 0) return;
    const nextIdx = Math.max(0, Math.min(textScaleOptions.length - 1, currentScaleIdx + delta));
    if (nextIdx !== currentScaleIdx) onChangeTextScale(textScaleOptions[nextIdx]);
  };

  // Label amigable para la opción de agrupación actual
  const currentAgruparLabel =
    CLEAN_GROUP_OPTIONS.find((opt) => opt.value === groupBy)?.label ||
    (groupBy.includes("domain") ? "Dominio" : groupBy === "project_type" || groupBy.includes("area") ? "Tipo / área" : groupBy);

  return (
    <div
      style={{
        minHeight: `${Math.round(32 * scale)}px`,
        paddingTop: `${Math.max(2, Math.round(3 * scale))}px`,
        paddingBottom: `${Math.max(2, Math.round(3 * scale))}px`,
      }}
      className="flex flex-wrap items-center justify-between px-3 bg-[#0F141C] border-y border-[#1E2836] select-none gap-2 transition-all relative z-20"
    >
      {/* FRANJA D: Controles de Trabajo Principales */}
      <div
        style={{ gap: `${Math.round(6 * scale)}px` }}
        className="flex flex-wrap items-center flex-1 min-w-0"
      >
        {/* 1. Ordenar */}
        <div className="flex shrink-0 items-center gap-1 text-xs text-cyan-300">
          <span style={{ fontSize: `${(10.5 * scale).toFixed(1)}px` }} className="text-slate-400">
            Ordenar:
          </span>
          <SearchChoice
            label="Orden de resultados"
            value={resultSort}
            onChange={(value) => onChangeResultSort?.(value)}
            scale={scale}
            description="Fecha por hacer es el horario del calendario. Última modificación indica cuándo se editó la página."
            options={SEARCH_SORTS.map(([value, label]) => ({
              value,
              label,
              description: SEARCH_SORT_DESCRIPTIONS[value],
              group: value.startsWith("scheduled")
                ? "Horario de trabajo"
                : value.startsWith("modified")
                ? "Edición de páginas"
                : "Otros órdenes",
            }))}
          />
          <button
            type="button"
            onClick={() => {
              if (resultSort === "name-asc") onChangeResultSort?.("name-desc");
              else if (resultSort === "name-desc") onChangeResultSort?.("name-asc");
              else onChangeResultSort?.("name-asc");
            }}
            style={{
              minHeight: `${Math.round(24 * scale)}px`,
              fontSize: `${(9.5 * scale).toFixed(1)}px`,
              padding: `0 ${Math.round(5 * scale)}px`,
            }}
            className="rounded border border-[#25466A] bg-[#14233A] text-cyan-300 hover:border-cyan-400 font-mono font-bold cursor-pointer transition-colors"
            title="Alternar orden rápido por Título (A-Z / Z-A)"
          >
            {resultSort === "name-desc" ? "Z→A" : "A→Z"}
          </button>
        </div>

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {/* 2. Persona */}
        <div style={{ gap: `${Math.round(4 * scale)}px` }} className="flex items-center shrink-0">
          <span
            style={{ fontSize: `${(10.5 * scale).toFixed(1)}px` }}
            className="text-slate-400 flex items-center gap-1"
          >
            <User style={{ width: `${Math.round(12 * scale)}px`, height: `${Math.round(12 * scale)}px` }} className="text-cyan-400" />
            Persona:
          </span>
          <select
            value={currentUser === "__all__" ? "__all__" : PERSON_ALIASES[normalizePerson(currentUser || "")]?.[0] || ""}
            onChange={(e) => onChangeCurrentUser?.(e.target.value)}
            style={{
              fontSize: `${(10.5 * scale).toFixed(1)}px`,
              minHeight: `${Math.round(25 * scale)}px`,
              padding: `${Math.round(1 * scale)}px ${Math.round(5 * scale)}px`,
            }}
            className="bg-[#141B26] text-[#38BDF8] font-bold border border-[#38BDF8]/60 hover:border-[#38BDF8] rounded focus:outline-none cursor-pointer"
            title="Filtrar resultados por persona; no cambia la sesión activa"
          >
            {TEAM_USERS.map((u) => (
              <option key={u.code} value={u.code}>
                👤 {u.name} ({u.code})
              </option>
            ))}
            <option value="__all__">🌐 Todas las personas</option>
          </select>
        </div>

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {/* 3. Mes */}
        <div style={{ gap: `${Math.round(4 * scale)}px` }} className="flex items-center shrink-0">
          <span style={{ fontSize: `${(10.5 * scale).toFixed(1)}px` }} className="text-slate-400">
            Mes:
          </span>
          <SearchChoice
            label="Filtrar por mes"
            value={selectedMonth}
            onChange={onChangeMonth}
            scale={scale}
            options={[
              {
                value: "Todos",
                label: "Todos · actual primero" + (currentMonth ? " (" + currentMonth + ")" : ""),
                description: "Muestra todos los meses sin ocultar históricos; el mes en curso aparece primero.",
              },
              ...MONTHS.filter((m) => m !== "Todos").map((m) => ({ value: m, label: m })),
            ]}
          />
        </div>

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {onResetFilters&&<button type="button" onClick={onResetFilters} className="shrink-0 rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300" title="Quitar filtros sin borrar la búsqueda">Restablecer filtros</button>}
        {/* 4. Agrupar (Menú Anclado Simplificado) */}
        <div ref={agruparRef} className="relative shrink-0" onKeyDown={event=>{
 if(!showAgruparMenu)return;
 const buttons=Array.from(agruparRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')||[]);
 const current=buttons.indexOf(document.activeElement as HTMLButtonElement);
 if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();}
 if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setShowAgruparMenu(false);agruparRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus();}
 }}>
          <button
            type="button"
            aria-haspopup="menu" aria-expanded={showAgruparMenu} onClick={() => setShowAgruparMenu(!showAgruparMenu)}
            style={{
              fontSize: `${(10.5 * scale).toFixed(1)}px`,
              minHeight: `${Math.round(25 * scale)}px`,
              padding: `0 ${Math.round(7 * scale)}px`,
              gap: `${Math.round(4 * scale)}px`,
            }}
            className="flex items-center rounded bg-[#162232] hover:bg-[#1E2E42] border border-cyan-700/80 text-cyan-300 font-semibold cursor-pointer transition shadow-sm"
            title="Organizar resultados visualmente sin filtrar datos"
          >
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            <span>Agrupar:</span>
            <span className="text-white font-normal">{currentAgruparLabel}</span>
            <ChevronDown className="w-3 h-3 text-slate-400 ml-0.5" />
          </button>

          {/* Popover Anclado */}
          {showAgruparMenu && (
            <div
              style={menuLeft.agrupar !== undefined ? { left: `${menuLeft.agrupar}px` } : undefined}
              className={`absolute ${menuLeft.agrupar === undefined ? "left-0" : ""} mt-1 w-64 max-w-[calc(100vw-16px)] bg-[#111722] border border-cyan-700/90 rounded-lg shadow-2xl z-50 p-1.5 animate-in fade-in select-none`}
            >
              <div className="px-2 py-1 text-[10px] font-bold text-cyan-400 uppercase tracking-wider border-b border-[#1E2A3C] mb-1 flex items-center justify-between">
                <span>Organizar resultados</span>
                <span className="text-slate-500 font-mono text-[9px]">Esc para cerrar</span>
              </div>
              <div className="space-y-0.5">
                {CLEAN_GROUP_OPTIONS.map((opt) => {
                  const isSelected = groupBy === opt.value || (opt.value === "none" && (!groupBy || groupBy === "none"));
                  return (
                    <button
                      key={opt.value}
                      role="menuitemradio" aria-checked={isSelected}
                      type="button"
                      onClick={() => {
                        onChangeGroupBy(opt.value);
                        setShowAgruparMenu(false);
                      }}
                      className={`w-full text-left px-2 py-1.5 rounded text-xs transition flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? "bg-cyan-950/80 text-white font-semibold border border-cyan-800"
                          : "text-slate-300 hover:bg-[#1A2536] hover:text-white"
                      }`}
                    >
                      <div>
                        <div className="font-medium text-[11px]">{opt.label}</div>
                        <div className="text-[10px] text-slate-400">{opt.desc}</div>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0 ml-2" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {/* 5. Control "Ocultar Terminadas / Finalizadas" (3 Estados) */}
        {(onChangeHideTerminatedMode || onToggleHideTerminated) && (
          <button
            type="button"
            onClick={() => {
              if (onChangeHideTerminatedMode) {
                const next =
                  hideTerminatedMode === "none"
                    ? "finished"
                    : hideTerminatedMode === "finished"
                    ? "all"
                    : "none";
                onChangeHideTerminatedMode(next);
              } else if (onToggleHideTerminated) {
                onToggleHideTerminated();
              }
            }}
            style={{
              fontSize: `${(10.5 * scale).toFixed(1)}px`,
              minHeight: `${Math.round(25 * scale)}px`,
              padding: `0 ${Math.round(8 * scale)}px`,
            }}
            className={`flex items-center gap-1 rounded font-medium border transition cursor-pointer ${
              hideTerminatedMode === "all" || (!hideTerminatedMode && hideTerminated)
                ? "bg-rose-950/80 text-rose-200 border-rose-600 shadow-sm"
                : hideTerminatedMode === "finished"
                ? "bg-amber-950/80 text-amber-200 border-amber-600 shadow-sm"
                : "bg-[#141B26] text-slate-300 hover:text-white border-[#24344A] hover:bg-[#1A2536]"
            }`}
            title="Alternar filtro: Mostrando todas -> Ocultando solo finalizadas (z / FIN) -> Ocultando todas las terminadas y FIN (TER + FIN)"
          >
            <span>
              {hideTerminatedMode === "all" || (!hideTerminatedMode && hideTerminated)
                ? "🚫"
                : hideTerminatedMode === "finished"
                ? "🔒"
                : "👁️"}
            </span>
            <span>
              {hideTerminatedMode === "all" || (!hideTerminatedMode && hideTerminated)
                ? "Ocultando todas (TER+FIN)"
                : hideTerminatedMode === "finished"
                ? "Ocultando finalizadas (z)"
                : "Mostrando todas"}
            </span>
          </button>
        )}

        {/* 6. Controles Ingresos y Egresos Independientes (3 Estados) */}
        {onChangeBillingFilter && onChangePaymentFilter && (
          <div className="flex items-center gap-1 bg-[#101722] p-0.5 rounded border border-[#202E42] shrink-0">
            {/* Ingresos */}
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400 font-medium px-1">Ingresos:</span>
              <button
                type="button"
                onClick={() => {
                  const next = billingFilter === "include" ? "only" : billingFilter === "only" ? "exclude" : "include";
                  onChangeBillingFilter(next);
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition cursor-pointer ${
                  billingFilter === "only"
                    ? "bg-emerald-600 text-white border-emerald-400 shadow-sm"
                    : billingFilter === "exclude"
                    ? "bg-rose-950 text-rose-300 border-rose-800"
                    : "bg-[#16202E] text-emerald-300 border-[#22354A] hover:bg-[#1D2B3E]"
                }`}
                title="Alternar filtro de ingresos (cobros): Incluir -> Solo -> Excluir"
              >
                {billingFilter === "only" ? "Solo" : billingFilter === "exclude" ? "Excluir" : "Incluir"}
              </button>
            </div>

            <div className="h-3 w-px bg-[#26354A] mx-0.5" />

            {/* Egresos */}
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-slate-400 font-medium px-1">Egresos:</span>
              <button
                type="button"
                onClick={() => {
                  const next = paymentFilter === "include" ? "only" : paymentFilter === "only" ? "exclude" : "include";
                  onChangePaymentFilter(next);
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition cursor-pointer ${
                  paymentFilter === "only"
                    ? "bg-amber-600 text-white border-amber-400 shadow-sm"
                    : paymentFilter === "exclude"
                    ? "bg-rose-950 text-rose-300 border-rose-800"
                    : "bg-[#16202E] text-amber-300 border-[#22354A] hover:bg-[#1D2B3E]"
                }`}
                title="Alternar filtro de egresos (pagos): Incluir -> Solo -> Excluir"
              >
                {paymentFilter === "only" ? "Solo" : paymentFilter === "exclude" ? "Excluir" : "Incluir"}
              </button>
            </div>
          </div>
        )}

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {/* 7. Menú Herramientas Técnicas Unificado */}
        <div ref={toolsRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setShowToolsMenu(!showToolsMenu)}
            style={{
              fontSize: `${(10.5 * scale).toFixed(1)}px`,
              minHeight: `${Math.round(25 * scale)}px`,
              padding: `0 ${Math.round(7 * scale)}px`,
            }}
            className="flex items-center gap-1 rounded bg-[#141B26] hover:bg-[#1C283A] text-slate-300 hover:text-white border border-[#24344A] cursor-pointer transition"
            title="Herramientas técnicas de sincronización y diagnóstico"
          >
            <span>⚙ Herramientas</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {showToolsMenu && (
            <div
              style={menuLeft.tools !== undefined ? { left: `${menuLeft.tools}px` } : undefined}
              className={`absolute ${menuLeft.tools === undefined ? "right-0" : ""} mt-1 w-56 max-w-[calc(100vw-16px)] bg-[#111722] border border-cyan-800 rounded-lg shadow-2xl z-50 p-1.5 text-xs space-y-1`}
            >
              <div className="px-2 py-1 text-[10px] font-bold uppercase text-cyan-400 border-b border-[#1E293B]">
                Acciones técnicas
              </div>
              {onSyncNotion && (
                <button
                  type="button"
                  onClick={() => {
                    onSyncNotion();
                    setShowToolsMenu(false);
                  }}
                  disabled={isSyncingNotion}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-[#1A2536] text-slate-300 hover:text-white flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    {isSyncingNotion ? <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" /> : <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />}
                    <span>{isSyncingNotion ? "Sincronizando..." : "Sincronizar Notion"}</span>
                  </span>
                  {hasNotionToken && <span className="text-[9px] text-emerald-400">OK</span>}
                </button>
              )}
              {onSyncDropbox && (
                <button
                  type="button"
                  onClick={() => {
                    onSyncDropbox();
                    setShowToolsMenu(false);
                  }}
                  disabled={isSyncingDropbox}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-[#1A2536] text-slate-300 hover:text-white flex items-center gap-2"
                >
                  <Cloud className="w-3.5 h-3.5 text-sky-400" />
                  <span>Sincronizar Dropbox</span>
                </button>
              )}
              {onOpenResponseCleanup && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenResponseCleanup();
                    setShowToolsMenu(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-[#1A2536] text-slate-300 hover:text-white flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Limpiar páginas [RESPUESTA]</span>
                </button>
              )}
              {onOpenHelp && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenHelp();
                    setShowToolsMenu(false);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded hover:bg-[#1A2536] text-slate-300 hover:text-white flex items-center gap-2 border-t border-[#1E293B] mt-1 pt-1"
                >
                  <span>🩺</span>
                  <span>Diagnóstico y atajos</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 8. Menú Visibilidad de Columnas (Path, Estado, Fechas) */}
        {visibleCols && onToggleCol && (
          <div ref={colsRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowColsMenu(!showColsMenu)}
              style={{
                fontSize: `${(10.5 * scale).toFixed(1)}px`,
                minHeight: `${Math.round(25 * scale)}px`,
                padding: `0 ${Math.round(7 * scale)}px`,
              }}
              className={`flex items-center gap-1 rounded border transition cursor-pointer ${
                (!visibleCols.path || !visibleCols.status || !visibleCols.scheduledDate || !visibleCols.modifiedDate)
                  ? "bg-amber-950/40 hover:bg-amber-900/60 text-amber-300 border-amber-700/80 shadow-xs"
                  : "bg-[#141B26] hover:bg-[#1C283A] text-slate-300 hover:text-white border-[#24344A]"
              }`}
              title="Configurar columnas visibles en la lista de resultados (Path, Estado, Fechas)"
            >
              <Eye className="w-3.5 h-3.5 text-cyan-400" />
              <span>Columnas</span>
              {(!visibleCols.path || !visibleCols.status || !visibleCols.scheduledDate || !visibleCols.modifiedDate) && (
                <span className="text-[9.5px] font-mono font-bold bg-amber-500/20 text-amber-300 px-1 rounded">
                  {[visibleCols.path, visibleCols.status, visibleCols.scheduledDate, visibleCols.modifiedDate].filter(Boolean).length}/4
                </span>
              )}
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {showColsMenu && (
              <div
                style={menuLeft.cols !== undefined ? { left: `${menuLeft.cols}px` } : undefined}
                className={`absolute ${menuLeft.cols === undefined ? "right-0" : ""} mt-1 w-60 max-w-[calc(100vw-16px)] bg-[#111722] border border-cyan-800 rounded-lg shadow-2xl z-50 p-2 space-y-1 text-xs animate-in fade-in`}
              >
                <div className="flex items-center justify-between px-1 pb-1 border-b border-[#1E293B]">
                  <span className="text-[10px] font-mono font-bold uppercase text-cyan-400">
                    Columnas visibles
                  </span>
                  <span className="text-[9.5px] text-slate-400 font-mono">
                    {[visibleCols.path, visibleCols.status, visibleCols.scheduledDate, visibleCols.modifiedDate].filter(Boolean).length} activas
                  </span>
                </div>

                {[
                  { key: "path" as const, label: "Path / Base Notion", desc: "Ruta o base de datos de origen" },
                  { key: "status" as const, label: "Estado actualización", desc: "Badge de estado y comprensión" },
                  { key: "scheduledDate" as const, label: "Fecha por hacer", desc: "Horario asignado en calendario" },
                  { key: "modifiedDate" as const, label: "Fecha modificada", desc: "Última fecha de edición en Notion" },
                ].map(({ key, label, desc }) => {
                  const isVis = visibleCols[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onToggleCol(key)}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-[#1A2536] text-left transition cursor-pointer group"
                      title={desc}
                    >
                      <div className="min-w-0 pr-2">
                        <div className={`font-medium ${isVis ? "text-slate-200" : "text-slate-500 line-through"}`}>
                          {label}
                        </div>
                        <div className="text-[9.5px] text-slate-400 truncate">
                          {desc}
                        </div>
                      </div>
                      <div
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                          isVis
                            ? "bg-cyan-600 border-cyan-400 text-white shadow-xs"
                            : "border-slate-600 bg-slate-900/50 text-transparent"
                        }`}
                      >
                        {isVis ? <Check className="w-3 h-3 stroke-[3]" /> : <EyeOff className="w-2.5 h-2.5 text-slate-500" />}
                      </div>
                    </button>
                  );
                })}

                <div className="pt-1.5 border-t border-[#1E293B] mt-1 space-y-1">
                  {onMaximizeNameCol && (
                    <button
                      type="button"
                      onClick={() => {
                        onMaximizeNameCol();
                        setShowColsMenu(false);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[#1A2536] text-cyan-300 hover:text-cyan-200 text-[11px] font-medium transition cursor-pointer flex items-center justify-between"
                      title="Oculta las columnas opcionales para maximizar el ancho del Nombre y Título"
                    >
                      <span>Maximizar columna Nombre</span>
                      <span className="text-[10px] text-cyan-400/80">⤢</span>
                    </button>
                  )}
                  {onResetCols && (
                    <button
                      type="button"
                      onClick={() => {
                        onResetCols();
                        setShowColsMenu(false);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[#1A2536] text-slate-400 hover:text-slate-200 text-[11px] transition cursor-pointer flex items-center justify-between"
                      title="Restablecer todas las columnas a visibles"
                    >
                      <span>Restablecer todas</span>
                      <span className="text-[10px] text-slate-500">↺</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lado Derecho: Conmutadores de Paneles y Nivel de Vista */}
      <div style={{ gap: `${Math.round(6 * scale)}px` }} className="flex flex-wrap items-center shrink-0">
        {/* Accesos a los bots de Grok */}
        <BotLinks currentUser={currentUser} scale={scale} />

        {/* Toggle Pendientes */}
        <button
          type="button"
          onClick={onTogglePendientes}
          style={{
            fontSize: `${(10.5 * scale).toFixed(1)}px`,
            minHeight: `${Math.round(25 * scale)}px`,
            padding: `0 ${Math.round(6 * scale)}px`,
          }}
          className={`flex items-center gap-1 rounded font-medium border transition cursor-pointer ${
            reviewAlertCount > 0
              ? isPendientesOpen
                ? "bg-amber-950/90 text-amber-200 border-amber-400/80 shadow-[0_0_12px_rgba(245,158,11,0.28)]"
                : "bg-amber-950/75 text-amber-200 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.35)] animate-pulse"
              : isPendientesOpen
              ? "bg-cyan-950 text-cyan-300 border-cyan-800 shadow-sm"
              : "bg-[#121822] text-slate-400 hover:text-white border-[#202E42]"
          }`}
          title={
            reviewAlertCount > 0
              ? `${reviewAlertCount} pendiente(s) o video(s) por revisar para completar`
              : "Abrir o cerrar panel de Pendientes"
          }
        >
          {reviewAlertCount > 0 && <Bell className="w-3 h-3 text-amber-300 animate-bounce shrink-0" />}
          <span>📌 Pendientes</span>
          <span
            className={`text-[10px] font-bold px-1 rounded font-mono ${
              reviewAlertCount > 0
                ? "bg-amber-400 text-slate-950"
                : "bg-[#1C283A] text-slate-300"
            }`}
          >
            {pendingCount}
          </span>
          {reviewAlertCount > 0 && (
            <span className="text-[9px] font-bold text-amber-300 font-mono">
              · {reviewAlertCount} rev
            </span>
          )}
        </button>

        {/* Toggle Filtros Rápidos */}
        <button
          type="button"
          onClick={onToggleFilters}
          style={{
            fontSize: `${(10.5 * scale).toFixed(1)}px`,
            minHeight: `${Math.round(25 * scale)}px`,
            padding: `0 ${Math.round(6 * scale)}px`,
          }}
          className={`flex items-center gap-1 rounded font-medium border transition cursor-pointer ${
            isFiltersOpen
              ? "bg-cyan-950 text-cyan-300 border-cyan-800 shadow-sm"
              : "bg-[#121822] text-slate-400 hover:text-white border-[#202E42]"
          }`}
          title="Abrir o cerrar panel de Filtros y Búsquedas Rápidas"
        >
          <span>⚡ Filtros</span>
        </button>

        {/* Toggle Detalles / Agenda */}
        <button
          type="button"
          onClick={onToggleDetails}
          style={{
            fontSize: `${(10.5 * scale).toFixed(1)}px`,
            minHeight: `${Math.round(25 * scale)}px`,
            padding: `0 ${Math.round(6 * scale)}px`,
          }}
          className={`flex items-center gap-1 rounded font-medium border transition cursor-pointer ${
            isDetailsOpen
              ? "bg-cyan-950 text-cyan-300 border-cyan-800 shadow-sm"
              : "bg-[#121822] text-slate-400 hover:text-white border-[#202E42]"
          }`}
          title="Abrir o cerrar panel de Detalles y Calendario Individual"
        >
          <span>📖 Detalles</span>
        </button>

        <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />

        {/* Vista: - [Lista] + */}
        <div style={{ gap: `${Math.round(3 * scale)}px` }} className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleZoomOut}
            style={{
              width: `${Math.round(20 * scale)}px`,
              height: `${Math.round(22 * scale)}px`,
              fontSize: `${(11 * scale).toFixed(1)}px`,
            }}
            className="flex items-center justify-center rounded bg-[#161F2C] border border-[#26354A] text-[#CBD5E1] hover:text-[#38BDF8] font-bold cursor-pointer"
            title="Reducir tamaño de lista"
          >
            −
          </button>
          <span
            style={{
              fontSize: `${(10 * scale).toFixed(1)}px`,
              minWidth: `${Math.round(48 * scale)}px`,
              padding: `${Math.round(2 * scale)}px ${Math.round(4 * scale)}px`,
            }}
            className="rounded bg-[#161F2C] border border-[#26354A] text-[#FFFFFF] font-medium text-center"
          >
            {VIEW_ZOOM_LABELS[viewZoom] || "Lista"}
          </span>
          <button
            type="button"
            onClick={handleZoomIn}
            style={{
              width: `${Math.round(20 * scale)}px`,
              height: `${Math.round(22 * scale)}px`,
              fontSize: `${(11 * scale).toFixed(1)}px`,
            }}
            className="flex items-center justify-center rounded bg-[#161F2C] border border-[#26354A] text-[#CBD5E1] hover:text-[#38BDF8] font-bold cursor-pointer"
            title="Aumentar tamaño de lista"
          >
            +
          </button>
        </div>

        {/* Texto rápido: A− [100% ▾] A+ */}
        {onChangeTextScale && (
          <>
            <div className="h-4 w-px bg-[#26354A] mx-0.5 shrink-0" />
            <div
              style={{ gap: `${Math.round(3 * scale)}px` }}
              className="flex items-center shrink-0"
              title="Configuración rápida de tamaño de texto en buscador y resultados"
            >
              <span
                style={{ fontSize: `${(10 * scale).toFixed(1)}px` }}
                className="text-slate-400 font-semibold hidden sm:inline"
              >
                Texto:
              </span>
              <button
                type="button"
                onClick={() => stepTextScale(-1)}
                disabled={currentScaleIdx <= 0}
                style={{
                  minWidth: `${Math.round(24 * scale)}px`,
                  height: `${Math.round(22 * scale)}px`,
                  fontSize: `${(10.5 * scale).toFixed(1)}px`,
                  padding: `0 ${Math.round(4 * scale)}px`,
                }}
                className="flex items-center justify-center rounded bg-[#161F2C] border border-[#26354A] text-[#CBD5E1] hover:text-[#38BDF8] disabled:opacity-40 font-bold cursor-pointer"
                title="Reducir tamaño de texto"
              >
                A−
              </button>
              <select
                aria-label="Tamaño de texto"
                value={textScaleOptions.includes(textScale) ? textScale : "100%"}
                onChange={(e) => onChangeTextScale(e.target.value)}
                style={{
                  fontSize: `${(10 * scale).toFixed(1)}px`,
                  height: `${Math.round(22 * scale)}px`,
                  padding: `0 ${Math.round(4 * scale)}px`,
                }}
                className={`rounded border font-semibold text-center focus:outline-none cursor-pointer ${
                  textScale !== "100%"
                    ? "bg-cyan-950/70 border-cyan-500/70 text-cyan-200"
                    : "bg-[#161F2C] border-[#26354A] text-[#FFFFFF]"
                }`}
                title="Cambiar escala de texto (80% a 150%)"
              >
                {textScaleOptions.map((opt) => (
                  <option key={opt} value={opt} className="bg-[#0F141C] text-white">
                    {opt}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => stepTextScale(1)}
                disabled={currentScaleIdx >= textScaleOptions.length - 1}
                style={{
                  minWidth: `${Math.round(24 * scale)}px`,
                  height: `${Math.round(22 * scale)}px`,
                  fontSize: `${(10.5 * scale).toFixed(1)}px`,
                  padding: `0 ${Math.round(4 * scale)}px`,
                }}
                className="flex items-center justify-center rounded bg-[#161F2C] border border-[#26354A] text-[#CBD5E1] hover:text-[#38BDF8] disabled:opacity-40 font-bold cursor-pointer"
                title="Aumentar tamaño de texto"
              >
                A+
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const SearchConfigRow = React.memo(SearchConfigRowComponent);
