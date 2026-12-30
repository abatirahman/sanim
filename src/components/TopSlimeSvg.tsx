import React, { useEffect, useMemo, useRef } from "react";
import {
  COMPACT_WINDOW_HEIGHT,
  COMPACT_WINDOW_WIDTH,
  computeRetractingSlimeFrame,
  computeSymbioteFrame,
  computeTwoStageMorphWeights,
  EXPANDED_WINDOW_HEIGHT,
  EXPANDED_WINDOW_WIDTH,
  ISLAND_MORPH_DURATION_MS,
  SLIME_DRIP_DURATION_MS,
  SLIME_DRIP_MAX_INTERVAL_MS,
  SLIME_DRIP_MIN_INTERVAL_MS,
  SLIME_RETRACT_DURATION_MS,
  SLIME_SPLAT_DURATION_MS,
  type SymbioteFrameGeometry,
} from "../lib/slimePath";
import type { MascotState } from "../types/sanim";

export type IslandVisualPhase =
  | "compact"
  | "expanding"
  | "expanded"
  | "collapsing";

interface TopSlimeSvgProps {
  state: MascotState;
  isBlinking: boolean;
  eyeOffsetX: number;
  eyeOffsetY: number;
  isTopAttached: boolean;
  isRetracting: boolean;
  islandPhase: IslandVisualPhase;
  compactOffsetX: number;
  splatToken: number;
  stretchPullPx: number;
  stretchLeanPx: number;
  isActiveWindow: boolean;
  prefersReducedMotion: boolean;
  onExpandComplete?: () => void;
  onCollapseComplete?: () => void;
  onContentOpacitySample?: (opacity: number) => void;
}

/** Low-CPU cadence (~18 fps) during quiet idle breathing when no morph/drip/drag is active. */
const IDLE_BREATH_STEP_MS = 55;

