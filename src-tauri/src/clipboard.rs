use arboard::{Clipboard, ImageData};
use std::borrow::Cow;
use std::sync::Mutex;

/// Keeps a long-lived `arboard::Clipboard` handle alive for the app lifetime.
/// Critical on Linux (X11 & Wayland data-control) where dropping `Clipboard`
/// immediately releases selection ownership before the user can paste (`Ctrl+V`).
pub struct ClipboardManager {
    inner: Mutex<Option<Clipboard>>,
}

impl Default for ClipboardManager {
    fn default() -> Self {
        Self::new()
    }
}

impl ClipboardManager {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }

    pub fn write_text(&self, text: &str) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Clipboard mutex poisoned".to_string())?;

        if guard.is_none() {
            *guard = Some(
                Clipboard::new().map_err(|e| format!("Failed to initialize clipboard: {e}"))?,
            );
        }

        if let Some(cb) = guard.as_mut() {
            if cb.set_text(text.to_owned()).is_ok() {
                return Ok(());
            }
        }

        // Reconnect once if display/clipboard handle became stale
        let mut fresh =
            Clipboard::new().map_err(|e| format!("Failed to re-open clipboard: {e}"))?;
        fresh
            .set_text(text.to_owned())
            .map_err(|e| format!("Failed to copy text to clipboard: {e}"))?;
        *guard = Some(fresh);
        Ok(())
    }

    pub fn write_rgba(&self, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        let expected_len = (width as usize)
            .checked_mul(height as usize)
            .and_then(|px| px.checked_mul(4))
            .ok_or_else(|| "Invalid RGBA image dimensions".to_string())?;

        if width == 0 || height == 0 || rgba.len() != expected_len {
            return Err(format!(
                "RGBA buffer size mismatch: got {} bytes for {}x{}",
                rgba.len(),
                width,
                height
            ));
        }

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Clipboard mutex poisoned".to_string())?;

        if guard.is_none() {
            *guard = Some(
                Clipboard::new().map_err(|e| format!("Failed to initialize clipboard: {e}"))?,
            );
        }

        let make_img = || ImageData {
            width: width as usize,
            height: height as usize,
            bytes: Cow::Borrowed(rgba),
        };

        if let Some(cb) = guard.as_mut() {
            if cb.set_image(make_img()).is_ok() {
                return Ok(());
            }
        }

        let mut fresh =
            Clipboard::new().map_err(|e| format!("Failed to re-open clipboard: {e}"))?;
        fresh
            .set_image(make_img())
            .map_err(|e| format!("Failed to write image to clipboard: {e}"))?;
        *guard = Some(fresh);
        Ok(())
    }
}
