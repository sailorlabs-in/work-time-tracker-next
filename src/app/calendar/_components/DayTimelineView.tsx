"use client";

import { RiArrowRightLine, RiBriefcaseLine, RiCupLine, RiDeleteBinLine } from "@remixicon/react";
import { formatClockTime, formatDuration } from "@/lib/time";
import type { TimelineItem } from "./dayTimeline";

const fmtDur = (ms: number) => formatDuration(ms, { style: "short", round: true });

const POSITION_LABEL: Record<TimelineItem["position"], string> = {
  only: "only session",
  first: "first session",
  middle: "middle session",
  last: "last session",
};

interface Props {
  timeline: TimelineItem[];
  timeFormat: string;
  /** When set, completed work sessions get a delete button. */
  onDeleteSession?: (item: TimelineItem) => void;
}

export default function DayTimelineView({ timeline, timeFormat, onDeleteSession }: Props) {
  return (
    <div className="day-timeline">
      {timeline.map((item, idx) => {
        const isLast = idx === timeline.length - 1;
        const startLabel = formatClockTime(item.start, timeFormat);
        const endLabel = formatClockTime(item.end, timeFormat);
        return (
          <div
            key={item.key}
            className={["timeline-item", `timeline-item-${item.type}`, item.isActive ? "timeline-active" : ""]
              .filter(Boolean)
              .join(" ")}
          >
            <div className="timeline-dot-col" aria-hidden="true">
              <div className="timeline-dot" />
              {!isLast && <div className="timeline-connector" />}
            </div>

            <div className="timeline-body">
              <div className="timeline-times mono">
                <span>{startLabel}</span>
                <RiArrowRightLine className="timeline-arrow" size={14} aria-hidden="true" />
                <span>{item.isActive ? <span className="session-ongoing">now</span> : endLabel}</span>
              </div>

              <div className="timeline-meta-row">
                <div className="tl-meta-left">
                  <span className={`tl-badge tl-badge-${item.type}`}>
                    {item.type === "work" ? (
                      <>
                        <RiBriefcaseLine size={14} aria-hidden="true" /> Work
                      </>
                    ) : (
                      <>
                        <RiCupLine size={14} aria-hidden="true" /> Break
                      </>
                    )}
                  </span>

                  <span className="tl-duration mono">
                    {fmtDur(item.durationMs)}
                    {item.isActive && <span className="tl-active-dot" title="Active session" />}
                  </span>
                </div>
                {onDeleteSession && item.type === "work" && !item.isActive && item.logId && (
                  <button
                    type="button"
                    className="tl-delete-btn"
                    onClick={() => onDeleteSession(item)}
                    title="Delete this session"
                    aria-label={`Delete session ${startLabel} to ${endLabel}`}
                  >
                    <RiDeleteBinLine size={14} aria-hidden="true" />
                  </button>
                )}
              </div>

              {item.type === "work" && (
                <div className="tl-position-label">
                  {item.position === "last" && item.isActive ? "active" : POSITION_LABEL[item.position]}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
