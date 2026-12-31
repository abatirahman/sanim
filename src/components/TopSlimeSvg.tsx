import React, { useLayoutEffect, useMemo, useRef } from "react";
import slimeCompactUrl from "../assets/slime-compact.png";
import {
  COMPACT_WINDOW_HEIGHT,
  COMPACT_WINDOW_WIDTH,
  computePanelGeometry,
  easeOutCubic,
  EXPANDED_WINDOW_HEIGHT,
  EXPANDED_WINDOW_WIDTH,
  ISLAND_MORPH_DURATION_MS,
} from "../lib/slimePath";
import type { MascotState } from "../types/sanim";

export type IslandVisualPhase =
  | "compact"
  | "expanding"
  | "expanded"
  | "collapsing";

interface TopSlimeSvgProps {
  state: MascotState;
  eyeOffsetX: number;
  eyeOffsetY: number;
  islandPhase: IslandVisualPhase;
  compactOffsetX: number;
  prefersReducedMotion: boolean;
  onExpandComplete?: () => void;
  onCollapseComplete?: () => void;
  onContentOpacitySample?: (opacity: number) => void;
}

/**
 * Compact: the static slime image. Expanded: a plain near-black panel (one SVG path) flush to the
 * top with soft concave joins and rounded bottom corners. The only animation is a short one-shot
 * expand / collapse morph; nothing loops and nothing runs while at rest.
 */
export const TopSlimeSvg: React.FC<TopSlimeSvgProps> = ({
  state,
  eyeOffsetX,
  eyeOffsetY,
  islandPhase,
  compactOffsetX,
  prefersReducedMotion,
  onExpandComplete,
  onCollapseComplete,
  onContentOpacitySample,
}) => {
  const bodyRef = useRef<SVGPathElement | null>(null);
  const imageRef = useRef<SVGImageElement | null>(null);
  const faceRef = useRef<SVGGElement | null>(null);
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

  const large = islandPhase !== "compact";
  const viewW = large ? EXPANDED_WINDOW_WIDTH : COMPACT_WINDOW_WIDTH;
  const viewH = large ? EXPANDED_WINDOW_HEIGHT : COMPACT_WINDOW_HEIGHT;

  const restMorph = islandPhase === "compact" || islandPhase === "expanding" ? 0 : 1;
  const rest = useMemo(
    () =>
      computePanelGeometry({ canvasWidth: viewW, morph: restMorph, compactOffsetX }),
    [compactOffsetX, restMorph, viewW]
  );
  const IMG_W = COMPACT_WINDOW_WIDTH;
  const IMG_H = (IMG_W * 116) / 292;

  const paint = (morph: number) => {
    const g = computePanelGeometry({ canvasWidth: viewW, morph, compactOffsetX });
    const imgOpacity = Math.max(0, 1 - morph * 4);
    if (bodyRef.current) {
      bodyRef.current.setAttribute("d", g.path);
      bodyRef.current.style.opacity = Math.min(1, morph * 4).toFixed(3);
    }
    if (imageRef.current) {
      imageRef.current.setAttribute("x", (g.cx - IMG_W / 2).toFixed(2));
      imageRef.current.style.opacity = imgOpacity.toFixed(3);
    }
    if (faceRef.current) {
      faceRef.current.setAttribute("transform", `translate(${g.cx.toFixed(2)}, 39.5)`);
      faceRef.current.style.opacity = imgOpacity.toFixed(3);
    }
  };

  useLayoutEffect(() => {
    if (islandPhase !== "expanding" && islandPhase !== "collapsing") return;
    const expanding = islandPhase === "expanding";
    const finish = () => {
      callbacksRef.current.onContentOpacitySample?.(expanding ? 1 : 0);
      if (expanding) callbacksRef.current.onExpandComplete?.();
      else callbacksRef.current.onCollapseComplete?.();
    };

    if (prefersReducedMotion) {
      finish();
      return;
    }

    let rafId: number | null = null;
    let cancelled = false;
    const start = performance.now();
    paint(expanding ? 0 : 1);

    const tick = (now: number) => {
      if (cancelled) return;
      const p = Math.min(1, (now - start) / ISLAND_MORPH_DURATION_MS);
      paint(expanding ? easeOutCubic(p) : 1 - easeOutCubic(p));
      const content = expanding
        ? Math.max(0, Math.min(1, (p - 0.5) * 2))
        : 1 - Math.max(0, Math.min(1, p * 3));
      callbacksRef.current.onContentOpacitySample?.(content);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        finish();
      }
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [islandPhase, prefersReducedMotion]);

  const showSuccess = state === "SUCCESS";
  const tx = state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetX)) : 0;
  const ty = state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetY)) : 0;
  const eyeScale = state === "DRAG" ? "scale(1.12, 0.72)" : "scale(1, 1)";
  const compactShown = islandPhase === "compact";

  return (
    <svg
      viewBox={`0 0 ${viewW} ${viewH}`}
      style={{ width: `${viewW}px`, height: `${viewH}px` }}
      className="block overflow-hidden select-none pointer-events-none"
      aria-hidden="true"
    >
      <path
        ref={bodyRef}
        d={rest.path}
        fill="#0B0B0F"
        style={{ opacity: compactShown ? 0 : 1 }}
      />
      <image
        ref={imageRef}
        href={slimeCompactUrl}
        x={rest.cx - IMG_W / 2}
        y={0}
        width={IMG_W}
        height={IMG_H}
        preserveAspectRatio="xMidYMin meet"
        style={{ opacity: compactShown ? 1 : 0 }}
      />
      <g
        ref={faceRef}
        transform={`translate(${rest.cx.toFixed(2)}, 39.5)`}
        style={{ opacity: compactShown ? 1 : 0 }}
      >
        <g style={{ transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)` }}>
          <g
            className="sanim-slime-eyes-morph"
            style={{ opacity: showSuccess ? 0 : 1, transform: eyeScale }}
          >
            <circle cx="-13.5" cy="0" r="4.6" fill="#FFFFFF" />
            <circle cx="13.5" cy="0" r="4.6" fill="#FFFFFF" />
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
