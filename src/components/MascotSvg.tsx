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
      {/* Always near-black (#0B0B0F) body with 0.40 white rim for >= 3.66:1 contrast on pure black */}
      <rect
        x="2"
        y="2"
        width="52"
        height="52"
        rx="18"
        ry="18"
        fill="#0B0B0F"
        stroke="rgba(255, 255, 255, 0.40)"
        strokeWidth="1.35"
      />

      {/* Subtle wet specular streak */}
      <path
        fill="rgba(255, 255, 255, 0.22)"
        d="M 10.8 15.2 C 12.6 10.2, 17.6 8.0, 23.6 8.5 C 23.1 10.2, 18.2 10.4, 14.8 13.0 C 12.8 14.5, 11.4 16.2, 10.8 15.2 Z"
      />

      {/* Minimalist white dot eyes: IDLE blink, HOVER ±2.5px tracking, DRAG focus */}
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
          <circle cx="20.5" cy="27" r="3.2" fill="#FFFFFF" />
          <circle cx="35.5" cy="27" r="3.2" fill="#FFFFFF" />
        </g>
      </g>

      {/* OPEN state: smooth morph/crossfade into clean white close (×) icon */}
      <g
        className="sanim-mascot-close-morph"
        style={{
          opacity: showClose ? 1 : 0,
          transform: showClose
            ? "scale(1) rotate(0deg)"
            : "scale(0.58) rotate(-35deg)",
        }}
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
      >
        <line x1="22" y1="22" x2="34" y2="34" />
        <line x1="34" y1="22" x2="22" y2="34" />
      </g>

      {/* SUCCESS state: 900ms spring-pop white checkmark (✓) */}
      <g
        className="sanim-mascot-check-pop"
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
        <polyline points="19.5 28.5 25.5 34.5 37 22.5" />
      </g>
    </svg>
  );
};
