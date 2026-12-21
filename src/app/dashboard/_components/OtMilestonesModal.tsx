"use client";

import { useId, useState } from "react";
import { RiCheckLine, RiCupLine, RiTimerLine } from "@remixicon/react";
import type { TimerState } from "@/types/timer";
import { computeTotals } from "@/hooks/timerLogic";
import { useNow } from "@/hooks/useNow";
import { formatClockTime, formatDuration, formatShortTime, getOtMinutes, MS_PER_MINUTE } from "@/lib/time";
import DashboardModal from "./DashboardModal";
import { formatOtLabel, type TimeFormat } from "./dashboardUtils";

interface OtMilestone {
  label: string;
  otMinutes: number;
  thresholdMs: number;
  clockTime: string | null;
  isPassed: boolean;
  earlyGoingTime: string | null;
}

// Company rounding: OT rounds to the nearest half hour with the half-way
// point at +15 min, so e.g. 1hr OT is reached at +45 min.
const TIERS = [
  { label: "Work Complete", otMinutes: 0, offsetMin: 0 },
  { label: "30min Overtime", otMinutes: 30, offsetMin: 30 },
  { label: "1hr Overtime", otMinutes: 60, offsetMin: 45 },
  { label: "1hr 30min Overtime", otMinutes: 90, offsetMin: 75 },
  { label: "2hr Overtime", otMinutes: 120, offsetMin: 105 },
  { label: "2hr 30min Overtime", otMinutes: 150, offsetMin: 135 },
];

function computeOtMilestones(
  totalWorkMs: number,
  targetWorkMs: number,
  now: number,
  isWorking: boolean,
  isBreak: boolean,
  timeFormat: TimeFormat,
  plannedBreakMinutes: number,
): OtMilestone[] {
  const plannedBreakMs = Math.max(0, plannedBreakMinutes) * MS_PER_MINUTE;
  return TIERS.map((tier) => {
    const thresholdMs = targetWorkMs + tier.offsetMin * MS_PER_MINUTE;
    const isPassed = totalWorkMs >= thresholdMs;
    const projectedMs = now + (thresholdMs - totalWorkMs) + plannedBreakMs;

    let clockTime: string | null;
    if (isPassed) clockTime = "Completed";
    else if (isWorking) clockTime = formatClockTime(projectedMs, timeFormat);
    else if (isBreak) clockTime = `~${formatClockTime(projectedMs, timeFormat)}`; // assumes resuming now
    else clockTime = "--:--";

    const earlyGoingTime =
      tier.otMinutes === 0 && !isPassed && (isWorking || isBreak)
        ? formatClockTime(projectedMs - 30 * MS_PER_MINUTE, timeFormat)
        : null;

    return { label: tier.label, otMinutes: tier.otMinutes, thresholdMs, clockTime, isPassed, earlyGoingTime };
  });
}

const PRESETS = [
  { label: "0m", h: 0, m: 0 },
  { label: "15m", h: 0, m: 15 },
  { label: "30m", h: 0, m: 30 },
  { label: "45m", h: 0, m: 45 },
  { label: "1h", h: 1, m: 0 },
];

interface OtMilestonesModalProps {
  onClose: () => void;
  state: TimerState;
  timeFormat: TimeFormat;
}

