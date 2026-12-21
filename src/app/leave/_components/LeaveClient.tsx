"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  RiAddLine,
  RiCalendarCheckLine,
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiEditLine,
  RiErrorWarningLine,
  RiSuitcaseLine,
} from "@remixicon/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import LeaveFormModal from "@/components/leave/LeaveFormModal";
import { readResponseError, useFetchJson } from "@/hooks/useFetchJson";
import { useTodayKey } from "@/hooks/useNow";
import { formatLeaveDays, formatLeaveRange, type Leave } from "@/types/leave";

type Message = { type: "success" | "error"; text: string } | null;
type History = "recent" | "year" | "prevYear";

function historyUrl(history: History, year: number | null): string {
  if (!year || history === "recent") return "/api/leave";
  if (history === "year") return `/api/leave?from=${year}-01-01`;
  return `/api/leave?from=${year - 1}-01-01&to=${year - 1}-12-31`;
}

export default function LeaveClient() {
  const ids = useId();
  const todayKey = useTodayKey();
  const year = todayKey ? Number(todayKey.slice(0, 4)) : null;
  const [history, setHistory] = useState<History>("recent");
  const { data, error, loading, reload } = useFetchJson<{ leaves: Leave[] }>(
    historyUrl(history, year),
    "Failed to load your leave.",
  );
  /** Leave form: `leave` = editing it, otherwise marking new leave. */
  const [form, setForm] = useState<{ leave?: Leave } | null>(null);
  const [toRemove, setToRemove] = useState<Leave | null>(null);
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const leaves = data?.leaves ?? [];

  const confirmRemove = async () => {
    if (!toRemove) return;
    setRemoving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/leave/${encodeURIComponent(toRemove.id)}`, { method: "DELETE" });
      if (res.ok) {
        setMessage({ type: "success", text: `Removed your leave for ${formatLeaveRange(toRemove.startDate, toRemove.endDate)}.` });
        reload();
      } else {
        setMessage({ type: "error", text: await readResponseError(res, "Couldn't remove this leave.") });
      }
    } catch {
      setMessage({ type: "error", text: "Couldn't reach the server. Nothing was changed." });
    } finally {
      setRemoving(false);
      setToRemove(null);
    }
  };

  return (
    <div className="leave-container">
      <header className="leave-header">
        <div>
          <h1 className="gradient-text">Leave</h1>
          <p className="text-muted">
            Mark the days you&apos;re on leave. They show up red on your calendar with the reason. Nothing else changes.
          </p>
        </div>
        <div className="leave-header-actions">
          <Link href="/calendar" className="btn-secondary leave-calendar-link">
            <RiCalendarCheckLine size={18} aria-hidden="true" /> View calendar
          </Link>
          <button
            type="button"
            className="btn-primary leave-mark-btn"
            onClick={() => {
              setMessage(null);
              setForm({});
            }}
          >
            <RiAddLine size={18} aria-hidden="true" /> Mark leave
          </button>
        </div>
      </header>

      <section className="glass-card leave-list-card animate-in" aria-labelledby={`${ids}-list`}>
        <div className="leave-list-header">
          <h2 id={`${ids}-list`} className="leave-card-title">
            <RiSuitcaseLine size={20} aria-hidden="true" /> My leave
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
            {message.text}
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
            <span className="loader-spinner loader-spinner-sm" aria-hidden="true" /> Loading your leave…
          </div>
        )}
        {data && leaves.length === 0 && !loading && (
          <div className="admin-empty-state">
            <RiSuitcaseLine size={28} aria-hidden="true" />
            <p>{history === "recent" ? "No leave in the last three months or coming up." : "No leave in this period."}</p>
          </div>
        )}

        {leaves.length > 0 && (
          <ul className={`leave-list ${loading ? "is-refreshing" : ""}`} aria-busy={loading}>
            {leaves.map((l) => {
              const range = formatLeaveRange(l.startDate, l.endDate);
              return (
                <li key={l.id} className={`leave-item ${highlightId === l.id ? "is-new" : ""}`}>
                  <div className="leave-item-main">
                    <div className="leave-item-dates">
                      <strong>{range}</strong>
                      <span className="text-muted">{formatLeaveDays(l.days)}</span>
                    </div>
                    <div className="leave-item-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setMessage(null);
                          setForm({ leave: l });
                        }}
                        aria-label={`Edit leave for ${range}`}
                      >
                        <RiEditLine size={15} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn-danger-small"
                        onClick={() => setToRemove(l)}
                        aria-label={`Remove leave for ${range}`}
                      >
                        <RiDeleteBinLine size={15} aria-hidden="true" /> Remove
                      </button>
                    </div>
                  </div>
                  <p className="leave-reason-text">{l.reason}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {form && (
        <LeaveFormModal
          leave={form.leave}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            setForm(null);
            setHighlightId(saved.id);
            setMessage({
              type: "success",
              text: `${form.leave ? "Updated" : "Marked"} leave for ${formatLeaveRange(saved.startDate, saved.endDate)}.`,
            });
            reload();
          }}
        />
      )}

      {toRemove && (
        <ConfirmationModal
          title="Remove leave"
          message={`Remove your leave for ${formatLeaveRange(toRemove.startDate, toRemove.endDate)}? The day${toRemove.days === 1 ? "" : "s"} will no longer be marked red.`}
          confirmText="Remove"
          cancelText="Keep it"
          onClose={() => setToRemove(null)}
          onConfirm={confirmRemove}
          isLoading={removing}
        />
      )}
    </div>
  );
}
