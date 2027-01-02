use crate::storage::StateStore;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Monitor, PhysicalPosition, WebviewWindow};

pub const BUBBLE_WINDOW_LABEL: &str = "bubble_window";
pub const PANEL_WINDOW_LABEL: &str = "panel_window";
pub const SNIP_OVERLAY_WINDOW_LABEL: &str = "snip_overlay_window";

/// Native Wayland fallback mascot window bounds (logical px).
pub const BUBBLE_NORMAL_WIDTH_LOGICAL: f64 = 68.0;
pub const BUBBLE_NORMAL_HEIGHT_LOGICAL: f64 = 68.0;

/// Compact top-attached slime window bounds (logical px).
pub const BUBBLE_ATTACHED_WIDTH_LOGICAL: f64 = 360.0;
pub const BUBBLE_ATTACHED_HEIGHT_LOGICAL: f64 = 74.0;

/// Expanded top-attached panel window bounds (logical px).
pub const ISLAND_EXPANDED_WIDTH_LOGICAL: f64 = 640.0;
pub const ISLAND_EXPANDED_HEIGHT_LOGICAL: f64 = 340.0;

/// Native Wayland portrait panel bounds (logical px).
pub const PANEL_DEFAULT_WIDTH_LOGICAL: f64 = 360.0;
pub const PANEL_DEFAULT_HEIGHT_LOGICAL: f64 = 600.0;

const ISLAND_COLLAPSE_FALLBACK_TIMEOUT_MS: u64 = 350;
const PANEL_GAP_LOGICAL_PX: f64 = 10.0;
const MONITOR_PAD_LOGICAL_PX: f64 = 12.0;
const TASKBAR_BOTTOM_PAD_LOGICAL_PX: f64 = 48.0;
const CLOSE_FALLBACK_TIMEOUT_MS: u64 = 150;
const BLUR_CLICK_GRACE_MS: u64 = 400;
const SLIME_INPUT_ALPHA_THRESHOLD: u8 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WindowInputShape {
    FullWindow,
    SlimeAlpha,
}

struct DecodedAlphaMask {
    width: u32,
    height: u32,
    alpha: Vec<u8>,
}

fn slime_art_alpha_mask() -> Option<&'static DecodedAlphaMask> {
    static MASK: std::sync::OnceLock<Option<DecodedAlphaMask>> = std::sync::OnceLock::new();
    MASK.get_or_init(|| {
        let bytes = include_bytes!("../../src/assets/slime-art.png");
        let mut decoder = png::Decoder::new(std::io::Cursor::new(&bytes[..]));
        decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
        let mut reader = decoder.read_info().ok()?;
        let buf_len = reader.output_buffer_size()?;
        let mut buf = vec![0u8; buf_len];
        let info = reader.next_frame(&mut buf).ok()?;
        let width = info.width;
        let height = info.height;
        if width == 0 || height == 0 {
            return None;
        }
        let frame = &buf[..info.buffer_size()];
        let alpha = match info.color_type {
            png::ColorType::Rgba => frame.chunks_exact(4).map(|px| px[3]).collect(),
            png::ColorType::GrayscaleAlpha => frame.chunks_exact(2).map(|px| px[1]).collect(),
            png::ColorType::Rgb | png::ColorType::Grayscale => {
                vec![255u8; (width as usize) * (height as usize)]
            }
            _ => return None,
        };
        Some(DecodedAlphaMask {
            width,
            height,
            alpha,
        })
    })
    .as_ref()
}

/// Builds non-overlapping input rectangles (`alpha >= 24`) from `src/assets/slime-art.png`
/// scaled to `(target_w, target_h)` logical pixels for the X11 click-through input shape.
pub fn build_slime_alpha_shape_rects(target_w: i32, target_h: i32) -> Vec<RectI32> {
    if target_w <= 0 || target_h <= 0 {
        return Vec::new();
    }
    let Some(mask) = slime_art_alpha_mask() else {
        return vec![RectI32 {
            x: 0,
            y: 0,
            width: target_w,
            height: target_h,
        }];
    };

    let src_w = mask.width as usize;
    let src_h = mask.height as usize;
    let tw = target_w as usize;
    let th = target_h as usize;

    let mut finished: Vec<RectI32> = Vec::new();
    let mut active_row: Vec<RectI32> = Vec::new();

    for ly in 0..th {
        let sy0 = (ly * src_h) / th;
        let sy1 = (((ly + 1) * src_h) / th).max(sy0 + 1).min(src_h);

        let mut spans: Vec<(i32, i32)> = Vec::new();
        let mut run_start: Option<i32> = None;

        for lx in 0..tw {
            let sx0 = (lx * src_w) / tw;
            let sx1 = (((lx + 1) * src_w) / tw).max(sx0 + 1).min(src_w);

            let mut hit = false;
            'sample: for sy in sy0..sy1 {
                let row_off = sy * src_w;
                for sx in sx0..sx1 {
                    if mask.alpha[row_off + sx] >= SLIME_INPUT_ALPHA_THRESHOLD {
                        hit = true;
                        break 'sample;
                    }
                }
            }

            match (hit, run_start) {
                (true, None) => run_start = Some(lx as i32),
                (false, Some(start_x)) => {
                    spans.push((start_x, (lx as i32) - start_x));
                    run_start = None;
                }
                _ => {}
            }
        }
        if let Some(start_x) = run_start {
            spans.push((start_x, target_w - start_x));
        }

        let mut next_active: Vec<RectI32> = Vec::with_capacity(spans.len());
        for &(sx, sw) in &spans {
            if let Some(pos) = active_row.iter().position(|r| r.x == sx && r.width == sw) {
                let mut rect = active_row.swap_remove(pos);
                rect.height += 1;
                next_active.push(rect);
            } else {
                next_active.push(RectI32 {
                    x: sx,
                    y: ly as i32,
                    width: sw,
                    height: 1,
                });
            }
        }
        finished.extend(active_row.drain(..));
        active_row = next_active;
    }
    finished.extend(active_row);
    finished
}

