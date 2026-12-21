"use client";

import { useCallback, useId, useMemo, useState } from "react";
import {
  RiBriefcaseLine,
  RiCupLine,
  RiCloseLine,
  RiErrorWarningLine,
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiEditLine,
  RiAddLine,
  RiTimeLine,
  RiSuitcaseLine,
} from "@remixicon/react";
import {
  WeekendPolicyData,
  DEFAULT_WEEKEND_POLICY,
  isWeekendOffDay,
} from "@/lib/weekendPolicy";
import { formatClockTime, formatDuration, localDateKey } from "@/lib/time";
import { useDialog } from "@/hooks/useDialog";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { buildDayTimeline, type TimelineItem } from "./dayTimeline";
import {
  computeDayBalance,
  eventDayKey,
  holidayDurationLabel,
  keyToLocalDate,
} from "./dayStats";
import {
  genId,
  toBulkPayload,
  validateSessions,
  type EditableSession,
} from "./sessionEditing";
import { useUndoableAction, UNDO_WINDOW_MS } from "./useUndoableAction";
import { notifyWorklogChanged, readError } from "./worklogSync";
import DayNoteSection from "./DayNoteSection";
import DayTimelineView from "./DayTimelineView";
import SessionListEditor from "./SessionListEditor";
import type { CalendarEvent } from "./types";
import { formatLeaveDays, formatLeaveRange, type Leave } from "@/types/leave";

// Kept so existing `import { ConfirmationModal } from ".../DayDetailModal"` keeps working.
export { ConfirmationModal };

interface Props {
  date: string; // YYYY-MM-DD
  events: CalendarEvent[];
  timeFormat: string;
  workDurationMs?: number;
  holiday?: { name: string; durationMinutes: number | null };
  note?: string;
  /** Leave marked on this day (shown only, it doesn't change any numbers). */
  leave?: Leave;
  /** Show the leave's details (the calendar closes this modal first). */
  onOpenLeave?: (leave: Leave) => void;
  /** Mark this day as leave; omitted when that isn't allowed (admin view / offline). */
  onMarkLeave?: () => void;
  weekendPolicy?: WeekendPolicyData;
  onClose: () => void;
  onRefresh: () => void;
  /** When set, the modal is operating in admin mode on behalf of this user */
  adminUserId?: string;
}

type PendingDelete = {
  kind: "day" | "session";
  logIds: string[];
  label: string;
};

const fmtDur = (ms: number) =>
  formatDuration(ms, { style: "short", round: true });

const pad2 = (n: number) => String(n).padStart(2, "0");
const toHHMM = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

