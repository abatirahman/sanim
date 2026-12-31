/**
 * Sanim expanded panel geometry: a plain near-black panel flush to the top edge (y = 0) with soft
 * concave joins at the top and rounded bottom corners. Compact state uses a static slime image.
 */

export const COMPACT_WINDOW_WIDTH = 268;
export const COMPACT_WINDOW_HEIGHT = 80;
export const EXPANDED_WINDOW_WIDTH = 648;
export const EXPANDED_WINDOW_HEIGHT = 348;

/** Short one-shot expand / collapse transition. */
export const ISLAND_MORPH_DURATION_MS = 220;
export const SLIME_MAX_STRETCH_PX = 14;

/** Horizontal size of each concave join at the top edge. */
const JOIN = 14;
const COMPACT_BODY_W = COMPACT_WINDOW_WIDTH - JOIN * 2;
const COMPACT_BODY_H = 64;
const COMPACT_RADIUS = 26;
const EXPANDED_BODY_W = EXPANDED_WINDOW_WIDTH - JOIN * 2;
const EXPANDED_BODY_H = 340;
const EXPANDED_RADIUS = 28;

export interface PanelGeometryInput {
  canvasWidth: number;
  /** 0 = compact footprint, 1 = fully expanded */
  morph: number;
  /** Logical X of the compact center relative to the canvas center. */
  compactOffsetX: number;
}

export interface PanelGeometry {
  path: string;
  /** Horizontal center of the shape (used to place the compact image). */
  cx: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function n(v: number): string {
  return v.toFixed(2);
}

export function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

export function computePanelGeometry(input: PanelGeometryInput): PanelGeometry {
  const m = clamp(input.morph, 0, 1);
  const W = input.canvasWidth;
  const bodyW = lerp(COMPACT_BODY_W, EXPANDED_BODY_W, m);
  const bodyH = lerp(COMPACT_BODY_H, EXPANDED_BODY_H, m);
  const r = lerp(COMPACT_RADIUS, EXPANDED_RADIUS, m);

  const maxOffset = Math.max(0, W / 2 - COMPACT_WINDOW_WIDTH / 2);
  const compactCx = W / 2 + clamp(input.compactOffsetX, -maxOffset, maxOffset);
  const cx = lerp(compactCx, W / 2, m);
  const left = cx - bodyW / 2;
  const right = cx + bodyW / 2;

  const path =
    `M ${n(left - JOIN)} 0` +
    ` Q ${n(left)} 0 ${n(left)} ${n(JOIN)}` +
    ` L ${n(left)} ${n(bodyH - r)}` +
    ` Q ${n(left)} ${n(bodyH)} ${n(left + r)} ${n(bodyH)}` +
    ` L ${n(right - r)} ${n(bodyH)}` +
    ` Q ${n(right)} ${n(bodyH)} ${n(right)} ${n(bodyH - r)}` +
    ` L ${n(right)} ${n(JOIN)}` +
    ` Q ${n(right)} 0 ${n(right + JOIN)} 0 Z`;

  return { path, cx };
}
