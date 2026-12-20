import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Crop,
  Monitor,
  Pin,
  Settings,
} from "lucide-react";
import { NotesTodoTab } from "../components/NotesTodoTab";
import { OnboardingView } from "../components/OnboardingView";
import { PomodoroTab } from "../components/PomodoroTab";
import { SettingsView } from "../components/SettingsView";
import {
  ShortcutEditorView,
  ShortcutsDock,
} from "../components/ShortcutsDock";
import { SnippetsTab } from "../components/SnippetsTab";
import { ToastPill } from "../components/ToastPill";
import { getCopy, translateToastKey } from "../lib/i18n";
import {
  beginRegionSnip,
  captureFullScreen,
  closePanel,
  completeOnboarding,
  confirmHidePanel,
  getAppState,
  getPanelShellState,
  onPanelClosing,
  onPanelOpen,
  onStateUpdated,
  onToast,
  originToCssTransformOrigin,
  setAutostartPreference,
  setLanguage,
  setPanelPinned,
  updateTheme,
} from "../lib/tauri";
import { applyThemeToDocument, DEFAULT_THEME } from "../lib/theme";
import type {
  CustomShortcut,
  Language,
  PanelOrigin,
  PersistedState,
  ThemeState,
  WorkspaceTab,
} from "../types/sanim";

type PanelAnimPhase = "entering" | "open" | "closing" | "closed";
type ActiveSubView =
  | { kind: "none" }
  | { kind: "settings" }
  | { kind: "shortcut_editor"; editing: CustomShortcut | null };

const TOAST_DURATION_MS = 1500;

