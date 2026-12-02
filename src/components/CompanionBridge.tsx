"use client";

import React, { useEffect, useRef, useState } from "react";
import { Download, Keyboard, RefreshCw, X, CheckCircle2 } from "lucide-react";
import {
  COMPANION_BASE_URL,
  COMPANION_DOWNLOAD_URL,
  COMPANION_VERSION,
  checkCompanionHealth,
  isWindowsClient,
  type CompanionHealth,
} from "@/lib/companionClient";

const DISMISS_KEY = "anfeta_companion_pwa_prompt_dismissed_v1";

export function CompanionBridge() {
  const sourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const [showPwaPrompt, setShowPwaPrompt] = useState(false);
  const [downloadedSteps, setDownloadedSteps] = useState(false);
  const [checking, setChecking] = useState(false);
  const [connectedBanner, setConnectedBanner] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let alive = true;

    const closeStream = () => {
      if (sourceRef.current) {
        try {
          sourceRef.current.close();
        } catch {}
        sourceRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connectStream = () => {
      if (!alive || sourceRef.current || typeof EventSource === "undefined") return;
      try {
        const es = new EventSource(`${COMPANION_BASE_URL}/events`);
        sourceRef.current = es;
        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload?.type === "module" && typeof payload.mode === "string") {
              window.dispatchEvent(
                new CustomEvent("anfeta:extension-module", {
                  detail: { mode: payload.mode, source: "windows-companion" },
                })
              );
            }
          } catch {}
        };
        es.onerror = () => {
          try {
            es.close();
          } catch {}
          if (sourceRef.current === es) sourceRef.current = null;
          if (alive && !document.hidden) {
            reconnectTimerRef.current = window.setTimeout(() => {
              void probeAndConnect();
            }, 15000);
          }
        };
      } catch {}
    };

    const maybeShowPwaPrompt = (health: CompanionHealth | null) => {
      if (health?.ok) {
        setShowPwaPrompt(false);
        return;
      }
      if (!isWindowsClient()) return;
      const isPwa =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!isPwa) return;
      try {
        if (localStorage.getItem(DISMISS_KEY) === "1") return;
      } catch {}
      setShowPwaPrompt(true);
    };

    const probeAndConnect = async () => {
      if (!alive) return;
      const health = await checkCompanionHealth(1200);
      if (!alive) return;
      window.dispatchEvent(
        new CustomEvent("anfeta_companion_status", { detail: health })
      );
      if (health?.ok) {
        setShowPwaPrompt(false);
        connectStream();
      } else {
        closeStream();
        maybeShowPwaPrompt(null);
      }
    };

    void probeAndConnect();

    const onVisibility = () => {
      if (!document.hidden && !sourceRef.current) {
        void probeAndConnect();
      }
    };
    const onFocus = () => {
      if (!sourceRef.current) {
        void probeAndConnect();
      }
    };
    const onManualRecheck = () => {
      void probeAndConnect();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("anfeta_companion_recheck", onManualRecheck);

    return () => {
      alive = false;
      closeStream();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("anfeta_companion_recheck", onManualRecheck);
    };
  }, []);

  const dismissPrompt = () => {
    setShowPwaPrompt(false);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  };

  const verifyNow = async () => {
    setChecking(true);
    const health = await checkCompanionHealth(1800);
    setChecking(false);
    window.dispatchEvent(new CustomEvent("anfeta_companion_recheck"));
    if (health?.ok) {
      setConnectedBanner(true);
      setShowPwaPrompt(false);
      setTimeout(() => setConnectedBanner(false), 4500);
    }
  };

  if (connectedBanner) {
    return (
      <div
        role="status"
        className="fixed bottom-4 left-4 z-[350] max-w-sm rounded-xl border border-emerald-500/60 bg-[#0B1714] px-4 py-3 text-xs text-emerald-200 shadow-2xl flex items-center gap-2.5"
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>
          <strong>Atajos globales activos:</strong> ya puedes usar Ctrl+Shift+8 y Ctrl+Shift+9 desde cualquier aplicación.
        </span>
      </div>
    );
  }

  if (!showPwaPrompt) return null;

  return (
    <aside
      role="region"
      aria-label="Activar atajos globales para la PWA de ANFETA"
      className="fixed bottom-4 left-4 z-[350] w-[min(370px,calc(100vw-2rem))] rounded-2xl border border-cyan-500/60 bg-[#0C1420]/95 backdrop-blur-md p-4 text-xs text-slate-200 shadow-2xl anfeta-help-glow space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
            <Keyboard className="w-4 h-4" />
          </div>
          <div>
            <p className="font-bold text-white text-xs">
              Activar atajos globales (PWA Windows)
            </p>
            <p className="text-[11px] text-slate-400">
              Sin extensión y sin que se desactiven tras unos minutos
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissPrompt}
          aria-label="Cerrar aviso"
          className="p-1 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!downloadedSteps ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <a
            href={COMPANION_DOWNLOAD_URL}
            download={`anfeta-companion-${COMPANION_VERSION}.zip`}
            onClick={() => setDownloadedSteps(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-bold px-3 py-1.5 text-[11px] transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Instalar complemento</span>
          </a>
          <button
            type="button"
            onClick={dismissPrompt}
            className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 text-[11px] cursor-pointer"
          >
            Ahora no
          </button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 text-[11px] text-slate-300">
          <ol className="list-decimal pl-4 space-y-1">
            <li>Extrae el ZIP descargado.</li>
            <li>
              Ejecuta <strong className="text-cyan-200">Instalar-ANFETA-Atajos.cmd</strong> (si sale SmartScreen: <em>Más información → Ejecutar</em>).
            </li>
            <li>Pulsa verificar para enlazar tu PWA.</li>
          </ol>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void verifyNow()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3 py-1 text-[11px] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${checking ? "animate-spin" : ""}`} />
              <span>{checking ? "Verificando…" : "Verificar conexión"}</span>
            </button>
            <button
              type="button"
              onClick={dismissPrompt}
              className="text-slate-400 hover:text-white text-[11px] cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
