import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import slimeCompactUrl from "../assets/slime-compact.png";
import slimeExpanded340Url from "../assets/slime-expanded-340.png";
import slimeExpanded235Url from "../assets/slime-expanded-235.png";

const CW = 292;
const CH = 116;
const EW = 648;
const MAX_EH = 340;
const MIN_EH = 216;
const SHELL_TOP = 36;
const SHELL_BOT = 28;
const SHELL_LEFT = 48;
const SHELL_RIGHT = 600;
const TRANSITION_MS = 260;

interface InputShapeAudit {
  shapeKey: string;
  windowW: number;
  windowH: number;
  rectCount: number;
  clickableAreaPx2: number;
  clickThroughAreaPx2: number;
  clickThroughPct: number;
  appliedX11InputShape: boolean;
}

const CSS_RULES = `
@keyframes sanim-drip-drop {
  0%   { opacity: 0; transform: translateY(0px) scaleX(1.05) scaleY(0.55); }
  22%  { opacity: 1; transform: translateY(4px) scaleX(0.92) scaleY(1.35); }
  48%  { opacity: 1; transform: translateY(10px) scaleX(0.76) scaleY(1.65); }
  62%  { opacity: 1; transform: translateY(15px) scaleX(1.0) scaleY(0.95); }
  92%  { opacity: 0.9; transform: translateY(29px) scaleX(0.88) scaleY(1.1); }
  100% { opacity: 0; transform: translateY(33px) scaleX(0.6) scaleY(0.7); }
}
.sanim-drip-active {
  animation: sanim-drip-drop 1150ms cubic-bezier(0.32, 0.04, 0.72, 0.96) 1 forwards;
}
`;