#[cfg(target_os = "linux")]
fn cached_slime_default_rects() -> &'static [RectI32] {
    static RECTS: std::sync::OnceLock<Vec<RectI32>> = std::sync::OnceLock::new();
    RECTS.get_or_init(|| {
        build_slime_alpha_shape_rects(
            BUBBLE_ATTACHED_WIDTH_LOGICAL as i32,
            BUBBLE_ATTACHED_HEIGHT_LOGICAL as i32,
        )
    })
}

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

    pub fn contains_x(&self, px: i32) -> bool {
        px >= self.x && px < self.x + self.width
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

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IslandExpandedPlacement {
    pub rect: RectI32,
    /// Logical X offset of the compact slime's center relative to the expanded window's center.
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
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BubbleDragStatus {
    pub is_top_attached: bool,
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
    start_win_w: i32,
    scale_factor: f64,
}

pub struct WindowRuntimeState {
    pub is_wayland_native: bool,
    pub is_sanim_visible: AtomicBool,
    pub is_panel_open: AtomicBool,
    pub is_panel_pinned: AtomicBool,
    pub is_top_attached: AtomicBool,
    pub is_island_expanded: AtomicBool,
    pub is_island_collapsing: AtomicBool,
    pub bubble_pointer_active: AtomicBool,
    pub dialog_open: AtomicBool,
    panel_transition_lock: AtomicBool,
    close_generation: AtomicU64,
    last_blur_close: Mutex<Option<Instant>>,
    drag_anchor: Mutex<Option<DragAnchor>>,
    last_bubble_rect: Mutex<Option<RectI32>>,
    island_compact_x: Mutex<Option<i32>>,
    island_compact_center_x: Mutex<Option<i32>>,
    island_compact_offset_x: Mutex<f64>,
    latest_origin: Mutex<PanelOrigin>,
}

impl WindowRuntimeState {
    pub fn new(initial_pinned: bool, _initial_top_attached: bool) -> Self {
        let is_wayland_native = detect_native_wayland();
        Self {
            is_wayland_native,
            is_sanim_visible: AtomicBool::new(true),
            is_panel_open: AtomicBool::new(false),
            is_panel_pinned: AtomicBool::new(initial_pinned),
            is_top_attached: AtomicBool::new(!is_wayland_native),
            is_island_expanded: AtomicBool::new(false),
            is_island_collapsing: AtomicBool::new(false),
            bubble_pointer_active: AtomicBool::new(false),
            dialog_open: AtomicBool::new(false),
            panel_transition_lock: AtomicBool::new(false),
            close_generation: AtomicU64::new(0),
            last_blur_close: Mutex::new(None),
            drag_anchor: Mutex::new(None),
            last_bubble_rect: Mutex::new(None),
            island_compact_x: Mutex::new(None),
            island_compact_center_x: Mutex::new(None),
            island_compact_offset_x: Mutex::new(0.0),
            latest_origin: Mutex::new(PanelOrigin::BottomRight),
        }
    }

    pub fn bubble_state_payload(&self, is_open: bool) -> BubbleStatePayload {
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
        }
    }

    fn record_bubble_rect(&self, rect: RectI32) {
        if let Ok(mut guard) = self.last_bubble_rect.lock() {
            *guard = Some(rect);
        }
    }

    fn record_compact_anchor(&self, x: i32, width: i32) {
        if let Ok(mut gx) = self.island_compact_x.lock() {
            *gx = Some(x);
        }
        if let Ok(mut gcx) = self.island_compact_center_x.lock() {
            *gcx = Some(x + width / 2);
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

/// Locks the top mascot's `y` to `area_y` and clamps `x` within `area_x..=area_x + area_w - win_w`.
pub fn clamp_top_position(
    x: i32,
    win_w: i32,
    area_x: i32,
    area_y: i32,
    area_w: i32,
) -> (i32, i32) {
    let max_x = (area_x + area_w - win_w).max(area_x);
    (x.clamp(area_x, max_x), area_y)
}

/// Computes the top-centered `(x, y)` position for a window of width `win_w` inside `work_area`.
pub fn top_center_position(win_w: i32, area_x: i32, area_y: i32, area_w: i32) -> (i32, i32) {
    let centered_x = area_x + (area_w - win_w) / 2;
    clamp_top_position(centered_x, win_w, area_x, area_y, area_w)
}

/// Selects the monitor for a top-edge mascot at `(probe_cx, probe_y)`:
/// 1. Exact monitor containing `(probe_cx, probe_y)`.
/// 2. Monitor whose horizontal span contains `probe_cx` (handles vertically-offset side-by-side monitors).
/// 3. Nearest monitor by 2D squared distance (keeps window on the outer monitor when dragged past an edge).
pub fn select_monitor_for_top_drag(
    monitors: &[MonitorGeometry],
    probe_cx: i32,
    probe_y: i32,
) -> Option<MonitorGeometry> {
    if monitors.is_empty() {
        return None;
    }
    if let Some(exact) = monitors
        .iter()
        .find(|m| m.full_rect.contains_point(probe_cx, probe_y))
    {
        return Some(*exact);
    }
    if let Some(in_x_span) = monitors
        .iter()
        .filter(|m| m.full_rect.contains_x(probe_cx))
        .min_by_key(|m| m.full_rect.distance_sq_to_point(probe_cx, probe_y))
    {
        return Some(*in_x_span);
    }
    monitors
        .iter()
        .min_by_key(|m| m.full_rect.distance_sq_to_point(probe_cx, probe_y))
        .copied()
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

/// Pure placement calculator for expanding the top-attached compact mascot
/// in place into the expanded top panel (max 640x340 logical px):
/// - Flush at `y = work_area.y`.
/// - Centered horizontally on `compact_center_x`, clamped inside `work_area`.
pub fn compute_top_island_expanded_placement(
    compact_center_x: i32,
    work_area: RectI32,
    scale_factor: f64,
) -> IslandExpandedPlacement {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };

    let desired_w = (ISLAND_EXPANDED_WIDTH_LOGICAL * scale).round() as i32;
    let desired_h = (ISLAND_EXPANDED_HEIGHT_LOGICAL * scale).round() as i32;

    let width = desired_w.min(work_area.width.max(1));
    let height = desired_h.min(work_area.height.max(1));

    let (x, y) = clamp_top_position(
        compact_center_x - width / 2,
        width,
        work_area.x,
        work_area.y,
        work_area.width,
    );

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

/// Computes the restored compact mascot rectangle when closing the expanded top panel,
/// returning the mascot to `saved_compact_x` (clamped to `work_area` if monitor bounds changed).
pub fn compute_top_island_collapsed_rect(
    saved_compact_x: i32,
    work_area: RectI32,
    scale_factor: f64,
) -> RectI32 {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let width = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
    let height = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * scale).round() as i32;
    let (x, y) = clamp_top_position(
        saved_compact_x,
        width,
        work_area.x,
        work_area.y,
        work_area.width,
    );
    RectI32 {
        x,
        y,
        width,
        height,
    }
}

/// Pure adjacent panel placement for the native Wayland portrait panel (`360x600`)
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

fn resolve_top_monitor_geometry(
    app: &AppHandle,
    fallback_window: &WebviewWindow,
    probe_cx: i32,
    probe_y: i32,
) -> Option<MonitorGeometry> {
    if let Ok(monitors) = app.available_monitors() {
        let geos: Vec<MonitorGeometry> = monitors.iter().map(monitor_to_geometry).collect();
        if let Some(chosen) = select_monitor_for_top_drag(&geos, probe_cx, probe_y) {
            return Some(chosen);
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

    if runtime.is_island_expanded.load(Ordering::Acquire)
        || runtime.is_island_collapsing.load(Ordering::Acquire)
    {
        return (
            (ISLAND_EXPANDED_WIDTH_LOGICAL * eff_scale).round() as i32,
            (ISLAND_EXPANDED_HEIGHT_LOGICAL * eff_scale).round() as i32,
        );
    }

    (
        (BUBBLE_ATTACHED_WIDTH_LOGICAL * eff_scale).round() as i32,
        (BUBBLE_ATTACHED_HEIGHT_LOGICAL * eff_scale).round() as i32,
    )
}

fn get_bubble_rect(win: &WebviewWindow, runtime: &WindowRuntimeState) -> Option<(RectI32, f64)> {
    let scale = win
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);
    let (expected_w, expected_h) = expected_bubble_size_phys(runtime, scale);

    if let Ok(Some(cached)) = runtime.last_bubble_rect.lock().map(|g| *g) {
        if !runtime.is_wayland_native {
            return Some((
                RectI32 {
                    x: cached.x,
                    y: cached.y,
                    width: cached.width.max(1),
                    height: cached.height.max(1),
                },
                scale,
            ));
        }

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

/// Atomically updates both window position and size without 2-frame resize-then-move flicker,
/// and applies the X11 input shape (alpha click-through when compact slime, full rect when expanded).
/// Platform-specific paths are strictly isolated under `#[cfg(target_os)]`.
fn apply_window_rect(
    win: &WebviewWindow,
    rect: RectI32,
    scale_factor: f64,
    input_shape: WindowInputShape,
) {
    #[cfg(target_os = "windows")]
    {
        let _ = (scale_factor, input_shape);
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

                match input_shape {
                    WindowInputShape::SlimeAlpha => {
                        let default_w = BUBBLE_ATTACHED_WIDTH_LOGICAL as i32;
                        let default_h = BUBBLE_ATTACHED_HEIGHT_LOGICAL as i32;
                        let owned_rects;
                        let rects: &[RectI32] = if logical_w == default_w && logical_h == default_h
                        {
                            cached_slime_default_rects()
                        } else {
                            owned_rects = build_slime_alpha_shape_rects(logical_w, logical_h);
                            &owned_rects
                        };

                        let cairo_rects: Vec<gtk::gdk::cairo::RectangleInt> = rects
                            .iter()
                            .map(|r| {
                                gtk::gdk::cairo::RectangleInt::new(r.x, r.y, r.width, r.height)
                            })
                            .collect();
                        let region = gtk::gdk::cairo::Region::create_rectangles(&cairo_rects);
                        gtk_win.input_shape_combine_region(Some(&region));
                        if let Some(gdk_win) = gtk_win.window() {
                            gdk_win.input_shape_combine_region(&region, 0, 0);
                        }
                    }
                    WindowInputShape::FullWindow => {
                        gtk_win.input_shape_combine_region(None);
                        if let Some(gdk_win) = gtk_win.window() {
                            let full = gtk::gdk::cairo::Region::create_rectangle(
                                &gtk::gdk::cairo::RectangleInt::new(0, 0, logical_w, logical_h),
                            );
                            gdk_win.input_shape_combine_region(&full, 0, 0);
                        }
                    }
                }
            }
        });
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = (scale_factor, input_shape);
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
    let shape = if !runtime.is_wayland_native
        && !runtime.is_island_expanded.load(Ordering::Acquire)
        && !runtime.is_island_collapsing.load(Ordering::Acquire)
    {
        WindowInputShape::SlimeAlpha
    } else {
        WindowInputShape::FullWindow
    };
    apply_window_rect(win, rect, scale_factor, shape);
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

/// Asserts true Always-on-Top, skip-taskbar, and all-workspaces visibility on `bubble_window`
/// without stealing keyboard focus when compact.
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

/// Asserts Always-on-Top and taskbar/pager hints on `panel_window` whenever shown or pinned (native Wayland).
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

/// Shrinks `bubble_window` back from the expanded top panel to the compact top mascot
/// anchored at the exact saved `island_compact_x` and `work_area.y`.
pub fn finalize_collapse_top_island(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if runtime.is_wayland_native {
        runtime.is_island_expanded.store(false, Ordering::Release);
        runtime.is_island_collapsing.store(false, Ordering::Release);
        return;
    }

    // Never collapse if the panel was re-opened in the meantime.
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
                resolve_top_monitor_geometry(app, &bubble, saved_cx, cur_rect.y + 16)
            {
                let eff_scale = if geo.scale_factor > 0.0 {
                    geo.scale_factor
                } else {
                    bubble_scale
                };
                let fallback_compact_w =
                    (BUBBLE_ATTACHED_WIDTH_LOGICAL * eff_scale).round() as i32;
                let raw_x = runtime
                    .island_compact_x
                    .lock()
                    .ok()
                    .and_then(|g| *g)
                    .unwrap_or(saved_cx - fallback_compact_w / 2);
                let restored =
                    compute_top_island_collapsed_rect(raw_x, geo.work_area, eff_scale);

                runtime.record_compact_anchor(restored.x, restored.width);
                apply_bubble_rect(&bubble, &runtime, restored, eff_scale);
                let store = app.state::<StateStore>();
                let _ = store.save_bubble_placement(restored.x, restored.y, true);
            }
        }
    }

    if let Ok(mut g) = runtime.island_compact_offset_x.lock() {
        *g = 0.0;
    }

    let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
    enforce_bubble_always_on_top(app);
}

/// Restores persisted `bubble_x` at the monitor's `work_area.y` (clamped if off-screen after a
/// resolution change), or places the mascot at primary top-center on first run.
/// On native Wayland, keeps the normal draggable mascot without positioning errors.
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
        return;
    }

    runtime.is_top_attached.store(true, Ordering::Release);
    runtime.is_island_expanded.store(false, Ordering::Release);
    runtime.is_island_collapsing.store(false, Ordering::Release);

    let persisted = store.window_state();
    let fallback_scale = bubble
        .scale_factor()
        .ok()
        .filter(|s| *s > 0.0)
        .unwrap_or(1.0);

    if let Some(saved_x) = persisted.bubble_x {
        let probe_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * fallback_scale).round() as i32;
        let probe_cx = saved_x.saturating_add(probe_w / 2);
        let probe_y = persisted.bubble_y.unwrap_or(0);

        if let Some(geo) = resolve_top_monitor_geometry(app, &bubble, probe_cx, probe_y) {
            let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * geo.scale_factor).round() as i32;
            let att_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * geo.scale_factor).round() as i32;
            let (target_x, target_y) = clamp_top_position(
                saved_x,
                att_w,
                geo.work_area.x,
                geo.work_area.y,
                geo.work_area.width,
            );

            runtime.record_compact_anchor(target_x, att_w);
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
            let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
            enforce_bubble_always_on_top(app);
            return;
        }
    }

    let _ = reset_bubble_to_primary_default(app);
}

