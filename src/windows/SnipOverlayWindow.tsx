import React, { useEffect, useRef, useState } from "react";
import { getCopy } from "../lib/i18n";
import {
  cancelRegionSnip,
  completeRegionSnip,
  getAppState,
  getFrozenSnipFrame,
} from "../lib/tauri";
import { applyThemeToDocument } from "../lib/theme";
import type { FrozenFramePayload, Language } from "../types/sanim";

interface DragBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

export const SnipOverlayWindow: React.FC = () => {
  const [frame, setFrame] = useState<FrozenFramePayload | null>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [dragBox, setDragBox] = useState<DragBox | null>(null);
  const [isFlashing, setIsFlashing] = useState(false);
  const committingRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    getAppState()
      .then((state) => {
        if (!mounted) return;
        applyThemeToDocument(state.theme);
        setLanguage(state.language);
      })
      .catch(() => {});

    getFrozenSnipFrame()
      .then((payload) => {
        if (mounted) setFrame(payload);
      })
      .catch(() => {
        void cancelRegionSnip();
      });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !committingRef.current) {
        e.preventDefault();
        void cancelRegionSnip();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      mounted = false;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || committingRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragBox({
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragBox || committingRef.current) return;
    setDragBox((prev) =>
      prev
        ? {
            ...prev,
            currentX: e.clientX,
            currentY: e.clientY,
          }
        : null
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragBox || committingRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const cssX = Math.min(dragBox.startX, e.clientX);
    const cssY = Math.min(dragBox.startY, e.clientY);
    const cssWidth = Math.abs(e.clientX - dragBox.startX);
    const cssHeight = Math.abs(e.clientY - dragBox.startY);

    if (cssWidth < 4 || cssHeight < 4) {
      setDragBox(null);
      return;
    }

    committingRef.current = true;
    setIsFlashing(true);

    window.setTimeout(() => {
      void completeRegionSnip({
        cssX,
        cssY,
        cssWidth,
        cssHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
    }, 120);
  };

  const rect = dragBox
    ? {
        x: Math.min(dragBox.startX, dragBox.currentX),
        y: Math.min(dragBox.startY, dragBox.currentY),
        w: Math.abs(dragBox.currentX - dragBox.startX),
        h: Math.abs(dragBox.currentY - dragBox.startY),
      }
    : null;

  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 1;
  const scaleX =
    frame && viewportW > 0
      ? frame.physWidth / viewportW
      : window.devicePixelRatio || 1;
  const scaleY =
    frame && viewportH > 0
      ? frame.physHeight / viewportH
      : window.devicePixelRatio || 1;

  const physBadgeW = rect ? Math.max(1, Math.round(rect.w * scaleX)) : 0;
  const physBadgeH = rect ? Math.max(1, Math.round(rect.h * scaleY)) : 0;
  const copy = getCopy(language);

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!committingRef.current) {
          void cancelRegionSnip();
        }
      }}
      className="relative w-screen h-screen overflow-hidden cursor-crosshair select-none bg-black"
    >
      {frame && (
        <img
          src={frame.pngDataUrl}
          alt=""
          draggable={false}
          className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        />
      )}

      {!rect && (
        <div className="absolute inset-0 bg-black/45 pointer-events-none" />
      )}

      {rect && (
        <div
          className="pointer-events-none fixed"
          style={{
            left: 0,
            top: 0,
            width: `${rect.w}px`,
            height: `${rect.h}px`,
            transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
            border: "2px solid var(--sanim-accent)",
            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.48)",
          }}
        >
          <div
            className="absolute left-0 px-2.5 py-1 rounded-lg text-[13px] font-semibold whitespace-nowrap shadow-md"
            style={{
              top: rect.y > 38 ? "-32px" : "8px",
              left: rect.y > 38 ? "0px" : "8px",
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
            }}
          >
            {physBadgeW} × {physBadgeH}
          </div>
        </div>
      )}

      {!rect && !isFlashing && (
        <div className="pointer-events-none fixed inset-x-0 top-7 flex justify-center">
          <div className="px-4 py-2 rounded-full bg-slate-950/90 text-[14px] font-medium text-slate-100 shadow-xl">
            {copy.snipInstruction}
          </div>
        </div>
      )}

      <div
        aria-hidden="true"
        className={`sanim-snip-flash ${
          isFlashing ? "is-flashing" : ""
        } fixed inset-0 bg-white`}
      />
    </div>
  );
};
