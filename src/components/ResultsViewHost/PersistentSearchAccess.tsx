"use client";
import React, { useState, useEffect } from 'react';
import { ACTIVITY_TAGS, buildPersonWorkQuery } from '@/services/activityTags';
import { NotionQuickAccessChips } from '@/components/NotionQuickAccessChips';
import { DATABASE_SCOPES } from './ScopePillsRow';
import { Database } from 'lucide-react';

export function personWorkQuery(person: string, priorities = ['00', '11', '22', '33'], includeReview = true) {
  return buildPersonWorkQuery(person, priorities, includeReview);
}

export function PersistentSearchAccess({
  onSearch,
  currentUser = '',
  selectedScope = 'Notion',
  onSelectScope,
  dominantScope = null,
}: {
  onSearch: (query: string) => void;
  currentUser?: string;
  selectedScope?: string;
  onSelectScope?: (scope: string) => void;
  dominantScope?: { scopeId?: string; label: string; count: number; share: number } | null;
}) {
  const defaults = { priorities: ['00', '11', '22', '33'], includeReview: true };
  const [selection, setSelection] = useState(defaults);

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('anfeta_work_priorities:' + currentUser) || 'null');
      setSelection(raw && Array.isArray(raw.priorities) ? {
        priorities: raw.priorities.filter((p: string) => defaults.priorities.includes(p)),
        includeReview: raw.includeReview !== false
      } : defaults);
    } catch {
      setSelection(defaults);
    }
  }, [currentUser]);

  function saveSelection(next: typeof defaults) {
    setSelection(next);
    try {
      localStorage.setItem('anfeta_work_priorities:' + currentUser, JSON.stringify(next));
    } catch {}
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Accesos rápidos permanentes">
      <div className="flex flex-wrap items-center gap-1 rounded-md border border-[#1E2A38] bg-[#0E1520] px-1.5 py-0.5">
      <span className="text-[10px] text-slate-400 font-medium">Equipo:</span>
      <details className="relative text-[10px]">
        <summary className="cursor-pointer rounded border border-slate-700 px-1.5 py-1 text-cyan-300">Prioridades ▾</summary>
        <fieldset className="absolute top-full z-40 mt-1 w-52 space-y-2 rounded-lg border border-slate-700 bg-slate-950 p-3 shadow-xl">
          <legend className="sr-only">Incluir en la siguiente búsqueda</legend>
          <p className="text-slate-400">Se aplican al próximo acceso por persona.</p>
          {[
            ['00', 'Urgentes'],
            ['11', 'Primarias'],
            ['22', 'Secundarias'],
            ['33', 'Usar / practicar']
          ].map(([code, label]) => (
            <label key={code} className="flex items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={selection.priorities.includes(code)}
                onChange={e => saveSelection({
                  ...selection,
                  priorities: e.target.checked
                    ? [...selection.priorities, code].sort()
                    : selection.priorities.filter(p => p !== code)
                })}
              />
              {code} · {label}
            </label>
          ))}
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={selection.includeReview}
              onChange={e => saveSelection({ ...selection, includeReview: e.target.checked })}
            />
            Revisiones recibidas · 000
          </label>
        </fieldset>
      </details>

      {/* Botones de colaboradores */}
      {Object.keys(ACTIVITY_TAGS).map(person => (
        <button
          key={person}
          type="button"
          title={`${person} · abrir o recuperar su búsqueda de trabajo`}
          aria-label={`Abrir trabajo de ${person} en una pestaña`}
          disabled={!selection.priorities.length && !selection.includeReview}
          onClick={() => onSearch(personWorkQuery(person, selection.priorities, selection.includeReview))}
          className="rounded-md border border-cyan-900 bg-cyan-950/40 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:border-cyan-400 cursor-pointer"
        >
          {person}
        </button>
      ))}
      </div>

      {/* Filtros rápidos de Bases (BD) para filtrar resultados sin salir */}
      {onSelectScope && (
        <div
          className="flex flex-wrap items-center gap-1 rounded-md border border-[#1E2A38] bg-[#0E1520] px-1.5 py-0.5"
          role="group"
          aria-label="Filtrar por base de datos"
        >
          <span className="text-[10px] text-cyan-300/80 font-medium">Filtrar BD:</span>
          {DATABASE_SCOPES.map((item) => {
            const isSelected = selectedScope === item.id;
            const isDominant = Boolean(!isSelected && dominantScope?.scopeId && dominantScope.scopeId === item.id);
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectScope(isSelected ? 'Notion' : item.id)}
                title={isSelected ? `Quitar filtro de ${item.label}` : item.tooltip}
                className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#0284C7] border-[#38BDF8] text-white font-bold shadow-[0_0_8px_rgba(2,132,199,0.4)]'
                    : isDominant
                    ? 'bg-[#082436] border-cyan-400/80 text-[#E0F2FE] hover:bg-[#0D354D]'
                    : 'border-[#26354A] bg-[#161F2C] text-[#E2E8F0] hover:bg-[#1E293B] hover:border-cyan-500/60'
                }`}
              >
                <Database className={`w-2.5 h-2.5 shrink-0 ${isSelected ? 'text-white' : 'text-cyan-400'}`} />
                <span>{item.label}</span>
                {isDominant && dominantScope && (
                  <span className="px-1 py-0.2 rounded font-mono font-bold text-[8.5px] bg-[#061A26] text-[#7DD3FC] border border-cyan-400/50">
                    {dominantScope.share}%
                  </span>
                )}
                <span
                  className={`rounded px-1 py-0.2 text-[8px] font-bold border ${
                    isSelected
                      ? 'bg-white/25 text-white border-white/40'
                      : 'bg-cyan-950 text-cyan-300 border-cyan-500/50'
                  }`}
                >
                  BD
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Accesos rápidos a Vistas de Notion */}
      <NotionQuickAccessChips includeBases={false} includeViews />
    </div>
  );
}
