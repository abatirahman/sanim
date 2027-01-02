import React, { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from "lucide-react";
import type { SanimCopy } from "../lib/i18n";
import {
  getPomodoroState,
  onPomodoroTick,
  pomodoroPause,
  pomodoroReset,
  pomodoroStart,
  updatePomodoroConfig,
} from "../lib/tauri";
import type { PomodoroPhase, PomodoroSnapshot } from "../types/sanim";

interface PomodoroTabProps {
  copy: SanimCopy;
  twoColumnRightFooter?: React.ReactNode;
}

const FOCUS_CHIPS = [15, 25, 45] as const;
const BREAK_CHIPS = [5, 10, 15] as const;

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const PomodoroTab: React.FC<PomodoroTabProps> = ({
  copy,
  twoColumnRightFooter,
}) => {
  const [snap, setSnap] = useState<PomodoroSnapshot>({
    phase: "focus",
    status: "idle",
    remainingSeconds: 25 * 60,
    totalSeconds: 25 * 60,
    focusMinutes: 25,
    breakMinutes: 5,
    chimeEnabled: true,
  });

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | undefined;

    getPomodoroState()
      .then((initial) => {
        if (mounted) setSnap(initial);
      })
      .catch(() => {});

    onPomodoroTick((payload) => {
      if (mounted) setSnap(payload);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  const handleToggleRun = async () => {
    const next =
      snap.status === "running"
        ? await pomodoroPause()
        : await pomodoroStart();
    setSnap(next);
  };

  const handleReset = async (phase?: PomodoroPhase) => {
    const next = await pomodoroReset(phase);
    setSnap(next);
  };

  const handleConfigUpdate = async (
    focusMinutes: number,
    breakMinutes: number,
    chimeEnabled: boolean
  ) => {
    const clampedFocus = Math.max(1, Math.min(180, Math.round(focusMinutes)));
    const clampedBreak = Math.max(1, Math.min(60, Math.round(breakMinutes)));
    const next = await updatePomodoroConfig({
      focusMinutes: clampedFocus,
      breakMinutes: clampedBreak,
      chimeEnabled,
    });
    setSnap(next);
  };

  const modeRow = (
    <div className="sanim-mode-row">
      <div className="sanim-mode-segmented" role="group">
        {(
          [
            { id: "focus", label: copy.phaseFocus },
            { id: "break", label: copy.phaseBreak },
          ] as const
        ).map((ph) => {
          const active = snap.phase === ph.id;
          return (
            <button
              key={ph.id}
              type="button"
              aria-pressed={active}
              onClick={() => void handleReset(ph.id)}
              className="sanim-pressable sanim-mode-btn"
              style={{
                backgroundColor: active ? "var(--sanim-accent)" : "transparent",
                color: active
                  ? "var(--sanim-accent-fg)"
                  : "var(--sanim-panel-muted)",
              }}
            >
              {ph.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        aria-pressed={snap.chimeEnabled}
        onClick={() =>
          void handleConfigUpdate(
            snap.focusMinutes,
            snap.breakMinutes,
            !snap.chimeEnabled
          )
        }
        className="sanim-pressable sanim-control-btn-sm"
        style={{
          backgroundColor: "var(--sanim-surface)",
          color: snap.chimeEnabled
            ? "var(--sanim-accent)"
            : "var(--sanim-panel-muted)",
        }}
      >
        {snap.chimeEnabled ? (
          <Bell className="w-4 h-4 shrink-0" />
        ) : (
          <BellOff className="w-4 h-4 shrink-0" />
        )}
        <span>{snap.chimeEnabled ? copy.soundOn : copy.soundMuted}</span>
      </button>
    </div>
  );

  const timerCard = (
    <section
      className="sanim-timer-card"
      style={
        twoColumnRightFooter !== undefined
          ? { flex: "1 1 auto", padding: "var(--space-4)" }
          : undefined
      }
    >
      <div
        className="sanim-timer-digits"
        style={
          twoColumnRightFooter !== undefined ? { fontSize: "46px" } : undefined
        }
      >
        {formatClock(snap.remainingSeconds)}
      </div>

      <div className="sanim-timer-actions">
        <button
          type="button"
          onClick={() => void handleToggleRun()}
          className="sanim-pressable sanim-timer-start"
          style={{
            backgroundColor: "var(--sanim-accent)",
            color: "var(--sanim-accent-fg)",
          }}
        >
          {snap.status === "running" ? (
            <>
              <Pause className="w-4 h-4 shrink-0" />
              <span>{copy.timerPause}</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 shrink-0" />
              <span>
                {snap.status === "paused" ? copy.timerResume : copy.timerStart}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          title={copy.timerResetTooltip}
          aria-label={copy.timerResetTooltip}
          onClick={() => void handleReset()}
          className="sanim-pressable sanim-timer-reset"
          style={{
            backgroundColor: "var(--sanim-surface-hover)",
            color: "var(--sanim-panel-muted)",
          }}
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </section>
  );

  const durationGrid = (
    <section className="sanim-duration-grid">
        {/* Row 1: Focus length | 15 / 25 / 45 | [-] value [+] */}
        <span className="sanim-duration-label">{copy.focusDurationLabel}</span>

        <div className="sanim-chip-group">
          {FOCUS_CHIPS.map((mins) => {
            const selected = snap.focusMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  void handleConfigUpdate(
                    mins,
                    snap.breakMinutes,
                    snap.chimeEnabled
                  )
                }
                className="sanim-pressable sanim-chip"
                style={{
                  backgroundColor: selected
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: selected
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                {mins}
              </button>
            );
          })}
        </div>

        <div className="sanim-stepper">
          <button
            type="button"
            aria-label={copy.decreaseMinutesAria}
            disabled={snap.focusMinutes <= 1}
            onClick={() =>
              void handleConfigUpdate(
                Math.max(1, snap.focusMinutes - 1),
                snap.breakMinutes,
                snap.chimeEnabled
              )
            }
            className="sanim-pressable sanim-stepper-btn"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="sanim-stepper-value">
            {snap.focusMinutes}
            {copy.minutesShort}
          </span>
          <button
            type="button"
            aria-label={copy.increaseMinutesAria}
            disabled={snap.focusMinutes >= 180}
            onClick={() =>
              void handleConfigUpdate(
                Math.min(180, snap.focusMinutes + 1),
                snap.breakMinutes,
                snap.chimeEnabled
              )
            }
            className="sanim-pressable sanim-stepper-btn"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Row 2: Break length | 5 / 10 / 15 | [-] value [+] */}
        <span className="sanim-duration-label">{copy.breakDurationLabel}</span>

        <div className="sanim-chip-group">
          {BREAK_CHIPS.map((mins) => {
            const selected = snap.breakMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  void handleConfigUpdate(
                    snap.focusMinutes,
                    mins,
                    snap.chimeEnabled
                  )
                }
                className="sanim-pressable sanim-chip"
                style={{
                  backgroundColor: selected
                    ? "var(--sanim-accent)"
                    : "var(--sanim-surface)",
                  color: selected
                    ? "var(--sanim-accent-fg)"
                    : "var(--sanim-panel-muted)",
                }}
              >
                {mins}
              </button>
            );
          })}
        </div>

        <div className="sanim-stepper">
          <button
            type="button"
            aria-label={copy.decreaseMinutesAria}
            disabled={snap.breakMinutes <= 1}
            onClick={() =>
              void handleConfigUpdate(
                snap.focusMinutes,
                Math.max(1, snap.breakMinutes - 1),
                snap.chimeEnabled
              )
            }
            className="sanim-pressable sanim-stepper-btn"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="sanim-stepper-value">
            {snap.breakMinutes}
            {copy.minutesShort}
          </span>
          <button
            type="button"
            aria-label={copy.increaseMinutesAria}
            disabled={snap.breakMinutes >= 60}
            onClick={() =>
              void handleConfigUpdate(
                snap.focusMinutes,
                Math.min(60, snap.breakMinutes + 1),
                snap.chimeEnabled
              )
            }
            className="sanim-pressable sanim-stepper-btn"
            style={{ color: "var(--sanim-panel-fg)" }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
    </section>
  );

  if (twoColumnRightFooter !== undefined) {
    return (
      <div className="sanim-tab-fade sanim-island-two-col-fill">
        <div className="sanim-island-col-scroll sanim-scroll-area">
          {modeRow}
          {timerCard}
        </div>
        <div className="sanim-island-col-scroll sanim-scroll-area">
          <div className="sanim-card" style={{ padding: "var(--space-3)" }}>
            {durationGrid}
          </div>
          {twoColumnRightFooter}
        </div>
      </div>
    );
  }

  return (
    <div
      className="sanim-tab-fade"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--section-gap)",
      }}
    >
      {modeRow}
      {timerCard}
      {durationGrid}
    </div>
  );
};
