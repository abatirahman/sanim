use crate::i18n::timer_notification;
use crate::storage::{broadcast_state, PomodoroSettings, StateStore};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PomodoroPhase {
    Focus,
    Break,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PomodoroRunStatus {
    Idle,
    Running,
    Paused,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PomodoroSnapshot {
    pub phase: PomodoroPhase,
    pub status: PomodoroRunStatus,
    pub remaining_seconds: u32,
    pub total_seconds: u32,
    pub focus_minutes: u32,
    pub break_minutes: u32,
    pub chime_enabled: bool,
}

struct PomodoroInner {
    phase: PomodoroPhase,
    status: PomodoroRunStatus,
    end_instant: Option<Instant>,
    paused_remaining: Duration,
    total_seconds: u32,
    focus_minutes: u32,
    break_minutes: u32,
    chime_enabled: bool,
    tick_task: Option<tauri::async_runtime::JoinHandle<()>>,
}

impl PomodoroInner {
    fn from_settings(settings: PomodoroSettings) -> Self {
        let cleaned = settings.sanitized();
        let total = cleaned.focus_minutes * 60;
        Self {
            phase: PomodoroPhase::Focus,
            status: PomodoroRunStatus::Idle,
            end_instant: None,
            paused_remaining: Duration::from_secs(total as u64),
            total_seconds: total,
            focus_minutes: cleaned.focus_minutes,
            break_minutes: cleaned.break_minutes,
            chime_enabled: cleaned.chime_enabled,
            tick_task: None,
        }
    }

    fn cancel_ticker(&mut self) {
        if let Some(handle) = self.tick_task.take() {
            handle.abort();
        }
    }

    fn current_remaining_seconds(&self) -> u32 {
        match (self.status, self.end_instant) {
            (PomodoroRunStatus::Running, Some(deadline)) => {
                let rem = deadline.saturating_duration_since(Instant::now());
                (rem.as_secs_f64().ceil() as u32).min(self.total_seconds)
            }
            _ => (self.paused_remaining.as_secs_f64().ceil() as u32).min(self.total_seconds),
        }
    }

    fn to_snapshot(&self) -> PomodoroSnapshot {
        PomodoroSnapshot {
            phase: self.phase,
            status: self.status,
            remaining_seconds: self.current_remaining_seconds(),
            total_seconds: self.total_seconds,
            focus_minutes: self.focus_minutes,
            break_minutes: self.break_minutes,
            chime_enabled: self.chime_enabled,
        }
    }

    fn duration_for_phase(&self, phase: PomodoroPhase) -> u32 {
        match phase {
            PomodoroPhase::Focus => self.focus_minutes * 60,
            PomodoroPhase::Break => self.break_minutes * 60,
        }
    }
}

pub struct PomodoroEngine {
    inner: Mutex<PomodoroInner>,
}

impl PomodoroEngine {
    pub fn new(settings: PomodoroSettings) -> Self {
        Self {
            inner: Mutex::new(PomodoroInner::from_settings(settings)),
        }
    }
}

fn emit_pomodoro_tick(app: &AppHandle, snap: &PomodoroSnapshot) {
    let _ = app.emit("sanim://pomodoro-tick", snap);
}

fn send_completion_notification(app: &AppHandle, finished_phase: PomodoroPhase, break_mins: u32) {
    let lang = app.state::<StateStore>().snapshot().language;
    let (title, body) =
        timer_notification(lang, finished_phase == PomodoroPhase::Focus, break_mins);

    if let Err(err) = app.notification().builder().title(title).body(body).show() {
        eprintln!("[sanim] OS notification notice: {err}");
    }
}

#[tauri::command]
pub fn get_pomodoro_state(app: AppHandle) -> Result<PomodoroSnapshot, String> {
    let engine = app.state::<PomodoroEngine>();
    let guard = engine
        .inner
        .lock()
        .map_err(|_| "Pomodoro mutex poisoned".to_string())?;
    Ok(guard.to_snapshot())
}

#[tauri::command]
pub fn pomodoro_start(app: AppHandle) -> Result<PomodoroSnapshot, String> {
    let engine = app.state::<PomodoroEngine>();
    let mut guard = engine
        .inner
        .lock()
        .map_err(|_| "Pomodoro mutex poisoned".to_string())?;

    if guard.status == PomodoroRunStatus::Running {
        return Ok(guard.to_snapshot());
    }

    guard.cancel_ticker();
    if guard.paused_remaining.is_zero() {
        let secs = guard.duration_for_phase(guard.phase);
        guard.total_seconds = secs;
        guard.paused_remaining = Duration::from_secs(secs as u64);
    }

    let deadline = Instant::now() + guard.paused_remaining;
    guard.end_instant = Some(deadline);
    guard.status = PomodoroRunStatus::Running;
    let initial_snap = guard.to_snapshot();

    let app_clone = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_millis(250));
        let mut last_emitted_secs: Option<u32> = None;

        loop {
            ticker.tick().await;

            let mut completed_info: Option<(PomodoroPhase, u32, bool, PomodoroSnapshot)> = None;
            let mut tick_snap: Option<PomodoroSnapshot> = None;

            {
                let state = app_clone.state::<PomodoroEngine>();
                let Ok(mut inner) = state.inner.lock() else {
                    break;
                };

                if inner.status != PomodoroRunStatus::Running {
                    break;
                }

                let Some(end_at) = inner.end_instant else {
                    break;
                };

                let now = Instant::now();
                if now >= end_at {
                    let finished_phase = inner.phase;
                    let break_mins = inner.break_minutes;
                    let chime = inner.chime_enabled;

                    let next_phase = match finished_phase {
                        PomodoroPhase::Focus => PomodoroPhase::Break,
                        PomodoroPhase::Break => PomodoroPhase::Focus,
                    };
                    let next_total = inner.duration_for_phase(next_phase);

                    inner.phase = next_phase;
                    inner.status = PomodoroRunStatus::Idle;
                    inner.end_instant = None;
                    inner.total_seconds = next_total;
                    inner.paused_remaining = Duration::from_secs(next_total as u64);
                    inner.tick_task = None;

                    completed_info = Some((finished_phase, break_mins, chime, inner.to_snapshot()));
                } else {
                    let snap = inner.to_snapshot();
                    if last_emitted_secs != Some(snap.remaining_seconds) {
                        last_emitted_secs = Some(snap.remaining_seconds);
                        tick_snap = Some(snap);
                    }
                }
            }

            if let Some(snap) = tick_snap {
                emit_pomodoro_tick(&app_clone, &snap);
            }

            if let Some((finished_phase, break_mins, chime, next_snap)) = completed_info {
                emit_pomodoro_tick(&app_clone, &next_snap);
                send_completion_notification(&app_clone, finished_phase, break_mins);
                if chime {
                    let _ = app_clone.emit("sanim://pomodoro-chime", ());
                }
                break;
            }
        }
    });

    guard.tick_task = Some(handle);
    drop(guard);

    emit_pomodoro_tick(&app, &initial_snap);
    Ok(initial_snap)
}

