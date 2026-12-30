use crate::storage::StateStore;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, WebviewWindow};

pub const BUBBLE_WINDOW_LABEL: &str = "bubble_window";
pub const PANEL_WINDOW_LABEL: &str = "panel_window";
pub const SNIP_OVERLAY_WINDOW_LABEL: &str = "snip_overlay_window";

/// Detached mascot window bounds (logical px).
pub const BUBBLE_NORMAL_WIDTH_LOGICAL: f64 = 68.0;
pub const BUBBLE_NORMAL_HEIGHT_LOGICAL: f64 = 68.0;

/// Compact top-attached symbiote window bounds (logical px): tight around ~260x72 landscape symbiote.
pub const BUBBLE_ATTACHED_WIDTH_LOGICAL: f64 = 268.0;
pub const BUBBLE_ATTACHED_HEIGHT_LOGICAL: f64 = 80.0;

/// Expanded top-attached Dynamic Island window bounds (logical px): tight around ~640x340 2-column island.
pub const ISLAND_EXPANDED_WIDTH_LOGICAL: f64 = 648.0;
pub const ISLAND_EXPANDED_HEIGHT_LOGICAL: f64 = 348.0;

/// Detached portrait panel bounds (logical px).
pub const PANEL_DEFAULT_WIDTH_LOGICAL: f64 = 360.0;
pub const PANEL_DEFAULT_HEIGHT_LOGICAL: f64 = 600.0;

/// Top & side magnetic attach zone threshold (logical px from work-area edge).
pub const SNAP_THRESHOLD_LOGICAL_PX: f64 = 48.0;
/// Downward drag distance (logical px) required to snap the symbiote tendrils and detach.
/// Set to 80 logical px so the post-detach 68x68 bubble lands at `work_area.y + 73` logical px
/// (25 logical px clearly beyond the 48 px attach zone), preventing accidental reattachment.
pub const DETACH_SNAP_PULL_LOGICAL_PX: f64 = 80.0;
/// Maximum visual downward eye-pod stretch inside the `268x80` compact window before snap.
pub const MAX_VISUAL_STRETCH_LOGICAL_PX: f64 = 26.0;
/// Duration of the post-snap tendril retraction before shrinking `268x80 -> 68x68`.
pub const DETACH_RETRACT_DURATION_MS: u64 = 220;
/// Logical Y shift eased during the 220 ms retract so the mascot centers cleanly at `(134, 40)`
/// and shrinks `268x80 -> 68x68` to `work_area.y + 73` logical px (> 48 px attach threshold).
const DETACH_RECOIL_WIN_SHIFT_LOGICAL_PX: f64 = 67.0;

/// Expand / collapse morph duration (~280 ms) + Rust fallback timeout for collapse shrink.
pub const ISLAND_MORPH_DURATION_MS: u64 = 280;
const ISLAND_COLLAPSE_FALLBACK_TIMEOUT_MS: u64 = 350;

