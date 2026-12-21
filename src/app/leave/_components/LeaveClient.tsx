"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  RiCalendarCheckLine,
  RiCheckboxCircleLine,
  RiErrorWarningLine,
  RiSendPlaneLine,
  RiSuitcaseLine,
  RiTimeLine,
} from "@remixicon/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { readResponseError, useFetchJson } from "@/hooks/useFetchJson";
import { useTodayKey } from "@/hooks/useNow";
import { addDaysToKey } from "@/lib/time";
import {
  DAY_PART_LABEL,
  LEAVE_STATUS_LABEL,
  LEAVE_TYPE_LABEL,
  LEAVE_TYPE_OPTIONS,
  MAX_LEAVE_DAYS,
  MAX_LEAVE_REASON,
  formatLeaveDays,
  formatLeaveRange,
  startsAfter,
  type Leave,
  type LeaveDayPart,
  type LeaveSummary,
  type LeaveType,
} from "@/types/leave";

type Message = { type: "success" | "error"; text: string } | null;
type History = "recent" | "year" | "prevYear";

interface LeaveResponse {
  leaves: Leave[];
  summary: LeaveSummary;
}

/** Inclusive calendar days between two YYYY-MM-DD keys (0 if invalid). */
function calendarDays(start: string, end: string): number {
  if (!start || !end || end < start) return 0;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) + 1 : 0;
}

function historyUrl(history: History, year: number | null): string {
  if (!year || history === "recent") return "/api/leave";
  if (history === "year") return `/api/leave?from=${year}-01-01`;
  return `/api/leave?from=${year - 1}-01-01&to=${year - 1}-12-31`;
}

function LeaveRequestForm({ todayKey, onCreated }: { todayKey: string; onCreated: (leave: Leave) => void }) {
  const ids = useId();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dayPart, setDayPart] = useState<LeaveDayPart>("full");
  const [leaveType, setLeaveType] = useState<LeaveType>("casual");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [conflictId, setConflictId] = useState<string | null>(null);

  const singleDay = Boolean(startDate) && (!endDate || endDate === startDate);
  const effectiveEnd = endDate || startDate;
  const span = calendarDays(startDate, effectiveEnd);
  const rangeError =
    startDate && endDate && endDate < startDate
      ? "The end date must be on or after the start date."
      : span > MAX_LEAVE_DAYS
        ? `A single request can cover at most ${MAX_LEAVE_DAYS} days. Split longer leave into several requests.`
        : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setConflictId(null);
    if (!startDate) {
      setMessage({ type: "error", text: "Choose the first day of your leave." });
      return;
    }
    if (rangeError) {
      setMessage({ type: "error", text: rangeError });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          endDate: effectiveEnd,
          dayPart: singleDay ? dayPart : "full",
          leaveType,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      if (res.status === 409) {
        const data = await res.json().catch(() => null);
        setConflictId(data && typeof data.conflictId === "string" ? data.conflictId : null);
        setMessage({
          type: "error",
          text: (data && typeof data.error === "string" && data.error) || "This overlaps with another leave request.",
        });
        return;
      }
      if (!res.ok) {
        setMessage({ type: "error", text: await readResponseError(res, "Failed to send your leave request.") });
        return;
      }
      const created = (await res.json()) as Leave;
      setStartDate("");
      setEndDate("");
      setDayPart("full");
      setReason("");
      setMessage({
        type: "success",
        text: `Request sent for ${formatLeaveDays(created.days)} (${formatLeaveRange(created.startDate, created.endDate)}). An admin will review it.`,
      });
      onCreated(created);
    } catch {
      setMessage({ type: "error", text: "Couldn't reach the server. Your request wasn't sent." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="glass-card leave-form-card animate-in" onSubmit={submit} noValidate aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="leave-card-title">
        <RiSendPlaneLine size={20} aria-hidden="true" /> Request leave
      </h2>

      <div className="leave-form-grid">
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
              if (endDate && v && endDate < v) setEndDate(v);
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
        <div className="form-group">
          <label htmlFor={`${ids}-part`}>Duration</label>
          <select
            id={`${ids}-part`}
            value={singleDay ? dayPart : "full"}
            disabled={!singleDay}
            aria-describedby={`${ids}-part-help`}
            onChange={(e) => setDayPart(e.target.value as LeaveDayPart)}
          >
            <option value="full">Full day</option>
            <option value="first_half">First half</option>
            <option value="second_half">Second half</option>
          </select>
          <span id={`${ids}-part-help`} className="leave-field-help">
            {singleDay ? "Half days are for single-day leave." : "Half days need the same first and last day."}
          </span>
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-type`}>Type</label>
          <select id={`${ids}-type`} value={leaveType} onChange={(e) => setLeaveType(e.target.value as LeaveType)}>
            {LEAVE_TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {leaveType === "unpaid" && <span className="leave-field-help">Unpaid leave isn&apos;t counted as paid time off.</span>}
        </div>
        <div className="form-group leave-form-reason">
          <label htmlFor={`${ids}-reason`}>Reason (optional)</label>
          <textarea
            id={`${ids}-reason`}
            rows={3}
            maxLength={MAX_LEAVE_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Family function out of town"
            aria-describedby={`${ids}-reason-count`}
          />
          <span id={`${ids}-reason-count`} className="leave-field-help leave-char-count">
            {reason.length}/{MAX_LEAVE_REASON}
          </span>
        </div>
      </div>

      <p id={`${ids}-span`} className={`leave-span-note ${rangeError ? "text-danger" : ""}`} aria-live="polite">
        {rangeError ||
          (startDate
            ? `${formatLeaveRange(startDate, effectiveEnd)} · ${span} calendar day${span === 1 ? "" : "s"}${
                singleDay && dayPart !== "full" ? ` (${DAY_PART_LABEL[dayPart].toLowerCase()})` : ""
              }. Weekend-off days aren't counted.`
            : `Pick the first day. Leave the last day empty for a single day. Today is ${formatLeaveRange(todayKey, todayKey)}.`)}
      </p>

      {message && (
        <div
          className={`dm-message dm-message-${message.type}`}
          role={message.type === "error" ? "alert" : "status"}
          style={{ marginBottom: "16px" }}
        >
          {message.type === "error" ? (
            <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
          ) : (
            <RiCheckboxCircleLine className="dm-msg-icon" size={18} aria-hidden="true" />
          )}
          <span>
            {message.text}{" "}
            {conflictId && (
              <a href={`#leave-${conflictId}`} className="leave-conflict-link">
                Show that request
              </a>
            )}
          </span>
        </div>
      )}

      <div className="leave-form-actions">
        <button type="submit" className="btn-primary" disabled={submitting || Boolean(rangeError)}>
          {submitting ? (
            <span className="btn-loading">
              <span className="spinner" /> Sending…
            </span>
          ) : (
            <>
              <RiSendPlaneLine size={18} aria-hidden="true" /> Send request
            </>
          )}
        </button>
      </div>
    </form>
  );
}

