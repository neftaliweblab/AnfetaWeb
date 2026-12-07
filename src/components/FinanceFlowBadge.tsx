"use client";

import React from "react";
import { Plus, X } from "lucide-react";
import type { FinanceFlow } from "@/lib/visualTitleParser";

interface FinanceFlowBadgeProps {
  flow?: FinanceFlow;
  scale?: number;
  variant?: "table" | "compact" | "pill";
}

/**
 * Indicador visual de flujo financiero:
 * - egreso (EEGRE / .E. / prtuzE): cruz roja (salida)
 * - ingreso (IINGRE / IINGR / .I. / prtuzI): cruz verde (entrada)
 */
export function FinanceFlowBadge({ flow, scale = 1, variant = "table" }: FinanceFlowBadgeProps) {
  if (!flow) return null;

  const isEgreso = flow === "egreso";
  const label = isEgreso ? "Egreso (Salida)" : "Ingreso (Entrada)";
  const boxSize =
    variant === "pill"
      ? 15
      : variant === "compact"
        ? Math.max(15, Math.round(15 * scale))
        : Math.max(16, Math.round(16 * scale));
  const iconSize = Math.max(10, Math.round(boxSize * 0.72));

  return (
    <span
      aria-label={label}
      title={label}
      style={{
        width: `${boxSize}px`,
        height: `${boxSize}px`,
      }}
      className={
        "shrink-0 inline-flex items-center justify-center rounded border " +
        (isEgreso
          ? "bg-red-500/20 border-red-500/80 text-red-400 shadow-[0_0_6px_rgba(239,68,68,0.28)]"
          : "bg-emerald-500/20 border-emerald-400/80 text-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.28)]")
      }
    >
      {isEgreso ? (
        <X style={{ width: `${iconSize}px`, height: `${iconSize}px` }} strokeWidth={3} aria-hidden="true" />
      ) : (
        <Plus style={{ width: `${iconSize}px`, height: `${iconSize}px` }} strokeWidth={3} aria-hidden="true" />
      )}
    </span>
  );
}
