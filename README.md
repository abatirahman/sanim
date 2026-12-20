# Sanim

A lightweight, **100% local** floating productivity assistant for Windows and Linux. No AI, no accounts, no network calls. A small mascot bubble lives on your screen edge; click it to open a compact panel with notes, to-dos, snippets, a quiet Pomodoro timer, one-click screenshots to the clipboard, and a shortcuts dock.

Built with Rust + Tauri v2 and a React + TypeScript + Tailwind CSS v4 frontend (OS-native WebView).

## Features

| Area | What it does |
| --- | --- |
| Bubble | Draggable mascot (5-state SVG machine: idle/hover/drag/open/success), 5px drag-vs-click threshold, magnetic edge snap (48px, 140ms ease-out cubic), remembers its position |
| Panel | Spacious 400×560 panel opens next to the bubble, clamped to the active monitor; closes on outside click or `Esc`; optional Pin |
| Notes & To-Do | Quick notes (400ms debounced autosave) and a checklist |
| Quick Text | Click a card to copy its text (copied from Rust via `arboard`, not the browser clipboard) |
| Focus Timer | Countdown runs in the Rust backend (keeps exact time while the panel is hidden), quick presets + `−`/`+` steppers, native OS notification, optional soft chime. Nothing is drawn on the bubble |
| Screenshots | Header `Screenshot` menu (`Full Screen` or `Select Area`) → straight to the clipboard (`xcap` + `arboard`), nothing written to disk, DPI-aware crop |
| Shortcuts | Built-in tools (Calculator, Camera, File Manager), websites, or any local app/folder via native picker |
| Languages | English (`en`, default) and Bahasa Indonesia (`id`), switchable in Onboarding and Settings |
| Themes | Dark, Light, Custom (accent, panel colour, solidness ≥ 65%, bubble size 48–56px) with automatic background-aware text contrast |
| Persistence | `state.json` written atomically (`.tmp` → flush → rename) |

Not included by design: AI features, JSON import/export UI, global search.

## Project layout

```
src/                 React frontend (bubble, panel and snip overlay are three routes of one bundle)
  windows/           BubbleWindow, PanelWindow, SnipOverlayWindow
  components/        MascotSvg, tabs, ShortcutsDock, Settings, Onboarding, Toast
  lib/               typed Tauri IPC wrappers, theme + WCAG contrast engine, chime
src-tauri/
  src/windows.rs     window placement, edge snap, viewport clamping, Wayland fallback
  src/storage.rs     atomic state.json + notes/todos/snippets/shortcuts commands
  src/pomodoro.rs    background timer + notifications
  src/screenshot.rs  capture, region crop (DPI), clipboard write
  src/shortcuts.rs   per-OS launching
  src/clipboard.rs   long-lived arboard handle
  src/tray.rs        system tray
.github/workflows/release.yml
```

## Run in development (Linux)

### 1. System packages

Debian / Ubuntu / Kali:

```bash
sudo apt update && sudo apt install -y \
  build-essential curl wget file pkg-config patchelf \
  libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev \
  libayatana-appindicator3-dev librsvg2-dev libxdo-dev \
  clang libclang-dev libpipewire-0.3-dev libgbm-dev libdrm-dev \
  libxcb1-dev libxcb-randr0-dev libxcb-shm0-dev \
  libdbus-1-dev libwayland-dev libegl1-mesa-dev
```

For other distributions see the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/#linux); `xcap` additionally needs the PipeWire, GBM, DRM and XCB development headers.

