pub mod clipboard;
pub mod i18n;
pub mod pomodoro;
pub mod screenshot;
pub mod shortcuts;
pub mod spike;
pub mod storage;
pub mod tray;
pub mod windows;

use clipboard::ClipboardManager;
use pomodoro::{
    get_pomodoro_state, pomodoro_pause, pomodoro_reset, pomodoro_start, update_pomodoro_config,
    PomodoroEngine,
};
use screenshot::{
    begin_region_snip, cancel_region_snip, capture_full_screen, complete_region_snip,
    get_frozen_snip_frame, restore_windows_after_capture, ScreenshotState,
};
use shortcuts::launch_shortcut;
use std::sync::atomic::Ordering;
use storage::{
    add_todo, complete_onboarding, copy_snippet_to_clipboard, delete_shortcut, delete_snippet,
    delete_todo, get_app_state, save_notes, set_autostart_preference, set_language, toggle_todo,
    update_theme, upsert_shortcut, upsert_snippet, StateStore,
};
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use windows::{
    begin_bubble_pointer, close_panel, close_panel_due_to_blur, confirm_collapse_top_island,
    confirm_hide_panel, end_bubble_pointer, enforce_bubble_always_on_top,
    enforce_panel_always_on_top, get_bubble_shell_state, get_panel_shell_state,
    initialize_windows_on_startup, request_close_panel, set_dialog_guard, set_panel_pinned,
    start_wayland_bubble_drag, toggle_panel, update_bubble_drag, VisibilityPayload,
    WindowRuntimeState, BUBBLE_WINDOW_LABEL, PANEL_WINDOW_LABEL, SNIP_OVERLAY_WINDOW_LABEL,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();

            let store = StateStore::load_or_init(&handle);
            let initial_snap = store.snapshot();
            let runtime = WindowRuntimeState::new(
                initial_snap.window.panel_pinned,
                initial_snap.window.top_attached,
            );
            let pomodoro = PomodoroEngine::new(initial_snap.pomodoro);
            let clipboard = ClipboardManager::new();
            let screenshot = ScreenshotState::new();

            app.manage(store);
            app.manage(runtime);
            app.manage(pomodoro);
            app.manage(clipboard);
            app.manage(screenshot);

            if let Err(err) = tray::setup_system_tray(&handle) {
                // Graceful fallback on minimal Linux/Wayland sessions without a StatusNotifier host.
                eprintln!("[sanim] System tray unavailable in current session: {err}");
            }

            if spike::is_webgl_spike_enabled() {
                if let Err(err) = spike::init_webgl_spike(&handle) {
                    eprintln!("[sanim] WebGL spike init failed: {err}");
                }
            } else {
                initialize_windows_on_startup(&handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let label = window.label();
            let app = window.app_handle();

            match event {
                WindowEvent::Focused(false) if label == PANEL_WINDOW_LABEL => {
                    let runtime = app.state::<WindowRuntimeState>();
                    let is_pinned = runtime.is_panel_pinned.load(Ordering::Acquire);
                    let bubble_clicked = runtime.bubble_pointer_active.load(Ordering::Acquire);
                    let dialog_open = runtime.dialog_open.load(Ordering::Acquire);
                    // Auto-hide unpinned panel on outside click without racing bubble clicks or OS file pickers.
                    if !is_pinned && !bubble_clicked && !dialog_open {
                        close_panel_due_to_blur(app);
                    } else if is_pinned && runtime.is_panel_open.load(Ordering::Acquire) {
                        // Keep pinned panel and bubble floating above newly focused apps.
                        enforce_panel_always_on_top(app);
                        enforce_bubble_always_on_top(app);
                    }
                }
                WindowEvent::Focused(false) if label == BUBBLE_WINDOW_LABEL => {
                    // SAFEGUARD #3: When top-attached Dynamic Island is expanded, auto-collapse on
                    // outside click ONLY when unpinned and NO file picker, color modal, pointer press,
                    // or screenshot capture is active. Never hide `bubble_window` itself on blur.
                    let ss_state = app.state::<ScreenshotState>();
                    if !ss_state.in_progress.load(Ordering::Acquire) {
                        let runtime = app.state::<WindowRuntimeState>();
                        let is_top = runtime.is_top_attached.load(Ordering::Acquire);
                        let is_open = runtime.is_panel_open.load(Ordering::Acquire);
                        let is_pinned = runtime.is_panel_pinned.load(Ordering::Acquire);
                        let pointer_active = runtime.bubble_pointer_active.load(Ordering::Acquire);
                        let dialog_open = runtime.dialog_open.load(Ordering::Acquire);

                        if is_top && is_open && !is_pinned && !pointer_active && !dialog_open {
                            close_panel_due_to_blur(app);
                        } else {
                            enforce_bubble_always_on_top(app);
                        }
                    }
                }
                WindowEvent::CloseRequested { api, .. }
                    if label == PANEL_WINDOW_LABEL || label == BUBBLE_WINDOW_LABEL =>
                {
                    // Persistent windows hide rather than destroy when OS sends window close.
                    api.prevent_close();
                    if label == PANEL_WINDOW_LABEL {
                        request_close_panel(app);
                    } else {
                        let _ = window.hide();
                        let runtime = app.state::<WindowRuntimeState>();
                        runtime.is_sanim_visible.store(false, Ordering::Release);
                        let _ = app.emit(
                            "sanim://visibility-changed",
                            VisibilityPayload { visible: false },
                        );
                    }
                }
                WindowEvent::Destroyed if label == SNIP_OVERLAY_WINDOW_LABEL => {
                    // Safety net if temporary snip overlay is closed externally by OS WM.
                    let ss_state = app.state::<ScreenshotState>();
                    if let Some(restore_pinned) = ss_state.release_if_overlay_destroyed() {
                        restore_windows_after_capture(app, restore_pinned);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_bubble_shell_state,
            get_panel_shell_state,
            begin_bubble_pointer,
            update_bubble_drag,
            start_wayland_bubble_drag,
            end_bubble_pointer,
            toggle_panel,
            close_panel,
            confirm_hide_panel,
            confirm_collapse_top_island,
            set_panel_pinned,
            set_dialog_guard,
            get_app_state,
            update_theme,
            complete_onboarding,
            set_autostart_preference,
            set_language,
            save_notes,
            add_todo,
            toggle_todo,
            delete_todo,
            upsert_snippet,
            delete_snippet,
            copy_snippet_to_clipboard,
            upsert_shortcut,
            delete_shortcut,
            launch_shortcut,
            get_pomodoro_state,
            pomodoro_start,
            pomodoro_pause,
            pomodoro_reset,
            update_pomodoro_config,
            capture_full_screen,
            begin_region_snip,
            get_frozen_snip_frame,
            complete_region_snip,
            cancel_region_snip,
            spike::spike_resize_top_window,
            spike::spike_set_input_shape,
            spike::spike_log_phase,
            spike::spike_capture_desktop,
            spike::spike_finish_report,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sanim application");
}
