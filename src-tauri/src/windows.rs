use crate::storage::StateStore;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, WebviewWindow};

pub const BUBBLE_WINDOW_LABEL: &str = "bubble_window";
pub const PANEL_WINDOW_LABEL: &str = "panel_window";
pub const SNIP_OVERLAY_WINDOW_LABEL: &str = "snip_overlay_window";

pub const PANEL_DEFAULT_WIDTH_LOGICAL: f64 = 360.0;
pub const PANEL_DEFAULT_HEIGHT_LOGICAL: f64 = 600.0;

const SNAP_THRESHOLD_LOGICAL_PX: f64 = 48.0;
const SNAP_DURATION_MS: u64 = 140;
const SNAP_FRAME_MS: u64 = 8;
const EDGE_MARGIN_LOGICAL_PX: f64 = 4.0;
const PANEL_GAP_LOGICAL_PX: f64 = 10.0;
const MONITOR_PAD_LOGICAL_PX: f64 = 12.0;
const TASKBAR_BOTTOM_PAD_LOGICAL_PX: f64 = 48.0;
const DEFAULT_RIGHT_OFFSET_LOGICAL_PX: f64 = 24.0;
const DEFAULT_BOTTOM_OFFSET_LOGICAL_PX: f64 = 76.0;
const CLOSE_FALLBACK_TIMEOUT_MS: u64 = 150;
const BLUR_CLICK_GRACE_MS: u64 = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RectI32 {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl RectI32 {
    pub fn contains_point(&self, px: i32, py: i32) -> bool {
        px >= self.x && px < self.x + self.width && py >= self.y && py < self.y + self.height
    }

    pub fn distance_sq_to_point(&self, px: i32, py: i32) -> i64 {
        let clamped_x = px.clamp(self.x, (self.x + self.width - 1).max(self.x));
        let clamped_y = py.clamp(self.y, (self.y + self.height - 1).max(self.y));
        let dx = (px - clamped_x) as i64;
        let dy = (py - clamped_y) as i64;
        dx * dx + dy * dy
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PanelOrigin {
    #[serde(rename = "bottom-right")]
    BottomRight,
    #[serde(rename = "bottom-left")]
    BottomLeft,
    #[serde(rename = "top-right")]
    TopRight,
    #[serde(rename = "top-left")]
    TopLeft,
}

impl Default for PanelOrigin {
    fn default() -> Self {
        Self::BottomRight
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct PanelPlacement {
    pub x: i32,
    pub y: i32,
    pub origin: PanelOrigin,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelOpenPayload {
    pub origin: PanelOrigin,
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BubbleStatePayload {
    pub is_open: bool,
    pub is_wayland: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisibilityPayload {
    pub visible: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelShellSnapshot {
    pub is_open: bool,
    pub is_pinned: bool,
    pub origin: PanelOrigin,
    pub is_wayland: bool,
}

#[derive(Debug, Clone, Copy)]
struct DragAnchor {
    start_win_x: i32,
    start_win_y: i32,
    scale_factor: f64,
}

pub struct WindowRuntimeState {
    pub is_wayland_native: bool,
    pub is_sanim_visible: AtomicBool,
    pub is_panel_open: AtomicBool,
    pub is_panel_pinned: AtomicBool,
    pub bubble_pointer_active: AtomicBool,
    pub dialog_open: AtomicBool,
    panel_transition_lock: AtomicBool,
    close_generation: AtomicU64,
    snap_generation: AtomicU64,
    last_blur_close: Mutex<Option<Instant>>,
    drag_anchor: Mutex<Option<DragAnchor>>,
    snap_handle: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    latest_origin: Mutex<PanelOrigin>,
}

impl WindowRuntimeState {
    pub fn new(initial_pinned: bool) -> Self {
        Self {
            is_wayland_native: detect_native_wayland(),
            is_sanim_visible: AtomicBool::new(true),
            is_panel_open: AtomicBool::new(false),
            is_panel_pinned: AtomicBool::new(initial_pinned),
            bubble_pointer_active: AtomicBool::new(false),
            dialog_open: AtomicBool::new(false),
            panel_transition_lock: AtomicBool::new(false),
            close_generation: AtomicU64::new(0),
            snap_generation: AtomicU64::new(0),
            last_blur_close: Mutex::new(None),
            drag_anchor: Mutex::new(None),
            snap_handle: Mutex::new(None),
            latest_origin: Mutex::new(PanelOrigin::BottomRight),
        }
    }

    fn mark_blur_close(&self) {
        if let Ok(mut guard) = self.last_blur_close.lock() {
            *guard = Some(Instant::now());
        }
    }

    pub fn was_closed_by_blur_recently(&self) -> bool {
        self.last_blur_close
            .lock()
            .ok()
            .and_then(|g| *g)
            .map(|t| t.elapsed() < Duration::from_millis(BLUR_CLICK_GRACE_MS))
            .unwrap_or(false)
    }

    pub fn cancel_active_snap(&self) -> u64 {
        let next_gen = self.snap_generation.fetch_add(1, Ordering::AcqRel) + 1;
        if let Ok(mut guard) = self.snap_handle.lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
        next_gen
    }

    fn store_snap_handle(&self, handle: tauri::async_runtime::JoinHandle<()>) {
        if let Ok(mut guard) = self.snap_handle.lock() {
            if let Some(prev) = guard.replace(handle) {
                prev.abort();
            }
        }
    }
}

struct TransitionLockGuard<'a>(&'a AtomicBool);

impl<'a> TransitionLockGuard<'a> {
    fn try_acquire(flag: &'a AtomicBool) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self(flag))
    }
}

impl Drop for TransitionLockGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Detects whether Linux is running on the native Wayland GDK backend (where
/// global window coordinate positioning `gtk_window_move` is restricted by protocol).
pub fn detect_native_wayland() -> bool {
    #[cfg(target_os = "linux")]
    {
        let gdk_backend = std::env::var("GDK_BACKEND").unwrap_or_default().to_lowercase();
        if gdk_backend.contains("x11") {
            return false;
        }
        let session_type = std::env::var("XDG_SESSION_TYPE")
            .unwrap_or_default()
            .to_lowercase();
        let has_wayland_display = std::env::var_os("WAYLAND_DISPLAY").is_some();
        session_type == "wayland" || has_wayland_display
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

/// Ease-out cubic curve `1 - (1 - t)^3` for magnetic edge snap.
pub fn ease_out_cubic(t: f64) -> f64 {
    let clamped = t.clamp(0.0, 1.0);
    1.0 - (1.0 - clamped).powi(3)
}

/// Pure magnetic edge snap calculation:
/// If released within `48px` (logical) of the left or right monitor edge, returns
/// the target `(x, y)` coordinates clamped vertically to the monitor bounds.
pub fn compute_magnetic_snap_target(
    bubble: RectI32,
    monitor: RectI32,
    scale_factor: f64,
) -> Option<(i32, i32)> {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let threshold = (SNAP_THRESHOLD_LOGICAL_PX * scale).round() as i32;
    let margin = (EDGE_MARGIN_LOGICAL_PX * scale).round() as i32;

    let left_target = monitor.x + margin;
    let right_target = (monitor.x + monitor.width - bubble.width - margin).max(left_target);
    let min_y = monitor.y + margin;
    let max_y = (monitor.y + monitor.height - bubble.height - margin).max(min_y);
    let clamped_y = bubble.y.clamp(min_y, max_y);

    let bubble_right = bubble.x + bubble.width;
    let monitor_right = monitor.x + monitor.width;

    let snapped_x = if bubble.x <= monitor.x + threshold {
        Some(left_target)
    } else if bubble_right >= monitor_right - threshold {
        Some(right_target)
    } else {
        None
    };

    let target_x = snapped_x.unwrap_or_else(|| bubble.x.clamp(left_target, right_target));
    if snapped_x.is_some() || target_x != bubble.x || clamped_y != bubble.y {
        if target_x == bubble.x && clamped_y == bubble.y {
            None
        } else {
            Some((target_x, clamped_y))
        }
    } else {
        None
    }
}

/// Pure adjacent panel placement with strict multi-monitor viewport clamping
/// and directional `transform-origin` calculation.
pub fn compute_panel_placement(
    bubble: RectI32,
    panel_w: i32,
    panel_h: i32,
    monitor: RectI32,
    scale_factor: f64,
) -> PanelPlacement {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let gap = (PANEL_GAP_LOGICAL_PX * scale).round() as i32;
    let pad = (MONITOR_PAD_LOGICAL_PX * scale).round() as i32;
    let bottom_pad = (TASKBAR_BOTTOM_PAD_LOGICAL_PX * scale).round() as i32;

    let bx_center = bubble.x + bubble.width / 2;
    let by_center = bubble.y + bubble.height / 2;
    let mon_mid_x = monitor.x + monitor.width / 2;
    let mon_mid_y = monitor.y + monitor.height / 2;

    // Place horizontally adjacent to bubble, preferring inward toward monitor center.
    let raw_x = if bx_center >= mon_mid_x {
        let left_candidate = bubble.x - panel_w - gap;
        if left_candidate >= monitor.x + pad {
            left_candidate
        } else {
            bubble.x + bubble.width + gap
        }
    } else {
        let right_candidate = bubble.x + bubble.width + gap;
        if right_candidate + panel_w <= monitor.x + monitor.width - pad {
            right_candidate
        } else {
            bubble.x - panel_w - gap
        }
    };

    // Align vertically with bubble without overlapping monitor edges.
    let raw_y = if by_center >= mon_mid_y {
        bubble.y + bubble.height - panel_h
    } else {
        bubble.y
    };

    let min_x = monitor.x + pad;
    let max_x = (monitor.x + monitor.width - panel_w - pad).max(min_x);
    let min_y = monitor.y + pad;
    let max_y = (monitor.y + monitor.height - panel_h - bottom_pad).max(min_y);

    let x = raw_x.clamp(min_x, max_x);
    let y = raw_y.clamp(min_y, max_y);

    let px_center = x + panel_w / 2;
    let py_center = y + panel_h / 2;

    let origin = match (by_center >= py_center, bx_center >= px_center) {
        (true, true) => PanelOrigin::BottomRight,
        (true, false) => PanelOrigin::BottomLeft,
        (false, true) => PanelOrigin::TopRight,
        (false, false) => PanelOrigin::TopLeft,
    };

    PanelPlacement { x, y, origin }
}

fn monitor_to_rect(monitor: &Monitor) -> RectI32 {
    let pos = monitor.position();
    let size = monitor.size();
    RectI32 {
        x: pos.x,
        y: pos.y,
        width: size.width as i32,
        height: size.height as i32,
    }
}

fn resolve_monitor_for_point(
    app: &AppHandle,
    fallback_window: &WebviewWindow,
    px: i32,
    py: i32,
) -> Option<(RectI32, f64)> {
    if let Ok(monitors) = app.available_monitors() {
        if let Some(exact) = monitors.iter().find(|m| monitor_to_rect(m).contains_point(px, py)) {
            return Some((monitor_to_rect(exact), exact.scale_factor()));
        }
        if let Some(nearest) = monitors
            .iter()
            .min_by_key(|m| monitor_to_rect(m).distance_sq_to_point(px, py))
        {
            return Some((monitor_to_rect(nearest), nearest.scale_factor()));
        }
    }

    if let Ok(Some(current)) = fallback_window.current_monitor() {
        return Some((monitor_to_rect(&current), current.scale_factor()));
    }

    if let Ok(Some(primary)) = app.primary_monitor() {
        return Some((monitor_to_rect(&primary), primary.scale_factor()));
    }

    None
}

fn get_window_rect(win: &WebviewWindow) -> Option<(RectI32, f64)> {
    let pos = win.outer_position().ok()?;
    let size = win.outer_size().ok()?;
    let scale = win.scale_factor().unwrap_or(1.0);
    Some((
        RectI32 {
            x: pos.x,
            y: pos.y,
            width: size.width as i32,
            height: size.height as i32,
        },
        scale,
    ))
}

fn is_position_visible_on_any_monitor(
    app: &AppHandle,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> bool {
    let Ok(monitors) = app.available_monitors() else {
        return false;
    };
    if monitors.is_empty() {
        return false;
    }
    let cx = x + width / 2;
    let cy = y + height / 2;
    monitors.iter().any(|m| monitor_to_rect(m).contains_point(cx, cy))
}

/// Asserts true Always-on-Top, skip-taskbar, and all-workspaces visibility on `bubble_window`
/// without stealing keyboard focus (preventing KWin / XWayland focus-stealing prevention from
/// lowering the floating bubble behind maximized browsers or apps).
pub fn enforce_bubble_always_on_top(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_sanim_visible.load(Ordering::Acquire) {
        return;
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };

    let _ = bubble.set_always_on_top(true);
    let _ = bubble.set_visible_on_all_workspaces(true);
    let _ = bubble.set_skip_taskbar(true);

    #[cfg(target_os = "linux")]
    {
        let bubble_for_gtk = bubble.clone();
        let _ = bubble.run_on_main_thread(move || {
            use gtk::prelude::GtkWindowExt;
            if let Ok(gtk_win) = bubble_for_gtk.gtk_window() {
                gtk_win.set_keep_above(true);
                gtk_win.set_skip_taskbar_hint(true);
                gtk_win.set_skip_pager_hint(true);
                gtk_win.set_focus_on_map(false);
                gtk_win.stick();
            }
        });
    }
}

/// Asserts Always-on-Top and taskbar/pager hints on `panel_window` whenever shown or pinned,
/// keeping a pinned panel reliably above active applications on Windows and Linux (GTK/KWin).
pub fn enforce_panel_always_on_top(app: &AppHandle) {
    let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) else {
        return;
    };

    let _ = panel.set_always_on_top(true);
    let _ = panel.set_visible_on_all_workspaces(true);
    let _ = panel.set_skip_taskbar(true);

    #[cfg(target_os = "linux")]
    {
        let panel_for_gtk = panel.clone();
        let _ = panel.run_on_main_thread(move || {
            use gtk::prelude::GtkWindowExt;
            if let Ok(gtk_win) = panel_for_gtk.gtk_window() {
                gtk_win.set_keep_above(true);
                gtk_win.set_skip_taskbar_hint(true);
                gtk_win.set_skip_pager_hint(true);
                gtk_win.stick();
            }
        });
    }
}

/// Restores persisted `(x, y)` bubble position on launch, or places the bubble in
/// the primary monitor's bottom-right corner if first run or monitor was unplugged.
pub fn initialize_windows_on_startup(app: &AppHandle) {
    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };
    let runtime = app.state::<WindowRuntimeState>();
    let store = app.state::<StateStore>();

    enforce_bubble_always_on_top(app);
    enforce_panel_always_on_top(app);

    if runtime.is_wayland_native {
        return;
    }

    let persisted = store.window_state();
    let bubble_size = bubble.outer_size().ok();
    let bw = bubble_size.map(|s| s.width as i32).unwrap_or(68);
    let bh = bubble_size.map(|s| s.height as i32).unwrap_or(68);

    if let (Some(saved_x), Some(saved_y)) = (persisted.bubble_x, persisted.bubble_y) {
        if is_position_visible_on_any_monitor(app, saved_x, saved_y, bw, bh) {
            let _ = bubble.set_position(PhysicalPosition::new(saved_x, saved_y));
            enforce_bubble_always_on_top(app);
            return;
        }
    }

    let _ = reset_bubble_to_primary_default(app);
}

/// Moves `bubble_window` back to a safe bottom-right coordinate on the primary monitor.
pub fn reset_bubble_to_primary_default(app: &AppHandle) -> Result<(), String> {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.cancel_active_snap();

    let bubble = app
        .get_webview_window(BUBBLE_WINDOW_LABEL)
        .ok_or_else(|| "bubble_window not found".to_string())?;

    runtime.is_sanim_visible.store(true, Ordering::Release);
    let _ = bubble.show();
    enforce_bubble_always_on_top(app);

    if runtime.is_wayland_native {
        let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
        return Ok(());
    }

    let monitor_info = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| bubble.current_monitor().ok().flatten())
        .map(|m| (monitor_to_rect(&m), m.scale_factor()));

    if let Some((mon, scale)) = monitor_info {
        let size = bubble.outer_size().ok();
        let bw = size.map(|s| s.width as i32).unwrap_or((68.0 * scale).round() as i32);
        let bh = size.map(|s| s.height as i32).unwrap_or((68.0 * scale).round() as i32);

        let right_offset = (DEFAULT_RIGHT_OFFSET_LOGICAL_PX * scale).round() as i32;
        let bottom_offset = (DEFAULT_BOTTOM_OFFSET_LOGICAL_PX * scale).round() as i32;

        let target_x = (mon.x + mon.width - bw - right_offset).max(mon.x + 8);
        let target_y = (mon.y + mon.height - bh - bottom_offset).max(mon.y + 8);

        let _ = bubble.set_position(PhysicalPosition::new(target_x, target_y));
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_position(target_x, target_y);
    }

    enforce_bubble_always_on_top(app);
    let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
    Ok(())
}

pub fn toggle_sanim_visibility(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.cancel_active_snap();

    let currently_visible = runtime.is_sanim_visible.load(Ordering::Acquire);
    if currently_visible {
        runtime.is_sanim_visible.store(false, Ordering::Release);
        runtime.is_panel_open.store(false, Ordering::Release);
        if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
            let _ = panel.hide();
        }
        if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
            let _ = bubble.hide();
        }
        let _ = app.emit(
            "sanim://bubble-state",
            BubbleStatePayload {
                is_open: false,
                is_wayland: runtime.is_wayland_native,
            },
        );
        let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: false });
    } else {
        runtime.is_sanim_visible.store(true, Ordering::Release);
        if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
            let _ = bubble.show();
        }
        enforce_bubble_always_on_top(app);
        let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
    }
}

pub fn open_panel(app: &AppHandle) -> Result<PanelOpenPayload, String> {
    let runtime = app.state::<WindowRuntimeState>();
    let Some(_guard) = TransitionLockGuard::try_acquire(&runtime.panel_transition_lock) else {
        let origin = runtime
            .latest_origin
            .lock()
            .map(|g| *g)
            .unwrap_or_default();
        return Ok(PanelOpenPayload {
            origin,
            pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        });
    };

    // Bump close generation so any pending close fallback timer is invalidated.
    runtime.close_generation.fetch_add(1, Ordering::AcqRel);

    let bubble = app
        .get_webview_window(BUBBLE_WINDOW_LABEL)
        .ok_or_else(|| "bubble_window not found".to_string())?;
    let panel = app
        .get_webview_window(PANEL_WINDOW_LABEL)
        .ok_or_else(|| "panel_window not found".to_string())?;

    let mut chosen_origin = PanelOrigin::BottomRight;

    if !runtime.is_wayland_native {
        if let Some((bubble_rect, bubble_scale)) = get_window_rect(&bubble) {
            let panel_size = panel.outer_size().ok();
            let panel_scale = panel.scale_factor().unwrap_or(bubble_scale);
            let pw = panel_size
                .map(|s| s.width as i32)
                .unwrap_or((PANEL_DEFAULT_WIDTH_LOGICAL * panel_scale).round() as i32);
            let ph = panel_size
                .map(|s| s.height as i32)
                .unwrap_or((PANEL_DEFAULT_HEIGHT_LOGICAL * panel_scale).round() as i32);

            let bx_center = bubble_rect.x + bubble_rect.width / 2;
            let by_center = bubble_rect.y + bubble_rect.height / 2;

            if let Some((mon_rect, mon_scale)) =
                resolve_monitor_for_point(app, &bubble, bx_center, by_center)
            {
                let placement =
                    compute_panel_placement(bubble_rect, pw, ph, mon_rect, mon_scale);
                let _ = panel.set_position(PhysicalPosition::new(placement.x, placement.y));
                chosen_origin = placement.origin;
            }
        }
    }

    if let Ok(mut guard) = runtime.latest_origin.lock() {
        *guard = chosen_origin;
    }

    runtime.is_panel_open.store(true, Ordering::Release);
    let pinned = runtime.is_panel_pinned.load(Ordering::Acquire);
    let payload = PanelOpenPayload {
        origin: chosen_origin,
        pinned,
    };

    let _ = app.emit("sanim://panel-open", payload.clone());
    let _ = app.emit(
        "sanim://bubble-state",
        BubbleStatePayload {
            is_open: true,
            is_wayland: runtime.is_wayland_native,
        },
    );

    let _ = panel.show();
    enforce_panel_always_on_top(app);
    enforce_bubble_always_on_top(app);
    let _ = panel.set_focus();

    Ok(payload)
}

/// Closes the panel because it lost focus (click outside). Remembers the moment so a bubble
/// click that caused the blur is not misread as a request to re-open the panel.
pub fn close_panel_due_to_blur(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if runtime.is_panel_open.load(Ordering::Acquire) {
        runtime.mark_blur_close();
    }
    request_close_panel(app);
}

/// Initiates graceful 120ms panel exit animation with a strict 150ms Rust fallback
/// timeout so `panel_window.hide()` never stalls even if WebView animation callbacks drop.
pub fn request_close_panel(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_panel_open.swap(false, Ordering::AcqRel) {
        return;
    }

    let gen = runtime.close_generation.fetch_add(1, Ordering::AcqRel) + 1;

    let _ = app.emit("sanim://panel-closing", ());
    let _ = app.emit(
        "sanim://bubble-state",
        BubbleStatePayload {
            is_open: false,
            is_wayland: runtime.is_wayland_native,
        },
    );
    enforce_bubble_always_on_top(app);

    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(CLOSE_FALLBACK_TIMEOUT_MS)).await;
        let state = app_clone.state::<WindowRuntimeState>();
        if !state.is_panel_open.load(Ordering::Acquire)
            && state.close_generation.load(Ordering::Acquire) == gen
        {
            if let Some(panel) = app_clone.get_webview_window(PANEL_WINDOW_LABEL) {
                let _ = panel.hide();
            }
            enforce_bubble_always_on_top(&app_clone);
        }
    });
}

#[tauri::command]
pub fn get_bubble_shell_state(app: AppHandle) -> BubbleStatePayload {
    let runtime = app.state::<WindowRuntimeState>();
    BubbleStatePayload {
        is_open: runtime.is_panel_open.load(Ordering::Acquire),
        is_wayland: runtime.is_wayland_native,
    }
}

#[tauri::command]
pub fn get_panel_shell_state(app: AppHandle) -> PanelShellSnapshot {
    let runtime = app.state::<WindowRuntimeState>();
    let origin = runtime
        .latest_origin
        .lock()
        .map(|g| *g)
        .unwrap_or_default();
    PanelShellSnapshot {
        is_open: runtime.is_panel_open.load(Ordering::Acquire),
        is_pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        origin,
        is_wayland: runtime.is_wayland_native,
    }
}

#[tauri::command]
pub fn begin_bubble_pointer(app: AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(true, Ordering::Release);
    runtime.cancel_active_snap();

    if runtime.is_wayland_native {
        return;
    }

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let Ok(pos) = bubble.outer_position() {
            let scale = bubble.scale_factor().unwrap_or(1.0);
            if let Ok(mut guard) = runtime.drag_anchor.lock() {
                *guard = Some(DragAnchor {
                    start_win_x: pos.x,
                    start_win_y: pos.y,
                    scale_factor: scale,
                });
            }
        }
    }
}

