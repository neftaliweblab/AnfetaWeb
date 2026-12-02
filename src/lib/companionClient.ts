export type CompanionHotkeyAction =
  | "toggle"
  | "toggleSearchCalendar"
  | "nextModule"
  | "results"
  | "calendar"
  | "dailyProgress"
  | "messages"
  | "reminders";

export interface CompanionHealth {
  ok: boolean;
  name?: string;
  version: string;
  port: number;
  appUrl: string;
  autoStart: boolean;
  hotkeys: Record<CompanionHotkeyAction, string>;
  registered: Record<CompanionHotkeyAction, boolean>;
  errors: Partial<Record<CompanionHotkeyAction, string>>;
  sseClients?: number;
  anfetaWindowFound?: boolean;
  matchedWindowTitle?: string;
  matchedProcessName?: string;
}

export interface CompanionConfigPatch {
  appUrl?: string;
  autoStart?: boolean;
  hotkeys?: Partial<Record<CompanionHotkeyAction, string>>;
}

export const COMPANION_BASE_URL = "http://127.0.0.1:4822";
export const COMPANION_DOWNLOAD_URL = "/downloads/anfeta-companion.zip?v=1.0.1";
export const COMPANION_VERSION = "1.0.1";

export const DEFAULT_COMPANION_HOTKEYS: Record<CompanionHotkeyAction, string> = {
  toggle: "Ctrl+Shift+8",
  toggleSearchCalendar: "Ctrl+Shift+9",
  nextModule: "Alt+Shift+M",
  results: "",
  calendar: "",
  dailyProgress: "",
  messages: "",
  reminders: "",
};

export async function checkCompanionHealth(
  timeoutMs = 1500
): Promise<CompanionHealth | null> {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch(`${COMPANION_BASE_URL}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as CompanionHealth;
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function saveCompanionConfig(
  patch: CompanionConfigPatch
): Promise<CompanionHealth> {
  const res = await fetch(`${COMPANION_BASE_URL}/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(4000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || "No se pudo guardar la configuración en el complemento.");
  }
  return data as CompanionHealth;
}

export async function triggerCompanionAction(
  action: "toggle" | "module" | "pause" | "resume",
  mode?: string
): Promise<boolean> {
  try {
    const res = await fetch(`${COMPANION_BASE_URL}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode ? { action, mode } : { action }),
      signal: AbortSignal.timeout(2500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Convierte un KeyboardEvent en una combinación compatible con Win32 RegisterHotKey
 * (ej. "Ctrl+Shift+8", "Alt+Shift+M"). Devuelve null si solo se pulsó un modificador.
 */
export function formatKeyboardEventToCombo(
  event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">
): string | null {
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push("Ctrl");
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  if (event.metaKey) modifiers.push("Win");

  if (modifiers.length === 0) return null;

  const rawKey = String(event.key || "");
  const code = String(event.code || "");
  const ignored = new Set(["Control", "Shift", "Alt", "Meta", "OS", "AltGraph", "Dead"]);
  if (ignored.has(rawKey)) return null;

  let mainKey = "";
  if (/^Digit([0-9])$/.test(code)) {
    mainKey = code.replace("Digit", "");
  } else if (/^Numpad([0-9])$/.test(code)) {
    mainKey = code.replace("Numpad", "");
  } else if (/^Key([A-Z])$/.test(code)) {
    mainKey = code.replace("Key", "");
  } else if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(rawKey)) {
    mainKey = rawKey.toUpperCase();
  } else if (rawKey === " " || code === "Space") {
    mainKey = "Space";
  } else if (rawKey === "ArrowUp") {
    mainKey = "Up";
  } else if (rawKey === "ArrowDown") {
    mainKey = "Down";
  } else if (rawKey === "ArrowLeft") {
    mainKey = "Left";
  } else if (rawKey === "ArrowRight") {
    mainKey = "Right";
  } else if (["Tab", "Home", "End", "PageUp", "PageDown", "Insert", "Delete"].includes(rawKey)) {
    mainKey = rawKey;
  } else if (/^[a-zA-Z0-9]$/.test(rawKey)) {
    mainKey = rawKey.toUpperCase();
  }

  if (!mainKey) return null;
  return `${modifiers.join("+")}+${mainKey}`;
}

export function isWindowsClient(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform || navigator.platform || "";
  return /win/i.test(platform) || /windows/i.test(ua);
}
