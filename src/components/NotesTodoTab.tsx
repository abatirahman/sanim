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
  twoColumnRightFooter?: React.ReactNode;
}

const NOTES_AUTOSAVE_DEBOUNCE_MS = 400;

export const NotesTodoTab: React.FC<NotesTodoTabProps> = ({
  notes,
  todos,
  copy,
  onStateSync,
  twoColumnRightFooter,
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

  const notesCard = (
    <section
      className="sanim-card"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        flex: twoColumnRightFooter ? "1 1 auto" : undefined,
        minHeight: twoColumnRightFooter ? 0 : undefined,
      }}
    >
      <div className="sanim-header-row">
        <span className="sanim-label" style={{ fontWeight: 600 }}>
          {copy.notesHeading}
        </span>
        {saveStatus !== "idle" && (
          <span className="sanim-label">
            {saveStatus === "saving" ? copy.notesSaving : copy.notesSaved}
          </span>
        )}
      </div>
      <textarea
        rows={twoColumnRightFooter ? 6 : 3}
        value={draftNotes}
        onChange={handleNotesChange}
        placeholder={copy.notesPlaceholder}
        className={twoColumnRightFooter ? "sanim-scroll-area" : undefined}
        style={{
          width: "100%",
          flex: twoColumnRightFooter ? "1 1 auto" : undefined,
          resize: "none",
          border: 0,
          padding: 0,
          background: "transparent",
          color: "var(--sanim-panel-fg)",
          fontSize: "var(--font-body-size)",
          lineHeight: "var(--font-body-line)",
          outline: "none",
        }}
      />
    </section>
  );

  const todoCard = (
    <section
      className="sanim-card"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-3)",
      }}
    >
      <div className="sanim-header-row">
        <span className="sanim-label" style={{ fontWeight: 600 }}>
          {copy.todoHeading}
        </span>
        {todos.length > 0 && (
          <span
            className="sanim-label"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {todos.filter((t) => t.completed).length} / {todos.length}
          </span>
        )}
      </div>

      <form
        onSubmit={(e) => void handleAddTodo(e)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--space-2)",
        }}
      >
        <input
          type="text"
          value={newTodoText}
          onChange={(e) => setNewTodoText(e.target.value)}
          placeholder={copy.todoPlaceholder}
          style={{
            flex: "1 1 auto",
            minHeight: "var(--control-sm)",
            padding: "0 var(--space-3)",
            borderRadius: "var(--radius-control)",
            border: 0,
            outline: "none",
            backgroundColor: "var(--sanim-surface-hover)",
            color: "var(--sanim-panel-fg)",
            fontSize: "var(--font-body-size)",
            lineHeight: "var(--font-body-line)",
          }}
        />
        <button
          type="submit"
          className="sanim-pressable sanim-control-btn-sm"
          style={{
            backgroundColor: "var(--sanim-accent)",
            color: "var(--sanim-accent-fg)",
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{copy.todoAddBtn}</span>
        </button>
      </form>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
        }}
      >
        {todos.length === 0 ? (
          <p
            className="sanim-label"
            style={{
              margin: 0,
              padding: "var(--space-3) 0",
              textAlign: "center",
            }}
          >
            {copy.todoEmpty}
          </p>
        ) : (
          todos.map((todo) => (
            <div
              key={todo.id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "var(--space-2)",
                minHeight: "var(--control-sm)",
                padding:
                  "var(--space-1) var(--space-2) var(--space-1) var(--space-3)",
                borderRadius: "var(--radius-control)",
                backgroundColor: "var(--sanim-surface-hover)",
              }}
            >
              <button
                type="button"
                onClick={() => void handleToggleTodo(todo.id)}
                style={{
                  flex: "1 1 auto",
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--space-3)",
                  padding: "var(--space-1) 0",
                  border: 0,
                  background: "transparent",
                  color: "var(--sanim-panel-fg)",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span
                  style={{
                    width: "20px",
                    height: "20px",
                    borderRadius: "6px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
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

                <span
                  className="sanim-todo-text"
                  style={{
                    opacity: todo.completed ? 0.55 : 1,
                    textDecoration: todo.completed ? "line-through" : "none",
                    wordBreak: "break-word",
                  }}
                >
                  {todo.text}
                </span>
              </button>

              <button
                type="button"
                title={copy.todoDeleteTooltip}
                aria-label={copy.todoDeleteTooltip}
                onClick={() => void handleDeleteTodo(todo.id)}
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
          ))
        )}
      </div>
    </section>
  );

  if (twoColumnRightFooter !== undefined) {
    return (
      <div className="sanim-tab-fade sanim-island-two-col-fill">
        <div className="sanim-island-col-fill">{notesCard}</div>
        <div className="sanim-island-col-scroll sanim-scroll-area">
          {todoCard}
          {twoColumnRightFooter}
        </div>
      </div>
    );
  }

  return (
    <div
      className="sanim-tab-fade"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--section-gap)",
      }}
    >
      {notesCard}
      {todoCard}
    </div>
  );
};
