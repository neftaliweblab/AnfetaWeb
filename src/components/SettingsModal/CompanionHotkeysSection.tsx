"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Keyboard,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  X,
  AlertCircle,
} from "lucide-react";
import {
  COMPANION_DOWNLOAD_URL,
  COMPANION_VERSION,
  DEFAULT_COMPANION_HOTKEYS,
  checkCompanionHealth,
  formatKeyboardEventToCombo,
  saveCompanionConfig,
  triggerCompanionAction,
  type CompanionHealth,
  type CompanionHotkeyAction,
} from "@/lib/companionClient";

const PRIMARY_ACTIONS: Array<{
  action: CompanionHotkeyAction;
  label: string;
  hint: string;
  testMode?: { action: "toggle" | "module"; mode?: string };
}> = [
  {
    action: "toggle",
    label: "Mostrar / Minimizar ANFETA",
    hint: "Enfoca tu PWA desde cualquier app o la minimiza si ya está al frente",
    testMode: { action: "toggle" },
  },
  {
    action: "toggleSearchCalendar",
    label: "Alternar Buscador ↔ Calendario",
    hint: "Trae ANFETA al frente y alterna entre Buscador y Calendario",
    testMode: { action: "module", mode: "toggle-search-calendar" },
  },
  {
    action: "nextModule",
    label: "Siguiente módulo",
    hint: "Rota Buscador → Calendario → Avance diario → Mensajes → Recordatorios",
    testMode: { action: "module", mode: "cycle" },
  },
];

const MODULE_ACTIONS: Array<{
  action: CompanionHotkeyAction;
  label: string;
}> = [
  { action: "results", label: "Ir directo a Buscador" },
  { action: "calendar", label: "Ir directo a Calendario" },
  { action: "dailyProgress", label: "Ir directo a Avance diario" },
  { action: "messages", label: "Ir directo a Mensajes" },
  { action: "reminders", label: "Ir directo a Recordatorios" },
];

interface CompanionHotkeysSectionProps {
  onRegisterSave?: (saveFn: (() => Promise<void>) | null) => void;
}