/// Resets `bubble_window` to top-center on the primary monitor (or simply shows it on native Wayland).
pub fn reset_bubble_to_primary_default(app: &AppHandle) -> Result<(), String> {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.is_island_expanded.store(false, Ordering::Release);
    runtime.is_island_collapsing.store(false, Ordering::Release);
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
        runtime.is_top_attached.store(false, Ordering::Release);
        let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
        let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
        return Ok(());
    }

    runtime.is_top_attached.store(true, Ordering::Release);

    let monitor_geo = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| bubble.current_monitor().ok().flatten())
        .map(|m| monitor_to_geometry(&m));

    if let Some(geo) = monitor_geo {
        let scale = geo.scale_factor;
        let att_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * scale).round() as i32;
        let att_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * scale).round() as i32;
        let (target_x, target_y) = top_center_position(
            att_w,
            geo.work_area.x,
            geo.work_area.y,
            geo.work_area.width,
        );

        runtime.record_compact_anchor(target_x, att_w);
        apply_bubble_rect(
            &bubble,
            &runtime,
            RectI32 {
                x: target_x,
                y: target_y,
                width: att_w,
                height: att_h,
            },
            scale,
        );
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_placement(target_x, target_y, true);
    }

    enforce_bubble_always_on_top(app);
    let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
    let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });
    Ok(())
}