const SNAP_DURATION_MS: u64 = 140;
const TOP_ATTACH_TRAVEL_MS: u64 = 96;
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

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorGeometry {
    pub full_rect: RectI32,
    pub work_area: RectI32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SnapTarget {
    /// Attaches flush to `work_area.y` and resizes to `268x80` logical px around the bubble's X center.
    TopAttach(RectI32),
    /// Magnetic left/right snap (or viewport clamp) preserving the normal `68x68` logical bubble size.
    Side { x: i32, y: i32 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IslandExpandedPlacement {
    pub rect: RectI32,
    /// Logical X offset of the compact symbiote's center relative to the expanded 648px window's center.
    /// Allows the 280 ms expand/collapse morph to originate from the exact screen X of the compact blob.
    pub compact_offset_logical_x: f64,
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
    pub width: i32,
    pub height: i32,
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
    pub is_pinned: bool,
    pub is_wayland: bool,
    pub is_top_attached: bool,
    pub is_island_open: bool,
    pub is_island_collapsing: bool,
    pub compact_offset_x: f64,
    pub is_retracting: bool,
    pub just_attached: bool,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BubbleDragStatus {
    pub is_top_attached: bool,
    pub is_retracting: bool,
    pub stretch_pull_px: f64,
    pub stretch_lean_px: f64,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DragMode {
    FreeNormal,
    TopTethered { work_area: RectI32 },
    Retracting {
        work_area: RectI32,
        clamped_x_at_snap: i32,
    },
}

#[derive(Debug, Clone, Copy)]
struct DragAnchor {
    start_win_x: i32,
    start_win_y: i32,
    latest_delta_x: f64,
    latest_delta_y: f64,
    delta_x_at_snap: f64,
    scale_factor: f64,
    reduced_motion: bool,
    mode: DragMode,
}

pub struct WindowRuntimeState {
    pub is_wayland_native: bool,
    pub is_sanim_visible: AtomicBool,
    pub is_panel_open: AtomicBool,
    pub is_panel_pinned: AtomicBool,
    pub is_top_attached: AtomicBool,
    pub is_island_expanded: AtomicBool,
    pub is_island_collapsing: AtomicBool,
    pub is_retracting: AtomicBool,
    pub bubble_pointer_active: AtomicBool,
    pub dialog_open: AtomicBool,
    panel_transition_lock: AtomicBool,
    close_generation: AtomicU64,
    snap_generation: AtomicU64,
    last_blur_close: Mutex<Option<Instant>>,
    drag_anchor: Mutex<Option<DragAnchor>>,
    last_bubble_rect: Mutex<Option<RectI32>>,
    island_compact_center_x: Mutex<Option<i32>>,
    island_compact_offset_x: Mutex<f64>,
    snap_handle: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    latest_origin: Mutex<PanelOrigin>,
}

impl WindowRuntimeState {
    pub fn new(initial_pinned: bool, initial_top_attached: bool) -> Self {
        let is_wayland_native = detect_native_wayland();
        Self {
            is_wayland_native,
            is_sanim_visible: AtomicBool::new(true),
            is_panel_open: AtomicBool::new(false),
            is_panel_pinned: AtomicBool::new(initial_pinned),
            is_top_attached: AtomicBool::new(!is_wayland_native && initial_top_attached),
            is_island_expanded: AtomicBool::new(false),
            is_island_collapsing: AtomicBool::new(false),
            is_retracting: AtomicBool::new(false),
            bubble_pointer_active: AtomicBool::new(false),
            dialog_open: AtomicBool::new(false),
            panel_transition_lock: AtomicBool::new(false),
            close_generation: AtomicU64::new(0),
            snap_generation: AtomicU64::new(0),
            last_blur_close: Mutex::new(None),
            drag_anchor: Mutex::new(None),
            last_bubble_rect: Mutex::new(None),
            island_compact_center_x: Mutex::new(None),
            island_compact_offset_x: Mutex::new(0.0),
            snap_handle: Mutex::new(None),
            latest_origin: Mutex::new(PanelOrigin::BottomRight),
        }
    }

    pub fn bubble_state_payload(&self, is_open: bool, just_attached: bool) -> BubbleStatePayload {
        let is_top = !self.is_wayland_native && self.is_top_attached.load(Ordering::Acquire);
        let is_collapsing = is_top && self.is_island_collapsing.load(Ordering::Acquire);
        let is_island_open = is_top && is_open && self.is_island_expanded.load(Ordering::Acquire);
        let offset_x = self
            .island_compact_offset_x
            .lock()
            .map(|g| *g)
            .unwrap_or(0.0);
        BubbleStatePayload {
            is_open,
            is_pinned: self.is_panel_pinned.load(Ordering::Acquire),
            is_wayland: self.is_wayland_native,
            is_top_attached: is_top,
            is_island_open,
            is_island_collapsing: is_collapsing,
            compact_offset_x: if is_island_open || is_collapsing {
                offset_x
            } else {
                0.0
            },
            is_retracting: !self.is_wayland_native && self.is_retracting.load(Ordering::Acquire),
            just_attached: !self.is_wayland_native && just_attached,
        }
    }

    fn record_bubble_rect(&self, rect: RectI32) {
        if let Ok(mut guard) = self.last_bubble_rect.lock() {
            *guard = Some(rect);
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

/// Ease-out cubic curve `1 - (1 - t)^3` for magnetic edge snap and tether recoil.
pub fn ease_out_cubic(t: f64) -> f64 {
    let clamped = t.clamp(0.0, 1.0);
    1.0 - (1.0 - clamped).powi(3)
}

/// Pure snap evaluation against a monitor's `work_area`:
/// 1. Releasing within `48` logical px of `work_area.y` attaches flush to `work_area.y` as a
///    `268x80` logical landscape symbiote centered horizontally on the bubble (winning over side snap in top corners).
/// 2. Outside the top threshold, releasing within `48` logical px of the left or right edge snaps
///    to that side with a `4` logical px margin while keeping the normal `68x68` logical bubble size.
pub fn compute_snap_target(
    bubble: RectI32,
    work_area: RectI32,
    scale_factor: f64,
) -> Option<SnapTarget> {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let threshold = (SNAP_THRESHOLD_LOGICAL_PX * scale).round() as i32;

    // Top attach takes strict priority over left/right side snap (including in top corners).
    if bubble.y <= work_area.y + threshold {
        let attached_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
        let attached_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * scale).round() as i32;
        let center_x = bubble.x + bubble.width / 2;
        let max_x = (work_area.x + work_area.width - attached_w).max(work_area.x);
        let target_x = (center_x - attached_w / 2).clamp(work_area.x, max_x);
        let target_y = work_area.y;

        return Some(SnapTarget::TopAttach(RectI32 {
            x: target_x,
            y: target_y,
            width: attached_w,
            height: attached_h,
        }));
    }

    let margin = (EDGE_MARGIN_LOGICAL_PX * scale).round() as i32;
    let left_target = work_area.x + margin;
    let right_target = (work_area.x + work_area.width - bubble.width - margin).max(left_target);
    let min_y = work_area.y + margin;
    let max_y = (work_area.y + work_area.height - bubble.height - margin).max(min_y);
    let clamped_y = bubble.y.clamp(min_y, max_y);

    let bubble_right = bubble.x + bubble.width;
    let work_right = work_area.x + work_area.width;

    let snapped_x = if bubble.x <= work_area.x + threshold {
        Some(left_target)
    } else if bubble_right >= work_right - threshold {
        Some(right_target)
    } else {
        None
    };

    let target_x = snapped_x.unwrap_or_else(|| bubble.x.clamp(left_target, right_target));
    if snapped_x.is_some() || target_x != bubble.x || clamped_y != bubble.y {
        if target_x == bubble.x && clamped_y == bubble.y {
            None
        } else {
            Some(SnapTarget::Side {
                x: target_x,
                y: clamped_y,
            })
        }
    } else {
        None
    }
}

/// Pure magnetic edge snap `(x, y)` coordinate helper (delegates to `compute_snap_target`).
pub fn compute_magnetic_snap_target(
    bubble: RectI32,
    monitor: RectI32,
    scale_factor: f64,
) -> Option<(i32, i32)> {
    match compute_snap_target(bubble, monitor, scale_factor) {
        Some(SnapTarget::TopAttach(rect)) => Some((rect.x, rect.y)),
        Some(SnapTarget::Side { x, y }) => Some((x, y)),
        None => None,
    }
}

/// Pure placement calculator for expanding the top-attached compact symbiote (`268x80`)
/// in place into the `648x348` logical Dynamic Island:
/// - Flush at `y = work_area.y` (0 px gap below top edge / 44 px top panel).
/// - Centered horizontally on `compact_center_x`, clamped inside `work_area` with `12` logical px side padding.
/// - Clamps height to `work_area.height - pad` if ever needed (fits `1080p @ 150%` + `44 px` top panel with > 300 logical px spare).
pub fn compute_top_island_expanded_placement(
    compact_center_x: i32,
    work_area: RectI32,
    scale_factor: f64,
) -> IslandExpandedPlacement {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let pad = (MONITOR_PAD_LOGICAL_PX * scale).round() as i32;

    let desired_w = (ISLAND_EXPANDED_WIDTH_LOGICAL * scale).round() as i32;
    let desired_h = (ISLAND_EXPANDED_HEIGHT_LOGICAL * scale).round() as i32;

    let width = desired_w.min((work_area.width - 2 * pad).max(1));
    let height = desired_h.min((work_area.height - pad).max(1));

    let min_x = work_area.x + pad;
    let max_x = (work_area.x + work_area.width - width - pad).max(min_x);
    let x = (compact_center_x - width / 2).clamp(min_x, max_x);
    let y = work_area.y;

    let expanded_cx = x + width / 2;
    let compact_offset_logical_x = ((compact_center_x - expanded_cx) as f64) / scale;

    IslandExpandedPlacement {
        rect: RectI32 {
            x,
            y,
            width,
            height,
        },
        compact_offset_logical_x,
    }
}

/// Computes the shrunk `68x68` (scaled) bubble rect centered on the exact screen center of the
/// `268x80` (scaled) retracting window, and recomputes `(start_win_x, start_win_y)` for the
/// active pointer drag deltas so continuing to drag while pointer-down produces 0 px jump.
pub fn compute_shrunk_rect_and_drag_anchor(
    attached_rect: RectI32,
    latest_delta_x: f64,
    latest_delta_y: f64,
    scale_factor: f64,
) -> (RectI32, i32, i32) {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let normal_w = (BUBBLE_NORMAL_WIDTH_LOGICAL * scale).round() as i32;
    let normal_h = (BUBBLE_NORMAL_HEIGHT_LOGICAL * scale).round() as i32;

    let center_x = attached_rect.x + attached_rect.width / 2;
    let center_y = attached_rect.y + attached_rect.height / 2;

    let new_x = center_x - normal_w / 2;
    let new_y = center_y - normal_h / 2;
    let shrunk_rect = RectI32 {
        x: new_x,
        y: new_y,
        width: normal_w,
        height: normal_h,
    };

    let dx_phys = (latest_delta_x * scale).round() as i32;
    let dy_phys = (latest_delta_y * scale).round() as i32;
    let recomputed_start_x = new_x - dx_phys;
    let recomputed_start_y = new_y - dy_phys;

    (shrunk_rect, recomputed_start_x, recomputed_start_y)
}

/// Pure adjacent panel placement for the detached bubble (`360x600` portrait panel)
/// with multi-monitor clamping and directional `transform-origin` calculation.
pub fn compute_panel_placement(
    bubble: RectI32,
    panel_w: i32,
    panel_h: i32,
    monitor: RectI32,
    scale_factor: f64,
) -> PanelPlacement {
    compute_unattached_panel_placement(bubble, panel_w, panel_h, monitor, scale_factor, false)
}

fn compute_unattached_panel_placement(
    bubble: RectI32,
    panel_w: i32,
    panel_h: i32,
    bounds: RectI32,
    scale_factor: f64,
    bounds_is_work_area: bool,
) -> PanelPlacement {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let gap = (PANEL_GAP_LOGICAL_PX * scale).round() as i32;
    let pad = (MONITOR_PAD_LOGICAL_PX * scale).round() as i32;
    let bottom_pad = if bounds_is_work_area {
        pad
    } else {
        (TASKBAR_BOTTOM_PAD_LOGICAL_PX * scale).round() as i32
    };

    let width = panel_w.min((bounds.width - 2 * pad).max(1));
    let max_usable_h = (bounds.height - pad - bottom_pad).max(1);
    let height = panel_h.min(max_usable_h);

    let bx_center = bubble.x + bubble.width / 2;
    let by_center = bubble.y + bubble.height / 2;
    let mon_mid_x = bounds.x + bounds.width / 2;
    let mon_mid_y = bounds.y + bounds.height / 2;

    let raw_x = if bx_center >= mon_mid_x {
        let left_candidate = bubble.x - width - gap;
        if left_candidate >= bounds.x + pad {
            left_candidate
        } else {
            bubble.x + bubble.width + gap
        }
    } else {
        let right_candidate = bubble.x + bubble.width + gap;
        if right_candidate + width <= bounds.x + bounds.width - pad {
            right_candidate
        } else {
            bubble.x - width - gap
        }
    };

    let raw_y = if by_center >= mon_mid_y {
        bubble.y + bubble.height - height
    } else {
        bubble.y
    };

    let min_x = bounds.x + pad;
    let max_x = (bounds.x + bounds.width - width - pad).max(min_x);
    let min_y = bounds.y + pad;
    let max_y = (bounds.y + bounds.height - height - bottom_pad).max(min_y);

    let x = raw_x.clamp(min_x, max_x);
    let y = raw_y.clamp(min_y, max_y);

    let px_center = x + width / 2;
    let py_center = y + height / 2;

    let origin = match (by_center >= py_center, bx_center >= px_center) {
        (true, true) => PanelOrigin::BottomRight,
        (true, false) => PanelOrigin::BottomLeft,
        (false, true) => PanelOrigin::TopRight,
        (false, false) => PanelOrigin::TopLeft,
    };

    PanelPlacement {
        x,
        y,
        width,
        height,
        origin,
    }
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

fn monitor_to_geometry(monitor: &Monitor) -> MonitorGeometry {
    let full_rect = monitor_to_rect(monitor);
    let wa = monitor.work_area();
    let work_area = if wa.size.width > 0 && wa.size.height > 0 {
        RectI32 {
            x: wa.position.x,
            y: wa.position.y,
            width: wa.size.width as i32,
            height: wa.size.height as i32,
        }
    } else {
        full_rect
    };
    let raw_scale = monitor.scale_factor();
    MonitorGeometry {
        full_rect,
        work_area,
        scale_factor: if raw_scale > 0.0 { raw_scale } else { 1.0 },
    }
}

fn resolve_monitor_geometry_for_point(
    app: &AppHandle,
    fallback_window: &WebviewWindow,
    px: i32,
    py: i32,
) -> Option<MonitorGeometry> {
    if let Ok(monitors) = app.available_monitors() {
        if let Some(exact) = monitors
            .iter()
            .find(|m| monitor_to_rect(m).contains_point(px, py))
        {
            return Some(monitor_to_geometry(exact));
        }
        if let Some(nearest) = monitors
            .iter()
            .min_by_key(|m| monitor_to_rect(m).distance_sq_to_point(px, py))
        {
            return Some(monitor_to_geometry(nearest));
        }
    }

    if let Ok(Some(current)) = fallback_window.current_monitor() {
        return Some(monitor_to_geometry(&current));
    }

    if let Ok(Some(primary)) = app.primary_monitor() {
        return Some(monitor_to_geometry(&primary));
    }

    None
}

fn expected_bubble_size_phys(runtime: &WindowRuntimeState, scale: f64) -> (i32, i32) {
    let eff_scale = if scale > 0.0 { scale } else { 1.0 };
    if runtime.is_wayland_native {
        return (
            (BUBBLE_NORMAL_WIDTH_LOGICAL * eff_scale).round() as i32,
            (BUBBLE_NORMAL_HEIGHT_LOGICAL * eff_scale).round() as i32,
        );
    }

    if runtime.is_top_attached.load(Ordering::Acquire)
        && (runtime.is_island_expanded.load(Ordering::Acquire)
            || runtime.is_island_collapsing.load(Ordering::Acquire))
    {
        return (
            (ISLAND_EXPANDED_WIDTH_LOGICAL * eff_scale).round() as i32,
            (ISLAND_EXPANDED_HEIGHT_LOGICAL * eff_scale).round() as i32,
        );
    }

    if runtime.is_top_attached.load(Ordering::Acquire)
        || runtime.is_retracting.load(Ordering::Acquire)
    {
        (
            (BUBBLE_ATTACHED_WIDTH_LOGICAL * eff_scale).round() as i32,
            (BUBBLE_ATTACHED_HEIGHT_LOGICAL * eff_scale).round() as i32,
        )
    } else {
        (
            (BUBBLE_NORMAL_WIDTH_LOGICAL * eff_scale).round() as i32,
            (BUBBLE_NORMAL_HEIGHT_LOGICAL * eff_scale).round() as i32,
        )
    }
}

fn get_bubble_rect(win: &WebviewWindow, runtime: &WindowRuntimeState) -> Option<(RectI32, f64)> {
    let scale = win
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let (expected_w, expected_h) = expected_bubble_size_phys(runtime, scale);

    if let Ok(Some(cached)) = runtime.last_bubble_rect.lock().map(|g| *g) {
        let pos = win
            .outer_position()
            .map(|p| (p.x, p.y))
            .unwrap_or((cached.x, cached.y));
        let x = if cached.width == expected_w && (pos.0 - cached.x).abs() <= 2 {
            cached.x
        } else {
            pos.0
        };
        let y = if cached.height == expected_h && (pos.1 - cached.y).abs() <= 2 {
            cached.y
        } else {
            pos.1
        };
        return Some((
            RectI32 {
                x,
                y,
                width: cached.width.max(1),
                height: cached.height.max(1),
            },
            scale,
        ));
    }

    let pos = win.outer_position().ok()?;
    Some((
        RectI32 {
            x: pos.x,
            y: pos.y,
            width: expected_w,
            height: expected_h,
        },
        scale,
    ))
}

/// Atomically updates both window position and size without 2-frame resize-then-move flicker.
/// Platform-specific paths are strictly isolated under `#[cfg(target_os)]`.
fn apply_window_rect(win: &WebviewWindow, rect: RectI32, scale_factor: f64) {
    #[cfg(target_os = "windows")]
    {
        let _ = scale_factor;
        #[link(name = "user32")]
        extern "system" {
            fn SetWindowPos(
                hwnd: *mut core::ffi::c_void,
                hwnd_insert_after: *mut core::ffi::c_void,
                x: i32,
                y: i32,
                cx: i32,
                cy: i32,
                flags: u32,
            ) -> i32;
        }
        const SWP_NOZORDER: u32 = 0x0004;
        const SWP_NOACTIVATE: u32 = 0x0010;
        const SWP_NOCOPYBITS: u32 = 0x0100;

        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let _ = SetWindowPos(
                    hwnd.0,
                    core::ptr::null_mut(),
                    rect.x,
                    rect.y,
                    rect.width.max(1),
                    rect.height.max(1),
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOCOPYBITS,
                );
            }
            return;
        }

        let _ = win.set_size(tauri::PhysicalSize::new(
            rect.width.max(1) as u32,
            rect.height.max(1) as u32,
        ));
        let _ = win.set_position(PhysicalPosition::new(rect.x, rect.y));
    }

    #[cfg(target_os = "linux")]
    {
        let eff_scale = if scale_factor > 0.0 {
            scale_factor
        } else {
            1.0
        };
        let logical_x = (rect.x as f64 / eff_scale).round() as i32;
        let logical_y = (rect.y as f64 / eff_scale).round() as i32;
        let logical_w = ((rect.width as f64 / eff_scale).round() as i32).max(1);
        let logical_h = ((rect.height as f64 / eff_scale).round() as i32).max(1);

        let win_for_gtk = win.clone();
        let _ = win.run_on_main_thread(move || {
            use gtk::prelude::{GtkWindowExt, WidgetExt};
            if let Ok(gtk_win) = win_for_gtk.gtk_window() {
                let geom = gtk::gdk::Geometry::new(
                    logical_w,
                    logical_h,
                    logical_w,
                    logical_h,
                    0,
                    0,
                    0,
                    0,
                    0.0,
                    0.0,
                    gtk::gdk::Gravity::NorthWest,
                );
                gtk_win.set_geometry_hints(
                    None::<&gtk::Widget>,
                    Some(&geom),
                    gtk::gdk::WindowHints::MIN_SIZE | gtk::gdk::WindowHints::MAX_SIZE,
                );
                gtk_win.set_size_request(logical_w, logical_h);
                gtk_win.resize(logical_w, logical_h);
                gtk_win.move_(logical_x, logical_y);
                if let Some(gdk_win) = gtk_win.window() {
                    gdk_win.move_resize(logical_x, logical_y, logical_w, logical_h);
                }
            }
        });
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = scale_factor;
        let _ = win.set_size(tauri::PhysicalSize::new(
            rect.width.max(1) as u32,
            rect.height.max(1) as u32,
        ));
        let _ = win.set_position(PhysicalPosition::new(rect.x, rect.y));
    }
}

fn apply_bubble_rect(
    win: &WebviewWindow,
    runtime: &WindowRuntimeState,
    rect: RectI32,
    scale_factor: f64,
) {
    runtime.record_bubble_rect(rect);
    apply_window_rect(win, rect, scale_factor);
}

fn apply_bubble_position_only(win: &WebviewWindow, runtime: &WindowRuntimeState, x: i32, y: i32) {
    let scale = win
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let (w, h) = expected_bubble_size_phys(runtime, scale);
    runtime.record_bubble_rect(RectI32 {
        x,
        y,
        width: w,
        height: h,
    });
    let _ = win.set_position(PhysicalPosition::new(x, y));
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
    monitors
        .iter()
        .any(|m| monitor_to_rect(m).contains_point(cx, cy))
}

/// Asserts true Always-on-Top, skip-taskbar, and all-workspaces visibility on `bubble_window`
/// without stealing keyboard focus when compact/detached.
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

/// Asserts Always-on-Top and taskbar/pager hints on `panel_window` whenever shown or pinned.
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

/// Shrinks `bubble_window` back from `648x348` Dynamic Island to `268x80` compact symbiote
/// anchored at the saved `island_compact_center_x` and `work_area.y`.
pub fn finalize_collapse_top_island(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_top_attached.load(Ordering::Acquire) {
        runtime.is_island_expanded.store(false, Ordering::Release);
        runtime.is_island_collapsing.store(false, Ordering::Release);
        return;
    }

    // Never collapse if the island was re-opened in the meantime.
    if runtime.is_panel_open.load(Ordering::Acquire) {
        return;
    }

    let was_expanded = runtime.is_island_expanded.swap(false, Ordering::AcqRel);
    let was_collapsing = runtime.is_island_collapsing.swap(false, Ordering::AcqRel);
    if !was_expanded && !was_collapsing {
        return;
    }

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let Some((cur_rect, bubble_scale)) = get_bubble_rect(&bubble, &runtime) {
            let fallback_cx = cur_rect.x + cur_rect.width / 2;
            let saved_cx = runtime
                .island_compact_center_x
                .lock()
                .ok()
                .and_then(|g| *g)
                .unwrap_or(fallback_cx);

            if let Some(geo) =
                resolve_monitor_geometry_for_point(app, &bubble, saved_cx, cur_rect.y + 16)
            {
                let eff_scale = if geo.scale_factor > 0.0 {
                    geo.scale_factor
                } else {
                    bubble_scale
                };
                let compact_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * eff_scale).round() as i32;
                let compact_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * eff_scale).round() as i32;
                let max_x = (geo.work_area.x + geo.work_area.width - compact_w).max(geo.work_area.x);
                let compact_x = (saved_cx - compact_w / 2).clamp(geo.work_area.x, max_x);
                let compact_y = geo.work_area.y;

                apply_bubble_rect(
                    &bubble,
                    &runtime,
                    RectI32 {
                        x: compact_x,
                        y: compact_y,
                        width: compact_w,
                        height: compact_h,
                    },
                    eff_scale,
                );
                let store = app.state::<StateStore>();
                let _ = store.save_bubble_placement(compact_x, compact_y, true);
            }
        }
    }

    if let Ok(mut g) = runtime.island_compact_offset_x.lock() {
        *g = 0.0;
    }

    let _ = app.emit(
        "sanim://bubble-state",
        runtime.bubble_state_payload(false, false),
    );
    enforce_bubble_always_on_top(app);
}

/// Restores persisted `(x, y, top_attached)` bubble state on launch on the same monitor,
/// or places the bubble in the primary monitor's bottom-right corner if first run or unplugged.
pub fn initialize_windows_on_startup(app: &AppHandle) {
    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };
    let runtime = app.state::<WindowRuntimeState>();
    let store = app.state::<StateStore>();

    enforce_bubble_always_on_top(app);
    enforce_panel_always_on_top(app);

    if runtime.is_wayland_native {
        runtime.is_top_attached.store(false, Ordering::Release);
        runtime.is_island_expanded.store(false, Ordering::Release);
        runtime.is_island_collapsing.store(false, Ordering::Release);
        runtime.is_retracting.store(false, Ordering::Release);
        return;
    }

    let persisted = store.window_state();
    let fallback_scale = bubble
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);

    if let (Some(saved_x), Some(saved_y)) = (persisted.bubble_x, persisted.bubble_y) {
        let probe_w = if persisted.top_attached {
            (BUBBLE_ATTACHED_WIDTH_LOGICAL * fallback_scale).round() as i32
        } else {
            (BUBBLE_NORMAL_WIDTH_LOGICAL * fallback_scale).round() as i32
        };
        let probe_h = if persisted.top_attached {
            (BUBBLE_ATTACHED_HEIGHT_LOGICAL * fallback_scale).round() as i32
        } else {
            (BUBBLE_NORMAL_HEIGHT_LOGICAL * fallback_scale).round() as i32
        };

        if is_position_visible_on_any_monitor(app, saved_x, saved_y, probe_w, probe_h) {
            if persisted.top_attached {
                let cx = saved_x + probe_w / 2;
                let cy = saved_y + probe_h / 2;
                if let Some(geo) = resolve_monitor_geometry_for_point(app, &bubble, cx, cy) {
                    let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * geo.scale_factor).round() as i32;
                    let att_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * geo.scale_factor).round() as i32;
                    let max_x =
                        (geo.work_area.x + geo.work_area.width - att_w).max(geo.work_area.x);
                    let target_x = saved_x.clamp(geo.work_area.x, max_x);
                    let target_y = geo.work_area.y;

                    runtime.is_top_attached.store(true, Ordering::Release);
                    runtime.is_island_expanded.store(false, Ordering::Release);
                    runtime.is_island_collapsing.store(false, Ordering::Release);
                    runtime.is_retracting.store(false, Ordering::Release);
                    if let Ok(mut g) = runtime.island_compact_center_x.lock() {
                        *g = Some(target_x + att_w / 2);
                    }
                    apply_bubble_rect(
                        &bubble,
                        &runtime,
                        RectI32 {
                            x: target_x,
                            y: target_y,
                            width: att_w,
                            height: att_h,
                        },
                        geo.scale_factor,
                    );
                    let _ = store.save_bubble_placement(target_x, target_y, true);
                    let _ = app.emit(
                        "sanim://bubble-state",
                        runtime.bubble_state_payload(false, false),
                    );
                    enforce_bubble_always_on_top(app);
                    return;
                }
            } else {
                let norm_w = (BUBBLE_NORMAL_WIDTH_LOGICAL * fallback_scale).round() as i32;
                let norm_h = (BUBBLE_NORMAL_HEIGHT_LOGICAL * fallback_scale).round() as i32;
                runtime.is_top_attached.store(false, Ordering::Release);
                runtime.is_island_expanded.store(false, Ordering::Release);
                runtime.is_island_collapsing.store(false, Ordering::Release);
                runtime.is_retracting.store(false, Ordering::Release);
                apply_bubble_rect(
                    &bubble,
                    &runtime,
                    RectI32 {
                        x: saved_x,
                        y: saved_y,
                        width: norm_w,
                        height: norm_h,
                    },
                    fallback_scale,
                );
                enforce_bubble_always_on_top(app);
                return;
            }
        }
    }

    let _ = reset_bubble_to_primary_default(app);
}