export function CompanionHotkeysSection({
  onRegisterSave,
}: CompanionHotkeysSectionProps = {}) {
  const [health, setHealth] = useState<CompanionHealth | null>(null);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [capturingAction, setCapturingAction] = useState<CompanionHotkeyAction | null>(null);

  const [hotkeys, setHotkeys] = useState<Record<CompanionHotkeyAction, string>>({
    ...DEFAULT_COMPANION_HOTKEYS,
  });
  const [autoStart, setAutoStart] = useState(true);

  const latestRef = useRef({ health, hotkeys, autoStart, dirty });
  latestRef.current = { health, hotkeys, autoStart, dirty };

  const loadHealth = async () => {
    setChecking(true);
    const data = await checkCompanionHealth(1600);
    setHealth(data);
    if (data?.ok) {
      setHotkeys({
        ...DEFAULT_COMPANION_HOTKEYS,
        ...(data.hotkeys || {}),
      });
      setAutoStart(data.autoStart !== false);
      setDirty(false);
    }
    setChecking(false);
  };

  useEffect(() => {
    void loadHealth();
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent<CompanionHealth | null>).detail;
      if (detail?.ok && !latestRef.current.dirty) {
        setHealth(detail);
        setHotkeys({ ...DEFAULT_COMPANION_HOTKEYS, ...(detail.hotkeys || {}) });
        setAutoStart(detail.autoStart !== false);
      }
    };
    window.addEventListener("anfeta_companion_status", onStatus);
    return () => {
      window.removeEventListener("anfeta_companion_status", onStatus);
      // Asegurar que los atajos queden reanudados si el modal se cierra capturando
      void triggerCompanionAction("resume");
    };
  }, []);

  const handleSave = async (
    nextHotkeys = latestRef.current.hotkeys,
    nextAutoStart = latestRef.current.autoStart
  ) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const originUrl =
        typeof window !== "undefined" ? `${window.location.origin}/` : undefined;
      const updated = await saveCompanionConfig({
        appUrl: originUrl,
        autoStart: nextAutoStart,
        hotkeys: nextHotkeys,
      });
      setHealth(updated);
      setHotkeys({ ...DEFAULT_COMPANION_HOTKEYS, ...(updated.hotkeys || {}) });
      setAutoStart(updated.autoStart !== false);
      setDirty(false);
      const errList = Object.values(updated.errors || {}).filter(Boolean);
      if (errList.length > 0) {
        setStatusMsg({
          ok: false,
          text: `Guardado con avisos: ${errList[0]}`,
        });
      } else {
        setStatusMsg({
          ok: true,
          text: "✓ Atajos globales guardados y aplicados en Windows.",
        });
      }
      window.dispatchEvent(new CustomEvent("anfeta_companion_recheck"));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "No se pudo actualizar el complemento.";
      setStatusMsg({ ok: false, text: msg });
      throw err;
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!onRegisterSave) return;
    onRegisterSave(async () => {
      if (!latestRef.current.health?.ok || !latestRef.current.dirty) return;
      await handleSave(latestRef.current.hotkeys, latestRef.current.autoStart);
    });
    return () => onRegisterSave(null);
  }, [onRegisterSave]);

  const startCapture = (action: CompanionHotkeyAction) => {
    setCapturingAction(action);
    void triggerCompanionAction("pause");
  };

  const stopCapture = (action: CompanionHotkeyAction) => {
    setCapturingAction((cur) => (cur === action ? null : cur));
    void triggerCompanionAction("resume");
  };

  const handleCaptureKey = (
    action: CompanionHotkeyAction,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      stopCapture(action);
      (e.currentTarget as HTMLInputElement).blur();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      setHotkeys((prev) => ({ ...prev, [action]: "" }));
      setDirty(true);
      stopCapture(action);
      (e.currentTarget as HTMLInputElement).blur();
      return;
    }
    const combo = formatKeyboardEventToCombo(e.nativeEvent);
    if (combo) {
      setHotkeys((prev) => ({ ...prev, [action]: combo }));
      setDirty(true);
      stopCapture(action);
      (e.currentTarget as HTMLInputElement).blur();
    }
  };

  const isOutdated =
    Boolean(health?.ok) && Boolean(health?.version) && health?.version !== COMPANION_VERSION;

  const renderHotkeyRow = (
    action: CompanionHotkeyAction,
    label: string,
    hint?: string,
    testMode?: { action: "toggle" | "module"; mode?: string }
  ) => {
    const value = hotkeys[action] || "";
    const isCapturing = capturingAction === action;
    const isRegistered = health?.registered?.[action];
    const errorText = health?.errors?.[action];

    return (
      <div
        key={action}
        className="rounded-lg border border-[#1E2E42] bg-[#0B121C] p-2.5 space-y-1.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-100">{label}</div>
            {hint && <p className="text-[10.5px] text-slate-400">{hint}</p>}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              readOnly
              data-anfeta-hotkey-capture="true"
              value={isCapturing ? "Pulsa tu combinación..." : value || "Sin asignar"}
              onFocus={() => startCapture(action)}
              onBlur={() => stopCapture(action)}
              onKeyDown={(e) => handleCaptureKey(action, e)}
              aria-label={`Atajo para ${label}`}
              className={`w-40 h-8 px-2.5 rounded border font-mono text-[11px] text-center cursor-pointer focus:outline-none transition-colors ${
                isCapturing
                  ? "border-cyan-400 bg-cyan-950/60 text-cyan-200 ring-1 ring-cyan-400"
                  : errorText
                    ? "border-rose-500/70 bg-rose-950/30 text-rose-200"
                    : value && isRegistered
                      ? "border-emerald-500/50 bg-[#0E1926] text-emerald-300"
                      : "border-slate-700 bg-[#080C12] text-slate-400"
              }`}
            />

            {value && (
              <button
                type="button"
                onClick={() => {
                  setHotkeys((prev) => ({ ...prev, [action]: "" }));
                  setDirty(true);
                }}
                title="Quitar atajo"
                aria-label={`Quitar atajo de ${label}`}
                className="p-1.5 rounded border border-slate-700 text-slate-400 hover:text-rose-300 hover:border-rose-600/60 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}

            {testMode && (
              <button
                type="button"
                onClick={() => void triggerCompanionAction(testMode.action, testMode.mode)}
                title={`Probar: ${label}`}
                className="px-2 py-1.5 rounded border border-cyan-800/70 bg-cyan-950/40 hover:bg-cyan-900/60 text-cyan-200 text-[10.5px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-2.5 h-2.5" />
                <span>Probar</span>
              </button>
            )}
          </div>
        </div>

        {errorText && (
          <p className="text-[10.5px] text-rose-300 flex items-center gap-1">
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span>{errorText}</span>
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-cyan-800/70 bg-[#0E1724] p-3.5 space-y-3">
      {/* Encabezado y estado en vivo */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Keyboard className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-white flex flex-wrap items-center gap-2">
              <span>Atajos Globales de Windows (Sin Extensión)</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                Recomendado para PWA
              </span>
            </h4>
            <p className="text-[10.5px] text-slate-400">
              Complemento nativo Win32: nunca se duerme tras 5–10 min, no duplica ventanas y funciona desde cualquier app.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {health?.ok ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950/70 border border-emerald-500/50 text-emerald-300 text-[10.5px] font-semibold">
              <CheckCircle2 className="w-3 h-3" />
              <span>Activo v{health.version}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 text-slate-400 text-[10.5px] font-medium">
              <span>{checking ? "Verificando…" : "No detectado"}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={checking}
            title="Volver a comprobar si el complemento de Windows está activo"
            className="p-1.5 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-cyan-300 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Aviso de actualización disponible */}
      {isOutdated && (
        <div className="rounded-lg border border-amber-500/50 bg-amber-950/30 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
          <span>
            Hay una versión más nueva (<strong>v{COMPANION_VERSION}</strong>) con mejor detección exclusiva de ventanas ANFETA.
          </span>
          <a
            href={COMPANION_DOWNLOAD_URL}
            download={`anfeta-companion-${COMPANION_VERSION}.zip`}
            className="inline-flex items-center gap-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold px-2.5 py-1 text-[11px]"
          >
            <Download className="w-3 h-3" />
            <span>Actualizar v{COMPANION_VERSION}</span>
          </a>
        </div>
      )}

      {/* Estado NO instalado: descarga e instalación en 3 pasos */}
      {!health?.ok ? (
        <div className="rounded-lg border border-[#22364C] bg-[#09111B] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={COMPANION_DOWNLOAD_URL}
              download={`anfeta-companion-${COMPANION_VERSION}.zip`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-sky-400 hover:from-cyan-300 hover:to-sky-300 text-slate-950 font-bold px-3.5 py-2 text-xs shadow-md transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar Complemento Windows (v{COMPANION_VERSION})</span>
            </a>
            <button
              type="button"
              onClick={() => void loadHealth()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-700/70 bg-cyan-950/40 hover:bg-cyan-900/60 text-cyan-200 font-semibold px-3 py-2 text-xs cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
              <span>Ya lo instalé · Verificar</span>
            </button>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-[11px] text-slate-300 leading-relaxed">
            <li>Descarga y descomprime el archivo ZIP en una carpeta.</li>
            <li>
              Haz doble clic en <code className="text-cyan-300">Instalar-ANFETA-Atajos.cmd</code>{" "}
              <span className="text-slate-400">
                (sin permisos de administrador; si aparece SmartScreen de Windows, pulsa <strong>Más información → Ejecutar de todas formas</strong>).
              </span>
            </li>
            <li>
              Al terminar verás el icono azul <strong>A</strong> junto al reloj de Windows. Pulsa <strong>Verificar</strong> aquí arriba para personalizar todos tus atajos.
            </li>
          </ol>
        </div>
      ) : (
        /* Estado ACTIVO: editor de atajos en vivo */
        <div className="space-y-2.5">
          {health.matchedWindowTitle && (
            <div className="text-[10.5px] text-emerald-300/90 bg-emerald-950/30 border border-emerald-800/50 rounded-lg px-2.5 py-1.5 font-mono truncate">
              Ventana enlazada: {health.matchedWindowTitle}
              {health.matchedProcessName ? ` (${health.matchedProcessName})` : ""}
            </div>
          )}

          <p className="text-[11px] text-slate-400">
            Haz clic en cualquier recuadro y presiona la nueva combinación (ej. <kbd className="px-1 rounded bg-slate-800 text-cyan-200">Ctrl+Shift+8</kbd>). Usa <kbd className="px-1 rounded bg-slate-800 text-slate-200">Borrar</kbd> para dejar un atajo sin asignar.
          </p>

          <div className="space-y-2">
            {PRIMARY_ACTIONS.map((item) =>
              renderHotkeyRow(item.action, item.label, item.hint, item.testMode)
            )}
          </div>

          <details className="rounded-lg border border-[#1E2E42] bg-[#09111A] p-2.5">
            <summary className="cursor-pointer text-[11px] font-semibold text-cyan-300">
              Accesos directos globales por módulo (opcional)
            </summary>
            <div className="mt-2.5 space-y-2">
              {MODULE_ACTIONS.map((item) =>
                renderHotkeyRow(item.action, item.label, undefined, {
                  action: "module",
                  mode: item.action,
                })
              )}
            </div>
          </details>

          <label className="flex items-center justify-between gap-2 rounded-lg border border-[#1E2E42] bg-[#0B121C] px-3 py-2 cursor-pointer">
            <span className="text-xs text-slate-200">
              Iniciar automáticamente con Windows
            </span>
            <input
              type="checkbox"
              checked={autoStart}
              onChange={(e) => {
                setAutoStart(e.target.checked);
                setDirty(true);
              }}
              className="accent-cyan-400 w-4 h-4 cursor-pointer"
            />
          </label>

          {statusMsg && (
            <div
              role="status"
              className={`p-2 rounded-lg text-[11px] border ${
                statusMsg.ok
                  ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                  : "bg-rose-950/40 border-rose-500/40 text-rose-300"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave({ ...DEFAULT_COMPANION_HOTKEYS }, true).catch(() => {})}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-[11px] text-slate-300 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restablecer predeterminados</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave().catch(() => {})}
              className={`inline-flex items-center gap-1.5 rounded-lg font-bold px-3.5 py-1.5 text-xs cursor-pointer shadow-sm disabled:opacity-50 ${
                dirty
                  ? "bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950"
                  : "bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950"
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? "Aplicando…"
                  : dirty
                    ? "Aplicar cambios en Windows"
                    : "Aplicar atajos en Windows"}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
