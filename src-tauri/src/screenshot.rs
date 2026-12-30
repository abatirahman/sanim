use crate::clipboard::ClipboardManager;
use crate::storage::emit_toast;
use crate::windows::{
    emit_mascot_success, enforce_bubble_always_on_top, finalize_collapse_top_island, open_panel,
    VisibilityPayload, WindowRuntimeState, BUBBLE_WINDOW_LABEL, PANEL_WINDOW_LABEL,
    SNIP_OVERLAY_WINDOW_LABEL,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

const WINDOW_FADEOUT_DELAY_MS: u64 = 210;

pub struct FrozenSnipSession {
    pub rgba: Vec<u8>,
    pub phys_width: u32,
    pub phys_height: u32,
    pub scale_factor: f64,
    pub png_data_url: String,
    pub restore_pinned_panel: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrozenFramePayload {
    pub png_data_url: String,
    pub phys_width: u32,
    pub phys_height: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnipSelectionInput {
    pub css_x: f64,
    pub css_y: f64,
    pub css_width: f64,
    pub css_height: f64,
    pub viewport_width: f64,
    pub viewport_height: f64,
}

pub struct ScreenshotState {
    pub in_progress: AtomicBool,
    pub frozen_session: Mutex<Option<FrozenSnipSession>>,
}

impl Default for ScreenshotState {
    fn default() -> Self {
        Self::new()
    }
}

impl ScreenshotState {
    pub fn new() -> Self {
        Self {
            in_progress: AtomicBool::new(false),
            frozen_session: Mutex::new(None),
        }
    }

    pub fn release_if_overlay_destroyed(&self) -> Option<bool> {
        let mut restore_pinned = None;
        if let Ok(mut guard) = self.frozen_session.lock() {
            if let Some(sess) = guard.take() {
                restore_pinned = Some(sess.restore_pinned_panel);
            }
        }
        self.in_progress.store(false, Ordering::Release);
        restore_pinned
    }
}

struct CapturedMonitorFrame {
    rgba: Vec<u8>,
    phys_width: u32,
    phys_height: u32,
    monitor_x: i32,
    monitor_y: i32,
    scale_factor: f64,
}

/// Pure DPI-accurate RGBA region cropper.
/// Maps logical CSS coordinates `(css_x, css_y, css_width, css_height)` inside
/// `(viewport_width, viewport_height)` onto physical monitor pixels `(phys_width, phys_height)`.
pub fn crop_rgba_for_dpi(
    rgba: &[u8],
    phys_width: u32,
    phys_height: u32,
    scale_factor: f64,
    selection: &SnipSelectionInput,
) -> Result<(u32, u32, Vec<u8>), String> {
    if phys_width == 0 || phys_height == 0 {
        return Err("Invalid source frame dimensions.".to_string());
    }
    let expected = (phys_width as usize) * (phys_height as usize) * 4;
    if rgba.len() != expected {
        return Err("Source RGBA buffer length mismatch.".to_string());
    }

    let fallback_scale = if scale_factor > 0.1 { scale_factor } else { 1.0 };
    let scale_x = if selection.viewport_width > 1.0 {
        phys_width as f64 / selection.viewport_width
    } else {
        fallback_scale
    };
    let scale_y = if selection.viewport_height > 1.0 {
        phys_height as f64 / selection.viewport_height
    } else {
        fallback_scale
    };

    let x0 = (selection.css_x.max(0.0) * scale_x)
        .round()
        .clamp(0.0, (phys_width - 1) as f64) as u32;
    let y0 = (selection.css_y.max(0.0) * scale_y)
        .round()
        .clamp(0.0, (phys_height - 1) as f64) as u32;

    let max_w = phys_width.saturating_sub(x0);
    let max_h = phys_height.saturating_sub(y0);

    let crop_w = (selection.css_width.max(1.0) * scale_x)
        .round()
        .max(1.0)
        .min(max_w as f64) as u32;
    let crop_h = (selection.css_height.max(1.0) * scale_y)
        .round()
        .max(1.0)
        .min(max_h as f64) as u32;

    if crop_w == 0 || crop_h == 0 {
        return Err("Selection area is empty.".to_string());
    }

    let mut out = Vec::with_capacity((crop_w as usize) * (crop_h as usize) * 4);
    let src_stride = (phys_width as usize) * 4;
    let row_bytes = (crop_w as usize) * 4;
    let x_byte_offset = (x0 as usize) * 4;

    for row in 0..(crop_h as usize) {
        let src_start = ((y0 as usize) + row) * src_stride + x_byte_offset;
        let src_end = src_start + row_bytes;
        out.extend_from_slice(&rgba[src_start..src_end]);
    }

    Ok((crop_w, crop_h, out))
}

fn encode_rgba_to_png_data_url(width: u32, height: u32, rgba: &[u8]) -> Result<String, String> {
    let mut png_bytes = Vec::with_capacity((width as usize) * (height as usize) / 2);
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder
            .write_header()
            .map_err(|e| format!("PNG header encode error: {e}"))?;
        writer
            .write_image_data(rgba)
            .map_err(|e| format!("PNG payload encode error: {e}"))?;
    }
    let encoded = BASE64_STANDARD.encode(&png_bytes);
    Ok(format!("data:image/png;base64,{encoded}"))
}

fn capture_active_monitor_blocking(
    target_point: Option<(i32, i32)>,
) -> Result<CapturedMonitorFrame, String> {
    let monitors = xcap::Monitor::all().map_err(|e| format!("Screen capture init failed: {e}"))?;
    if monitors.is_empty() {
        return Err("No monitors detected for screen capture.".to_string());
    }

    let chosen = if let Some((px, py)) = target_point {
        xcap::Monitor::from_point(px, py).ok().or_else(|| {
            monitors
                .iter()
                .find(|m| {
                    let mx = m.x().unwrap_or(0);
                    let my = m.y().unwrap_or(0);
                    let mw = m.width().unwrap_or(0) as i32;
                    let mh = m.height().unwrap_or(0) as i32;
                    px >= mx && px < mx + mw && py >= my && py < my + mh
                })
                .cloned()
        })
    } else {
        None
    }
    .or_else(|| {
        monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .cloned()
    })
    .unwrap_or_else(|| monitors[0].clone());

    let monitor_x = chosen.x().unwrap_or(0);
    let monitor_y = chosen.y().unwrap_or(0);
    let scale_factor = chosen.scale_factor().unwrap_or(1.0) as f64;

    let image = chosen
        .capture_image()
        .map_err(|e| format!("Monitor capture failed: {e}"))?;
    let phys_width = image.width();
    let phys_height = image.height();
    let rgba = image.into_raw();

    Ok(CapturedMonitorFrame {
        rgba,
        phys_width,
        phys_height,
        monitor_x,
        monitor_y,
        scale_factor: if scale_factor > 0.1 {
            scale_factor
        } else {
            1.0
        },
    })
}

async fn hide_windows_for_capture(app: &AppHandle) -> (Option<(i32, i32)>, bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.cancel_active_snap();

    let was_panel_open = runtime.is_panel_open.swap(false, Ordering::AcqRel);
    let was_pinned = was_panel_open && runtime.is_panel_pinned.load(Ordering::Acquire);

    let mut target_point = None;
    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        if let (Ok(pos), Ok(size)) = (bubble.outer_position(), bubble.outer_size()) {
            target_point = Some((
                pos.x + (size.width as i32) / 2,
                pos.y + (size.height as i32) / 2,
            ));
        }
        let _ = bubble.hide();
    }

    if let Some(panel) = app.get_webview_window(PANEL_WINDOW_LABEL) {
        let _ = panel.hide();
    }

    // If the top-attached Dynamic Island was expanded and unpinned when starting capture,
    // reset its window rect back to compact 268x80 while hidden so restoring after capture
    // shows the compact symbiote cleanly (pinned islands re-expand via `open_panel` on restore).
    if !was_pinned
        && runtime.is_top_attached.load(Ordering::Acquire)
        && (runtime.is_island_expanded.load(Ordering::Acquire)
            || runtime.is_island_collapsing.load(Ordering::Acquire))
    {
        finalize_collapse_top_island(app);
    } else {
        let _ = app.emit(
            "sanim://bubble-state",
            runtime.bubble_state_payload(false, false),
        );
    }

    // Wait ~210ms for OS DWM / compositor window fade-out animations to complete
    tokio::time::sleep(Duration::from_millis(WINDOW_FADEOUT_DELAY_MS)).await;

    (target_point, was_pinned)
}

pub fn restore_windows_after_capture(app: &AppHandle, restore_pinned_panel: bool) {
    let runtime = app.state::<WindowRuntimeState>();
    runtime.is_sanim_visible.store(true, Ordering::Release);

    if let Some(bubble) = app.get_webview_window(BUBBLE_WINDOW_LABEL) {
        let _ = bubble.show();
    }
    enforce_bubble_always_on_top(app);
    let _ = app.emit("sanim://visibility-changed", VisibilityPayload { visible: true });

    if restore_pinned_panel {
        let _ = open_panel(app);
    }
}

/// Full Screen screenshot-to-clipboard pipeline (zero disk writes):
/// Hide windows -> ~210ms wait -> `xcap` monitor capture -> `arboard` raw RGBA clipboard write
/// -> restore `bubble_window` -> `SUCCESS` checkmark (900ms) + toast.
#[tauri::command]
pub async fn capture_full_screen(app: AppHandle) -> Result<(), String> {
    let ss_state = app.state::<ScreenshotState>();
    if ss_state
        .in_progress
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Ok(());
    }

    let (target_point, restore_pinned) = hide_windows_for_capture(&app).await;

    let capture_res =
        tokio::task::spawn_blocking(move || capture_active_monitor_blocking(target_point))
            .await
            .map_err(|e| format!("Capture worker panicked: {e}"))?;

    let outcome = match capture_res {
        Ok(frame) => {
            let clipboard = app.state::<ClipboardManager>();
            clipboard.write_rgba(frame.phys_width, frame.phys_height, &frame.rgba)
        }
        Err(err) => Err(err),
    };

    restore_windows_after_capture(&app, restore_pinned);
    ss_state.in_progress.store(false, Ordering::Release);

    match outcome {
        Ok(()) => {
            emit_mascot_success(&app);
            emit_toast(&app, "screenshot_ready");
            Ok(())
        }
        Err(err) => {
            eprintln!("[sanim] Screenshot failed: {err}");
            emit_toast(&app, "screenshot_failed");
            Err(err)
        }
    }
}

