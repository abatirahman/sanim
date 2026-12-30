import type { Language } from "../types/sanim";

export interface SanimCopy {
  // Header & Navigation
  appName: string;
  screenshotBtn: string;
  screenshotFullScreen: string;
  screenshotSelectArea: string;
  pinPanelTooltip: string;
  unpinPanelTooltip: string;
  settingsTooltip: string;
  openBubbleAria: string;
  closeBubbleAria: string;

  // Workspace Tabs (plain everyday terms)
  tabNotes: string;
  tabQuickText: string;
  tabFocusTimer: string;

  // Notes & To-Do
  notesHeading: string;
  notesSaved: string;
  notesSaving: string;
  notesPlaceholder: string;
  todoHeading: string;
  todoPlaceholder: string;
  todoAddBtn: string;
  todoEmpty: string;
  todoDeleteTooltip: string;

  // Quick Text (formerly Snippets)
  quickTextHint: string;
  quickTextNewBtn: string;
  quickTextAddHeading: string;
  quickTextEditHeading: string;
  quickTextTitlePlaceholder: string;
  quickTextBodyPlaceholder: string;
  quickTextEmptyTitle: string;
  quickTextEmptySubtitle: string;
  editTooltip: string;
  deleteTooltip: string;
  saveBtn: string;
  cancelBtn: string;

  // Focus Timer (formerly Pomodoro)
  phaseFocus: string;
  phaseBreak: string;
  soundOn: string;
  soundMuted: string;
  timerStart: string;
  timerResume: string;
  timerPause: string;
  timerResetTooltip: string;
  focusDurationLabel: string;
  breakDurationLabel: string;
  minutesShort: string;
  decreaseMinutesAria: string;
  increaseMinutesAria: string;

  // Shortcuts Dock & Full-Panel Sub-View
  shortcutsHeading: string;
  shortcutsAddBtn: string;
  shortcutAddTitle: string;
  shortcutEditTitle: string;
  shortcutTypeBuiltIn: string;
  shortcutTypeWebsite: string;
  shortcutTypeAppFolder: string;
  builtInHelper: string;
  presetCalculator: string;
  presetCamera: string;
  presetFiles: string;
  presetAddSubtitle: (name: string) => string;
  pickAppBtn: string;
  pickFolderBtn: string;
  websiteAddressLabel: string;
  websiteAddressPlaceholder: string;
  chosenAppFolderLabel: string;
  chosenAppFolderPlaceholder: string;
  shortcutNameLabel: string;
  shortcutNameWebPlaceholder: string;
  shortcutNameLocalPlaceholder: string;
  shortcutIconLabel: string;
  shortcutSaveChangesBtn: string;
  shortcutAddConfirmBtn: string;
  shortcutOpenFailed: (name: string) => string;

  // First-Run Onboarding
  onboardingTitle: string;
  onboardingSubtitle: string;
  languageLabel: string;
  appearanceLabel: string;
  modeDark: string;
  modeDarkDesc: string;
  modeLight: string;
  modeLightDesc: string;
  modeCustom: string;
  startupLabel: string;
  autostartOnTitle: string;
  autostartOnDesc: string;
  autostartOffTitle: string;
  autostartOffDesc: string;
  getStartedBtn: string;
  savingBtn: string;
  onboardingFooterHint: string;

  // Settings Sub-View
  backBtn: string;
  settingsTitle: string;
  accentColorLabel: string;
  accentColorHint: string;
  chooseColorBtn: string;
  panelColorLabel: string;
  panelSolidnessLabel: string;
  bubbleSizeLabel: string;
  bubbleSmaller: string;
  bubbleLarger: string;
  autostartSettingTitle: string;
  autostartSettingDesc: string;

  // Region Snip Overlay
  snipInstruction: string;

  // Toast Messages
  toastCopied: string;
  toastScreenshotReady: string;
  toastScreenshotFailed: string;
  toastSnipFailed: string;
  toastClipboardError: string;
}

