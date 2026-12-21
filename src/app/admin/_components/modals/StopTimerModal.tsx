"use client";

import { RiStopCircleLine } from "@remixicon/react";
import { formatShortTime } from "@/lib/time";
import AdminModal from "./AdminModal";
import type { AdminUser } from "../types";

export default function StopTimerModal({
  user,
  onClose,
  onConfirm,
  isLoading,
}: {
  user: AdminUser;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  isLoading: boolean;
}) {
  const timer = user.activeTimer;
  const isOver12h = Boolean(timer?.isRunningOver12h);
  const elapsedStr = timer ? formatShortTime(Math.max(0, timer.elapsedMs)) : "0h 0m";

  const startDate = timer?.startTime ? new Date(timer.startTime) : new Date();
  const startDayStr = startDate.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const startTimeStr = startDate.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <AdminModal
      onClose={onClose}
      busy={isLoading}
      cardStyle={{ maxWidth: "460px", padding: "26px" }}
      header={(titleId) => (
        <div
          className="modal-header confirmation-modal-header"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              background: isOver12h ? "rgba(239, 68, 68, 0.15)" : "rgba(245, 158, 11, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: isOver12h ? "#ef4444" : "#f59e0b",
              flexShrink: 0,
            }}
          >
            <RiStopCircleLine size={24} />
          </div>
          <div style={{ textAlign: "left" }}>
            <h2 id={titleId} style={{ fontSize: "1.2rem", margin: 0 }}>
              Stop Running Timer
            </h2>
            <p className="text-muted" style={{ fontSize: "0.85rem", margin: "2px 0 0 0" }}>
              {user.name || user.email}
            </p>
          </div>
        </div>
      )}
    >
      <div className="modal-body confirmation-modal-body" style={{ textAlign: "left", padding: "8px 0" }}>
        <div
          style={{
            padding: "12px 14px",
            borderRadius: "8px",
            background: "var(--card-bg-light, rgba(255,255,255,0.04))",
            border: "1px solid var(--card-border)",
            marginBottom: "14px",
            fontSize: "0.88rem",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "6px",
            }}
          >
            <span className="text-muted">Current Duration:</span>
            <strong
              style={{
                color: isOver12h ? "#ef4444" : "var(--accent-primary)",
              }}
            >
              {elapsedStr} {isOver12h ? "(>12h)" : ""}
            </strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="text-muted">Timer Started:</span>
            <span>
              {startDayStr} at {startTimeStr}
            </span>
          </div>
        </div>

        {isOver12h ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(239, 68, 68, 0.08)",
              border: "1px solid rgba(239, 68, 68, 0.25)",
              color: "var(--text-main)",
              fontSize: "0.85rem",
              lineHeight: 1.45,
            }}
          >
            ⚠️ <strong>Running &gt; 12 Hours:</strong> This timer has been left running overnight. On stop, its last
            open entry will be stopped on the day it started (<strong>{startDayStr}</strong>) at{" "}
            <strong>23:59:00 IST</strong> so it does not spill into subsequent days.
          </div>
        ) : (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(245, 158, 11, 0.08)",
              border: "1px solid rgba(245, 158, 11, 0.25)",
              color: "var(--text-main)",
              fontSize: "0.85rem",
              lineHeight: 1.45,
            }}
          >
            ⏱️ <strong>Running &lt; 12 Hours:</strong> On stop, this timer will be stopped at the{" "}
            <strong>current time</strong>.
          </div>
        )}
      </div>

      <div
        className="modal-footer confirmation-modal-footer"
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: "10px",
          marginTop: "20px",
        }}
      >
        <button type="button" className="btn-secondary" onClick={onClose} disabled={isLoading}>
          Cancel
        </button>
        <button
          type="button"
          className={isOver12h ? "btn-modal-danger" : "btn-primary"}
          onClick={onConfirm}
          disabled={isLoading}
        >
          {isLoading ? "Stopping..." : isOver12h ? "Stop Timer (>12h)" : "Stop Timer"}
        </button>
      </div>
    </AdminModal>
  );
}