/// Region Snip step 1:
/// Hide windows -> ~210ms wait -> capture frozen monitor frame in memory -> spawn
/// temporary fullscreen `snip_overlay_window` displaying the dimmed frozen frame.
#[tauri::command]
pub async fn begin_region_snip(app: AppHandle) -> Result<(), String> {
    let ss_state = app.state::<ScreenshotState>();
    if ss_state
        .in_progress
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Ok(());
    }

    let (target_point, restore_pinned) = hide_windows_for_capture(&app).await;

    let prepared = tokio::task::spawn_blocking(move || -> Result<(CapturedMonitorFrame, String), String> {
        let frame = capture_active_monitor_blocking(target_point)?;
        let data_url =
            encode_rgba_to_png_data_url(frame.phys_width, frame.phys_height, &frame.rgba)?;
        Ok((frame, data_url))
    })
    .await
    .map_err(|e| format!("Region capture worker panicked: {e}"));

    let (frame, png_data_url) = match prepared {
        Ok(Ok(pair)) => pair,
        Ok(Err(err)) | Err(err) => {
            restore_windows_after_capture(&app, restore_pinned);
            ss_state.in_progress.store(false, Ordering::Release);
            eprintln!("[sanim] Region snip failed: {err}");
            emit_toast(&app, "snip_failed");
            return Err(err);
        }
    };

    let mon_x = frame.monitor_x;
    let mon_y = frame.monitor_y;
    let phys_w = frame.phys_width;
    let phys_h = frame.phys_height;

    if let Ok(mut guard) = ss_state.frozen_session.lock() {
        *guard = Some(FrozenSnipSession {
            rgba: frame.rgba,
            phys_width: phys_w,
            phys_height: phys_h,
            scale_factor: frame.scale_factor,
            png_data_url,
            restore_pinned_panel: restore_pinned,
        });
    }

    if let Some(existing) = app.get_webview_window(SNIP_OVERLAY_WINDOW_LABEL) {
        let _ = existing.close();
    }

    let runtime = app.state::<WindowRuntimeState>();
    let builder = WebviewWindowBuilder::new(
        &app,
        SNIP_OVERLAY_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=snip_overlay".into()),
    )
    .title("Sanim Region Snip")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(true);

    match builder.build() {
        Ok(overlay) => {
            if !runtime.is_wayland_native {
                let _ = overlay.set_position(PhysicalPosition::new(mon_x, mon_y));
                let _ = overlay.set_size(PhysicalSize::new(phys_w, phys_h));
            }
            let _ = overlay.set_fullscreen(true);
            let _ = overlay.set_focus();
            Ok(())
        }
        Err(err) => {
            if let Ok(mut guard) = ss_state.frozen_session.lock() {
                *guard = None;
            }
            restore_windows_after_capture(&app, restore_pinned);
            ss_state.in_progress.store(false, Ordering::Release);
            Err(format!("Failed to open snip_overlay_window: {err}"))
        }
    }
}