#[tauri::command]
pub fn update_bubble_drag(app: AppHandle, delta_x: f64, delta_y: f64) {
    let runtime = app.state::<WindowRuntimeState>();

    // Close unpinned panel smoothly when the user starts dragging the bubble.
    if runtime.is_panel_open.load(Ordering::Acquire)
        && !runtime.is_panel_pinned.load(Ordering::Acquire)
    {
        request_close_panel(&app);
    }

    if runtime.is_wayland_native {
        return;
    }

    let anchor = runtime.drag_anchor.lock().ok().and_then(|g| *g);
    let Some(anchor) = anchor else {
        return;
    };

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        let scale = bubble.scale_factor().unwrap_or(anchor.scale_factor);
        let next_x = anchor.start_win_x + (delta_x * scale).round() as i32;
        let next_y = anchor.start_win_y + (delta_y * scale).round() as i32;
        let _ = bubble.set_position(PhysicalPosition::new(next_x, next_y));
    }
}

#[tauri::command]
pub fn start_wayland_bubble_drag(app: AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(false, Ordering::Release);

    if runtime.is_panel_open.load(Ordering::Acquire)
        && !runtime.is_panel_pinned.load(Ordering::Acquire)
    {
        request_close_panel(&app);
    }

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let Err(err) = bubble.start_dragging() {
            eprintln!("[sanim] Wayland start_dragging fallback notice: {err}");
        }
    }
}