pub fn toggle_sanim_visibility(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();

    let currently_visible = runtime.is_sanim_visible.load(Ordering::Acquire);
    if currently_visible {
        runtime.is_sanim_visible.store(false, Ordering::Release);
        runtime.is_panel_open.store(false, Ordering::Release);
        if !runtime.is_wayland_native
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
        let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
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

    runtime.close_generation.fetch_add(1, Ordering::AcqRel);

    let bubble = app
        .get_webview_window(BUBBLE_WINDOW_LABEL)
        .ok_or_else(|| "bubble_window not found".to_string())?;
    let panel = app
        .get_webview_window(PANEL_WINDOW_LABEL)
        .ok_or_else(|| "panel_window not found".to_string())?;

    // TOP-ATTACHED MODE (X11/XWayland & Windows): Expand `bubble_window` in place.
    if !runtime.is_wayland_native {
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
                runtime.record_compact_anchor(cur_rect.x, cur_rect.width);
                cur_rect.x + cur_rect.width / 2
            };

            if let Some(geo) =
                resolve_top_monitor_geometry(app, &bubble, compact_cx, cur_rect.y + 16)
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

        let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(true));

        return Ok(PanelOpenPayload {
            origin: PanelOrigin::TopLeft,
            pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        });
    }

    // NATIVE WAYLAND MODE: Keep portrait `panel_window` behavior intact without positioning calls.
    runtime.is_island_expanded.store(false, Ordering::Release);
    runtime.is_island_collapsing.store(false, Ordering::Release);
    let chosen_origin = PanelOrigin::BottomRight;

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
    let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(true));

    let _ = panel.show();
    enforce_panel_always_on_top(app);
    enforce_bubble_always_on_top(app);
    let _ = panel.set_focus();

    Ok(payload)
}

