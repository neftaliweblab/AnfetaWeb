"use client";

import React from "react";
import { HelpCircle, ExternalLink, Sparkles } from "lucide-react";
import { HELP_GUIDES, type HelpGuideSlug } from "@/lib/helpGuides";
import { openNotionPage } from "@/services/windowsIntegration";

interface HelpGuideLinkProps {
  slug: HelpGuideSlug;
  label?: string;
  compact?: boolean;
  glow?: boolean;
  alert?: boolean;
  className?: string;
}

export function HelpGuideLink({
  slug,
  label,
  compact = false,
  glow = true,
  alert = false,
  className = "",
}: HelpGuideLinkProps) {
  const guide = HELP_GUIDES[slug];
  if (!guide) return null;

  const text = label ?? (compact ? "" : alert ? "¿Atorado? Ver guía" : "Consultar guía");
  const titleText = `Abrir guía en Notion: ${guide.title}`;

  const toneClasses = alert
    ? "border-amber-400/80 bg-gradient-to-r from-amber-500/25 to-orange-500/20 hover:from-amber-500/35 hover:to-orange-500/30 text-amber-100 anfeta-help-glow-alert"
    : glow
      ? "border-cyan-400/70 bg-gradient-to-r from-cyan-500/20 to-sky-500/15 hover:from-cyan-500/30 hover:to-sky-500/25 text-cyan-100 anfeta-help-glow"
      : "border-cyan-800/70 bg-cyan-950/35 hover:bg-cyan-900/55 hover:border-cyan-400/70 text-cyan-200";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openNotionPage(guide.url);
      }}
      title={titleText}
      aria-label={titleText}
      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold transition-all cursor-pointer shrink-0 ${toneClasses} ${
        compact ? "p-1" : "px-2.5 py-1 text-[11px]"
      } ${className}`}
    >
      <HelpCircle className={compact ? "w-3.5 h-3.5" : "w-3.5 h-3.5 shrink-0"} />
      {!compact && <span>{text}</span>}
      {!compact && <ExternalLink className="w-2.5 h-2.5 opacity-80 shrink-0" />}
    </button>
  );
}

interface HelpGuideBannerProps {
  slug: HelpGuideSlug;
  extraSlugs?: Array<{ slug: HelpGuideSlug; label?: string }>;
  prompt?: string;
  description?: string;
  buttonLabel?: string;
  alert?: boolean;
  className?: string;
}

export function HelpGuideBanner({
  slug,
  extraSlugs,
  prompt,
  description,
  buttonLabel,
  alert = false,
  className = "",
}: HelpGuideBannerProps) {
  const guide = HELP_GUIDES[slug];
  if (!guide) return null;

  const heading =
    prompt ??
    (alert
      ? "¿Te atoraste con este paso?"
      : "¿Necesitas ayuda en algo?");
  const subtext = description ?? `Consulta la guía paso a paso: ${guide.title}`;

  const hasExtras = Boolean(extraSlugs && extraSlugs.length > 0);

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 flex transition-all ${
        hasExtras
          ? "flex-col gap-2.5"
          : "flex-wrap items-center justify-between gap-2.5"
      } ${
        alert
          ? "border-amber-400/80 bg-gradient-to-r from-amber-950/55 via-orange-950/35 to-slate-900/90 text-amber-100 anfeta-help-glow-alert"
          : "border-cyan-400/65 bg-gradient-to-r from-cyan-950/55 via-sky-950/35 to-slate-900/90 text-cyan-100 anfeta-help-glow"
      } ${className}`}
    >
      <div className={`flex items-start gap-2 ${hasExtras ? "w-full" : "min-w-[210px] flex-1"}`}>
        <Sparkles
          className={`w-4 h-4 shrink-0 mt-0.5 ${
            alert ? "text-amber-300" : "text-cyan-300"
          }`}
        />
        <div className="min-w-0 text-xs leading-relaxed">
          <strong className={alert ? "text-amber-200" : "text-white"}>
            {heading}
          </strong>{" "}
          <span className={alert ? "text-amber-100/90" : "text-cyan-100/85"}>
            {subtext}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openNotionPage(guide.url);
          }}
          title={`Abrir guía en Notion: ${guide.title}`}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold transition-all cursor-pointer shadow-md ${
            alert
              ? "bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950"
              : "bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950"
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>{buttonLabel ?? "Consulta la guía"}</span>
          <ExternalLink className="w-3 h-3" />
        </button>

        {extraSlugs?.map((extra) => {
          const extraGuide = HELP_GUIDES[extra.slug];
          if (!extraGuide) return null;
          return (
            <button
              key={extra.slug}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openNotionPage(extraGuide.url);
              }}
              title={`Abrir guía en Notion: ${extraGuide.title}`}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/50 bg-slate-900/80 hover:bg-cyan-950/70 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 hover:text-white transition-colors cursor-pointer"
            >
              <span>{extra.label ?? extraGuide.shortLabel}</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-75" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
