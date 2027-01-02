<div align="center">
  <h1>Sanim</h1>
  <p>A tiny desktop helper that hangs from the top of your screen. Click it whenever you need quick notes, saved text, a focus timer, or a fast screenshot—everything stays right on your computer.</p>

  <p>
    <a href="https://github.com/abatirahman/sanim/actions/workflows/ci.yml">
      <img src="https://github.com/abatirahman/sanim/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
    </a>
    <a href="https://github.com/abatirahman/sanim/releases/latest">
      <img src="https://img.shields.io/github/v/release/abatirahman/sanim?color=10B981&label=Release" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows_%7C_Linux-2563EB" alt="Platforms" />
    <img src="https://img.shields.io/badge/100%25_Offline-No_Account-10B981" alt="100% Offline" />
  </p>
  
<img width="2688" height="1512" alt="sanim" src="https://github.com/user-attachments/assets/41a787e2-b830-40bf-9491-61026516b56d" />

  <br />
  
</div>

## What's New in v0.2.0

- **Hangs neatly at the top:** Slide the little mascot left or right along the top edge of your screen—empty space around it won't block your clicks.
- **Opens right in place:** Click once to drop down a clean, two-column workspace. Click again (or press `Esc`) to tuck it back away.

## What You Can Do

- **Notes & To-Do (`Catatan`):** Jot down quick thoughts or check off your daily list.
- **Quick Text (`Teks Cepat`):** Save replies, links, or messages you type often and copy them in one click.
- **Focus Timer (`Timer Fokus`):** Simple Pomodoro timer with gentle desktop reminders when time is up.
- **Fast Screenshot:** Capture your whole screen or pick an area straight to your clipboard—no messy files left behind.
- **My Shortcuts (`Pintasan Saya`):** Keep your favorite apps, folders, and websites one click away.
- **English & Bahasa Indonesia:** Switch languages anytime in Settings.

## Your Data Stays Yours

- **100% offline:** No login, no cloud, no tracking, and no AI.
- Everything you save stays in a single local file on your own computer.

## Download

Grab the latest installer from [**GitHub Releases**](https://github.com/abatirahman/sanim/releases/latest):

- **Windows:** `.exe` or `.msi`
- **Linux:** `.deb`, `.rpm`, or `.AppImage`

> **Tip for Linux Wayland users:** Run Sanim with `GDK_BACKEND=x11` so it can snap cleanly to the top edge of your screen.

## Run from Source

```bash
git clone [https://github.com/abatirahman/sanim.git](https://github.com/abatirahman/sanim.git)
cd sanim
npm install
npm run tauri dev
```

## License

MIT