export default function DayDetailModal({
  date,
  events,
  timeFormat,
  workDurationMs = 8 * 3600000,
  holiday,
  note,
  leave,
  onOpenLeave,
  onMarkLeave,
  weekendPolicy = DEFAULT_WEEKEND_POLICY,
  onClose,
  onRefresh,
  adminUserId,
}: Props) {
  const titleId = useId();
  const dialogRef = useDialog<HTMLDivElement>(onClose);

  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);

  const [isEditingSessions, setIsEditingSessions] = useState(false);
  const [sessions, setSessions] = useState<EditableSession[]>([]);
  const [isSavingSessions, setIsSavingSessions] = useState(false);

  // Deletions waiting for their undo window, plus ones already committed
  // (kept hidden until the refreshed events no longer contain them).
  const [hiddenLogIds, setHiddenLogIds] = useState<Set<string>>(
    () => new Set(),
  );
  const { pending, schedule, undo, flush } = useUndoableAction<PendingDelete>();

  const hideLogs = useCallback((ids: string[]) => {
    setHiddenLogIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
  }, []);
  const unhideLogs = useCallback((ids: string[]) => {
    setHiddenLogIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  const isToday = date === localDateKey();

  const clearMessages = () => {
    setErrorMsg("");
    setSuccessMsg("");
  };

  // ── Visible events (minus optimistic deletions) ───────────────
  const visibleEvents = useMemo(() => {
    if (hiddenLogIds.size === 0) return events;
    return events.filter((e) => {
      if (eventDayKey(e.start) !== date) return true;
      if (e.extendedProps.type === "break") {
        const { previousLogId, nextLogId } = e.extendedProps;
        return (
          !(previousLogId && hiddenLogIds.has(previousLogId)) &&
          !(nextLogId && hiddenLogIds.has(nextLogId))
        );
      }
      const logId = e.extendedProps.log?.id;
      return !(logId && hiddenLogIds.has(logId));
    });
  }, [events, date, hiddenLogIds]);

  const { workItems, timeline, totalWork, totalBreak, hasActiveWork } = useMemo(
    () => buildDayTimeline(visibleEvents, date),
    [visibleEvents, date],
  );

  const isOffDay = isWeekendOffDay(keyToLocalDate(date), weekendPolicy);
  const hasDeletableSessions = timeline.some(
    (item) => !isToday || !item.isActive,
  );

  const { overtimeMs, earlyMs } =
    totalWork > 0
      ? computeDayBalance({
          workMs: totalWork,
          hasActive: hasActiveWork,
          isOffDay,
          holiday,
          workDurationMs,
        })
      : { overtimeMs: 0, earlyMs: 0 };

  const displayDate = new Date(date + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const afterChange = useCallback(() => {
    if (!adminUserId) notifyWorklogChanged();
    onRefresh();
  }, [adminUserId, onRefresh]);

  // ── Clear day (with undo) ──────────────────────────────────────
  const commitClearDay = useCallback(
    async (logIds: string[]) => {
      try {
        const res = await fetch("/api/worklog/delete-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            action: "clear-day",
            date,
            isToday,
            ...(adminUserId ? { targetUserId: adminUserId } : {}),
          }),
        });
        if (res.ok) {
          setSuccessMsg(
            isToday
              ? "Completed sessions cleared."
              : "All sessions for this day cleared.",
          );
          afterChange();
        } else {
          unhideLogs(logIds);
          setErrorMsg(await readError(res, "Failed to clear day entries."));
        }
      } catch {
        unhideLogs(logIds);
        setErrorMsg("Network error. Please check your connection.");
      }
    },
    [date, isToday, adminUserId, afterChange, unhideLogs],
  );

  const requestClearDay = () => {
    clearMessages();
    setIsConfirmingClear(false);
    setIsEditingSessions(false);
    // Everything recorded that day except a still-running session today
    const logIds = workItems
      .filter((w) => w.logId && !(isToday && w.isActive))
      .map((w) => w.logId as string);
    hideLogs(logIds);
    schedule({ kind: "day", logIds, label: "Day cleared" }, () =>
      commitClearDay(logIds),
    );
  };

  // ── Delete one session (with undo) ──────────────────────────────
  const commitDeleteSession = useCallback(
    async (logId: string) => {
      try {
        const qs = adminUserId
          ? `?targetUserId=${encodeURIComponent(adminUserId)}`
          : "";
        const res = await fetch(
          `/api/worklog/${encodeURIComponent(logId)}${qs}`,
          {
            method: "DELETE",
            keepalive: true,
          },
        );
        if (res.ok) {
          setSuccessMsg("Session deleted.");
          afterChange();
        } else {
          unhideLogs([logId]);
          setErrorMsg(await readError(res, "Failed to delete session."));
        }
      } catch {
        unhideLogs([logId]);
        setErrorMsg("Network error. Please check your connection.");
      }
    },
    [adminUserId, afterChange, unhideLogs],
  );

  const requestDeleteSession = (item: TimelineItem) => {
    if (!item.logId) return;
    const logId = item.logId;
    clearMessages();
    hideLogs([logId]);
    const label = `Session ${formatClockTime(item.start, timeFormat)} – ${formatClockTime(item.end, timeFormat)} deleted`;
    schedule({ kind: "session", logIds: [logId], label }, () =>
      commitDeleteSession(logId),
    );
  };

  const handleUndo = () => {
    const meta = undo();
    if (meta) unhideLogs(meta.logIds);
  };

  // ── Edit sessions ──────────────────────────────────────────────
  const handleStartEditSessions = () => {
    // A pending delete must reach the server before the day is rewritten.
    flush();
    clearMessages();
    const completedWork = workItems
      .filter((w) => !w.isActive)
      .map((w) => {
        const inD = new Date(w.start);
        const outD = w.end ? new Date(w.end) : inD;
        return {
          id: w.logId || genId(),
          punchIn: toHHMM(inD),
          punchOut: toHHMM(outD),
        };
      });
    setSessions(
      completedWork.length === 0
        ? [{ id: genId(), punchIn: "09:00", punchOut: "18:00" }]
        : completedWork,
    );
    setIsEditingSessions(true);
  };

  const handleCancelEdit = () => {
    setIsEditingSessions(false);
    setErrorMsg("");
  };

  const handleSaveSessions = async () => {
    clearMessages();
    const invalid = validateSessions(sessions);
    if (invalid) {
      setErrorMsg(invalid);
      return;
    }

    setIsSavingSessions(true);
    try {
      const res = await fetch("/api/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "bulk",
          date,
          sessions: toBulkPayload(date, sessions),
          replaceExisting: true,
          ...(adminUserId ? { targetUserId: adminUserId } : {}),
        }),
      });

      if (!res.ok) {
        setErrorMsg(await readError(res, "Failed to update sessions."));
        return;
      }

      setSuccessMsg("Day sessions updated successfully.");
      setIsEditingSessions(false);
      afterChange();
    } catch {
      setErrorMsg("Something went wrong saving sessions. Please try again.");
    } finally {
      setIsSavingSessions(false);
    }
  };

  // ── Render ───────────────────────────────────────────────────
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card day-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="day-modal-header">
          <div className="day-modal-title-block">
            <h2 className="day-modal-date" id={titleId}>
              {displayDate}
              {leave && <span className="dmt-chip dmt-leave">Leave</span>}
              {holiday && holiday.durationMinutes === null && (
                <span className="dmt-chip dmt-holiday-full">
                  {holiday.name}
                </span>
              )}
              {isOffDay && !holiday && (
                <span className="dmt-chip dmt-holiday-full">Work-Off</span>
              )}
              {holiday && holiday.durationMinutes !== null && (
                <span className="dmt-holiday-partial dmt-chip">
                  {holiday.name} (
                  {holidayDurationLabel(holiday.durationMinutes)})
                </span>
              )}
            </h2>
            <div className="day-modal-totals">
              {totalWork > 0 && (
                <span className="dmt-chip dmt-work">
                  <RiBriefcaseLine size={16} aria-hidden="true" />{" "}
                  {fmtDur(totalWork)} worked
                </span>
              )}
              {totalBreak > 0 && (
                <span className="dmt-chip dmt-break">
                  <RiCupLine size={16} aria-hidden="true" />{" "}
                  {fmtDur(totalBreak)} break
                </span>
              )}
              {overtimeMs > 0 && (
                <span className="dmt-chip dmt-overtime">
                  Overtime ({fmtDur(overtimeMs)})
                </span>
              )}
              {earlyMs > 0 && (
                <span className="dmt-chip dmt-early">
                  Early going by ({fmtDur(earlyMs)})
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close"
          >
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="day-modal-scroll-body">
          {/* Messages */}
          {errorMsg && (
            <div className="dm-message dm-message-error" role="alert">
              <RiErrorWarningLine
                className="dm-msg-icon"
                size={18}
                aria-hidden="true"
              />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="dm-message dm-message-success" role="status">
              <RiCheckboxCircleLine
                className="dm-msg-icon"
                size={18}
                aria-hidden="true"
              />
              <span>{successMsg}</span>
            </div>
          )}

          {leave ? (
            <div className="day-modal-notes-section day-modal-leave-section">
              <div className="dm-notes-header">
                <span className="dm-notes-title">
                  <span className="dm-leave-dot" aria-hidden="true" /> On leave
                </span>
                {onOpenLeave && (
                  <button
                    type="button"
                    className="dm-notes-action-btn"
                    onClick={() => onOpenLeave(leave)}
                  >
                    Details
                  </button>
                )}
              </div>
              <p className="dm-notes-content has-note">{leave.reason}</p>
              {leave.startDate !== leave.endDate && (
                <p className="dm-leave-span">
                  Part of {formatLeaveRange(leave.startDate, leave.endDate)},{" "}
                  {formatLeaveDays(leave.days)}
                </p>
              )}
            </div>
          ) : null}

          {/* Day Notes Section — hidden in admin view */}
          {!adminUserId && (
            <DayNoteSection
              date={date}
              note={note}
              onBeforeSave={clearMessages}
              onSaved={setSuccessMsg}
              onError={setErrorMsg}
              onRefresh={onRefresh}
            />
          )}

          {/* Sessions Content: Editing Mode or Timeline View */}
          {isEditingSessions ? (
            <div className="day-modal-edit-panel">
              <div className="day-modal-section-header">
                <span className="dm-section-title">
                  <RiEditLine size={16} aria-hidden="true" /> Edit Day Sessions
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-small-action"
                  onClick={handleCancelEdit}
                  disabled={isSavingSessions}
                >
                  Cancel
                </button>
              </div>

              {hasActiveWork && (
                <div className="day-modal-active-notice">
                  <RiErrorWarningLine size={18} aria-hidden="true" />
                  <span>
                    An active timer is currently running for today. It will
                    remain active while you edit the completed sessions below.
                  </span>
                </div>
              )}

              <SessionListEditor sessions={sessions} onChange={setSessions} />

              <div className="day-modal-edit-footer">
                <button
                  type="button"
                  className="btn-clear-day"
                  onClick={() => setIsConfirmingClear(true)}
                  disabled={!hasDeletableSessions || isSavingSessions}
                  title={`Clear all data recorded for ${date}`}
                >
                  <span className="btn-clear-day-icon" aria-hidden="true">
                    <RiDeleteBinLine size={16} />
                  </span>
                  <span>Clear All {date}&apos;s Data</span>
                </button>

                <div className="dm-edit-save-group">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleCancelEdit}
                    disabled={isSavingSessions}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleSaveSessions}
                    disabled={isSavingSessions}
                  >
                    {isSavingSessions ? (
                      <span className="btn-loading">
                        <span className="spinner" />
                        Saving...
                      </span>
                    ) : (
                      "💾 Save Day Record"
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : timeline.length === 0 ? (
            <div className="day-modal-empty-state">
              <p className="day-modal-empty">
                No sessions recorded for this day.
              </p>
              <button
                type="button"
                className="btn-primary btn-empty-action"
                onClick={handleStartEditSessions}
              >
                <RiAddLine size={16} aria-hidden="true" /> Add Day Record
              </button>
            </div>
          ) : (
            <>
              <div className="day-modal-section-header">
                <span className="dm-section-title">
                  <RiTimeLine size={16} aria-hidden="true" /> Work Sessions (
                  {workItems.length})
                </span>
                <button
                  type="button"
                  className="btn-edit-sessions"
                  onClick={handleStartEditSessions}
                >
                  <RiEditLine size={14} aria-hidden="true" /> Edit Sessions
                </button>
              </div>

              <DayTimelineView
                timeline={timeline}
                timeFormat={timeFormat}
                onDeleteSession={requestDeleteSession}
              />
            </>
          )}
        </div>

        {pending && (
          <div className="dm-undo-toast" role="status" aria-live="polite">
            <span className="dm-undo-text">{pending.label}</span>
            <button type="button" className="dm-undo-btn" onClick={handleUndo}>
              Undo
            </button>
            <span
              key={pending.logIds.join(",")}
              className="dm-undo-progress"
              style={{ animationDuration: `${UNDO_WINDOW_MS}ms` }}
              aria-hidden="true"
            />
          </div>
        )}
      </div>

      {/* Clear Day confirmation modal */}
      {isConfirmingClear && (
        <ConfirmationModal
          title={`Clear All ${date}'s Data`}
          message={
            isToday
              ? "Are you sure you want to clear all completed sessions for today? Your active timer will not be affected."
              : `Are you sure you want to clear all sessions for ${displayDate}?`
          }
          confirmText={`Clear All ${date}'s Data`}
          confirmBtnClass="btn-modal-danger"
          onClose={() => setIsConfirmingClear(false)}
          onConfirm={requestClearDay}
        />
      )}
    </div>
  );
}
