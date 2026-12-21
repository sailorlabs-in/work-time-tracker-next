"use client";

import { useState } from "react";
import { RiBug2Line, RiSparklingLine } from "@remixicon/react";
import AdminModal from "./AdminModal";
import type { AdminUser } from "../types";

export default function CleanupZombiesModal({
  users,
  onClose,
  onConfirm,
  isLoading,
}: {
  users: AdminUser[];
  onClose: () => void;
  onConfirm: (userId?: string) => Promise<void>;
  isLoading: boolean;
}) {
  const [selectedUserId, setSelectedUserId] = useState<string>("all");

  return (
    <AdminModal
      onClose={onClose}
      busy={isLoading}
      cardStyle={{ maxWidth: "500px", padding: "26px" }}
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
              background: "rgba(139, 92, 246, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#8b5cf6",
              flexShrink: 0,
            }}
          >
            <RiBug2Line size={24} />
          </div>
          <div style={{ textAlign: "left" }}>
            <h2 id={titleId} style={{ fontSize: "1.2rem", margin: 0 }}>
              Cleanup Zombie Sessions
            </h2>
            <p className="text-muted" style={{ fontSize: "0.85rem", margin: "2px 0 0 0" }}>
              Fix sessions spanning multiple days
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
            marginBottom: "16px",
            fontSize: "0.88rem",
          }}
        >
          <p style={{ margin: "0 0 8px 0", color: "var(--text-primary)" }}>
            <strong>What are zombie sessions?</strong>
          </p>
          <p style={{ margin: "0 0 8px 0", color: "var(--text-secondary)" }}>
            Sessions where the timer was never stopped (e.g. cron was down), causing the punchOut timestamp to fall on
            a completely different day. These show durations like <strong>259h</strong> or <strong>23h</strong>.
          </p>
          <p style={{ margin: 0, color: "var(--text-secondary)" }}>
            Fix: each zombie session&apos;s <code>punchOut</code> will be capped to <strong>23:59:00 IST</strong> of
            the day it started on.
          </p>
        </div>

        <div style={{ marginBottom: "16px" }}>
          <label
            htmlFor="cleanup-user-select"
            style={{ display: "block", fontSize: "0.85rem", marginBottom: "6px", color: "var(--text-secondary)" }}
          >
            Apply to:
          </label>
          <select
            id="cleanup-user-select"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            style={{
              width: "100%",
              padding: "8px 12px",
              borderRadius: "8px",
              background: "var(--input-bg, rgba(255,255,255,0.06))",
              border: "1px solid var(--card-border)",
              color: "var(--text-primary)",
              fontSize: "0.9rem",
              cursor: "pointer",
            }}
          >
            <option value="all">All Users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name || u.email} ({u.email})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          gap: "12px",
          justifyContent: "flex-end",
          marginTop: "8px",
        }}
      >
        <button
          type="button"
          className="btn-secondary"
          onClick={onClose}
          disabled={isLoading}
          style={{ padding: "10px 20px" }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={isLoading}
          onClick={() => onConfirm(selectedUserId === "all" ? undefined : selectedUserId)}
          style={{
            padding: "10px 20px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            background: "linear-gradient(135deg, #8b5cf6, #6d28d9)",
          }}
        >
          {isLoading ? (
            <>
              <span
                aria-hidden="true"
                style={{
                  width: "14px",
                  height: "14px",
                  border: "2px solid rgba(255,255,255,0.3)",
                  borderTopColor: "#fff",
                  borderRadius: "50%",
                  animation: "spin 0.7s linear infinite",
                  display: "inline-block",
                }}
              />
              Fixing...
            </>
          ) : (
            <>
              <RiSparklingLine size={16} aria-hidden="true" />
              Run Cleanup
            </>
          )}
        </button>
      </div>
    </AdminModal>
  );
}
