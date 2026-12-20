import React from "react";
import type { MascotState } from "../types/sanim";

interface MascotSvgProps {
  state: MascotState;
  isBlinking: boolean;
  eyeOffsetX: number;
  eyeOffsetY: number;
}

export function resolveMascotState(params: {
  isDragging: boolean;
  isSuccess: boolean;
  isOpen: boolean;
  isHovered: boolean;
}): MascotState {
  if (params.isDragging) return "DRAG";
  if (params.isSuccess) return "SUCCESS";
  if (params.isOpen) return "OPEN";
  if (params.isHovered) return "HOVER";
  return "IDLE";
}

export const MascotSvg: React.FC<MascotSvgProps> = ({
  state,
  isBlinking,
  eyeOffsetX,
  eyeOffsetY,
}) => {
  const showEyes = state === "IDLE" || state === "HOVER" || state === "DRAG";
  const showClose = state === "OPEN";
  const showSuccess = state === "SUCCESS";

  // Clamp subtle eye tracking strictly to [-2.5, +2.5] px during HOVER
  const tx =
    state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetX)) : 0;
  const ty =
    state === "HOVER" ? Math.max(-2.5, Math.min(2.5, eyeOffsetY)) : 0;

  let eyeTransform = "scale(1, 1)";
  if (!showEyes) {
    eyeTransform = "scale(0.6, 0.6)";
  } else if (state === "DRAG") {
    // Focused determined eyes during active drag
    eyeTransform = "scale(1.12, 0.72)";
  } else if (isBlinking && state === "IDLE") {
    // 140ms natural blink via scaleY
    eyeTransform = "scale(1.04, 0.12)";
  }

  return (
    <svg
      viewBox="0 0 56 56"
      className="relative w-full h-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="sanimBodyGrad"
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
        >
          <stop offset="0%" stopColor="var(--sanim-accent)" />
          <stop offset="100%" stopColor="var(--sanim-accent-shade)" />
        </linearGradient>
      </defs>

      {/* Squircle body using user's accent color */}
      <rect
        x="2"
        y="2"
        width="52"
        height="52"
        rx="18"
        ry="18"
        fill="url(#sanimBodyGrad)"
        stroke="rgba(255, 255, 255, 0.24)"
        strokeWidth="1.25"
      />

      {/* Minimalist dot eyes: IDLE blink, HOVER ±2.5px tracking, DRAG focus */}
      <g
        className="sanim-mascot-eye-track"
        style={{
          transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px)`,
        }}
      >
        <g
          className="sanim-mascot-eyes-morph"
          style={{
            opacity: showEyes ? 1 : 0,
            transform: eyeTransform,
          }}
        >
          <circle cx="20.5" cy="27" r="3.2" fill="var(--sanim-accent-fg)" />
          <circle cx="35.5" cy="27" r="3.2" fill="var(--sanim-accent-fg)" />
        </g>
      </g>

      {/* OPEN state: smooth morph/crossfade into clean close (×) icon */}
      <g
        className="sanim-mascot-close-morph"
        style={{
          opacity: showClose ? 1 : 0,
          transform: showClose
            ? "scale(1) rotate(0deg)"
            : "scale(0.58) rotate(-35deg)",
        }}
        stroke="var(--sanim-accent-fg)"
        strokeWidth="2.6"
        strokeLinecap="round"
      >
        <line x1="22" y1="22" x2="34" y2="34" />
        <line x1="34" y1="22" x2="22" y2="34" />
      </g>

      {/* SUCCESS state: 900ms spring-pop checkmark (✓) */}
      <g
        className="sanim-mascot-check-pop"
        style={{
          opacity: showSuccess ? 1 : 0,
          transform: showSuccess ? "scale(1)" : "scale(0.35)",
        }}
        fill="none"
        stroke="var(--sanim-accent-fg)"
        strokeWidth="2.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="19.5 28.5 25.5 34.5 37 22.5" />
      </g>
    </svg>
  );
};
