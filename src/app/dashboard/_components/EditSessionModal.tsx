"use client";

import { useId, useState } from "react";
import { RiCheckLine, RiEdit2Line } from "@remixicon/react";
import type { SessionRow } from "@/hooks/timerLogic";
import DashboardModal from "./DashboardModal";
import { toTimeInputValue } from "./dashboardUtils";

interface EditSessionModalProps {
  session: SessionRow;
  index: number;
  onClose: () => void;
  /** Returns an error message, or null on success. */
  onSubmit: (punchIn: string, punchOut: string | null) => string | null;
}

export default function EditSessionModal({ session, index, onClose, onSubmit }: EditSessionModalProps) {
  const titleId = useId();
  const [punchIn, setPunchIn] = useState(toTimeInputValue(session.punchIn));
  const [punchOut, setPunchOut] = useState(session.punchOut ? toTimeInputValue(session.punchOut) : "");
  const [error, setError] = useState("");
  const isFirst = index === 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (punchOut && punchIn >= punchOut) {
      setError("End time must be after start time.");
      return;
    }
    setError(onSubmit(punchIn, punchOut || null) ?? "");
  };

  return (
    <DashboardModal onClose={onClose} labelledBy={titleId}>
      <div className="modal-header-centered">
        <span className="modal-icon">
          <RiEdit2Line size={24} />
        </span>
        <h2 id={titleId}>Edit Session {index + 1}</h2>
        <p className="modal-subtitle">Update the start and end times</p>
      </div>

      <form onSubmit={handleSubmit} className="modal-form">
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-group">
          <label htmlFor={`${titleId}-in`}>Start Time</label>
          <input
            id={`${titleId}-in`}
            type="time"
            value={punchIn}
            onChange={(e) => setPunchIn(e.target.value)}
            required
            disabled={isFirst}
            className={isFirst ? "input-disabled" : ""}
          />
        </div>

        {session.punchOut !== null && (
          <div className="form-group">
            <label htmlFor={`${titleId}-out`}>End Time</label>
            <input
              id={`${titleId}-out`}
              type="time"
              value={punchOut}
              onChange={(e) => setPunchOut(e.target.value)}
              required
            />
          </div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            <RiCheckLine size={18} /> Update Session
          </button>
        </div>
      </form>
    </DashboardModal>
  );
}
