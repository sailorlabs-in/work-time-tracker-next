"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiDeleteBinLine, RiEditLine, RiErrorWarningLine } from "@remixicon/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { useDialog } from "@/hooks/useDialog";
import { readResponseError } from "@/hooks/useFetchJson";
import { formatLeaveDays, formatLeaveRange, type Leave } from "@/types/leave";

interface Props {
  leave: Leave;
  /** Hide edit / delete (e.g. an admin looking at someone else's calendar). */
  readOnly?: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDeleted: () => void;
}

function formatStamp(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** Full details of one marked leave, with edit / delete. */
export default function LeaveDetailModal({ leave, readOnly = false, onClose, onEdit, onDeleted }: Props) {
  const titleId = useId();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useDialog<HTMLDivElement>(onClose);

  const remove = async () => {
    setDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/leave/${encodeURIComponent(leave.id)}`, { method: "DELETE" });
      if (!res.ok) {
        setError(await readResponseError(res, "Couldn't remove this leave."));
        return;
      }
      onDeleted();
    } catch {
      setError("Couldn't reach the server. Nothing was changed.");
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const marked = formatStamp(leave.createdAt);
  const edited = leave.updatedAt !== leave.createdAt ? formatStamp(leave.updatedAt) : "";

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card leave-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="leave-detail-heading">
            <span className="leave-badge">Leave</span>
            <h2 id={titleId}>{formatLeaveRange(leave.startDate, leave.endDate)}</h2>
            <span className="text-muted leave-detail-days">{formatLeaveDays(leave.days)}</span>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          <div className="leave-detail-reason">
            <span className="leave-detail-label">Reason</span>
            <p>{leave.reason}</p>
          </div>

          {marked && (
            <p className="leave-field-help">
              Marked on {marked}
              {edited && edited !== marked ? ` · edited ${edited}` : ""}
            </p>
          )}

          {error && (
            <div className="dm-message dm-message-error" role="alert">
              <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {!readOnly && (
            <div className="modal-footer">
              <button type="button" className="btn-danger-outline" onClick={() => setConfirmDelete(true)}>
                <RiDeleteBinLine size={16} aria-hidden="true" /> Remove
              </button>
              <button type="button" className="btn-secondary" onClick={onEdit}>
                <RiEditLine size={16} aria-hidden="true" /> Edit
              </button>
            </div>
          )}
        </div>
      </div>

      {confirmDelete && (
        <ConfirmationModal
          title="Remove leave"
          message={`Remove your leave for ${formatLeaveRange(leave.startDate, leave.endDate)}? The day${leave.days === 1 ? "" : "s"} will no longer be marked red.`}
          confirmText="Remove"
          cancelText="Keep it"
          onClose={() => setConfirmDelete(false)}
          onConfirm={remove}
          isLoading={deleting}
        />
      )}
    </div>,
    document.body,
  );
}