pub fn close_panel_due_to_blur(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if runtime.is_panel_open.load(Ordering::Acquire) {
        runtime.mark_blur_close();
    }
    request_close_panel(app);
}

pub fn request_close_panel(app: &AppHandle) {
    let runtime = app.state::<WindowRuntimeState>();
    if !runtime.is_panel_open.swap(false, Ordering::AcqRel) {
        return;
    }

    let gen = runtime.close_generation.fetch_add(1, Ordering::AcqRel) + 1;

    if !runtime.is_wayland_native && runtime.is_island_expanded.load(Ordering::Acquire) {
        runtime.is_island_collapsing.store(true, Ordering::Release);
        let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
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
    let _ = app.emit("sanim://bubble-state", runtime.bubble_state_payload(false));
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
    runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire))
}

#[tauri::command]
pub fn get_panel_shell_state(app: AppHandle) -> PanelShellSnapshot {
    let runtime = app.state::<WindowRuntimeState>();
    let origin = runtime
        .latest_origin
        .lock()
        .map(|g| *g)
        .unwrap_or_default();
    let is_wayland_panel_open =
        runtime.is_wayland_native && runtime.is_panel_open.load(Ordering::Acquire);
    PanelShellSnapshot {
        is_open: is_wayland_panel_open,
        is_pinned: runtime.is_panel_pinned.load(Ordering::Acquire),
        origin,
        is_wayland: runtime.is_wayland_native,
    }
}

