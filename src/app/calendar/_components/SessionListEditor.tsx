"use client";

import { useId, useMemo, type CSSProperties } from "react";
import { formatDuration } from "@/lib/time";
import { nextSession, summarizeSessions, toMin, type EditableSession } from "./sessionEditing";

const fmtDur = (ms: number) => formatDuration(ms, { style: "short", round: true });

interface Props {
  sessions: EditableSession[];
  onChange: (sessions: EditableSession[]) => void;
  disabled?: boolean;
  /** Text shown in the break indicator when sessions overlap. */
  invalidBreakLabel?: string;
  timeGroupStyle?: CSSProperties;
}

/** Editable list of work sessions (In → Out) with break indicators and a live total. */
export default function SessionListEditor({
  sessions,
  onChange,
  disabled = false,
  invalidBreakLabel = "⚠ invalid / overlap",
  timeGroupStyle,
}: Props) {
  const uid = useId();
  const summary = useMemo(() => summarizeSessions(sessions), [sessions]);

  const update = (id: string, field: "punchIn" | "punchOut", value: string) =>
    onChange(sessions.map((s) => (s.id === id ? { ...s, [field]: value } : s)));

  const remove = (id: string) => {
    if (sessions.length === 1) return;
    onChange(sessions.filter((s) => s.id !== id));
  };

  return (
    <>
      <div className="mep-sessions-label">Work Sessions</div>
      <div className="mep-sessions">
        {sessions.map((session, i) => {
          const inId = `${uid}-in-${session.id}`;
          const outId = `${uid}-out-${session.id}`;
          return (
            <div key={session.id}>
              <div className="mep-session-row">
                <div className="mep-session-num" aria-hidden="true">
                  {i + 1}
                </div>
                <div className="mep-time-pair">
                  <div className="form-group" style={timeGroupStyle}>
                    <label htmlFor={inId}>In</label>
                    <input
                      id={inId}
                      type="time"
                      value={session.punchIn}
                      aria-label={`Session ${i + 1} punch in`}
                      disabled={disabled}
                      onChange={(e) => update(session.id, "punchIn", e.target.value)}
                    />
                  </div>
                  <span className="mep-arrow" aria-hidden="true">
                    →
                  </span>
                  <div className="form-group" style={timeGroupStyle}>
                    <label htmlFor={outId}>Out</label>
                    <input
                      id={outId}
                      type="time"
                      value={session.punchOut}
                      aria-label={`Session ${i + 1} punch out`}
                      disabled={disabled}
                      onChange={(e) => update(session.id, "punchOut", e.target.value)}
                    />
                  </div>
                </div>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    className="mep-remove-btn"
                    onClick={() => remove(session.id)}
                    title="Remove session"
                    aria-label={`Remove session ${i + 1}`}
                    disabled={disabled}
                  >
                    ✕
                  </button>
                )}
              </div>

              {i < sessions.length - 1 &&
                (() => {
                  const breakMin = toMin(sessions[i + 1].punchIn) - toMin(session.punchOut);
                  return (
                    <div className="mep-break-indicator">
                      <div className="mep-break-line" />
                      <span className={`mep-break-label ${breakMin <= 0 ? "invalid" : ""}`}>
                        ☕ Break · {breakMin > 0 ? fmtDur(breakMin * 60000) : invalidBreakLabel}
                      </span>
                      <div className="mep-break-line" />
                    </div>
                  );
                })()}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="mep-add-session-btn"
        onClick={() => onChange([...sessions, nextSession(sessions)])}
        disabled={disabled}
      >
        + Add Another Session
      </button>

      {summary.workMs > 0 && (
        <div className="mep-summary">
          <div className="mep-summary-chip work">
            <span>⏱ Work</span>
            <strong className="mono">{fmtDur(summary.workMs)}</strong>
          </div>
          {summary.breakMs > 0 && (
            <div className="mep-summary-chip break">
              <span>☕ Break</span>
              <strong className="mono">{fmtDur(summary.breakMs)}</strong>
            </div>
          )}
        </div>
      )}
    </>
  );
}
