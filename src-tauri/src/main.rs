// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        let has_override = std::env::var_os("GDK_BACKEND").is_some();
        let on_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
        let has_xwayland = std::env::var("DISPLAY")
            .map(|v| !v.is_empty())
            .unwrap_or(false);

        if !has_override && on_wayland && has_xwayland {
            // Prefer XWayland on Linux Wayland sessions so top-edge positioning
            // and X11 alpha click-through work automatically from app launchers.
            std::env::set_var("GDK_BACKEND", "x11,wayland");
        }
    }

    sanim_lib::run()
}