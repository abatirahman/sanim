import React, { useCallback, useEffect, useRef, useState } from "react";
import { Crop, Monitor, Pin, Settings, X } from "lucide-react";
import { getCopy, translateToastKey } from "../lib/i18n";
import {
  beginRegionSnip,
  captureFullScreen,
  closePanel,
  completeOnboarding,
  onToast,
  setAutostartPreference,
  setLanguage,
  setPanelPinned,
  updateTheme,
} from "../lib/tauri";
import { applyThemeToDocument, DEFAULT_THEME } from "../lib/theme";
import type {
  CustomShortcut,
  Language,
  PersistedState,
  ThemeState,
  WorkspaceTab,
} from "../types/sanim";
import { NotesTodoTab } from "./NotesTodoTab";
import { OnboardingView } from "./OnboardingView";
import { PomodoroTab } from "./PomodoroTab";
import { SettingsView } from "./SettingsView";
import { ShortcutEditorView, ShortcutsDock } from "./ShortcutsDock";
import { SnippetsTab } from "./SnippetsTab";
import { ToastPill } from "./ToastPill";

type ActiveSubView =
  | { kind: "none" }
  | { kind: "settings" }
  | { kind: "shortcut_editor"; editing: CustomShortcut | null };

const TOAST_DURATION_MS = 1500;

interface TopIslandWorkspaceProps {
  appState: PersistedState | null;
  isPinned: boolean;
  contentRef: React.RefObject<HTMLDivElement | null>;
  interactive: boolean;
  onStateSync: React.Dispatch<React.SetStateAction<PersistedState | null>>;
}

