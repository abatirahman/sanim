use crate::i18n::tray_labels;
use crate::storage::{Language, StateStore};
use crate::windows::{reset_bubble_to_primary_default, toggle_sanim_visibility};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};

const MENU_TOGGLE_VISIBILITY: &str = "toggle_visibility";
const MENU_RESET_BUBBLE: &str = "reset_bubble";
const MENU_QUIT: &str = "quit";

/// Handles to the tray menu items so their labels can be re-translated live when the
/// user switches language in Settings.
pub struct TrayMenuHandles {
    toggle: MenuItem<Wry>,
    reset: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}

pub fn setup_system_tray(app: &AppHandle) -> tauri::Result<()> {
    let lang = app.state::<StateStore>().snapshot().language;
    let labels = tray_labels(lang);

    let toggle_item = MenuItem::with_id(
        app,
        MENU_TOGGLE_VISIBILITY,
        labels.toggle,
        true,
        None::<&str>,
    )?;
    let reset_item = MenuItem::with_id(app, MENU_RESET_BUBBLE, labels.reset, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, labels.quit, true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&toggle_item, &reset_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("sanim-tray")
        .menu(&menu)
        .tooltip(labels.tooltip)
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            MENU_TOGGLE_VISIBILITY => {
                toggle_sanim_visibility(app_handle);
            }
            MENU_RESET_BUBBLE => {
                if let Err(err) = reset_bubble_to_primary_default(app_handle) {
                    eprintln!("[sanim] Reset bubble position failed: {err}");
                }
            }
            MENU_QUIT => {
                app_handle.exit(0);
            }
            _ => {}
        });

    if let Some(default_icon) = app.default_window_icon().cloned() {
        builder = builder.icon(default_icon);
    }

    builder.build(app)?;

    app.manage(TrayMenuHandles {
        toggle: toggle_item,
        reset: reset_item,
        quit: quit_item,
    });
    Ok(())
}

/// Re-labels the tray menu. A no-op when no tray exists (e.g. Wayland without a tray host).
pub fn apply_language(app: &AppHandle, lang: Language) {
    let Some(handles) = app.try_state::<TrayMenuHandles>() else {
        return;
    };
    let labels = tray_labels(lang);
    let _ = handles.toggle.set_text(labels.toggle);
    let _ = handles.reset.set_text(labels.reset);
    let _ = handles.quit.set_text(labels.quit);
}
