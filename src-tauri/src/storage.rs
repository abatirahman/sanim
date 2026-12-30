use crate::clipboard::ClipboardManager;
use crate::windows::emit_mascot_success;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(default)]
pub struct PersistedWindowState {
    pub bubble_x: Option<i32>,
    pub bubble_y: Option<i32>,
    pub panel_pinned: bool,
    pub top_attached: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
    Custom,
}

impl Default for ThemeMode {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    /// English (default)
    #[default]
    En,
    /// Bahasa Indonesia
    Id,
}

/// Fresh, clean modern blue used as the default accent color.
pub const DEFAULT_ACCENT: &str = "#3b82f6";
/// Previous defaults that are migrated to `DEFAULT_ACCENT` on load.
const LEGACY_ACCENTS: [&str; 2] = ["#6366f1", "#957777"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ThemeState {
    pub mode: ThemeMode,
    pub accent_color: String,
    pub panel_bg_color: String,
    pub panel_opacity: f32,
    pub bubble_size: u32,
}

impl Default for ThemeState {
    fn default() -> Self {
        Self {
            mode: ThemeMode::Dark,
            accent_color: DEFAULT_ACCENT.to_string(),
            panel_bg_color: "#12141c".to_string(),
            panel_opacity: 0.94,
            bubble_size: 52,
        }
    }
}

impl ThemeState {
    pub fn sanitized(mut self) -> Self {
        self.panel_opacity = if self.panel_opacity.is_finite() {
            self.panel_opacity.clamp(0.65, 1.0)
        } else {
            0.94
        };
        self.bubble_size = self.bubble_size.clamp(48, 56);
        self.accent_color = sanitize_hex_color(&self.accent_color, DEFAULT_ACCENT);
        self.panel_bg_color = sanitize_hex_color(&self.panel_bg_color, "#12141c");
        self
    }
}

fn sanitize_hex_color(input: &str, fallback: &str) -> String {
    let trimmed = input.trim();
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit())
    {
        trimmed.to_lowercase()
    } else {
        fallback.to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TodoItem {
    pub id: String,
    pub text: String,
    pub completed: bool,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SnippetItem {
    pub id: String,
    pub title: String,
    pub content: String,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct PomodoroSettings {
    pub focus_minutes: u32,
    pub break_minutes: u32,
    pub chime_enabled: bool,
}

impl Default for PomodoroSettings {
    fn default() -> Self {
        Self {
            focus_minutes: 25,
            break_minutes: 5,
            chime_enabled: true,
        }
    }
}

impl PomodoroSettings {
    pub fn sanitized(mut self) -> Self {
        self.focus_minutes = self.focus_minutes.clamp(1, 180);
        self.break_minutes = self.break_minutes.clamp(1, 60);
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ShortcutKind {
    Preset,
    Url,
    LocalPath,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CustomShortcut {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub kind: ShortcutKind,
    /// For `Preset`: `"calculator" | "camera" | "files"`.
    /// For `Url`: full `https://...` URL.
    /// For `LocalPath`: absolute file or folder path.
    pub target: String,
}

pub fn default_shortcuts() -> Vec<CustomShortcut> {
    vec![
        CustomShortcut {
            id: "preset-calculator".to_string(),
            name: "Calculator".to_string(),
            icon: "🧮".to_string(),
            kind: ShortcutKind::Preset,
            target: "calculator".to_string(),
        },
        CustomShortcut {
            id: "preset-camera".to_string(),
            name: "Camera".to_string(),
            icon: "📷".to_string(),
            kind: ShortcutKind::Preset,
            target: "camera".to_string(),
        },
        CustomShortcut {
            id: "preset-files".to_string(),
            name: "Files".to_string(),
            icon: "📁".to_string(),
            kind: ShortcutKind::Preset,
            target: "files".to_string(),
        },
    ]
}

/// Complete persisted application state stored atomically in `<app_config_dir>/state.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PersistedState {
    pub window: PersistedWindowState,
    pub theme: ThemeState,
    pub language: Language,
    pub onboarding_completed: bool,
    pub autostart_enabled: bool,
    pub notes: String,
    pub todos: Vec<TodoItem>,
    pub snippets: Vec<SnippetItem>,
    pub pomodoro: PomodoroSettings,
    pub custom_shortcuts: Vec<CustomShortcut>,
}

impl Default for PersistedState {
    fn default() -> Self {
        Self {
            window: PersistedWindowState::default(),
            theme: ThemeState::default(),
            language: Language::default(),
            onboarding_completed: false,
            autostart_enabled: false,
            notes: String::new(),
            todos: Vec::new(),
            snippets: Vec::new(),
            pomodoro: PomodoroSettings::default(),
            custom_shortcuts: default_shortcuts(),
        }
    }
}

impl PersistedState {
    pub fn sanitized(mut self) -> Self {
        self.theme = self.theme.sanitized();
        self.pomodoro = self.pomodoro.sanitized();
        self
    }

    /// One-time upgrade of old default accent colors to the current default. Only applied
    /// when loading from disk, so a user can still pick any color afterwards.
    fn migrate_legacy_defaults(mut self) -> Self {
        let accent = self.theme.accent_color.to_lowercase();
        if LEGACY_ACCENTS.contains(&accent.as_str()) {
            self.theme.accent_color = DEFAULT_ACCENT.to_string();
        }
        self
    }
}

pub struct StateStore {
    path: PathBuf,
    inner: Mutex<PersistedState>,
}

impl StateStore {
    pub fn load_or_init(app: &AppHandle) -> Self {
        let dir = app
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("com.sanim.desktop"));

        if let Err(err) = fs::create_dir_all(&dir) {
            eprintln!("[sanim] Warning: failed to create config dir {:?}: {err}", dir);
        }

        let path = dir.join("state.json");
        Self::load_from_path(path)
    }

    pub fn load_from_path(path: PathBuf) -> Self {
        let loaded = Self::read_from_disk(&path)
            .map(PersistedState::sanitized)
            .map(PersistedState::migrate_legacy_defaults)
            .unwrap_or_default();

        Self {
            path,
            inner: Mutex::new(loaded),
        }
    }

    fn read_from_disk(path: &Path) -> Option<PersistedState> {
        let raw = fs::read_to_string(path).ok()?;
        match serde_json::from_str::<PersistedState>(&raw) {
            Ok(parsed) => Some(parsed),
            Err(err) => {
                eprintln!("[sanim] Corrupt state.json detected, falling back to defaults: {err}");
                None
            }
        }
    }

    /// Crash-safe atomic write: write to `state.json.tmp`, flush + fsync, drop handle,
    /// then atomically rename over `state.json`.
    pub fn write_atomic(path: &Path, state: &PersistedState) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
        }

        let tmp_path = path.with_extension("json.tmp");
        let serialized = serde_json::to_vec_pretty(state)
            .map_err(|e| format!("serialize state.json failed: {e}"))?;

        {
            let mut file =
                File::create(&tmp_path).map_err(|e| format!("create tmp state failed: {e}"))?;
            file.write_all(&serialized)
                .map_err(|e| format!("write tmp state failed: {e}"))?;
            file.flush()
                .map_err(|e| format!("flush tmp state failed: {e}"))?;
            let _ = file.sync_all();
        } // Close file handle before rename (essential on Windows NTFS).

        fs::rename(&tmp_path, path).map_err(|e| format!("atomic rename state.json failed: {e}"))
    }

    pub fn snapshot(&self) -> PersistedState {
        self.inner
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    pub fn mutate_and_persist<F>(&self, mutator: F) -> Result<PersistedState, String>
    where
        F: FnOnce(&mut PersistedState),
    {
        let updated = {
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "StateStore mutex poisoned".to_string())?;
            mutator(&mut guard);
            *guard = guard.clone().sanitized();
            guard.clone()
        };

        Self::write_atomic(&self.path, &updated)?;
        Ok(updated)
    }

    pub fn window_state(&self) -> PersistedWindowState {
        self.inner
            .lock()
            .map(|guard| guard.window.clone())
            .unwrap_or_default()
    }

    pub fn save_bubble_position(&self, x: i32, y: i32) -> Result<(), String> {
        self.save_bubble_placement(x, y, false)
    }

    pub fn save_bubble_placement(
        &self,
        x: i32,
        y: i32,
        top_attached: bool,
    ) -> Result<(), String> {
        self.mutate_and_persist(|state| {
            state.window.bubble_x = Some(x);
            state.window.bubble_y = Some(y);
            state.window.top_attached = top_attached;
        })
        .map(|_| ())
    }

    pub fn save_panel_pinned(&self, pinned: bool) -> Result<(), String> {
        self.mutate_and_persist(|state| {
            state.window.panel_pinned = pinned;
        })
        .map(|_| ())
    }
}

fn sync_os_autostart(app: &AppHandle, enabled: bool) {
    let autolaunch = app.autolaunch();
    let result = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    if let Err(err) = result {
        eprintln!("[sanim] Autostart OS registration notice: {err}");
    }
}

pub fn broadcast_state(app: &AppHandle, state: &PersistedState) {
    let _ = app.emit("sanim://state-updated", state);
}

#[tauri::command]
pub fn get_app_state(app: AppHandle) -> PersistedState {
    let store = app.state::<StateStore>();
    let mut snap = store.snapshot();
    // Reconcile actual OS autostart state when queryable without overwriting onboarding choice on error.
    if let Ok(os_enabled) = app.autolaunch().is_enabled() {
        snap.autostart_enabled = os_enabled;
    }
    snap
}

#[tauri::command]
pub fn update_theme(app: AppHandle, theme: ThemeState) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.theme = theme.sanitized();
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn complete_onboarding(
    app: AppHandle,
    mode: ThemeMode,
    autostart_enabled: bool,
    language: Option<Language>,
) -> Result<PersistedState, String> {
    sync_os_autostart(&app, autostart_enabled);

    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        if let Some(lang) = language {
            state.language = lang;
        }
        state.theme.mode = mode;
        if mode == ThemeMode::Light && state.theme.panel_bg_color == "#12141c" {
            state.theme.panel_bg_color = "#f8fafc".to_string();
        } else if mode == ThemeMode::Dark && state.theme.panel_bg_color == "#f8fafc" {
            state.theme.panel_bg_color = "#12141c".to_string();
        }
        state.autostart_enabled = autostart_enabled;
        state.onboarding_completed = true;
    })?;

    crate::tray::apply_language(&app, updated.language);
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn set_autostart_preference(
    app: AppHandle,
    enabled: bool,
) -> Result<PersistedState, String> {
    sync_os_autostart(&app, enabled);

    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.autostart_enabled = enabled;
    })?;

    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn set_language(app: AppHandle, language: Language) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.language = language;
    })?;
    crate::tray::apply_language(&app, language);
    broadcast_state(&app, &updated);
    Ok(updated)
}

