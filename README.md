# Sanim

A lightweight, **100% local** floating personal assistant for **Windows** and **Linux**.

Sanim stays quietly at the edge of your screen as a small floating mascot bubble. Click it anytime to open a clean, comfortable panel with **Notes & To-Do**, **Quick Text**, a **Focus Timer**, **1-Click Screenshots to Clipboard**, and **My Shortcuts**—with zero AI overhead, zero accounts, and zero cloud tracking.

<!-- Add your screenshot to docs/preview.png and uncomment the line below
[docs/preview.png]
-->

## Features

- **Floating Mascot Bubble:** Stays on top of other windows across Windows and Linux, snaps cleanly to the left or right screen edge, dims gently when idle, and remembers its last position.
- **Notes & To-Do:** A quick autosaving scratchpad paired with a simple daily task checklist.
- **Quick Text (Snippets):** Save frequently used replies, templates, addresses, or commands and copy them to your clipboard in one click.
- **Focus Timer (Pomodoro):** Quiet background countdown timer with customizable Focus/Break durations, quick presets (`15m`/`25m`/`45m` Focus, `5m`/`10m`/`15m` Break), native OS notifications, and an optional offline chime.
- **Zero-Disk Screenshots:** Capture the **Full Screen** or a **Selected Area** and copy the image straight to your clipboard (`Ctrl+V`)—no clutter left behind in your folders.
- **My Shortcuts:** Pin your everyday tools inside Sanim—including 1-click built-in presets (Calculator, Camera, File Manager), websites (e.g., WhatsApp Web), or local apps and folders.
- **Accessible & Customizable:** Clean `360×600` layout with comfortable typography, **Dark / Light / Custom Themes** (with automatic readable contrast), optional **Start on Boot**, and built-in **English** and **Bahasa Indonesia** support.

## Download & Install

Download the latest installer from the **[Releases page](https://github.com/abatirahman/sanim/releases/latest)**:

### Windows 10 / 11
- Download `Sanim_0.1.0_x64-setup.exe` (recommended) or `Sanim_0.1.0_x64_en-US.msi` and run it.
- *Unsigned build notice:* Because this is an independent open-source build without a paid code-signing certificate, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** to install.

### Linux
- **Ubuntu / Debian / Mint / Kali (`.deb`):**
  ```bash
  sudo apt install ./Sanim_0.1.0_amd64.deb
  ```
- **Fedora / RHEL / openSUSE (`.rpm`):**
  ```bash
  sudo dnf install ./Sanim-0.1.0-1.x86_64.rpm
  ```
- **Portable `.AppImage`:**
  ```bash
  chmod +x Sanim_0.1.0_amd64.AppImage
  ./Sanim_0.1.0_amd64.AppImage
  ```

## Privacy & Local Storage

Sanim works **100% offline** with zero telemetry and zero external API calls. All notes, tasks, snippets, shortcuts, and preferences are written atomically (`tmp → fsync → rename`) to a single local `state.json` file:

- **Windows:** `%APPDATA%\com.sanim.desktop\state.json`
- **Linux:** `~/.config/com.sanim.desktop/state.json`

## Architecture & Tech Stack

- **Backend:** Rust + [Tauri v2](https://v2.tauri.app/) (`xcap`, `arboard`, `tokio`)
- **Frontend:** React, TypeScript, Tailwind CSS v4 (strict CSS design tokens, GPU-only `transform`/`opacity` motion, `prefers-reduced-motion` support)
- **3-Window Model:** Persistent `bubble_window` (`68×68`), viewport-clamped `panel_window` (`360×600`, `max-