export const PanelWindow: React.FC = () => {
  const [origin, setOrigin] = useState<PanelOrigin>("bottom-right");
  const [isPinned, setIsPinned] = useState(false);
  const [phase, setPhase] = useState<PanelAnimPhase>("open");
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("notes");
  const [subView, setSubView] = useState<ActiveSubView>({ kind: "none" });
  const [screenshotMenuOpen, setScreenshotMenuOpen] = useState(false);
  const [appState, setAppState] = useState<PersistedState | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState(false);

  const closeFallbackTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const screenshotMenuRef = useRef<HTMLDivElement | null>(null);
  const languageRef = useRef<Language>("en");

  const language: Language = appState?.language ?? "en";
  languageRef.current = language;
  const copy = getCopy(language);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, TOAST_DURATION_MS);
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeFallbackTimerRef.current !== null) {
      window.clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
  }, []);

  const triggerOpenAnimation = useCallback(
    (nextOrigin: PanelOrigin, nextPinned: boolean) => {
      clearCloseTimer();
      setOrigin(nextOrigin);
      setIsPinned(nextPinned);
      setScreenshotMenuOpen(false);
      setPhase("entering");
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setPhase("open");
        });
      });
    },
    [clearCloseTimer]
  );

  const triggerCloseAnimation = useCallback(() => {
    clearCloseTimer();
    setScreenshotMenuOpen(false);
    setPhase("closing");
    closeFallbackTimerRef.current = window.setTimeout(() => {
      setPhase("closed");
      void confirmHidePanel();
    }, 150);
  }, [clearCloseTimer]);

  useEffect(() => {
    let mounted = true;
    const unlisteners: (() => void)[] = [];

    getAppState()
      .then((state) => {
        if (!mounted) return;
        setAppState(state);
        applyThemeToDocument(state.theme);
      })
      .catch(() => {});

    getPanelShellState()
      .then((snap) => {
        if (!mounted) return;
        setOrigin(snap.origin);
        setIsPinned(snap.isPinned);
        if (snap.isOpen) {
          triggerOpenAnimation(snap.origin, snap.isPinned);
        }
      })
      .catch(() => {});

    onStateUpdated((state) => {
      if (!mounted) return;
      setAppState(state);
      applyThemeToDocument(state.theme);
    }).then((fn) => unlisteners.push(fn));

    onToast((payload) => {
      if (!mounted) return;
      const activeCopy = getCopy(languageRef.current);
      showToast(translateToastKey(payload.key, activeCopy));
    }).then((fn) => unlisteners.push(fn));

    onPanelOpen((payload) => {
      if (!mounted) return;
      triggerOpenAnimation(payload.origin, payload.pinned);
    }).then((fn) => unlisteners.push(fn));

    onPanelClosing(() => {
      if (!mounted) return;
      triggerCloseAnimation();
    }).then((fn) => unlisteners.push(fn));

    return () => {
      mounted = false;
      clearCloseTimer();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [clearCloseTimer, showToast, triggerCloseAnimation, triggerOpenAnimation]);

  // Close screenshot mini-menu when clicking outside it
  useEffect(() => {
    if (!screenshotMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        screenshotMenuRef.current &&
        !screenshotMenuRef.current.contains(e.target as Node)
      ) {
        setScreenshotMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [screenshotMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (screenshotMenuOpen) {
          setScreenshotMenuOpen(false);
        } else if (subView.kind !== "none") {
          setSubView({ kind: "none" });
        } else {
          void closePanel();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [screenshotMenuOpen, subView.kind]);

  const handleTransitionEnd = (e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (phase === "closing") {
      clearCloseTimer();
      setPhase("closed");
      void confirmHidePanel();
    }
  };

  const handleTogglePin = async () => {
    const next = !isPinned;
    setIsPinned(next);
    await setPanelPinned(next);
  };

  const handleFullScreenCapture = async () => {
    setScreenshotMenuOpen(false);
    if (screenshotBusy) return;
    setScreenshotBusy(true);
    try {
      await captureFullScreen();
    } catch {
      // Toast handled via Rust emit_toast
    } finally {
      setScreenshotBusy(false);
    }
  };

  const handleRegionSnipCapture = async () => {
    setScreenshotMenuOpen(false);
    if (screenshotBusy) return;
    setScreenshotBusy(true);
    try {
      await beginRegionSnip();
    } catch {
      // Toast handled via Rust emit_toast
    } finally {
      setScreenshotBusy(false);
    }
  };

  const handleCompleteOnboarding = async (
    mode: "dark" | "light",
    autostartEnabled: boolean,
    chosenLanguage: Language
  ) => {
    const updated = await completeOnboarding(
      mode,
      autostartEnabled,
      chosenLanguage
    );
    setAppState(updated);
    applyThemeToDocument(updated.theme);
  };

  const handleThemeChange = (nextTheme: ThemeState) => {
    applyThemeToDocument(nextTheme);
    setAppState((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    void updateTheme(nextTheme);
  };

  const handleLanguageChange = (nextLanguage: Language) => {
    setAppState((prev) =>
      prev ? { ...prev, language: nextLanguage } : prev
    );
    void setLanguage(nextLanguage);
  };

  const handleAutostartChange = (enabled: boolean) => {
    setAppState((prev) =>
      prev ? { ...prev, autostart_enabled: enabled } : prev
    );
    void setAutostartPreference(enabled);
  };

  const theme = appState?.theme ?? DEFAULT_THEME;
  const onboardingDone = appState ? appState.onboarding_completed : true;
  const isSettingsOpen = subView.kind === "settings";

  const tabs: { id: WorkspaceTab; label: string }[] = [
    { id: "notes", label: copy.tabNotes },
    { id: "snippets", label: copy.tabQuickText },
    { id: "pomodoro", label: copy.tabFocusTimer },
  ];
  const activeTabIndex = tabs.findIndex((t) => t.id === activeTab);

  return (
    <div className="w-full h-full p-1.5 bg-transparent">
      <div
        onTransitionEnd={handleTransitionEnd}
        style={{
          transformOrigin: originToCssTransformOrigin(origin),
        }}
        className={`sanim-panel-surface state-${phase} relative w-full h-full rounded-2xl shadow-2xl backdrop-blur-xl flex flex-col overflow-hidden`}
      >
        {/* Zone 1: Clean Top Header (Plain "Sanim" title — NO colored status dot) */}
        <header
          className="relative z-30 flex items-center justify-between px-4 py-3 shrink-0"
          style={{ borderBottom: "1px solid var(--sanim-panel-border)" }}
        >
          <span className="text-[17px] font-semibold tracking-tight">
            {copy.appName}
          </span>

          <div className="flex items-center gap-1.5">
            {/* Clear Labeled Screenshot Button + Solid Mini-Menu */}
            <div ref={screenshotMenuRef} className="relative">
              <button
                type="button"
                disabled={screenshotBusy}
                aria-expanded={screenshotMenuOpen}
                aria-haspopup="menu"
                onClick={() => setScreenshotMenuOpen((open) => !open)}
                className="sanim-pressable inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-[14px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: screenshotMenuOpen
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: screenshotMenuOpen
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-fg)",
                }}
              >
                <Monitor className="w-4 h-4 shrink-0" />
                <span>{copy.screenshotBtn}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-80 shrink-0" />
              </button>

              {screenshotMenuOpen && (
                <div
                  role="menu"
                  className="sanim-tab-fade absolute right-0 mt-2 w-48 p-1.5 rounded-2xl shadow-2xl flex flex-col gap-1 z-50"
                  style={{
                    backgroundColor: "var(--sanim-panel-solid-bg)",
                    border: "1px solid var(--sanim-panel-border)",
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleFullScreenCapture()}
                    className="sanim-pressable w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-left text-[14px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: "var(--sanim-surface)",
                      color: "var(--sanim-panel-fg)",
                    }}
                  >
                    <Monitor
                      className="w-4 h-4 shrink-0"
                      style={{ color: "var(--sanim-accent)" }}
                    />
                    <span>{copy.screenshotFullScreen}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleRegionSnipCapture()}
                    className="sanim-pressable w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-left text-[14px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: "var(--sanim-surface)",
                      color: "var(--sanim-panel-fg)",
                    }}
                  >
                    <Crop
                      className="w-4 h-4 shrink-0"
                      style={{ color: "var(--sanim-accent)" }}
                    />
                    <span>{copy.screenshotSelectArea}</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              title={isPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip}
              aria-label={
                isPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip
              }
              aria-pressed={isPinned}
              onClick={() => void handleTogglePin()}
              className="sanim-pressable w-[38px] h-[38px] rounded-xl flex items-center justify-center cursor-pointer"
              style={{
                backgroundColor: isPinned
                  ? "var(--sanim-accent-soft)"
                  : "var(--sanim-surface)",
                color: isPinned
                  ? "var(--sanim-accent)"
                  : "var(--sanim-panel-muted)",
              }}
            >
              <Pin className="w-4 h-4" />
            </button>

            {onboardingDone && (
              <button
                type="button"
                title={copy.settingsTooltip}
                aria-label={copy.settingsTooltip}
                aria-pressed={isSettingsOpen}
                onClick={() =>
                  setSubView((cur) =>
                    cur.kind === "settings"
                      ? { kind: "none" }
                      : { kind: "settings" }
                  )
                }
                className="sanim-pressable w-[38px] h-[38px] rounded-xl flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: isSettingsOpen
                    ? "var(--sanim-accent-soft)"
                    : "var(--sanim-surface)",
                  color: isSettingsOpen
                    ? "var(--sanim-accent)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Body: 1-Step Onboarding | Solid Settings Sub-View | Solid Add Shortcut Sub-View | Main 3-Zone Workspace */}
        {!onboardingDone ? (
          <OnboardingView
            initialTheme={theme}
            initialAutostart={appState?.autostart_enabled ?? false}
            initialLanguage={language}
            onComplete={handleCompleteOnboarding}
          />
        ) : subView.kind === "settings" ? (
          <SettingsView
            theme={theme}
            language={language}
            autostartEnabled={appState?.autostart_enabled ?? false}
            copy={copy}
            onChangeTheme={handleThemeChange}
            onChangeLanguage={handleLanguageChange}
            onChangeAutostart={handleAutostartChange}
            onClose={() => setSubView({ kind: "none" })}
          />
        ) : subView.kind === "shortcut_editor" ? (
          <ShortcutEditorView
            editingShortcut={subView.editing}
            copy={copy}
            onStateSync={setAppState}
            onClose={() => setSubView({ kind: "none" })}
          />
        ) : (
          <>
            {/* Zone 2: Center Workspace (3 Everyday Tabs + GPU Sliding Pill Indicator) */}
            <div className="px-4 pt-3 shrink-0">
              <div
                className="relative grid grid-cols-3 p-1 rounded-2xl"
                style={{ backgroundColor: "var(--sanim-surface)" }}
              >
                <div
                  aria-hidden="true"
                  className="sanim-tab-pill absolute top-1 bottom-1 left-1 rounded-xl"
                  style={{
                    width: "calc((100% - 0.5rem) / 3)",
                    backgroundColor: "var(--sanim-accent)",
                    transform: `translateX(${activeTabIndex * 100}%)`,
                  }}
                />
                {tabs.map((tab) => {
                  const selected = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className="relative z-10 flex items-center justify-center min-h-[40px] px-2 text-[14px] font-semibold rounded-xl cursor-pointer transition-opacity"
                      style={{
                        color: selected
                          ? "var(--sanim-accent-fg)"
                          : "var(--sanim-panel-muted)",
                      }}
                    >
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <main className="flex-1 min-h-0 px-4 py-3 overflow-hidden">
              {activeTab === "notes" && (
                <NotesTodoTab
                  notes={appState?.notes ?? ""}
                  todos={appState?.todos ?? []}
                  copy={copy}
                  onStateSync={setAppState}
                />
              )}
              {activeTab === "snippets" && (
                <SnippetsTab
                  snippets={appState?.snippets ?? []}
                  copy={copy}
                  onStateSync={setAppState}
                  onLocalToast={showToast}
                />
              )}
              {activeTab === "pomodoro" && <PomodoroTab copy={copy} />}
            </main>

            {/* Zone 3: Bottom Dock ("My Shortcuts") */}
            <ShortcutsDock
              shortcuts={appState?.custom_shortcuts ?? []}
              copy={copy}
              onStateSync={setAppState}
              onToast={showToast}
              onOpenAdd={() =>
                setSubView({ kind: "shortcut_editor", editing: null })
              }
              onOpenEdit={(sc) =>
                setSubView({ kind: "shortcut_editor", editing: sc })
              }
            />
          </>
        )}

        {/* 1.5s Floating Toast Pill */}
        <ToastPill message={toastMessage} />
      </div>
    </div>
  );
};
