import React, { useCallback, useEffect, useRef, useState } from "react";
import slimeArtUrl from "../assets/slime-art.png";
import { MascotSvg, resolveMascotState } from "../components/MascotSvg";
import { TopIslandWorkspace } from "../components/TopIslandWorkspace";
import { playSoftPomodoroChime } from "../lib/chime";
import { getCopy } from "../lib/i18n";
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

type TopPanelPhase = "compact" | "expanding" | "expanded" | "collapsing";

/** Strict Drag vs. Click threshold: > 5px = drag; <= 5px = click */
const DRAG_THRESHOLD_PX = 5;
const SLIME_WIDTH_PX = 360;
const SLIME_HEIGHT_PX = 74;
/** Calm solid near-black middle area of `slime-art.png` at 360x74 logical scale */
const SLIME_EYE_CENTER_X = 180;
const SLIME_EYE_CENTER_Y = 38;
const EXPANDED_VIEWPORT_READY_MIN_WIDTH = 480;
const EXPAND_RESIZE_WAIT_MAX_MS = 48;
const PANEL_COLLAPSE_TRANSITION_MS = 140;
const AUTO_DIM_DELAY_MS = 6000;
const SUCCESS_DURATION_MS = 900;
const BLINK_CLOSE_DURATION_MS = 140;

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
  const [isTopAttached, setIsTopAttached] = useState(true);
  const [panelPhase, setPanelPhase] = useState<TopPanelPhase>("compact");
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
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
  const isTopAttachedRef = useRef(true);
  const panelPhaseRef = useRef<TopPanelPhase>("compact");
  const expandResizeTimerRef = useRef<number | null>(null);
  const expandResizeCleanupRef = useRef<(() => void) | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const islandContentRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<PointerSession | null>(null);
  const actionLockRef = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const autoDimTimerRef = useRef<number | null>(null);

  isTopAttachedRef.current = isTopAttached;
  panelPhaseRef.current = panelPhase;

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

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const startExpandAfterWindowResized = useCallback(
    (reducedMotion: boolean) => {
      clearPendingExpandGate();
      clearCollapseTimer();

      const commitExpand = () => {
        clearPendingExpandGate();
        if (reducedMotion) {
          setPanelPhase("expanded");
        } else {
          setPanelPhase("expanding");
          window.requestAnimationFrame(() => {
            setPanelPhase("expanded");
          });
        }
      };

      if (
        typeof window === "undefined" ||
        window.innerWidth >= EXPANDED_VIEWPORT_READY_MIN_WIDTH
      ) {
        commitExpand();
        return;
      }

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
    },
    [clearCollapseTimer, clearPendingExpandGate]
  );

  const resetAutoDimTimer = useCallback(() => {
    setIsAutoDimmed(false);
    if (autoDimTimerRef.current !== null) {
      window.clearTimeout(autoDimTimerRef.current);
      autoDimTimerRef.current = null;
    }
    if (
      !isTopAttached &&
      mascotState === "IDLE" &&
      panelPhase === "compact" &&
      isWindowVisible &&
      !isDocHidden
    ) {
      autoDimTimerRef.current = window.setTimeout(() => {
        setIsAutoDimmed(true);
      }, AUTO_DIM_DELAY_MS);
    }
  }, [isDocHidden, isTopAttached, isWindowVisible, mascotState, panelPhase]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => setPrefersReducedMotion(mq.matches);
    handleChange();
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, []);

  // Discrete one-shot blink scheduler (zero rAF loop, zero infinite CSS animation)
  useEffect(() => {
    if (
      prefersReducedMotion ||
      !isWindowVisible ||
      isDocHidden ||
      isOpen ||
      mascotState !== "IDLE" ||
      panelPhase !== "compact"
    ) {
      if (isBlinking) {
        setIsBlinking(false);
      }
      return;
    }

    if (isBlinking) {
      const openTimer = window.setTimeout(() => {
        setIsBlinking(false);
      }, BLINK_CLOSE_DURATION_MS);
      return () => window.clearTimeout(openTimer);
    }

    const nextDelayMs = 3800 + Math.floor(Math.random() * 2800);
    const blinkTimer = window.setTimeout(() => {
      setIsBlinking(true);
    }, nextDelayMs);
    return () => window.clearTimeout(blinkTimer);
  }, [
    isBlinking,
    isDocHidden,
    isOpen,
    isWindowVisible,
    mascotState,
    panelPhase,
    prefersReducedMotion,
  ]);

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
        if (state.isTopAttached && state.isIslandOpen) {
          setPanelPhase("expanded");
        } else {
          setPanelPhase("compact");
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

      if (!payload.isTopAttached) {
        clearPendingExpandGate();
        clearCollapseTimer();
        setPanelPhase("compact");
        return;
      }

      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (payload.isIslandOpen) {
        const cur = panelPhaseRef.current;
        if (cur === "compact" || cur === "collapsing") {
          startExpandAfterWindowResized(reduced);
        }
      } else if (payload.isIslandCollapsing) {
        clearPendingExpandGate();
        clearCollapseTimer();
        if (panelPhaseRef.current !== "compact") {
          if (reduced) {
            setPanelPhase("compact");
            void confirmCollapseTopIsland();
          } else {
            setPanelPhase("collapsing");
            collapseTimerRef.current = window.setTimeout(() => {
              collapseTimerRef.current = null;
              setPanelPhase("compact");
              void confirmCollapseTopIsland();
            }, PANEL_COLLAPSE_TRANSITION_MS);
          }
        }
      } else {
        clearPendingExpandGate();
        clearCollapseTimer();
        setPanelPhase("compact");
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
      clearCollapseTimer();
      document.removeEventListener("visibilitychange", handleDocVisibility);
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [
    clearCollapseTimer,
    clearPendingExpandGate,
    startExpandAfterWindowResized,
  ]);

  useEffect(() => {
    resetAutoDimTimer();
    return () => {
      if (autoDimTimerRef.current !== null) {
        window.clearTimeout(autoDimTimerRef.current);
        autoDimTimerRef.current = null;
      }
    };
  }, [resetAutoDimTimer]);

  const updateEyeTracking = (clientX: number, clientY: number) => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const eyeCenterX = isTopAttachedRef.current
      ? rect.left + SLIME_EYE_CENTER_X
      : rect.left + rect.width / 2;
    const eyeCenterY = isTopAttachedRef.current
      ? rect.top + SLIME_EYE_CENTER_Y
      : rect.top + rect.height / 2;
    const halfSpanX = isTopAttachedRef.current ? 120 : rect.width / 2;
    const halfSpanY = isTopAttachedRef.current ? 37 : rect.height / 2;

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
      panelPhaseRef.current !== "compact"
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
      if (isHovered && panelPhaseRef.current === "compact") {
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

  const isIslandStage = isTopAttached && panelPhase !== "compact";
  const copy = getCopy(language);

  if (isIslandStage) {
    return (
      <div className="relative w-full h-full flex items-start justify-center bg-transparent overflow-hidden">
        <div
          className={`sanim-top-panel-surface state-${panelPhase}`}
        >
          <TopIslandWorkspace
            appState={appState}
            isPinned={isPinned}
            contentRef={islandContentRef}
            interactive={panelPhase === "expanded"}
            onStateSync={setAppState}
          />
        </div>
      </div>
    );
  }

  const stateClass = `mascot-${mascotState.toLowerCase()}`;
  const buttonClasses = [
    "sanim-bubble-button",
    stateClass,
    isTopAttached ? "is-top-attached" : "",
    !isTopAttached && isAutoDimmed && mascotState === "IDLE"
      ? "is-auto-dimmed"
      : "",
    isHovered && mascotState === "OPEN" ? "is-pointer-over" : "",
    isTopAttached
      ? "relative flex items-start justify-center cursor-pointer outline-none border-0 p-0 bg-transparent"
      : "relative flex items-center justify-center rounded-[18px] cursor-pointer outline-none border-0 p-0 bg-transparent",
  ]
    .filter(Boolean)
    .join(" ");

  const showSuccess = mascotState === "SUCCESS";
  const trackX =
    mascotState === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffset.x)) : 0;
  const trackY =
    mascotState === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffset.y)) : 0;

  let slimeEyeScale = "scale(1, 1)";
  if (showSuccess) {
    slimeEyeScale = "scale(0.5, 0.5)";
  } else if (mascotState === "HOVER") {
    slimeEyeScale = "scale(1.32, 0.26)";
  } else if (mascotState === "DRAG") {
    slimeEyeScale = "scale(1.24, 0.32)";
  } else if (isBlinking && mascotState === "IDLE") {
    slimeEyeScale = "scale(1.08, 0.1)";
  }

  return (
    <div
      className={
        isTopAttached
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
        {!isTopAttached && (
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

        {isTopAttached ? (
          <div className="relative w-[360px] h-[74px] select-none pointer-events-none">
            <img
              src={slimeArtUrl}
              alt=""
              width={SLIME_WIDTH_PX}
              height={SLIME_HEIGHT_PX}
              draggable={false}
              className="block w-[360px] h-[74px] select-none pointer-events-none"
            />
            <svg
              viewBox={`0 0 ${SLIME_WIDTH_PX} ${SLIME_HEIGHT_PX}`}
              className="pointer-events-none absolute inset-0 w-[360px] h-[74px]"
              aria-hidden="true"
            >
              <g
                transform={`translate(${SLIME_EYE_CENTER_X}, ${SLIME_EYE_CENTER_Y})`}
              >
                <g
                  className="sanim-mascot-eye-track"
                  style={{
                    transform: `translate(${trackX.toFixed(2)}px, ${trackY.toFixed(2)}px)`,
                  }}
                >
                  <g transform="translate(-14, 0)">
                    <g
                      className="sanim-slime-eyes-morph"
                      style={{
                        opacity: showSuccess ? 0 : 1,
                        transform: slimeEyeScale,
                      }}
                    >
                      <circle cx="0" cy="0" r="4.8" fill="#FFFFFF" />
                    </g>
                  </g>
                  <g transform="translate(14, 0)">
                    <g
                      className="sanim-slime-eyes-morph"
                      style={{
                        opacity: showSuccess ? 0 : 1,
                        transform: slimeEyeScale,
                        transitionDelay:
                          isBlinking && mascotState === "IDLE" ? "28ms" : "0ms",
                      }}
                    >
                      <circle cx="0" cy="0" r="4.8" fill="#FFFFFF" />
                    </g>
                  </g>
                </g>

                <g
                  className="sanim-slime-check-pop"
                  style={{
                    opacity: showSuccess ? 1 : 0,
                    transform: showSuccess ? "scale(1)" : "scale(0.35)",
                  }}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="-8.5 0.5 -2.5 6.5 9 -5.5" />
                </g>
              </g>
            </svg>
          </div>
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
