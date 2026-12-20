use crate::storage::{CustomShortcut, ShortcutKind, StateStore};
use std::path::Path;
use std::process::{Command, Stdio};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

/// Normalizes a user-entered Web URL for non-technical users:
/// automatically prepends `https://` when scheme is omitted and blocks unsafe schemes.
pub fn normalize_web_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Please enter a website address.".to_string());
    }

    let lower = trimmed.to_lowercase();
    if lower.starts_with("javascript:") || lower.starts_with("data:") || lower.starts_with("vbscript:")
    {
        return Err("Unsupported URL scheme.".to_string());
    }

    if lower.starts_with("http://") || lower.starts_with("https://") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("https://{trimmed}"))
    }
}

#[cfg(target_os = "linux")]
fn command_exists_in_path(binary: &str) -> bool {
    let Some(path_var) = std::env::var_os("PATH") else {
        return false;
    };
    std::env::split_paths(&path_var).any(|dir| {
        let full = dir.join(binary);
        full.is_file()
    })
}

#[cfg(target_os = "linux")]
fn spawn_first_available_linux(candidates: &[&str], label: &str) -> Result<(), String> {
    for bin in candidates {
        if command_exists_in_path(bin) {
            Command::new(bin)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| format!("Failed to start {bin}: {e}"))?;
            return Ok(());
        }
    }
    Err(format!(
        "No {label} app found on this Linux system (checked: {}).",
        candidates.join(", ")
    ))
}

fn launch_preset(app: &AppHandle, preset: &str) -> Result<(), String> {
    match preset {
        "calculator" => {
            #[cfg(target_os = "windows")]
            {
                let _ = app;
                Command::new("calc.exe")
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .map_err(|e| format!("Failed to launch Calculator: {e}"))?;
                Ok(())
            }
            #[cfg(target_os = "linux")]
            {
                let _ = app;
                spawn_first_available_linux(
                    &[
                        "kcalc",
                        "gnome-calculator",
                        "galculator",
                        "mate-calc",
                        "xfce4-calculator",
                        "qalculate-gtk",
                    ],
                    "Calculator",
                )
            }
            #[cfg(not(any(target_os = "windows", target_os = "linux")))]
            {
                let _ = app;
                Err("Calculator preset is supported on Windows and Linux.".to_string())
            }
        }
        "camera" => {
            #[cfg(target_os = "windows")]
            {
                app.opener()
                    .open_url("microsoft.windows.camera:", None::<&str>)
                    .map_err(|e| format!("Failed to open Windows Camera: {e}"))
            }
            #[cfg(target_os = "linux")]
            {
                let _ = app;
                spawn_first_available_linux(
                    &["kamoso", "snapshot", "cheese", "guvcview", "camorama"],
                    "Camera",
                )
            }
            #[cfg(not(any(target_os = "windows", target_os = "linux")))]
            {
                let _ = app;
                Err("Camera preset is supported on Windows and Linux.".to_string())
            }
        }
        "files" => {
            let home_dir = app
                .path()
                .home_dir()
                .unwrap_or_else(|_| std::env::current_dir().unwrap_or_default());
            let home_str = home_dir.to_string_lossy().to_string();
            app.opener()
                .open_path(&home_str, None::<&str>)
                .map_err(|e| format!("Failed to open File Manager: {e}"))
        }
        other => Err(format!("Unknown OS preset: {other}")),
    }
}

fn launch_local_path(app: &AppHandle, target: &str) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Shortcut path is empty.".to_string());
    }

    let path = Path::new(trimmed);
    if !path.exists() {
        return Err(format!("Path does not exist: {trimmed}"));
    }

    #[cfg(target_os = "linux")]
    if trimmed.ends_with(".desktop") && command_exists_in_path("gio") {
        if Command::new("gio")
            .arg("launch")
            .arg(trimmed)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
    }

    app.opener()
        .open_path(trimmed, None::<&str>)
        .map_err(|e| format!("Failed to open {trimmed}: {e}"))
}

pub fn execute_shortcut(app: &AppHandle, shortcut: &CustomShortcut) -> Result<(), String> {
    match shortcut.kind {
        ShortcutKind::Preset => launch_preset(app, shortcut.target.trim()),
        ShortcutKind::Url => {
            let url = normalize_web_url(&shortcut.target)?;
            app.opener()
                .open_url(&url, None::<&str>)
                .map_err(|e| format!("Failed to open browser URL: {e}"))
        }
        ShortcutKind::LocalPath => launch_local_path(app, &shortcut.target),
    }
}

#[tauri::command]
pub fn launch_shortcut(app: AppHandle, id: String) -> Result<(), String> {
    let store = app.state::<StateStore>();
    let snap = store.snapshot();
    let shortcut = snap
        .custom_shortcuts
        .iter()
        .find(|s| s.id == id)
        .ok_or_else(|| "Shortcut not found.".to_string())?;
    execute_shortcut(&app, shortcut)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_web_url_for_everyday_users() {
        assert_eq!(
            normalize_web_url("web.whatsapp.com").unwrap(),
            "https://web.whatsapp.com"
        );
        assert_eq!(
            normalize_web_url("https://calendar.google.com").unwrap(),
            "https://calendar.google.com"
        );
        assert!(normalize_web_url("javascript:alert(1)").is_err());
        assert!(normalize_web_url("   ").is_err());
    }
}