const EN_COPY: SanimCopy = {
  appName: "Sanim",
  screenshotBtn: "Screenshot",
  screenshotFullScreen: "Full Screen",
  screenshotSelectArea: "Select Area",
  pinPanelTooltip: "Keep panel open",
  unpinPanelTooltip: "Unpin panel",
  settingsTooltip: "Settings",
  openBubbleAria: "Open Sanim",
  closeBubbleAria: "Close Sanim",

  tabNotes: "Notes",
  tabQuickText: "Quick Text",
  tabFocusTimer: "Focus Timer",

  notesHeading: "Notes",
  notesSaved: "Saved",
  notesSaving: "Saving…",
  notesPlaceholder: "Write a quick note, phone number, or reminder…",
  todoHeading: "To-Do",
  todoPlaceholder: "Add a task…",
  todoAddBtn: "Add",
  todoEmpty: "No tasks yet — add one above.",
  todoDeleteTooltip: "Delete task",

  quickTextHint: "Click any card to copy its text",
  quickTextNewBtn: "New",
  quickTextAddHeading: "New Quick Text",
  quickTextEditHeading: "Edit Quick Text",
  quickTextTitlePlaceholder: "Title (e.g. Home Address)",
  quickTextBodyPlaceholder: "Text you want to copy with one click…",
  quickTextEmptyTitle: "No saved quick texts yet",
  quickTextEmptySubtitle:
    "Save addresses, numbers, or replies you paste often.",
  editTooltip: "Edit",
  deleteTooltip: "Delete",
  saveBtn: "Save",
  cancelBtn: "Cancel",

  phaseFocus: "Focus",
  phaseBreak: "Break",
  soundOn: "Sound On",
  soundMuted: "Muted",
  timerStart: "Start",
  timerResume: "Resume",
  timerPause: "Pause",
  timerResetTooltip: "Reset timer",
  focusDurationLabel: "Focus length",
  breakDurationLabel: "Break length",
  minutesShort: "m",
  decreaseMinutesAria: "Decrease minutes",
  increaseMinutesAria: "Increase minutes",

  shortcutsHeading: "My Shortcuts",
  shortcutsAddBtn: "Add",
  shortcutAddTitle: "Add Shortcut",
  shortcutEditTitle: "Edit Shortcut",
  shortcutTypeBuiltIn: "Built-in",
  shortcutTypeWebsite: "Website",
  shortcutTypeAppFolder: "App / Folder",
  builtInHelper: "Tap a built-in tool to add it to My Shortcuts:",
  presetCalculator: "Calculator",
  presetCamera: "Camera",
  presetFiles: "File Manager",
  presetAddSubtitle: (name) => `Add ${name} to My Shortcuts`,
  pickAppBtn: "Choose App or File…",
  pickFolderBtn: "Choose Folder…",
  websiteAddressLabel: "Website Address",
  websiteAddressPlaceholder: "e.g. web.whatsapp.com",
  chosenAppFolderLabel: "Chosen App / Folder",
  chosenAppFolderPlaceholder: "Use a button above to choose…",
  shortcutNameLabel: "Name",
  shortcutNameWebPlaceholder: "e.g. WhatsApp",
  shortcutNameLocalPlaceholder: "e.g. My Documents",
  shortcutIconLabel: "Icon",
  shortcutSaveChangesBtn: "Save Changes",
  shortcutAddConfirmBtn: "Add Shortcut",
  shortcutOpenFailed: (name) => `Could not open ${name}`,

  onboardingTitle: "Welcome to Sanim",
  onboardingSubtitle: "Your calm, private everyday helper.",
  languageLabel: "Language",
  appearanceLabel: "Appearance",
  modeDark: "Dark",
  modeDarkDesc: "Comfortable in low light",
  modeLight: "Light",
  modeLightDesc: "Bright and clear",
  modeCustom: "Custom",
  startupLabel: "When Your Computer Starts",
  autostartOnTitle: "Start automatically",
  autostartOnDesc: "Ready in the corner whenever you turn on your PC",
  autostartOffTitle: "Open manually",
  autostartOffDesc: "Only run Sanim when I open it myself",
  getStartedBtn: "Get Started",
  savingBtn: "Saving…",
  onboardingFooterHint: "You can change these anytime in Settings.",

  backBtn: "Back",
  settingsTitle: "Settings",
  accentColorLabel: "Panel Accent Color",
  accentColorHint:
    "Colors buttons and controls inside the panel. The mascot stays near-black.",
  chooseColorBtn: "Custom Color",
  panelColorLabel: "Panel Background",
  panelSolidnessLabel: "Panel Solidness",
  bubbleSizeLabel: "Detached Mascot Size",
  bubbleSmaller: "Smaller",
  bubbleLarger: "Larger",
  autostartSettingTitle: "Start automatically on boot",
  autostartSettingDesc: "Open Sanim quietly when you sign in",

  snipInstruction: "Drag across the area to copy • Press Esc to cancel",

  toastCopied: "Copied! Press Ctrl+V to paste",
  toastScreenshotReady: "Screenshot copied! Press Ctrl+V to paste",
  toastScreenshotFailed: "Could not take screenshot",
  toastSnipFailed: "Could not capture selected area",
  toastClipboardError: "Could not access clipboard",
};