/// Moves `bubble_window` back to a safe `68x68` bottom-right coordinate on the primary monitor.
pub fn reset_bubble_to_primary_default(app: &AppHandle) -> Result<(), String> {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.cancel_active_snap();
    runtime.is_top_attached.store(false, Ordering::Release);
    runtime.is_island_expanded.store(false, Ordering::Release);
    runtime.is_island_collapsing.store(false, Ordering::Release);
    runtime.is_retracting.store(false, Ordering::Release);
    runtime.is_panel_open.store(false, Ordering::Release);

    if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
        let _ = panel.hide();
    }

    let bubble = app
        .get_webview_window(BUBBLE_WINDOW_LABEL)
        .ok_or_else(|| "bubble_window not found".to_string())?;

    runtime.is_sanim_visible.store(true, Ordering::Release);
    let _ = bubble.show();
    enforce_bubble_always_on_top(app);

    if runtime.is_wayland_native {
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(false, false),
        );
        let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
        return Ok(());
    }

    let monitor_geo = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| bubble.current_monitor().ok().flatten())
        .map(|m| monitor_to_geometry(&m));

    if let Some(geo) = monitor_geo {
        let scale = geo.scale_factor;
        let bw = (BUBBLE_NORMAL_WIDTH_LOGICAL * scale).round() as i32;
        let bh = (BUBBLE_NORMAL_HEIGHT_LOGICAL * scale).round() as i32;

        let right_offset = (DEFAULT_RIGHT_OFFSET_LOGICAL_PX * scale).round() as i32;
        let bottom_offset = (DEFAULT_BOTTOM_OFFSET_LOGICAL_PX * scale).round() as i32;

        let target_x = (geo.work_area.x + geo.work_area.width - bw - right_offset)
            .max(geo.work_area.x + 8);
        let target_y = (geo.full_rect.y + geo.full_rect.height - bh - bottom_offset)
            .min(
                (geo.work_area.y + geo.work_area.height - bh - right_offset)
                    .max(geo.work_area.y + 8),
            )
            .max(geo.work_area.y + 8);

        apply_bubble_rect(
            &bubble,
            &runtime,
            RectI32 {
                x: target_x,
                y: target_y,
                width: bw,
                height: bh,
            },
            scale,
        );
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_placement(target_x, target_y, false);
    }

    enforce_bubble_always_on_top(app);
    let _ = app.emit(
        "sanim://bubble-state",
        runtime.bubble_state_payload(false, false),
    );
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
        if runtime.is_top_attached.load(Ordering::Acquire)
            && (runtime.is_island_expanded.load(Ordering::Acquire)
                || runtime.is_island_collapsing.load(Ordering::Acquire))
        {
            finalize_collapse_top_island(app);
        }
        if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
            let _ = panel.hide();
        }
        if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
            let _ = bubble.hide();
        }
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(false, false),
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

    // Bump close generation so any pending close/collapse fallback timer is invalidated.
    runtime.close_generation.fetch_add(1, Ordering::AcqRel);

    let bubble = app
        .get_webview_window(BUBBLE_WINDOW_LABEL)
        .ok_or_else(|| "bubble_window not found".to_string())?;
    let panel = app
        .get_webview_window(PANEL_WINDOW_LABEL)
        .ok_or_else(|| "panel_window not found".to_string())?;

    // TOP-ATTACHED MODE: Expand `bubble_window` itself in place into the 648x348 2-column
    // Dynamic Island BEFORE running the 280 ms tendril morph. Keep `panel_window` hidden.
    if !runtime.is_wayland_native && runtime.is_top_attached.load(Ordering::Acquire) {
        let _ = panel.hide();

        if let Some((cur_rect, bubble_scale)) = get_bubble_rect(&bubble, &runtime) {
            let was_already_island = runtime.is_island_expanded.load(Ordering::Acquire)
                || runtime.is_island_collapsing.load(Ordering::Acquire);
            let compact_cx = if was_already_island {
                runtime
                    .island_compact_center_x
                    .lock()
                    .ok()
                    .and_then(|g| *g)
                    .unwrap_or(cur_rect.x + cur_rect.width / 2)
            } else {
                let cx = cur_rect.x + cur_rect.width / 2;
                if let Ok(mut g) = runtime.island_compact_center_x.lock() {
                    *g = Some(cx);
                }
                cx
            };

            if let Some(geo) =
                resolve_monitor_geometry_for_point(app, &bubble, compact_cx, cur_rect.y + 16)
            {
                let mon_scale = if geo.scale_factor > 0.0 {
                    geo.scale_factor
                } else {
                    bubble_scale
                };
                let island =
                    compute_top_island_expanded_placement(compact_cx, geo.work_area, mon_scale);

                if let Ok(mut g) = runtime.island_compact_offset_x.lock() {
                    *g = island.compact_offset_logical_x;
                }
                runtime.is_island_expanded.store(true, Ordering::Release);
                runtime.is_island_collapsing.store(false, Ordering::Release);
                runtime.is_panel_open.store(true, Ordering::Release);

                // SAFEGUARD #1: Resize `bubble_window` to `648x348` FIRST before notifying React
                // to run the 280 ms tendril-first expansion so zero frames are ever clipped.
                apply_bubble_rect(&bubble, &runtime, island.rect, mon_scale);
            } else {
                runtime.is_island_expanded.store(true, Ordering::Release);
                runtime.is_island_collapsing.store(false, Ordering::Release);
                runtime.is_panel_open.store(true, Ordering::Release);
            }
        }

        let _ = bubble.show();
        enforce_bubble_always_on_top(app);
        let _ = bubble.set_focus();

        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(true, false),
        );

        return Ok(PanelOpenPayload {
            origin: PanelOrigin::TopLeft,
            pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        });
    }

    // DETACHED MODE: Keep existing `360x600` portrait `panel_window` behavior intact.
    runtime.is_island_expanded.store(false, Ordering::Release);
    runtime.is_island_collapsing.store(false, Ordering::Release);
    let mut chosen_origin = PanelOrigin::BottomRight;

    if !runtime.is_wayland_native {
        if let Some((bubble_rect, bubble_scale)) = get_bubble_rect(&bubble, &runtime) {
            let bx_center = bubble_rect.x + bubble_rect.width / 2;
            let by_center = bubble_rect.y + bubble_rect.height / 2;

            if let Some(geo) =
                resolve_monitor_geometry_for_point(app, &bubble, bx_center, by_center)
            {
                let mon_scale = if geo.scale_factor > 0.0 {
                    geo.scale_factor
                } else {
                    bubble_scale
                };
                let desired_pw = (PANEL_DEFAULT_WIDTH_LOGICAL * mon_scale).round() as i32;
                let desired_ph = (PANEL_DEFAULT_HEIGHT_LOGICAL * mon_scale).round() as i32;

                let placement = compute_unattached_panel_placement(
                    bubble_rect,
                    desired_pw,
                    desired_ph,
                    geo.work_area,
                    mon_scale,
                    true,
                );

                apply_window_rect(
                    &panel,
                    RectI32 {
                        x: placement.x,
                        y: placement.y,
                        width: placement.width,
                        height: placement.height,
                    },
                    mon_scale,
                );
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
        runtime.bubble_state_payload(true, false),
    );

    let _ = panel.show();
    enforce_panel_always_on_top(app);
    enforce_bubble_always_on_top(app);
    let _ = panel.set_focus();

    Ok(payload)
}

/// Closes the panel/island because it lost focus (outside click). Remembers the moment so a bubble
/// click that caused the blur is not misread as a request to re-open.
pub fn close_panel_due_to_blur(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if runtime.is_panel_open.load(Ordering::Acquire) {
        runtime.mark_blur_close();
    }
    request_close_panel(app);
}

/// Initiates graceful panel exit (120 ms for detached `panel_window`, or 280 ms reverse tendril
/// collapse for top-attached Dynamic Island inside `bubble_window`) with strict Rust fallback timers.
pub fn request_close_panel(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_panel_open.swap(false, Ordering::AcqRel) {
        return;
    }

    let gen = runtime.close_generation.fetch_add(1, Ordering::AcqRel) + 1;

    if !runtime.is_wayland_native
        && runtime.is_top_attached.load(Ordering::Acquire)
        && runtime.is_island_expanded.load(Ordering::Acquire)
    {
        runtime.is_island_collapsing.store(true, Ordering::Release);
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(false, false),
        );
        enforce_bubble_always_on_top(app);

        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(ISLAND_COLLAPSE_FALLBACK_TIMEOUT_MS)).await;
            let state = app_clone.state::<WindowRuntimeState>();
            if !state.is_panel_open.load(Ordering::Acquire)
                && state.close_generation.load(Ordering::Acquire) == gen
            {
                finalize_collapse_top_island(&app_clone);
            }
        });
        return;
    }

    let _ = app.emit("sanim://panel-closing", ());
    let _ = app.emit(
        "sanim://bubble-state",
        runtime.bubble_state_payload(false, false),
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
pub fn confirm_collapse_top_island(app: AppHandle) {
    finalize_collapse_top_island(&app);
}

#[tauri::command]
pub fn get_bubble_shell_state(app: AppHandle) -> BubbleStatePayload {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire), false)
}

