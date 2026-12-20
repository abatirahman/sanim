import React from "react";
import { ArrowLeft, Moon, Palette, Power, Sun } from "lucide-react";
import type { SanimCopy } from "../lib/i18n";
import type { Language, ThemeMode, ThemeState } from "../types/sanim";

interface SettingsViewProps {
  theme: ThemeState;
  language: Language;
  autostartEnabled: boolean;
  copy: SanimCopy;
  onChangeTheme: (next: ThemeState) => void;
  onChangeLanguage: (next: Language) => void;
  onChangeAutostart: (enabled: boolean) => void;
  onClose: () => void;
}

const ACCENT_PRESETS = [
  { name: "Blue", hex: "#3b82f6" },
  { name: "Teal", hex: "#0d9488" },
  { name: "Green", hex: "#10b981" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Rose", hex: "#f43f5e" },
  { name: "Purple", hex: "#8b5cf6" },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  language,
  autostartEnabled,
  copy,
  onChangeTheme,
  onChangeLanguage,
  onChangeAutostart,
  onClose,
}) => {
  const handleModeSwitch = (mode: ThemeMode) => {
    let nextBg = theme.panel_bg_color;
    if (mode === "custom" && !/^#[0-9a-fA-F]{6}$/.test(nextBg)) {
      nextBg = "#1e2433";
    }
    onChangeTheme({
      ...theme,
      mode,
      panel_bg_color: nextBg,
    });
  };

  return (
    <div
      className="sanim-tab-fade flex-1 flex flex-col px-5 py-4 overflow-y-auto gap-4"
      style={{ backgroundColor: "var(--sanim-panel-solid-bg)" }}
    >
      {/* Clean Sub-View Header (no WCAG jargon badge) */}
      <div className="flex items-center">
        <button
          type="button"
          onClick={onClose}
          className="sanim-pressable inline-flex items-center gap-2 min-h-[40px] px-3 -ml-2 rounded-xl text-[15px] font-semibold cursor-pointer"
          style={{
            color: "var(--sanim-panel-fg)",
            backgroundColor: "var(--sanim-surface)",
          }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{copy.backBtn}</span>
        </button>
      </div>

      {/* Language Selector */}
      <section className="space-y-2">
        <div className="text-[15px] font-semibold">{copy.languageLabel}</div>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: "en", label: "English" },
              { id: "id", label: "Bahasa Indonesia" },
            ] as const
          ).map((opt) => {
            const active = language === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeLanguage(opt.id)}
                className="sanim-pressable min-h-[42px] px-3 rounded-xl text-[14px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: active
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: active
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-fg)",
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Theme Mode Selector */}
      <section className="space-y-2">
        <div className="text-[15px] font-semibold">{copy.appearanceLabel}</div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              {
                id: "dark",
                label: copy.modeDark,
                icon: <Moon className="w-4 h-4" />,
              },
              {
                id: "light",
                label: copy.modeLight,
                icon: <Sun className="w-4 h-4" />,
              },
              {
                id: "custom",
                label: copy.modeCustom,
                icon: <Palette className="w-4 h-4" />,
              },
            ] as const
          ).map((item) => {
            const active = theme.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeSwitch(item.id)}
                className="sanim-pressable flex items-center justify-center gap-1.5 min-h-[42px] px-2 rounded-xl text-[14px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: active
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: active
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-fg)",
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Accent Color (No raw #hex code display) */}
      <section className="space-y-2">
        <div className="text-[15px] font-semibold">{copy.accentColorLabel}</div>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {ACCENT_PRESETS.map((preset) => {
              const selected =
                theme.accent_color.toLowerCase() === preset.hex.toLowerCase();
              return (
                <button
                  key={preset.hex}
                  type="button"
                  aria-label={preset.name}
                  onClick={() =>
                    onChangeTheme({ ...theme, accent_color: preset.hex })
                  }
                  className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: preset.hex,
                    outline: selected
                      ? "2.5px solid var(--sanim-panel-fg)"
                      : "none",
                    outlineOffset: "2px",
                  }}
                />
              );
            })}
          </div>

          <label
            className="sanim-pressable min-h-[40px] px-3 rounded-xl text-[14px] font-medium cursor-pointer inline-flex items-center gap-2"
            style={{ backgroundColor: "var(--sanim-surface)" }}
          >
            <input
              type="color"
              value={theme.accent_color}
              onChange={(e) =>
                onChangeTheme({ ...theme, accent_color: e.target.value })
              }
              className="w-5 h-5 border-0 p-0 bg-transparent cursor-pointer"
            />
            <span>{copy.chooseColorBtn}</span>
          </label>
        </div>
      </section>

      {/* Custom Theme Background & Opacity (>= 65%, no raw #hex strings) */}
      {theme.mode === "custom" && (
        <section
          className="p-3.5 rounded-2xl flex flex-col gap-3.5"
          style={{ backgroundColor: "var(--sanim-surface)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-semibold">
              {copy.panelColorLabel}
            </span>
            <label
              className="sanim-pressable min-h-[40px] px-3 rounded-xl text-[14px] font-medium cursor-pointer inline-flex items-center gap-2"
              style={{ backgroundColor: "var(--sanim-surface-hover)" }}
            >
              <input
                type="color"
                value={theme.panel_bg_color}
                onChange={(e) =>
                  onChangeTheme({
                    ...theme,
                    mode: "custom",
                    panel_bg_color: e.target.value,
                  })
                }
                className="w-5 h-5 border-0 p-0 bg-transparent cursor-pointer"
              />
              <span>{copy.chooseColorBtn}</span>
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between text-[14px] mb-1.5">
              <span className="font-medium">{copy.panelSolidnessLabel}</span>
              <span style={{ color: "var(--sanim-panel-muted)" }}>
                {Math.round(Math.max(0.65, theme.panel_opacity) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={65}
              max={100}
              step={1}
              value={Math.round(Math.max(0.65, theme.panel_opacity) * 100)}
              onChange={(e) =>
                onChangeTheme({
                  ...theme,
                  mode: "custom",
                  panel_opacity: Math.max(0.65, Number(e.target.value) / 100),
                })
              }
              className="w-full h-2 accent-[var(--sanim-accent)] cursor-pointer"
            />
          </div>
        </section>
      )}

      {/* Bubble Size (48px - 56px) */}
      <section className="space-y-1.5">
        <div className="flex items-center justify-between text-[15px]">
          <span className="font-semibold">{copy.bubbleSizeLabel}</span>
          <span
            className="text-[14px]"
            style={{ color: "var(--sanim-panel-muted)" }}
          >
            {theme.bubble_size} px
          </span>
        </div>
        <input
          type="range"
          min={48}
          max={56}
          step={1}
          value={theme.bubble_size}
          onChange={(e) =>
            onChangeTheme({
              ...theme,
              bubble_size: Math.max(48, Math.min(56, Number(e.target.value))),
            })
          }
          className="w-full h-2 accent-[var(--sanim-accent)] cursor-pointer"
        />
        <div
          className="flex justify-between text-[13px]"
          style={{ color: "var(--sanim-panel-muted)" }}
        >
          <span>{copy.bubbleSmaller}</span>
          <span>{copy.bubbleLarger}</span>
        </div>
      </section>

      {/* Autostart on Boot Toggle */}
      <section
        className="p-3.5 rounded-2xl flex items-center justify-between gap-3"
        style={{ backgroundColor: "var(--sanim-surface)" }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Power
            className="w-5 h-5 shrink-0"
            style={{ color: "var(--sanim-accent)" }}
          />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold leading-snug">
              {copy.autostartSettingTitle}
            </div>
            <div
              className="text-[13px] leading-snug mt-0.5"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {copy.autostartSettingDesc}
            </div>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autostartEnabled}
          onClick={() => onChangeAutostart(!autostartEnabled)}
          className="w-12 h-7 rounded-full p-1 cursor-pointer shrink-0 relative"
          style={{
            backgroundColor: autostartEnabled
              ? "var(--sanim-accent)"
              : "var(--sanim-surface-hover)",
          }}
        >
          <span
            className="block w-5 h-5 rounded-full bg-white shadow-sm"
            style={{
              transform: autostartEnabled ? "translateX(20px)" : "translateX(0)",
              transition: "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        </button>
      </section>
    </div>
  );
};
