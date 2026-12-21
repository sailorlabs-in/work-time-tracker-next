"use client";

import { useId, useState } from "react";
import { RiPauseCircleFill, RiPauseFill, RiPlayCircleLine, RiPlayFill } from "@remixicon/react";
import { serverNow } from "@/hooks/useNow";
import DashboardModal from "./DashboardModal";
import { toTimeInputValue } from "./dashboardUtils";

interface PunchTimeModalProps {
  /** "out": set the time work stopped; "in": set the time work resumed. */
  mode: "out" | "in";
  onClose: () => void;
  /** Returns an error message, or null on success. */
  onSubmit: (time: string) => string | null;
}

/** "I already stopped / resumed — set time" */
export default function PunchTimeModal({ mode, onClose, onSubmit }: PunchTimeModalProps) {
  const titleId = useId();
  const [time, setTime] = useState(() => toTimeInputValue(serverNow()));
  const [error, setError] = useState("");
  const isOut = mode === "out";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(onSubmit(time) ?? "");
  };

  return (
    <DashboardModal onClose={onClose} labelledBy={titleId}>
      <div className="modal-header-centered">
        <span className="modal-icon">{isOut ? <RiPauseCircleFill size={24} /> : <RiPlayCircleLine size={24} />}</span>
        <h2 id={titleId}>{isOut ? "Set Stop Time" : "Resume Work"}</h2>
        <p className="modal-subtitle">
          {isOut ? "Set the time you actually stopped working" : "Set the time you actually resumed working"}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="modal-form">
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-group">
          <label htmlFor={`${titleId}-time`}>{isOut ? "Stop Time" : "Punch-In Time"}</label>
          <input
            id={`${titleId}-time`}
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          {isOut ? (
            <button type="submit" className="btn-punch-out">
              <RiPauseFill size={18} /> Stop Time
            </button>
          ) : (
            <button type="submit" className="btn-punch-in">
              <RiPlayFill size={18} /> Start time
            </button>
          )}
        </div>
      </form>
    </DashboardModal>
  );
}