#[tauri::command]
pub fn get_panel_shell_state(app: AppHandle) -> PanelShellSnapshot {
    let runtime = app.state::<WindowRuntimeState>();
    let origin = runtime
        .latest_origin
        .lock()
        .map(|g| *g)
        .unwrap_or_default();
    let is_detached_open = runtime.is_panel_open.load(Ordering::Acquire)
        && (!runtime.is_top_attached.load(Ordering::Acquire) || runtime.is_wayland_native);
    PanelShellSnapshot {
        is_open: is_detached_open,
        is_pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        origin,
        is_wayland: runtime.is_wayland_native,
    }
}

#[tauri::command]
pub fn begin_bubble_pointer(app: AppHandle, reduced_motion: Option<bool>) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(true, Ordering::Release);

    // Do not start window dragging while the 648x348 Top Dynamic Island is expanded or collapsing.
    if runtime.is_top_attached.load(Ordering::Acquire)
        && (runtime.is_island_expanded.load(Ordering::Acquire)
            || runtime.is_island_collapsing.load(Ordering::Acquire))
    {
        return;
    }

    runtime.cancel_active_snap();
    if runtime.is_retracting.swap(false, Ordering::AcqRel) {
        if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
            if let Some((rect, scale)) = get_bubble_rect(&bubble, &runtime) {
                let (shrunk, _, _) = compute_shrunk_rect_and_drag_anchor(rect, 0.0, 0.0, scale);
                apply_bubble_rect(&bubble, &runtime, shrunk, scale);
            }
        }
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire), false),
        );
    }

    if runtime.is_wayland_native {
        return;
    }

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let Some((rect, scale)) = get_bubble_rect(&bubble, &runtime) {
            let mode = if runtime.is_top_attached.load(Ordering::Acquire) {
                let cx = rect.x + rect.width / 2;
                let cy = rect.y + rect.height / 2;
                let work_area = resolve_monitor_geometry_for_point(&app, &bubble, cx, cy)
                    .map(|g| g.work_area)
                    .unwrap_or(RectI32 {
                        x: rect.x - 400,
                        y: rect.y,
                        width: 1920,
                        height: 1080,
                    });
                DragMode::TopTethered { work_area }
            } else {
                DragMode::FreeNormal
            };

            if let Ok(mut guard) = runtime.drag_anchor.lock() {
                *guard = Some(DragAnchor {
                    start_win_x: rect.x,
                    start_win_y: rect.y,
                    latest_delta_x: 0.0,
                    latest_delta_y: 0.0,
                    delta_x_at_snap: 0.0,
                    scale_factor: scale,
                    reduced_motion: reduced_motion.unwrap_or(false),
                    mode,
                });
            }
        }
    }
}