#[tauri::command]
pub fn begin_bubble_pointer(app: AppHandle, _reduced_motion: Option<bool>) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.bubble_pointer_active.store(true, Ordering::Release);

    if runtime.is_wayland_native {
        return;
    }

    if runtime.is_island_expanded.load(Ordering::Acquire)
        || runtime.is_island_collapsing.load(Ordering::Acquire)
    {
        return;
    }

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let Some((rect, scale)) = get_bubble_rect(&bubble, &runtime) {
            if let Ok(mut guard) = runtime.drag_anchor.lock() {
                *guard = Some(DragAnchor {
                    start_win_x: rect.x,
                    start_win_y: rect.y,
                    start_win_w: rect.width,
                    scale_factor: scale,
                });
            }
        }
    }
}

#[tauri::command]
pub fn update_bubble_drag(app: AppHandle, delta_x: f64, delta_y: f64) -> BubbleDragStatus {
    let runtime = app.state::<WindowRuntimeState>();

    if runtime.is_wayland_native {
        return BubbleDragStatus {
            is_top_attached: false,
        };
    }

    if runtime.is_island_expanded.load(Ordering::Acquire)
        || runtime.is_island_collapsing.load(Ordering::Acquire)
    {
        return BubbleDragStatus {
            is_top_attached: true,
        };
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return BubbleDragStatus {
            is_top_attached: true,
        };
    };

    let anchor_opt = runtime.drag_anchor.lock().ok().and_then(|g| *g);
    if let Some(anchor) = anchor_opt {
        let raw_x = anchor.start_win_x + (delta_x * anchor.scale_factor).round() as i32;
        let raw_y = anchor.start_win_y + (delta_y * anchor.scale_factor).round() as i32;
        let probe_cx = raw_x.saturating_add(anchor.start_win_w / 2);

        if let Some(geo) = resolve_top_monitor_geometry(&app, &bubble, probe_cx, raw_y) {
            let win_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * geo.scale_factor).round() as i32;
            let win_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * geo.scale_factor).round() as i32;
            let (target_x, target_y) = clamp_top_position(
                raw_x,
                win_w,
                geo.work_area.x,
                geo.work_area.y,
                geo.work_area.width,
            );

            runtime.record_compact_anchor(target_x, win_w);
            let cur_size = runtime
                .last_bubble_rect
                .lock()
                .ok()
                .and_then(|g| *g)
                .map(|r| (r.width, r.height));
            if cur_size == Some((win_w, win_h)) {
                apply_bubble_position_only(&bubble, &runtime, target_x, target_y);
            } else {
                apply_bubble_rect(
                    &bubble,
                    &runtime,
                    RectI32 {
                        x: target_x,
                        y: target_y,
                        width: win_w,
                        height: win_h,
                    },
                    geo.scale_factor,
                );
            }
        }
    }

    BubbleDragStatus {
        is_top_attached: true,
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
        // Strict <= 5px click: toggle expanded top panel (or portrait panel on native Wayland).
        if runtime.is_panel_open.load(Ordering::Acquire) {
            request_close_panel(&app);
        } else if !runtime.was_closed_by_blur_recently() {
            let _ = open_panel(&app);
        }
        return;
    }

    enforce_bubble_always_on_top(&app);
    if runtime.is_wayland_native {
        return;
    }

    let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) else {
        return;
    };
    let Some((bubble_rect, fallback_scale)) = get_bubble_rect(&bubble, &runtime) else {
        return;
    };

    let probe_cx = bubble_rect.x + bubble_rect.width / 2;
    if let Some(geo) = resolve_top_monitor_geometry(&app, &bubble, probe_cx, bubble_rect.y) {
        let eff_scale = if geo.scale_factor > 0.0 {
            geo.scale_factor
        } else {
            fallback_scale
        };
        let win_w = (BUBBLE_ATTACHED_WIDTH_LOGICAL * eff_scale).round() as i32;
        let win_h = (BUBBLE_ATTACHED_HEIGHT_LOGICAL * eff_scale).round() as i32;
        let (target_x, target_y) = clamp_top_position(
            bubble_rect.x,
            win_w,
            geo.work_area.x,
            geo.work_area.y,
            geo.work_area.width,
        );
        runtime.record_compact_anchor(target_x, win_w);
        if bubble_rect.width == win_w && bubble_rect.height == win_h {
            apply_bubble_position_only(&bubble, &runtime, target_x, target_y);
        } else {
            apply_bubble_rect(
                &bubble,
                &runtime,
                RectI32 {
                    x: target_x,
                    y: target_y,
                    width: win_w,
                    height: win_h,
                },
                eff_scale,
            );
        }
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_placement(target_x, target_y, true);
    } else {
        let store = app.state::<StateStore>();
        let _ = store.save_bubble_placement(bubble_rect.x, bubble_rect.y, true);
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
    if pinned && runtime.is_panel_open.load(Ordering::Acquire) && runtime.is_wayland_native {
        enforce_panel_always_on_top(&app);
    }
    enforce_bubble_always_on_top(&app);
    let _ = app.emit(
        "sanim://bubble-state",
        runtime.bubble_state_payload(runtime.is_panel_open.load(Ordering::Acquire)),
    );
    let store = app.state::<StateStore>();
    let _ = store.save_panel_pinned(pinned);
    Ok(pinned)
}