export default function OtMilestonesModal({ onClose, state, timeFormat }: OtMilestonesModalProps) {
  const titleId = useId();
  const now = useNow();
  const { totalWork } = computeTotals(state, now);
  const [breakHours, setBreakHours] = useState(0);
  const [breakMinutes, setBreakMinutes] = useState(0);
  const [showCustom, setShowCustom] = useState(false);
  const plannedBreakMinutes = breakHours * 60 + breakMinutes;
  const currentOtMinutes = getOtMinutes(totalWork, state.targetWorkMs);

  const milestones = computeOtMilestones(
    totalWork,
    state.targetWorkMs,
    now,
    state.status === "working",
    state.status === "break",
    timeFormat,
    plannedBreakMinutes,
  );

  const matchedPreset = PRESETS.find((opt) => opt.h === breakHours && opt.m === breakMinutes);
  const isCustomActive = showCustom || !matchedPreset;
  const breakLabel = formatDuration(plannedBreakMinutes * MS_PER_MINUTE);

  return (
    <DashboardModal onClose={onClose} labelledBy={titleId} className="ot-milestones-modal">
      <div className="modal-header-centered">
        <span className="modal-icon">
          <RiTimerLine size={28} />
        </span>
        <h2 id={titleId}>OT Milestones</h2>
        <p className="modal-subtitle">
          {currentOtMinutes > 0 ? `Current: ${formatOtLabel(currentOtMinutes)}` : "Work completion & overtime schedule"}
        </p>
      </div>

      <div className="ot-break-sim-card">
        <div className="ot-break-sim-header">
          <div className="ot-break-sim-title">
            <RiCupLine size={15} />
            <span>Simulate Break</span>
          </div>
          {plannedBreakMinutes > 0 && (
            <div className="ot-break-sim-badge-wrap">
              <span className="ot-break-sim-badge">+{breakLabel} added</span>
              <button
                type="button"
                className="ot-break-reset-btn"
                onClick={() => {
                  setBreakHours(0);
                  setBreakMinutes(0);
                  setShowCustom(false);
                }}
                title="Reset to 0"
              >
                Reset
              </button>
            </div>
          )}
        </div>

        <div className="ot-break-segmented" role="group" aria-label="Planned break">
          {PRESETS.map((opt) => {
            const isSelected = !showCustom && breakHours === opt.h && breakMinutes === opt.m;
            return (
              <button
                key={opt.label}
                type="button"
                aria-pressed={isSelected}
                className={`ot-break-seg-btn${isSelected ? " active" : ""}`}
                onClick={() => {
                  setBreakHours(opt.h);
                  setBreakMinutes(opt.m);
                  setShowCustom(false);
                }}
              >
                {opt.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={isCustomActive}
            className={`ot-break-seg-btn${isCustomActive ? " active" : ""}`}
            onClick={() => {
              if (showCustom) {
                if (!matchedPreset) {
                  setBreakHours(0);
                  setBreakMinutes(0);
                }
                setShowCustom(false);
              } else {
                setShowCustom(true);
              }
            }}
          >
            Custom
          </button>
        </div>

        {isCustomActive && (
          <div className="ot-break-custom-row">
            <span className="ot-break-custom-label">Custom break:</span>
            <div className="ot-break-combined-wrap">
              <div className="ot-break-labels-row">
                <span className="ot-break-unit-label">hr</span>
                <span className="ot-break-unit-label">min</span>
              </div>
              <div className="ot-break-combined-stepper">
                <button
                  type="button"
                  className="ot-stepper-btn"
                  disabled={breakHours <= 0 && breakMinutes <= 0}
                  onClick={() => {
                    if (breakMinutes >= 5) setBreakMinutes((m) => m - 5);
                    else if (breakHours > 0) {
                      setBreakHours((h) => h - 1);
                      setBreakMinutes(55);
                    } else setBreakMinutes(0);
                  }}
                  aria-label="Decrease 5 minutes"
                  title="Decrease 5 minutes"
                >
                  −
                </button>
                <input
                  type="number"
                  min="0"
                  max="12"
                  value={breakHours}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setBreakHours(isNaN(val) ? 0 : Math.max(0, Math.min(val, 12)));
                  }}
                  className="ot-stepper-input mono"
                  aria-label="Break hours"
                />
                <span className="ot-stepper-sep">:</span>
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="5"
                  value={breakMinutes}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setBreakMinutes(isNaN(val) ? 0 : Math.max(0, Math.min(val, 59)));
                  }}
                  className="ot-stepper-input mono"
                  aria-label="Break minutes"
                />
                <button
                  type="button"
                  className="ot-stepper-btn"
                  onClick={() => {
                    if (breakMinutes + 5 >= 60) {
                      setBreakHours((h) => Math.min(12, h + 1));
                      setBreakMinutes((m) => (m + 5) % 60);
                    } else setBreakMinutes((m) => m + 5);
                  }}
                  aria-label="Increase 5 minutes"
                  title="Increase 5 minutes"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="ot-milestones-list">
        {milestones.map((m, i) => {
          const isWorkCompleteRow = i === 0;
          const rowTooltip = isWorkCompleteRow && m.earlyGoingTime ? `Early going on: ${m.earlyGoingTime}` : undefined;
          return (
            <div
              key={m.label}
              className={`ot-milestone-row${m.isPassed ? " ot-milestone-passed" : ""}${
                isWorkCompleteRow ? " ot-milestone-work-complete" : ""
              }`}
              title={rowTooltip}
            >
              <div className="ot-milestone-indicator" aria-hidden="true">
                <span className={`ot-milestone-dot${m.isPassed ? " passed" : ""}`} />
                {i < milestones.length - 1 && <span className="ot-milestone-line" />}
              </div>
              <div className="ot-milestone-info">
                <span className="ot-milestone-label">{m.label}</span>
                <span className="ot-milestone-sublabel">
                  {i === 0
                    ? `${formatShortTime(m.thresholdMs)} worked`
                    : `+${formatShortTime(m.thresholdMs - milestones[0].thresholdMs)} after completion`}
                </span>
              </div>
              <div className="ot-milestone-time mono">
                {m.isPassed ? (
                  <span className="ot-milestone-check" aria-label="Completed">
                    <RiCheckLine size={16} />
                  </span>
                ) : (
                  <div className="ot-milestone-time-val">
                    <span>{now ? m.clockTime : "--:--"}</span>
                    {plannedBreakMinutes > 0 && <span className="ot-milestone-adjusted-tag">+{breakLabel}</span>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="modal-footer" style={{ paddingTop: "16px" }}>
        <button type="button" className="btn-secondary btn-full" onClick={onClose}>
          Close
        </button>
      </div>
    </DashboardModal>
  );
}
