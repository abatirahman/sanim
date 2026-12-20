import type { ThemeState } from "../types/sanim";

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const DEFAULT_ACCENT_HEX = "#3b82f6";

export const DEFAULT_THEME: ThemeState = {
  mode: "dark",
  accent_color: DEFAULT_ACCENT_HEX,
  panel_bg_color: "#12141c",
  panel_opacity: 0.94,
  bubble_size: 52,
};

const DARK_INK_HEX = "#0f172a";
const LIGHT_INK_HEX = "#f8fafc";

export function parseHexToRgb(hex: string, fallback = "#12141c"): RgbColor {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim() : fallback;
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

function channelToLinear(value255: number): number {
  const srgb = value255 / 255;
  return srgb <= 0.04045
    ? srgb / 12.92
    : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 relative luminance in [0, 1] */
export function getRelativeLuminance(rgb: RgbColor): number {
  return (
    0.2126 * channelToLinear(rgb.r) +
    0.7152 * channelToLinear(rgb.g) +
    0.0722 * channelToLinear(rgb.b)
  );
}

/** WCAG 2.1 contrast ratio in [1, 21] */
export function getWcagContrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface AutoContrastResult {
  foregroundHex: string;
  isLightBackground: boolean;
  contrastRatio: number;
}

/**
 * Computes automatic luminance auto-contrast silently so text color
 * adapts cleanly (dark ink vs. light ink) to any user-chosen background color.
 */
export function computeAutoContrast(bgHex: string): AutoContrastResult {
  const bgLum = getRelativeLuminance(parseHexToRgb(bgHex));
  const darkInkLum = getRelativeLuminance(parseHexToRgb(DARK_INK_HEX));
  const lightInkLum = getRelativeLuminance(parseHexToRgb(LIGHT_INK_HEX));

  const contrastWithDarkInk = getWcagContrastRatio(bgLum, darkInkLum);
  const contrastWithLightInk = getWcagContrastRatio(bgLum, lightInkLum);

  if (contrastWithDarkInk >= contrastWithLightInk) {
    return {
      foregroundHex: DARK_INK_HEX,
      isLightBackground: true,
      contrastRatio: contrastWithDarkInk,
    };
  }

  return {
    foregroundHex: LIGHT_INK_HEX,
    isLightBackground: false,
    contrastRatio: contrastWithLightInk,
  };
}

function darkenRgb(rgb: RgbColor, factor: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(rgb.r * (1 - factor));
  const g = clamp(rgb.g * (1 - factor));
  const b = clamp(rgb.b * (1 - factor));
  return `rgb(${r}, ${g}, ${b})`;
}

export function resolveEffectivePanelBackgroundHex(theme: ThemeState): string {
  if (theme.mode === "dark") return "#141720";
  if (theme.mode === "light") return "#f8fafc";
  return /^#[0-9a-fA-F]{6}$/.test(theme.panel_bg_color)
    ? theme.panel_bg_color
    : "#141720";
}

export function resolveEffectivePanelOpacity(theme: ThemeState): number {
  if (theme.mode === "dark") return 0.96;
  if (theme.mode === "light") return 0.97;
  const raw = Number.isFinite(theme.panel_opacity) ? theme.panel_opacity : 0.96;
  return Math.max(0.65, Math.min(1.0, raw));
}

/**
 * Syncs all theme & silent auto-contrast CSS Custom Properties onto `:root`
 * across both `bubble_window` and `panel_window`.
 */
export function applyThemeToDocument(theme: ThemeState): AutoContrastResult {
  const root = document.documentElement;
  const bgHex = resolveEffectivePanelBackgroundHex(theme);
  const bgRgb = parseHexToRgb(bgHex, "#141720");
  const opacity = resolveEffectivePanelOpacity(theme);
  const bubbleSize = Math.max(
    48,
    Math.min(56, Math.round(theme.bubble_size || 52))
  );

  const panelContrast = computeAutoContrast(bgHex);
  const accentHex = /^#[0-9a-fA-F]{6}$/.test(theme.accent_color)
    ? theme.accent_color
    : DEFAULT_ACCENT_HEX;
  const accentRgb = parseHexToRgb(accentHex, DEFAULT_ACCENT_HEX);
  const accentContrast = computeAutoContrast(accentHex);

  root.style.setProperty("--sanim-accent", accentHex);
  root.style.setProperty("--sanim-accent-shade", darkenRgb(accentRgb, 0.16));
  root.style.setProperty(
    "--sanim-accent-fg",
    accentContrast.isLightBackground ? "#0f172a" : "#ffffff"
  );
  root.style.setProperty(
    "--sanim-accent-soft",
    `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.16)`
  );

  root.style.setProperty(
    "--sanim-panel-bg",
    `rgba(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}, ${opacity.toFixed(2)})`
  );
  // 100% opaque panel surface for full-panel sub-views & menus (zero bleed-through)
  root.style.setProperty(
    "--sanim-panel-solid-bg",
    `rgb(${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b})`
  );
  root.style.setProperty("--sanim-panel-fg", panelContrast.foregroundHex);

  if (panelContrast.isLightBackground) {
    root.style.setProperty("--sanim-panel-muted", "rgba(15, 23, 42, 0.68)");
    root.style.setProperty("--sanim-panel-subtle", "rgba(15, 23, 42, 0.48)");
    root.style.setProperty("--sanim-panel-border", "rgba(15, 23, 42, 0.10)");
    root.style.setProperty("--sanim-surface", "rgba(15, 23, 42, 0.055)");
    root.style.setProperty("--sanim-surface-hover", "rgba(15, 23, 42, 0.095)");
    root.style.setProperty("--sanim-dock-bg", "rgba(15, 23, 42, 0.04)");
  } else {
    root.style.setProperty("--sanim-panel-muted", "rgba(248, 250, 252, 0.70)");
    root.style.setProperty("--sanim-panel-subtle", "rgba(248, 250, 252, 0.48)");
    root.style.setProperty("--sanim-panel-border", "rgba(255, 255, 255, 0.10)");
    root.style.setProperty("--sanim-surface", "rgba(255, 255, 255, 0.065)");
    root.style.setProperty("--sanim-surface-hover", "rgba(255, 255, 255, 0.11)");
    root.style.setProperty("--sanim-dock-bg", "rgba(0, 0, 0, 0.20)");
  }

  root.style.setProperty("--sanim-bubble-size", `${bubbleSize}px`);
  root.dataset.themeMode = theme.mode;

  return panelContrast;
}
