"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiErrorWarningLine } from "@remixicon/react";
import { useDialog } from "@/hooks/useDialog";
import { readResponseError } from "@/hooks/useFetchJson";
import { addDaysToKey } from "@/lib/time";
import {
  MAX_LEAVE_DAYS,
  MAX_LEAVE_REASON,
  calendarDays,
  formatLeaveRange,
  type Leave,
} from "@/types/leave";

interface Props {
  /** Edit this leave; omit to mark a new one. */
  leave?: Leave | null;
  /** First day to pre-fill when marking new leave (YYYY-MM-DD). */
  defaultDate?: string;
  onClose: () => void;
  onSaved: (leave: Leave) => void;
}

/** Mark (or edit) leave: a day or range plus a short reason. Purely informational. */
export default function LeaveFormModal({ leave, defaultDate, onClose, onSaved }: Props) {
  const ids = useId();
  const editing = Boolean(leave);
  const [startDate, setStartDate] = useState(leave?.startDate ?? defaultDate ?? "");
  const [endDate, setEndDate] = useState(leave && leave.endDate !== leave.startDate ? leave.endDate : "");
  const [reason, setReason] = useState(leave?.reason ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (!saving) onClose();
  };
  const dialogRef = useDialog<HTMLDivElement>(close);

  const effectiveEnd = endDate || startDate;
  const span = calendarDays(startDate, effectiveEnd);
  const rangeError =
    startDate && endDate && endDate < startDate
      ? "The last day must be on or after the first day."
      : span > MAX_LEAVE_DAYS
        ? `One leave can cover at most ${MAX_LEAVE_DAYS} days. Split longer leave into several.`
        : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!startDate) return setError("Choose the first day of your leave.");
    if (rangeError) return setError(rangeError);
    if (!reason.trim()) return setError("Add a short reason, e.g. “Family function”.");

    setSaving(true);
    try {
      const res = await fetch(leave ? `/api/leave/${encodeURIComponent(leave.id)}` : "/api/leave", {
        method: leave ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate: effectiveEnd, reason: reason.trim() }),
      });
      if (!res.ok) {
        setError(await readResponseError(res, "Couldn't save your leave."));
        return;
      }
      onSaved((await res.json()) as Leave);
    } catch {
      setError("Couldn't reach the server. Nothing was saved.");
    } finally {
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        className="modal-card leave-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={`${ids}-title`}>{editing ? "Edit leave" : "Mark leave"}</h2>
          <button type="button" className="modal-close" onClick={close} aria-label="Close">
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>

        <form className="modal-body" onSubmit={submit} noValidate>
          <div className="leave-form-dates">
            <div className="form-group">
              <label htmlFor={`${ids}-start`}>First day</label>
              <input
                id={`${ids}-start`}
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setStartDate(v);
                  if (endDate && v && endDate < v) setEndDate("");
                }}
              />
            </div>
            <div className="form-group">
              <label htmlFor={`${ids}-end`}>Last day</label>
              <input
                id={`${ids}-end`}
                type="date"
                value={endDate}
                min={startDate || undefined}
                max={startDate ? addDaysToKey(startDate, MAX_LEAVE_DAYS - 1) : undefined}
                aria-describedby={`${ids}-span`}
                aria-invalid={Boolean(rangeError) || undefined}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
          <p id={`${ids}-span`} className={`leave-field-help ${rangeError ? "text-danger" : ""}`} aria-live="polite">
            {rangeError ||
              (startDate
                ? `${formatLeaveRange(startDate, effectiveEnd)} · ${span} day${span === 1 ? "" : "s"}`
                : "Leave the last day empty for a single day.")}
          </p>

          <div className="form-group">
            <label htmlFor={`${ids}-reason`}>Reason</label>
            <textarea
              id={`${ids}-reason`}
              rows={3}
              required
              maxLength={MAX_LEAVE_REASON}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Family function out of town"
              aria-describedby={`${ids}-reason-help`}
            />
            <span id={`${ids}-reason-help`} className="leave-field-help leave-reason-help">
              <span>The first few words show on the calendar.</span>
              <span className="mono">
                {reason.length}/{MAX_LEAVE_REASON}
              </span>
            </span>
          </div>

          <p className="leave-field-help">
            Marking leave only colours the day red. It doesn&apos;t change your hours or salary numbers.
          </p>

          {error && (
            <div className="dm-message dm-message-error" role="alert">
              <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={close} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving || Boolean(rangeError)}>
              {saving ? (
                <span className="btn-loading">
                  <span className="spinner" /> Saving…
                </span>
              ) : editing ? (
                "Save changes"
              ) : (
                "Mark leave"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
