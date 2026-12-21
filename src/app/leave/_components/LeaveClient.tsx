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
import { describeWhen, formatLeaveRange, leafParts, monthHeading, type Leave } from "@/types/leave";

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
  // Newest first (as the API sends them), grouped by the month each leave starts in.
  const groups: { month: string; heading: string; items: Leave[] }[] = [];
  for (const l of leaves) {
    const month = l.startDate.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.month === month) last.items.push(l);
    else groups.push({ month, heading: monthHeading(l.startDate), items: [l] });
  }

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

        {groups.length > 0 && (
          <div className={`leave-months ${loading ? "is-refreshing" : ""}`} aria-busy={loading}>
            {groups.map((g) => (
              <section key={g.month} className="leave-month" aria-labelledby={`${ids}-m-${g.month}`}>
                <h3 id={`${ids}-m-${g.month}`} className="leave-month-title">
                  {g.heading}
                </h3>
                <ul className="leave-rows">
                  {g.items.map((l) => {
                    const range = formatLeaveRange(l.startDate, l.endDate);
                    const leaf = leafParts(l.startDate, l.endDate);
                    const past = todayKey !== null && l.endDate < todayKey;
                    return (
                      <li
                        key={l.id}
                        className={`leave-row${past ? " is-past" : ""}${highlightId === l.id ? " is-new" : ""}`}
                      >
                        <div className="leave-leaf" aria-hidden="true">
                          <span className="leave-leaf-month">{leaf.month}</span>
                          <span className={`leave-leaf-day${leaf.isRange ? " is-range" : ""}`}>{leaf.day}</span>
                          <span className="leave-leaf-sub">{leaf.sub}</span>
                        </div>
                        <div className="leave-row-body">
                          <p className="leave-row-reason">{l.reason}</p>
                          <p className="leave-row-when">
                            <span className="sr-only">{range}. </span>
                            {describeWhen(l, todayKey)}
                          </p>
                        </div>
                        <div className="leave-row-actions">
                          <button
                            type="button"
                            className="leave-icon-btn"
                            onClick={() => {
                              setMessage(null);
                              setForm({ leave: l });
                            }}
                            aria-label={`Edit leave for ${range}`}
                            title="Edit"
                          >
                            <RiEditLine size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="leave-icon-btn is-danger"
                            onClick={() => setToRemove(l)}
                            aria-label={`Remove leave for ${range}`}
                            title="Remove"
                          >
                            <RiDeleteBinLine size={17} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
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
