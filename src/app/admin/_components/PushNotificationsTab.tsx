"use client";

import { useId, useState } from "react";
import { RiCheckLine, RiErrorWarningLine, RiNotification3Line } from "@remixicon/react";
import type { AdminUsersState, InlineMessage } from "./types";

export default function PushNotificationsTab({ usersState }: { usersState: AdminUsersState }) {
  const { users } = usersState;
  const [targetUserId, setTargetUserId] = useState("all");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<InlineMessage>(null);
  const targetId = useId();
  const messageId = useId();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatus(null);

    try {
      const uids = targetUserId === "all" ? users.map((u) => u.id) : [targetUserId];

      const results = await Promise.all(
        uids.map((uid) =>
          fetch("/api/admin/notifications", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: uid, message }),
          }).then(
            async (res) => ({ ok: res.ok, error: res.ok ? "" : ((await res.json().catch(() => ({}))).error as string) || "" }),
            () => ({ ok: false, error: "" }),
          ),
        ),
      );

      const failed = results.filter((r) => !r.ok);
      const sent = results.length - failed.length;
      if (failed.length === 0) {
        setStatus({ type: "success", text: `Notification sent to ${sent} user(s)!` });
        setMessage("");
      } else {
        const reason = failed.find((f) => f.error)?.error;
        setStatus({
          type: "error",
          text: `Sent to ${sent} of ${results.length} user(s); ${failed.length} failed${reason ? `: ${reason}` : "."}`,
        });
      }
    } catch {
      setStatus({ type: "error", text: "Failed to send notification." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-card animate-in" style={{ padding: "32px", maxWidth: "700px" }}>
      <div style={{ marginBottom: "24px" }}>
        <h2
          style={{
            fontSize: "1.5rem",
            marginBottom: "8px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <RiNotification3Line size={24} color="var(--accent-primary)" aria-hidden="true" /> Send Announcement
        </h2>
        <p className="text-muted">Push a real-time notification to your team members.</p>
      </div>

      {status && (
        <div
          className={`dm-message dm-message-${status.type}`}
          role={status.type === "error" ? "alert" : "status"}
          style={{ marginBottom: "24px" }}
        >
          {status.type === "error" ? (
            <RiErrorWarningLine size={20} aria-hidden="true" />
          ) : (
            <RiCheckLine size={20} aria-hidden="true" />
          )}
          {status.text}
        </div>
      )}

      <form onSubmit={handleSubmit} className="settings-form">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr",
            gap: "20px",
            marginBottom: "20px",
          }}
        >
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label
              htmlFor={targetId}
              style={{
                fontWeight: 600,
                fontSize: "0.9rem",
                color: "var(--text-main)",
              }}
            >
              Target User
            </label>
            <select
              id={targetId}
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              required
              style={{
                width: "100%",
                padding: "12px",
                borderRadius: "10px",
                border: "1px solid var(--card-border)",
                background: "var(--input-bg)",
                color: "var(--text-main)",
                fontSize: "0.95rem",
              }}
            >
              <option value="all">Everyone (All Users)</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name || u.email}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: "24px" }}>
          <label
            htmlFor={messageId}
            style={{
              fontWeight: 600,
              fontSize: "0.9rem",
              color: "var(--text-main)",
            }}
          >
            Message Content
          </label>
          <textarea
            id={messageId}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            rows={5}
            placeholder="Type your announcement here... It will show up instantly for users."
            style={{
              width: "100%",
              padding: "16px",
              borderRadius: "12px",
              border: "1px solid var(--card-border)",
              background: "var(--input-bg)",
              color: "var(--text-main)",
              resize: "vertical",
              fontSize: "1rem",
              lineHeight: 1.5,
            }}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="submit"
            className="btn-primary"
            disabled={loading || !message}
            style={{
              padding: "12px 24px",
              fontSize: "1rem",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            {loading ? (
              <span className="spinner" style={{ width: "20px", height: "20px" }} aria-label="Sending"></span>
            ) : (
              <>
                <RiNotification3Line size={20} aria-hidden="true" /> Send Notification
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
