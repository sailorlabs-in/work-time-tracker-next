"use client";

import { RiArrowGoBackLine, RiDeleteBinLine } from "@remixicon/react";

interface UndoToastProps {
  message: string;
  durationMs: number;
  onUndo: () => void;
}

/** Inline "… · Undo" toast with a countdown bar. The parent owns the timer. */
export default function UndoToast({ message, durationMs, onUndo }: UndoToastProps) {
  return (
    <div className="undo-toast" role="status" aria-live="polite">
      <RiDeleteBinLine size={16} aria-hidden="true" />
      <span className="undo-toast__text">{message}</span>
      <button type="button" className="undo-toast__btn" onClick={onUndo}>
        <RiArrowGoBackLine size={14} aria-hidden="true" /> Undo
      </button>
      <span className="undo-toast__bar" style={{ animationDuration: `${durationMs}ms` }} aria-hidden="true" />
    </div>
  );
}
