"use client";

export type ModalPositionMode = "top_high" | "top" | "below_bar" | "custom" | "center";
export type ModalOrientation = "vertical" | "horizontal";

export interface ModalPositionConfig {
  mode: ModalPositionMode;
  topOffset: number; // Offset en píxeles desde el borde superior
  orientation: ModalOrientation;
}

export const MODAL_POSITION_EVENT = "anfeta_modal_position_changed";

const ORIENTATION_KEY = "anfeta_modal_orientation";

/**
 * Lee la configuración de posición vertical y orientación de los modales desde localStorage.
 * Valores por defecto:
 * - top_high: 8px (pegado arriba para pantallas bajas)
 * - top: 20px (arriba con margen ligero)
 * - below_bar: 64px (debajo de la barra superior de ANFETA)
 * - custom: valor del slider en px (8 a 260px)
 * - center: centrado vertical dinámico
 * - orientation: "vertical" | "horizontal"
 */
export function getModalPositionConfig(): ModalPositionConfig {
  if (typeof window === "undefined") {
    return { mode: "below_bar", topOffset: 64, orientation: "horizontal" };
  }

  try {
    const rawMode = localStorage.getItem("anfeta_modal_position");
    const rawOffset = localStorage.getItem("anfeta_modal_top_offset");
    const rawOrientation = localStorage.getItem(ORIENTATION_KEY);

    let mode: ModalPositionMode = "below_bar";
    if (
      rawMode === "top_high" ||
      rawMode === "top" ||
      rawMode === "below_bar" ||
      rawMode === "custom" ||
      rawMode === "center"
    ) {
      mode = rawMode;
    }

    let topOffset = 64;
    if (rawOffset !== null) {
      const parsed = parseInt(rawOffset, 10);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 400) {
        topOffset = parsed;
      }
    } else {
      if (mode === "top") topOffset = 20;
      else if (mode === "top_high") topOffset = 8;
      else if (mode === "below_bar") topOffset = 64;
    }

    const orientation: ModalOrientation =
      rawOrientation === "vertical" || rawOrientation === "horizontal"
        ? rawOrientation
        : "horizontal";

    return { mode, topOffset, orientation };
  } catch {
    return { mode: "below_bar", topOffset: 64, orientation: "horizontal" };
  }
}

/**
 * Guarda la configuración de posición vertical y orientación y notifica inmediatamente
 * a todos los modales abiertos (hover de tabla, modal fijado y hover de tarjetas).
 */
export function saveModalPositionConfig(config: {
  mode?: ModalPositionMode;
  topOffset?: number;
  orientation?: ModalOrientation;
}): ModalPositionConfig {
  const current = getModalPositionConfig();
  const mode: ModalPositionMode = config.mode ?? current.mode;
  let topOffset = config.topOffset !== undefined ? config.topOffset : current.topOffset;
  const orientation: ModalOrientation = config.orientation ?? current.orientation;

  if (config.topOffset === undefined && config.mode !== undefined) {
    if (mode === "top_high") topOffset = 8;
    else if (mode === "top") topOffset = 20;
    else if (mode === "below_bar") topOffset = 64;
  }

  topOffset = Math.max(8, Math.min(260, topOffset));

  const next: ModalPositionConfig = { mode, topOffset, orientation };

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("anfeta_modal_position", next.mode);
      localStorage.setItem("anfeta_modal_top_offset", String(next.topOffset));
      localStorage.setItem(ORIENTATION_KEY, next.orientation);

      window.dispatchEvent(
        new CustomEvent(MODAL_POSITION_EVENT, {
          detail: next,
        })
      );
    } catch (err) {
      console.warn("No se pudo guardar anfeta_modal_position:", err);
    }
  }

  return next;
}

/**
 * Computes a safe initial Y coordinate and available maxHeight so the modal
 * header and footer are NEVER clipped off-screen on laptops or small viewports.
 */
export function resolveModalInitialTop(
  config: ModalPositionConfig,
  viewportHeight: number,
  preferredHeight: number
): number {
  const safeVh = Math.max(320, viewportHeight);
  const effectiveHeight = Math.min(preferredHeight, safeVh - 16);

  if (safeVh < 560) {
    return 8;
  }

  if (config.mode === "center") {
    return Math.max(12, Math.round((safeVh - effectiveHeight) / 2));
  }
  if (config.mode === "top_high") return 8;
  if (config.mode === "top") return 20;
  if (config.mode === "below_bar") return Math.min(64, Math.max(8, safeVh - effectiveHeight - 12));

  // custom offset: keep at least 260px of vertical space for the modal
  return Math.max(8, Math.min(config.topOffset, Math.max(8, safeVh - 260)));
}

/**
 * Clamps dragged or resized modal coordinates cleanly inside the viewport.
 * Never forces y back to the top edge when the modal is tall; instead pairs with
 * dynamic maxHeight = calc(100dvh - y - 12px) so header and footer stay visible.
 */
export function clampModalBounds(
  x: number,
  y: number,
  width: number,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number; maxHeight: number } {
  const marginX = viewportWidth < 640 ? 8 : 10;
  const minTop = 8;
  const clampedWidth = Math.min(width, Math.max(260, viewportWidth - marginX * 2));
  const maxX = Math.max(marginX, viewportWidth - clampedWidth - marginX);
  // Keep at least 240px of modal height visible so header + scroll area + footer always fit
  const maxY = Math.max(minTop, viewportHeight - Math.min(240, Math.round(viewportHeight * 0.45)));

  const clampedX = Math.max(marginX, Math.min(maxX, Math.round(x)));
  const clampedY = Math.max(minTop, Math.min(maxY, Math.round(y)));
  const maxHeight = Math.max(220, viewportHeight - clampedY - 12);

  return { x: clampedX, y: clampedY, maxHeight };
}
