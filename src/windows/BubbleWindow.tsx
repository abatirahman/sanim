import React, { useCallback, useEffect, useRef, useState } from "react";
import { MascotSvg, resolveMascotState } from "../components/MascotSvg";
import { playSoftPomodoroChime } from "../lib/chime";
import { getCopy } from "../lib/i18n";
import {
  beginBubblePointer,
  endBubblePointer,
  getAppState,
  getBubbleShellState,
  onBubbleState,
  onMascotSuccess,
  onPomodoroChime,
  onStateUpdated,
  onVisibilityChanged,
  startWaylandBubbleDrag,
  updateBubbleDrag,
} from "../lib/tauri";
import { applyThemeToDocument } from "../lib/theme";

/** Strict Drag vs. Click threshold: > 5px = drag; <= 5px = click */
const DRAG_THRESHOLD_PX = 5;
const AUTO_DIM_DELAY_MS = 6000;
const BLINK_MIN_INTERVAL_MS = 4000;
const BLINK_MAX_INTERVAL_MS = 7000;
const BLINK_HOLD_MS = 140;
const SUCCESS_DURATION_MS = 900;

interface PointerSession {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startScreenX: number;
  startScreenY: number;
  latestDeltaX: number;
  latestDeltaY: number;
  didDrag: boolean;
  rafId: number | null;
}

