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
    <div
      className="sanim-tab-fade flex-1 flex flex-col justify-between px-5 py-4 overflow-y-auto gap-4"
      style={{ backgroundColor: "var(--sanim-panel-solid-bg)" }}
    >
      <div className="space-y-4">
        {/* Top Row: Welcome Heading + Language Toggle */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-semibold leading-snug">
              {copy.onboardingTitle}
            </h1>
            <p
              className="text-[14px] mt-0.5 leading-snug"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {copy.onboardingSubtitle}
            </p>
          </div>

          <div
            className="inline-flex p-1 rounded-xl shrink-0"
            style={{ backgroundColor: "var(--sanim-surface)" }}
          >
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
                  className="min-w-[40px] h-9 px-2.5 rounded-lg text-[13px] font-semibold cursor-pointer"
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
        <div>
          <div
            className="text-[15px] font-semibold mb-2"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            {copy.appearanceLabel}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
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
                  className="sanim-pressable flex flex-col items-start p-3.5 rounded-2xl text-left cursor-pointer min-h-[84px]"
                  style={{
                    backgroundColor: active
                      ? "var(--sanim-accent-soft)"
                      : "var(--sanim-surface)",
                    boxShadow: active
                      ? "inset 0 0 0 2px var(--sanim-accent)"
                      : "none",
                  }}
                >
                  <div
                    className="mb-1.5"
                    style={{
                      color: active
                        ? "var(--sanim-accent)"
                        : "var(--sanim-panel-muted)",
                    }}
                  >
                    {opt.icon}
                  </div>
                  <span className="text-[15px] font-semibold">{opt.title}</span>
                  <span
                    className="text-[13px] mt-0.5 leading-snug"
                    style={{ color: "var(--sanim-panel-muted)" }}
                  >
                    {opt.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Startup Behavior */}
        <div>
          <div
            className="text-[15px] font-semibold mb-2"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            {copy.startupLabel}
          </div>
          <div className="flex flex-col gap-2">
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
                  className="sanim-pressable flex items-center gap-3.5 p-3.5 rounded-2xl text-left cursor-pointer min-h-[60px]"
                  style={{
                    backgroundColor: active
                      ? "var(--sanim-accent-soft)"
                      : "var(--sanim-surface)",
                    boxShadow: active
                      ? "inset 0 0 0 2px var(--sanim-accent)"
                      : "none",
                  }}
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: "var(--sanim-surface-hover)",
                      color: active
                        ? "var(--sanim-accent)"
                        : "var(--sanim-panel-muted)",
                    }}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold">{item.title}</div>
                    <div
                      className="text-[13px] leading-snug mt-0.5"
                      style={{ color: "var(--sanim-panel-muted)" }}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleStart()}
          className="sanim-pressable w-full min-h-[46px] px-4 rounded-2xl text-[15px] font-semibold shadow-sm cursor-pointer"
          style={{
            backgroundColor: "var(--sanim-accent)",
            color: "var(--sanim-accent-fg)",
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? copy.savingBtn : copy.getStartedBtn}
        </button>
        <p
          className="text-[13px] text-center mt-2"
          style={{ color: "var(--sanim-panel-muted)" }}
        >
          {copy.onboardingFooterHint}
        </p>
      </div>
    </div>
  );
};
