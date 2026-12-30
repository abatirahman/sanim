/**
 * Procedural 6-tendril webbed symbiote SVG geometry & ~280ms two-stage choreography engine.
 * - Compact landscape state: ~260x72 inside a tight 268x80 logical px window.
 * - Expanded Dynamic Island state: ~640x340 inside a 648x348 logical px window.
 * - Original design: #0B0B0F body, 6 uneven tendrils gripping y = 0, concave stretched webbing
 *   + evenodd membrane fenestrations, 3 uneven drips, wet specular streaks, 0.40 white rim,
 *   and Sanim's two white dot eyes. Zero SVG filters, gradients, or external libraries.
 */

export const COMPACT_WINDOW_WIDTH = 268;
export const COMPACT_WINDOW_HEIGHT = 80;
export const EXPANDED_WINDOW_WIDTH = 648;
export const EXPANDED_WINDOW_HEIGHT = 348;

export const SLIME_SPLAT_DURATION_MS = 320;
export const SLIME_RETRACT_DURATION_MS = 220;
export const ISLAND_MORPH_DURATION_MS = 280;
export const SLIME_DRIP_DURATION_MS = 1240;
export const SLIME_DRIP_MIN_INTERVAL_MS = 8000;
export const SLIME_DRIP_MAX_INTERVAL_MS = 12000;
export const SLIME_MAX_STRETCH_PX = 26;

export interface SymbioteMorphInput {
  /** 268 when compact, 648 when expanded or morphing */
  canvasWidth: number;
  /** 80 when compact, 348 when expanded or morphing */
  canvasHeight: number;
  /** Logical X offset of compact center relative to expanded center (for corner-clamped islands) */
  compactOffsetX: number;
  /** Stage 1 (0..1): outer tendrils reach out along y = 0 first on expand, release last on close */
  tendrilReach: number;
  /** Stage 2a (0..1): horizontal body spread */
  bodySpreadX: number;
  /** Stage 2b (0..1): vertical body expansion (72 -> 340) */
  bodyDropY: number;
  /** Monotonic animation time in seconds (0 under prefers-reduced-motion) */
  timeSec: number;
  /** 0..1 during ~320ms attach splat; null otherwise */
  splatProgress: number | null;
  /** 0..26 logical px downward pull while compact & tethered */
  stretchPullPx: number;
  /** -16..+16 logical px horizontal lean during diagonal drag */
  stretchLeanPx: number;
  /** 0..1 during occasional 8-12s single drip elongation; null otherwise */
  dripProgress: number | null;
}

export interface SlimeRetractInput {
  /** 0..1 over ~220ms post-snap tendril retraction inside 268x80 window */
  progress: number;
  leanPx: number;
}

