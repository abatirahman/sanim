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
    }, 240);

    try {
      await copySnippetToClipboard(item.content);
    } catch {
      onLocalToast(copy.toastClipboardError);
    }
  };

  return (
    <div className="sanim-tab-fade h-full flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span
          className="text-[14px]"
          style={{ color: "var(--sanim-panel-muted)" }}
        >
          {copy.quickTextHint}
        </span>
        {!isAdding && !editingId && (
          <button
            type="button"
            onClick={openNewEditor}
            className="sanim-pressable inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-[14px] font-semibold cursor-pointer shrink-0"
            style={{
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
            }}
          >
            <Plus className="w-4 h-4" />
            <span>{copy.quickTextNewBtn}</span>
          </button>
        )}
      </div>

      {(isAdding || editingId) && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-2xl p-3.5 flex flex-col gap-2.5 shrink-0"
          style={{
            backgroundColor: "var(--sanim-surface)",
            boxShadow: "inset 0 0 0 1.5px var(--sanim-accent)",
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold">
              {editingId ? copy.quickTextEditHeading : copy.quickTextAddHeading}
            </span>
            <button
              type="button"
              onClick={closeEditor}
              aria-label={copy.cancelBtn}
              className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={copy.quickTextTitlePlaceholder}
            className="h-10 px-3 rounded-xl text-[14px] outline-none"
            style={{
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
            className="p-3 rounded-xl text-[14px] leading-relaxed resize-none outline-none"
            style={{
              backgroundColor: "var(--sanim-surface-hover)",
              color: "var(--sanim-panel-fg)",
            }}
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeEditor}
              className="h-10 px-3.5 rounded-xl text-[14px] font-medium cursor-pointer"
              style={{
                backgroundColor: "var(--sanim-surface-hover)",
                color: "var(--sanim-panel-muted)",
              }}
            >
              {copy.cancelBtn}
            </button>
            <button
              type="submit"
              className="sanim-pressable inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-[14px] font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--sanim-accent)",
                color: "var(--sanim-accent-fg)",
              }}
            >
              <Check className="w-4 h-4" />
              <span>{copy.saveBtn}</span>
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
        {snippets.length === 0 && !isAdding ? (
          <div
            className="h-full rounded-2xl p-6 flex flex-col items-center justify-center text-center"
            style={{ backgroundColor: "var(--sanim-surface)" }}
          >
            <Copy
              className="w-7 h-7 mb-2"
              style={{ color: "var(--sanim-panel-subtle)" }}
            />
            <p className="text-[15px] font-semibold">
              {copy.quickTextEmptyTitle}
            </p>
            <p
              className="text-[14px] mt-1 leading-relaxed max-w-[260px]"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {copy.quickTextEmptySubtitle}
            </p>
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
                className="sanim-pressable relative rounded-2xl px-3.5 py-3 cursor-pointer overflow-hidden outline-none"
                style={{ backgroundColor: "var(--sanim-surface)" }}
              >
                {/* GPU opacity-only subtle accent flash overlay */}
                <span
                  aria-hidden="true"
                  className={`sanim-snippet-flash ${
                    isFlashing ? "is-active" : ""
                  } absolute inset-0 rounded-2xl`}
                  style={{ backgroundColor: "var(--sanim-accent-soft)" }}
                />

                <div className="relative flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-semibold truncate">
                      {item.title}
                    </div>
                    <div
                      className="text-[14px] mt-0.5 line-clamp-2 break-words leading-snug"
                      style={{ color: "var(--sanim-panel-muted)" }}
                    >
                      {item.content}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={copy.editTooltip}
                      aria-label={copy.editTooltip}
                      onClick={(e) => openEditEditor(item, e)}
                      className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer opacity-75 hover:opacity-100 transition-opacity"
                      style={{ color: "var(--sanim-panel-muted)" }}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      title={copy.deleteTooltip}
                      aria-label={copy.deleteTooltip}
                      onClick={(e) => void handleDelete(item.id, e)}
                      className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer opacity-75 hover:opacity-100 transition-opacity"
                      style={{ color: "var(--sanim-panel-muted)" }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