#[tauri::command]
pub fn get_frozen_snip_frame(app: AppHandle) -> Result<FrozenFramePayload, String> {
    let ss_state = app.state::<ScreenshotState>();
    let guard = ss_state
        .frozen_session
        .lock()
        .map_err(|_| "Screenshot mutex poisoned".to_string())?;
    let session = guard
        .as_ref()
        .ok_or_else(|| "No active frozen snip frame.".to_string())?;

    Ok(FrozenFramePayload {
        png_data_url: session.png_data_url.clone(),
        phys_width: session.phys_width,
        phys_height: session.phys_height,
        scale_factor: session.scale_factor,
    })
}

/// Region Snip step 2:
/// Crops the frozen RGBA buffer accounting for OS DPI scale factor, copies cropped
/// RGBA directly to `arboard` clipboard, closes overlay, restores `bubble_window`,
/// and triggers `SUCCESS` + toast.
#[tauri::command]
pub fn complete_region_snip(app: AppHandle, selection: SnipSelectionInput) -> Result<(), String> {
    let ss_state = app.state::<ScreenshotState>();
    let session = {
        let mut guard = ss_state
            .frozen_session
            .lock()
            .map_err(|_| "Screenshot mutex poisoned".to_string())?;
        guard.take()
    };

    let Some(session) = session else {
        if let Some(win) = app.get_webview_window(SNIP_OVERLAY_WINDOW_LABEL) {
            let _ = win.close();
        }
        restore_windows_after_capture(&app, false);
        ss_state.in_progress.store(false, Ordering::Release);
        return Err("Region snip session expired.".to_string());
    };

    let crop_result = crop_rgba_for_dpi(
        &session.rgba,
        session.phys_width,
        session.phys_height,
        session.scale_factor,
        &selection,
    )
    .and_then(|(w, h, cropped)| {
        let clipboard = app.state::<ClipboardManager>();
        clipboard.write_rgba(w, h, &cropped)
    });

    if let Some(win) = app.get_webview_window(SNIP_OVERLAY_WINDOW_LABEL) {
        let _ = win.close();
    }

    restore_windows_after_capture(&app, session.restore_pinned_panel);
    ss_state.in_progress.store(false, Ordering::Release);

    match crop_result {
        Ok(()) => {
            emit_mascot_success(&app);
            emit_toast(&app, "screenshot_ready");
            Ok(())
        }
        Err(err) => {
            eprintln!("[sanim] Region snip failed: {err}");
            emit_toast(&app, "snip_failed");
            Err(err)
        }
    }
}

