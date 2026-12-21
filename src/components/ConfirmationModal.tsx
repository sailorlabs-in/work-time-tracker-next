"use client";

import { useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialog } from "@/hooks/useDialog";

export interface ConfirmationModalProps {
  title: string;
  message: ReactNode;
  confirmText: string;
  confirmBtnClass?: string;
  cancelText?: string;
  onClose: () => void;
  onConfirm: () => void;
  isLoading?: boolean;
}

/** Generic "are you sure?" dialog, rendered in a portal on top of everything. */
export function ConfirmationModal({
  title,
  message,
  confirmText,
  confirmBtnClass = "btn-modal-danger",
  cancelText = "Cancel",
  onClose,
  onConfirm,
  isLoading = false,
}: ConfirmationModalProps) {
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useDialog<HTMLDivElement>(() => {
    if (!isLoading) onClose();
  });

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-overlay confirmation-modal-overlay"
      onClick={(e) => {
        // The portal still bubbles through the React tree: don't let a
        // backdrop click here also close a dialog this one is stacked on.
        e.stopPropagation();
        if (!isLoading) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        className="modal-card confirmation-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header modal-header-centered confirmation-modal-header">
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="modal-body confirmation-modal-body" id={messageId}>
          {typeof message === "string" ? <p>{message}</p> : message}
        </div>
        <div className="modal-footer confirmation-modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={isLoading}>
            {cancelText}
          </button>
          <button type="button" className={confirmBtnClass} onClick={onConfirm} disabled={isLoading}>
            {isLoading ? (
              <span className="btn-loading">
                <span className="spinner" />
                Processing...
              </span>
            ) : (
              confirmText
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default ConfirmationModal;