### 2. Toolchains

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust (stable)
# Node.js 20+ (22 recommended) from your package manager or nvm
```

### 3. Run

```bash
npm install
npm run tauri dev
```

The first Rust build takes several minutes (about 5 on a typical machine); later builds are incremental.

### Wayland notes

Wayland does not let applications position their own windows. Sanim detects this and degrades gracefully:

- Dragging uses the compositor's native window move; **Magnetic Edge Snap, saved position and automatic panel placement next to the bubble are not available**, and the panel opens where the compositor puts it.
- For the full experience, run under XWayland: `GDK_BACKEND=x11 npm run tauri dev` (or log in to an X11 session).
- Screen capture on Wayland goes through PipeWire/the desktop portal and may prompt for permission.
- The system tray needs a StatusNotifier host (KDE has one; GNOME needs the AppIndicator extension). If no tray is available Sanim still starts, but **Reset Bubble Position** is then unreachable.

## Tests and checks

```bash
npm run build                      # tsc --noEmit + vite build
cd src-tauri && cargo check
cd src-tauri && cargo test         # snap, panel clamping, atomic storage, DPI crop, URL normalising
```

## Build installers

Tauri cannot cross-compile desktop installers: build Windows installers on Windows and Linux packages on Linux (the GitHub Actions workflow below does both).

### Linux (`.deb`, `.rpm`, `.AppImage`)

With the dev prerequisites above:

```bash
npm install
npm run tauri build
```

Output in `src-tauri/target/release/bundle/`:

- `deb/Sanim_0.1.0_amd64.deb`
- `rpm/Sanim-0.1.0-1.x86_64.rpm`
- `appimage/Sanim_0.1.0_amd64.AppImage`

To build only one format: `npm run tauri build -- --bundles deb`.

### Windows (`.exe` and `.msi`)

Prerequisites (one time):

1. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the "Desktop development with C++" workload.
2. WebView2 runtime (already present on Windows 10 1803+/11; the installer also bootstraps it).
3. Rust via [rustup](https://rustup.rs) (`stable-x86_64-pc-windows-msvc`).
4. Node.js 20+.

Then, in PowerShell:

```powershell
npm install
npm run tauri build
```

Output in `src-tauri\target\release\`:

- `sanim.exe` – the portable executable (needs WebView2 installed)
- `bundle\nsis\Sanim_0.1.0_x64-setup.exe` – installer
- `bundle\msi\Sanim_0.1.0_x64_en-US.msi` – MSI installer

The installers are **not code-signed**, so Windows SmartScreen will show an "unknown publisher" warning until you add a signing certificate (see the Tauri [Windows signing guide](https://v2.tauri.app/distribute/sign/windows/)).

## Automated releases (GitHub Actions)

[`.github/workflows/release.yml`](.github/workflows/release.yml) builds on `windows-latest` and `ubuntu-latest` using `tauri-apps/tauri-action`, runs `cargo test`, and uploads all installers to a **draft** GitHub Release.

```bash
git tag v0.1.0
git push origin v0.1.0
```

You can also start it manually from the Actions tab. Review the draft release, then publish it. Keep the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` in sync; the release tag is taken from `tauri.conf.json`.

## Where your data lives

`state.json` is stored in the OS app config directory:

- Linux: `~/.config/com.sanim.desktop/state.json`
- Windows: `%APPDATA%\com.sanim.desktop\state.json`

A corrupt file is ignored and replaced by defaults on next save. To start fresh, quit Sanim and delete it.

## Troubleshooting

- **Bubble is off-screen after unplugging a monitor** – tray icon → *Reset Bubble Position*.
- **Linux "Camera"/"Calculator" shortcut does nothing** – Sanim tries `kamoso`/`snapshot`/`cheese` and `kcalc`/`gnome-calculator`/others; install one, or add your own app via *Add → App / Folder*.
- **Pasting a screenshot does nothing on Linux** – the clipboard owner must stay running; keep Sanim open until you have pasted (on Wayland a clipboard manager helps).

## Status

Verified by automated checks only: `cargo check`, `cargo test` (6 unit tests) and `npm run build` pass. The GUI behaviour (window placement, snapping, tray, capture, notifications, autostart) and the GitHub workflow have **not** been exercised end-to-end yet, so expect to do a manual pass on both Windows and Linux before a public release.
