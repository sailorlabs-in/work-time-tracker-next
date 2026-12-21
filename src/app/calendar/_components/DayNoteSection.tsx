"use client";

import { useId, useState } from "react";
import { readError } from "./worklogSync";

interface Props {
  date: string;
  note?: string;
  adminUserId?: string;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
  onBeforeSave: () => void;
  onRefresh: () => void;
}

/** View / edit the free-text note attached to a day. */
export default function DayNoteSection({ date, note, adminUserId, onSaved, onError, onBeforeSave, onRefresh }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const textareaId = useId();
  const localNote = draft ?? (note || "");

  const handleSave = async () => {
    onBeforeSave();
    setIsSaving(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          note: localNote,
          ...(adminUserId ? { targetUserId: adminUserId } : {}),
        }),
      });

      if (res.ok) {
        onSaved("Note saved successfully.");
        setDraft(null);
        setIsEditing(false);
        onRefresh();
      } else {
        onError(await readError(res, "Failed to save note."));
      }
    } catch {
      onError("Network error trying to save note.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="day-modal-notes-section">
      <div className="dm-notes-header">
        <span className="dm-notes-title">📝 Day Note</span>
        {!isEditing && (
          <button
            type="button"
            className="dm-notes-action-btn"
            onClick={() => {
              setDraft(note || "");
              setIsEditing(true);
            }}
          >
            {localNote ? "Edit Note" : "Add Note"}
          </button>
        )}
      </div>

      {isEditing ? (
        <div className="dm-notes-edit-box">
          <label htmlFor={textareaId} className="sr-only">
            Note for {date}
          </label>
          <textarea
            id={textareaId}
            value={localNote}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add note for this day..."
            className="dm-notes-textarea"
            autoFocus
          />
          <div className="dm-notes-actions">
            <button
              type="button"
              className="btn-secondary btn-small-action"
              onClick={() => {
                setDraft(null);
                setIsEditing(false);
              }}
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary btn-small-action"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? "Saving..." : "Save Note"}
            </button>
          </div>
        </div>
      ) : (
        <p className={`dm-notes-content ${localNote ? "has-note" : "empty"}`}>
          {localNote || "No notes added for this day."}
        </p>
      )}
    </div>
  );
}