fn spawn_detach_retract_and_shrink(
    app: AppHandle,
    snap_gen: u64,
    work_area: RectI32,
    clamped_x_at_snap: i32,
    delta_x_at_snap: f64,
    reduced_motion: bool,
) {
    let runtime = app.state::<WindowRuntimeState>();

    if reduced_motion {
        runtime.is_retracting.store(false, Ordering::Release);
        if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
            let scale = bubble
                .scale_factor()
                .ok()
                .filter(|s| *s > 0.0)
                .unwrap_or(1.0);
            let (latest_dx, latest_dy, pointer_held) = runtime
                .drag_anchor
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|a| (a.latest_delta_x, a.latest_delta_y, true))
                .unwrap_or((delta_x_at_snap, DETACH_SNAP_PULL_LOGICAL_PX, false));

            let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
            let att_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * scale).round() as i32;
            let cur_x =
                clamped_x_at_snap + ((latest_dx - delta_x_at_snap) * scale).round() as i32;
            let cur_y = work_area.y
                + ((latest_dy - DETACH_SNAP_PULL_LOGICAL_PX + DETACH_RECOIL_WIN_SHIFT_LOGICAL_PX)
                    * scale)
                    .round() as i32;

            let (shrunk, new_start_x, new_start_y) = compute_shrunk_rect_and_drag_anchor(
                RectI32 {
                    x: cur_x,
                    y: cur_y,
                    width: att_w,
                    height: att_h,
                },
                latest_dx,
                latest_dy,
                scale,
            );

            if pointer_held {
                if let Ok(mut guard) = runtime.drag_anchor.lock() {
                    if let Some(anchor) = guard.as_mut() {
                        anchor.start_win_x = new_start_x;
                        anchor.start_win_y = new_start_y;
                        anchor.scale_factor = scale;
                        anchor.mode = DragMode::FreeNormal;
                    }
                }
            } else {
                let store = app.state::<StateStore>();
                let _ = store.save_bubble_placement(shrunk.x, shrunk.y, false);
            }

            apply_bubble_rect(&bubble, &runtime, shrunk, scale);
        }

        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire), false),
        );
        return;
    }

    let app_clone = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let started = Instant::now();
        let total = Duration::from_millis(DETACH_RETRACT_DURATION_MS);
        let mut ticker = tokio::time::interval(Duration::from_millis(SNAP_FRAME_MS));
        let mut last_dx = delta_x_at_snap;
        let mut last_dy = DETACH_SNAP_PULL_LOGICAL_PX;

        loop {
            ticker.tick().await;
            let state = app_clone.state::<WindowRuntimeState>();
            if state.snap_generation.load(Ordering::Acquire) != snap_gen {
                return;
            }

            if let Some(anchor) = state.drag_anchor.lock().ok().and_then(|g| *g) {
                last_dx = anchor.latest_delta_x;
                last_dy = anchor.latest_delta_y;
            }

            let elapsed = started.elapsed();
            let t = (elapsed.as_secs_f64() / total.as_secs_f64()).min(1.0);
            let eased = ease_out_cubic(t);

            if let Some(bubble) = app_clone.get_webview_window(BUBBLE_WINDOW_LABEL) {
                let scale = bubble
                    .scale_factor()
                    .ok()
                    .filter(|s| *s > 0.0)
                    .unwrap_or(1.0);
                let cur_x =
                    clamped_x_at_snap + ((last_dx - delta_x_at_snap) * scale).round() as i32;
                let cur_y = work_area.y
                    + ((last_dy - DETACH_SNAP_PULL_LOGICAL_PX
                        + DETACH_RECOIL_WIN_SHIFT_LOGICAL_PX * eased)
                        * scale)
                        .round() as i32;

                if t < 1.0 {
                    apply_bubble_position_only(&bubble, &state, cur_x, cur_y);
                } else {
                    let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
                    let att_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * scale).round() as i32;
                    let (shrunk, new_start_x, new_start_y) = compute_shrunk_rect_and_drag_anchor(
                        RectI32 {
                            x: cur_x,
                            y: cur_y,
                            width: att_w,
                            height: att_h,
                        },
                        last_dx,
                        last_dy,
                        scale,
                    );

                    state.is_retracting.store(false, Ordering::Release);

                    let mut still_dragging = false;
                    if let Ok(mut guard) = state.drag_anchor.lock() {
                        if let Some(anchor) = guard.as_mut() {
                            anchor.start_win_x = new_start_x;
                            anchor.start_win_y = new_start_y;
                            anchor.scale_factor = scale;
                            anchor.mode = DragMode::FreeNormal;
                            still_dragging = true;
                        }
                    }

                    apply_bubble_rect(&bubble, &state, shrunk, scale);

                    let _ = app_clone.emit(
                        "sanim://bubble-state",
                        state.bubble_state_payload(
                            state.is_panel_open.load(Ordering::Acquire),
                            false,
                        ),
                    );

                    if !still_dragging {
                        finalize_detached_release(&app_clone, shrunk, scale);
                    }
                    break;
                }
            } else {
                break;
            }
        }
    });

    runtime.store_snap_handle(handle);
}