#[tauri::command]
pub fn end_bubble_pointer(app: AppHandle, did_drag: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(false, Ordering::Release);

    if let Ok(mut guard) = runtime.drag_anchor.lock() {
        *guard = None;
    }

    if !did_drag {
        // Strict <= 5px click: toggle panel without triggering snap.
        if runtime.is_panel_open.load(Ordering::Acquire) {
            request_close_panel(&app);
        } else if runtime.was_closed_by_blur_recently() {
            // The OS moved focus to the bubble on mouse-down, so the panel's blur handler already
            // closed it before this click-up arrived. Treat the click as the "close" toggle
            // instead of immediately re-opening the panel (close-then-reopen flicker race).
        } else {
            let _ = open_panel(&app);
        }
        return;
    }

    // Drag finished (> 5px): re-assert floating z-order and evaluate Magnetic Edge Snap.
    enforce_bubble_always_on_top(&app);
    if runtime.is_wayland_native {
        return;
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };
    let Some((bubble_rect, scale)) = get_window_rect(&bubble) else {
        return;
    };

    let bx_center = bubble_rect.x + bubble_rect.width / 2;
    let by_center = bubble_rect.y + bubble_rect.height / 2;
    let Some((mon_rect, mon_scale)) =
        resolve_monitor_for_point(&app, &bubble, bx_center, by_center)
    else {
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_position(bubble_rect.x, bubble_rect.y);
        return;
    };

    let effective_scale = if mon_scale > 0.0 { mon_scale } else { scale };
    match compute_magnetic_snap_target(bubble_rect, mon_rect, effective_scale) {
        Some((target_x, target_y)) => {
            let snap_gen = runtime.cancel_active_snap();
            let start_x = bubble_rect.x;
            let start_y = bubble_rect.y;
            let app_clone = app.clone();

            let join_handle = tauri::async_runtime::spawn(async move {
                let started = Instant::now();
                let total = Duration::from_millis(SNAP_DURATION_MS);
                let mut ticker = tokio::time::interval(Duration::from_millis(SNAP_FRAME_MS));

                loop {
                    ticker.tick().await;
                    let state = app_clone.state::<WindowRuntimeState>();
                    if state.snap_generation.load(Ordering::Acquire) != snap_gen {
                        return;
                    }

                    let elapsed = started.elapsed();
                    let t = (elapsed.as_secs_f64() / total.as_secs_f64()).min(1.0);
                    let eased = ease_out_cubic(t);

                    let cur_x = start_x + ((target_x - start_x) as f64 * eased).round() as i32;
                    let cur_y = start_y + ((target_y - start_y) as f64 * eased).round() as i32;

                    if let Some(win) = app_clone.get_webview_window(BUBBLE_WINDOW_LABEL) {
                        let _ = win.set_position(PhysicalPosition::new(cur_x, cur_y));
                    }

                    if t >= 1.0 {
                        break;
                    }
                }

                let state = app_clone.state::<WindowRuntimeState>();
                if state.snap_generation.load(Ordering::Acquire) == snap_gen {
                    let store = app_clone.state::<StateStore>();
                    let _ = store.save_bubble_position(target_x, target_y);
                }
            });

            runtime.store_snap_handle(join_handle);
        }
        None => {
            let store = app.state::<StateStore>();
            let _ = store.save_bubble_position(bubble_rect.x, bubble_rect.y);
        }
    }
}

