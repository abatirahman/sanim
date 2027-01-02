# Sanim Top Slime Implementation Plan

**Goal:** The mascot always hangs from the top edge and only slides left and right.

**Architecture:** One static image (`src/assets/slime-art.png`, 720x147, transparent, already cleaned) shown at 360x74 logical px, with the existing white eyes on top. Rust locks the window's y to the work area top. Work on `spike/webgl-slime`.

## Global constraints
- Windows and Linux X11/XWayland. Native Wayland cannot position windows: keep the normal draggable mascot there, with no errors.
- No detach, no drag down, no side snap, no WebGL, no looping animation.
- Do not redraw or regenerate the image.
- Local commit after each task. No push. Mark Windows unverified.
- First commit the current work as a backup, without temporary files.

## Review focus
- Drag past a screen edge: the window stays fully on that monitor.
- Move to another monitor: y follows that monitor's work area top.
- Saved x is off screen after a resolution change: clamp it.
- Panel opened near a corner: it stays fully on screen.
- Small press movement (5 px or less): counts as a click, not a drag.

## Task 1: Horizontal-only position (`src-tauri/src/windows.rs`)
- [ ] Write failing tests for `clamp_top_position(x: i32, win_w: i32, area_x: i32, area_y: i32, area_w: i32) -> (i32, i32)`: y is always `area_y`; x stays within `area_x..=area_x + area_w - win_w`.
- [ ] Implement it and use it for drag, startup restore, and tray reset (top center).
- [ ] Remove detach, tendril, hysteresis, and side-snap code and their tests.
- [ ] `cargo test` passes. Commit.

## Task 2: Mascot image (`src/windows/BubbleWindow.tsx`, `src/styles/index.css`)
- [ ] Show `slime-art.png` flush with the window top, eyes centered in the calm middle area. Keep blink, hover slits, and the success checkmark.
- [ ] Resize the window to 360x74 logical px. Build the X11 click-through shape from the image alpha.
- [ ] Delete unused slime code and old slime PNGs. Hide the bubble size setting where the slime is used.
- [ ] `npm run build` passes. Commit.

## Task 3: Panel
- [ ] Click opens the existing expanded panel with real content: flat near-black, flush to the top, rounded bottom corners, centered on the mascot, clamped to the screen. Max 640x340, body scrolls.
- [ ] Add a test for placement near both corners. Close returns the mascot to the same x.
- [ ] All tests pass. Commit, then launch the app for manual testing.
