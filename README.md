# Sanim

A lightweight, **100% local** floating personal productivity assistant for **Windows** and **Linux**. Zero AI, zero accounts, zero cloud calls. A friendly mascot bubble floats quietly above your apps on the edge of your screen—click it anytime to open a spacious `400×560` panel with **Notes & To-Do**, **Quick Text**, **Focus Timer**, **1-Click Screenshots to Clipboard**, and **My Shortcuts**.

Built with **Rust + Tauri v2** and a lightweight **React + TypeScript + Tailwind CSS v4** frontend running in the OS native WebView.

---

## Features

| Area | Details |
| --- | --- |
| **Floating Mascot Bubble** | 5-state inline SVG mascot (`IDLE`, `HOVER`, `DRAG`, `OPEN`, `SUCCESS`), strict `5px` drag-vs-click threshold, cancelable `140ms` ease-out cubic Magnetic Edge Snap (`48px` threshold), true Always-on-Top across Windows & Linux (GTK/KWin), persisted `(x, y)` coordinates |
| **Spacious `400×560` Panel** | Multi-monitor viewport-clamped placement adjacent to the bubble, directional `180ms` GPU pop-up, auto-hide on outside click or `Esc` (`120ms` close + `150ms` fallback), optional **Pin** |
| **Notes & To-Do** | Quick notes (`400ms` debounced atomic autosave) and a To-Do checklist with a `200ms` GPU `scaleX` strikethrough sweep |
| **Quick Text** | One-click cards copied directly via Rust `arboard` (never relying on browser clipboard APIs), with micro-press feedback, `900ms` mascot `✓` pop, and a `1.5s` toast pill |
| **Focus Timer** | Monotonic countdown running in the Rust backend (never throttles while hidden), `−`/`+` steppers + quick presets (`15m`/`25m`/`45m` Focus, `5m`/`10m` Break), native OS notifications, optional offline harmonic chime |
| **Screenshots (Zero Disk Clutter)** | Header **`Screenshot`** menu (**Full Screen** & **Select Area**) capturing directly to the system clipboard (`xcap` + `arboard`) with OS DPI-accurate region cropping and zero temporary files on disk |
| **My Shortcuts Dock** | Always-visible 4-column launcher supporting **Built-in** OS tools (Calculator, Camera, File Manager), **Websites**, and **Apps / Folders** via native picker inside a solid full-panel editor |
| **Bilingual (`en` & `id`)** | Plain, jargon-free **English** (default) and **Bahasa Indonesia** across Onboarding, Settings, Tabs, Toasts, OS Notifications, and the System Tray |
| **Themes & Onboarding** | 1-step First-Run Welcome (Appearance + Start-on-Boot + Language), plus Dark, Light, and Custom themes (`#3b82f6` default blue accent, solidness `≥ 65%`, bubble size `48–56px`) with automatic text contrast |
| **Crash-Safe Storage** | Atomic `state.json.tmp` → `flush` + `fsync` → `rename` persistence in the OS config directory |

*Explicitly excluded by design: no AI features, no JSON import/export UI, no global search bar.*

---

## Installing Sanim (End Users)

Download the latest installer for your system from the **Releases** page:

### Windows 10 / 11
- **Recommended:** Download `Sanim_0.1.0_x64-setup.exe` (or `Sanim_0.1.0_x64_en-US.msi`) and run it.
- *Note on unsigned builds:* Until a code-signing certificate is attached, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** to proceed.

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

---

## Project Structure