export const TopSlimeSvg: React.FC<TopSlimeSvgProps> = ({
  state,
  isBlinking,
  eyeOffsetX,
  eyeOffsetY,
  isTopAttached,
  isRetracting,
  islandPhase,
  compactOffsetX,
  splatToken,
  stretchPullPx,
  stretchLeanPx,
  isActiveWindow,
  prefersReducedMotion,
  onExpandComplete,
  onCollapseComplete,
  onContentOpacitySample,
}) => {
  const bodyPathRef = useRef<SVGPathElement | null>(null);
  const rimPathRef = useRef<SVGPathElement | null>(null);
  const fenestrationRimPathRef = useRef<SVGPathElement | null>(null);
  const streaksPathRef = useRef<SVGPathElement | null>(null);
  const faceAnchorRef = useRef<SVGGElement | null>(null);

  const callbacksRef = useRef({
    onExpandComplete,
    onCollapseComplete,
    onContentOpacitySample,
  });
  callbacksRef.current = {
    onExpandComplete,
    onCollapseComplete,
    onContentOpacitySample,
  };

  const isLargeCanvas =
    islandPhase === "expanding" ||
    islandPhase === "expanded" ||
    islandPhase === "collapsing";
  const viewW = isLargeCanvas ? EXPANDED_WINDOW_WIDTH : COMPACT_WINDOW_WIDTH;
  const viewH = isLargeCanvas ? EXPANDED_WINDOW_HEIGHT : COMPACT_WINDOW_HEIGHT;

  const animRef = useRef({
    splatStartMs: null as number | null,
    lastSplatToken: 0,
    retractStartMs: null as number | null,
    retractLeanPx: 0,
    morphStartMs: null as number | null,
    morphPhase: "compact" as IslandVisualPhase,
    dripStartMs: null as number | null,
    nextDripAtMs: 0,
    displayedPullPx: 0,
    displayedLeanPx: 0,
    targetPullPx: 0,
    targetLeanPx: 0,
    lastBreathPaintMs: 0,
  });

  const baselineGeometry = useMemo<SymbioteFrameGeometry>(() => {
    const expanded = islandPhase === "expanded";
    return computeSymbioteFrame({
      canvasWidth: viewW,
      canvasHeight: viewH,
      compactOffsetX,
      tendrilReach: expanded ? 1 : 0,
      bodySpreadX: expanded ? 1 : 0,
      bodyDropY: expanded ? 1 : 0,
      timeSec: 0,
      splatProgress: null,
      stretchPullPx: 0,
      stretchLeanPx: 0,
      dripProgress: null,
    });
  }, [compactOffsetX, islandPhase, viewH, viewW]);

  const applyGeometryToDom = (geom: SymbioteFrameGeometry, faceOpacity: number) => {
    if (bodyPathRef.current) {
      bodyPathRef.current.setAttribute("d", geom.bodyPath);
    }
    if (rimPathRef.current) {
      rimPathRef.current.setAttribute("d", geom.rimPath);
    }
    if (fenestrationRimPathRef.current) {
      fenestrationRimPathRef.current.setAttribute("d", geom.fenestrationRimPath);
    }
    if (streaksPathRef.current) {
      streaksPathRef.current.setAttribute("d", geom.streaksPath);
    }
    if (faceAnchorRef.current) {
      faceAnchorRef.current.setAttribute(
        "transform",
        `translate(${geom.headX.toFixed(2)}, ${geom.headY.toFixed(2)})`
      );
      faceAnchorRef.current.style.opacity = faceOpacity.toFixed(3);
    }
  };

  useEffect(() => {
    const st = animRef.current;
    st.targetPullPx = stretchPullPx;
    st.targetLeanPx = stretchLeanPx;
    if (stretchPullPx > 0) {
      st.displayedPullPx = stretchPullPx;
      st.displayedLeanPx = stretchLeanPx;
    }
  }, [stretchLeanPx, stretchPullPx]);

  useEffect(() => {
    const st = animRef.current;
    if (splatToken > 0 && splatToken !== st.lastSplatToken) {
      st.lastSplatToken = splatToken;
      if (!prefersReducedMotion) {
        st.splatStartMs = performance.now();
      }
    }
  }, [prefersReducedMotion, splatToken]);

  useEffect(() => {
    const st = animRef.current;
    if (isRetracting && !prefersReducedMotion) {
      st.retractStartMs = performance.now();
      st.retractLeanPx = st.displayedLeanPx;
    } else if (!isRetracting) {
      st.retractStartMs = null;
    }
  }, [isRetracting, prefersReducedMotion]);

  // Reset morph timer cleanly whenever islandPhase enters "expanding" or "collapsing"
  useEffect(() => {
    const st = animRef.current;
    if (st.morphPhase !== islandPhase) {
      st.morphPhase = islandPhase;
      if (islandPhase === "expanding" || islandPhase === "collapsing") {
        st.morphStartMs = performance.now();
      } else {
        st.morphStartMs = null;
      }
    }
  }, [islandPhase]);

  useEffect(() => {
    if (!isTopAttached && !isRetracting) {
      return;
    }

    if (prefersReducedMotion) {
      const isExp =
        islandPhase === "expanding" || islandPhase === "expanded";
      const staticFrame = computeSymbioteFrame({
        canvasWidth: viewW,
        canvasHeight: viewH,
        compactOffsetX,
        tendrilReach: isExp ? 1 : 0,
        bodySpreadX: isExp ? 1 : 0,
        bodyDropY: isExp ? 1 : 0,
        timeSec: 0,
        splatProgress: null,
        stretchPullPx: 0,
        stretchLeanPx: 0,
        dripProgress: null,
      });
      applyGeometryToDom(staticFrame, isExp ? 0 : 1);
      callbacksRef.current.onContentOpacitySample?.(isExp ? 1 : 0);
      if (islandPhase === "expanding") {
        callbacksRef.current.onExpandComplete?.();
      } else if (islandPhase === "collapsing") {
        callbacksRef.current.onCollapseComplete?.();
      }
      return;
    }

    if (!isActiveWindow && islandPhase !== "collapsing") {
      applyGeometryToDom(
        baselineGeometry,
        islandPhase === "expanded" ? 0 : 1
      );
      return;
    }

    const st = animRef.current;
    const scheduleNextDrip = (nowMs: number) => {
      st.nextDripAtMs =
        nowMs +
        SLIME_DRIP_MIN_INTERVAL_MS +
        Math.random() *
          (SLIME_DRIP_MAX_INTERVAL_MS - SLIME_DRIP_MIN_INTERVAL_MS);
    };

    const initNow = performance.now();
    if (st.nextDripAtMs <= initNow) {
      scheduleNextDrip(initNow);
    }

    let rafId: number | null = null;
    let idleTimerId: number | null = null;
    let cancelled = false;

    const tick = (nowMs: number) => {
      if (cancelled) return;
      rafId = null;

      // 1. ~220ms post-snap detach retraction
      if (isRetracting || st.retractStartMs !== null) {
        const start = st.retractStartMs ?? nowMs;
        st.retractStartMs = start;
        const progress = Math.min(
          1,
          (nowMs - start) / SLIME_RETRACT_DURATION_MS
        );
        applyGeometryToDom(
          computeRetractingSlimeFrame({
            progress,
            leanPx: st.retractLeanPx,
          }),
          1
        );
        if (progress < 1) {
          rafId = window.requestAnimationFrame(tick);
        }
        return;
      }

      // 2. ~280ms Two-Stage Expand / Reverse Collapse Choreography
      if (islandPhase === "expanding" || islandPhase === "collapsing") {
        const start = st.morphStartMs ?? nowMs;
        st.morphStartMs = start;
        const u = Math.min(1, (nowMs - start) / ISLAND_MORPH_DURATION_MS);
        const dir = islandPhase === "expanding" ? "expand" : "collapse";
        const weights = computeTwoStageMorphWeights(u, dir);

        const frame = computeSymbioteFrame({
          canvasWidth: viewW,
          canvasHeight: viewH,
          compactOffsetX,
          tendrilReach: weights.tendrilReach,
          bodySpreadX: weights.bodySpreadX,
          bodyDropY: weights.bodyDropY,
          timeSec: nowMs * 0.001,
          splatProgress: null,
          stretchPullPx: 0,
          stretchLeanPx: 0,
          dripProgress: null,
        });

        const faceOpacity = Math.max(0, 1 - weights.bodyDropY * 2.2);
        applyGeometryToDom(frame, faceOpacity);
        callbacksRef.current.onContentOpacitySample?.(weights.contentOpacity);

        if (u < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else if (islandPhase === "expanding") {
          callbacksRef.current.onContentOpacitySample?.(1);
          callbacksRef.current.onExpandComplete?.();
        } else {
          callbacksRef.current.onContentOpacitySample?.(0);
          callbacksRef.current.onCollapseComplete?.();
        }
        return;
      }

      // 3. Expanded resting Dynamic Island (low-cadence subtle lower-drip breathing)
      if (islandPhase === "expanded") {
        if (nowMs - st.lastBreathPaintMs >= IDLE_BREATH_STEP_MS) {
          st.lastBreathPaintMs = nowMs;
          const frame = computeSymbioteFrame({
            canvasWidth: viewW,
            canvasHeight: viewH,
            compactOffsetX,
            tendrilReach: 1,
            bodySpreadX: 1,
            bodyDropY: 1,
            timeSec: nowMs * 0.001,
            splatProgress: null,
            stretchPullPx: 0,
            stretchLeanPx: 0,
            dripProgress: null,
          });
          applyGeometryToDom(frame, 0);
        }
        idleTimerId = window.setTimeout(() => {
          if (!cancelled) {
            rafId = window.requestAnimationFrame(tick);
          }
        }, IDLE_BREATH_STEP_MS);
        return;
      }

      // 4. Compact attached symbiote (splat, stretch spring-back, idle breathing, 8-12s drip)
      let settlingPull = false;
      if (st.targetPullPx === 0 && Math.abs(st.displayedPullPx) > 0.15) {
        st.displayedPullPx *= 0.76;
        st.displayedLeanPx *= 0.76;
        settlingPull = true;
      } else if (st.targetPullPx === 0) {
        st.displayedPullPx = 0;
        st.displayedLeanPx = 0;
      }

      let splatProgress: number | null = null;
      if (st.splatStartMs !== null) {
        const u = (nowMs - st.splatStartMs) / SLIME_SPLAT_DURATION_MS;
        if (u < 1) {
          splatProgress = u;
        } else {
          st.splatStartMs = null;
        }
      }

      let dripProgress: number | null = null;
      if (st.displayedPullPx > 1 || splatProgress !== null) {
        st.dripStartMs = null;
        if (st.nextDripAtMs < nowMs + 1500) {
          scheduleNextDrip(nowMs);
        }
      } else if (st.dripStartMs !== null) {
        const d = (nowMs - st.dripStartMs) / SLIME_DRIP_DURATION_MS;
        if (d < 1) {
          dripProgress = d;
        } else {
          st.dripStartMs = null;
          scheduleNextDrip(nowMs);
        }
      } else if (nowMs >= st.nextDripAtMs) {
        st.dripStartMs = nowMs;
        dripProgress = 0;
      }

      const needsFullRate =
        splatProgress !== null ||
        dripProgress !== null ||
        st.displayedPullPx > 0.15 ||
        settlingPull;

      if (
        needsFullRate ||
        nowMs - st.lastBreathPaintMs >= IDLE_BREATH_STEP_MS
      ) {
        st.lastBreathPaintMs = nowMs;
        const frame = computeSymbioteFrame({
          canvasWidth: viewW,
          canvasHeight: viewH,
          compactOffsetX: 0,
          tendrilReach: 0,
          bodySpreadX: 0,
          bodyDropY: 0,
          timeSec: nowMs * 0.001,
          splatProgress,
          stretchPullPx: st.displayedPullPx,
          stretchLeanPx: st.displayedLeanPx,
          dripProgress,
        });
        applyGeometryToDom(frame, 1);
      }

      if (needsFullRate) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        idleTimerId = window.setTimeout(() => {
          if (!cancelled) {
            rafId = window.requestAnimationFrame(tick);
          }
        }, IDLE_BREATH_STEP_MS);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (idleTimerId !== null) window.clearTimeout(idleTimerId);
    };
  }, [
    baselineGeometry,
    compactOffsetX,
    isActiveWindow,
    isRetracting,
    islandPhase,
    isTopAttached,
    prefersReducedMotion,
    viewH,
    viewW,
  ]);

  const showSuccess = state === "SUCCESS";
  const showEyes = !showSuccess;

  const tx =
    state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetX)) : 0;
  const ty =
    state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetY)) : 0;

  let eyeTransform = "scale(1, 1)";
  if (!showEyes) {
    eyeTransform = "scale(0.6, 0.6)";
  } else if (state === "DRAG") {
    eyeTransform = "scale(1.12, 0.72)";
  } else if (isBlinking && state === "IDLE") {
    eyeTransform = "scale(1.04, 0.12)";
  }

  return (
    <svg
      viewBox={`0 0 ${viewW} ${viewH}`}
      style={{ width: `${viewW}px`, height: `${viewH}px` }}
      className="block overflow-hidden select-none pointer-events-none"
      aria-hidden="true"
    >
      {/* #0B0B0F symbiote body with 6 uneven gripping tendrils & evenodd membrane fenestrations */}
      <path
        ref={bodyPathRef}
        d={baselineGeometry.bodyPath}
        fill="#0B0B0F"
        fillRule="evenodd"
      />

      {/* Thin 0.40 white rim along concave webbing arches, lower body, and 3 uneven drips */}
      <path
        ref={rimPathRef}
        d={baselineGeometry.rimPath}
        fill="none"
        stroke="rgba(255, 255, 255, 0.40)"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Subtle rim around stretched membrane fenestration holes */}
      <path
        ref={fenestrationRimPathRef}
        d={baselineGeometry.fenestrationRimPath}
        fill="none"
        stroke="rgba(255, 255, 255, 0.28)"
        strokeWidth="0.95"
      />

      {/* Sharp wet specular streaks */}
      <path
        ref={streaksPathRef}
        d={baselineGeometry.streaksPath}
        fill="rgba(255, 255, 255, 0.24)"
      />

      {/* Compact face anchor (Sanim's minimalist white dot eyes & SUCCESS checkmark) */}
      <g
        ref={faceAnchorRef}
        transform={`translate(${baselineGeometry.headX.toFixed(2)}, ${baselineGeometry.headY.toFixed(2)})`}
        style={{ opacity: islandPhase === "expanded" ? 0 : 1 }}
      >
        <g
          className="sanim-mascot-eye-track"
          style={{
            transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`,
          }}
        >
          <g
            className="sanim-slime-eyes-morph"
            style={{
              opacity: showEyes ? 1 : 0,
              transform: eyeTransform,
            }}
          >
            <circle cx="-7.5" cy="0" r="3.2" fill="#FFFFFF" />
            <circle cx="7.5" cy="0" r="3.2" fill="#FFFFFF" />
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
  );
};