export default function LeaveClient() {
  const ids = useId();
  const todayKey = useTodayKey();
  const year = todayKey ? Number(todayKey.slice(0, 4)) : null;
  const [history, setHistory] = useState<History>("recent");
  const { data, error, loading, reload } = useFetchJson<LeaveResponse>(
    historyUrl(history, year),
    "Failed to load your leave requests.",
  );
  const [toCancel, setToCancel] = useState<Leave | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [listMessage, setListMessage] = useState<Message>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const confirmCancel = async () => {
    if (!toCancel) return;
    setCancelling(true);
    setListMessage(null);
    try {
      const res = await fetch(`/api/leave/${encodeURIComponent(toCancel.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      if (res.ok) {
        setListMessage({ type: "success", text: `Cancelled your leave for ${formatLeaveRange(toCancel.startDate, toCancel.endDate)}.` });
        reload();
      } else {
        setListMessage({ type: "error", text: await readResponseError(res, "Failed to cancel the request.") });
      }
    } catch {
      setListMessage({ type: "error", text: "Couldn't reach the server. Nothing was changed." });
    } finally {
      setCancelling(false);
      setToCancel(null);
    }
  };

  const summary = data?.summary;
  const leaves = data?.leaves ?? [];
  const approvedTotal = summary
    ? Object.values(summary.approvedDaysByType).reduce<number>((a, b) => a + (b ?? 0), 0)
    : 0;

  return (
    <div className="leave-container">
      <header className="leave-header">
        <div>
          <h1 className="gradient-text">Leave</h1>
          <p className="text-muted">Request time off and follow each request until it&apos;s approved.</p>
        </div>
        <Link href="/calendar" className="btn-secondary leave-calendar-link">
          <RiCalendarCheckLine size={18} aria-hidden="true" /> View calendar
        </Link>
      </header>

      <section className="glass-card leave-summary-card animate-in" aria-labelledby={`${ids}-summary`}>
        <h2 id={`${ids}-summary`} className="leave-card-title">
          <RiSuitcaseLine size={20} aria-hidden="true" /> {summary ? `${summary.year} at a glance` : "This year"}
        </h2>
        {!summary && loading && (
          <div className="leave-summary-skeleton" role="status" aria-label="Loading summary">
            <span />
            <span />
            <span />
          </div>
        )}
        {!summary && !loading && error && <p className="text-muted">Summary unavailable.</p>}
        {summary && (
          <ul className="leave-summary-grid">
            <li className="leave-stat leave-stat-total">
              <span className="leave-stat-value mono">{formatLeaveDays(approvedTotal)}</span>
              <span className="leave-stat-label">Approved in total</span>
            </li>
            <li className="leave-stat leave-stat-pending">
              <span className="leave-stat-value mono">{summary.pendingCount}</span>
              <span className="leave-stat-label">Pending request{summary.pendingCount === 1 ? "" : "s"}</span>
            </li>
            {LEAVE_TYPE_OPTIONS.map((o) => (
              <li key={o.value} className="leave-stat">
                <span className="leave-stat-value mono">{summary.approvedDaysByType[o.value] ?? 0}</span>
                <span className="leave-stat-label">
                  <span className={`leave-type-dot leave-type-${o.value}`} aria-hidden="true" /> {o.label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {todayKey ? (
        <LeaveRequestForm
          todayKey={todayKey}
          onCreated={(leave) => {
            setListMessage(null);
            setHighlightId(leave.id);
            reload();
          }}
        />
      ) : (
        <div className="glass-card leave-form-card" aria-hidden="true" style={{ minHeight: 200 }} />
      )}

      <section className="glass-card leave-list-card animate-in" aria-labelledby={`${ids}-list`}>
        <div className="leave-list-header">
          <h2 id={`${ids}-list`} className="leave-card-title">
            <RiTimeLine size={20} aria-hidden="true" /> My requests
          </h2>
          <div className="form-group leave-history-select">
            <label htmlFor={`${ids}-history`}>Show</label>
            <select id={`${ids}-history`} value={history} onChange={(e) => setHistory(e.target.value as History)}>
              <option value="recent">Recent &amp; upcoming</option>
              <option value="year">Since 1 Jan {year ?? ""}</option>
              <option value="prevYear">{year ? year - 1 : "Last year"}</option>
            </select>
          </div>
        </div>

        {listMessage && (
          <div
            className={`dm-message dm-message-${listMessage.type}`}
            role={listMessage.type === "error" ? "alert" : "status"}
            style={{ marginBottom: "16px" }}
          >
            {listMessage.type === "error" ? (
              <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
            ) : (
              <RiCheckboxCircleLine className="dm-msg-icon" size={18} aria-hidden="true" />
            )}
            {listMessage.text}
          </div>
        )}
        {error && (
          <div className="dm-message dm-message-error" role="alert" style={{ marginBottom: "16px" }}>
            <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" /> {error}
            <button type="button" className="dm-inline-btn" onClick={reload}>
              Retry
            </button>
          </div>
        )}

        {loading && !data && (
          <div className="admin-table-loading" role="status">
            <span className="loader-spinner loader-spinner-sm" aria-hidden="true" /> Loading your requests…
          </div>
        )}
        {data && leaves.length === 0 && !loading && (
          <div className="admin-empty-state">
            <RiSuitcaseLine size={28} aria-hidden="true" />
            <p>{history === "recent" ? "No leave in the last three months or coming up." : "No leave requests in this period."}</p>
          </div>
        )}

        {leaves.length > 0 && (
          <ul className={`leave-list ${loading ? "is-refreshing" : ""}`} aria-busy={loading}>
            {leaves.map((l) => {
              const cancellable =
                todayKey !== null &&
                (l.status === "pending" || (l.status === "approved" && startsAfter(l.startDate, todayKey)));
              return (
                <li
                  key={l.id}
                  id={`leave-${l.id}`}
                  tabIndex={-1}
                  className={`leave-item leave-item-${l.status} ${highlightId === l.id ? "is-new" : ""}`}
                >
                  <div className="leave-item-main">
                    <div className="leave-item-dates">
                      <strong>{formatLeaveRange(l.startDate, l.endDate)}</strong>
                      <span className="text-muted">
                        {formatLeaveDays(l.days)}
                        {l.dayPart !== "full" && ` · ${DAY_PART_LABEL[l.dayPart]?.toLowerCase()}`}
                      </span>
                    </div>
                    <div className="leave-item-tags">
                      <span className={`leave-type-chip leave-type-${l.leaveType}`}>
                        {LEAVE_TYPE_LABEL[l.leaveType] ?? l.leaveType}
                      </span>
                      <span className={`leave-status-chip leave-status-${l.status}`}>
                        {LEAVE_STATUS_LABEL[l.status] ?? l.status}
                      </span>
                    </div>
                  </div>
                  {(l.reason || l.reviewNote) && (
                    <div className="leave-item-notes">
                      {l.reason && <p className="leave-reason-text">{l.reason}</p>}
                      {l.reviewNote && (
                        <p className="leave-review-note">
                          <strong>Reviewer note:</strong> {l.reviewNote}
                        </p>
                      )}
                    </div>
                  )}
                  {cancellable && (
                    <div className="leave-item-actions">
                      <button
                        type="button"
                        className="btn-danger-small"
                        onClick={() => setToCancel(l)}
                        aria-label={`Cancel leave for ${formatLeaveRange(l.startDate, l.endDate)}`}
                      >
                        Cancel request
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {toCancel && (
        <ConfirmationModal
          title="Cancel leave request"
          message={
            toCancel.status === "approved"
              ? `Your approved leave for ${formatLeaveRange(toCancel.startDate, toCancel.endDate)} will be cancelled and those days become working days again. Admins are notified.`
              : `Withdraw your request for ${formatLeaveRange(toCancel.startDate, toCancel.endDate)}?`
          }
          confirmText="Cancel request"
          cancelText="Keep it"
          onClose={() => setToCancel(null)}
          onConfirm={confirmCancel}
          isLoading={cancelling}
        />
      )}
    </div>
  );
}
