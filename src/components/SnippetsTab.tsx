import React, { useState } from "react";
import { Check, Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import type { SanimCopy } from "../lib/i18n";
import {
  copySnippetToClipboard,
  deleteSnippet,
  upsertSnippet,
} from "../lib/tauri";
import type { PersistedState, SnippetItem } from "../types/sanim";

interface SnippetsTabProps {
  snippets: SnippetItem[];
  copy: SanimCopy;
  onStateSync: (next: PersistedState) => void;
  onLocalToast: (msg: string) => void;
}

export const SnippetsTab: React.FC<SnippetsTabProps> = ({
  snippets,
  copy,
  onStateSync,
  onLocalToast,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [flashingId, setFlashingId] = useState<string | null>(null);

  const openNewEditor = () => {
    setEditingId(null);
    setTitle("");
    setContent("");
    setIsAdding(true);
  };

  const openEditEditor = (item: SnippetItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setIsAdding(false);
    setEditingId(item.id);
    setTitle(item.title);
    setContent(item.content);
  };

  const closeEditor = () => {
    setIsAdding(false);
    setEditingId(null);
    setTitle("");
    setContent("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const updated = await upsertSnippet({
      id: editingId ?? undefined,
      title: title.trim(),
      content,
    });
    onStateSync(updated);
    closeEditor();
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = await deleteSnippet(id);
    onStateSync(updated);
    if (editingId === id) closeEditor();
  };

  const handleCopyCard = async (item: SnippetItem) => {
    setFlashingId(item.id);
    window.setTimeout(() => {
      setFlashingId((cur) => (cur === item.id ? null : cur));
    }, 220);

    try {
      await copySnippetToClipboard(item.content);
    } catch {
      onLocalToast(copy.toastClipboardError);
    }
  };

  return (
    <div
      className="sanim-tab-fade"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-3)",
      }}
    >
      <div className="sanim-header-row">
        <span className="sanim-label">{copy.quickTextHint}</span>
        {!isAdding && !editingId && (
          <button
            type="button"
            onClick={openNewEditor}
            className="sanim-pressable sanim-control-btn-sm"
            style={{
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{copy.quickTextNewBtn}</span>
          </button>
        )}
      </div>

      {(isAdding || editingId) && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="sanim-card"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--space-3)",
            boxShadow: "inset 0 0 0 1.5px var(--sanim-accent)",
          }}
        >
          <div className="sanim-header-row">
            <span style={{ fontWeight: 600 }}>
              {editingId ? copy.quickTextEditHeading : copy.quickTextAddHeading}
            </span>
            <button
              type="button"
              onClick={closeEditor}
              aria-label={copy.cancelBtn}
              className="sanim-icon-btn"
              style={{
                width: "32px",
                height: "32px",
                background: "transparent",
                color: "var(--sanim-panel-muted)",
              }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={copy.quickTextTitlePlaceholder}
            style={{
              minHeight: "var(--control-sm)",
              padding: "0 var(--space-3)",
              borderRadius: "var(--radius-control)",
              border: 0,
              outline: "none",
              backgroundColor: "var(--sanim-surface-hover)",
              color: "var(--sanim-panel-fg)",
            }}
            required
          />
          <textarea
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={copy.quickTextBodyPlaceholder}
            style={{
              padding: "var(--space-3)",
              borderRadius: "var(--radius-control)",
              border: 0,
              outline: "none",
              resize: "none",
              backgroundColor: "var(--sanim-surface-hover)",
              color: "var(--sanim-panel-fg)",
            }}
            required
          />
          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "var(--space-2)",
            }}
          >
            <button
              type="button"
              onClick={closeEditor}
              className="sanim-control-btn-sm"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-muted)",
              }}
            >
              {copy.cancelBtn}
            </button>
            <button
              type="submit"
              className="sanim-pressable sanim-control-btn-sm"
              style={{
                backgroundColor: "var(--sanim-accent)",
                color: "var(--sanim-accent-fg)",
                fontWeight: 600,
              }}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{copy.saveBtn}</span>
            </button>
          </div>
        </form>
      )}

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
        }}
      >
        {snippets.length === 0 && !isAdding ? (
          <div
            className="sanim-card"
            style={{
              padding: "var(--space-6) var(--space-4)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "var(--space-2)",
              textAlign: "center",
            }}
          >
            <Copy
              className="w-6 h-6"
              style={{ color: "var(--sanim-panel-subtle)" }}
            />
            <div style={{ fontWeight: 600 }}>{copy.quickTextEmptyTitle}</div>
            <div className="sanim-label">{copy.quickTextEmptySubtitle}</div>
          </div>
        ) : (
          snippets.map((item) => {
            const isFlashing = flashingId === item.id;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => void handleCopyCard(item)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void handleCopyCard(item);
                  }
                }}
                className="sanim-pressable sanim-card"
                style={{
                  padding: "var(--space-3)",
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: "var(--space-2)",
                  cursor: "pointer",
                  outline: "none",
                  backgroundColor: isFlashing
                    ? "var(--sanim-accent-soft)"
                    : "var(--sanim-surface)",
                }}
              >
                <div style={{ flex: "1 1 auto" }}>
                  <div style={{ fontWeight: 600 }}>{item.title}</div>
                  <div
                    className="sanim-label"
                    style={{
                      marginTop: "var(--space-1)",
                      display: "-webkit-box",
                      WebkitBoxOrient: "vertical",
                      WebkitLineClamp: 2,
                      overflow: "hidden",
                      wordBreak: "break-word",
                    }}
                  >
                    {item.content}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--space-1)",
                    flexShrink: 0,
                  }}
                >
                  <button
                    type="button"
                    title={copy.editTooltip}
                    aria-label={copy.editTooltip}
                    onClick={(e) => openEditEditor(item, e)}
                    className="sanim-icon-btn"
                    style={{
                      width: "32px",
                      height: "32px",
                      background: "transparent",
                      color: "var(--sanim-panel-muted)",
                    }}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title={copy.deleteTooltip}
                    aria-label={copy.deleteTooltip}
                    onClick={(e) => void handleDelete(item.id, e)}
                    className="sanim-icon-btn"
                    style={{
                      width: "32px",
                      height: "32px",
                      background: "transparent",
                      color: "var(--sanim-panel-muted)",
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