export const TopIslandWorkspace: React.FC<TopIslandWorkspaceProps> = ({
  appState,
  isPinned,
  contentRef,
  interactive,
  onStateSync,
}) => {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("notes");
  const [subView, setSubView] = useState<ActiveSubView>({ kind: "none" });
  const [screenshotBarOpen, setScreenshotBarOpen] = useState(false);
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [localPinned, setLocalPinned] = useState(isPinned);

  const toastTimerRef = useRef<number | null>(null);
  const languageRef = useRef<Language>("en");

  useEffect(() => {
    setLocalPinned(isPinned);
  }, [isPinned]);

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

  // SAFEGUARD #2: Mounted ONLY while the Top Dynamic Island is open/morphing.
  // Subscribes solely to `onToast` (state & chime stay on BubbleWindow; PanelWindow ignores toasts while closed).
  useEffect(() => {
    let mounted = true;
    let unlistenToast: (() => void) | null = null;

    onToast((payload) => {
      if (!mounted) return;
      const activeCopy = getCopy(languageRef.current);
      showToast(translateToastKey(payload.key, activeCopy));
    }).then((fn) => {
      if (mounted) {
        unlistenToast = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (unlistenToast) unlistenToast();
    };
  }, [showToast]);

  useEffect(() => {
    if (!interactive) return;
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
  }, [interactive, screenshotBarOpen, subView.kind]);

  const handleTogglePin = async () => {
    const next = !localPinned;
    setLocalPinned(next);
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
    onStateSync(updated);
    applyThemeToDocument(updated.theme);
  };

  const handleThemeChange = (nextTheme: ThemeState) => {
    applyThemeToDocument(nextTheme);
    onStateSync((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    void updateTheme(nextTheme);
  };

  const handleLanguageChange = (nextLanguage: Language) => {
    onStateSync((prev) =>
      prev ? { ...prev, language: nextLanguage } : prev
    );
    void setLanguage(nextLanguage);
  };

  const handleAutostartChange = (enabled: boolean) => {
    onStateSync((prev) =>
      prev ? { ...prev, autostart_enabled: enabled } : prev
    );
    void setAutostartPreference(enabled);
  };

  const theme = appState?.theme ?? DEFAULT_THEME;
  const onboardingDone = appState ? appState.onboarding_completed : true;
  const isSettingsOpen = subView.kind === "settings";
  const showMainWorkspace = onboardingDone && subView.kind === "none";

  const tabs: { id: WorkspaceTab; label: string }[] = [
    { id: "notes", label: copy.tabNotes },
    { id: "snippets", label: copy.tabQuickText },
    { id: "pomodoro", label: copy.tabFocusTimer },
  ];

  const shortcutsDockNode = (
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
  );

  return (
    <div
      ref={contentRef}
      className="sanim-island-shell"
      style={{
        pointerEvents: interactive ? "auto" : "none",
      }}
    >
      {/* Top Compact Header Chrome inside flat #0B0B0F Top Panel */}
      <header className="sanim-island-chrome">
        <div className="sanim-island-chrome-row">
          <div className="sanim-island-brand">
            <button
              type="button"
              title={copy.closeBubbleAria}
              aria-label={copy.closeBubbleAria}
              onClick={() => void closePanel()}
              className="sanim-pressable sanim-island-eyes-btn"
            >
              <span className="sanim-island-eye-dot" />
              <span className="sanim-island-eye-dot" />
            </button>

            <span className="sanim-header-title">{copy.appName}</span>

            {showMainWorkspace && (
              <nav aria-label="Workspace" className="sanim-island-tabs">
                {tabs.map((tab) => {
                  const selected = tab.id === activeTab;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-current={selected ? "page" : undefined}
                      onClick={() => setActiveTab(tab.id)}
                      className="sanim-pressable sanim-island-tab-btn"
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
          </div>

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
                width: "32px",
                height: "32px",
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
                localPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip
              }
              aria-label={
                localPinned ? copy.unpinPanelTooltip : copy.pinPanelTooltip
              }
              aria-pressed={localPinned}
              onClick={() => void handleTogglePin()}
              className="sanim-pressable sanim-icon-btn"
              style={{
                width: "32px",
                height: "32px",
                backgroundColor: localPinned
                  ? "var(--sanim-accent-soft)"
                  : "var(--sanim-surface)",
                color: localPinned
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
                  width: "32px",
                  height: "32px",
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

            <button
              type="button"
              title={copy.closeBubbleAria}
              aria-label={copy.closeBubbleAria}
              onClick={() => void closePanel()}
              className="sanim-pressable sanim-icon-btn"
              style={{
                width: "32px",
                height: "32px",
                backgroundColor: "var(--sanim-surface-hover)",
                color: "#ffffff",
              }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {screenshotBarOpen && (
          <div className="sanim-tab-fade sanim-screenshot-bar">
            <button
              type="button"
              onClick={() => void handleFullScreenCapture()}
              className="sanim-pressable sanim-control-btn-sm"
              style={{
                minHeight: "32px",
                padding: "0 10px",
                fontSize: "12px",
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Monitor
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--sanim-accent)" }}
              />
              <span>{copy.screenshotFullScreen}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRegionSnipCapture()}
              className="sanim-pressable sanim-control-btn-sm"
              style={{
                minHeight: "32px",
                padding: "0 10px",
                fontSize: "12px",
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Crop
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--sanim-accent)" }}
              />
              <span>{copy.screenshotSelectArea}</span>
            </button>
          </div>
        )}
      </header>

      {/* Two-Column Scrollable Dynamic Island Workspace Body */}
      <div className="sanim-island-workspace">
        {!onboardingDone ? (
          <div className="sanim-island-subview sanim-scroll-area">
            <OnboardingView
              initialTheme={theme}
              initialAutostart={appState?.autostart_enabled ?? false}
              initialLanguage={language}
              onComplete={handleCompleteOnboarding}
            />
          </div>
        ) : subView.kind === "settings" ? (
          <SettingsView
            twoColumn
            hideBubbleSize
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
          <div className="sanim-island-subview sanim-scroll-area">
            <ShortcutEditorView
              editingShortcut={subView.editing}
              copy={copy}
              onStateSync={onStateSync}
              onClose={() => setSubView({ kind: "none" })}
            />
          </div>
        ) : activeTab === "notes" ? (
          <NotesTodoTab
            notes={appState?.notes ?? ""}
            todos={appState?.todos ?? []}
            copy={copy}
            onStateSync={onStateSync}
            twoColumnRightFooter={shortcutsDockNode}
          />
        ) : activeTab === "snippets" ? (
          <div className="sanim-tab-fade sanim-island-two-col-fill">
            <div className="sanim-island-col-scroll sanim-scroll-area">
              <SnippetsTab
                snippets={appState?.snippets ?? []}
                copy={copy}
                onStateSync={onStateSync}
                onLocalToast={showToast}
              />
            </div>
            <div className="sanim-island-col-scroll sanim-scroll-area">
              {shortcutsDockNode}
            </div>
          </div>
        ) : (
          <PomodoroTab copy={copy} twoColumnRightFooter={shortcutsDockNode} />
        )}
      </div>

      <ToastPill message={toastMessage} />
    </div>
  );
};
