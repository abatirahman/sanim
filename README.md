<div align="center">

# Sanim

**A lightweight, 100% local floating personal assistant for Windows and Linux — Notes & To-Do, Quick Text, Focus Timer, 1-Click Screenshots to Clipboard, and Shortcuts with zero AI, zero accounts, and zero telemetry.**

<p>
  <a href="https://github.com/abatirahman/sanim/releases/latest"><img src="https://img.shields.io/github/v/release/abatirahman/sanim?style=flat-square&color=3b82f6" alt="Latest Release" /></a>
  <a href="https://github.com/abatirahman/sanim/releases/latest"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-1e293b?style=flat-square" alt="Platform" /></a>
  <a href="https://tauri.app/"><img src="https://img.shields.io/badge/built%20with-Rust%20%2B%20Tauri%20v2-f97316?style=flat-square" alt="Built with Rust & Tauri v2" /></a>
  <a href="#data-transparency--privacy"><img src="https://img.shields.io/badge/privacy-100%25%20Offline%20%7C%20Zero%20Telemetry-10b981?style=flat-square" alt="100% Offline" /></a>
</p>

<p>
  <a href="https://github.com/abatirahman/sanim/releases/latest">Download Latest Release</a> ·
  <a href="#features">Features</a> ·
  <a href="#data-transparency--privacy">Data Transparency &amp; Privacy</a> ·
  <a href="#build-from-source">Build from Source</a> ·
  <a href="https://github.com/abatirahman/sanim/issues">Report a Bug</a>
</p>

<br />

<img width="2688" height="1512" alt="sanim" src="https://github.com/user-attachments/assets/f9e7e468-34dd-472a-98e1-c55789ea9e37" />


</div>

---

## Why Sanim?

Everyday desktop productivity shouldn't require five separate apps, heavy Electron RAM usage, or signing into a cloud account just to jot down a note or take a screenshot.

**Sanim** stays quietly at the edge of your screen as a tiny floating mascot bubble (~2.4 MB installer on Windows, ~5.5 MB on Linux) engineered in **Rust + Tauri v2**:

- **Zero Cloud, Zero Accounts, Zero AI:** Runs 100% locally on your machine with instant startup and minimal memory footprint.
- **Always Within Reach:** One click on the floating bubble opens a clean, comfortable workspace; click again and it stays completely out of your way.
- **Built for Everyday Clarity:** Large, readable controls and plain everyday labels available in **English** and **Bahasa Indonesia** (including live system tray and notification localization), with Dark, Light, and Custom accent themes.

---

## Features

- **Floating Mascot Bubble:** Stays neatly on top of other windows across Windows and Linux, snaps cleanly to screen edges, and opens your productivity panel in one click.
- **Notes & To-Do:** Jot down quick notes, phone numbers, or daily checklists that save automatically to local disk.
- **Quick Text (Snippets):** Save frequently typed phrases, email replies, or templates and copy them to your clipboard with a single click.
- **Focus Timer (Pomodoro):** Rust-backed Focus & Break timer with quick preset pills, `−`/`+` steppers, optional sound alert, and native OS notifications.
- **1-Click Screenshot to Clipboard:** Capture **Full Screen** or **Select Area** directly to your system clipboard (`xcap` + `arboard`)—ready to paste anywhere without cluttering your drive with stray image files.
- **My Shortcuts:** Pin your most-used local applications, folders, or websites for instant one-click launching.
- **Launch at Startup & System Tray:** Optional OS autostart and quiet system tray controls so Sanim is always ready when you boot up.

---

## Data Transparency & Privacy

Sanim is built around strict local-first transparency so you always know what stays on your computer.

### What Sanim NEVER Does
- **No Network Calls:** Sanim does not connect to the internet, check external analytics endpoints, or sync your notes to any server.
- **No Tracking or Telemetry:** Zero usage tracking, zero crash reporters, zero accounts.
- **No Hidden Screenshot Dumps:** Screenshots are copied straight to your OS clipboard in memory and are never silently saved to disk or uploaded.

### Exact Local Files Stored by Sanim
| Location / File | Contents |
| :--- | :--- |
| App config directory → `state.json` | Your local notes, to-do checklist items, Quick Text snippets, pinned shortcuts, timer presets, and UI preferences (language, theme, accent color). |
| OS Autostart entry *(only if enabled)* | Standard Windows Startup / Linux `~/.config/autostart/sanim.desktop` entry to launch Sanim at login. |

### Verifiable Open-Source Builds
- Every release installer is compiled directly from public source via [GitHub Actions](.github/workflows/release.yml) with SHA-256 checksums published alongside every release asset.

---

## Download & Install

Grab the latest pre-built installer from the [**Releases Page**](https://github.com/abatirahman/sanim/releases/latest):

| Platform | Installer | Size | Notes |
| :--- | :--- | :---: | :--- |
| **Windows (x64)** | `Sanim_0.1.0_x64-setup.exe` | ~2.43 MB | Recommended standard Windows installer |
| **Windows (x64)** | `Sanim_0.1.0_x64_en-US.msi` | ~3.58 MB | Enterprise / MSI installer |
| **Debian / Ubuntu / Kali** | `Sanim_0.1.0_amd64.deb` | ~5.51 MB | Install with `sudo apt install ./Sanim_0.1.0_amd64.deb` |
| **Fedora / RHEL** | `Sanim-0.1.0-1.x86_64.rpm` | ~5.51 MB | Install with `sudo dnf install ./Sanim-0.1.0-1.x86_64.rpm` |
| **Universal Linux** | `Sanim_0.1.0_amd64.AppImage` | ~85.8 MB | `chmod +x Sanim_0.1.0_amd64.AppImage && ./Sanim_0.1.0_amd64.AppImage` |

---

## Build from Source

### Prerequisites
- [Node.js](https://nodejs.org/) (v20+)
- [Rust](https://rustup.rs/) (stable toolchain)
- [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/)

### Commands
```bash
git clone [https://github.com/abatirahman/sanim.git](https://github.com/abatirahman/sanim.git)
cd sanim
npm install

# Run in development mode
npm run tauri dev

# Build production bundle
npm run tauri build
```

---

## Feedback & Bug Reports

Found a bug or have an idea for a new shortcut or tool? Open an issue on [**GitHub Issues**](https://github.com/abatirahman/sanim/issues) — every piece of feedback helps improve Sanim.

## License

Released under the **MIT License**.