#[tauri::command]
pub fn toggle_panel(app: AppHandle) -> Result<bool, String> {
    let runtime = app.state::<WindowRuntimeState>();
    if runtime.is_panel_open.load(Ordering::Acquire) {
        request_close_panel(&app);
        Ok(false)
    } else {
        open_panel(&app)?;
        Ok(true)
    }
}

#[tauri::command]
pub fn close_panel(app: AppHandle) {
    request_close_panel(&app);
}

#[tauri::command]
pub fn confirm_hide_panel(app: AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_panel_open.load(Ordering::Acquire) {
        if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
            let _ = panel.hide();
        }
        enforce_bubble_always_on_top(&app);
    }
}

#[tauri::command]
pub fn set_panel_pinned(app: AppHandle, pinned: bool) -> Result<bool, String> {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.is_panel_pinned.store(pinned, Ordering::Release);
    if pinned && runtime.is_panel_open.load(Ordering::Acquire) {
        enforce_panel_always_on_top(&app);
    }
    enforce_bubble_always_on_top(&app);
    let store = app.state::<StateStore>();
    let _ = store.save_panel_pinned(pinned);
    Ok(pinned)
}

/// Emits `"sanim://mascot-success"` to trigger the 900ms spring-pop checkmark (`✓`)
/// on `bubble_window` after snippet copies or screenshot captures.
pub fn emit_mascot_success(app: &AppHandle) {
    let _ = app.emit("sanim://mascot-success", ());
}

