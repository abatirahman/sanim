import React, { useEffect, useState } from "react";
import { Bell, BellOff, Minus, Pause, Play, Plus, RotateCcw } from "lucide-react";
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
}

const FOCUS_PRESETS = [15, 25, 45] as const;
const BREAK_PRESETS = [5, 10] as const;

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const PomodoroTab: React.FC<PomodoroTabProps> = ({ copy }) => {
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

  const progressRatio =
    snap.totalSeconds > 0
      ? Math.max(0, Math.min(1, 1 - snap.remainingSeconds / snap.totalSeconds))
      : 0;

  return (
    <div className="sanim-tab-fade h-full flex flex-col justify-between gap-2.5">
      {/* Phase Switcher + Sound Toggle */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div
          className="inline-flex p-1 rounded-xl"
          style={{ backgroundColor: "var(--sanim-surface)" }}
        >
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
                onClick={() => void handleReset(ph.id)}
                className="min-h-[38px] px-3.5 rounded-lg text-[14px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: active
                    ? "var(--sanim-accent)"
                    : "transparent",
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
          onClick={() =>
            void handleConfigUpdate(
              snap.focusMinutes,
              snap.breakMinutes,
              !snap.chimeEnabled
            )
          }
          className="sanim-pressable inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl text-[14px] font-medium cursor-pointer"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: snap.chimeEnabled
              ? "var(--sanim-accent)"
              : "var(--sanim-panel-muted)",
          }}
        >
          {snap.chimeEnabled ? (
            <Bell className="w-4 h-4" />
          ) : (
            <BellOff className="w-4 h-4" />
          )}
          <span>{snap.chimeEnabled ? copy.soundOn : copy.soundMuted}</span>
        </button>
      </div>

      {/* Main Countdown Card */}
      <div
        className="flex-1 min-h-0 rounded-2xl px-4 py-3 flex flex-col items-center justify-center text-center"
        style={{ backgroundColor: "var(--sanim-surface)" }}
      >
        <div className="text-[44px] leading-none font-bold tabular-nums tracking-tight mb-2.5">
          {formatClock(snap.remainingSeconds)}
        </div>

        {/* GPU scaleX progress bar */}
        <div
          className="w-48 h-1.5 rounded-full overflow-hidden mb-3.5"
          style={{ backgroundColor: "var(--sanim-surface-hover)" }}
        >
          <div
            className="h-full w-full origin-left"
            style={{
              backgroundColor: "var(--sanim-accent)",
              transform: `scaleX(${progressRatio.toFixed(4)})`,
              transition: "transform 250ms linear",
            }}
          />
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleToggleRun()}
            className="sanim-pressable inline-flex items-center justify-center gap-2 min-h-[42px] min-w-[124px] px-5 rounded-xl text-[15px] font-semibold shadow-sm cursor-pointer"
            style={{
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
            }}
          >
            {snap.status === "running" ? (
              <>
                <Pause className="w-4 h-4" />
                <span>{copy.timerPause}</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>
                  {snap.status === "paused"
                    ? copy.timerResume
                    : copy.timerStart}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            title={copy.timerResetTooltip}
            aria-label={copy.timerResetTooltip}
            onClick={() => void handleReset()}
            className="sanim-pressable w-[42px] h-[42px] rounded-xl flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: "var(--sanim-surface-hover)",
              color: "var(--sanim-panel-muted)",
            }}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Clean Stepper + Quick Preset Pills (NO native browser number inputs) */}
      <div
        className="rounded-2xl px-3.5 py-2.5 flex flex-col gap-2 shrink-0"
        style={{ backgroundColor: "var(--sanim-surface)" }}
      >
        {/* Focus Length Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[14px] font-medium truncate">
              {copy.focusDurationLabel}
            </span>
            <div className="flex items-center gap-1">
              {FOCUS_PRESETS.map((mins) => {
                const selected = snap.focusMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() =>
                      void handleConfigUpdate(
                        mins,
                        snap.breakMinutes,
                        snap.chimeEnabled
                      )
                    }
                    className="sanim-pressable h-8 px-2 rounded-lg text-[13px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: selected
                        ? "var(--sanim-accent)"
                        : "var(--sanim-surface-hover)",
                      color: selected
                        ? "var(--sanim-accent-fg)"
                        : "var(--sanim-panel-muted)",
                    }}
                  >
                    {mins}
                    {copy.minutesShort}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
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
              className="sanim-pressable w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="min-w-[44px] text-center text-[14px] font-semibold tabular-nums">
              {snap.focusMinutes}
              {copy.minutesShort}
            </span>
            <button
              type="button"
              aria-label={copy.increaseMinutesAria}
              disabled={snap.focusMinutes >= 180}
              onClick={() =>
                void handleConfigUpdate(
                  snap.focusMinutes + 1,
                  snap.breakMinutes,
                  snap.chimeEnabled
                )
              }
              className="sanim-pressable w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Break Length Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[14px] font-medium truncate">
              {copy.breakDurationLabel}
            </span>
            <div className="flex items-center gap-1">
              {BREAK_PRESETS.map((mins) => {
                const selected = snap.breakMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() =>
                      void handleConfigUpdate(
                        snap.focusMinutes,
                        mins,
                        snap.chimeEnabled
                      )
                    }
                    className="sanim-pressable h-8 px-2.5 rounded-lg text-[13px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: selected
                        ? "var(--sanim-accent)"
                        : "var(--sanim-surface-hover)",
                      color: selected
                        ? "var(--sanim-accent-fg)"
                        : "var(--sanim-panel-muted)",
                    }}
                  >
                    {mins}
                    {copy.minutesShort}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label={copy.decreaseMinutesAria}
              disabled={snap.breakMinutes <= 1}
              onClick={() =>
                void handleConfigUpdate(
                  snap.focusMinutes,
                  snap.breakMinutes - 1,
                  snap.chimeEnabled
                )
              }
              className="sanim-pressable w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="min-w-[44px] text-center text-[14px] font-semibold tabular-nums">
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
                  snap.breakMinutes + 1,
                  snap.chimeEnabled
                )
              }
              className="sanim-pressable w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-fg)",
              }}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