fn unix_ms_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn generate_item_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{prefix}-{nanos:x}")
}

/// Toast notification shown in the panel. The frontend translates `key`
/// (`copied`, `screenshot_ready`, `screenshot_failed`, `snip_failed`) into the user's language.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToastPayload {
    pub key: String,
}

pub fn emit_toast(app: &AppHandle, key: &str) {
    let _ = app.emit(
        "sanim://toast",
        ToastPayload {
            key: key.to_string(),
        },
    );
}

#[tauri::command]
pub fn save_notes(app: AppHandle, notes: String) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.notes = notes;
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn add_todo(app: AppHandle, text: String) -> Result<PersistedState, String> {
    let trimmed = text.trim().to_string();
    if trimmed.is_empty() {
        return Err("To-Do text cannot be empty.".to_string());
    }
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.todos.push(TodoItem {
            id: generate_item_id("todo"),
            text: trimmed,
            completed: false,
            created_at: unix_ms_now(),
        });
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn toggle_todo(app: AppHandle, id: String) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        if let Some(item) = state.todos.iter_mut().find(|t| t.id == id) {
            item.completed = !item.completed;
        }
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn delete_todo(app: AppHandle, id: String) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.todos.retain(|t| t.id != id);
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn upsert_snippet(
    app: AppHandle,
    id: Option<String>,
    title: String,
    content: String,
) -> Result<PersistedState, String> {
    let clean_title = title.trim().to_string();
    if clean_title.is_empty() || content.trim().is_empty() {
        return Err("Snippet title and content are required.".to_string());
    }
    let now = unix_ms_now();
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        if let Some(existing_id) = id {
            if let Some(item) = state.snippets.iter_mut().find(|s| s.id == existing_id) {
                item.title = clean_title;
                item.content = content;
                item.updated_at = now;
                return;
            }
        }
        state.snippets.insert(
            0,
            SnippetItem {
                id: generate_item_id("snip"),
                title: clean_title,
                content,
                updated_at: now,
            },
        );
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn delete_snippet(app: AppHandle, id: String) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.snippets.retain(|s| s.id != id);
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

/// Copies snippet text directly via Rust `arboard` (never relying on browser `navigator.clipboard`),
/// triggers the 900ms mascot `SUCCESS` checkmark, and shows the 1.5s floating toast pill.
#[tauri::command]
pub fn copy_snippet_to_clipboard(app: AppHandle, content: String) -> Result<(), String> {
    let clipboard = app.state::<ClipboardManager>();
    clipboard.write_text(&content)?;
    emit_mascot_success(&app);
    emit_toast(&app, "copied");
    Ok(())
}

#[tauri::command]
pub fn upsert_shortcut(
    app: AppHandle,
    id: Option<String>,
    name: String,
    icon: String,
    kind: ShortcutKind,
    target: String,
) -> Result<PersistedState, String> {
    let clean_name = name.trim().to_string();
    let clean_target = target.trim().to_string();
    if clean_name.is_empty() || clean_target.is_empty() {
        return Err("Shortcut name and target are required.".to_string());
    }
    let clean_icon = if icon.trim().is_empty() {
        "⚡".to_string()
    } else {
        icon.trim().to_string()
    };

    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        if let Some(existing_id) = id {
            if let Some(sc) = state
                .custom_shortcuts
                .iter_mut()
                .find(|s| s.id == existing_id)
            {
                sc.name = clean_name;
                sc.icon = clean_icon;
                sc.kind = kind;
                sc.target = clean_target;
                return;
            }
        }
        state.custom_shortcuts.push(CustomShortcut {
            id: generate_item_id("sc"),
            name: clean_name,
            icon: clean_icon,
            kind,
            target: clean_target,
        });
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[tauri::command]
pub fn delete_shortcut(app: AppHandle, id: String) -> Result<PersistedState, String> {
    let store = app.state::<StateStore>();
    let updated = store.mutate_and_persist(|state| {
        state.custom_shortcuts.retain(|s| s.id != id);
    })?;
    broadcast_state(&app, &updated);
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_state_path(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir()
            .join(format!("sanim_test_{tag}_{nanos}"))
            .join("state.json")
    }

    #[test]
    fn test_atomic_write_and_clamping_invariants() {
        let state_path = unique_temp_state_path("atomic");
        let store = StateStore::load_from_path(state_path.clone());

        let updated = store
            .mutate_and_persist(|s| {
                s.onboarding_completed = true;
                s.theme.mode = ThemeMode::Custom;
                s.theme.panel_opacity = 0.20; // Should clamp to >= 0.65
                s.theme.bubble_size = 99; // Should clamp to <= 56
                s.theme.accent_color = "invalid".to_string(); // Should fall back to the default blue
                s.notes = "Hello Sanim".to_string();
            })
            .expect("atomic persist should succeed");

        assert_eq!(updated.theme.panel_opacity, 0.65);
        assert_eq!(updated.theme.bubble_size, 56);
        assert_eq!(updated.theme.accent_color, DEFAULT_ACCENT);
        assert!(state_path.exists());
        assert!(!state_path.with_extension("json.tmp").exists());

        // Reload from disk and verify identical state
        let reloaded = StateStore::load_from_path(state_path.clone()).snapshot();
        assert_eq!(reloaded, updated);

        let _ = fs::remove_dir_all(state_path.parent().unwrap());
    }

    #[test]
    fn test_legacy_accent_migrates_and_language_defaults_to_english() {
        let state_path = unique_temp_state_path("legacy");
        fs::create_dir_all(state_path.parent().unwrap()).unwrap();
        // Old file: has the muddy legacy accent and no `language` key at all.
        fs::write(
            &state_path,
            br##"{ "theme": { "mode": "dark", "accent_color": "#957777" }, "onboarding_completed": true }"##,
        )
        .unwrap();

        let loaded = StateStore::load_from_path(state_path.clone()).snapshot();
        assert_eq!(loaded.theme.accent_color, DEFAULT_ACCENT);
        assert_eq!(loaded.language, Language::En);
        assert!(loaded.onboarding_completed);

        // A deliberate custom accent chosen later must survive a reload.
        let store = StateStore::load_from_path(state_path.clone());
        store
            .mutate_and_persist(|s| {
                s.theme.accent_color = "#10b981".to_string();
                s.language = Language::Id;
            })
            .unwrap();
        let reloaded = StateStore::load_from_path(state_path.clone()).snapshot();
        assert_eq!(reloaded.theme.accent_color, "#10b981");
        assert_eq!(reloaded.language, Language::Id);

        let _ = fs::remove_dir_all(state_path.parent().unwrap());
    }

    #[test]
    fn test_corrupt_state_json_recovers_gracefully() {
        let state_path = unique_temp_state_path("corrupt");
        fs::create_dir_all(state_path.parent().unwrap()).unwrap();
        fs::write(&state_path, b"{ broken json !!!").unwrap();

        let recovered = StateStore::load_from_path(state_path.clone()).snapshot();
        assert_eq!(recovered, PersistedState::default());

        let _ = fs::remove_dir_all(state_path.parent().unwrap());
    }

    #[test]
    fn test_top_attached_window_state_persists_and_defaults_false_for_legacy() {
        let state_path = unique_temp_state_path("top_attached");
        fs::create_dir_all(state_path.parent().unwrap()).unwrap();
        fs::write(
            &state_path,
            br##"{ "window": { "bubble_x": 420, "bubble_y": 0, "panel_pinned": true } }"##,
        )
        .unwrap();

        let store = StateStore::load_from_path(state_path.clone());
        let initial = store.window_state();
        assert_eq!(initial.bubble_x, Some(420));
        assert_eq!(initial.bubble_y, Some(0));
        assert!(initial.panel_pinned);
        assert!(!initial.top_attached);

        store.save_bubble_placement(640, 0, true).unwrap();
        let reloaded = StateStore::load_from_path(state_path.clone()).window_state();
        assert_eq!(reloaded.bubble_x, Some(640));
        assert_eq!(reloaded.bubble_y, Some(0));
        assert!(reloaded.top_attached);

        let _ = fs::remove_dir_all(state_path.parent().unwrap());
    }
}