#[tauri::command]
pub fn set_dialog_guard(app: AppHandle, active: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.dialog_open.store(active, Ordering::Release);
    if !active {
        if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
            let _ = panel.set_focus();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_blur_close_grace_window_prevents_reopen_race() {
        let runtime = WindowRuntimeState::new(false);
        assert!(!runtime.was_closed_by_blur_recently());

        runtime.mark_blur_close();
        assert!(runtime.was_closed_by_blur_recently());

        // Simulate an old blur-close that is outside the grace window.
        if let Ok(mut guard) = runtime.last_blur_close.lock() {
            *guard = Some(Instant::now() - Duration::from_millis(BLUR_CLICK_GRACE_MS + 50));
        }
        assert!(!runtime.was_closed_by_blur_recently());
    }

    #[test]
    fn test_magnetic_edge_snap_left_and_right_48px_threshold() {
        let mon = RectI32 {
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
        };

        // Within 48px of left edge -> snaps to left edge + 4px margin
        let near_left = RectI32 {
            x: 42,
            y: 500,
            width: 68,
            height: 68,
        };
        assert_eq!(
            compute_magnetic_snap_target(near_left, mon, 1.0),
            Some((4, 500))
        );

        // Outside 48px threshold in center -> does not snap
        let center = RectI32 {
            x: 400,
            y: 500,
            width: 68,
            height: 68,
        };
        assert_eq!(compute_magnetic_snap_target(center, mon, 1.0), None);

        // Within 48px of right edge (1920 - 68 = 1852; 1810 + 68 = 1878 >= 1920 - 48 = 1872)
        let near_right = RectI32 {
            x: 1810,
            y: 600,
            width: 68,
            height: 68,
        };
        assert_eq!(
            compute_magnetic_snap_target(near_right, mon, 1.0),
            Some((1920 - 68 - 4, 600))
        );
    }

    #[test]
    fn test_panel_viewport_clamping_and_origins_across_monitors() {
        // Secondary monitor positioned to the left of primary (-1920..0)
        let secondary_mon = RectI32 {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };

        // Bubble in bottom-right of secondary monitor (panel is 360x600)
        let br_bubble = RectI32 {
            x: -80,
            y: 980,
            width: 68,
            height: 68,
        };
        let placement_br = compute_panel_placement(br_bubble, 360, 600, secondary_mon, 1.0);
        assert_eq!(placement_br.origin, PanelOrigin::BottomRight);
        assert!(placement_br.x >= secondary_mon.x + 12);
        assert!(placement_br.x + 360 <= secondary_mon.x + secondary_mon.width - 12);
        assert!(placement_br.y + 600 <= secondary_mon.y + secondary_mon.height - 48);

        // Bubble in top-left of secondary monitor
        let tl_bubble = RectI32 {
            x: -1910,
            y: 16,
            width: 68,
            height: 68,
        };
        let placement_tl = compute_panel_placement(tl_bubble, 360, 600, secondary_mon, 1.0);
        assert_eq!(placement_tl.origin, PanelOrigin::TopLeft);
        assert!(placement_tl.x >= secondary_mon.x + 12);
        assert!(placement_tl.x + 360 <= secondary_mon.x + secondary_mon.width - 12);
        assert!(placement_tl.y >= secondary_mon.y + 12);
        assert!(placement_tl.y + 600 <= secondary_mon.y + secondary_mon.height - 48);
    }
}
