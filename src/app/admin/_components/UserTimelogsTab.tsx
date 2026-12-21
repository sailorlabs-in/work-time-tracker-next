"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  RiBug2Line,
  RiErrorWarningLine,
  RiEyeLine,
  RiStopCircleLine,
  RiTimeLine,
  RiUserLine,
} from "@remixicon/react";
import { formatShortTime } from "@/lib/time";
import StopTimerModal from "./modals/StopTimerModal";
import CleanupZombiesModal from "./modals/CleanupZombiesModal";
import type { AdminUser, AdminUsersState, InlineMessage } from "./types";

// The calendar (and FullCalendar with it) only loads once a user is opened.
const CalendarClient = dynamic(() => import("@/app/calendar/_components/CalendarClient"), {
  ssr: false,
  loading: () => (
    <div className="page-loader">
      <div className="loader-spinner" />
    </div>
  ),
});

const POLL_MS = 30000;
const formatElapsed = (ms: number) => formatShortTime(Math.max(0, ms));

export default function UserTimelogsTab({
  timeFormat,
  usersState,
}: {
  timeFormat?: string;
  usersState: AdminUsersState;
}) {
  const { users, loading, refresh } = usersState;
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [userToStop, setUserToStop] = useState<AdminUser | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const [feedback, setFeedback] = useState<InlineMessage>(null);
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [isCleaningUp, setIsCleaningUp] = useState(false);

  // Keep running-timer info fresh while this tab is open
  useEffect(() => {
    const interval = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(interval);
  }, [refresh]);

  const handleConfirmStop = async () => {
    if (!userToStop) return;

    setIsStopping(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/timers/stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: userToStop.id }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        setFeedback({
          type: "success",
          text: `Timer for ${userToStop.name || userToStop.email} stopped successfully. ${data.message || ""}`,
        });
        setUserToStop(null);
        await refresh();
      } else {
        setFeedback({ type: "error", text: data.error || "Failed to stop timer." });
      }
    } catch (err) {
      console.error("Stop timer request error:", err);
      setFeedback({ type: "error", text: "Network error occurred while trying to stop timer." });
    } finally {
      setIsStopping(false);
    }
  };

  const handleCleanupZombies = async (userId?: string) => {
    setIsCleaningUp(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/timers/cleanup-zombies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userId ? { userId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: "success", text: data.message || `Fixed ${data.fixed} zombie session(s).` });
        setShowCleanupModal(false);
      } else {
        setFeedback({ type: "error", text: data.error || "Cleanup failed." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error during cleanup." });
    } finally {
      setIsCleaningUp(false);
    }
  };

  if (loading)
    return (
      <div className="page-loader">
        <div className="loader-spinner" />
      </div>
    );

  const over12hUsers = users.filter((u) => u.activeTimer?.isRunningOver12h);
  const selectedName = selectedUser ? selectedUser.name || selectedUser.email : "";

  return (
    <div className="glass-card animate-in">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
        <h2 style={{ margin: 0 }}>Select User to View Timelogs</h2>
        {!selectedUser && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowCleanupModal(true)}
            style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.85rem", padding: "8px 14px" }}
            title="Detect and fix sessions that span multiple days due to cron failures"
          >
            <RiBug2Line size={16} aria-hidden="true" />
            Cleanup Zombie Sessions
          </button>
        )}
      </div>

      {selectedUser ? (
        <div className="admin-calendar-view" style={{ marginTop: "16px" }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setSelectedUser(null)}
            style={{ marginBottom: "16px" }}
          >
            ← Back to Users
          </button>
          <div className="admin-viewing-banner" role="status">
            <RiUserLine size={18} aria-hidden="true" />
            <span>
              Viewing <strong>{selectedName}</strong>&apos;s calendar — changes apply to their account
            </span>
          </div>
          <div style={{ margin: "0 -20px" }}>
            <CalendarClient
              key={selectedUser.id}
              adminUserId={selectedUser.id}
              subjectName={selectedName}
              timeFormat={timeFormat}
              workDurationMs={selectedUser.workHours * 3600000 + selectedUser.workMinutes * 60000}
            />
          </div>
        </div>
      ) : (
        <>
          {feedback && (
            <div
              className={`dm-message dm-message-${feedback.type}`}
              role={feedback.type === "error" ? "alert" : "status"}
              style={{
                marginTop: "16px",
                marginBottom: "16px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss message"
                style={{
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  color: "inherit",
                  fontWeight: "bold",
                  marginLeft: "12px",
                }}
              >
                <span aria-hidden="true">✕</span>
              </button>
            </div>
          )}

          {over12hUsers.length > 0 && (
            <div className="admin-alert-banner" style={{ marginTop: "16px" }}>
              <div className="alert-content">
                <div className="alert-icon" aria-hidden="true">
                  <RiErrorWarningLine size={24} />
                </div>
                <div>
                  <h4>
                    {over12hUsers.length} Running Timer
                    {over12hUsers.length > 1 ? "s" : ""} Exceeding 12 Hours
                  </h4>
                  <p>
                    These timers have been running for more than 12 hours. Stopping will close their last open entry on
                    the calendar day they started at 23:59:00 (in their timezone).
                  </p>
                </div>
              </div>
              <div className="alert-badge">{over12hUsers.length} Over 12h</div>
            </div>
          )}

          <table className="session-table" style={{ marginTop: "16px" }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Timer Status</th>
                <th>Joined</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const timer = u.activeTimer;
                const who = u.name || u.email;
                return (
                  <tr key={u.id}>
                    <td>
                      {u.name || "N/A"}{" "}
                      {u.isAdmin && (
                        <span
                          className="status-badge working"
                          style={{
                            marginLeft: "8px",
                            padding: "2px 6px",
                            fontSize: "0.6rem",
                          }}
                        >
                          Admin
                        </span>
                      )}
                      {u.emailVerified === null && (
                        <span className="status-badge unverified-badge" title="Email not verified yet">
                          Unverified
                        </span>
                      )}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      {timer?.isActive ? (
                        timer.isRunningOver12h ? (
                          <span
                            className="status-badge running-over-12h"
                            title={`Running since ${timer.startTime ? new Date(timer.startTime).toLocaleString() : "unknown"}`}
                          >
                            <RiTimeLine size={13} style={{ marginRight: "4px" }} aria-hidden="true" />
                            Running: {formatElapsed(timer.elapsedMs)} (&gt;12h)
                          </span>
                        ) : (
                          <span className="status-badge working">
                            <RiTimeLine size={13} style={{ marginRight: "4px" }} aria-hidden="true" />
                            Running: {formatElapsed(timer.elapsedMs)}
                          </span>
                        )
                      ) : (
                        <span className="status-badge idle">Idle</span>
                      )}
                    </td>
                    <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <button
                          type="button"
                          className="btn-icon-action btn-icon-view"
                          onClick={() => setSelectedUser(u)}
                          title="View Logs"
                          aria-label={`View logs for ${who}`}
                        >
                          <RiEyeLine size={18} aria-hidden="true" />
                        </button>
                        {timer?.isActive &&
                          (timer.isRunningOver12h ? (
                            <button
                              type="button"
                              className="btn-icon-action btn-icon-danger"
                              onClick={() => setUserToStop(u)}
                              title={`Stop Timer (Running ${formatElapsed(timer.elapsedMs)}: closes on start day at 23:59 in their timezone)`}
                              aria-label={`Stop timer for ${who} (over 12 hours)`}
                            >
                              <RiStopCircleLine size={18} aria-hidden="true" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-icon-action btn-icon-warning"
                              onClick={() => setUserToStop(u)}
                              title={`Stop Timer (Running ${formatElapsed(timer.elapsedMs)}: closes at current time)`}
                              aria-label={`Stop timer for ${who}`}
                            >
                              <RiStopCircleLine size={18} aria-hidden="true" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {userToStop && (
            <StopTimerModal
              user={userToStop}
              onClose={() => setUserToStop(null)}
              onConfirm={handleConfirmStop}
              isLoading={isStopping}
            />
          )}

          {showCleanupModal && (
            <CleanupZombiesModal
              users={users}
              onClose={() => setShowCleanupModal(false)}
              onConfirm={handleCleanupZombies}
              isLoading={isCleaningUp}
            />
          )}
        </>
      )}
    </div>
  );
}
