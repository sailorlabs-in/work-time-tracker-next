"use client";

import type { ReactNode } from "react";
import { useDialog } from "@/hooks/useDialog";

interface DashboardModalProps {
  onClose: () => void;
  /** id of the heading that names the dialog */
  labelledBy: string;
  className?: string;
  children: ReactNode;
}

/** Overlay + accessible dialog card shared by the dashboard modals. */
export default function DashboardModal({ onClose, labelledBy, className, children }: DashboardModalProps) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal-card${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        {children}
      </div>
    </div>
  );
}
