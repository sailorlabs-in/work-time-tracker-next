"use client";

import { memo, useMemo } from "react";
import { RiArrowRightLine, RiCalendarLine, RiDeleteBinLine, RiEdit2Line, RiTimeLine } from "@remixicon/react";
import type { TimerLog, TimerStatus } from "@/types/timer";
import { buildSessionRows, type SessionRow } from "@/hooks/timerLogic";
import { formatClockTime, formatDuration } from "@/lib/time";
import { LiveDuration } from "./LiveStats";
import type { TimeFormat } from "./dashboardUtils";

interface SessionPanelProps {
  logs: TimerLog[];
  status: TimerStatus;
  timeFormat: TimeFormat;
  /** Session hidden while its delete can still be undone. */
  hiddenPunchIn: number | null;
  onEdit: (row: SessionRow, index: number) => void;
  onDelete: (row: SessionRow, index: number) => void;
  onOpenOtModal: () => void;
}

function SessionPanel({ logs, status, timeFormat, hiddenPunchIn, onEdit, onDelete, onOpenOtModal }: SessionPanelProps) {
  const rows = useMemo(() => buildSessionRows(logs, status), [logs, status]);
  const visible = rows.filter((r) => r.punchIn !== hiddenPunchIn);

  return (
    <section className="session-panel glass-card animate-in" aria-labelledby="session-panel-title">
      <div className="session-panel-header">
        <button
          type="button"
          className="session-panel-icon-btn"
          onClick={onOpenOtModal}
          title="View OT Milestones"
          aria-label="View OT milestones"
        >
          <RiTimeLine className="session-panel-icon" size={20} />
        </button>
        <span className="session-panel-title" id="session-panel-title">
          Today&apos;s Sessions
        </span>
        <span className="session-panel-count">{visible.length}</span>
      </div>

      {visible.length === 0 ? (
        <div className="session-panel-empty">
          <RiCalendarLine size={24} />
          <span>No sessions yet</span>
        </div>
      ) : (
        <div className="session-panel-list">
          {rows.map((row, i) => {
            if (row.punchIn === hiddenPunchIn) return null;
            const isActive = row.punchOut === null;
            const label = `Session ${i + 1}`;
            return (
              <div
                key={row.punchIn}
                className={`session-panel-row${isActive ? " session-panel-row-active" : ""}`}
              >
                <div className="session-panel-main">
                  <div className="session-panel-num">{i + 1}</div>
                  <div className="session-panel-times">
                    <span className="session-panel-time mono" suppressHydrationWarning>
                      {formatClockTime(row.punchIn, timeFormat)}
                    </span>
                    <RiArrowRightLine className="session-panel-arrow" size={14} aria-hidden="true" />
                    <span className="session-panel-time mono" suppressHydrationWarning>
                      {row.punchOut ? (
                        formatClockTime(row.punchOut, timeFormat)
                      ) : (
                        <span className="session-ongoing">ongoing</span>
                      )}
                    </span>
                  </div>
                  <div className="session-panel-dur mono">
                    {row.punchOut === null ? (
                      <LiveDuration since={row.punchIn} />
                    ) : (
                      formatDuration(row.punchOut - row.punchIn)
                    )}
                  </div>
                </div>

                <div className="session-panel-actions">
                  <button
                    type="button"
                    className="session-action-btn edit"
                    onClick={() => onEdit(row, i)}
                    title="Edit session"
                    aria-label={`Edit ${label}`}
                  >
                    <RiEdit2Line size={16} />
                  </button>
                  <button
                    type="button"
                    className="session-action-btn delete"
                    onClick={() => onDelete(row, i)}
                    title={isActive ? "Delete session (the timer switches to break)" : "Delete session"}
                    aria-label={`Delete ${label}`}
                  >
                    <RiDeleteBinLine size={16} />
                  </button>
                </div>

                {isActive && <span className="session-panel-live-dot" title="Active" />}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default memo(SessionPanel);
