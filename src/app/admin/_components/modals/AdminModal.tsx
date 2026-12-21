"use client";

import { useId, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useDialog } from "@/hooks/useDialog";

interface Props {
  /** Renders the header; receives the id to put on the dialog's title. */
  header: (titleId: string) => ReactNode;
  children: ReactNode;
  onClose: () => void;
  /** While busy, Escape and backdrop clicks don't close the dialog. */
  busy?: boolean;
  cardStyle?: CSSProperties;
}

/** Accessible portal dialog used by the admin confirmation modals. */
export default function AdminModal({ header, children, onClose, busy = false, cardStyle }: Props) {
  const titleId = useId();
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useDialog<HTMLDivElement>(close);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-overlay confirmation-modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        close();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card confirmation-modal-card animate-in"
        style={cardStyle}
        onClick={(e) => e.stopPropagation()}
      >
        {header(titleId)}
        {children}
      </div>
    </div>,
    document.body,
  );
}