#[tauri::command]
pub fn update_bubble_drag(app: AppHandle, delta_x: f64, delta_y: f64) -> BubbleDragStatus {
    let runtime = app.state::<WindowRuntimeState>();

    // Never drag while expanded Top Island is open.
    if runtime.is_top_attached.load(Ordering::Acquire)
        && (runtime.is_island_expanded.load(Ordering::Acquire)
            || runtime.is_island_collapsing.load(Ordering::Acquire))
    {
        return BubbleDragStatus {
            is_top_attached: true,
            is_retracting: false,
            stretch_pull_px: 0.0,
            stretch_lean_px: 0.0,
        };
    }

    // Close unpinned detached panel smoothly when the user starts dragging the detached bubble.
    if !runtime.is_top_attached.load(Ordering::Acquire)
        && runtime.is_panel_open.load(Ordering::Acquire)
        && !runtime.is_panel_pinned.load(Ordering::Acquire)
    {
        request_close_panel(&app);
    }

    if runtime.is_wayland_native {
        return BubbleDragStatus {
            is_top_attached: false,
            is_retracting: false,
            stretch_pull_px: 0.0,
            stretch_lean_px: 0.0,
        };
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return BubbleDragStatus {
            is_top_attached: runtime.is_top_attached.load(Ordering::Acquire),
            is_retracting: runtime.is_retracting.load(Ordering::Acquire),
            stretch_pull_px: 0.0,
            stretch_lean_px: 0.0,
        };
    };

    let mut trigger_detach: Option<(RectI32, i32, f64, bool)> = None;
    let mut move_target: Option<(i32, i32)> = None;
    let mut status = BubbleDragStatus {
        is_top_attached: runtime.is_top_attached.load(Ordering::Acquire),
        is_retracting: runtime.is_retracting.load(Ordering::Acquire),
        stretch_pull_px: 0.0,
        stretch_lean_px: 0.0,
    };

    if let Ok(mut guard) = runtime.drag_anchor.lock() {
        if let Some(anchor) = guard.as_mut() {
            let scale = bubble
                .scale_factor()
                .ok()
                .filter(|s| *s > 0.0)
                .unwrap_or(anchor.scale_factor);
            anchor.latest_delta_x = delta_x;
            anchor.latest_delta_y = delta_y;

            match anchor.mode {
                DragMode::FreeNormal => {
                    let next_x = anchor.start_win_x + (delta_x * scale).round() as i32;
                    let next_y = anchor.start_win_y + (delta_y * scale).round() as i32;
                    move_target = Some((next_x, next_y));
                    status.is_top_attached = false;
                    status.is_retracting = false;
                }
                DragMode::TopTethered { work_area } => {
                    let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
                    let max_x = (work_area.x + work_area.width - att_w).max(work_area.x);
                    let raw_x = anchor.start_win_x + (delta_x * scale).round() as i32;
                    let clamped_x = raw_x.clamp(work_area.x, max_x);

                    if delta_y >= DETACH_SNAP_PULL_LOGICAL_PX {
                        runtime.is_top_attached.store(false, Ordering::Release);
                        runtime.is_island_expanded.store(false, Ordering::Release);
                        runtime.is_island_collapsing.store(false, Ordering::Release);
                        runtime.is_retracting.store(true, Ordering::Release);
                        anchor.delta_x_at_snap = delta_x;
                        anchor.mode = DragMode::Retracting {
                            work_area,
                            clamped_x_at_snap: clamped_x,
                        };
                        trigger_detach =
                            Some((work_area, clamped_x, delta_x, anchor.reduced_motion));
                        status.is_top_attached = false;
                        status.is_retracting = !anchor.reduced_motion;
                    } else {
                        move_target = Some((clamped_x, work_area.y));
                        if let Ok(mut g) = runtime.island_compact_center_x.lock() {
                            *g = Some(clamped_x + att_w / 2);
                        }
                        let pull_ratio =
                            (delta_y.max(0.0) / DETACH_SNAP_PULL_LOGICAL_PX).clamp(0.0, 1.0);
                        let eased_pull = 1.0 - (1.0 - pull_ratio).powf(1.35);
                        status.is_top_attached = true;
                        status.is_retracting = false;
                        status.stretch_pull_px = eased_pull * MAX_VISUAL_STRETCH_LOGICAL_PX;
                        status.stretch_lean_px =
                            ((raw_x - clamped_x) as f64 / scale).clamp(-16.0, 16.0);
                    }
                }
                DragMode::Retracting { .. } => {
                    status.is_top_attached = false;
                    status.is_retracting = true;
                }
            }
        }
    }

    if let Some((nx, ny)) = move_target {
        apply_bubble_position_only(&bubble, &runtime, nx, ny);
    }

    if let Some((work_area, clamped_x, dx_at_snap, reduced_motion)) = trigger_detach {
        let snap_gen = runtime.cancel_active_snap();
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire), false),
        );
        spawn_detach_retract_and_shrink(
            app,
            snap_gen,
            work_area,
            clamped_x,
            dx_at_snap,
            reduced_motion,
        );
    }

    status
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

