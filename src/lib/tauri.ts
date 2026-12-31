import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { DEFAULT_THEME } from "./theme";
import type {
  BubbleDragStatus,
  BubbleStatePayload,
  FrozenFramePayload,
  Language,
  PanelOpenPayload,
  PanelOrigin,
  PanelShellSnapshot,
  PersistedState,
  PomodoroPhase,
  PomodoroSnapshot,
  ShortcutKind,
  SnipSelectionInput,
  ThemeMode,
  ThemeState,
  ToastPayload,
  VisibilityPayload,
  WindowKind,
} from "../types/sanim";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

const FALLBACK_DEV_STATE: PersistedState = {
  window: {
    bubble_x: null,
    bubble_y: null,
    panel_pinned: false,
    top_attached: false,
  },
  theme: DEFAULT_THEME,
  language: "en",
  onboarding_completed: true,
  autostart_enabled: false,
  notes: "",
  todos: [],
  snippets: [],
  pomodoro: {
    focus_minutes: 25,
    break_minutes: 5,
    chime_enabled: true,
  },
  custom_shortcuts: [
    {
      id: "preset-calculator",
      name: "Calculator",
      icon: "🧮",
      kind: "preset",
      target: "calculator",
    },
    {
      id: "preset-camera",
      name: "Camera",
      icon: "📷",
      kind: "preset",
      target: "camera",
    },
    {
      id: "preset-files",
      name: "Files",
      icon: "📁",
      kind: "preset",
      target: "files",
    },
  ],
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export function resolveCurrentWindowKind(): WindowKind {
  const params = new URLSearchParams(window.location.search);
  const queryKind = params.get("window");
  if (
    queryKind === "bubble" ||
    queryKind === "panel" ||
    queryKind === "snip_overlay" ||
    queryKind === "webgl_spike"
  ) {
    return queryKind;
  }

  if (isTauriRuntime()) {
    const label = getCurrentWindow().label;
    if (label === "panel_window") return "panel";
    if (label === "snip_overlay_window") return "snip_overlay";
    if (label === "webgl_spike_window") return "webgl_spike";
  }

  return "bubble";
}

export function originToCssTransformOrigin(origin: PanelOrigin): string {
  switch (origin) {
    case "bottom-right":
      return "bottom right";
    case "bottom-left":
      return "bottom left";
    case "top-right":
      return "top right";
    case "top-left":
      return "top left";
  }
}

export async function getAppState(): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    return FALLBACK_DEV_STATE;
  }
  return invoke<PersistedState>("get_app_state");
}

export async function updateTheme(theme: ThemeState): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.theme = { ...theme };
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("update_theme", { theme });
}

export async function completeOnboarding(
  mode: ThemeMode,
  autostartEnabled: boolean,
  language: Language
): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.theme = { ...FALLBACK_DEV_STATE.theme, mode };
    FALLBACK_DEV_STATE.autostart_enabled = autostartEnabled;
    FALLBACK_DEV_STATE.language = language;
    FALLBACK_DEV_STATE.onboarding_completed = true;
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("complete_onboarding", {
    mode,
    autostartEnabled,
    language,
  });
}

export async function setLanguage(
  language: Language
): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.language = language;
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("set_language", { language });
}

export async function setAutostartPreference(
  enabled: boolean
): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.autostart_enabled = enabled;
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("set_autostart_preference", { enabled });
}

/* Notes & To-Do Commands */

export async function saveNotes(notes: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.notes = notes;
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("save_notes", { notes });
}

export async function addTodo(text: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.todos = [
      ...FALLBACK_DEV_STATE.todos,
      { id: `todo-${Date.now()}`, text, completed: false, created_at: Date.now() },
    ];
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("add_todo", { text });
}

export async function toggleTodo(id: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.todos = FALLBACK_DEV_STATE.todos.map((t) =>
      t.id === id ? { ...t, completed: !t.completed } : t
    );
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("toggle_todo", { id });
}

