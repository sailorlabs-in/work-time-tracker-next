"use client";

import { useEffect, useRef, useState } from "react";
import { localDateKey } from "@/lib/time";
import SessionListEditor from "./SessionListEditor";
import { genId, toBulkPayload, validateSessions, type EditableSession } from "./sessionEditing";
import { notifyWorklogChanged, readError } from "./worklogSync";

interface Props {
  onRefresh: () => void;
  /** id of the heading, so a surrounding dialog can reference it. */
  titleId?: string;
}

const defaultSessions = (): EditableSession[] => [{ id: genId(), punchIn: "09:00", punchOut: "18:00" }];

export default function ManualEntryPanel({ onRefresh, titleId }: Props) {
  const [date, setDate] = useState(() => localDateKey());
  const [sessions, setSessions] = useState<EditableSession[]>(defaultSessions);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (successTimer.current) clearTimeout(successTimer.current);
  }, []);

  const handleSubmit = async () => {
    setError("");
    setSuccess(false);

    const invalid = validateSessions(sessions);
    if (invalid) {
      setError(invalid);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "bulk", date, sessions: toBulkPayload(date, sessions) }),
      });

      if (!res.ok) {
        setError(await readError(res, "Failed to save record."));
        return;
      }

      setSuccess(true);
      notifyWorklogChanged();
      onRefresh();
      setSessions(defaultSessions());
      setDate(localDateKey());
      successTimer.current = setTimeout(() => setSuccess(false), 4000);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="manual-entry-panel animate-in">
      <div className="mep-header">
        <div className="mep-header-icon" aria-hidden="true">
          📋
        </div>
        <div>
          <h2 className="mep-title" id={titleId}>
            Add Past Day Record
          </h2>
          <p className="mep-subtitle">Record previous days&apos; work sessions manually</p>
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="mep-date">Date</label>
        <input
          id="mep-date"
          type="date"
          value={date}
          max={localDateKey()}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      <SessionListEditor
        sessions={sessions}
        onChange={setSessions}
        invalidBreakLabel="⚠ invalid"
        timeGroupStyle={{ flex: 1 }}
      />

      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className="mep-success" role="status">
          ✅ Record saved! Calendar updated.
        </div>
      )}

      <button
        type="button"
        className="btn-primary btn-full"
        onClick={handleSubmit}
        disabled={loading}
        style={{ marginTop: 8 }}
      >
        {loading ? (
          <span className="btn-loading">
            <span className="spinner" />
            Saving...
          </span>
        ) : (
          "💾 Save Day Record"
        )}
      </button>
    </div>
  );
}
