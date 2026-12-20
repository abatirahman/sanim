import React, { useState } from "react";
import {
  ArrowLeft,
  FolderOpen,
  Globe,
  Laptop,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { localizeShortcutDisplayName, type SanimCopy } from "../lib/i18n";
import {
  deleteShortcut,
  launchShortcut,
  pickLocalPathWithGuard,
  upsertShortcut,
} from "../lib/tauri";
import type {
  CustomShortcut,
  PersistedState,
  ShortcutKind,
} from "../types/sanim";

interface ShortcutsDockProps {
  shortcuts: CustomShortcut[];
  copy: SanimCopy;
  onStateSync: (next: PersistedState) => void;
  onToast: (message: string) => void;
  onOpenAdd: () => void;
  onOpenEdit: (shortcut: CustomShortcut) => void;
}

export const ShortcutsDock: React.FC<ShortcutsDockProps> = ({
  shortcuts,
  copy,
  onStateSync,
  onToast,
  onOpenAdd,
  onOpenEdit,
}) => {
  const handleRemove = async (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const updated = await deleteShortcut(id);
    onStateSync(updated);
  };

  const handleLaunch = async (sc: CustomShortcut, displayName: string) => {
    try {
      await launchShortcut(sc.id);
    } catch {
      onToast(copy.shortcutOpenFailed(displayName));
    }
  };

  return (
    <footer
      className="px-4 py-3 shrink-0"
      style={{
        borderTop: "1px solid var(--sanim-panel-border)",
        backgroundColor: "var(--sanim-dock-bg)",
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-[14px] font-semibold">
          {copy.shortcutsHeading}
        </span>
        <button
          type="button"
          onClick={onOpenAdd}
          className="sanim-pressable inline-flex items-center gap-1 min-h-[36px] px-3 rounded-xl text-[14px] font-semibold cursor-pointer"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: "var(--sanim-accent)",
          }}
        >
          <Plus className="w-4 h-4" />
          <span>{copy.shortcutsAddBtn}</span>
        </button>
      </div>

      <div className="grid grid-cols-4 gap-2 max-h-[124px] overflow-y-auto pr-0.5">
        {shortcuts.map((sc) => {
          const displayName = localizeShortcutDisplayName(
            sc.kind,
            sc.target,
            sc.name,
            copy
          );
          return (
            <div
              key={sc.id}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenEdit(sc);
              }}
              className="group relative"
            >
              <button
                type="button"
                title={displayName}
                onClick={() => void handleLaunch(sc, displayName)}
                className="sanim-pressable w-full min-h-[56px] py-1.5 px-1.5 rounded-2xl flex flex-col items-center justify-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: "var(--sanim-surface)",
                  color: "var(--sanim-panel-fg)",
                }}
              >
                <span className="text-lg leading-none">{sc.icon}</span>
                <span
                  className="text-[13px] font-medium truncate max-w-full"
                  style={{ color: "var(--sanim-panel-muted)" }}
                >
                  {displayName}
                </span>
              </button>

              {/* Hover Edit / Delete controls */}
              <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-1 -right-1 flex items-center gap-0.5">
                <button
                  type="button"
                  title={copy.editTooltip}
                  aria-label={copy.editTooltip}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenEdit(sc);
                  }}
                  className="w-6 h-6 rounded-full flex items-center justify-center shadow cursor-pointer"
                  style={{
                    backgroundColor: "var(--sanim-panel-solid-bg)",
                    color: "var(--sanim-panel-fg)",
                  }}
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title={copy.deleteTooltip}
                  aria-label={copy.deleteTooltip}
                  onClick={(e) => void handleRemove(sc.id, e)}
                  className="w-6 h-6 rounded-full flex items-center justify-center shadow cursor-pointer"
                  style={{
                    backgroundColor: "var(--sanim-panel-solid-bg)",
                    color: "var(--sanim-panel-fg)",
                  }}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </footer>
  );
};