```text
src/
  main.tsx                    # Multi-window router (bubble | panel | snip_overlay)
  styles/index.css            # CSS custom properties, GPU-only motion & reduced-motion rules
  types/sanim.ts              # Shared TypeScript contracts
  lib/
    i18n.ts                   # English (en) & Bahasa Indonesia (id) plain-language copy
    theme.ts                  # Dark/Light/Custom theme tokens & automatic contrast engine
    tauri.ts                  # Typed Tauri v2 IPC commands & event subscriptions
    chime.ts                  # Offline Web Audio harmonic chime synthesizer
  windows/
    BubbleWindow.tsx          # 5px drag-vs-click, RAF drag sync, 5-state mascot machine
    PanelWindow.tsx           # 400×560 3-zone assistant panel, Screenshot menu, sub-views
    SnipOverlayWindow.tsx     # Temporary fullscreen crosshair overlay & live W×H badge
  components/
    MascotSvg.tsx             # Inline SVG squircle mascot & state transitions
    OnboardingView.tsx        # 1-step welcome (Language, Appearance, Start on Boot)
    SettingsView.tsx          # Solid full-panel Settings sub-view
    NotesTodoTab.tsx          # Debounced notes & To-Do checklist
    SnippetsTab.tsx           # 1-click Quick Text cards
    PomodoroTab.tsx           # Focus Timer with quick presets & −/+ steppers
    ShortcutsDock.tsx         # 4-column dock & solid full-panel ShortcutEditorView
    ToastPill.tsx             # 1.5s floating confirmation pill
src-tauri/
  tauri.conf.json             # Persistent bubble_window (68×68) & panel_window (400×560)
  capabilities/default.json   # Tauri v2 permissions for all 3 windows
  src/
    lib.rs                    # App setup, focus/blur & z-order event handlers, IPC registry
    windows.rs                # Always-on-top enforcement (GTK/Win32), edge snap, clamping
    storage.rs                # Atomic state.json store & CRUD commands
    i18n.rs                   # Localized OS tray & notification strings
    tray.rs                   # System tray (Show/Hide, Reset Bubble Position, Quit)
    pomodoro.rs               # Monotonic Rust background timer & OS notifications
    screenshot.rs             # Zero-disk xcap capture & DPI-accurate RGBA cropping
    shortcuts.rs              # Cross-platform Built-in, URL, and App/Folder launcher
    clipboard.rs              # Persistent arboard clipboard manager
.github/workflows/release.yml # Windows & Ubuntu release CI via tauri-apps/tauri-action
```

---

## Development & Building from Source

### Linux Development & Packaging

#### 1. Install system dependencies (Debian / Ubuntu / Kali)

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

#### 2. Install Rust & Node.js (20+, 22 recommended)

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

#### 3. Run in dev mode or build Linux packages

```bash
npm install
npm run tauri dev          # Launch live development session
npm run tauri build        # Produce .deb, .rpm, and .AppImage in src-tauri/target/release/bundle/
```

#### Linux Wayland & KDE Plasma Notes
- Native Wayland forbids client apps from setting global `(x, y)` coordinates. Sanim detects native Wayland automatically and falls back safely to compositor-managed window dragging without crashing.
- For **full Magnetic Edge Snap, persisted `(x, y)` restoration, and pixel-exact adjacent panel placement** on KDE Plasma / GNOME Wayland, run under XWayland:
  ```bash
  GDK_BACKEND=x11 npm run tauri dev
  ```
- Sanim explicitly sets GTK `keep_above`, `skip_taskbar_hint`, `skip_pager_hint`, `stick`, and `focus_on_map(false)` so the floating bubble stays above maximized browsers without triggering KWin focus-stealing demotion.

---

### Windows Development & Building `.exe` / `.msi`

#### 1. Prerequisites (one-time)
1. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **Desktop development with C++** workload.
2. **WebView2 Runtime** (pre-installed on Windows 10 1803+ and Windows 11).
3. **Rust** via [rustup.rs](https://rustup.rs) (`stable-x86_64-pc-windows-msvc`).
4. **Node.js 20+** (22 LTS recommended).

#### 2. Build Windows installers (PowerShell)

```powershell
npm install
npm run tauri build
```

Generated artifacts in `src-tauri\target\release\`:
- `bundle\nsis\Sanim_0.1.0_x64-setup.exe` — NSIS `.exe` installer
- `bundle\msi\Sanim_0.1.0_x64_en-US.msi` — Windows `.msi` installer
- `sanim.exe` — standalone release binary

---

## Automated GitHub Releases

[`.github/workflows/release.yml`](.github/workflows/release.yml) runs `cargo test` and builds release installers on both `windows-latest` and `ubuntu-latest` using `tauri-apps/tauri-action`, uploading all artifacts to a **draft** GitHub Release:

```bash
git tag v0.1.0
git push origin v0.1.0
```

You can also trigger a build manually via **Actions → Release → Run workflow**. Keep the version synchronized across `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.

---

## Verification & Local Data

Run all static checks and unit tests locally:

```bash
npm run build                      # TypeScript (tsc --noEmit) + Vite production bundle
cd src-tauri && cargo check        # Rust compiler & Tauri capability validation
cd src-tauri && cargo test         # 10 unit tests (snap, 400×560 clamping, blur race, atomic storage, legacy accent migration, DPI crop, URL normalization, bilingual i18n)
```

User data is stored locally in `state.json`:
- **Linux:** `~/.config/com.sanim.desktop/state.json`
- **Windows:** `%APPDATA%\com.sanim.desktop\state.json`
