"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  ExternalLink,
  HelpCircle,
  LayoutGrid,
  Search,
  X,
} from "lucide-react";
import {
  HELP_GUIDE_CATEGORIES,
  HELP_GUIDES_BOARD_URL,
  HELP_GUIDES_LIST,
  HELP_GUIDES_MASTER_URL,
  type HelpGuideEntry,
} from "@/lib/helpGuides";
import { openNotionPage } from "@/services/windowsIntegration";

interface HelpCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function HelpCenterModal({ isOpen, onClose }: HelpCenterModalProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  const grouped = useMemo(() => {
    const q = query
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    const matches = (entry: HelpGuideEntry) => {
      if (!q) return true;
      const haystack = [
        entry.slug,
        entry.title,
        entry.shortLabel,
        entry.summary,
        entry.category,
        ...entry.keywords,
      ]
        .join(" ")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      return haystack.includes(q);
    };

    return HELP_GUIDE_CATEGORIES.map((category) => ({
      category,
      items: HELP_GUIDES_LIST.filter(
        (entry) => entry.category === category && matches(entry)
      ),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  const totalMatches = useMemo(
    () => grouped.reduce((acc, g) => acc + g.items.length, 0),
    [grouped]
  );

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[550] flex items-start justify-center bg-black/75 backdrop-blur-xs p-4 pt-6 sm:pt-10 overflow-y-auto select-none"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="anfeta-help-center-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86dvh] flex flex-col rounded-2xl border border-cyan-800/70 bg-[#0B121B] text-slate-200 shadow-2xl overflow-hidden"
      >
        {/* Cabecera */}
        <header className="px-5 py-4 bg-[#0F1722] border-b border-[#1E2D40] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="anfeta-help-center-title"
                className="text-sm font-bold text-white flex items-center gap-2"
              >
                <span>Centro de Guías y Ayuda de ANFETA</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800">
                  {HELP_GUIDES_LIST.length} guías
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Tutoriales paso a paso en Notion para instalación, configuración y permisos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar Centro de Ayuda"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Accesos principales (Máster y Tablero) + Buscador */}
        <div className="px-5 py-3 bg-[#0D1520] border-b border-[#1E2D40] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNotionPage(HELP_GUIDES_MASTER_URL)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/50 text-cyan-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-cyan-300" />
              <span>Abrir Guía Máster (Índice)</span>
              <ExternalLink className="w-3 h-3 opacity-75" />
            </button>
            <button
              type="button"
              onClick={() => openNotionPage(HELP_GUIDES_BOARD_URL)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-sky-300" />
              <span>Abrir Tablero de Guías</span>
              <ExternalLink className="w-3 h-3 opacity-75" />
            </button>
          </div>

          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar guía (ej. extensión, dropbox, whatsapp, zoom, pwa, logs, plantillas)..."
              className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#080C12] border border-[#243447] text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Lista categorizada */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5 scrollbar-thin">
          {totalMatches === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 space-y-2">
              <p>No se encontraron guías para &ldquo;{query}&rdquo;.</p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-cyan-300 hover:underline cursor-pointer"
              >
                Ver las {HELP_GUIDES_LIST.length} guías
              </button>
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.category} className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/90 px-1">
                  {group.category}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {group.items.map((item) => (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => openNotionPage(item.url)}
                      className="group text-left p-3 rounded-xl border border-[#1E2E42] bg-[#101926] hover:bg-[#142235] hover:border-cyan-500/60 transition-all cursor-pointer flex items-start justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-semibold text-slate-100 group-hover:text-cyan-200 leading-snug">
                          {item.title}
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                          {item.summary}
                        </p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-300 shrink-0 mt-0.5 transition-colors" />
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pie */}
        <footer className="px-5 py-2.5 bg-[#080C12] border-t border-[#1E2D40] flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span>
            Respeta tu preferencia de apertura en Notion (Web o App de escritorio).
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded border border-slate-700 hover:bg-slate-800 text-slate-200 cursor-pointer"
          >
            Cerrar
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