export async function deleteTodo(id: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.todos = FALLBACK_DEV_STATE.todos.filter((t) => t.id !== id);
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("delete_todo", { id });
}

/* Snippets Commands (Rust arboard clipboard) */

export async function upsertSnippet(params: {
  id?: string;
  title: string;
  content: string;
}): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    const now = Date.now();
    if (params.id) {
      FALLBACK_DEV_STATE.snippets = FALLBACK_DEV_STATE.snippets.map((s) =>
        s.id === params.id
          ? { ...s, title: params.title, content: params.content, updated_at: now }
          : s
      );
    } else {
      FALLBACK_DEV_STATE.snippets = [
        {
          id: `snip-${now}`,
          title: params.title,
          content: params.content,
          updated_at: now,
        },
        ...FALLBACK_DEV_STATE.snippets,
      ];
    }
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("upsert_snippet", {
    id: params.id ?? null,
    title: params.title,
    content: params.content,
  });
}

export async function deleteSnippet(id: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.snippets = FALLBACK_DEV_STATE.snippets.filter(
      (s) => s.id !== id
    );
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("delete_snippet", { id });
}

export async function copySnippetToClipboard(content: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("copy_snippet_to_clipboard", { content });
}

/* Pomodoro Commands (100% Rust backend timer) */

export async function getPomodoroState(): Promise<PomodoroSnapshot> {
  if (!isTauriRuntime()) {
    return {
      phase: "focus",
      status: "idle",
      remainingSeconds: 25 * 60,
      totalSeconds: 25 * 60,
      focusMinutes: 25,
      breakMinutes: 5,
      chimeEnabled: true,
    };
  }
  return invoke<PomodoroSnapshot>("get_pomodoro_state");
}

export async function pomodoroStart(): Promise<PomodoroSnapshot> {
  return invoke<PomodoroSnapshot>("pomodoro_start");
}

export async function pomodoroPause(): Promise<PomodoroSnapshot> {
  return invoke<PomodoroSnapshot>("pomodoro_pause");
}

export async function pomodoroReset(
  phase?: PomodoroPhase
): Promise<PomodoroSnapshot> {
  return invoke<PomodoroSnapshot>("pomodoro_reset", { phase: phase ?? null });
}

export async function updatePomodoroConfig(params: {
  focusMinutes: number;
  breakMinutes: number;
  chimeEnabled: boolean;
}): Promise<PomodoroSnapshot> {
  return invoke<PomodoroSnapshot>("update_pomodoro_config", params);
}

/* Custom Shortcuts & Native OS Dialog Picker */

export async function upsertShortcut(params: {
  id?: string;
  name: string;
  icon: string;
  kind: ShortcutKind;
  target: string;
}): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    const next = {
      id: params.id ?? `sc-${Date.now()}`,
      name: params.name,
      icon: params.icon || "⚡",
      kind: params.kind,
      target: params.target,
    };
    FALLBACK_DEV_STATE.custom_shortcuts = params.id
      ? FALLBACK_DEV_STATE.custom_shortcuts.map((s) =>
          s.id === params.id ? next : s
        )
      : [...FALLBACK_DEV_STATE.custom_shortcuts, next];
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("upsert_shortcut", {
    id: params.id ?? null,
    name: params.name,
    icon: params.icon,
    kind: params.kind,
    target: params.target,
  });
}

export async function deleteShortcut(id: string): Promise<PersistedState> {
  if (!isTauriRuntime()) {
    FALLBACK_DEV_STATE.custom_shortcuts =
      FALLBACK_DEV_STATE.custom_shortcuts.filter((s) => s.id !== id);
    return { ...FALLBACK_DEV_STATE };
  }
  return invoke<PersistedState>("delete_shortcut", { id });
}

export async function launchShortcut(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("launch_shortcut", { id });
}

export async function pickLocalPathWithGuard(
  directory: boolean
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  await invoke("set_dialog_guard", { active: true });
  try {
    const selected = await openDialog({
      multiple: false,
      directory,
      title: directory
        ? "Select Folder Shortcut"
        : "Select Application or File Shortcut",
    });
    if (typeof selected === "string") {
      return selected;
    }
    return null;
  } finally {
    await invoke("set_dialog_guard", { active: false });
  }
}

