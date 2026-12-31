export type WindowKind = "bubble" | "panel" | "snip_overlay" | "webgl_spike";

export type PanelOrigin =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left";

export type WorkspaceTab = "notes" | "snippets" | "pomodoro";

export type MascotState = "IDLE" | "HOVER" | "DRAG" | "OPEN" | "SUCCESS";

export type ThemeMode = "dark" | "light" | "custom";

export type Language = "en" | "id";

export interface PersistedWindowState {
  bubble_x: number | null;
  bubble_y: number | null;
  panel_pinned: boolean;
  top_attached: boolean;
}

export interface ThemeState {
  mode: ThemeMode;
  accent_color: string;
  panel_bg_color: string;
  panel_opacity: number;
  bubble_size: number;
}

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  created_at: number;
}

export interface SnippetItem {
  id: string;
  title: string;
  content: string;
  updated_at: number;
}

export interface PomodoroSettings {
  focus_minutes: number;
  break_minutes: number;
  chime_enabled: boolean;
}

export type PomodoroPhase = "focus" | "break";
export type PomodoroRunStatus = "idle" | "running" | "paused";

export interface PomodoroSnapshot {
  phase: PomodoroPhase;
  status: PomodoroRunStatus;
  remainingSeconds: number;
  totalSeconds: number;
  focusMinutes: number;
  breakMinutes: number;
  chimeEnabled: boolean;
}

export type ShortcutKind = "preset" | "url" | "local_path";

export interface CustomShortcut {
  id: string;
  name: string;
  icon: string;
  kind: ShortcutKind;
  target: string;
}

export interface PersistedState {
  window: PersistedWindowState;
  theme: ThemeState;
  language: Language;
  onboarding_completed: boolean;
  autostart_enabled: boolean;
  notes: string;
  todos: TodoItem[];
  snippets: SnippetItem[];
  pomodoro: PomodoroSettings;
  custom_shortcuts: CustomShortcut[];
}

export interface PanelOpenPayload {
  origin: PanelOrigin;
  pinned: boolean;
}

export interface BubbleStatePayload {
  isOpen: boolean;
  isPinned: boolean;
  isWayland: boolean;
  isTopAttached: boolean;
  isIslandOpen: boolean;
  isIslandCollapsing: boolean;
  compactOffsetX: number;
  isRetracting: boolean;
  justAttached: boolean;
}

export interface BubbleDragStatus {
  isTopAttached: boolean;
  isRetracting: boolean;
  stretchPullPx: number;
  stretchLeanPx: number;
}

export interface VisibilityPayload {
  visible: boolean;
}

export interface ToastPayload {
  key: string;
}

export interface FrozenFramePayload {
  pngDataUrl: string;
  physWidth: number;
  physHeight: number;
  scaleFactor: number;
}

export interface SnipSelectionInput {
  cssX: number;
  cssY: number;
  cssWidth: number;
  cssHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface PanelShellSnapshot {
  isOpen: boolean;
  isPinned: boolean;
  origin: PanelOrigin;
  isWayland: boolean;
}