fn finalize_detached_release(app: &AppHandle, bubble_rect: RectI32, fallback_scale: f64) {
    let runtime = app.state::<WindowRuntimeState>();
    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };

    let bx_center = bubble_rect.x + bubble_rect.width / 2;
    let by_center = bubble_rect.y + bubble_rect.height / 2;
    let Some(geo) = resolve_monitor_geometry_for_point(app, &bubble, bx_center, by_center) else {
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_placement(bubble_rect.x, bubble_rect.y, false);
        return;
    };

    let effective_scale = if geo.scale_factor > 0.0 {
        geo.scale_factor
    } else {
        fallback_scale
    };

    match compute_snap_target(bubble_rect, geo.work_area, effective_scale) {
        Some(SnapTarget::TopAttach(target_rect)) => {
            let snap_gen = runtime.cancel_active_snap();
            let start_x = bubble_rect.x;
            let start_y = bubble_rect.y;
            let travel_target_x = target_rect.x + (target_rect.width - bubble_rect.width) / 2;
            let travel_target_y = target_rect.y;
            let dist_y = (start_y - travel_target_y).abs();
            let app_clone = app.clone();

            let join_handle = tauri::async_runtime::spawn(async move {
                if dist_y > (4.0 * effective_scale).round() as i32 {
                    let started = Instant::now();
                    let total = Duration::from_millis(TOP_ATTACH_TRAVEL_MS);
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

                        let cur_x =
                            start_x + ((travel_target_x - start_x) as f64 * eased).round() as i32;
                        let cur_y =
                            start_y + ((travel_target_y - start_y) as f64 * eased).round() as i32;

                        if t >= 1.0 {
                            break;
                        }
                        if let Some(win) = app_clone.get_webview_window(BUBBLE_WINDOW_LABEL) {
                            apply_bubble_position_only(&win, &state, cur_x, cur_y);
                        }
                    }
                }

                let state = app_clone.state::<WindowRuntimeState>();
                if state.snap_generation.load(Ordering::Acquire) != snap_gen {
                    return;
                }

                // If detached portrait panel was pinned open while dragging up to top attach,
                // hide the separate portrait panel before switching into top-attached compact state.
                if state.is_panel_open.swap(false, Ordering::AcqRel) {
                    if let Some(panel) = app_clone.get_webview_window(PANEL_WINDOW_LABEL) {
                        let _ = panel.hide();
                    }
                }

                state.is_top_attached.store(true, Ordering::Release);
                state.is_island_expanded.store(false, Ordering::Release);
                state.is_island_collapsing.store(false, Ordering::Release);
                state.is_retracting.store(false, Ordering::Release);
                if let Ok(mut g) = state.island_compact_center_x.lock() {
                    *g = Some(target_rect.x + target_rect.width / 2);
                }
                if let Some(win) = app_clone.get_webview_window(BUBBLE_WINDOW_LABEL) {
                    apply_bubble_rect(&win, &state, target_rect, effective_scale);
                }
                enforce_bubble_always_on_top(&app_clone);

                let store = app_clone.state::<StateStore>();
                let _ = store.save_bubble_placement(target_rect.x, target_rect.y, true);
                let _ = app_clone.emit(
                    "sanim://bubble-state",
                    state.bubble_state_payload(false, true),
                );
            });

            runtime.store_snap_handle(join_handle);
        }
        Some(SnapTarget::Side {
            x: target_x,
            y: target_y,
        }) => {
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
                        apply_bubble_position_only(&win, &state, cur_x, cur_y);
                    }

                    if t >= 1.0 {
                        break;
                    }
                }

                let state = app_clone.state::<WindowRuntimeState>();
                if state.snap_generation.load(Ordering::Acquire) == snap_gen {
                    let store = app_clone.state::<StateStore>();
                    let _ = store.save_bubble_placement(target_x, target_y, false);
                }
            });

            runtime.store_snap_handle(join_handle);
        }
        None => {
            let store = app.state::<StateStore>();
            let _ = store.save_bubble_placement(bubble_rect.x, bubble_rect.y, false);
        }
    }
}

#[tauri::command]
pub fn end_bubble_pointer(app: AppHandle, did_drag: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(false, Ordering::Release);

    let ended_anchor = runtime.drag_anchor.lock().ok().and_then(|mut g| g.take());

    if !did_drag {
        // Strict <= 5px click: toggle Dynamic Island (if top-attached) or portrait panel (if detached).
        if runtime.is_panel_open.load(Ordering::Acquire) {
            request_close_panel(&app);
        } else if runtime.was_closed_by_blur_recently() {
            // Avoid close-then-reopen flicker race after outside-click blur.
        } else {
            let _ = open_panel(&app);
        }
        return;
    }

    enforce_bubble_always_on_top(&app);
    if runtime.is_wayland_native {
        return;
    }

    if runtime.is_retracting.load(Ordering::Acquire) {
        return;
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };
    let Some((bubble_rect, scale)) = get_bubble_rect(&bubble, &runtime) else {
        return;
    };

    if runtime.is_top_attached.load(Ordering::Acquire) {
        if let Some(DragAnchor {
            mode: DragMode::TopTethered { work_area },
            ..
        }) = ended_anchor
        {
            let max_x = (work_area.x + work_area.width - bubble_rect.width).max(work_area.x);
            let clamped_x = bubble_rect.x.clamp(work_area.x, max_x);
            let target_rect = RectI32 {
                x: clamped_x,
                y: work_area.y,
                width: bubble_rect.width,
                height: bubble_rect.height,
            };
            if let Ok(mut g) = runtime.island_compact_center_x.lock() {
                *g = Some(target_rect.x + target_rect.width / 2);
            }
            apply_bubble_position_only(&bubble, &runtime, target_rect.x, target_rect.y);
            let store = app.state::<StateStore>();
            let _ = store.save_bubble_placement(target_rect.x, target_rect.y, true);
        } else {
            let store = app.state::<StateStore>();
            let _ = store.save_bubble_placement(bubble_rect.x, bubble_rect.y, true);
        }
        return;
    }

    finalize_detached_release(&app, bubble_rect, scale);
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
        if !runtime.is_top_attached.load(Ordering::Acquire) {
            enforce_panel_always_on_top(&app);
        }
    }
    enforce_bubble_always_on_top(&app);
    let _ = app.emit(
        "sanim://bubble-state",
        runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire), false),
    );
    let store = app.state::<StateStore>();
    let _ = store.save_panel_pinned(pinned);
    Ok(pinned)
}

