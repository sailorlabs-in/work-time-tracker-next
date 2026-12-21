"use client";

import { useState } from "react";
import { RiCheckLine, RiErrorWarningLine, RiMailCheckLine } from "@remixicon/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { readError, type AdminUser, type AdminUsersState, type InlineMessage } from "./types";

type PendingChange = { user: AdminUser; action: "grant" | "revoke" } | null;

export default function AdminsTab({
  currentUserId,
  usersState,
}: {
  currentUserId: string;
  usersState: AdminUsersState;
}) {
  const { users, loading, refresh } = usersState;
  const [pending, setPending] = useState<PendingChange>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<InlineMessage>(null);
  const [toVerify, setToVerify] = useState<AdminUser | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const confirmVerify = async () => {
    if (!toVerify) return;
    const user = toVerify;
    const name = user.name || user.email || "this user";
    setIsVerifying(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/verify`, { method: "PUT" });
      if (res.ok) {
        setStatus({ type: "success", text: `${name}'s email is now marked as verified.` });
        await refresh();
      } else {
        setStatus({ type: "error", text: await readError(res, "Failed to mark the email as verified.") });
      }
    } catch {
      setStatus({ type: "error", text: "Couldn't reach the server. Nothing was changed." });
    } finally {
      setIsVerifying(false);
      setToVerify(null);
    }
  };

  const requestChange = (user: AdminUser, action: "grant" | "revoke") => {
    setStatus(null);
    if (action === "revoke" && user.id === currentUserId) {
      setStatus({ type: "error", text: "You cannot revoke your own admin access." });
      return;
    }
    setPending({ user, action });
  };

  const confirmChange = async () => {
    if (!pending) return;
    const { user, action } = pending;
    const who = user.name || user.email || "this user";
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/${action}`, { method: "PUT" });
      if (res.ok) {
        setStatus({
          type: "success",
          text: action === "grant" ? `${who} is now an admin.` : `Admin access revoked for ${who}.`,
        });
        await refresh();
      } else {
        setStatus({
          type: "error",
          text: await readError(res, action === "grant" ? "Failed to grant admin." : "Failed to revoke admin."),
        });
      }
    } catch {
      setStatus({ type: "error", text: action === "grant" ? "Failed to grant admin." : "Failed to revoke admin." });
    } finally {
      setIsSaving(false);
      setPending(null);
    }
  };

  if (loading)
    return (
      <div className="page-loader">
        <div className="loader-spinner" />
      </div>
    );

  return (
    <div className="glass-card animate-in">
      <h2>Access Control</h2>
      <p className="text-muted" style={{ marginBottom: "20px" }}>
        Manage which users have access to this Admin Panel.
      </p>

      {status && (
        <div
          className={`dm-message dm-message-${status.type}`}
          role={status.type === "error" ? "alert" : "status"}
          style={{ marginBottom: "16px" }}
        >
          {status.type === "error" ? (
            <RiErrorWarningLine size={18} aria-hidden="true" />
          ) : (
            <RiCheckLine size={18} aria-hidden="true" />
          )}
          {status.text}
        </div>
      )}

      <table className="session-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Role</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>
                <div style={{ fontWeight: 600 }}>
                  {u.name || "Unknown"}
                  {u.emailVerified === null && (
                    <span className="status-badge unverified-badge" title="This user hasn't verified their email yet">
                      Unverified
                    </span>
                  )}
                </div>
                <div className="text-muted" style={{ fontSize: "0.8rem" }}>
                  {u.email}
                </div>
              </td>
              <td>
                {u.isAdmin ? (
                  <span className="status-badge working">Admin</span>
                ) : (
                  <span
                    className="status-badge on-break"
                    style={{
                      background: "var(--slate-bg)",
                      color: "var(--text-muted)",
                    }}
                  >
                    User
                  </span>
                )}
              </td>
              <td>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  {u.emailVerified === null && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "6px 12px", fontSize: "0.8rem", minHeight: "34px" }}
                      onClick={() => {
                        setStatus(null);
                        setToVerify(u);
                      }}
                      aria-label={`Mark ${u.name || u.email} as verified`}
                    >
                      <RiMailCheckLine size={15} aria-hidden="true" /> Mark verified
                    </button>
                  )}
                  {!u.isAdmin && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                      onClick={() => requestChange(u, "grant")}
                    >
                      Grant Admin
                    </button>
                  )}
                  {u.isAdmin && u.id !== currentUserId && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{
                        padding: "6px 12px",
                        fontSize: "0.8rem",
                        color: "var(--danger)",
                        borderColor: "rgba(229,77,77,0.3)",
                      }}
                      onClick={() => requestChange(u, "revoke")}
                    >
                      Revoke
                    </button>
                  )}
                  {u.id === currentUserId && (
                    <span className="text-muted" style={{ fontSize: "0.8rem", fontStyle: "italic" }}>
                      {" "}
                      (You)
                    </span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {toVerify && (
        <ConfirmationModal
          title="Mark email as verified"
          message={`${toVerify.name || toVerify.email} will be able to sign in without clicking the verification link. Only do this if you know the address belongs to them.`}
          confirmText="Mark verified"
          confirmBtnClass="btn-primary"
          onClose={() => setToVerify(null)}
          onConfirm={confirmVerify}
          isLoading={isVerifying}
        />
      )}

      {pending && (
        <ConfirmationModal
          title={pending.action === "grant" ? "Grant Admin Access" : "Revoke Admin Access"}
          message={
            pending.action === "grant"
              ? `Are you sure you want to grant Admin privileges to ${pending.user.name || pending.user.email || "this user"}?`
              : `Are you sure you want to revoke Admin privileges from ${pending.user.name || pending.user.email || "this user"}?`
          }
          confirmText={pending.action === "grant" ? "Grant Admin" : "Revoke"}
          confirmBtnClass={pending.action === "grant" ? "btn-primary" : "btn-modal-danger"}
          onClose={() => setPending(null)}
          onConfirm={confirmChange}
          isLoading={isSaving}
        />
      )}
    </div>
  );
}
