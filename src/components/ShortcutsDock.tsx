import React, { useState } from "react";
import {
  ArrowLeft,
  FolderOpen,
  Globe,
  Laptop,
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
  onToast: (message: string) => void;
  onOpenAdd: () => void;
  onOpenEdit: (shortcut: CustomShortcut) => void;
}

export const ShortcutsDock: React.FC<ShortcutsDockProps> = ({
  shortcuts,
  copy,
  onToast,
  onOpenAdd,
  onOpenEdit,
}) => {
  const handleLaunch = async (sc: CustomShortcut, displayName: string) => {
    try {
      await launchShortcut(sc.id);
    } catch {
      onToast(copy.shortcutOpenFailed(displayName));
    }
  };

  return (
    <section className="sanim-shortcuts-section">
      {/* Header row: title on left, "+ Add" ghost button on right */}
      <div className="sanim-shortcuts-header">
        <span className="sanim-label" style={{ fontWeight: 600 }}>
          {copy.shortcutsHeading}
        </span>

        <button
          type="button"
          onClick={onOpenAdd}
          className="sanim-pressable sanim-ghost-btn"
          style={{ color: "var(--sanim-accent)" }}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>{copy.shortcutsAddBtn}</span>
        </button>
      </div>

      {/* Grid: repeat(auto-fill, minmax(76px, 1fr)), gap 8px, >= 76x76 tiles, 28px icon, 2-line clamp */}
      <div className="sanim-shortcuts-grid">
        {shortcuts.map((sc) => {
          const displayName = localizeShortcutDisplayName(
            sc.kind,
            sc.target,
            sc.name,
            copy
          );
          return (
            <button
              key={sc.id}
              type="button"
              title={displayName}
              onClick={() => void handleLaunch(sc, displayName)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenEdit(sc);
              }}
              className="sanim-pressable sanim-shortcut-tile"
            >
              <span className="sanim-shortcut-icon" aria-hidden="true">
                {sc.icon}
              </span>
              <span className="sanim-shortcut-name">{displayName}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

interface ShortcutEditorViewProps {
  editingShortcut: CustomShortcut | null;
  copy: SanimCopy;
  onStateSync: (next: PersistedState) => void;
  onClose: () => void;
}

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

  const handleDeleteCurrent = async () => {
    if (!editingShortcut) return;
    const updated = await deleteShortcut(editingShortcut.id);
    onStateSync(updated);
    onClose();
  };

  return (
    <div className="sanim-tab-fade sanim-subview-body sanim-scroll-area">
      <div className="sanim-header-row">
        <button
          type="button"
          onClick={onClose}
          className="sanim-pressable sanim-control-btn-sm"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: "var(--sanim-panel-fg)",
          }}
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>{copy.backBtn}</span>
        </button>

        <span className="sanim-header-title">
          {editingShortcut ? copy.shortcutEditTitle : copy.shortcutAddTitle}
        </span>
      </div>

      {/* 3-category segmented picker */}
      <div className="sanim-tabs-segmented">
        {(
          [
            {
              id: "preset",
              label: copy.shortcutTypeBuiltIn,
              icon: <Laptop className="w-3.5 h-3.5 shrink-0" />,
            },
            {
              id: "url",
              label: copy.shortcutTypeWebsite,
              icon: <Globe className="w-3.5 h-3.5 shrink-0" />,
            },
            {
              id: "local_path",
              label: copy.shortcutTypeAppFolder,
              icon: <FolderOpen className="w-3.5 h-3.5 shrink-0" />,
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
              className="sanim-pressable sanim-tab-btn"
              style={{
                gap: "var(--space-1)",
                fontSize: "var(--font-label-size)",
                backgroundColor: active
                  ? "var(--sanim-accent)"
                  : "transparent",
                color: active
                  ? "var(--sanim-accent-fg)"
                  : "var(--sanim-panel-muted)",
              }}
            >
              {flow.icon}
              <span>{flow.label}</span>
            </button>
          );
        })}
      </div>

      {kind === "preset" ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-2)",
          }}
        >
          <p className="sanim-label" style={{ margin: 0 }}>
            {copy.builtInHelper}
          </p>
          {builtInPresets.map((preset) => (
            <button
              key={preset.target}
              type="button"
              onClick={() => void handleAddPreset(preset)}
              className="sanim-pressable"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "var(--space-3)",
                padding: "var(--space-3)",
                borderRadius: "var(--radius-card)",
                border: 0,
                backgroundColor: "var(--sanim-surface)",
                color: "var(--sanim-panel-fg)",
                textAlign: "left",
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: "24px", lineHeight: 1 }}>
                {preset.icon}
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{preset.name}</div>
                <div className="sanim-label">
                  {copy.presetAddSubtitle(preset.name)}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSaveCustom(e)}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-3)",
          }}
        >
          {kind === "local_path" && (
            <div className="sanim-screenshot-bar">
              <button
                type="button"
                onClick={() => void handlePickLocal(false)}
                className="sanim-pressable sanim-control-btn-sm"
                style={{
                  backgroundColor: "var(--sanim-surface-hover)",
                  color: "var(--sanim-panel-fg)",
                }}
              >
                {copy.pickAppBtn}
              </button>
              <button
                type="button"
                onClick={() => void handlePickLocal(true)}
                className="sanim-pressable sanim-control-btn-sm"
                style={{
                  backgroundColor: "var(--sanim-surface-hover)",
                  color: "var(--sanim-panel-fg)",
                }}
              >
                {copy.pickFolderBtn}
              </button>
            </div>
          )}

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-1)",
            }}
          >
            <label className="sanim-label">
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
              style={{
                minHeight: "var(--control-sm)",
                padding: "0 var(--space-3)",
                borderRadius: "var(--radius-control)",
                border: 0,
                outline: "none",
                backgroundColor: "var(--sanim-surface)",
                color: "var(--sanim-panel-fg)",
              }}
              required
            />
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-1)",
            }}
          >
            <label className="sanim-label">{copy.shortcutNameLabel}</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                kind === "url"
                  ? copy.shortcutNameWebPlaceholder
                  : copy.shortcutNameLocalPlaceholder
              }
              style={{
                minHeight: "var(--control-sm)",
                padding: "0 var(--space-3)",
                borderRadius: "var(--radius-control)",
                border: 0,
                outline: "none",
                backgroundColor: "var(--sanim-surface)",
                color: "var(--sanim-panel-fg)",
              }}
              required
            />
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--space-1)",
            }}
          >
            <label className="sanim-label">{copy.shortcutIconLabel}</label>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(8, minmax(0, 1fr))",
                gap: "var(--space-1)",
              }}
            >
              {EMOJI_CHOICES.map((em) => {
                const selected = icon === em;
                return (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setIcon(em)}
                    className="sanim-pressable"
                    style={{
                      minHeight: "var(--control-sm)",
                      minWidth: "32px",
                      borderRadius: "var(--radius-control)",
                      border: 0,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "18px",
                      cursor: "pointer",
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

          <button
            type="submit"
            className="sanim-pressable sanim-primary-btn"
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

      {editingShortcut && (
        <button
          type="button"
          onClick={() => void handleDeleteCurrent()}
          className="sanim-pressable sanim-control-btn-sm"
          style={{
            backgroundColor: "var(--sanim-surface)",
            color: "var(--sanim-panel-muted)",
          }}
        >
          <Trash2 className="w-4 h-4 shrink-0" />
          <span>{copy.deleteTooltip}</span>
        </button>
      )}
    </div>
  );
};
