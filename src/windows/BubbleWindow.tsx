import React, { useCallback, useEffect, useRef, useState } from "react";
import { MascotSvg, resolveMascotState } from "../components/MascotSvg";
import { TopIslandWorkspace } from "../components/TopIslandWorkspace";
import {
  TopSlimeSvg,
  type IslandVisualPhase,
} from "../components/TopSlimeSvg";
import { playSoftPomodoroChime } from "../lib/chime";
import { getCopy } from "../lib/i18n";
import { SLIME_MAX_STRETCH_PX } from "../lib/slimePath";
import {
  beginBubblePointer,
  confirmCollapseTopIsland,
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
import type { PersistedState } from "../types/sanim";

/** Strict Drag vs. Click threshold: > 5px = drag; <= 5px = click */
const DRAG_THRESHOLD_PX = 5;
/** Must match Rust `DETACH_SNAP_PULL_LOGICAL_PX` (80 logical px downward pull) */
const DETACH_SNAP_PULL_PX = 80;
/** Minimum expanded viewport width confirming OS resize to 648x348 has landed before 280ms morph */
const EXPANDED_VIEWPORT_READY_MIN_WIDTH = 500;
const EXPAND_RESIZE_WAIT_MAX_MS = 48;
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
  const [appState, setAppState] = useState<PersistedState | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [isTopAttached, setIsTopAttached] = useState(false);
  const [islandPhase, setIslandPhase] = useState<IslandVisualPhase>("compact");
  const [compactOffsetX, setCompactOffsetX] = useState(0);
  const [isRetracting, setIsRetracting] = useState(false);
  const [splatToken, setSplatToken] = useState(0);
  const [stretchPullPx, setStretchPullPx] = useState(0);
  const [stretchLeanPx, setStretchLeanPx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isAutoDimmed, setIsAutoDimmed] = useState(false);
  const [isWindowVisible, setIsWindowVisible] = useState(true);
  const [isDocHidden, setIsDocHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );
  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });

  const isWaylandRef = useRef(false);
  const isTopAttachedRef = useRef(false);
  const islandPhaseRef = useRef<IslandVisualPhase>("compact");
  const expandResizeTimerRef = useRef<number | null>(null);
  const expandResizeCleanupRef = useRef<(() => void) | null>(null);
  const islandContentRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<PointerSession | null>(null);
  const actionLockRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const autoDimTimerRef = useRef<number | null>(null);

  isTopAttachedRef.current = isTopAttached;
  islandPhaseRef.current = islandPhase;

  const language = appState?.language ?? "en";

  const mascotState = resolveMascotState({
    isDragging,
    isSuccess,
    isOpen,
    isHovered,
  });

  const clearPendingExpandGate = useCallback(() => {
    if (expandResizeTimerRef.current !== null) {
      window.clearTimeout(expandResizeTimerRef.current);
      expandResizeTimerRef.current = null;
    }
    if (expandResizeCleanupRef.current !== null) {
      expandResizeCleanupRef.current();
      expandResizeCleanupRef.current = null;
    }
  }, []);

  /**
   * SAFEGUARD #1: Ensure `bubble_window` has finished resizing to `648x348` BEFORE starting
   * frame 0 of the 280 ms tendril-first expansion so nothing clips during early frames.
   */
  const startExpandAfterWindowResized = useCallback(() => {
    clearPendingExpandGate();
    if (
      typeof window === "undefined" ||
      window.innerWidth >= EXPANDED_VIEWPORT_READY_MIN_WIDTH
    ) {
      setIslandPhase("expanding");
      return;
    }

    const commitExpand = () => {
      clearPendingExpandGate();
      setIslandPhase("expanding");
    };

    const onResize = () => {
      if (window.innerWidth >= EXPANDED_VIEWPORT_READY_MIN_WIDTH) {
        commitExpand();
      }
    };

    window.addEventListener("resize", onResize);
    expandResizeCleanupRef.current = () => {
      window.removeEventListener("resize", onResize);
    };
    expandResizeTimerRef.current = window.setTimeout(
      commitExpand,
      EXPAND_RESIZE_WAIT_MAX_MS
    );
  }, [clearPendingExpandGate]);

  const resetAutoDimTimer = useCallback(() => {
    setIsAutoDimmed(false);
    if (autoDimTimerRef.current !== null) {
      window.clearTimeout(autoDimTimerRef.current);
      autoDimTimerRef.current = null;
    }
    if (
      mascotState === "IDLE" &&
      islandPhase === "compact" &&
      isWindowVisible &&
      !isDocHidden
    ) {
      autoDimTimerRef.current = window.setTimeout(() => {
        setIsAutoDimmed(true);
      }, AUTO_DIM_DELAY_MS);
    }
  }, [isDocHidden, islandPhase, isWindowVisible, mascotState]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => setPrefersReducedMotion(mq.matches);
    handleChange();
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  // Single state + event subscription hub for `bubble_window` (Safeguard #2: shared with TopIslandWorkspace)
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

    getBubbleShellState()
      .then((state) => {
        if (!mounted) return;
        setIsOpen(state.isOpen);
        setIsPinned(state.isPinned);
        isWaylandRef.current = state.isWayland;
        isTopAttachedRef.current = state.isTopAttached;
        setIsTopAttached(state.isTopAttached);
        setCompactOffsetX(state.compactOffsetX);
        setIsRetracting(state.isRetracting);
        if (state.isTopAttached && state.isIslandOpen) {
          setIslandPhase("expanded");
        } else {
          setIslandPhase("compact");
        }
      })
      .catch(() => {});

    onStateUpdated((state) => {
      if (!mounted) return;
      setAppState(state);
      applyThemeToDocument(state.theme);
    }).then((fn) => unlisteners.push(fn));

    onBubbleState((payload) => {
      if (!mounted) return;
      setIsOpen(payload.isOpen);
      setIsPinned(payload.isPinned);
      isWaylandRef.current = payload.isWayland;
      isTopAttachedRef.current = payload.isTopAttached;
      setIsTopAttached(payload.isTopAttached);
      setCompactOffsetX(payload.compactOffsetX);
      setIsRetracting(payload.isRetracting);

      if (!payload.isTopAttached) {
        clearPendingExpandGate();
        setIslandPhase("compact");
        setStretchPullPx(0);
        setStretchLeanPx(0);
        return;
      }

      if (payload.justAttached) {
        clearPendingExpandGate();
        setIslandPhase("compact");
        setStretchPullPx(0);
        setStretchLeanPx(0);
        setSplatToken((n) => n + 1);
        return;
      }

      if (payload.isIslandOpen) {
        const cur = islandPhaseRef.current;
        if (cur === "compact" || cur === "collapsing") {
          if (islandContentRef.current) {
            islandContentRef.current.style.opacity = "0";
          }
          startExpandAfterWindowResized();
        }
      } else if (payload.isIslandCollapsing) {
        clearPendingExpandGate();
        if (islandPhaseRef.current !== "compact") {
          setIslandPhase("collapsing");
        }
      } else {
        clearPendingExpandGate();
        setIslandPhase("compact");
      }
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
      clearPendingExpandGate();
      document.removeEventListener("visibilitychange", handleDocVisibility);
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [clearPendingExpandGate, startExpandAfterWindowResized]);

  useEffect(() => {
    resetAutoDimTimer();
    return () => {
      if (autoDimTimerRef.current !== null) {
        window.clearTimeout(autoDimTimerRef.current);
        autoDimTimerRef.current = null;
      }
    };
  }, [resetAutoDimTimer]);

  useEffect(() => {
    if (
      mascotState !== "IDLE" ||
      islandPhase !== "compact" ||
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
  }, [
    isDocHidden,
    islandPhase,
    isWindowVisible,
    mascotState,
    prefersReducedMotion,
  ]);

  const handleContentOpacitySample = useCallback((opacity: number) => {
    if (islandContentRef.current) {
      islandContentRef.current.style.opacity = opacity.toFixed(3);
    }
  }, []);

  const handleExpandComplete = useCallback(() => {
    setIslandPhase("expanded");
    if (islandContentRef.current) {
      islandContentRef.current.style.opacity = "1";
    }
  }, []);

  const handleCollapseComplete = useCallback(() => {
    setIslandPhase("compact");
    void confirmCollapseTopIsland();
  }, []);

  const updateEyeTracking = (clientX: number, clientY: number) => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const eyeCenterX = isTopAttachedRef.current
      ? rect.left + 125
      : rect.left + rect.width / 2;
    const eyeCenterY = isTopAttachedRef.current
      ? rect.top + 25.5
      : rect.top + rect.height / 2;
    const halfSpanX = isTopAttachedRef.current ? 85 : rect.width / 2;
    const halfSpanY = isTopAttachedRef.current ? 32 : rect.height / 2;

    const normX = (clientX - eyeCenterX) / halfSpanX;
    const normY = (clientY - eyeCenterY) / halfSpanY;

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
    if (
      e.button !== 0 ||
      actionLockRef.current ||
      islandPhaseRef.current !== "compact"
    ) {
      return;
    }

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

    void beginBubblePointer(prefersReducedMotion);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    setIsAutoDimmed(false);
    const session = sessionRef.current;
    if (!session) {
      if (isHovered && islandPhaseRef.current === "compact") {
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

    if (
      isTopAttachedRef.current &&
      !prefersReducedMotion &&
      session.latestDeltaY < DETACH_SNAP_PULL_PX
    ) {
      const ratio = Math.max(
        0,
        Math.min(1, session.latestDeltaY / DETACH_SNAP_PULL_PX)
      );
      const eased = 1 - Math.pow(1 - ratio, 1.35);
      setStretchPullPx(eased * SLIME_MAX_STRETCH_PX);
    }

    if (session.rafId === null) {
      session.rafId = window.requestAnimationFrame(() => {
        const active = sessionRef.current;
        if (!active) return;
        active.rafId = null;
        void updateBubbleDrag(active.latestDeltaX, active.latestDeltaY).then(
          (status) => {
            if (status.isTopAttached) {
              if (!prefersReducedMotion) {
                setStretchPullPx(status.stretchPullPx);
                setStretchLeanPx(status.stretchLeanPx);
              }
            } else {
              isTopAttachedRef.current = false;
              setIsTopAttached(false);
              setIsRetracting(status.isRetracting);
              setStretchPullPx(0);
              setStretchLeanPx(0);
            }
          }
        );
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
    setStretchPullPx(0);
    setStretchLeanPx(0);

    actionLockRef.current = true;
    const finalizePromise = didDrag
      ? updateBubbleDrag(finalDx, finalDy).then((status) => {
          if (!status.isTopAttached) {
            isTopAttachedRef.current = false;
            setIsTopAttached(false);
            setIsRetracting(status.isRetracting);
          }
          return endBubblePointer(true);
        })
      : endBubblePointer(false);

    void finalizePromise.finally(() => {
      actionLockRef.current = false;
    });
  };

  const isSlimeMode = isTopAttached || isRetracting;
  const isIslandStage = isTopAttached && islandPhase !== "compact";
  const isActiveWindow = isWindowVisible && !isDocHidden;
  const copy = getCopy(language);

  // Expanded / Morphing 648x348 Top-Attached Dynamic Island Stage
  if (isIslandStage) {
    return (
      <div className="relative w-full h-full flex items-start justify-center bg-transparent overflow-hidden">
        <div className="relative w-[648px] h-[348px] shrink-0">
          <TopSlimeSvg
            state={mascotState}
            isBlinking={false}
            eyeOffsetX={0}
            eyeOffsetY={0}
            isTopAttached={isTopAttached}
            isRetracting={false}
            islandPhase={islandPhase}
            compactOffsetX={compactOffsetX}
            splatToken={splatToken}
            stretchPullPx={0}
            stretchLeanPx={0}
            isActiveWindow={isActiveWindow}
            prefersReducedMotion={prefersReducedMotion}
            onExpandComplete={handleExpandComplete}
            onCollapseComplete={handleCollapseComplete}
            onContentOpacitySample={handleContentOpacitySample}
          />

          <TopIslandWorkspace
            appState={appState}
            isPinned={isPinned}
            contentRef={islandContentRef}
            interactive={islandPhase === "expanded"}
            onStateSync={setAppState}
          />
        </div>
      </div>
    );
  }

  // Compact Top-Attached Symbiote (268x80) OR Detached Always-#0B0B0F Mascot (68x68)
  const stateClass = `mascot-${mascotState.toLowerCase()}`;
  const buttonClasses = [
    "sanim-bubble-button",
    stateClass,
    isSlimeMode ? "is-top-attached" : "",
    isAutoDimmed && mascotState === "IDLE" ? "is-auto-dimmed" : "",
    isHovered && mascotState === "OPEN" ? "is-pointer-over" : "",
    isSlimeMode
      ? "relative flex items-start justify-center cursor-pointer outline-none border-0 p-0 bg-transparent"
      : "relative flex items-center justify-center rounded-[18px] cursor-pointer outline-none border-0 p-0 bg-transparent",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={
        isSlimeMode
          ? "w-full h-full flex items-start justify-center bg-transparent overflow-hidden"
          : "w-full h-full flex items-center justify-center bg-transparent"
      }
    >
      <button
        ref={buttonRef}
        type="button"
        data-mascot-state={mascotState}
        data-top-attached={isTopAttached ? "true" : "false"}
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
        {!isSlimeMode && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[18px]"
              style={{
                boxShadow: "0 4px 12px rgba(0, 0, 0, 0.26)",
              }}
            />
            <span
              aria-hidden="true"
              className="sanim-bubble-drag-shadow pointer-events-none absolute inset-0 rounded-[18px]"
              style={{
                boxShadow: "0 10px 22px rgba(0, 0, 0, 0.44)",
              }}
            />
          </>
        )}

        {isSlimeMode ? (
          <TopSlimeSvg
            state={mascotState}
            isBlinking={isBlinking}
            eyeOffsetX={eyeOffset.x}
            eyeOffsetY={eyeOffset.y}
            isTopAttached={isTopAttached}
            isRetracting={isRetracting}
            islandPhase="compact"
            compactOffsetX={0}
            splatToken={splatToken}
            stretchPullPx={stretchPullPx}
            stretchLeanPx={stretchLeanPx}
            isActiveWindow={isActiveWindow}
            prefersReducedMotion={prefersReducedMotion}
          />
        ) : (
          <MascotSvg
            state={mascotState}
            isBlinking={isBlinking}
            eyeOffsetX={eyeOffset.x}
            eyeOffsetY={eyeOffset.y}
          />
        )}
      </button>
    </div>
  );
};