#[tauri::command]
pub fn cancel_region_snip(app: AppHandle) {
    let ss_state = app.state::<ScreenshotState>();
    let restore_pinned = ss_state.release_if_overlay_destroyed().unwrap_or(false);

    if let Some(win) = app.get_webview_window(SNIP_OVERLAY_WINDOW_LABEL) {
        let _ = win.close();
    }

    restore_windows_after_capture(&app, restore_pinned);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_crop_rgba_for_dpi_scaling_125_and_200_percent() {
        // Simulate a 200% Retina/HiDPI capture: physical 400x200, CSS viewport 200x100
        let phys_w = 400u32;
        let phys_h = 200u32;
        let mut rgba = vec![0u8; (phys_w * phys_h * 4) as usize];

        // Paint physical pixel (100, 40) distinctly so we verify exact pixel origin
        let target_idx = ((40 * phys_w + 100) * 4) as usize;
        rgba[target_idx] = 42;
        rgba[target_idx + 1] = 99;
        rgba[target_idx + 2] = 210;
        rgba[target_idx + 3] = 255;

        let selection = SnipSelectionInput {
            css_x: 50.0,
            css_y: 20.0,
            css_width: 60.0,
            css_height: 30.0,
            viewport_width: 200.0,
            viewport_height: 100.0,
        };

        let (cw, ch, cropped) =
            crop_rgba_for_dpi(&rgba, phys_w, phys_h, 2.0, &selection).expect("crop 2x");
        assert_eq!(cw, 120);
        assert_eq!(ch, 60);
        assert_eq!(cropped.len(), (120 * 60 * 4) as usize);
        assert_eq!(&cropped[0..4], &[42, 99, 210, 255]);

        // Simulate 125% Windows DPI scaling with selection exceeding right/bottom edge
        let phys_125_w = 250u32;
        let phys_125_h = 125u32;
        let buf_125 = vec![255u8; (phys_125_w * phys_125_h * 4) as usize];
        let clamped_sel = SnipSelectionInput {
            css_x: 180.0,
            css_y: 90.0,
            css_width: 50.0, // Overflows 200x100 logical bounds -> should clamp cleanly
            css_height: 40.0,
            viewport_width: 200.0,
            viewport_height: 100.0,
        };

        let (cw2, ch2, _) =
            crop_rgba_for_dpi(&buf_125, phys_125_w, phys_125_h, 1.25, &clamped_sel)
                .expect("crop 1.25x clamped");
        // x0 = 180 * 1.25 = 225 -> max remaining width = 250 - 225 = 25
        // y0 = 90 * 1.25 = 113 -> max remaining height = 125 - 113 = 12
        assert_eq!(cw2, 25);
        assert_eq!(ch2, 12);
    }
}
