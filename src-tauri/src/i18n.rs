//! Small Rust-side text catalog for the few strings that are shown by the OS itself
//! (system tray menu and desktop notifications). All in-app text lives in `src/lib/i18n.ts`.

use crate::storage::Language;

pub struct TrayLabels {
    pub toggle: &'static str,
    pub reset: &'static str,
    pub quit: &'static str,
    pub tooltip: &'static str,
}

pub fn tray_labels(lang: Language) -> TrayLabels {
    match lang {
        Language::En => TrayLabels {
            toggle: "Show / Hide Sanim",
            reset: "Reset Bubble Position",
            quit: "Quit",
            tooltip: "Sanim",
        },
        Language::Id => TrayLabels {
            toggle: "Tampilkan / Sembunyikan Sanim",
            reset: "Reset Posisi Gelembung",
            quit: "Keluar",
            tooltip: "Sanim",
        },
    }
}

/// Returns `(title, body)` for the notification shown when a timer phase ends.
/// `focus_finished` is true when a focus session just ended (so a break starts next).
pub fn timer_notification(lang: Language, focus_finished: bool, break_minutes: u32) -> (String, String) {
    match (lang, focus_finished) {
        (Language::En, true) => (
            "Focus session complete".to_string(),
            format!("Nice work! Time for a {break_minutes}-minute break."),
        ),
        (Language::En, false) => (
            "Break is over".to_string(),
            "Ready for your next focus session whenever you are.".to_string(),
        ),
        (Language::Id, true) => (
            "Sesi fokus selesai".to_string(),
            format!("Kerja bagus! Saatnya istirahat {break_minutes} menit."),
        ),
        (Language::Id, false) => (
            "Istirahat selesai".to_string(),
            "Siap untuk sesi fokus berikutnya kapan pun Anda mau.".to_string(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_notification_text_is_localized() {
        let (en_title, en_body) = timer_notification(Language::En, true, 5);
        assert_eq!(en_title, "Focus session complete");
        assert!(en_body.contains("5-minute"));

        let (id_title, id_body) = timer_notification(Language::Id, true, 10);
        assert_eq!(id_title, "Sesi fokus selesai");
        assert!(id_body.contains("10 menit"));
    }

    #[test]
    fn test_tray_labels_differ_per_language() {
        assert_ne!(
            tray_labels(Language::En).quit,
            tray_labels(Language::Id).quit
        );
    }
}