export const BubbleWindow: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isAutoDimmed, setIsAutoDimmed] = useState(false);
  const [isWindowVisible, setIsWindowVisible] = useState(true);
  const [isDocHidden, setIsDocHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false
  );
  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
  const [language, setLanguage] = useState<"en" | "id">("en");

  const isWaylandRef = useRef(false);
  const sessionRef = useRef<PointerSession | null>(null);
  const actionLockRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const autoDimTimerRef = useRef<number | null>(null);

  const mascotState = resolveMascotState({
    isDragging,
    isSuccess,
    isOpen,
    isHovered,
  });

  const resetAutoDimTimer = useCallback(() => {
    setIsAutoDimmed(false);
    if (autoDimTimerRef.current !== null) {
      window.clearTimeout(autoDimTimerRef.current);
      autoDimTimerRef.current = null;
    }
    if (mascotState === "IDLE" && isWindowVisible && !isDocHidden) {
      autoDimTimerRef.current = window.setTimeout(() => {
        setIsAutoDimmed(true);
      }, AUTO_DIM_DELAY_MS);
    }
  }, [isDocHidden, isWindowVisible, mascotState]);

  // Initial state + live cross-window listeners
  useEffect(() => {
    let mounted = true;
    const unlisteners: (() => void)[] = [];

    getAppState()
      .then((state) => {
        if (!mounted) return;
        applyThemeToDocument(state.theme);
        setLanguage(state.language);
      })
      .catch(() => {});

    getBubbleShellState()
      .then((state) => {
        if (!mounted) return;
        setIsOpen(state.isOpen);
        isWaylandRef.current = state.isWayland;
      })
      .catch(() => {});

    onStateUpdated((state) => {
      if (!mounted) return;
      applyThemeToDocument(state.theme);
      setLanguage(state.language);
    }).then((fn) => unlisteners.push(fn));

    onBubbleState((payload) => {
      if (!mounted) return;
      setIsOpen(payload.isOpen);
      isWaylandRef.current = payload.isWayland;
    }).then((fn) => unlisteners.push(fn));

    onVisibilityChanged((payload) => {
      if (!mounted) return;
      setIsWindowVisible(payload.visible);
    }).then((fn) => unlisteners.push(fn));

    onMascotSuccess(() => {
      if (!mounted) return;
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
      setIsSuccess(true);
      setIsAutoDimmed(false);
      successTimerRef.current = window.setTimeout(() => {
        setIsSuccess(false);
        successTimerRef.current = null;
      }, SUCCESS_DURATION_MS);
    }).then((fn) => unlisteners.push(fn));

    // Silent Web Audio soft chime listener when background Rust Pomodoro finishes
    // (strictly renders NO progress ring or timer text on bubble_window).
    onPomodoroChime(() => {
      if (!mounted) return;
      playSoftPomodoroChime();
    }).then((fn) => unlisteners.push(fn));

    const handleDocVisibility = () => {
      setIsDocHidden(document.hidden);
    };
    document.addEventListener("visibilitychange", handleDocVisibility);

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", handleDocVisibility);
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, []);

  // Manage 6s IDLE auto-dim timer cleanly across state transitions
  useEffect(() => {
    resetAutoDimTimer();
    return () => {
      if (autoDimTimerRef.current !== null) {
        window.clearTimeout(autoDimTimerRef.current);
        autoDimTimerRef.current = null;
      }
    };
  }, [resetAutoDimTimer]);

  // Manage 4-7s natural random blink timer in IDLE; pause automatically when hidden/locked
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (
      mascotState !== "IDLE" ||
      !isWindowVisible ||
      isDocHidden ||
      prefersReducedMotion
    ) {
      setIsBlinking(false);
      return;
    }

    let nextBlinkTimeout: number | null = null;
    let openEyesTimeout: number | null = null;

    const scheduleNextBlink = () => {
      const delay =
        BLINK_MIN_INTERVAL_MS +
        Math.random() * (BLINK_MAX_INTERVAL_MS - BLINK_MIN_INTERVAL_MS);

      nextBlinkTimeout = window.setTimeout(() => {
        setIsBlinking(true);
        openEyesTimeout = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleNextBlink();
        }, BLINK_HOLD_MS);
      }, delay);
    };

    scheduleNextBlink();

    return () => {
      if (nextBlinkTimeout !== null) window.clearTimeout(nextBlinkTimeout);
      if (openEyesTimeout !== null) window.clearTimeout(openEyesTimeout);
      setIsBlinking(false);
    };
  }, [isDocHidden, isWindowVisible, mascotState]);

  const updateEyeTracking = (clientX: number, clientY: number) => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const normY = (clientY - (rect.top + rect.height / 2)) / (rect.height / 2);

    setEyeOffset({
      x: Math.max(-2.5, Math.min(2.5, normX * 2.5)),
      y: Math.max(-2.5, Math.min(2.5, normY * 2.5)),
    });
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLButtonElement>) => {
    setIsHovered(true);
    setIsAutoDimmed(false);
    updateEyeTracking(e.clientX, e.clientY);
  };

  const handlePointerLeave = () => {
    setIsHovered(false);
    setEyeOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || actionLockRef.current) return;

    setIsAutoDimmed(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    sessionRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScreenX: e.screenX,
      startScreenY: e.screenY,
      latestDeltaX: 0,
      latestDeltaY: 0,
      didDrag: false,
      rafId: null,
    };

    void beginBubblePointer();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    setIsAutoDimmed(false);
    const session = sessionRef.current;
    if (!session) {
      if (isHovered) {
        updateEyeTracking(e.clientX, e.clientY);
      }
      return;
    }

    if (session.pointerId !== e.pointerId) return;

    if (!session.didDrag) {
      const dist = Math.hypot(
        e.clientX - session.startClientX,
        e.clientY - session.startClientY
      );
      if (dist <= DRAG_THRESHOLD_PX) {
        updateEyeTracking(e.clientX, e.clientY);
        return;
      }

      // Crossed strict > 5px threshold -> commit to DRAG state
      session.didDrag = true;
      setIsDragging(true);

      if (isWaylandRef.current) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        sessionRef.current = null;
        void startWaylandBubbleDrag().finally(() => {
          window.setTimeout(() => setIsDragging(false), 180);
        });
        return;
      }
    }

    session.latestDeltaX = e.screenX - session.startScreenX;
    session.latestDeltaY = e.screenY - session.startScreenY;

    if (session.rafId === null) {
      session.rafId = window.requestAnimationFrame(() => {
        const active = sessionRef.current;
        if (!active) return;
        active.rafId = null;
        void updateBubbleDrag(active.latestDeltaX, active.latestDeltaY);
      });
    }
  };

  const finalizePointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    if (session.rafId !== null) {
      window.cancelAnimationFrame(session.rafId);
      session.rafId = null;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const didDrag = session.didDrag;
    const finalDx = e.screenX - session.startScreenX;
    const finalDy = e.screenY - session.startScreenY;
    sessionRef.current = null;
    setIsDragging(false);

    actionLockRef.current = true;
    const finalizePromise = didDrag
      ? updateBubbleDrag(finalDx, finalDy).then(() => endBubblePointer(true))
      : endBubblePointer(false);

    void finalizePromise.finally(() => {
      actionLockRef.current = false;
    });
  };

  const stateClass = `mascot-${mascotState.toLowerCase()}`;
  const buttonClasses = [
    "sanim-bubble-button",
    stateClass,
    isAutoDimmed && mascotState === "IDLE" ? "is-auto-dimmed" : "",
    isHovered && mascotState === "OPEN" ? "is-pointer-over" : "",
    "relative flex items-center justify-center rounded-[18px] cursor-pointer outline-none border-0 p-0 bg-transparent",
  ]
    .filter(Boolean)
    .join(" ");

  const copy = getCopy(language);

  return (
    <div className="w-full h-full flex items-center justify-center bg-transparent">
      <button
        ref={buttonRef}
        type="button"
        data-mascot-state={mascotState}
        aria-label={isOpen ? copy.closeBubbleAria : copy.openBubbleAria}
        className={buttonClasses}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finalizePointer}
        onPointerCancel={finalizePointer}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Ambient base shadow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[18px]"
          style={{
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.26)",
          }}
        />
        {/* GPU-composited lifted drag shadow (opacity-only transition) */}
        <span
          aria-hidden="true"
          className="sanim-bubble-drag-shadow pointer-events-none absolute inset-0 rounded-[18px]"
          style={{
            boxShadow: "0 10px 22px rgba(0, 0, 0, 0.44)",
          }}
        />

        <MascotSvg
          state={mascotState}
          isBlinking={isBlinking}
          eyeOffsetX={eyeOffset.x}
          eyeOffsetY={eyeOffset.y}
        />
      </button>
    </div>
  );
};