export interface SymbioteFrameGeometry {
  bodyPath: string;
  rimPath: string;
  fenestrationRimPath: string;
  streaksPath: string;
  headX: number;
  headY: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function fmt(n: number): string {
  return n.toFixed(2);
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * c;
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Computes the two-stage ~280ms choreography weights:
 * - Expand (`direction = "expand"`, `u: 0 -> 1`): tendrils reach out first (0..50%), then body spreads & drops.
 * - Collapse (`direction = "collapse"`, `u: 0 -> 1`): body retracts upward/inward first (0..72%), tendrils release last (36..100%).
 */
export function computeTwoStageMorphWeights(
  u: number,
  direction: "expand" | "collapse"
): {
  tendrilReach: number;
  bodySpreadX: number;
  bodyDropY: number;
  contentOpacity: number;
} {
  const p = clamp(u, 0, 1);
  if (direction === "expand") {
    const tendrilReach = easeOutCubic(clamp(p / 0.5, 0, 1));
    const bodySpreadX = easeInOutCubic(clamp((p - 0.15) / 0.67, 0, 1));
    const bodyDropY = easeOutCubic(clamp((p - 0.22) / 0.78, 0, 1));
    const contentOpacity = easeOutCubic(clamp((p - 0.52) / 0.48, 0, 1));
    return { tendrilReach, bodySpreadX, bodyDropY, contentOpacity };
  }

  // Exact reverse on close: content fades first, body pulls up & in, outer tendrils release last
  const contentOpacity = 1 - easeOutCubic(clamp(p / 0.3, 0, 1));
  const bodyDropY = 1 - easeInOutCubic(clamp(p / 0.68, 0, 1));
  const bodySpreadX = 1 - easeInOutCubic(clamp((p - 0.08) / 0.68, 0, 1));
  const tendrilReach = 1 - easeInCubic(clamp((p - 0.36) / 0.64, 0, 1));
  return { tendrilReach, bodySpreadX, bodyDropY, contentOpacity };
}

function buildOvalHolePath(cx: number, cy: number, rx: number, ry: number): string {
  if (rx < 0.6 || ry < 0.45) return "";
  const kx = rx * 0.56;
  const ky = ry * 0.56;
  return (
    ` M ${fmt(cx - rx)} ${fmt(cy)}` +
    ` C ${fmt(cx - rx)} ${fmt(cy - ky)}, ${fmt(cx - kx)} ${fmt(cy - ry)}, ${fmt(cx)} ${fmt(cy - ry)}` +
    ` C ${fmt(cx + kx)} ${fmt(cy - ry)}, ${fmt(cx + rx)} ${fmt(cy - ky)}, ${fmt(cx + rx)} ${fmt(cy)}` +
    ` C ${fmt(cx + rx)} ${fmt(cy + ky)}, ${fmt(cx + kx)} ${fmt(cy + ry)}, ${fmt(cx)} ${fmt(cy + ry)}` +
    ` C ${fmt(cx - kx)} ${fmt(cy + ry)}, ${fmt(cx - rx)} ${fmt(cy + ky)}, ${fmt(cx - rx)} ${fmt(cy)} Z`
  );
}

/**
 * Generates the unified 6-tendril webbed symbiote silhouette across Compact, Morphing, and Expanded states.
 */
export function computeSymbioteFrame(
  input: SymbioteMorphInput
): SymbioteFrameGeometry {
  const tr = clamp(input.tendrilReach, 0, 1);
  const bx = clamp(input.bodySpreadX, 0, 1);
  const by = clamp(input.bodyDropY, 0, 1);
  const compactWeight = 1 - Math.max(tr, bx, by);

  const pull = clamp(input.stretchPullPx, 0, SLIME_MAX_STRETCH_PX) * compactWeight;
  const stretchRatio = pull / SLIME_MAX_STRETCH_PX;
  const lean = clamp(input.stretchLeanPx, -16, 16) * compactWeight;

  // 1. Splat impulse (~320ms on initial top attach)
  let splat = 0;
  if (input.splatProgress !== null && compactWeight > 0.5) {
    const u = clamp(input.splatProgress, 0, 1);
    splat = Math.sin(u * Math.PI * 2.15) * Math.exp(-4.1 * u) * compactWeight;
  }

  // 2. Subtle organic breathing & occasional drip elongation (compact idle)
  const breathA =
    input.timeSec > 0
      ? Math.sin(input.timeSec * ((Math.PI * 2) / 4.9)) * 1.2 * (1 - by * 0.65)
      : 0;
  const breathB =
    input.timeSec > 0
      ? Math.sin(input.timeSec * ((Math.PI * 2) / 6.3) + 1.3) * 1.0 * (1 - by * 0.65)
      : 0;

  let extraDripY = 0;
  if (input.dripProgress !== null && compactWeight > 0.8 && stretchRatio < 0.15) {
    const d = clamp(input.dripProgress, 0, 1);
    // Smooth viscous swell and surface-tension retraction within the 80px compact window
    extraDripY = Math.sin(d * Math.PI) * 6.2 * (1 - stretchRatio / 0.15);
  }

  const expandedCx = input.canvasWidth / 2;
  const clampedOffset =
    input.canvasWidth > 400
      ? clamp(input.compactOffsetX, -(expandedCx - 134), expandedCx - 134)
      : 0;
  const compactCx = expandedCx + clampedOffset;
  const tendrilCx = lerp(compactCx, expandedCx, tr);
  const bodyCx = lerp(compactCx + lean * 0.55, expandedCx, bx);

  // 3. Six uneven gripping tendrils along y = 0 [leftOffset, rightOffset]
  // Compact span = 260px (-130..+130); Expanded span = 640px (-320..+320)
  const splatWiden = splat * 9.0;
  const pullNarrow = stretchRatio * 22.0;

  const t0L = tendrilCx + lerp(-130 - splatWiden + pullNarrow, -320, tr);
  const t0R = tendrilCx + lerp(-113 - splatWiden * 0.7 + pullNarrow * 0.85, -288, tr);

  const t1L = tendrilCx + lerp(-83 - splatWiden * 0.4 + pullNarrow * 0.55, -226, tr);
  const t1R = tendrilCx + lerp(-65 - splatWiden * 0.3 + pullNarrow * 0.45, -186, tr);

  const t2L = tendrilCx + lerp(-38 + pullNarrow * 0.18, -112, tr);
  const t2R = tendrilCx + lerp(1 - pullNarrow * 0.12, -40, tr);

  const t3L = tendrilCx + lerp(22 - pullNarrow * 0.15, 22, tr);
  const t3R = tendrilCx + lerp(35 - pullNarrow * 0.22, 58, tr);

  const t4L = tendrilCx + lerp(65 + splatWiden * 0.3 - pullNarrow * 0.45, 144, tr);
  const t4R = tendrilCx + lerp(82 + splatWiden * 0.4 - pullNarrow * 0.55, 192, tr);

  const t5L = tendrilCx + lerp(113 + splatWiden * 0.7 - pullNarrow * 0.85, 274, tr);
  const t5R = tendrilCx + lerp(130 + splatWiden - pullNarrow, 320, tr);

  // Concave stretched webbing arch depths between the 6 tendrils
  const webStretch = 1 + stretchRatio * 0.55;
  const w01Y = lerp(12.0 * webStretch, 14.2, tr);
  const w12Y = lerp(8.0 * webStretch, 12.0, tr);
  const w23Y = lerp(9.5 * webStretch, 12.8, tr);
  const w34Y = lerp(13.2 * webStretch, 15.0, tr);
  const w45Y = lerp(10.8 * webStretch, 13.2, tr);

  const w01X = (t0R + t1L) * 0.5;
  const w12X = (t1R + t2L) * 0.5;
  const w23X = (t2R + t3L) * 0.5;
  const w34X = (t3R + t4L) * 0.5;
  const w45X = (t4R + t5L) * 0.5;

  const topSegments = [
    { r: t0R, mx: w01X, my: w01Y, l: t1L },
    { r: t1R, mx: w12X, my: w12Y, l: t2L },
    { r: t2R, mx: w23X, my: w23Y, l: t3L },
    { r: t3R, mx: w34X, my: w34Y, l: t4L },
    { r: t4R, mx: w45X, my: w45Y, l: t5L },
  ];

  let topBodyCmd = `M ${fmt(t0L)} 0 L ${fmt(t0R)} 0`;
  let topWebRimCmd = "";
  for (const seg of topSegments) {
    const span = seg.l - seg.r;
    const c1x = seg.r + span * 0.18;
    const c2x = seg.mx - span * 0.2;
    const c3x = seg.mx + span * 0.2;
    const c4x = seg.l - span * 0.18;
    const arch =
      ` C ${fmt(c1x)} ${fmt(seg.my * 0.72)}, ${fmt(c2x)} ${fmt(seg.my)}, ${fmt(seg.mx)} ${fmt(seg.my)}` +
      ` C ${fmt(c3x)} ${fmt(seg.my)}, ${fmt(c4x)} ${fmt(seg.my * 0.68)}, ${fmt(seg.l)} 0`;
    topBodyCmd += arch;
    topWebRimCmd +=
      ` M ${fmt(seg.r)} 0.6` +
      ` C ${fmt(c1x)} ${fmt(seg.my * 0.72)}, ${fmt(c2x)} ${fmt(seg.my)}, ${fmt(seg.mx)} ${fmt(seg.my)}` +
      ` C ${fmt(c3x)} ${fmt(seg.my)}, ${fmt(c4x)} ${fmt(seg.my * 0.68)}, ${fmt(seg.l)} 0.6`;
  }
  topBodyCmd += ` L ${fmt(t5R)} 0`;

  // 4. Lower silhouette: morphs seamlessly from undulating 260x72 3-drip compact biomass
  // into the 640x340 symbiote-framed Dynamic Island chamber with 3 uneven bottom drips.
  const maxY = input.canvasHeight - 1.5;
  const baseBottomY = lerp(
    45.5 - splat * 6.5 + pull * 0.88 + breathA * 0.8,
    Math.min(319.0, input.canvasHeight - 25.0),
    by
  );

  // Outer side wall X coordinates
  const wallHalfW = lerp(108 + splat * 7 - stretchRatio * 24, 304, bx);
  const wallL = bodyCx - wallHalfW;
  const wallR = bodyCx + wallHalfW;

  // Three uneven drips (right-short, right-center longest, left-mid medium)
  const d1X = bodyCx + lerp(76 - stretchRatio * 18, 223, bx);
  const d1TipY = clamp(
    lerp(45.0 - splat * 5 + pull * 0.65 + breathB, baseBottomY + 12.0, by),
    24,
    maxY
  );

  const d2X = bodyCx + lerp(37.5 + lean * 0.35 - stretchRatio * 14, 74, bx);
  const d2TipY = clamp(
    lerp(
      71.8 - splat * 8.5 + pull * 0.28 + breathA + extraDripY,
      baseBottomY + 22.0 + breathA * 0.6,
      by
    ),
    34,
    maxY
  );

  const d3X = bodyCx + lerp(-62.5 + stretchRatio * 16, -200, bx);
  const d3TipY = clamp(
    lerp(57.2 - splat * 6.5 + pull * 0.52 - breathB, baseBottomY + 16.0 - breathB * 0.5, by),
    28,
    maxY
  );

  let lowerContourCmd: string;
  if (by < 0.08 && bx < 0.08) {
    // Pure organic undulating compact lower silhouette (zero pill/box flatness!)
    const bellyX = bodyCx - 9.0 + lean * 0.45;
    const bellyY = clamp(46.8 - splat * 6.5 + pull + breathA * 0.7, 26, maxY);
    lowerContourCmd =
      ` C ${fmt(t5R - 7)} 6.8, ${fmt(t5R - 16)} 12.5, ${fmt(wallR - 2)} ${fmt(18.5 + pull * 0.25)}` +
      ` C ${fmt(d1X + 16)} ${fmt(23.5 + pull * 0.3)}, ${fmt(d1X + 8)} ${fmt(d1TipY - 6)}, ${fmt(d1X)} ${fmt(d1TipY)}` +
      ` C ${fmt(d1X - 5)} ${fmt(d1TipY)}, ${fmt(d1X - 8)} ${fmt(31.5 + pull * 0.45)}, ${fmt(d2X + 16)} ${fmt(32.0 + pull * 0.5)}` +
      ` C ${fmt(d2X + 8)} ${fmt(38.5 + pull * 0.4)}, ${fmt(d2X + 5.8)} ${fmt(d2TipY - 8)}, ${fmt(d2X)} ${fmt(d2TipY)}` +
      ` C ${fmt(d2X - 5.6)} ${fmt(d2TipY)}, ${fmt(d2X - 7.5)} ${fmt(bellyY - 3)}, ${fmt(bellyX + 28)} ${fmt(bellyY - 4)}` +
      ` C ${fmt(bellyX + 18)} ${fmt(bellyY)}, ${fmt(bellyX + 8)} ${fmt(bellyY)}, ${fmt(bellyX)} ${fmt(bellyY)}` +
      ` C ${fmt(bellyX - 14)} ${fmt(bellyY)}, ${fmt(bellyX - 23)} ${fmt(34.5 + pull * 0.6)}, ${fmt(d3X + 14)} ${fmt(35.5 + pull * 0.55)}` +
      ` C ${fmt(d3X + 7)} ${fmt(39.5 + pull * 0.5)}, ${fmt(d3X + 5)} ${fmt(d3TipY)}, ${fmt(d3X)} ${fmt(d3TipY)}` +
      ` C ${fmt(d3X - 5)} ${fmt(d3TipY)}, ${fmt(d3X - 8)} ${fmt(34 + pull * 0.4)}, ${fmt(wallL + 10)} ${fmt(25.5 + pull * 0.3)}` +
      ` C ${fmt(t0L + 22)} 17.5, ${fmt(t0L + 11)} 10.2, ${fmt(t0L)} 0`;
  } else {
    // Continuous morph into & fully expanded 640x340 symbiote vessel with flared tendril shoulders & 3 uneven bottom drips
    const shoulderY = lerp(22, 44, by);
    const cornerTopY = Math.max(shoulderY + 4, baseBottomY - lerp(12, 31, by));
    const cornerRadX = lerp(18, 32, bx);

    lowerContourCmd =
      ` C ${fmt(lerp(t5R - 9, wallR + 6, bx))} ${fmt(lerp(9, 11, by))}, ${fmt(wallR)} ${fmt(lerp(16, 24, by))}, ${fmt(wallR)} ${fmt(shoulderY)}` +
      ` L ${fmt(wallR)} ${fmt(cornerTopY)}` +
      ` C ${fmt(wallR)} ${fmt(baseBottomY - 2)}, ${fmt(wallR - cornerRadX * 0.4)} ${fmt(baseBottomY)}, ${fmt(wallR - cornerRadX)} ${fmt(baseBottomY)}` +
      ` L ${fmt(d1X + 16)} ${fmt(baseBottomY)}` +
      ` C ${fmt(d1X + 8)} ${fmt(baseBottomY)}, ${fmt(d1X + 5.5)} ${fmt(d1TipY)}, ${fmt(d1X)} ${fmt(d1TipY)}` +
      ` C ${fmt(d1X - 5.5)} ${fmt(d1TipY)}, ${fmt(d1X - 8)} ${fmt(baseBottomY)}, ${fmt(d1X - 16)} ${fmt(baseBottomY)}` +
      ` L ${fmt(d2X + 19)} ${fmt(baseBottomY)}` +
      ` C ${fmt(d2X + 9.5)} ${fmt(baseBottomY)}, ${fmt(d2X + 6.8)} ${fmt(d2TipY)}, ${fmt(d2X)} ${fmt(d2TipY)}` +
      ` C ${fmt(d2X - 6.8)} ${fmt(d2TipY)}, ${fmt(d2X - 9.5)} ${fmt(baseBottomY)}, ${fmt(d2X - 19)} ${fmt(baseBottomY)}` +
      ` L ${fmt(d3X + 17)} ${fmt(baseBottomY)}` +
      ` C ${fmt(d3X + 8.5)} ${fmt(baseBottomY)}, ${fmt(d3X + 6)} ${fmt(d3TipY)}, ${fmt(d3X)} ${fmt(d3TipY)}` +
      ` C ${fmt(d3X - 6)} ${fmt(d3TipY)}, ${fmt(d3X - 8.5)} ${fmt(baseBottomY)}, ${fmt(d3X - 17)} ${fmt(baseBottomY)}` +
      ` L ${fmt(wallL + cornerRadX)} ${fmt(baseBottomY)}` +
      ` C ${fmt(wallL + cornerRadX * 0.4)} ${fmt(baseBottomY)}, ${fmt(wallL)} ${fmt(baseBottomY - 2)}, ${fmt(wallL)} ${fmt(cornerTopY)}` +
      ` L ${fmt(wallL)} ${fmt(shoulderY)}` +
      ` C ${fmt(wallL)} ${fmt(lerp(16, 24, by))}, ${fmt(lerp(t0L + 9, wallL - 6, bx))} ${fmt(lerp(9, 11, by))}, ${fmt(t0L)} 0`;
  }

  // 5. Stretched membrane fenestration holes (evenodd negative-space cutouts right below taut webbing bays)
  const hole1 = buildOvalHolePath(
    w01X + 0.5,
    w01Y + lerp(4.4, 5.2, tr),
    lerp(4.4, 7.2, tr) * (1 - stretchRatio * 0.35),
    lerp(1.6, 2.2, tr)
  );
  const hole2 = buildOvalHolePath(
    w34X - 0.4,
    w34Y + lerp(4.6, 5.4, tr),
    lerp(5.2, 8.2, tr) * (1 - stretchRatio * 0.35),
    lerp(1.75, 2.35, tr)
  );
  const hole3 =
    tr > 0.35
      ? buildOvalHolePath(
          w45X,
          w45Y + 4.8,
          6.4 * ((tr - 0.35) / 0.65),
          1.95 * ((tr - 0.35) / 0.65)
        )
      : "";

  const holesCmd = hole1 + hole2 + hole3;
  const bodyPath = `${topBodyCmd}${lowerContourCmd} Z${holesCmd}`;
  const rimPath = `${topWebRimCmd} M ${fmt(t5R - 0.4)} 0.6${lowerContourCmd.slice(0, lowerContourCmd.lastIndexOf(","))}, ${fmt(t0L + 0.4)} 0.6`;
  const fenestrationRimPath = holesCmd;

  // 6. Wet specular streaks (sharp glossy liquid ribbons along tendrils, brow, walls, and longest drip)
  const headX = bodyCx + lerp(-9.0 + lean * 0.45, 0, bx);
  const headY = lerp(25.5 - splat * 3.2 + pull * 0.92 + breathA * 0.35, 36.0, by);

  let streaksPath =
    // Left tendril sheen
    `M ${fmt(t0L + 15)} 6.2 C ${fmt(t0L + 24)} 11.5, ${fmt(t0L + 35)} 15.6, ${fmt(t0L + 46)} 18.8` +
    ` C ${fmt(t0L + 45)} 20.1, ${fmt(t0L + 42.5)} 19.9, ${fmt(t0L + 40)} 19.0` +
    ` C ${fmt(t0L + 31)} 16.0, ${fmt(t0L + 22)} 12.0, ${fmt(t0L + 14.2)} 7.3 Z` +
    // Longest drip vertical wet highlight
    ` M ${fmt(d2X - 1.9)} ${fmt(d2TipY - 19)}` +
    ` C ${fmt(d2X - 1.3)} ${fmt(d2TipY - 12)}, ${fmt(d2X - 1.5)} ${fmt(d2TipY - 7)}, ${fmt(d2X - 1.1)} ${fmt(d2TipY - 3.6)}` +
    ` C ${fmt(d2X + 0.1)} ${fmt(d2TipY - 3.2)}, ${fmt(d2X + 0.5)} ${fmt(d2TipY - 6)}, ${fmt(d2X + 0.1)} ${fmt(d2TipY - 11.5)} Z` +
    // Left drip wet bead streak
    ` M ${fmt(d3X - 1.5)} ${fmt(d3TipY - 12)}` +
    ` C ${fmt(d3X - 1.0)} ${fmt(d3TipY - 8)}, ${fmt(d3X - 1.0)} ${fmt(d3TipY - 5)}, ${fmt(d3X - 0.6)} ${fmt(d3TipY - 3.2)}` +
    ` C ${fmt(d3X + 0.4)} ${fmt(d3TipY - 3.1)}, ${fmt(d3X + 0.6)} ${fmt(d3TipY - 5.5)}, ${fmt(d3X + 0.1)} ${fmt(d3TipY - 9.5)} Z`;

  if (by < 0.35) {
    // Compact brow & right-flank wet streaks
    streaksPath +=
      ` M ${fmt(headX - 22)} ${fmt(headY - 11)}` +
      ` C ${fmt(headX - 17)} ${fmt(headY - 14.5)}, ${fmt(headX - 10)} ${fmt(headY - 15.5)}, ${fmt(headX - 3)} ${fmt(headY - 14.6)}` +
      ` C ${fmt(headX - 3.5)} ${fmt(headY - 13.0)}, ${fmt(headX - 9.5)} ${fmt(headY - 13.0)}, ${fmt(headX - 14.5)} ${fmt(headY - 11.5)}` +
      ` C ${fmt(headX - 18.5)} ${fmt(headY - 10.2)}, ${fmt(headX - 21)} ${fmt(headY - 9.0)}, ${fmt(headX - 22)} ${fmt(headY - 11)} Z` +
      ` M ${fmt(t5R - 58)} 19.2 C ${fmt(t5R - 48)} 17.2, ${fmt(t5R - 37)} 14.0, ${fmt(t5R - 27)} 9.4` +
      ` C ${fmt(t5R - 27.5)} 10.9, ${fmt(t5R - 37.5)} 15.6, ${fmt(t5R - 48.5)} 18.8 Z`;
  } else {
    // Expanded left-wall vertical glossy streak
    const sTop = 48;
    const sBot = Math.min(126, baseBottomY - 40);
    if (sBot > sTop + 16) {
      streaksPath +=
        ` M ${fmt(wallL + 5.2)} ${fmt(sTop)}` +
        ` L ${fmt(wallL + 6.9)} ${fmt(sTop)}` +
        ` L ${fmt(wallL + 6.6)} ${fmt(sBot)}` +
        ` L ${fmt(wallL + 5.2)} ${fmt(sBot)} Z`;
    }
  }

  return {
    bodyPath,
    rimPath,
    fenestrationRimPath,
    streaksPath,
    headX,
    headY,
  };
}

/**
 * Generates the ~220ms post-snap tendril whip-retraction inside the 268x80 window:
 * Retracts the snapped tendrils inward/downward into the 52x52 rounded squircle centered at (134, 40)
 * before Rust atomically shrinks 268x80 -> 68x68.
 */
export function computeRetractingSlimeFrame(
  input: SlimeRetractInput
): SymbioteFrameGeometry {
  const r = clamp(input.progress, 0, 1);
  const ease = easeOutCubic(r);
  const whip = 1 - Math.pow(1 - r, 4.0);

  const cx = lerp(134.0 + clamp(input.leanPx, -16, 16), 134.0, ease);
  const cy = lerp(51.0, 40.0, ease);

  const halfW = lerp(34.0, 26.0, ease);
  const halfH = lerp(23.0, 26.0, ease);
  const k = 0.63;

  const topTipY = lerp(3.0, cy - halfH, whip);
  const topHandleX = lerp(6.5, halfW * k, ease);
  const sideHandleY = halfH * k;
  const botHandleX = halfW * k;
  const botY = cy + halfH;

  const closed =
    `M ${fmt(cx)} ${fmt(topTipY)}` +
    ` C ${fmt(cx + topHandleX)} ${fmt(topTipY)}, ${fmt(cx + halfW)} ${fmt(cy - sideHandleY)}, ${fmt(cx + halfW)} ${fmt(cy)}` +
    ` C ${fmt(cx + halfW)} ${fmt(cy + sideHandleY)}, ${fmt(cx + botHandleX)} ${fmt(botY)}, ${fmt(cx)} ${fmt(botY)}` +
    ` C ${fmt(cx - botHandleX)} ${fmt(botY)}, ${fmt(cx - halfW)} ${fmt(cy + sideHandleY)}, ${fmt(cx - halfW)} ${fmt(cy)}` +
    ` C ${fmt(cx - halfW)} ${fmt(cy - sideHandleY)}, ${fmt(cx - topHandleX)} ${fmt(topTipY)}, ${fmt(cx)} ${fmt(topTipY)} Z`;

  const streak =
    `M ${fmt(cx - 15)} ${fmt(cy - 11.5)}` +
    ` C ${fmt(cx - 13)} ${fmt(cy - 16.5)}, ${fmt(cx - 8)} ${fmt(cy - 18.5)}, ${fmt(cx - 2)} ${fmt(cy - 18.0)}` +
    ` C ${fmt(cx - 2.5)} ${fmt(cy - 16.3)}, ${fmt(cx - 7.5)} ${fmt(cy - 16.0)}, ${fmt(cx - 11)} ${fmt(cy - 13.5)} Z`;

  return {
    bodyPath: closed,
    rimPath: closed,
    fenestrationRimPath: "",
    streaksPath: streak,
    headX: cx,
    headY: cy,
  };
}