/// Emits `"sanim://mascot-success"` to trigger the 900ms spring-pop checkmark (`✓`)
/// on `bubble_window` after snippet copies or screenshot captures.
pub fn emit_mascot_success(app: &AppHandle) {
    let _ = app.emit("sanim://mascot-success", ());
}

/// Guards outside-click blur auto-collapse while native OS dialogs (file/folder pickers or
/// `<input type="color">` color modals) are active, refocusing the active open surface on close.
#[tauri::command]
pub fn set_dialog_guard(app: AppHandle, active: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.dialog_open.store(active, Ordering::Release);
    if !active && runtime.is_panel_open.load(Ordering::Acquire) {
        if !runtime.is_wayland_native
            && runtime.is_top_attached.load(Ordering::Acquire)
            && runtime.is_island_expanded.load(Ordering::Acquire)
        {
            if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
                let _ = bubble.set_focus();
            }
        } else if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
            let _ = panel.set_focus();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_blur_close_grace_window_prevents_reopen_race() {
        let runtime = WindowRuntimeState::new(false, false);
        assert!(!runtime.was_closed_by_blur_recently());

        runtime.mark_blur_close();
        assert!(runtime.was_closed_by_blur_recently());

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

        let center = RectI32 {
            x: 400,
            y: 500,
            width: 68,
            height: 68,
        };
        assert_eq!(compute_magnetic_snap_target(center, mon, 1.0), None);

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
    fn test_top_edge_landscape_compact_snap_and_detach_hysteresis() {
        // Verify compact landscape dimensions: width clearly exceeds height (268 > 80)
        assert!(BUBBLE_ATTACHED_WIDTH_LOGICAL > BUBBLE_ATTACHED_HEIGHT_LOGICAL * 3.0);

        let work_area = RectI32 {
            x: 0,
            y: 40, // 32 logical px top panel * 1.25
            width: 2400,
            height: 1310,
        };
        let scale: f64 = 1.25;
        let bw = (68.0 * scale).round() as i32; // 85
        let bh = (68.0 * scale).round() as i32; // 85

        // Releasing at 48 logical px (60 physical px) below work_area.y attaches flush to top as 268x80 logical
        let at_top_boundary = RectI32 {
            x: 800,
            y: 40 + 60,
            width: bw,
            height: bh,
        };
        let expected_att_w = (268.0 * scale).round() as i32; // 335
        let expected_att_h = (80.0 * scale).round() as i32; // 100
        let center_x = 800 + bw / 2;
        assert_eq!(
            compute_snap_target(at_top_boundary, work_area, scale),
            Some(SnapTarget::TopAttach(RectI32 {
                x: center_x - expected_att_w / 2,
                y: work_area.y,
                width: expected_att_w,
                height: expected_att_h,
            }))
        );

        // Releasing 1 physical px past threshold does NOT attach to top
        let just_below_top = RectI32 {
            x: 800,
            y: 40 + 61,
            width: bw,
            height: bh,
        };
        assert_eq!(compute_snap_target(just_below_top, work_area, scale), None);

        // Hysteresis check: detaching at DETACH_SNAP_PULL_LOGICAL_PX (80 logical px)
        // shrinks 268x80 -> 68x68 cleanly outside the 48 logical px attach zone
        let cur_y_after_recoil = work_area.y
            + (DETACH_RECOIL_WIN_SHIFT_LOGICAL_PX * scale).round() as i32;
        let (post_detach_bubble, _, _) = compute_shrunk_rect_and_drag_anchor(
            RectI32 {
                x: 800,
                y: cur_y_after_recoil,
                width: expected_att_w,
                height: expected_att_h,
            },
            0.0,
            DETACH_SNAP_PULL_LOGICAL_PX,
            scale,
        );
        assert!(
            post_detach_bubble.y > work_area.y + (SNAP_THRESHOLD_LOGICAL_PX * scale).round() as i32
        );
        assert_eq!(
            compute_snap_target(post_detach_bubble, work_area, scale),
            None
        );
    }

    #[test]
    fn test_top_corner_priority_wins_over_left_and_right_side_snap() {
        let work_area = RectI32 {
            x: 0,
            y: 0,
            width: 1920,
            height: 1040,
        };

        let top_left = RectI32 {
            x: 10,
            y: 18,
            width: 68,
            height: 68,
        };
        assert_eq!(
            compute_snap_target(top_left, work_area, 1.0),
            Some(SnapTarget::TopAttach(RectI32 {
                x: 0,
                y: 0,
                width: 268,
                height: 80,
            }))
        );

        let top_right = RectI32 {
            x: 1840,
            y: 24,
            width: 68,
            height: 68,
        };
        assert_eq!(
            compute_snap_target(top_right, work_area, 1.0),
            Some(SnapTarget::TopAttach(RectI32 {
                x: 1920 - 268,
                y: 0,
                width: 268,
                height: 80,
            }))
        );
    }

    #[test]
    fn test_top_island_648x348_fits_1080p_at_150_percent_with_44px_top_panel() {
        // 1920x1080 @ 150% DPI (1280x720 logical) with a 44 logical px (66 physical px) top panel
        // AND a 48 logical px (72 physical px) bottom taskbar -> work_area = 1920 x 942 physical (1280 x 628 logical).
        let scale: f64 = 1.5;
        let work_area = RectI32 {
            x: 0,
            y: 66, // 44 logical px top panel * 1.5
            width: 1920,
            height: 1080 - 66 - 72, // 942 phys = 628 logical px
        };
        let pad = (12.0 * scale).round() as i32; // 18 phys

        // Centered compact blob
        let centered = compute_top_island_expanded_placement(960, work_area, scale);
        assert_eq!(centered.rect.y, work_area.y); // Flush at y = 66 (0 px gap below 44px top panel!)
        assert_eq!(centered.rect.width, (648.0 * scale).round() as i32); // 972 phys
        assert_eq!(centered.rect.height, (348.0 * scale).round() as i32); // 522 phys (348 logical <= 628 logical)
        assert!(centered.rect.y + centered.rect.height <= work_area.y + work_area.height - pad);
        assert!(centered.compact_offset_logical_x.abs() < 0.01);

        // Top-left corner compact blob (center_x = 201 phys = 134 logical) clamps island X cleanly inside pad
        // and reports accurate negative compact_offset_logical_x for 0px-jump morph origin
        let corner = compute_top_island_expanded_placement(201, work_area, scale);
        assert_eq!(corner.rect.x, work_area.x + pad);
        assert_eq!(corner.rect.y, work_area.y);
        assert!(corner.compact_offset_logical_x < -100.0);
    }

    #[test]
    fn test_mid_drag_shrink_recomputes_drag_anchor_without_cursor_jump() {
        let scale: f64 = 1.5;
        let attached_rect = RectI32 {
            x: 0,
            y: 100,
            width: 402, // 268 * 1.5
            height: 120, // 80 * 1.5
        };
        let latest_dx = -40.0;
        let latest_dy = 80.0;

        let (shrunk, new_start_x, new_start_y) = compute_shrunk_rect_and_drag_anchor(
            attached_rect,
            latest_dx,
            latest_dy,
            scale,
        );

        assert_eq!(
            attached_rect.x + attached_rect.width / 2,
            shrunk.x + shrunk.width / 2
        );
        assert_eq!(
            attached_rect.y + attached_rect.height / 2,
            shrunk.y + shrunk.height / 2
        );

        let next_x_same = new_start_x + (latest_dx * scale).round() as i32;
        let next_y_same = new_start_y + (latest_dy * scale).round() as i32;
        assert_eq!((next_x_same, next_y_same), (shrunk.x, shrunk.y));
    }

    #[test]
    fn test_panel_viewport_clamping_and_origins_across_monitors() {
        let secondary_mon = RectI32 {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };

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
