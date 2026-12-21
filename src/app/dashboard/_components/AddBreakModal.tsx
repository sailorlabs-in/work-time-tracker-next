"use client";

import { useId, useState } from "react";
import { RiCheckLine, RiCupLine } from "@remixicon/react";
import { serverNow } from "@/hooks/useNow";
import DashboardModal from "./DashboardModal";
import { toTimeInputValue } from "./dashboardUtils";

interface AddBreakModalProps {
  onClose: () => void;
  /** Returns an error message, or null on success. */
  onSubmit: (punchOut: string, punchIn: string) => string | null;
}

export default function AddBreakModal({ onClose, onSubmit }: AddBreakModalProps) {
  const titleId = useId();
  const [punchOut, setPunchOut] = useState(() => toTimeInputValue(serverNow()));
  const [punchIn, setPunchIn] = useState(() => toTimeInputValue(serverNow()));
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(onSubmit(punchOut, punchIn) ?? "");
  };

  return (
    <DashboardModal onClose={onClose} labelledBy={titleId}>
      <div className="modal-header-centered">
        <span className="modal-icon">
          <RiCupLine size={24} />
        </span>
        <h2 id={titleId}>Add Break Entry</h2>
        <p className="modal-subtitle">Record a break you already took inside one of today&apos;s sessions</p>
      </div>

      <form onSubmit={handleSubmit} className="modal-form">
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <div className="modal-time-row">
          <div className="form-group">
            <label htmlFor={`${titleId}-out`}>Break Started</label>
            <input
              id={`${titleId}-out`}
              type="time"
              value={punchOut}
              onChange={(e) => setPunchOut(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="modal-time-arrow" aria-hidden="true">
            →
          </div>
          <div className="form-group">
            <label htmlFor={`${titleId}-in`}>Break Ended</label>
            <input
              id={`${titleId}-in`}
              type="time"
              value={punchIn}
              onChange={(e) => setPunchIn(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            <RiCheckLine size={18} /> Add Break
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
