import React, { useState } from "react";
import { Moon, Play, Power, Sun } from "lucide-react";
import { getCopy } from "../lib/i18n";
import { applyThemeToDocument } from "../lib/theme";
import type { Language, ThemeMode, ThemeState } from "../types/sanim";

interface OnboardingViewProps {
  initialTheme: ThemeState;
  initialAutostart: boolean;
  initialLanguage: Language;
  onComplete: (
    mode: "dark" | "light",
    autostartEnabled: boolean,
    language: Language
  ) => Promise<void>;
}

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  initialTheme,
  initialAutostart,
  initialLanguage,
  onComplete,
}) => {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [selectedMode, setSelectedMode] = useState<"dark" | "light">(
    initialTheme.mode === "light" ? "light" : "dark"
  );
  const [autostart, setAutostart] = useState<boolean>(initialAutostart);
  const [submitting, setSubmitting] = useState(false);

  const copy = getCopy(language);

  const handleSelectMode = (mode: "dark" | "light") => {
    setSelectedMode(mode);
    applyThemeToDocument({
      ...initialTheme,
      mode: mode as ThemeMode,
    });
  };

  const handleStart = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onComplete(selectedMode, autostart, language);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sanim-tab-fade sanim-subview-body sanim-scroll-area">
      {/* Welcome Heading + Language Switcher */}
      <div className="sanim-header-row" style={{ alignItems: "flex-start" }}>
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: "var(--font-title-size)",
              lineHeight: "var(--font-title-line)",
              fontWeight: 600,
            }}
          >
            {copy.onboardingTitle}
          </h1>
          <p
            className="sanim-label"
            style={{ margin: "var(--space-1) 0 0 0" }}
          >
            {copy.onboardingSubtitle}
          </p>
        </div>

        <div className="sanim-mode-segmented" style={{ flexShrink: 0 }}>
          {(
            [
              { id: "en", label: "EN" },
              { id: "id", label: "ID" },
            ] as const
          ).map((opt) => {
            const active = language === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                className="sanim-pressable sanim-mode-btn"
                style={{
                  backgroundColor: active
                    ? "var(--sanim-accent)"
                    : "transparent",
                  color: active
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Appearance Selection */}
      <section
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
        }}
      >
        <span className="sanim-label">{copy.appearanceLabel}</span>
        <div className="sanim-screenshot-bar">
          {(
            [
              {
                id: "dark",
                title: copy.modeDark,
                subtitle: copy.modeDarkDesc,
                icon: <Moon className="w-5 h-5" />,
              },
              {
                id: "light",
                title: copy.modeLight,
                subtitle: copy.modeLightDesc,
                icon: <Sun className="w-5 h-5" />,
              },
            ] as const
          ).map((opt) => {
            const active = selectedMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectMode(opt.id)}
                className="sanim-pressable"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: "var(--space-1)",
                  padding: "var(--space-3)",
                  borderRadius: "var(--radius-card)",
                  border: 0,
                  textAlign: "left",
                  cursor: "pointer",
                  backgroundColor: active
                    ? "var(--sanim-accent-soft)"
                    : "var(--sanim-surface)",
                  color: "var(--sanim-panel-fg)",
                  boxShadow: active
                    ? "inset 0 0 0 2px var(--sanim-accent)"
                    : "none",
                }}
              >
                <span
                  style={{
                    color: active
                      ? "var(--sanim-accent)"
                      : "var(--sanim-panel-muted)",
                  }}
                >
                  {opt.icon}
                </span>
                <span style={{ fontWeight: 600 }}>{opt.title}</span>
                <span className="sanim-label">{opt.subtitle}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Startup Behavior */}
      <section
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
        }}
      >
        <span className="sanim-label">{copy.startupLabel}</span>
        {(
          [
            {
              enabled: true,
              title: copy.autostartOnTitle,
              subtitle: copy.autostartOnDesc,
              icon: <Power className="w-5 h-5" />,
            },
            {
              enabled: false,
              title: copy.autostartOffTitle,
              subtitle: copy.autostartOffDesc,
              icon: <Play className="w-5 h-5" />,
            },
          ] as const
        ).map((item) => {
          const active = autostart === item.enabled;
          return (
            <button
              key={String(item.enabled)}
              type="button"
              onClick={() => setAutostart(item.enabled)}
              className="sanim-pressable"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-3)",
                padding: "var(--space-3)",
                borderRadius: "var(--radius-card)",
                border: 0,
                textAlign: "left",
                cursor: "pointer",
                backgroundColor: active
                  ? "var(--sanim-accent-soft)"
                  : "var(--sanim-surface)",
                color: "var(--sanim-panel-fg)",
                boxShadow: active
                  ? "inset 0 0 0 2px var(--sanim-accent)"
                  : "none",
              }}
            >
              <span
                style={{
                  width: "var(--control-sm)",
                  height: "var(--control-sm)",
                  borderRadius: "var(--radius-control)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  backgroundColor: "var(--sanim-surface-hover)",
                  color: active
                    ? "var(--sanim-accent)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                {item.icon}
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{item.title}</div>
                <div className="sanim-label">{item.subtitle}</div>
              </div>
            </button>
          );
        })}
      </section>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
        }}
      >
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleStart()}
          className="sanim-pressable sanim-primary-btn"
          style={{
            width: "100%",
            backgroundColor: "var(--sanim-accent)",
            color: "var(--sanim-accent-fg)",
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? copy.savingBtn : copy.getStartedBtn}
        </button>
        <p
          className="sanim-label"
          style={{ margin: 0, textAlign: "center" }}
        >
          {copy.onboardingFooterHint}
        </p>
      </div>
    </div>
  );
};