export const WebglSpikeWindow: React.FC = () => {
  const [phase, setPhase] = useState<"compact" | "expanding" | "expanded" | "collapsing">("compact");
  const [activeTab, setActiveTab] = useState<"notes" | "snip" | "pom">("notes");
  const [shotOpen, setShotOpen] = useState(false);
  const [expH, setExpH] = useState<number>(MAX_EH);
  const [hovered, setHovered] = useState(false);
  const [blinkL, setBlinkL] = useState(false);
  const [blinkR, setBlinkR] = useState(false);
  const [dripRunId, setDripRunId] = useState(0);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const expHRef = useRef(expH);
  expHRef.current = expH;

  const resizeOsWindow = (w: number, h: number) => {
    void invoke("spike_resize_top_window", { width: Math.round(w), height: Math.round(h) });
  };

  const applyInputShape = (key: "compact" | "expanded340" | "expanded235") => {
    return invoke<InputShapeAudit>("spike_set_input_shape", { shapeKey: key });
  };

  const measureDesiredHeight = (): number => {
    const shell = shellRef.current;
    if (!shell) return MAX_EH;
    const chromeEl = shell.querySelector(".spike-chrome") as HTMLElement | null;
    const paneEl = shell.querySelector(".spike-ws") as HTMLElement | null;
    const chromeH = chromeEl ? chromeEl.offsetHeight : 42;
    let paneH = activeTab === "notes" ? 210 : 110;
    if (paneEl) {
      const cols = Array.from(paneEl.querySelectorAll(".spike-col")) as HTMLElement[];
      if (cols.length > 0) {
        paneH = Math.max(
          ...cols.map((col) => {
            let sum = 0;
            Array.from(col.children).forEach((el, idx) => {
              sum += (el as HTMLElement).offsetHeight + (idx > 0 ? 8 : 0);
            });
            return sum + 6;
          }),
          100
        );
      }
    }
    const raw = Math.ceil(SHELL_TOP + chromeH + 10 + paneH + SHELL_BOT);
    if (raw >= 290) return MAX_EH;
    if (raw <= 255) return 235;
    return Math.max(MIN_EH, Math.min(MAX_EH, raw));
  };

  const expand = () => {
    if (phaseRef.current !== "compact") return;
    const desiredH = activeTab === "snip" ? 235 : MAX_EH;
    setExpH(desiredH);
    resizeOsWindow(EW, desiredH);
    const shapeKey = desiredH <= 245 ? "expanded235" : "expanded340";
    void applyInputShape(shapeKey);

    let done = false;
    const begin = () => {
      if (done) return;
      done = true;
      window.removeEventListener("resize", onResize);
      setPhase("expanding");
      window.setTimeout(() => {
        setPhase("expanded");
        setDripRunId((n) => n + 1);
      }, TRANSITION_MS);
    };
    const onResize = () => {
      if (window.innerWidth >= 500) begin();
    };
    if (window.innerWidth >= 500) {
      begin();
    } else {
      window.addEventListener("resize", onResize);
      window.setTimeout(begin, 80);
    }
  };

  const collapse = () => {
    if (phaseRef.current !== "expanded") return;
    setPhase("collapsing");
    window.setTimeout(() => {
      setPhase("compact");
      resizeOsWindow(CW, CH);
      void applyInputShape("compact");
    }, TRANSITION_MS);
  };

  useEffect(() => {
    if (phaseRef.current !== "expanded") return;
    const h = measureDesiredHeight();
    if (h !== expHRef.current) {
      setExpH(h);
      resizeOsWindow(EW, h);
      void applyInputShape(h <= 245 ? "expanded235" : "expanded340");
    }
  }, [activeTab, shotOpen]);

  // Lightweight out-of-sync blink timers only while hovered or autotest isn't idle-paused
  const idlePausedRef = useRef(false);
  useEffect(() => {
    let tL: number | null = null;
    let tR: number | null = null;
    let cancelled = false;
    const scheduleBlink = (side: "L" | "R", delay: number) => {
      const id = window.setTimeout(() => {
        if (cancelled || idlePausedRef.current || phaseRef.current !== "compact") return;
        const setter = side === "L" ? setBlinkL : setBlinkR;
        setter(true);
        window.setTimeout(() => {
          if (!cancelled) setter(false);
          if (!cancelled && !idlePausedRef.current) {
            scheduleBlink(side, side === "L" ? 3100 : 4200);
          }
        }, 125);
      }, delay);
      if (side === "L") tL = id;
      else tR = id;
    };
    if (hovered && phase === "compact") {
      scheduleBlink("L", 900);
      scheduleBlink("R", 1750);
    }
    return () => {
      cancelled = true;
      if (tL !== null) clearTimeout(tL);
      if (tR !== null) clearTimeout(tR);
    };
  }, [hovered, phase]);

  // Deterministic automated KDE X11 benchmark (zero live WebGL!)
  useEffect(() => {
    const isAutotest = new URLSearchParams(window.location.search).get("autotest") === "1";
    const enableCaptures = new URLSearchParams(window.location.search).get("captures") === "1";
    if (!isAutotest) return;

    const timers: number[] = [];
    const after = (ms: number, fn: () => void) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const shapeAudits: Record<string, InputShapeAudit> = {};
    const captures: Record<string, unknown> = {};
    const expandFrameDeltas: number[] = [];
    let observeExpandRaf = false;
    let lastExpandTs = 0;

    const observeExpandTick = (ts: number) => {
      if (!observeExpandRaf) return;
      if (lastExpandTs > 0) expandFrameDeltas.push(ts - lastExpandTs);
      lastExpandTs = ts;
      window.requestAnimationFrame(observeExpandTick);
    };

    const maybeCapture = (tag: string, key: string) => {
      if (!enableCaptures) return;
      void invoke("spike_capture_desktop", { tag }).then((r) => { captures[key] = r; }).catch(() => {});
    };

    // 1. Compact active (hover slit eyes + single small drip, ~1.8s)
    after(350, () => {
      void invoke("spike_log_phase", { phase: "ACTIVE_COMPACT_START" });
      void applyInputShape("compact").then((a) => { shapeAudits.compact = a; });
      setHovered(true);
      setDripRunId((n) => n + 1);
      maybeCapture("static-01-compact-hover-drip", "compactHover");
    });

    // 2. Expand transition (292x116 -> 648x340) + passive rAF FPS measurement during 260ms expand
    after(2150, () => {
      setHovered(false);
      void invoke("spike_log_phase", { phase: "EXPAND_RESIZE_START" });
      observeExpandRaf = true;
      lastExpandTs = 0;
      window.requestAnimationFrame(observeExpandTick);
      expand();
      after(340, () => {
        observeExpandRaf = false;
        void invoke("spike_log_phase", { phase: "ACTIVE_EXPANDED_START" });
        void applyInputShape("expanded340").then((a) => { shapeAudits.expanded340 = a; });
        maybeCapture("static-02-expanded-notes-340", "expandedNotes");
      });
    });

    // 3. Switch to Quick Text -> dynamic height shrink (648x235)
    after(3550, () => {
      setActiveTab("snip");
      after(220, () => {
        void applyInputShape("expanded235").then((a) => { shapeAudits.expanded235 = a; });
        setDripRunId((n) => n + 1);
        maybeCapture("static-03-expanded-quicktext-235", "expandedSnip");
      });
    });

    // 4. Collapse back to compact
    after(4850, () => {
      void invoke("spike_log_phase", { phase: "COLLAPSE_START" });
      collapse();
      after(360, () => {
        maybeCapture("static-04-collapsed-compact", "collapsed");
      });
    });

    // 5. Full idle pause (zero timers, zero CSS animations, zero rAF) for 2.5s
    after(5600, () => {
      idlePausedRef.current = true;
      setHovered(false);
      setBlinkL(false);
      setBlinkR(false);
      setDripRunId(0);
      void invoke("spike_log_phase", { phase: "IDLE_PAUSE_START" });

      after(2500, () => {
        void invoke("spike_log_phase", { phase: "IDLE_PAUSE_END" });
        const validDts = expandFrameDeltas.filter((d) => d > 2 && d < 200).sort((a, b) => a - b);
        const avgDt = validDts.length
          ? validDts.reduce((a, b) => a + b, 0) / validDts.length
          : 16.67;

        const report = {
          mode: "static-prerendered-png-css-no-webgl",
          liveWebglRuntime: false,
          devicePixelRatio: window.devicePixelRatio,
          expandFps: {
            samples: validDts.length,
            avgFps: validDts.length ? +(1000 / avgDt).toFixed(1) : null,
            avgFrameDeltaMs: validDts.length ? +avgDt.toFixed(2) : null,
            p95FrameDeltaMs: validDts.length ? +validDts[Math.floor(validDts.length * 0.95)].toFixed(2) : null,
            maxFrameDeltaMs: validDts.length ? +validDts[validDts.length - 1].toFixed(2) : null,
          },
          inputShapeAudits: shapeAudits,
          captures,
        };
        void invoke("spike_finish_report", { reportJson: JSON.stringify(report, null, 2) });
      });
    });

    return () => {
      observeExpandRaf = false;
      timers.forEach((id) => clearTimeout(id));
    };
  }, []);

  const isCompact = phase === "compact";
  const isExpandedView = phase === "expanding" || phase === "expanded";
  const expandedBgUrl = expH <= 245 ? slimeExpanded235Url : slimeExpanded340Url;
  const W = isCompact ? CW : EW;
  const H = isCompact ? CH : expH;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "transparent",
        overflow: "hidden",
        position: "relative",
        userSelect: "none",
      }}
    >
      <style>{CSS_RULES}</style>
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={(e) => {
          if (phase === "compact" && !(e.target as HTMLElement).closest(".spike-shell")) {
            expand();
          }
        }}
        style={{
          position: "relative",
          width: `${W}px`,
          height: `${H}px`,
          cursor: phase === "compact" ? "pointer" : "default",
        }}
      >
        {/* Static pre-rendered slime body (no live WebGL shader) */}
        <img
          src={isExpandedView ? expandedBgUrl : slimeCompactUrl}
          alt=""
          draggable={false}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: `${W}px`,
            height: `${H}px`,
            display: "block",
            pointerEvents: "none",
            transformOrigin: "50% 0%",
            transform:
              phase === "expanding"
                ? "scaleY(1) scaleX(1)"
                : phase === "collapsing"
                  ? "scaleY(0.32) scaleX(0.46)"
                  : "scaleY(1) scaleX(1)",
            opacity: phase === "collapsing" ? 0.15 : 1,
            transition: `transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${TRANSITION_MS}ms ease`,
            willChange: phase === "expanding" || phase === "collapsing" ? "transform, opacity" : "auto",
          }}
        />

        {/* Small hover tendril (cheap CSS transform, compact only) */}
        {isCompact && (
          <div
            style={{
              position: "absolute",
              left: 162,
              top: 71,
              width: 16,
              height: 14,
              borderRadius: "999px",
              background: "linear-gradient(180deg, #0b0b10 0%, #050507 100%)",
              boxShadow: "inset 0 -1px 0 rgba(255,255,255,0.35)",
              pointerEvents: "none",
              opacity: hovered ? 1 : 0,
              transform: hovered ? "translate(6px, 7px) scale(1)" : "translate(0px, 0px) scale(0.5)",
              transition: "transform 160ms ease-out, opacity 140ms ease-out",
            }}
          />
        )}

        {/* Small cheap CSS drip (runs once when dripRunId > 0, zero loop when idle) */}
        {dripRunId > 0 && (
          <svg
            key={dripRunId}
            width="12"
            height="36"
            viewBox="0 0 12 36"
            className="sanim-drip-active"
            style={{
              position: "absolute",
              left: isCompact ? 170 : 440,
              top: isCompact ? 78 : H - 22,
              pointerEvents: "none",
            }}
          >
            <path
              d="M6 1 C8.5 8 10.5 14 10.5 19 C10.5 22.8 8.5 25 6 25 C3.5 25 1.5 22.8 1.5 19 C1.5 14 3.5 8 6 1 Z"
              fill="#0b0b10"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="0.7"
            />
          </svg>
        )}

        {/* Original minimalist white dot eyes (narrow into slits on hover + out-of-sync blink) */}
        {isCompact && (
          <div
            style={{
              position: "absolute",
              left: CW / 2,
              top: 43,
              pointerEvents: "none",
            }}
          >
            <span
              style={{
                position: "absolute",
                left: -15.5,
                top: 0,
                width: hovered ? 15.6 : 11.5,
                height: hovered ? 3.1 : 11.5,
                borderRadius: "999px",
                background: "#ffffff",
                transform: `translate(-50%, -50%) scaleY(${blinkL ? 0.08 : 1})`,
                transition: "width 130ms ease-out, height 130ms ease-out, transform 90ms ease-out",
              }}
            />
            <span
              style={{
                position: "absolute",
                left: 15.5,
                top: 0,
                width: hovered ? 15.6 : 11.5,
                height: hovered ? 3.1 : 11.5,
                borderRadius: "999px",
                background: "#ffffff",
                transform: `translate(-50%, -50%) scaleY(${blinkR ? 0.08 : 1})`,
                transition: "width 170ms ease-out, height 170ms ease-out, transform 90ms ease-out",
              }}
            />
          </div>
        )}

        {/* Calm expanded panel content */}
        <div
          ref={shellRef}
          className="spike-shell"
          style={{
            position: "absolute",
            left: `${SHELL_LEFT}px`,
            top: `${SHELL_TOP}px`,
            width: `${SHELL_RIGHT - SHELL_LEFT}px`,
            height: `${Math.max(120, H - SHELL_TOP - SHELL_BOT)}px`,
            padding: "2px 4px 0",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            color: "#f8fafc",
            overflow: "hidden",
            opacity: phase === "expanded" ? 1 : 0,
            pointerEvents: phase === "expanded" ? "auto" : "none",
            transition: `opacity ${Math.round(TRANSITION_MS * 0.7)}ms ease`,
          }}
        >
          <header
            className="spike-chrome"
            style={{ display: "flex", flexDirection: "column", gap: "8px", paddingBottom: "4px", flexShrink: 0 }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                <button
                  type="button"
                  onClick={collapse}
                  style={{
                    width: "28px",
                    height: "28px",
                    borderRadius: "999px",
                    border: 0,
                    background: "rgba(255,255,255,0.07)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ width: 5, height: 5, borderRadius: 99, background: "#fff" }} />
                  <span style={{ width: 5, height: 5, borderRadius: 99, background: "#fff" }} />
                </button>
                <span style={{ fontSize: 15, fontWeight: 600 }}>Sanim</span>
                <nav
                  style={{
                    display: "inline-grid",
                    gridTemplateColumns: "repeat(3, auto)",
                    gap: 3,
                    padding: 3,
                    borderRadius: 10,
                    background: "rgba(255,255,255,0.055)",
                  }}
                >
                  {(
                    [
                      ["notes", "Notes"],
                      ["snip", "Quick Text"],
                      ["pom", "Focus Timer"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      style={{
                        minHeight: 26,
                        padding: "0 11px",
                        border: 0,
                        borderRadius: 7,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        background: activeTab === id ? "#3b82f6" : "transparent",
                        color: activeTab === id ? "#ffffff" : "rgba(248,250,252,0.72)",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              </div>
              <div style={{ display: "flex", gap: 5 }}>
                <button
                  type="button"
                  onClick={() => setShotOpen((o) => !o)}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    border: 0,
                    background: shotOpen ? "#3b82f6" : "rgba(255,255,255,0.055)",
                    color: "#fff",
                    cursor: "pointer",
                  }}
                >
                  📷
                </button>
                <button
                  type="button"
                  onClick={collapse}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    border: 0,
                    background: "rgba(255,255,255,0.08)",
                    color: "#fff",
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
            {shotOpen && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShotOpen(false)}
                  style={{
                    minHeight: 30,
                    border: 0,
                    borderRadius: 9,
                    background: "rgba(255,255,255,0.11)",
                    color: "#f8fafc",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Full screen
                </button>
                <button
                  type="button"
                  onClick={() => setShotOpen(false)}
                  style={{
                    minHeight: 30,
                    border: 0,
                    borderRadius: 9,
                    background: "rgba(255,255,255,0.11)",
                    color: "#f8fafc",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Select area
                </button>
              </div>
            )}
          </header>

          {activeTab === "notes" && (
            <div
              className="spike-ws"
              style={{
                flex: "1 1 auto",
                minHeight: 0,
                display: "grid",
                gridTemplateColumns: "1.12fr 1fr",
                gap: 10,
                overflow: "hidden",
              }}
            >
              <div className="spike-col" style={{ overflowY: "auto", paddingBottom: 20, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: "rgba(248,250,252,0.72)", marginBottom: 6 }}>Quick Notes</div>
                  <div style={{ fontSize: 13, lineHeight: 1.48 }}>
                    Static pre-rendered PNG slime on KDE X11. Zero live WebGL shader, X11 click-through input shape, cheap CSS expand & drip.
                  </div>
                </div>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: "rgba(248,250,252,0.72)", marginBottom: 4 }}>Local Storage</div>
                  <div style={{ fontSize: 12, color: "rgba(248,250,252,0.7)" }}>100% offline · zero telemetry · calm reading plateau.</div>
                </div>
              </div>
              <div className="spike-col" style={{ overflowY: "auto", paddingBottom: 20, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: "rgba(248,250,252,0.72)" }}>Checklist</div>
                  <div style={{ padding: "6px 9px", borderRadius: 8, background: "rgba(255,255,255,0.1)", fontSize: 12.5 }}>✓ Static transparent PNGs</div>
                  <div style={{ padding: "6px 9px", borderRadius: 8, background: "rgba(255,255,255,0.1)", fontSize: 12.5 }}>✓ X11 input_shape click-through</div>
                  <div style={{ padding: "6px 9px", borderRadius: 8, background: "rgba(255,255,255,0.1)", fontSize: 12.5 }}>✓ Height ≤ 340 logical px</div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "snip" && (
            <div
              className="spike-ws"
              style={{
                flex: "1 1 auto",
                minHeight: 0,
                display: "grid",
                gridTemplateColumns: "1.12fr 1fr",
                gap: 10,
                overflow: "hidden",
              }}
            >
              <div className="spike-col" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>Standup template</div>
                  <div style={{ fontSize: 12, color: "rgba(248,250,252,0.7)", marginTop: 4 }}>Dynamic height shrinks to 235 px with zero empty space.</div>
                </div>
              </div>
              <div className="spike-col" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px" }}>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: "rgba(248,250,252,0.72)", marginBottom: 6 }}>My Shortcuts</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, fontSize: 11, textAlign: "center" }}>
                    <div style={{ padding: 6, borderRadius: 8, background: "rgba(255,255,255,0.1)" }}>📂 Files</div>
                    <div style={{ padding: 6, borderRadius: 8, background: "rgba(255,255,255,0.1)" }}>🛠️ Term</div>
                    <div style={{ padding: 6, borderRadius: 8, background: "rgba(255,255,255,0.1)" }}>📝 Docs</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "pom" && (
            <div
              className="spike-ws"
              style={{
                flex: "1 1 auto",
                minHeight: 0,
                display: "grid",
                gridTemplateColumns: "1.12fr 1fr",
                gap: 10,
                overflow: "hidden",
              }}
            >
              <div className="spike-col" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "12px", textAlign: "center" }}>
                  <div style={{ fontSize: 34, fontWeight: 700 }}>25:00</div>
                </div>
              </div>
              <div className="spike-col" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ borderRadius: 12, background: "rgba(255,255,255,0.055)", padding: "10px 12px", fontSize: 12 }}>Focus 25m / Break 5m</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