#[tauri::command]
pub fn pomodoro_pause(app: AppHandle) -> Result<PomodoroSnapshot, String> {
    let engine = app.state::<PomodoroEngine>();
    let snap = {
        let mut guard = engine
            .inner
            .lock()
            .map_err(|_| "Pomodoro mutex poisoned".to_string())?;
        if guard.status == PomodoroRunStatus::Running {
            guard.cancel_ticker();
            if let Some(deadline) = guard.end_instant.take() {
                guard.paused_remaining = deadline.saturating_duration_since(Instant::now());
            }
            guard.status = PomodoroRunStatus::Paused;
        }
        guard.to_snapshot()
    };

    emit_pomodoro_tick(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub fn pomodoro_reset(
    app: AppHandle,
    phase: Option<PomodoroPhase>,
) -> Result<PomodoroSnapshot, String> {
    let engine = app.state::<PomodoroEngine>();
    let snap = {
        let mut guard = engine
            .inner
            .lock()
            .map_err(|_| "Pomodoro mutex poisoned".to_string())?;
        guard.cancel_ticker();
        let next_phase = phase.unwrap_or(guard.phase);
        let secs = guard.duration_for_phase(next_phase);
        guard.phase = next_phase;
        guard.status = PomodoroRunStatus::Idle;
        guard.end_instant = None;
        guard.total_seconds = secs;
        guard.paused_remaining = Duration::from_secs(secs as u64);
        guard.to_snapshot()
    };

    emit_pomodoro_tick(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub fn update_pomodoro_config(
    app: AppHandle,
    focus_minutes: u32,
    break_minutes: u32,
    chime_enabled: bool,
) -> Result<PomodoroSnapshot, String> {
    let settings = PomodoroSettings {
        focus_minutes,
        break_minutes,
        chime_enabled,
    }
    .sanitized();

    let store = app.state::<StateStore>();
    let updated_state = store.mutate_and_persist(|s| {
        s.pomodoro = settings.clone();
    })?;
    broadcast_state(&app, &updated_state);

    let engine = app.state::<PomodoroEngine>();
    let snap = {
        let mut guard = engine
            .inner
            .lock()
            .map_err(|_| "Pomodoro mutex poisoned".to_string())?;
        guard.focus_minutes = settings.focus_minutes;
        guard.break_minutes = settings.break_minutes;
        guard.chime_enabled = settings.chime_enabled;

        if guard.status == PomodoroRunStatus::Idle {
            let secs = guard.duration_for_phase(guard.phase);
            guard.total_seconds = secs;
            guard.paused_remaining = Duration::from_secs(secs as u64);
        }
        guard.to_snapshot()
    };

    emit_pomodoro_tick(&app, &snap);
    Ok(snap)
}