/* Screenshot-to-Clipboard Pipeline */

export async function captureFullScreen(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("capture_full_screen");
}

export async function beginRegionSnip(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("begin_region_snip");
}

export async function getFrozenSnipFrame(): Promise<FrozenFramePayload> {
  return invoke<FrozenFramePayload>("get_frozen_snip_frame");
}

export async function completeRegionSnip(
  selection: SnipSelectionInput
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("complete_region_snip", { selection });
}

export async function cancelRegionSnip(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("cancel_region_snip");
}

/* Window Shell Commands */

export async function getBubbleShellState(): Promise<BubbleStatePayload> {
  if (!isTauriRuntime()) {
    return {
      isOpen: false,
      isPinned: false,
      isWayland: false,
      isTopAttached: false,
      isIslandOpen: false,
      isIslandCollapsing: false,
      compactOffsetX: 0,
      isRetracting: false,
      justAttached: false,
    };
  }
  return invoke<BubbleStatePayload>("get_bubble_shell_state");
}

export async function getPanelShellState(): Promise<PanelShellSnapshot> {
  if (!isTauriRuntime()) {
    return {
      isOpen: true,
      isPinned: false,
      origin: "bottom-right",
      isWayland: false,
    };
  }
  return invoke<PanelShellSnapshot>("get_panel_shell_state");
}

export async function beginBubblePointer(
  reducedMotion = false
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("begin_bubble_pointer", { reducedMotion });
}

export async function updateBubbleDrag(
  deltaX: number,
  deltaY: number
): Promise<BubbleDragStatus> {
  if (!isTauriRuntime()) {
    return {
      isTopAttached: false,
      isRetracting: false,
      stretchPullPx: 0,
      stretchLeanPx: 0,
    };
  }
  return invoke<BubbleDragStatus>("update_bubble_drag", { deltaX, deltaY });
}

export async function startWaylandBubbleDrag(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("start_wayland_bubble_drag");
}

export async function endBubblePointer(didDrag: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("end_bubble_pointer", { didDrag });
}

export async function closePanel(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("close_panel");
}

export async function confirmHidePanel(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("confirm_hide_panel");
}

export async function confirmCollapseTopIsland(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("confirm_collapse_top_island");
}

export async function setDialogGuard(active: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_dialog_guard", { active });
}

export async function setPanelPinned(pinned: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return pinned;
  return invoke<boolean>("set_panel_pinned", { pinned });
}

/* Cross-Window Event Subscriptions */

export async function onBubbleState(
  handler: (payload: BubbleStatePayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<BubbleStatePayload>("sanim://bubble-state", (event) => {
    handler(event.payload);
  });
}

export async function onVisibilityChanged(
  handler: (payload: VisibilityPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<VisibilityPayload>("sanim://visibility-changed", (event) => {
    handler(event.payload);
  });
}

export async function onMascotSuccess(
  handler: () => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("sanim://mascot-success", () => {
    handler();
  });
}

export async function onToast(
  handler: (payload: ToastPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ToastPayload>("sanim://toast", (event) => {
    handler(event.payload);
  });
}

export async function onPomodoroTick(
  handler: (payload: PomodoroSnapshot) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PomodoroSnapshot>("sanim://pomodoro-tick", (event) => {
    handler(event.payload);
  });
}

export async function onPomodoroChime(
  handler: () => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("sanim://pomodoro-chime", () => {
    handler();
  });
}

export async function onStateUpdated(
  handler: (state: PersistedState) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PersistedState>("sanim://state-updated", (event) => {
    handler(event.payload);
  });
}

export async function onPanelOpen(
  handler: (payload: PanelOpenPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PanelOpenPayload>("sanim://panel-open", (event) => {
    handler(event.payload);
  });
}

export async function onPanelClosing(
  handler: () => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("sanim://panel-closing", () => {
    handler();
  });
}
