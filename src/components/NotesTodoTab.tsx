import React, { useEffect, useRef, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import type { SanimCopy } from "../lib/i18n";
import { addTodo, deleteTodo, saveNotes, toggleTodo } from "../lib/tauri";
import type { PersistedState, TodoItem } from "../types/sanim";

interface NotesTodoTabProps {
  notes: string;
  todos: TodoItem[];
  copy: SanimCopy;
  onStateSync: (next: PersistedState) => void;
}

const NOTES_AUTOSAVE_DEBOUNCE_MS = 400;

export const NotesTodoTab: React.FC<NotesTodoTabProps> = ({
  notes,
  todos,
  copy,
  onStateSync,
}) => {
  const [draftNotes, setDraftNotes] = useState(notes);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const [newTodoText, setNewTodoText] = useState("");
  const debounceTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef(notes);
  const lastSavedNotesRef = useRef(notes);

  useEffect(() => {
    if (
      debounceTimerRef.current === null &&
      notes !== lastSavedNotesRef.current
    ) {
      setDraftNotes(notes);
      latestDraftRef.current = notes;
      lastSavedNotesRef.current = notes;
    }
  }, [notes]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        if (latestDraftRef.current !== lastSavedNotesRef.current) {
          void saveNotes(latestDraftRef.current);
        }
      }
    };
  }, []);

  const handleNotesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setDraftNotes(val);
    latestDraftRef.current = val;
    setSaveStatus("saving");

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      lastSavedNotesRef.current = val;
      void saveNotes(val)
        .then((updated) => {
          onStateSync(updated);
          setSaveStatus("saved");
        })
        .catch(() => {
          setSaveStatus("idle");
        });
    }, NOTES_AUTOSAVE_DEBOUNCE_MS);
  };

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTodoText.trim();
    if (!trimmed) return;
    setNewTodoText("");
    const updated = await addTodo(trimmed);
    onStateSync(updated);
  };

  const handleToggleTodo = async (id: string) => {
    const updated = await toggleTodo(id);
    onStateSync(updated);
  };

  const handleDeleteTodo = async (id: string) => {
    const updated = await deleteTodo(id);
    onStateSync(updated);
  };

  return (
    <div className="sanim-tab-fade h-full flex flex-col gap-3">
      {/* Notes Surface (calm tonal contrast, zero nested borders) */}
      <section
        className="rounded-2xl px-3.5 py-3 flex flex-col shrink-0"
        style={{ backgroundColor: "var(--sanim-surface)" }}
      >
        <div className="flex items-center justify-between mb-1.5">
          <h2 className="text-[15px] font-semibold">{copy.notesHeading}</h2>
          {saveStatus !== "idle" && (
            <span
              className="text-[13px]"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {saveStatus === "saving" ? copy.notesSaving : copy.notesSaved}
            </span>
          )}
        </div>
        <textarea
          rows={3}
          value={draftNotes}
          onChange={handleNotesChange}
          placeholder={copy.notesPlaceholder}
          className="w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none"
          style={{ color: "var(--sanim-panel-fg)" }}
        />
      </section>

      {/* To-Do Checklist Surface */}
      <section
        className="flex-1 min-h-0 rounded-2xl px-3.5 py-3 flex flex-col"
        style={{ backgroundColor: "var(--sanim-surface)" }}
      >
        <div className="flex items-center justify-between mb-2 shrink-0">
          <h2 className="text-[15px] font-semibold">{copy.todoHeading}</h2>
          {todos.length > 0 && (
            <span
              className="text-[13px] font-medium"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {todos.filter((t) => t.completed).length} / {todos.length}
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => void handleAddTodo(e)}
          className="flex items-center gap-2 mb-2.5 shrink-0"
        >
          <input
            type="text"
            value={newTodoText}
            onChange={(e) => setNewTodoText(e.target.value)}
            placeholder={copy.todoPlaceholder}
            className="flex-1 min-w-0 h-10 px-3 rounded-xl text-[14px] outline-none"
            style={{
              backgroundColor: "var(--sanim-surface-hover)",
              color: "var(--sanim-panel-fg)",
            }}
          />
          <button
            type="submit"
            className="sanim-pressable h-10 px-3.5 rounded-xl text-[14px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            style={{
              backgroundColor: "var(--sanim-accent)",
              color: "var(--sanim-accent-fg)",
            }}
          >
            <Plus className="w-4 h-4" />
            <span>{copy.todoAddBtn}</span>
          </button>
        </form>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
          {todos.length === 0 ? (
            <p
              className="text-[14px] text-center py-5"
              style={{ color: "var(--sanim-panel-muted)" }}
            >
              {copy.todoEmpty}
            </p>
          ) : (
            todos.map((todo) => (
              <div
                key={todo.id}
                className="flex items-center justify-between gap-2 px-2.5 min-h-[42px] rounded-xl"
                style={{ backgroundColor: "var(--sanim-surface-hover)" }}
              >
                <button
                  type="button"
                  onClick={() => void handleToggleTodo(todo.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 py-1.5 text-left cursor-pointer"
                >
                  <span
                    className="w-5 h-5 rounded-md flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: todo.completed
                        ? "var(--sanim-accent)"
                        : "transparent",
                      border: todo.completed
                        ? "1.5px solid var(--sanim-accent)"
                        : "1.5px solid var(--sanim-panel-muted)",
                      color: "var(--sanim-accent-fg)",
                    }}
                  >
                    {todo.completed && <Check className="w-3.5 h-3.5" />}
                  </span>

                  {/* Text wrapper with GPU 200ms left-to-right strikethrough sweep */}
                  <span
                    className="sanim-todo-text relative text-[14.5px] truncate"
                    style={{
                      opacity: todo.completed ? 0.58 : 1,
                    }}
                  >
                    {todo.text}
                    <span
                      aria-hidden="true"
                      className={`sanim-todo-strike ${
                        todo.completed ? "is-checked" : ""
                      }`}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  title={copy.todoDeleteTooltip}
                  aria-label={copy.todoDeleteTooltip}
                  onClick={() => void handleDeleteTodo(todo.id)}
                  className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer opacity-70 hover:opacity-100 transition-opacity shrink-0"
                  style={{ color: "var(--sanim-panel-muted)" }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
