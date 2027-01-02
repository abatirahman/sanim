import React, { useCallback, useEffect, useRef } from "react";
import { ArrowLeft, Moon, Palette, Power, Sun } from "lucide-react";
import type { SanimCopy } from "../lib/i18n";
import { setDialogGuard } from "../lib/tauri";
import type { Language, ThemeMode, ThemeState } from "../types/sanim";

interface SettingsViewProps {
  theme: ThemeState;
  language: Language;
  autostartEnabled: boolean;
  copy: SanimCopy;
  twoColumn?: boolean;
  hideBubbleSize?: boolean;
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
  twoColumn = false,
  hideBubbleSize = false,
  onChangeTheme,
  onChangeLanguage,
  onChangeAutostart,
  onClose,
}) => {
  const colorModalActiveRef = useRef(false);
  const releaseTimerRef = useRef<number | null>(null);

  const releaseColorModalGuard = useCallback(() => {
    if (!colorModalActiveRef.current) return;
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current);
    }
    releaseTimerRef.current = window.setTimeout(() => {
      colorModalActiveRef.current = false;
      releaseTimerRef.current = null;
      void setDialogGuard(false);
    }, 180);
  }, []);

  const engageColorModalGuard = useCallback(() => {
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
    colorModalActiveRef.current = true;
    void setDialogGuard(true);
  }, []);

  useEffect(() => {
    const onWinFocus = () => {
      if (colorModalActiveRef.current) {
        releaseColorModalGuard();
      }
    };
    window.addEventListener("focus", onWinFocus);
    return () => {
      window.removeEventListener("focus", onWinFocus);
      if (releaseTimerRef.current !== null) {
        window.clearTimeout(releaseTimerRef.current);
      }
      if (colorModalActiveRef.current) {
        colorModalActiveRef.current = false;
        void setDialogGuard(false);
      }
    };
  }, [releaseColorModalGuard]);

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

  const languageSection = (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
      }}
    >
      <span className="sanim-label">{copy.languageLabel}</span>
      <div className="sanim-screenshot-bar">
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
              className="sanim-pressable sanim-control-btn-sm"
              style={{
                fontWeight: 600,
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
  );

  const appearanceSection = (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
      }}
    >
      <span className="sanim-label">{copy.appearanceLabel}</span>
      <div className="sanim-tabs-segmented">
        {(
          [
            {
              id: "dark",
              label: copy.modeDark,
              icon: <Moon className="w-3.5 h-3.5 shrink-0" />,
            },
            {
              id: "light",
              label: copy.modeLight,
              icon: <Sun className="w-3.5 h-3.5 shrink-0" />,
            },
            {
              id: "custom",
              label: copy.modeCustom,
              icon: <Palette className="w-3.5 h-3.5 shrink-0" />,
            },
          ] as const
        ).map((item) => {
          const active = theme.mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleModeSwitch(item.id)}
              className="sanim-pressable sanim-tab-btn"
              style={{
                gap: "var(--space-1)",
                backgroundColor: active ? "var(--sanim-accent)" : "transparent",
                color: active
                  ? "var(--sanim-accent-fg)"
                  : "var(--sanim-panel-muted)",
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );

  const accentSection = (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "2px",
        }}
      >
        <span className="sanim-label" style={{ fontWeight: 600 }}>
          {copy.accentColorLabel}
        </span>
        <span
          className="sanim-label"
          style={{ color: "var(--sanim-panel-subtle)" }}
        >
          {copy.accentColorHint}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "var(--space-2)",
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--space-2)",
          }}
        >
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
                style={{
                  width: "30px",
                  height: "30px",
                  borderRadius: "var(--radius-chip)",
                  border: 0,
                  cursor: "pointer",
                  backgroundColor: preset.hex,
                  outline: selected
                    ? "2px solid var(--sanim-panel-fg)"
                    : "none",
                  outlineOffset: "2px",
                }}
              />
            );
          })}
        </div>

        <label
          onPointerDown={engageColorModalGuard}
          className="sanim-pressable sanim-control-btn-sm"
          style={{ backgroundColor: "var(--sanim-surface)" }}
        >
          <input
            type="color"
            value={theme.accent_color}
            onClick={engageColorModalGuard}
            onBlur={releaseColorModalGuard}
            onChange={(e) =>
              onChangeTheme({ ...theme, accent_color: e.target.value })
            }
            style={{
              width: "20px",
              height: "20px",
              border: 0,
              padding: 0,
              background: "transparent",
              cursor: "pointer",
            }}
          />
          <span>{copy.chooseColorBtn}</span>
        </label>
      </div>
    </section>
  );

  const customBgSection =
    theme.mode === "custom" ? (
      <section
        className="sanim-card"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
        }}
      >
        <div className="sanim-header-row">
          <span style={{ fontWeight: 600 }}>{copy.panelColorLabel}</span>
          <label
            onPointerDown={engageColorModalGuard}
            className="sanim-pressable sanim-control-btn-sm"
            style={{ backgroundColor: "var(--sanim-surface-hover)" }}
          >
            <input
              type="color"
              value={theme.panel_bg_color}
              onClick={engageColorModalGuard}
              onBlur={releaseColorModalGuard}
              onChange={(e) =>
                onChangeTheme({
                  ...theme,
                  mode: "custom",
                  panel_bg_color: e.target.value,
                })
              }
              style={{
                width: "20px",
                height: "20px",
                border: 0,
                padding: 0,
                background: "transparent",
                cursor: "pointer",
              }}
            />
            <span>{copy.chooseColorBtn}</span>
          </label>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-2)",
          }}
        >
          <div className="sanim-header-row">
            <span>{copy.panelSolidnessLabel}</span>
            <span
              className="sanim-label"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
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
            className="w-full accent-[var(--sanim-accent)] cursor-pointer"
          />
        </div>
      </section>
    ) : null;

  const bubbleSizeSection = (
    <section
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
      }}
    >
      <div className="sanim-header-row">
        <span className="sanim-label">{copy.bubbleSizeLabel}</span>
        <span
          className="sanim-label"
          style={{ fontVariantNumeric: "tabular-nums" }}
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
        className="w-full accent-[var(--sanim-accent)] cursor-pointer"
      />
      <div className="sanim-header-row">
        <span className="sanim-label">{copy.bubbleSmaller}</span>
        <span className="sanim-label">{copy.bubbleLarger}</span>
      </div>
    </section>
  );

  const autostartSection = (
    <section
      className="sanim-card"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "var(--space-3)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--space-3)",
        }}
      >
        <Power
          className="w-5 h-5 shrink-0"
          style={{ color: "var(--sanim-accent)" }}
        />
        <div>
          <div style={{ fontWeight: 600 }}>{copy.autostartSettingTitle}</div>
          <div className="sanim-label">{copy.autostartSettingDesc}</div>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={autostartEnabled}
        onClick={() => onChangeAutostart(!autostartEnabled)}
        style={{
          width: "48px",
          minHeight: "32px",
          padding: "var(--space-1)",
          border: 0,
          borderRadius: "var(--radius-chip)",
          display: "inline-flex",
          alignItems: "center",
          cursor: "pointer",
          flexShrink: 0,
          backgroundColor: autostartEnabled
            ? "var(--sanim-accent)"
            : "var(--sanim-surface-hover)",
        }}
      >
        <span
          style={{
            width: "24px",
            height: "24px",
            borderRadius: "var(--radius-chip)",
            backgroundColor: "#ffffff",
            transform: autostartEnabled ? "translateX(16px)" : "translateX(0)",
            transition: "transform 150ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      </button>
    </section>
  );

  if (twoColumn) {
    return (
      <div className="sanim-tab-fade sanim-island-subview sanim-scroll-area">
        <div className="sanim-header-row">
          <button
            type="button"
            onClick={onClose}
            className="sanim-pressable sanim-control-btn-sm"
            style={{
              backgroundColor: "var(--sanim-surface)",
              color: "var(--sanim-panel-fg)",
            }}
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{copy.backBtn}</span>
          </button>
          <span className="sanim-header-title">{copy.settingsTitle}</span>
        </div>

        <div className="sanim-island-two-col">
          <div className="sanim-island-col">
            {accentSection}
            {languageSection}
          </div>
          <div className="sanim-island-col">
            {appearanceSection}
            {customBgSection}
            {!hideBubbleSize && bubbleSizeSection}
            {autostartSection}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sanim-tab-fade sanim-subview-body sanim-scroll-area">
      <div className="sanim-header-row">
        <button
          type="button"
          onClick={onClose}
          className="sanim-pressable sanim-control-btn-sm"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: "var(--sanim-panel-fg)",
          }}
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>{copy.backBtn}</span>
        </button>

        <span className="sanim-header-title">{copy.settingsTitle}</span>
      </div>

      {languageSection}
      {appearanceSection}
      {accentSection}
      {customBgSection}
      {!hideBubbleSize && bubbleSizeSection}
      {autostartSection}
    </div>
  );
};