pub fn emit_mascot_success(app: &AppHandle) {
    let _ = app.emit("sanim://mascot-success", ());
}

#[tauri::command]
pub fn set_dialog_guard(app: AppHandle, active: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.dialog_open.store(active, Ordering::Release);
    if !active && runtime.is_panel_open.load(Ordering::Acquire) {
        if !runtime.is_wayland_native && runtime.is_island_expanded.load(Ordering::Acquire) {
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
    fn test_clamp_top_position_locks_y_and_clamps_x_within_work_area() {
        // Inside work area: x preserved, y locked to area_y
        assert_eq!(clamp_top_position(500, 360, 0, 44, 1920), (500, 44));

        // Dragged past left edge: clamps to area_x
        assert_eq!(clamp_top_position(-150, 360, 0, 44, 1920), (0, 44));

        // Dragged past right edge: clamps to area_x + area_w - win_w
        assert_eq!(clamp_top_position(1800, 360, 0, 44, 1920), (1560, 44));

        // Secondary monitor with negative x and different top bar y, plus off-screen saved x
        assert_eq!(clamp_top_position(-2100, 360, -1920, 28, 1920), (-1920, 28));
        assert_eq!(clamp_top_position(2400, 360, -1920, 28, 1920), (-360, 28));

        // Degenerate narrow work area smaller than win_w does not panic
        assert_eq!(clamp_top_position(50, 360, 10, 32, 200), (10, 32));
    }

    #[test]
    fn test_top_center_position_for_tray_reset_and_first_run() {
        assert_eq!(top_center_position(360, 0, 44, 1920), (780, 44));
        assert_eq!(top_center_position(360, 1920, 0, 2560), (1920 + 1100, 0));
    }

    #[test]
    fn test_multi_monitor_drag_clamps_outer_edges_and_follows_target_work_area_top() {
        let mon_left = MonitorGeometry {
            full_rect: RectI32 {
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
            },
            work_area: RectI32 {
                x: 0,
                y: 44,
                width: 1920,
                height: 1036,
            },
            scale_factor: 1.0,
        };
        let mon_right = MonitorGeometry {
            full_rect: RectI32 {
                x: 1920,
                y: 120,
                width: 1920,
                height: 1080,
            },
            work_area: RectI32 {
                x: 1920,
                y: 152,
                width: 1920,
                height: 1048,
            },
            scale_factor: 1.0,
        };
        let monitors = [mon_left, mon_right];

        // Dragging past left outer edge stays on mon_left and clamps x to 0, y to 44
        let chosen_left = select_monitor_for_top_drag(&monitors, -300, 44).unwrap();
        assert_eq!(chosen_left, mon_left);
        assert_eq!(
            clamp_top_position(
                -480,
                360,
                chosen_left.work_area.x,
                chosen_left.work_area.y,
                chosen_left.work_area.width
            ),
            (0, 44)
        );

        // Sliding horizontally onto vertically-offset mon_right switches y to mon_right.work_area.y (152)
        let chosen_right = select_monitor_for_top_drag(&monitors, 2100, 44).unwrap();
        assert_eq!(chosen_right, mon_right);
        assert_eq!(
            clamp_top_position(
                1950,
                360,
                chosen_right.work_area.x,
                chosen_right.work_area.y,
                chosen_right.work_area.width
            ),
            (1950, 152)
        );

        // Dragging past right outer edge stays fully on mon_right
        let chosen_far_right = select_monitor_for_top_drag(&monitors, 4200, 152).unwrap();
        assert_eq!(chosen_far_right, mon_right);
        assert_eq!(
            clamp_top_position(
                4100,
                360,
                chosen_far_right.work_area.x,
                chosen_far_right.work_area.y,
                chosen_far_right.work_area.width
            ),
            (1920 + 1920 - 360, 152)
        );
    }

    #[test]
    fn test_slime_alpha_shape_rects_360x74_hits_body_and_skips_transparent_areas() {
        let rects = build_slime_alpha_shape_rects(360, 74);
        assert!(!rects.is_empty());

        let contains = |px: i32, py: i32| rects.iter().any(|r| r.contains_point(px, py));

        // Top anchor and calm central eye area are clickable
        assert!(contains(180, 0));
        assert!(contains(180, 38));

        // Upper strand hole and transparent lower areas pass clicks through
        assert!(!contains(168, 12));
        assert!(!contains(20, 70));
        assert!(!contains(180, 70));
        assert!(!contains(340, 70));
    }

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
    fn test_top_panel_640x340_fits_1080p_at_150_percent_with_44px_top_panel() {
        let scale: f64 = 1.5;
        let work_area = RectI32 {
            x: 0,
            y: 66,
            width: 1920,
            height: 1080 - 66 - 72,
        };

        let centered = compute_top_island_expanded_placement(960, work_area, scale);
        assert_eq!(centered.rect.y, work_area.y);
        assert_eq!(centered.rect.width, (640.0 * scale).round() as i32);
        assert_eq!(centered.rect.height, (340.0 * scale).round() as i32);
        assert!(centered.rect.y + centered.rect.height <= work_area.y + work_area.height);
        assert!(centered.compact_offset_logical_x.abs() < 0.01);

        let corner = compute_top_island_expanded_placement(201, work_area, scale);
        assert_eq!(corner.rect.x, work_area.x);
        assert_eq!(corner.rect.y, work_area.y);
        assert!(corner.compact_offset_logical_x < -100.0);
    }

    #[test]
    fn test_panel_placement_near_both_corners_clamps_on_screen_and_close_restores_same_x() {
        let work_area = RectI32 {
            x: 0,
            y: 36,
            width: 1920,
            height: 1044,
        };
        let compact_w = BUBBLE_ATTACHED_WIDTH_LOGICAL as i32;
        let compact_h = BUBBLE_ATTACHED_HEIGHT_LOGICAL as i32;

        // 1. Flush left corner (x = 0) and near-left corner (x = 24)
        for &saved_x in &[0, 24] {
            let runtime = WindowRuntimeState::new(false, true);
            runtime.record_compact_anchor(saved_x, compact_w);
            let compact_cx = runtime.island_compact_center_x.lock().unwrap().unwrap();

            let expanded = compute_top_island_expanded_placement(compact_cx, work_area, 1.0);
            assert_eq!(expanded.rect.x, work_area.x);
            assert_eq!(expanded.rect.y, work_area.y);
            assert_eq!(expanded.rect.width, 640);
            assert_eq!(expanded.rect.height, 340);
            assert!(expanded.rect.x >= work_area.x);
            assert!(expanded.rect.x + expanded.rect.width <= work_area.x + work_area.width);

            let anchor_x = runtime.island_compact_x.lock().unwrap().unwrap();
            let restored = compute_top_island_collapsed_rect(anchor_x, work_area, 1.0);
            assert_eq!(restored.x, saved_x);
            assert_eq!(restored.y, work_area.y);
            assert_eq!(restored.width, compact_w);
            assert_eq!(restored.height, compact_h);
        }

        // 2. Flush right corner (x = 1560) and near-right corner (x = 1518)
        for &saved_x in &[work_area.width - compact_w, work_area.width - compact_w - 42] {
            let runtime = WindowRuntimeState::new(false, true);
            runtime.record_compact_anchor(saved_x, compact_w);
            let compact_cx = runtime.island_compact_center_x.lock().unwrap().unwrap();

            let expanded = compute_top_island_expanded_placement(compact_cx, work_area, 1.0);
            assert_eq!(expanded.rect.x, work_area.x + work_area.width - 640);
            assert_eq!(expanded.rect.y, work_area.y);
            assert_eq!(expanded.rect.width, 640);
            assert_eq!(expanded.rect.height, 340);
            assert!(expanded.rect.x >= work_area.x);
            assert!(expanded.rect.x + expanded.rect.width <= work_area.x + work_area.width);

            let anchor_x = runtime.island_compact_x.lock().unwrap().unwrap();
            let restored = compute_top_island_collapsed_rect(anchor_x, work_area, 1.0);
            assert_eq!(restored.x, saved_x);
            assert_eq!(restored.y, work_area.y);
            assert_eq!(restored.width, compact_w);
            assert_eq!(restored.height, compact_h);
        }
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
    }
}
