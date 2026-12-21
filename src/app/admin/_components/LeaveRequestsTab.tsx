"use client";

import { useId, useState } from "react";
import {
  RiCheckLine,
  RiCloseCircleLine,
  RiErrorWarningLine,
  RiArrowGoBackLine,
  RiRefreshLine,
  RiSuitcaseLine,
} from "@remixicon/react";
import { useFetchJson } from "@/hooks/useFetchJson";
import { formatRelative, useMinuteNow } from "@/hooks/useMinuteNow";
import {
  DAY_PART_LABEL,
  LEAVE_STATUS_LABEL,
  LEAVE_TYPE_LABEL,
  MAX_LEAVE_REASON,
  formatLeaveDays,
  formatLeaveRange,
  type AdminLeave,
} from "@/types/leave";
import AdminModal from "./modals/AdminModal";
import { readError, type AdminUsersState, type InlineMessage } from "./types";

type StatusFilter = "" | "pending" | "approved" | "rejected" | "cancelled";
type ReviewMode = "approve" | "reject" | "revoke";

const STATUS_ORDER: Record<string, number> = { pending: 0, approved: 1, rejected: 2, cancelled: 3 };

function who(p: { name: string | null; email: string | null } | null | undefined): string {
  return p?.name || p?.email || "Unknown user";
}

