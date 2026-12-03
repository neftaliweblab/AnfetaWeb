"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Search,
  Calendar,
  MessageSquare,
  Bell,
  TrendingUp,
  Settings,
  X,
  LogOut,
  HelpCircle,
} from "lucide-react";
import { ActiveHostView } from "@/types/anfeta";
import { SearchPredictiveFlyout } from "./ResultsViewHost/SearchPredictiveFlyout";
import { buildPredictiveData } from "@/lib/searchPredictiveService";
import { TopBarUtilities } from "./TopBarUtilities";
import { HelpCenterModal } from "./HelpCenterModal";
import { HelpGuideLink } from "./HelpGuideLink";

interface TopBarProps {
  activeView: ActiveHostView;
  onSelectView: (view: ActiveHostView) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onClearSearch: () => void;
  onOpenSettings: () => void;
  onOpenAnnouncements?: () => void;
  onLogout?: () => void;
  onChangePerson?: () => void;
  currentUser?: string;
  unreadCount?: number;
  onTriggerAutomation?: () => void;
  searchIndex?: any[];
}

export function TopBar({
  activeView,
  onSelectView,
  searchQuery,
  onSearchChange,
  onClearSearch,
  onOpenSettings,
  onOpenAnnouncements,
  onLogout,
  onChangePerson,
  currentUser,
  unreadCount = 0,
  onTriggerAutomation,
  searchIndex = [],
}: TopBarProps) {
  const [isPredictiveOpen, setIsPredictiveOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const predictiveData = useMemo(() => {
    if (activeView === "calendar" || !isPredictiveOpen) {
      return { headerText: "", suggestions: [], savedSearches: [], hintText: "" };
    }
    return buildPredictiveData(searchQuery, searchIndex);
  }, [searchQuery, searchIndex, activeView, isPredictiveOpen]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsPredictiveOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="flex flex-col flex-shrink-0 z-50">
      {/* Barra Principal (Fila 1): Logo, Selector de usuario, Buscador amplio, Navegación y Sesión */}
      <header className="min-h-12 sm:h-14 h-auto bg-[#0F141A] border-b border-[#26323E] px-2 sm:px-4 py-1.5 sm:py-0 flex flex-wrap md:flex-nowrap items-center justify-between gap-1.5 sm:gap-2.5 select-none flex-shrink-0 max-w-full">
        {/* Logo ANFETA y Selector de Persona Activa */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <div
            className="flex items-center gap-2 cursor-pointer group"
            data-anfeta-view="results" onClick={() => onSelectView("results")}
            title="ANFETA - Productividad Ejecutiva"
          >
            <img
              src="/anfeta-logo.png"
              alt="ANFETA"
              className="w-7 h-7 rounded-md object-contain shadow-[0_0_12px_rgba(0,168,255,0.45)] group-hover:scale-105 transition-transform shrink-0"
            />
            <div className="hidden md:flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-[#00A8FF] via-[#38BDF8] to-[#4ADE80] drop-shadow-[0_0_12px_rgba(0,168,255,0.45)]">
                ANFETA
              </span>
              <span className="hidden 2xl:inline-block text-[10px] font-mono uppercase px-1 py-0.2 rounded bg-[#131A22] text-[#38BDF8] border border-[#223848]">
                v2.0
              </span>
            </div>
          </div>

          {onChangePerson && (
            <button
              onClick={onChangePerson}
              className="shrink-0 rounded border border-cyan-900 bg-slate-900/90 px-2 py-1 text-xs text-cyan-200 hover:bg-slate-800 transition-colors shadow-sm font-medium flex items-center gap-1"
              title="Cambiar persona activa"
            >
              <span className="truncate max-w-[80px] sm:max-w-[120px]">{currentUser || "Persona"}</span>
              <span className="text-[10px] text-cyan-400">▾</span>
            </button>
          )}
        </div>

        {/* Campo de Búsqueda Global Amplio (Máximo espacio disponible y nunca aplastado) */}
        {activeView !== "results" ? (
        <div
          ref={searchContainerRef}
          className="flex-1 min-w-[120px] sm:min-w-[160px] md:min-w-[200px] max-w-2xl relative"
        >
          <div className="relative flex items-center">
            <Search className="absolute left-3 w-4 h-4 text-[#94A3B8] shrink-0 pointer-events-none" />
            <input
              id="anfeta-search-input"
              type="text"
              value={searchQuery}
              onFocus={() => {
                if (activeView !== "calendar") setIsPredictiveOpen(true);
              }}
              onClick={() => {
                if (activeView !== "calendar") setIsPredictiveOpen(true);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Tab" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  setIsPredictiveOpen(false);
                  window.dispatchEvent(new Event("anfeta_focus_first_result"));
                } else if (e.key === "Escape") {
                  setIsPredictiveOpen(false);
                } else if (e.key === "Enter") {
                  setIsPredictiveOpen(false);
                }
              }}
              onChange={(e) => {
                onSearchChange(e.target.value);
                if (activeView !== "calendar") {
                  setIsPredictiveOpen(true);
                  onSelectView("results");
                }
              }}
              placeholder={
                activeView === "calendar"
                  ? "Filtrar calendario (título, persona...) · (Alt+C alternar vista)"
                  : "Buscar por término, ext:pdf, folder:dropbox... (Alt+C calendario)"
              }
              className="w-full h-9 pl-9 pr-8 bg-[#080B0F] text-[#F1F5F9] text-xs placeholder-[#64748B] rounded-lg border border-[#26323E] focus:border-[#00A8FF] focus:outline-none focus:ring-1 focus:ring-[#00A8FF] transition-all shadow-[0_0_10px_rgba(0,168,255,0.12)]"
            />
            {searchQuery && (
              <button
                onClick={onClearSearch}
                className="absolute right-2 p-1 text-[#94A3B8] hover:text-[#F1F5F9] transition-colors"
                title="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Panel Predictivo Flotante */}
          {activeView !== "calendar" && (
            <SearchPredictiveFlyout
              isOpen={isPredictiveOpen}
              onClose={() => setIsPredictiveOpen(false)}
              headerText={predictiveData.headerText}
              suggestions={predictiveData.suggestions}
              savedSearches={predictiveData.savedSearches}
              hintText={predictiveData.hintText}
              currentQuery={searchQuery}
              onApplyQuery={(newQ) => {
                onSearchChange(newQ);
                onSelectView("results");
              }}
            />
          )}
        </div>
        ) : (
          <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2 overflow-hidden">
            <span className="text-xs text-slate-400 font-mono hidden xl:inline truncate">
              <span className="text-cyan-400 font-semibold">Alt+C</span> / <span className="text-cyan-400 font-semibold">Alt+Q</span> alterna Buscador ↔ Calendario · <span className="text-cyan-400 font-semibold">Alt+1..5</span> cambia módulo
            </span>
            <HelpGuideLink slug="atajos-teclado" compact className="hidden xl:inline-flex" />
          </div>
        )}

        {/* Botones de Navegación Responsive (Iconos compactos en pantallas pequeñas/medianas) */}
        <nav className="flex items-center gap-1 min-w-0 overflow-x-auto scrollbar-none">
          <button
            data-anfeta-view="results" onClick={() => onSelectView("results")}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium border border-slate-700/50 shadow-sm hover:border-cyan-400 hover:shadow-[0_0_10px_#22d3ee44] transition-all shrink-0 ${
              activeView === "results"
                ? "bg-[#18212B] text-[#00A8FF] border border-[#00A8FF]/40 shadow-[0_0_8px_rgba(0,168,255,0.25)]"
                : "text-[#94A3B8] hover:bg-[#131A22] hover:text-[#E2E8F0]"
            }`}
            title="Buscador (Alt+C o Alt+Q alterna con Calendario · Alt+1)" aria-label="Buscador"
          >
            <Search className="w-4 h-4 shrink-0" />
            <span className="hidden lg:inline">Buscador</span>

          </button>

          <button
            data-anfeta-view="calendar" onClick={() => onSelectView("calendar")}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium border border-slate-700/50 shadow-sm hover:border-cyan-400 hover:shadow-[0_0_10px_#22d3ee44] transition-all shrink-0 ${
              activeView === "calendar"
                ? "bg-[#18212B] text-[#00A8FF] border border-[#00A8FF]/40 shadow-[0_0_8px_rgba(0,168,255,0.25)]"
                : "text-[#94A3B8] hover:bg-[#131A22] hover:text-[#E2E8F0]"
            }`}
            title="Calendario (Alt+C o Alt+Q alterna con Buscador · Alt+2)" aria-label="Calendario"
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span className="hidden lg:inline">Calendario</span>

          </button>

          <button
            data-anfeta-view="dailyProgress" onClick={() => onSelectView("dailyProgress")}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium border border-slate-700/50 shadow-sm hover:border-cyan-400 hover:shadow-[0_0_10px_#22d3ee44] transition-all shrink-0 ${
              activeView === "dailyProgress"
                ? "bg-[#18212B] text-[#4ADE80] border border-[#4ADE80]/40 shadow-[0_0_8px_rgba(74,222,128,0.25)]"
                : "text-[#94A3B8] hover:bg-[#131A22] hover:text-[#E2E8F0]"
            }`}
            title="Avance Diario (Alt+3 · Ctrl+Shift+J)" aria-label="Avance Diario"
          >
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Avance diario</span>

          </button>

          <button
            data-anfeta-view="messages" onClick={() => onSelectView("messages")}
            className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium border border-slate-700/50 shadow-sm hover:border-cyan-400 hover:shadow-[0_0_10px_#22d3ee44] transition-all shrink-0 ${
              activeView === "messages"
                ? "bg-[#18212B] text-[#00A8FF] border border-[#00A8FF]/40"
                : "text-[#94A3B8] hover:bg-[#131A22] hover:text-[#E2E8F0]"
            }`}
            title="Mensajes (Alt+4)" aria-label="Mensajes"
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Mensajes</span>

          </button>

          <button
            data-anfeta-view="reminders" onClick={() => onSelectView("reminders")}
            className={`relative flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded text-xs font-medium border border-slate-700/50 shadow-sm hover:border-cyan-400 hover:shadow-[0_0_10px_#22d3ee44] transition-all shrink-0 ${
              activeView === "reminders"
                ? "bg-[#18212B] text-[#A855F7] border border-[#A855F7]/40 shadow-[0_0_8px_rgba(168,85,247,0.25)]"
                : "text-[#94A3B8] hover:bg-[#131A22] hover:text-[#E2E8F0]"
            }`}
            title="Recordatorios (Alt+5)" aria-label="Recordatorios"
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Recordatorios</span>

            {unreadCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-[#FB7185] animate-pulse" />
            )}
          </button>
        </nav>

        {/* Acciones de Ayuda, Ajustes y Salir */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsHelpOpen(true)}
            title="¿Necesitas ayuda en algo? Consulta las 19 guías de ANFETA"
            aria-label="¿Necesitas ayuda en algo? Abrir Centro de Guías de ANFETA"
            className="anfeta-help-glow flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border border-cyan-400/75 bg-gradient-to-r from-cyan-500/20 via-sky-500/20 to-cyan-500/15 hover:from-cyan-500/30 hover:to-sky-500/30 text-cyan-100 text-xs font-bold transition-all cursor-pointer shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="hidden sm:inline">Ayuda</span>
          </button>

          <button
            onClick={onOpenSettings}
            title="Configuración general (Usuario, Extensión, Notion, Dropbox y Audio)"
            aria-label="Configuración general"
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-600/80 bg-[#141D28] hover:bg-[#1A2636] hover:border-cyan-400/70 text-slate-200 hover:text-cyan-200 text-xs font-semibold transition-all cursor-pointer shrink-0 shadow-sm"
          >
            <Settings className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="hidden lg:inline">Config</span>
          </button>

          {onLogout && (
            <button
              onClick={onLogout}
              title={currentUser ? `Cerrar sesión (${currentUser})` : "Cerrar sesión"}
              className="flex items-center gap-1 px-2 py-1 text-xs text-rose-400 hover:text-rose-200 hover:bg-rose-950/40 border border-rose-900/40 rounded transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline font-mono text-[11px]">{currentUser || "Salir"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Fila Secundaria (Sub-barra para vistas sin barra de pestañas o layout propio) */}
      {activeView !== "calendar" && activeView !== "results" && (
        <div className="h-8 bg-[#0A0E17] border-b border-[#1E2836] px-3 sm:px-4 flex items-center justify-end select-none shrink-0">
          <TopBarUtilities
            currentUser={currentUser}
            onTriggerAutomation={onTriggerAutomation}
            onOpenAnnouncements={onOpenAnnouncements}
          />
        </div>
      )}
      <HelpCenterModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
    </div>
  );
}