interface ShortcutEditorViewProps {
  editingShortcut: CustomShortcut | null;
  copy: SanimCopy;
  onStateSync: (next: PersistedState) => void;
  onClose: () => void;
}

// Strictly unique icon list — zero duplicate globe emojis
const EMOJI_CHOICES = ["🌐", "💬", "📂", "🎵", "📝", "🎮", "🛠️", "⚡"] as const;

export const ShortcutEditorView: React.FC<ShortcutEditorViewProps> = ({
  editingShortcut,
  copy,
  onStateSync,
  onClose,
}) => {
  const [kind, setKind] = useState<ShortcutKind>(
    editingShortcut?.kind ?? "url"
  );
  const [name, setName] = useState(editingShortcut?.name ?? "");
  const [icon, setIcon] = useState(editingShortcut?.icon ?? "🌐");
  const [target, setTarget] = useState(editingShortcut?.target ?? "");

  const builtInPresets = [
    { target: "calculator", name: copy.presetCalculator, icon: "🧮" },
    { target: "camera", name: copy.presetCamera, icon: "📷" },
    { target: "files", name: copy.presetFiles, icon: "📁" },
  ] as const;

  const handlePickLocal = async (directory: boolean) => {
    const chosen = await pickLocalPathWithGuard(directory);
    if (!chosen) return;
    setTarget(chosen);
    if (!name.trim()) {
      const parts = chosen.replace(/\\/g, "/").split("/").filter(Boolean);
      const last = parts[parts.length - 1] ?? "Shortcut";
      setName(last.replace(/\.(exe|lnk|desktop)$/i, ""));
    }
    setIcon(directory ? "📂" : "⚡");
  };

  const handleAddPreset = async (preset: (typeof builtInPresets)[number]) => {
    const updated = await upsertShortcut({
      id: editingShortcut?.id,
      name: preset.name,
      icon: preset.icon,
      kind: "preset",
      target: preset.target,
    });
    onStateSync(updated);
    onClose();
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !target.trim()) return;
    const updated = await upsertShortcut({
      id: editingShortcut?.id,
      name: name.trim(),
      icon: icon.trim() || "⚡",
      kind,
      target: target.trim(),
    });
    onStateSync(updated);
    onClose();
  };

  return (
    <div
      className="sanim-tab-fade flex-1 flex flex-col px-5 py-4 overflow-y-auto gap-3.5"
      style={{ backgroundColor: "var(--sanim-panel-solid-bg)" }}
    >
      {/* Full-Panel Solid Sub-View Header */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="sanim-pressable inline-flex items-center gap-2 min-h-[40px] px-3 -ml-2 rounded-xl text-[15px] font-semibold cursor-pointer"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: "var(--sanim-panel-fg)",
          }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{copy.backBtn}</span>
        </button>

        <h2 className="text-[16px] font-semibold">
          {editingShortcut ? copy.shortcutEditTitle : copy.shortcutAddTitle}
        </h2>
      </div>

      {/* 3 Everyday Shortcut Categories */}
      <div className="grid grid-cols-3 gap-2 shrink-0">
        {(
          [
            {
              id: "preset",
              label: copy.shortcutTypeBuiltIn,
              icon: <Laptop className="w-4 h-4" />,
            },
            {
              id: "url",
              label: copy.shortcutTypeWebsite,
              icon: <Globe className="w-4 h-4" />,
            },
            {
              id: "local_path",
              label: copy.shortcutTypeAppFolder,
              icon: <FolderOpen className="w-4 h-4" />,
            },
          ] as const
        ).map((flow) => {
          const active = kind === flow.id;
          return (
            <button
              key={flow.id}
              type="button"
              onClick={() => {
                setKind(flow.id);
                if (flow.id === "url") setIcon("🌐");
                if (flow.id === "local_path") setIcon("📂");
              }}
              className="sanim-pressable flex flex-col items-center justify-center gap-1 min-h-[56px] px-2 rounded-2xl text-[13.5px] font-semibold cursor-pointer"
              style={{
                backgroundColor: active
                  ? "var(--sanim-accent)"
                  : "var(--sanim-surface)",
                color: active
                  ? "var(--sanim-accent-fg)"
                  : "var(--sanim-panel-fg)",
              }}
            >
              {flow.icon}
              <span className="text-center leading-tight">{flow.label}</span>
            </button>
          );
        })}
      </div>

      {kind === "preset" ? (
        <div className="space-y-2.5 flex-1">
          <p
            className="text-[14px]"
            style={{ color: "var(--sanim-panel-muted)" }}
          >
            {copy.builtInHelper}
          </p>
          {builtInPresets.map((preset) => (
            <button
              key={preset.target}
              type="button"
              onClick={() => void handleAddPreset(preset)}
              className="sanim-pressable w-full flex items-center gap-3.5 p-3.5 rounded-2xl text-left cursor-pointer min-h-[62px]"
              style={{ backgroundColor: "var(--sanim-surface)" }}
            >
              <span className="text-2xl leading-none">{preset.icon}</span>
              <div>
                <div className="text-[15px] font-semibold">{preset.name}</div>
                <div
                  className="text-[13.5px] mt-0.5"
                  style={{ color: "var(--sanim-panel-muted)" }}
                >
                  {copy.presetAddSubtitle(preset.name)}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSaveCustom(e)}
          className="flex-1 flex flex-col justify-between gap-3.5"
        >
          <div className="space-y-3">
            {kind === "local_path" && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handlePickLocal(false)}
                  className="sanim-pressable min-h-[42px] px-3 rounded-xl text-[14px] font-semibold cursor-pointer"
                  style={{ backgroundColor: "var(--sanim-surface-hover)" }}
                >
                  {copy.pickAppBtn}
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickLocal(true)}
                  className="sanim-pressable min-h-[42px] px-3 rounded-xl text-[14px] font-semibold cursor-pointer"
                  style={{ backgroundColor: "var(--sanim-surface-hover)" }}
                >
                  {copy.pickFolderBtn}
                </button>
              </div>
            )}

            <div>
              <label className="block text-[14px] font-semibold mb-1.5">
                {kind === "url"
                  ? copy.websiteAddressLabel
                  : copy.chosenAppFolderLabel}
              </label>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={
                  kind === "url"
                    ? copy.websiteAddressPlaceholder
                    : copy.chosenAppFolderPlaceholder
                }
                className="w-full h-11 px-3.5 rounded-xl text-[14.5px] outline-none"
                style={{
                  backgroundColor: "var(--sanim-surface)",
                  color: "var(--sanim-panel-fg)",
                }}
                required
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold mb-1.5">
                {copy.shortcutNameLabel}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  kind === "url"
                    ? copy.shortcutNameWebPlaceholder
                    : copy.shortcutNameLocalPlaceholder
                }
                className="w-full h-11 px-3.5 rounded-xl text-[14.5px] outline-none"
                style={{
                  backgroundColor: "var(--sanim-surface)",
                  color: "var(--sanim-panel-fg)",
                }}
                required
              />
            </div>

            <div>
              <label className="block text-[14px] font-semibold mb-1.5">
                {copy.shortcutIconLabel}
              </label>
              <div className="grid grid-cols-8 gap-1.5">
                {EMOJI_CHOICES.map((em) => {
                  const selected = icon === em;
                  return (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setIcon(em)}
                      className="sanim-pressable h-10 rounded-xl flex items-center justify-center text-lg cursor-pointer"
                      style={{
                        backgroundColor: selected
                          ? "var(--sanim-accent-soft)"
                          : "var(--sanim-surface)",
                        boxShadow: selected
                          ? "inset 0 0 0 2px var(--sanim-accent)"
                          : "none",
                      }}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="sanim-pressable w-full min-h-[44px] rounded-2xl text-[15px] font-semibold shadow-sm cursor-pointer"
            style={{
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
            }}
          >
            {editingShortcut
              ? copy.shortcutSaveChangesBtn
              : copy.shortcutAddConfirmBtn}
          </button>
        </form>
      )}
    </div>
  );
};