function ReviewLeaveModal({
  leave,
  mode,
  onClose,
  onDone,
}: {
  leave: AdminLeave;
  mode: ReviewMode;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const ids = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const title = mode === "approve" ? "Approve leave" : mode === "reject" ? "Reject leave" : "Revoke approved leave";
  const confirmText = mode === "approve" ? "Approve" : mode === "reject" ? "Reject" : "Revoke approval";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/leave/${encodeURIComponent(leave.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: mode === "approve" ? "approved" : "rejected",
          ...(note.trim() ? { reviewNote: note.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setError(await readError(res, "Failed to update the leave request."));
        setBusy(false);
        return;
      }
      const verb = mode === "approve" ? "Approved" : mode === "reject" ? "Rejected" : "Revoked";
      onDone(`${verb} ${who(leave.user)}'s ${LEAVE_TYPE_LABEL[leave.leaveType]?.toLowerCase() ?? ""} leave.`);
    } catch {
      setError("Couldn't reach the server. Nothing was changed.");
      setBusy(false);
    }
  };

  return (
    <AdminModal
      onClose={onClose}
      busy={busy}
      cardStyle={{ maxWidth: "480px" }}
      header={(titleId) => (
        <div className="modal-header modal-header-centered confirmation-modal-header">
          <h2 id={titleId}>{title}</h2>
        </div>
      )}
    >
      <form onSubmit={submit} className="modal-body leave-review-form">
        <dl className="leave-review-summary">
          <div>
            <dt>Employee</dt>
            <dd>{who(leave.user)}</dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>
              {formatLeaveRange(leave.startDate, leave.endDate)}
              {leave.dayPart !== "full" && ` (${DAY_PART_LABEL[leave.dayPart]?.toLowerCase()})`}
            </dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>
              {LEAVE_TYPE_LABEL[leave.leaveType] ?? leave.leaveType} · {formatLeaveDays(leave.days)}
            </dd>
          </div>
          {leave.reason && (
            <div>
              <dt>Reason</dt>
              <dd className="leave-reason-text">{leave.reason}</dd>
            </div>
          )}
        </dl>

        {mode === "revoke" && (
          <p className="leave-review-warning" role="note">
            <RiErrorWarningLine size={16} aria-hidden="true" /> The leave days return to normal working days and{" "}
            {who(leave.user)} is notified.
          </p>
        )}

        <div className="form-group">
          <label htmlFor={`${ids}-note`}>Note to {who(leave.user)} (optional)</label>
          <textarea
            id={`${ids}-note`}
            rows={3}
            maxLength={MAX_LEAVE_REASON}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={mode === "approve" ? "e.g. Enjoy your time off" : "e.g. Overlaps with the release week"}
            disabled={busy}
          />
        </div>

        {error && (
          <div className="dm-message dm-message-error" role="alert">
            <RiErrorWarningLine size={18} aria-hidden="true" /> {error}
          </div>
        )}

        <div className="modal-footer confirmation-modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={mode === "approve" ? "btn-primary" : "btn-modal-danger"} disabled={busy}>
            {busy ? (
              <span className="btn-loading">
                <span className="spinner" /> Saving…
              </span>
            ) : (
              confirmText
            )}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}

export default function LeaveRequestsTab({
  usersState,
  onChanged,
}: {
  usersState: AdminUsersState;
  /** Called after a review so the tab badge can refresh. */
  onChanged?: () => void;
}) {
  const ids = useId();
  const now = useMinuteNow();
  const [status, setStatus] = useState<StatusFilter>("");
  const [userId, setUserId] = useState("");
  const [review, setReview] = useState<{ leave: AdminLeave; mode: ReviewMode } | null>(null);
  const [message, setMessage] = useState<InlineMessage>(null);

  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (userId) params.set("userId", userId);
  const query = params.toString();
  const { data, error, loading, reload } = useFetchJson<{ leaves: AdminLeave[] }>(
    `/api/admin/leave${query ? `?${query}` : ""}`,
    "Failed to load leave requests.",
  );

  const leaves = [...(data?.leaves ?? [])].sort((a, b) => {
    const s = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
    if (s !== 0) return s;
    // Pending: oldest request first (FIFO); others: latest dates first.
    if (a.status === "pending") return a.createdAt.localeCompare(b.createdAt);
    return b.startDate.localeCompare(a.startDate);
  });
  const pendingCount = leaves.filter((l) => l.status === "pending").length;
  const sortedUsers = [...usersState.users].sort((a, b) =>
    (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: "base" }),
  );

  return (
    <div className="glass-card animate-in">
      <div className="admin-tab-header">
        <div>
          <h2>
            <RiSuitcaseLine size={22} aria-hidden="true" /> Leave requests
          </h2>
          <p className="text-muted">
            Approve or reject time off. Approved leave shows on the employee&apos;s calendar and counts as time off.
          </p>
        </div>
        <button type="button" className="btn-secondary btn-compact" onClick={reload} disabled={loading}>
          <RiRefreshLine size={16} aria-hidden="true" /> Refresh
        </button>
      </div>

      <div className="admin-filter-bar" role="group" aria-label="Filter leave requests">
        <div className="form-group">
          <label htmlFor={`${ids}-status`}>Status</label>
          <select id={`${ids}-status`} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="">All (pending first)</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-user`}>Employee</label>
          <select id={`${ids}-user`} value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Everyone</option>
            {sortedUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name ? `${u.name} (${u.email})` : u.email}
              </option>
            ))}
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
            <RiErrorWarningLine size={18} aria-hidden="true" />
          ) : (
            <RiCheckLine size={18} aria-hidden="true" />
          )}
          {message.text}
        </div>
      )}
      {error && (
        <div className="dm-message dm-message-error" role="alert" style={{ marginBottom: "16px" }}>
          <RiErrorWarningLine size={18} aria-hidden="true" /> {error}
          <button type="button" className="dm-inline-btn" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {!loading && pendingCount > 0 && status === "" && (
        <p className="leave-pending-note" role="status">
          <strong>{pendingCount}</strong> request{pendingCount === 1 ? "" : "s"} waiting for review.
        </p>
      )}

      <div className="admin-table-wrap" aria-busy={loading}>
        {loading && (
          <div className={`admin-table-loading ${data ? "is-overlay" : ""}`} role="status">
            <span className="loader-spinner loader-spinner-sm" aria-hidden="true" />{" "}
            {data ? "Updating…" : "Loading requests…"}
          </div>
        )}
        {!loading && data && leaves.length === 0 && (
          <div className="admin-empty-state">
            <RiSuitcaseLine size={28} aria-hidden="true" />
            <p>
              {status === "pending"
                ? "No requests are waiting for review."
                : status || userId
                  ? "No leave requests match these filters."
                  : "No one has requested leave yet."}
            </p>
          </div>
        )}
        {leaves.length > 0 && (
          <table className="session-table leave-admin-table">
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Dates</th>
                <th scope="col">Type</th>
                <th scope="col">Reason</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {leaves.map((l) => (
                <tr key={l.id} className={l.status === "pending" ? "leave-row-pending" : undefined}>
                  <td>
                    <div className="audit-person">
                      <span style={{ fontWeight: 600 }}>{who(l.user)}</span>
                      {l.user?.name && l.user.email && <span className="text-muted audit-email">{l.user.email}</span>}
                    </div>
                  </td>
                  <td>
                    <div className="leave-dates">
                      <span>{formatLeaveRange(l.startDate, l.endDate)}</span>
                      <span className="text-muted">
                        {formatLeaveDays(l.days)}
                        {l.dayPart !== "full" && ` · ${DAY_PART_LABEL[l.dayPart]?.toLowerCase()}`}
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className={`leave-type-chip leave-type-${l.leaveType}`}>
                      {LEAVE_TYPE_LABEL[l.leaveType] ?? l.leaveType}
                    </span>
                  </td>
                  <td className="leave-reason-cell">
                    {l.reason ? <span className="leave-reason-text">{l.reason}</span> : <span className="text-muted">—</span>}
                    {l.reviewNote && (
                      <span className="leave-review-note">
                        Note: {l.reviewNote}
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`leave-status-chip leave-status-${l.status}`}>
                      {LEAVE_STATUS_LABEL[l.status] ?? l.status}
                    </span>
                    <span className="text-muted leave-status-meta">
                      {l.status === "pending"
                        ? `asked ${formatRelative(l.createdAt, now)}`
                        : l.reviewer && (l.status === "approved" || l.status === "rejected")
                          ? `by ${who(l.reviewer)}`
                          : ""}
                    </span>
                  </td>
                  <td>
                    <div className="leave-actions">
                      {l.status === "pending" && (
                        <>
                          <button
                            type="button"
                            className="btn-leave-approve"
                            onClick={() => {
                              setMessage(null);
                              setReview({ leave: l, mode: "approve" });
                            }}
                            aria-label={`Approve leave for ${who(l.user)}, ${formatLeaveRange(l.startDate, l.endDate)}`}
                          >
                            <RiCheckLine size={16} aria-hidden="true" /> Approve
                          </button>
                          <button
                            type="button"
                            className="btn-danger-small"
                            onClick={() => {
                              setMessage(null);
                              setReview({ leave: l, mode: "reject" });
                            }}
                            aria-label={`Reject leave for ${who(l.user)}, ${formatLeaveRange(l.startDate, l.endDate)}`}
                          >
                            <RiCloseCircleLine size={16} aria-hidden="true" /> Reject
                          </button>
                        </>
                      )}
                      {l.status === "approved" && (
                        <button
                          type="button"
                          className="btn-danger-small"
                          onClick={() => {
                            setMessage(null);
                            setReview({ leave: l, mode: "revoke" });
                          }}
                          aria-label={`Revoke approved leave for ${who(l.user)}, ${formatLeaveRange(l.startDate, l.endDate)}`}
                        >
                          <RiArrowGoBackLine size={16} aria-hidden="true" /> Revoke
                        </button>
                      )}
                      {(l.status === "rejected" || l.status === "cancelled") && <span className="text-muted">—</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {review && (
        <ReviewLeaveModal
          leave={review.leave}
          mode={review.mode}
          onClose={() => setReview(null)}
          onDone={(text) => {
            setReview(null);
            setMessage({ type: "success", text });
            reload();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
