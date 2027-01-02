import React, { useCallback, useEffect, useRef, useState } from "react";
import { Crop, Monitor, Pin, Settings, X } from "lucide-react";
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
  const [isWayland, setIsWayland] = useState(false);
  const [phase, setPhase] = useState<PanelAnimPhase>("open");
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("notes");
  const [subView, setSubView] = useState<ActiveSubView>({ kind: "none" });
  const [screenshotBarOpen, setScreenshotBarOpen] = useState(false);
  const [appState, setAppState] = useState<PersistedState | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState(false);

  const closeFallbackTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const languageRef = useRef<Language>("en");
  const isPanelActiveRef = useRef(false);

  const language: Language = appState?.language ?? "en";
  languageRef.current = language;
  isPanelActiveRef.current = phase === "entering" || phase === "open";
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
      setScreenshotBarOpen(false);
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
    setScreenshotBarOpen(false);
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
        setIsWayland(snap.isWayland);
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
      // SAFEGUARD #2: Ignore toasts when detached `panel_window` is hidden/closed
      // so `TopIslandWorkspace` in `BubbleWindow` handles toasts without duplication.
      if (!mounted || !isPanelActiveRef.current) return;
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (screenshotBarOpen) {
          setScreenshotBarOpen(false);
        } else if (subView.kind !== "none") {
          setSubView({ kind: "none" });
        } else {
          void closePanel();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [screenshotBarOpen, subView.kind]);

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
    setScreenshotBarOpen(false);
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
    setScreenshotBarOpen(false);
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
  const showMainWorkspace = onboardingDone && subView.kind === "none";
  const stageAlign = origin.startsWith("bottom") ? "align-bottom" : "align-top";

  const tabs: { id: WorkspaceTab; label: string }[] = [
    { id: "notes", label: copy.tabNotes },
    { id: "snippets", label: copy.tabQuickText },
    { id: "pomodoro", label: copy.tabFocusTimer },
  ];

  return (
    <div className={`sanim-panel-stage ${stageAlign}`}>
      <div
        onTransitionEnd={handleTransitionEnd}
        style={{
          transformOrigin: originToCssTransformOrigin(origin),
        }}
        className={`sanim-panel-surface state-${phase}`}
      >
        {/* Sticky Top Chrome: Header + Optional Screenshot Bar + Equal-Width Tabs */}
        <header className="sanim-sticky-chrome">
          {/* Row 1: Title on left, 36x36 icon buttons (Screenshot, Pin, Settings, Close) on right */}
          <div className="sanim-header-row">
            <span className="sanim-header-title">{copy.appName}</span>

            <div className="sanim-header-actions">
              <button
                type="button"
                disabled={screenshotBusy}
                title={copy.screenshotBtn}
                aria-label={copy.screenshotBtn}
                aria-expanded={screenshotBarOpen}
                onClick={() => setScreenshotBarOpen((open) => !open)}
                className="sanim-pressable sanim-icon-btn"
                style={{
                  backgroundColor: screenshotBarOpen
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: screenshotBarOpen
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                <Monitor className="w-4 h-4" />
              </button>

              <button
                type="button"
                title={
                  isPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip
                }
                aria-label={
                  isPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip
                }
                aria-pressed={isPinned}
                onClick={() => void handleTogglePin()}
                className="sanim-pressable sanim-icon-btn"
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
                  className="sanim-pressable sanim-icon-btn"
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

              {/* Close button anchored inside panel's top-right corner area */}
              <button
                type="button"
                title={copy.closeBubbleAria}
                aria-label={copy.closeBubbleAria}
                onClick={() => void closePanel()}
                className="sanim-pressable sanim-icon-btn"
                style={{
                  backgroundColor: "var(--sanim-surface)",
                  color: "var(--sanim-panel-muted)",
                }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2 (when Screenshot toggled): full-width 2-column in-flow action bar */}
          {screenshotBarOpen && (
            <div className="sanim-tab-fade sanim-screenshot-bar">
              <button
                type="button"
                onClick={() => void handleFullScreenCapture()}
                className="sanim-pressable sanim-control-btn-sm"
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
                onClick={() => void handleRegionSnipCapture()}
                className="sanim-pressable sanim-control-btn-sm"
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

          {/* Equal-width 3-column Tabs Segmented Control (40px high, 4px inner padding) */}
          {showMainWorkspace && (
            <nav aria-label="Workspace" className="sanim-tabs-segmented">
              {tabs.map((tab) => {
                const selected = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={selected ? "page" : undefined}
                    onClick={() => setActiveTab(tab.id)}
                    className="sanim-pressable sanim-tab-btn"
                    style={{
                      backgroundColor: selected
                        ? "var(--sanim-accent)"
                        : "transparent",
                      color: selected
                        ? "var(--sanim-accent-fg)"
                        : "var(--sanim-panel-muted)",
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          )}
        </header>

        {/* Scrollable Content Area (16px padding, 16px section gap) */}
        {!onboardingDone ? (
          <OnboardingView
            initialTheme={theme}
            initialAutostart={appState?.autostart_enabled ?? false}
            initialLanguage={language}
            onComplete={handleCompleteOnboarding}
          />
        ) : subView.kind === "settings" ? (
          <SettingsView
            hideBubbleSize={!isWayland}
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
          <main className="sanim-panel-body sanim-scroll-area">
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

            <ShortcutsDock
              shortcuts={appState?.custom_shortcuts ?? []}
              copy={copy}
              onToast={showToast}
              onOpenAdd={() =>
                setSubView({ kind: "shortcut_editor", editing: null })
              }
              onOpenEdit={(sc) =>
                setSubView({ kind: "shortcut_editor", editing: sc })
              }
            />
          </main>
        )}

        {/* Toast confirmation bar */}
        <ToastPill message={toastMessage} />
      </div>
    </div>
  );
};
