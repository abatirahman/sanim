# Sanim

A lightweight, **100% local** floating personal assistant for **Windows** and **Linux**.

Sanim stays quietly at the edge of your screen as a small floating mascot bubble. Click it anytime to open a clean, comfortable panel with **Notes & To-Do**, **Quick Text**, a **Focus Timer**, **1-Click Screenshots to Clipboard**, and **My Shortcuts**—with zero AI overhead, zero accounts, and zero cloud tracking.

<img width="2688" height="1512" alt="preview" src="https://github.com/user-attachments/assets/0baaaa93-14ba-4e92-855b-574e7e50c8ff" />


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
- **3-Window Model:** Persistent `bubble_window` (`68×68`), viewport-clamped `panel_window` (`360×600`, `max-height: calc(100vh - 32px)`), and an on-demand `snip_overlay_window` for DPI-accurate region captures.

<details>
<summary><strong>Project Structure</strong></summary>

```text
src/
  main.tsx                    # Multi-window router (bubble | panel | snip_overlay)
  styles/index.css            # Design tokens, GPU-only motion & reduced-motion rules
  types/sanim.ts              # Shared TypeScript contracts
  lib/
    i18n.ts                   # English (en) & Bahasa Indonesia (id) dictionaries
    theme.ts                  # Dark/Light/Custom theme tokens & automatic contrast
    tauri.ts                  # Typed Tauri v2 IPC commands & event subscriptions
    chime.ts                  # Offline Web Audio harmonic chime synthesizer
  windows/
    BubbleWindow.tsx          # Drag-vs-click, RAF drag sync, 5-state SVG mascot
    PanelWindow.tsx           # 360×600 panel shell, Screenshot row, sub-views
    SnipOverlayWindow.tsx     # Fullscreen crosshair overlay & live W×H badge
  components/
    MascotSvg.tsx             # Inline SVG squircle mascot
    OnboardingView.tsx        # 1-step welcome (Language, Appearance, Start on Boot)
    SettingsView.tsx          # Solid full-panel Settings view
    NotesTodoTab.tsx          # Debounced notes & To-Do checklist
    SnippetsTab.tsx           # 1-click Quick Text cards
    PomodoroTab.tsx           # Focus Timer with presets & −/+ steppers
    ShortcutsDock.tsx         # Responsive shortcuts grid & solid editor view
    ToastPill.tsx             # Floating confirmation toast
src-tauri/
  tauri.conf.json             # Window definitions & bundle configuration
  capabilities/default.json   # Tauri v2 window permissions
  src/
    lib.rs                    # App setup, focus/z-order handlers, IPC registry
    windows.rs                # Always-on-top (GTK/Win32), edge snap, clamping
    storage.rs                # Crash-safe atomic state.json manager
    i18n.rs                   # Localized tray & notification strings
    tray.rs                   # System tray (Show/Hide, Reset Bubble Position, Quit)
    pomodoro.rs               # Background Rust countdown & OS notifications
    screenshot.rs             # Zero-disk xcap capture & DPI-accurate RGBA cropping
    shortcuts.rs              # Cross-platform Built-in, URL, and App/Folder launcher
    clipboard.rs              # Persistent arboard clipboard manager
.github/workflows/release.yml # Windows & Ubuntu release CI via tauri-apps/tauri-action
```

</details>

## Building from Source

### Linux (Debian / Ubuntu / Kali)

1. **Install system dependencies:**
   ```bash
   sudo apt update && sudo apt install -y \
     build-essential curl wget file pkg-config patchelf \
     libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev \
     libayatana-appindicator3-dev librsvg2-dev libxdo-dev \
     clang libclang-dev libpipewire-0.3-dev libgbm-dev libdrm-dev \
     libxcb1-dev libxcb-randr0-dev libxcb-shm0-dev \
     libxcb-xfixes0-dev libxcb-shape0-dev \
     libdbus-1-dev libwayland-dev libegl1-mesa-dev
   ```
2. **Install Rust & Node.js (v20+, v22 recommended):**
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf [https://sh.rustup.rs](https://sh.rustup.rs) | sh
   source "$HOME/.cargo/env"
   ```
3. **Run or build:**
   ```bash
   npm install
   npm run tauri dev          # Development mode
   npm run tauri build        # Outputs .deb, .rpm, and .AppImage in src-tauri/target/release/bundle/
   ```

> **Linux Wayland Note (KDE Plasma / GNOME):** Native Wayland prevents applications from setting global `(x, y)` coordinates. Sanim falls back safely to compositor-managed dragging on native Wayland. For full **Magnetic Edge Snap**, saved position restoration, and adjacent panel placement, run via XWayland:
> ```bash
> GDK_BACKEND=x11 npm run tauri dev
> ```

### Windows 10 / 11

1. **Prerequisites:** [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (*Desktop development with C++*), WebView2 Runtime (built into Windows 10/11), [Rust](https://rustup.rs/), and [Node.js 20+](https://nodejs.org/).
2. **Build installers (PowerShell):**
   ```powershell
   npm install
   npm run tauri build
   ```
   Outputs `.exe` (`bundle\nsis\`), `.msi` (`bundle\msi\`), and standalone `sanim.exe` inside `src-tauri\target\release\`.

## Verification & Automated Releases

Run static checks and unit tests locally:

```bash
npm run build                      # TypeScript check + Vite production bundle
cd src-tauri && cargo check        # Rust compilation check
cd src-tauri && cargo test         # Rust backend unit tests
```

Pushing a semantic version tag automatically runs `cargo test` and builds Windows and Linux installers into a draft GitHub Release via `.github/workflows/release.yml`:

```bash
git tag v0.1.0
git push origin v0.1.0
```

## Feedback, Bugs & Feature Ideas

Found a bug or have an idea to make Sanim better? Share it anytime via **[GitHub Issues](https://github.com/abatirahman/sanim/issues)**:

- **Report a bug:** [Open a bug report](https://github.com/abatirahman/sanim/issues/new?labels=bug&title=%5BBug%5D+) *(include your OS, e.g. Windows 11 or Ubuntu 24.04, and steps to reproduce)*.
- **Suggest a feature:** [Request a feature](https://github.com/abatirahman/sanim/issues/new?labels=enhancement&title=%5BFeature%5D+) *(describe the workflow it would help with)*.

## License

MIT
