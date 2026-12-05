import { normalizePerson } from "./identityNormalizer";

export interface MealBreakConfig {
  enabled: boolean;
  startHour: number; // e.g. 13 for 1:00 PM
  startMinute: number; // e.g. 0
  endHour: number; // e.g. 14 for 2:00 PM
  endMinute: number; // e.g. 0
  label: string;
}

export const DEFAULT_MEAL_BREAK: MealBreakConfig = {
  enabled: true,
  startHour: 13,
  startMinute: 0,
  endHour: 14,
  endMinute: 0,
  label: "Horario Especial · Comida",
};

const MEAL_BREAK_EVENT = "anfeta_meal_break_updated";

export const MEAL_BREAK_USERS = new Set(["Neftali", "Edwin"]);

export function canUseMealBreak(user: string): boolean {
  return MEAL_BREAK_USERS.has(normalizePerson(user));
}

export function resolveTeamMealBreak(
  personName: string,
  serverMealBreaks?: Record<string, Partial<MealBreakConfig>>
): MealBreakConfig | null {
  const norm = normalizePerson(personName);
  const saved = serverMealBreaks?.[norm];
  if (saved && typeof saved === "object") {
    return {
      enabled: typeof saved.enabled === "boolean" ? saved.enabled : canUseMealBreak(norm),
      startHour: typeof saved.startHour === "number" ? saved.startHour : 13,
      startMinute: typeof saved.startMinute === "number" ? saved.startMinute : 0,
      endHour: typeof saved.endHour === "number" ? saved.endHour : 14,
      endMinute: typeof saved.endMinute === "number" ? saved.endMinute : 0,
      label: typeof saved.label === "string" && saved.label.trim() ? saved.label : DEFAULT_MEAL_BREAK.label,
    };
  }
  if (canUseMealBreak(norm)) {
    return DEFAULT_MEAL_BREAK;
  }
  return null;
}

export function getMealBreakStorageKey(user: string): string {
  return `anfeta_meal_break_v1:${normalizePerson(user)}`;
}

/**
 * Obtiene la configuración de hora de comida para el usuario actual.
 * Por defecto está activo (1:00 PM – 2:00 PM) para "Neftali" y "Edwin".
 */
export function getMealBreakConfig(currentUser: string): MealBreakConfig {
  const hasMealBreak = canUseMealBreak(currentUser);

  if (typeof window === "undefined") {
    return hasMealBreak ? DEFAULT_MEAL_BREAK : { ...DEFAULT_MEAL_BREAK, enabled: false };
  }

  try {
    const key = getMealBreakStorageKey(currentUser);
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        return {
          enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : hasMealBreak,
          startHour: typeof parsed.startHour === "number" ? parsed.startHour : 13,
          startMinute: typeof parsed.startMinute === "number" ? parsed.startMinute : 0,
          endHour: typeof parsed.endHour === "number" ? parsed.endHour : 14,
          endMinute: typeof parsed.endMinute === "number" ? parsed.endMinute : 0,
          label: typeof parsed.label === "string" && parsed.label.trim() ? parsed.label : "Horario Especial · Comida",
        };
      }
    }
  } catch {}

  // Si no hay configuración guardada: activo por defecto para Neftali y Edwin, inactivo para otros usuarios
  return hasMealBreak ? DEFAULT_MEAL_BREAK : { ...DEFAULT_MEAL_BREAK, enabled: false };
}

/**
 * Guarda la configuración de comida y notifica a todos los componentes escuchando.
 */
export function saveMealBreakConfig(currentUser: string, config: MealBreakConfig): void {
  if (typeof window === "undefined") return;
  try {
    const key = getMealBreakStorageKey(currentUser);
    localStorage.setItem(key, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent(MEAL_BREAK_EVENT, { detail: { user: normalizePerson(currentUser), config } }));
    // Sincronizar con el servidor para que Bitácora FTF (John y Neftali) descuente este bloque de comida en la cobertura
    if (typeof fetch === "function") {
      fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save-meal-break", payload: { user: currentUser, config } }),
      }).catch(() => {});
    }
  } catch (e) {
    console.error("Error guardando horario de comida:", e);
  }
}

/**
 * Formatea la hora en formato 12h (ej. 1:00 PM)
 */
export function formatHour12(hour: number, minute: number = 0): string {
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const minStr = minute > 0 ? `:${minute.toString().padStart(2, "0")}` : ":00";
  return `${h12}${minStr} ${ampm}`;
}

export { MEAL_BREAK_EVENT };
