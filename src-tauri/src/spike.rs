use serde::{Deserialize, Serialize};
use std::io::BufWriter;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const SPIKE_WINDOW_LABEL: &str = "webgl_spike_window";

#[derive(Debug, Deserialize)]
struct ShapeSpec {
    w: i32,
    h: i32,
    rects: Vec<[i32; 4]>,
}

#[derive(Debug, Deserialize)]
struct SlimeShapes {
    compact: ShapeSpec,
    expanded340: ShapeSpec,
    expanded235: ShapeSpec,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputShapeAudit {
    pub shape_key: String,
    pub window_w: i32,
    pub window_h: i32,
    pub rect_count: usize,
    pub clickable_area_px2: i64,
    pub click_through_area_px2: i64,
    pub click_through_pct: f64,
    pub applied_x11_input_shape: bool,
}

fn get_slime_shapes() -> &'static SlimeShapes {
    static SHAPES: OnceLock<SlimeShapes> = OnceLock::new();
    SHAPES.get_or_init(|| {
        serde_json::from_str(include_str!("slime_shapes.json"))
            .expect("valid slime_shapes.json")
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpikeDesktopCaptureResult {
    pub path: String,
    pub crop_width: u32,
    pub crop_height: u32,
    pub win_x: i32,
    pub win_y: i32,
    pub win_w: i32,
    pub win_h: i32,
    pub scale_factor: f64,
}

pub fn is_webgl_spike_enabled() -> bool {
    std::env::var("SANIM_WEBGL_SPIKE")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

pub fn is_spike_autotest() -> bool {
    std::env::var("SANIM_SPIKE_AUTOTEST")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

fn resolve_work_area(app: &AppHandle, win: Option<&WebviewWindow>) -> (i32, i32, i32, i32, f64) {
    let mon = win
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| {
            app.available_monitors()
                .ok()
                .and_then(|mut v| v.drain(..).next())
        });

    if let Some(m) = mon {
        let scale = m.scale_factor();
        let eff_scale = if scale > 0.0 { scale } else { 1.0 };
        let wa = m.work_area();
        if wa.size.width > 0 && wa.size.height > 0 {
            return (
                wa.position.x,
                wa.position.y,
                wa.size.width as i32,
                wa.size.height as i32,
                eff_scale,
            );
        }
        let pos = m.position();
        let sz = m.size();
        return (pos.x, pos.y, sz.width as i32, sz.height as i32, eff_scale);
    }
    (0, 0, 1920, 1080, 1.0)
}

fn apply_top_centered_bounds(app: &AppHandle, win: &WebviewWindow, logical_w: f64, logical_h: f64) {
    let clamped_w = logical_w.clamp(260.0, 680.0);
    let clamped_h = logical_h.clamp(80.0, 340.0);
    let (wa_x, wa_y, wa_w, _wa_h, scale) = resolve_work_area(app, Some(win));

    let phys_w = (clamped_w * scale).round() as i32;
    let _phys_h = (clamped_h * scale).round() as i32;
    let phys_x = wa_x + (wa_w - phys_w) / 2;
    let phys_y = wa_y;

    #[cfg(target_os = "linux")]
    {
        let lx = (phys_x as f64 / scale).round() as i32;
        let ly = (phys_y as f64 / scale).round() as i32;
        let lw = clamped_w.round() as i32;
        let lh = clamped_h.round() as i32;
        let win_clone = win.clone();
        let _ = win.run_on_main_thread(move || {
            use gtk::prelude::{GtkWindowExt, WidgetExt};
            if let Ok(gtk_win) = win_clone.gtk_window() {
                gtk_win.set_keep_above(true);
                gtk_win.set_skip_taskbar_hint(true);
                gtk_win.set_skip_pager_hint(true);
                let geom = gtk::gdk::Geometry::new(
                    lw,
                    lh,
                    lw,
                    lh,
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
                gtk_win.set_size_request(lw, lh);
                gtk_win.resize(lw, lh);
                gtk_win.move_(lx, ly);
                if let Some(gdk_win) = gtk_win.window() {
                    gdk_win.move_resize(lx, ly, lw, lh);
                }
            }
        });
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = win.set_size(tauri::PhysicalSize::new(
            phys_w.max(1) as u32,
            phys_h.max(1) as u32,
        ));
        let _ = win.set_position(tauri::PhysicalPosition::new(phys_x, phys_y));
    }
}

pub fn init_webgl_spike(app: &AppHandle) -> Result<(), String> {
    if let Some(bubble) = app.get_webview_window(crate::windows::BUBBLE_WINDOW_LABEL) {
        let _ = bubble.destroy();
    }
    if let Some(panel) = app.get_webview_window(crate::windows::PANEL_WINDOW_LABEL) {
        let _ = panel.destroy();
    }

    let url = if is_spike_autotest() {
        "index.html?window=webgl_spike&autotest=1"
    } else {
        "index.html?window=webgl_spike"
    };

    let spike_win = WebviewWindowBuilder::new(app, SPIKE_WINDOW_LABEL, WebviewUrl::App(url.into()))
        .title("Sanim WebGL Spike")
        .inner_size(292.0, 116.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .visible(true)
        .build()
        .map_err(|e| format!("Failed to build webgl_spike_window: {e}"))?;

    apply_top_centered_bounds(app, &spike_win, 292.0, 116.0);
    let _ = apply_input_shape_to_window(&spike_win, "compact");
    let (wa_x, wa_y, wa_w, wa_h, scale) = resolve_work_area(app, Some(&spike_win));
    eprintln!(
        "[SANIM_SPIKE] INIT pid={} work_area=({},{},{}x{}) scale={:.2} autotest={}",
        std::process::id(),
        wa_x,
        wa_y,
        wa_w,
        wa_h,
        scale,
        is_spike_autotest()
    );
    Ok(())
}

fn apply_input_shape_to_window(win: &WebviewWindow, shape_key: &str) -> Result<InputShapeAudit, String> {
    let shapes = get_slime_shapes();
    let spec = match shape_key {
        "expanded340" => &shapes.expanded340,
        "expanded235" => &shapes.expanded235,
        _ => &shapes.compact,
    };

    let clickable: i64 = spec.rects.iter().map(|r| (r[2] as i64) * (r[3] as i64)).sum();
    let total: i64 = (spec.w as i64) * (spec.h as i64);
    let click_through = (total - clickable).max(0);
    let pct = if total > 0 {
        ((click_through as f64 / total as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    #[cfg(target_os = "linux")]
    let applied = {
        let rects_copy = spec.rects.clone();
        let win_clone = win.clone();
        let _ = win.run_on_main_thread(move || {
            use gtk::prelude::WidgetExt;
            if let Ok(gtk_win) = win_clone.gtk_window() {
                if let Some(gdk_win) = gtk_win.window() {
                    let cairo_rects: Vec<gtk::gdk::cairo::RectangleInt> = rects_copy
                        .iter()
                        .map(|r| gtk::gdk::cairo::RectangleInt::new(r[0], r[1], r[2], r[3]))
                        .collect();
                    let region = gtk::gdk::cairo::Region::create_rectangles(&cairo_rects);
                    gdk_win.input_shape_combine_region(&region, 0, 0);
                }
            }
        });
        true
    };

    #[cfg(not(target_os = "linux"))]
    let applied = false;

    Ok(InputShapeAudit {
        shape_key: shape_key.to_string(),
        window_w: spec.w,
        window_h: spec.h,
        rect_count: spec.rects.len(),
        clickable_area_px2: clickable,
        click_through_area_px2: click_through,
        click_through_pct: pct,
        applied_x11_input_shape: applied,
    })
}

#[tauri::command]
pub fn spike_set_input_shape(app: AppHandle, shape_key: String) -> Result<InputShapeAudit, String> {
    let win = app
        .get_webview_window(SPIKE_WINDOW_LABEL)
        .ok_or_else(|| "webgl_spike_window not found".to_string())?;
    apply_input_shape_to_window(&win, &shape_key)
}

#[tauri::command]
pub fn spike_resize_top_window(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let win = app
        .get_webview_window(SPIKE_WINDOW_LABEL)
        .ok_or_else(|| "webgl_spike_window not found".to_string())?;
    apply_top_centered_bounds(&app, &win, width, height);
    Ok(())
}

#[tauri::command]
pub fn spike_log_phase(phase: String) {
    eprintln!("[SANIM_SPIKE] PHASE={phase}");
}

#[tauri::command]
pub async fn spike_capture_desktop(
    app: AppHandle,
    tag: String,
) -> Result<SpikeDesktopCaptureResult, String> {
    let win = app
        .get_webview_window(SPIKE_WINDOW_LABEL)
        .ok_or_else(|| "webgl_spike_window not found".to_string())?;
    let pos = win.outer_position().map_err(|e| e.to_string())?;
    let sz = win.outer_size().map_err(|e| e.to_string())?;
    let scale = win.scale_factor().unwrap_or(1.0);

    let wx = pos.x;
    let wy = pos.y;
    let ww = sz.width as i32;
    let wh = sz.height as i32;

    tokio::task::spawn_blocking(move || {
        let monitors = xcap::Monitor::all().map_err(|e| format!("xcap monitor list failed: {e}"))?;
        let mon = monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .or_else(|| monitors.first())
            .ok_or_else(|| "No monitor found".to_string())?;

        let mx = mon.x().unwrap_or(0);
        let my = mon.y().unwrap_or(0);
        let img = mon
            .capture_image()
            .map_err(|e| format!("xcap capture_image failed: {e}"))?;
        let mw = img.width() as i32;
        let mh = img.height() as i32;
        let raw = img.into_raw();

        let pad = 36;
        let x0 = (wx - mx - pad).clamp(0, (mw - 1).max(0));
        let y0 = (wy - my - pad).clamp(0, (mh - 1).max(0));
        let x1 = (wx - mx + ww + pad).clamp(x0 + 1, mw.max(1));
        let y1 = (wy - my + wh + pad).clamp(y0 + 1, mh.max(1));
        let cw = (x1 - x0) as u32;
        let ch = (y1 - y0) as u32;

        let mut cropped = Vec::with_capacity((cw * ch * 4) as usize);
        for row in y0..y1 {
            let start = ((row * mw + x0) * 4) as usize;
            let end = start + (cw * 4) as usize;
            cropped.extend_from_slice(&raw[start..end]);
        }

        let safe_tag: String = tag
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
        let out_path = format!("/tmp/sanim-spike-{safe_tag}.png");
        let file = std::fs::File::create(&out_path).map_err(|e| e.to_string())?;
        let writer = BufWriter::new(file);
        let mut encoder = png::Encoder::new(writer, cw, ch);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut png_writer = encoder.write_header().map_err(|e| e.to_string())?;
        png_writer
            .write_image_data(&cropped)
            .map_err(|e| e.to_string())?;

        Ok(SpikeDesktopCaptureResult {
            path: out_path,
            crop_width: cw,
            crop_height: ch,
            win_x: wx,
            win_y: wy,
            win_w: ww,
            win_h: wh,
            scale_factor: scale,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn spike_finish_report(app: AppHandle, report_json: String) -> Result<(), String> {
    let out_path = "/tmp/sanim-webgl-spike-report.json";
    std::fs::write(out_path, report_json.as_bytes()).map_err(|e| e.to_string())?;
    eprintln!("[SANIM_SPIKE] REPORT_SAVED={out_path}");
    if is_spike_autotest() {
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(200));
            handle.exit(0);
        });
    }
    Ok(())
}