const ID_COPY: SanimCopy = {
  appName: "Sanim",
  screenshotBtn: "Screenshot",
  screenshotFullScreen: "Layar Penuh",
  screenshotSelectArea: "Pilih Area",
  pinPanelTooltip: "Biarkan panel tetap terbuka",
  unpinPanelTooltip: "Lepas sematan panel",
  settingsTooltip: "Pengaturan",
  openBubbleAria: "Buka Sanim",
  closeBubbleAria: "Tutup Sanim",

  tabNotes: "Catatan",
  tabQuickText: "Teks Cepat",
  tabFocusTimer: "Timer Fokus",

  notesHeading: "Catatan",
  notesSaved: "Tersimpan",
  notesSaving: "Menyimpan…",
  notesPlaceholder: "Tulis catatan singkat, nomor telepon, atau pengingat…",
  todoHeading: "Daftar Tugas",
  todoPlaceholder: "Tambah tugas baru…",
  todoAddBtn: "Tambah",
  todoEmpty: "Belum ada tugas — tambahkan di atas.",
  todoDeleteTooltip: "Hapus tugas",

  quickTextHint: "Klik kartu mana saja untuk menyalin teksnya",
  quickTextNewBtn: "Baru",
  quickTextAddHeading: "Teks Cepat Baru",
  quickTextEditHeading: "Ubah Teks Cepat",
  quickTextTitlePlaceholder: "Judul (contoh: Alamat Rumah)",
  quickTextBodyPlaceholder: "Teks yang ingin disalin dengan sekali klik…",
  quickTextEmptyTitle: "Belum ada teks cepat tersimpan",
  quickTextEmptySubtitle:
    "Simpan alamat, nomor penting, atau pesan yang sering ditempel.",
  editTooltip: "Ubah",
  deleteTooltip: "Hapus",
  saveBtn: "Simpan",
  cancelBtn: "Batal",

  phaseFocus: "Fokus",
  phaseBreak: "Istirahat",
  soundOn: "Suara Aktif",
  soundMuted: "Senyap",
  timerStart: "Mulai",
  timerResume: "Lanjut",
  timerPause: "Jeda",
  timerResetTooltip: "Ulang timer",
  focusDurationLabel: "Durasi fokus",
  breakDurationLabel: "Durasi istirahat",
  minutesShort: "m",
  decreaseMinutesAria: "Kurangi menit",
  increaseMinutesAria: "Tambah menit",

  shortcutsHeading: "Pintasan Saya",
  shortcutsAddBtn: "Tambah",
  shortcutAddTitle: "Tambah Pintasan",
  shortcutEditTitle: "Ubah Pintasan",
  shortcutTypeBuiltIn: "Bawaan",
  shortcutTypeWebsite: "Situs Web",
  shortcutTypeAppFolder: "Aplikasi / Folder",
  builtInHelper: "Pilih alat bawaan untuk ditambahkan ke Pintasan Saya:",
  presetCalculator: "Kalkulator",
  presetCamera: "Kamera",
  presetFiles: "Manajer Berkas",
  presetAddSubtitle: (name) => `Tambahkan ${name} ke Pintasan Saya`,
  pickAppBtn: "Pilih Aplikasi / Berkas…",
  pickFolderBtn: "Pilih Folder…",
  websiteAddressLabel: "Alamat Situs Web",
  websiteAddressPlaceholder: "contoh: web.whatsapp.com",
  chosenAppFolderLabel: "Aplikasi / Folder Dipilih",
  chosenAppFolderPlaceholder: "Gunakan tombol di atas untuk memilih…",
  shortcutNameLabel: "Nama Pintasan",
  shortcutNameWebPlaceholder: "contoh: WhatsApp",
  shortcutNameLocalPlaceholder: "contoh: Dokumen Kerja",
  shortcutIconLabel: "Ikon",
  shortcutSaveChangesBtn: "Simpan Perubahan",
  shortcutAddConfirmBtn: "Tambah Pintasan",
  shortcutOpenFailed: (name) => `Tidak dapat membuka ${name}`,

  onboardingTitle: "Selamat Datang di Sanim",
  onboardingSubtitle: "Asisten harian yang tenang dan 100% pribadi.",
  languageLabel: "Bahasa",
  appearanceLabel: "Tampilan",
  modeDark: "Gelap",
  modeDarkDesc: "Nyaman di mata",
  modeLight: "Terang",
  modeLightDesc: "Cerah dan jelas",
  modeCustom: "Kustom",
  startupLabel: "Saat Komputer Dinyalakan",
  autostartOnTitle: "Mulai otomatis",
  autostartOnDesc: "Langsung siap di sudut layar saat komputer menyala",
  autostartOffTitle: "Buka manual",
  autostartOffDesc: "Hanya berjalan saat saya membukanya sendiri",
  getStartedBtn: "Mulai Gunakan",
  savingBtn: "Menyimpan…",
  onboardingFooterHint: "Dapat diubah kapan saja melalui Pengaturan.",

  backBtn: "Kembali",
  settingsTitle: "Pengaturan",
  accentColorLabel: "Warna Aksen Panel",
  accentColorHint:
    "Mewarnai tombol dan kontrol di dalam panel. Maskot tetap hitam pekat.",
  chooseColorBtn: "Pilih Warna",
  panelColorLabel: "Warna Latar Panel",
  panelSolidnessLabel: "Ketebalan Panel",
  bubbleSizeLabel: "Ukuran Maskot Lepas",
  bubbleSmaller: "Lebih Kecil",
  bubbleLarger: "Lebih Besar",
  autostartSettingTitle: "Mulai otomatis saat komputer menyala",
  autostartSettingDesc: "Jalankan Sanim secara otomatis saat masuk",

  snipInstruction: "Tarik area layar yang ingin disalin • Tekan Esc untuk batal",

  toastCopied: "Tersalin! Tekan Ctrl+V untuk menempel",
  toastScreenshotReady: "Tangkapan layar tersalin! Tekan Ctrl+V untuk menempel",
  toastScreenshotFailed: "Gagal mengambil tangkapan layar",
  toastSnipFailed: "Gagal menangkap area pilihan",
  toastClipboardError: "Tidak dapat mengakses papan klip",
};

export function getCopy(lang: Language | undefined): SanimCopy {
  return lang === "id" ? ID_COPY : EN_COPY;
}

export function translateToastKey(key: string, copy: SanimCopy): string {
  switch (key) {
    case "copied":
      return copy.toastCopied;
    case "screenshot_ready":
      return copy.toastScreenshotReady;
    case "screenshot_failed":
      return copy.toastScreenshotFailed;
    case "snip_failed":
      return copy.toastSnipFailed;
    default:
      return key;
  }
}

export function localizeShortcutDisplayName(
  kind: string,
  target: string,
  savedName: string,
  copy: SanimCopy
): string {
  if (kind !== "preset") return savedName;
  const normalized = savedName.trim().toLowerCase();
  if (
    target === "calculator" &&
    (normalized === "calculator" || normalized === "kalkulator")
  ) {
    return copy.presetCalculator;
  }
  if (
    target === "camera" &&
    (normalized === "camera" || normalized === "kamera")
  ) {
    return copy.presetCamera;
  }
  if (
    target === "files" &&
    (normalized === "files" ||
      normalized === "file manager" ||
      normalized === "berkas" ||
      normalized === "manajer berkas")
  ) {
    return copy.presetFiles;
  }
  return savedName;
}
