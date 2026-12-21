"use client";

import { useId, useMemo, useState } from "react";
import {
  DAY_TYPE_LABEL,
  bucketWeeks,
  formatHours,
  labelEvery,
  longDay,
  minutesToLabel,
  niceTicks,
  scaleLinear,
  shortDay,
  timeDomain,
  timeTicks,
  type InsightDay,
  type InsightDayType,
  type InsightTotals,
  type WeekBucket,
} from "./insightsMath";

const W = 860;
const H = 270;
const PAD = { top: 20, right: 20, bottom: 38, left: 56 };
const PLOT_W = W - PAD.left - PAD.right;
const PLOT_H = H - PAD.top - PAD.bottom;

const TIME_PAD = { top: 20, right: 20, bottom: 38, left: 72 };
const TIME_PLOT_W = W - TIME_PAD.left - TIME_PAD.right;
const TIME_PLOT_H = H - TIME_PAD.top - TIME_PAD.bottom;

function formatHoursTick(h: number): string {
  return Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`;
}

function dayTypeColor(type: InsightDayType): string {
  switch (type) {
    case "weekend":
      return "var(--slate)";
    case "holiday":
      return "var(--danger)";
    case "leave":
      return "var(--warning)";
    default:
      return "var(--accent-primary)";
  }
}

function weekLabel(w: WeekBucket): string {
  return shortDay(w.weekStart);
}

function weekRangeLabel(w: WeekBucket): string {
  return `${shortDay(w.firstDay)} – ${shortDay(w.lastDay)}${w.partial ? ` (${w.days}d partial)` : ""}`;
}

interface TooltipBoxProps {
  x: number;
  y: number;
  viewBoxWidth: number;
  lines: string[];
}

function TooltipOverlay({ x, y, viewBoxWidth, lines }: TooltipBoxProps) {
  const leftPct = Math.min(82, Math.max(18, (x / viewBoxWidth) * 100));
  const topPct = Math.min(72, Math.max(4, (y / H) * 100));
  return (
    <div
      className="insights-tooltip"
      role="status"
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
      }}
    >
      {lines.map((line, i) => (
        <div key={i} className={i === 0 ? "insights-tooltip-title" : "insights-tooltip-line"}>
          {line}
        </div>
      ))}
    </div>
  );
}

function ChartDataTable({
  summary,
  headers,
  rows,
}: {
  summary: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <details className="insights-table-details">
      <summary>{summary}</summary>
      <div className="insights-table-scroll">
        <table className="insights-data-table">
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => (
              <tr key={idx}>
                {row.map((cell, ci) => (
                  <td key={ci} className={ci > 0 ? "mono" : undefined}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ── 1. Daily worked vs expected ──────────────────────────────────────────────

export function DailyHoursChart({
  days,
  dailyWorkMs,
}: {
  days: InsightDay[];
  dailyWorkMs: number;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const maxHours = useMemo(() => {
    let m = dailyWorkMs / 3_600_000;
    for (const d of days) {
      m = Math.max(m, d.workedMs / 3_600_000, d.expectedMs / 3_600_000);
    }
    return Math.max(1, m);
  }, [days, dailyWorkMs]);

  const { ticks, max } = useMemo(() => niceTicks(maxHours, 4), [maxHours]);
  const yScale = useMemo(() => scaleLinear(0, max, PAD.top + PLOT_H, PAD.top), [max]);
  const band = days.length ? PLOT_W / days.length : PLOT_W;
  const barW = Math.max(2, Math.min(28, band * 0.72));
  const every = labelEvery(band, 58);

  const activeDay = activeIdx !== null ? days[activeIdx] : null;
  const ariaLabel = `Daily worked hours compared to expected hours across ${days.length} days, peaking at ${formatHours(
    Math.max(0, ...days.map((d) => d.workedMs)),
  )}.`;

  return (
    <section className="glass-card insights-chart-card">
      <div className="insights-chart-header">
        <div>
          <h2>Daily hours: worked vs expected</h2>
          <p className="text-muted">
            Worked hours per day against your expected target. Weekend, holiday and leave days are shaded separately.
          </p>
        </div>
        <div className="insights-legend" aria-hidden="true">
          <span>
            <i className="legend-swatch is-work" /> Work
          </span>
          <span>
            <i className="legend-swatch is-expected" /> Expected
          </span>
          <span>
            <i className="legend-swatch is-weekend" /> Weekend
          </span>
          <span>
            <i className="legend-swatch is-holiday" /> Holiday
          </span>
          <span>
            <i className="legend-swatch is-leave" /> Leave
          </span>
        </div>
      </div>

      <div className="insights-chart-stage" onMouseLeave={() => setActiveIdx(null)}>
        <div className="insights-chart-scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="insights-svg"
            role="img"
            aria-label={ariaLabel}
          >
            {/* Horizontal gridlines + Y labels */}
            {ticks.map((t) => {
              const y = yScale(t);
              return (
                <g key={t}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} className="chart-grid" />
                  <text x={PAD.left - 10} y={y + 4} textAnchor="end" className="chart-axis-text">
                    {formatHoursTick(t)}
                  </text>
                </g>
              );
            })}

            {/* Shaded day-type columns + bars */}
            {days.map((d, i) => {
              const xCenter = PAD.left + i * band + band / 2;
              const barX = xCenter - barW / 2;
              const workedH = d.workedMs / 3_600_000;
              const expH = d.expectedMs / 3_600_000;
              const yTop = yScale(workedH);
              const barH = Math.max(0, PAD.top + PLOT_H - yTop);
              const isOff = d.dayType !== "work";
              const isFocused = activeIdx === i;

              return (
                <g
                  key={d.date}
                  className="chart-hit-group"
                  tabIndex={0}
                  aria-label={`${longDay(d.date)}, ${DAY_TYPE_LABEL[d.dayType]}${d.holidayName ? ` (${d.holidayName})` : ""}: ${formatHours(d.workedMs)} worked, ${formatHours(d.expectedMs)} expected`}
                  onMouseEnter={() => setActiveIdx(i)}
                  onFocus={() => setActiveIdx(i)}
                  onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                >
                  {/* Background shading for weekend/holiday/leave */}
                  {isOff && (
                    <rect
                      x={PAD.left + i * band}
                      y={PAD.top}
                      width={band}
                      height={PLOT_H}
                      className={`chart-day-bg chart-day-bg-${d.dayType}`}
                    />
                  )}

                  {/* Active hover highlight */}
                  {isFocused && (
                    <rect
                      x={PAD.left + i * band}
                      y={PAD.top}
                      width={band}
                      height={PLOT_H}
                      className="chart-hover-band"
                    />
                  )}

                  {/* Invisible full-height hit area */}
                  <rect
                    x={PAD.left + i * band}
                    y={PAD.top}
                    width={band}
                    height={PLOT_H}
                    fill="transparent"
                  />

                  {/* Worked bar */}
                  {barH > 0 && (
                    <rect
                      x={barX}
                      y={yTop}
                      width={barW}
                      height={barH}
                      rx={Math.min(4, barW / 2)}
                      fill={dayTypeColor(d.dayType)}
                      opacity={d.isActive ? 0.72 : isOff ? 0.8 : 0.92}
                      stroke={d.isActive ? "var(--text-main)" : "none"}
                      strokeDasharray={d.isActive ? "3 2" : undefined}
                      strokeWidth={d.isActive ? 1 : 0}
                    />
                  )}

                  {/* Expected tick per day */}
                  {expH > 0 && (
                    <line
                      x1={barX - 1}
                      x2={barX + barW + 1}
                      y1={yScale(expH)}
                      y2={yScale(expH)}
                      className="chart-expected-tick"
                    />
                  )}

                  {/* X axis labels */}
                  {(i % every === 0 || i === days.length - 1) && (
                    <text
                      x={xCenter}
                      y={H - 12}
                      textAnchor="middle"
                      className="chart-axis-text"
                    >
                      {shortDay(d.date)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Baseline */}
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={PAD.top + PLOT_H}
              y2={PAD.top + PLOT_H}
              className="chart-axis-line"
            />
          </svg>
        </div>

        {activeDay && activeIdx !== null && (
          <TooltipOverlay
            x={PAD.left + activeIdx * band + band / 2}
            y={yScale(activeDay.workedMs / 3_600_000) - 8}
            viewBoxWidth={W}
            lines={[
              `${longDay(activeDay.date)}${activeDay.isActive ? " · running" : ""}`,
              `${DAY_TYPE_LABEL[activeDay.dayType]}${activeDay.holidayName ? ` — ${activeDay.holidayName}` : ""}`,
              `Worked: ${formatHours(activeDay.workedMs)} · Expected: ${formatHours(activeDay.expectedMs)}`,
              `Break: ${formatHours(activeDay.breakMs)} · OT: ${activeDay.overtimeMinutes}m · Sessions: ${activeDay.sessions}`,
            ]}
          />
        )}
      </div>

      <ChartDataTable
        summary={`View daily data table (${days.length} rows)`}
        headers={["Date", "Type", "Worked", "Expected", "Break", "Overtime", "Sessions"]}
        rows={days.map((d) => [
          d.holidayName ? `${d.date} (${d.holidayName})` : d.date,
          DAY_TYPE_LABEL[d.dayType],
          formatHours(d.workedMs),
          formatHours(d.expectedMs),
          formatHours(d.breakMs),
          d.overtimeMinutes > 0 ? formatHours(d.overtimeMinutes * 60_000) : "0m",
          d.sessions,
        ])}
      />
    </section>
  );
}

// ── 2. Weekly totals trend ───────────────────────────────────────────────────

export function WeeklyTrendChart({ days }: { days: InsightDay[] }) {
  const gradId = useId();
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const weeks = useMemo(() => bucketWeeks(days), [days]);

  const maxHours = useMemo(() => {
    let m = 8;
    for (const w of weeks) {
      m = Math.max(m, w.workedMs / 3_600_000, w.expectedMs / 3_600_000);
    }
    return m;
  }, [weeks]);

  const { ticks, max } = useMemo(() => niceTicks(maxHours, 4), [maxHours]);
  const yScale = useMemo(() => scaleLinear(0, max, PAD.top + PLOT_H, PAD.top), [max]);
  const xFor = (i: number) =>
    weeks.length <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (i / (weeks.length - 1)) * PLOT_W;

  const workedPts = weeks.map((w, i) => ({ x: xFor(i), y: yScale(w.workedMs / 3_600_000) }));
  const expectedPts = weeks.map((w, i) => ({ x: xFor(i), y: yScale(w.expectedMs / 3_600_000) }));
  const toPath = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath =
    workedPts.length > 0
      ? `${toPath(workedPts)} L ${workedPts[workedPts.length - 1].x.toFixed(1)} ${PAD.top + PLOT_H} L ${workedPts[0].x.toFixed(1)} ${PAD.top + PLOT_H} Z`
      : "";

  const band = weeks.length > 0 ? PLOT_W / weeks.length : PLOT_W;
  const every = labelEvery(band, 64);
  const activeWeek = activeIdx !== null ? weeks[activeIdx] : null;
  const ariaLabel = `Weekly totals trend across ${weeks.length} week${weeks.length === 1 ? "" : "s"}, comparing worked hours against expected hours.`;

  return (
    <section className="glass-card insights-chart-card">
      <div className="insights-chart-header">
        <div>
          <h2>Weekly totals trend</h2>
          <p className="text-muted">
            Worked hours vs expected hours grouped by Monday-start weeks. Hollow markers indicate partial weeks.
          </p>
        </div>
        <div className="insights-legend" aria-hidden="true">
          <span>
            <i className="legend-line is-work" /> Worked
          </span>
          <span>
            <i className="legend-line is-expected" /> Expected
          </span>
          <span>
            <i className="legend-dot is-partial" /> Partial week
          </span>
        </div>
      </div>

      <div className="insights-chart-stage" onMouseLeave={() => setActiveIdx(null)}>
        <div className="insights-chart-scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="insights-svg"
            role="img"
            aria-label={ariaLabel}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent-primary)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {ticks.map((t) => {
              const y = yScale(t);
              return (
                <g key={t}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} className="chart-grid" />
                  <text x={PAD.left - 10} y={y + 4} textAnchor="end" className="chart-axis-text">
                    {formatHoursTick(t)}
                  </text>
                </g>
              );
            })}

            {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
            {expectedPts.length > 1 && <path d={toPath(expectedPts)} className="chart-line-expected" />}
            {workedPts.length > 1 && <path d={toPath(workedPts)} className="chart-line-worked" />}

            {weeks.map((w, i) => {
              const x = xFor(i);
              const wy = workedPts[i].y;
              const ey = expectedPts[i].y;
              const isFocused = activeIdx === i;
              return (
                <g
                  key={w.weekStart}
                  className="chart-hit-group"
                  tabIndex={0}
                  aria-label={`Week of ${weekRangeLabel(w)}: ${formatHours(w.workedMs)} worked, ${formatHours(w.expectedMs)} expected`}
                  onMouseEnter={() => setActiveIdx(i)}
                  onFocus={() => setActiveIdx(i)}
                  onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                >
                  {isFocused && (
                    <line
                      x1={x}
                      x2={x}
                      y1={PAD.top}
                      y2={PAD.top + PLOT_H}
                      className="chart-guide-line"
                    />
                  )}
                  <rect
                    x={Math.max(PAD.left, x - band / 2)}
                    y={PAD.top}
                    width={band}
                    height={PLOT_H}
                    fill="transparent"
                  />
                  <circle cx={x} cy={ey} r={isFocused ? 4.5 : 3} className="chart-dot-expected" />
                  <circle
                    cx={x}
                    cy={wy}
                    r={isFocused ? 5.5 : 4}
                    className={`chart-dot-worked ${w.partial ? "is-partial" : ""}`}
                  />
                  {(i % every === 0 || i === weeks.length - 1) && (
                    <text x={x} y={H - 12} textAnchor="middle" className="chart-axis-text">
                      {weekLabel(w)}
                    </text>
                  )}
                </g>
              );
            })}

            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={PAD.top + PLOT_H}
              y2={PAD.top + PLOT_H}
              className="chart-axis-line"
            />
          </svg>
        </div>

        {activeWeek && activeIdx !== null && (
          <TooltipOverlay
            x={xFor(activeIdx)}
            y={workedPts[activeIdx].y - 10}
            viewBoxWidth={W}
            lines={[
              `Week: ${weekRangeLabel(activeWeek)}`,
              `Worked: ${formatHours(activeWeek.workedMs)} · Expected: ${formatHours(activeWeek.expectedMs)}`,
              `Difference: ${formatHours(activeWeek.workedMs - activeWeek.expectedMs)}`,
              `Days worked: ${activeWeek.daysWorked}`,
            ]}
          />
        )}
      </div>

      <ChartDataTable
        summary={`View weekly totals table (${weeks.length} rows)`}
        headers={["Week", "Worked", "Expected", "Diff", "Days worked", "Note"]}
        rows={weeks.map((w) => [
          `${w.firstDay} – ${w.lastDay}`,
          formatHours(w.workedMs),
          formatHours(w.expectedMs),
          formatHours(w.workedMs - w.expectedMs),
          w.daysWorked,
          w.partial ? `Partial (${w.days}d)` : "Full week",
        ])}
      />
    </section>
  );
}

// ── 3. Overtime per week ─────────────────────────────────────────────────────

export function WeeklyOvertimeChart({ days }: { days: InsightDay[] }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const weeks = useMemo(() => bucketWeeks(days), [days]);

  const maxOtH = useMemo(
    () => Math.max(1, ...weeks.map((w) => w.overtimeMinutes / 60)),
    [weeks],
  );
  const { ticks, max } = useMemo(() => niceTicks(maxOtH, 4), [maxOtH]);
  const yScale = useMemo(() => scaleLinear(0, max, PAD.top + PLOT_H, PAD.top), [max]);
  const band = weeks.length ? PLOT_W / weeks.length : PLOT_W;
  const barW = Math.max(6, Math.min(44, band * 0.6));
  const every = labelEvery(band, 64);

  const activeWeek = activeIdx !== null ? weeks[activeIdx] : null;
  const totalOtMin = weeks.reduce((s, w) => s + w.overtimeMinutes, 0);
  const ariaLabel = `Weekly overtime across ${weeks.length} week${weeks.length === 1 ? "" : "s"}, totalling ${formatHours(totalOtMin * 60_000)}.`;

  return (
    <section className="glass-card insights-chart-card">
      <div className="insights-chart-header">
        <div>
          <h2>Overtime per week</h2>
          <p className="text-muted">
            Rounded overtime minutes aggregated per week (30-minute daily threshold applied).
          </p>
        </div>
        <div className="insights-legend" aria-hidden="true">
          <span>
            <i className="legend-swatch is-ot" /> Overtime
          </span>
          <span>
            <i className="legend-swatch is-ot-partial" /> Partial week
          </span>
        </div>
      </div>

      <div className="insights-chart-stage" onMouseLeave={() => setActiveIdx(null)}>
        <div className="insights-chart-scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="insights-svg"
            role="img"
            aria-label={ariaLabel}
          >
            {ticks.map((t) => {
              const y = yScale(t);
              return (
                <g key={t}>
                  <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} className="chart-grid" />
                  <text x={PAD.left - 10} y={y + 4} textAnchor="end" className="chart-axis-text">
                    {formatHoursTick(t)}
                  </text>
                </g>
              );
            })}

            {weeks.map((w, i) => {
              const xCenter = PAD.left + i * band + band / 2;
              const otH = w.overtimeMinutes / 60;
              const yTop = yScale(otH);
              const barH = Math.max(0, PAD.top + PLOT_H - yTop);
              const isFocused = activeIdx === i;

              return (
                <g
                  key={w.weekStart}
                  className="chart-hit-group"
                  tabIndex={0}
                  aria-label={`Week of ${weekRangeLabel(w)}: ${formatHours(w.overtimeMinutes * 60_000)} overtime`}
                  onMouseEnter={() => setActiveIdx(i)}
                  onFocus={() => setActiveIdx(i)}
                  onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                >
                  {isFocused && (
                    <rect
                      x={PAD.left + i * band}
                      y={PAD.top}
                      width={band}
                      height={PLOT_H}
                      className="chart-hover-band"
                    />
                  )}
                  <rect
                    x={PAD.left + i * band}
                    y={PAD.top}
                    width={band}
                    height={PLOT_H}
                    fill="transparent"
                  />
                  {barH > 0 && (
                    <rect
                      x={xCenter - barW / 2}
                      y={yTop}
                      width={barW}
                      height={barH}
                      rx={Math.min(5, barW / 2)}
                      className={`chart-bar-ot ${w.partial ? "is-partial" : ""}`}
                    />
                  )}
                  {otH > 0 && band >= 44 && (
                    <text x={xCenter} y={yTop - 6} textAnchor="middle" className="chart-value-label">
                      {formatHours(w.overtimeMinutes * 60_000)}
                    </text>
                  )}
                  {(i % every === 0 || i === weeks.length - 1) && (
                    <text x={xCenter} y={H - 12} textAnchor="middle" className="chart-axis-text">
                      {weekLabel(w)}
                    </text>
                  )}
                </g>
              );
            })}

            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={PAD.top + PLOT_H}
              y2={PAD.top + PLOT_H}
              className="chart-axis-line"
            />
          </svg>
        </div>

        {activeWeek && activeIdx !== null && (
          <TooltipOverlay
            x={PAD.left + activeIdx * band + band / 2}
            y={yScale(activeWeek.overtimeMinutes / 60) - 10}
            viewBoxWidth={W}
            lines={[
              `Week: ${weekRangeLabel(activeWeek)}`,
              `Overtime: ${formatHours(activeWeek.overtimeMinutes * 60_000)}`,
              `Worked: ${formatHours(activeWeek.workedMs)} · Days worked: ${activeWeek.daysWorked}`,
            ]}
          />
        )}
      </div>

      <ChartDataTable
        summary={`View weekly overtime table (${weeks.length} rows)`}
        headers={["Week", "Overtime", "Minutes", "Days worked", "Note"]}
        rows={weeks.map((w) => [
          `${w.firstDay} – ${w.lastDay}`,
          formatHours(w.overtimeMinutes * 60_000),
          w.overtimeMinutes,
          w.daysWorked,
          w.partial ? `Partial (${w.days}d)` : "Full week",
        ])}
      />
    </section>
  );
}

// ── 4. Start / end-time range chart ──────────────────────────────────────────

export function StartEndRangeChart({
  days,
  totals,
  timeFormat,
}: {
  days: InsightDay[];
  totals: InsightTotals;
  timeFormat: string;
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const workedDays = useMemo(() => days.filter((d) => d.firstIn !== null), [days]);
  const domain = useMemo(() => timeDomain(workedDays), [workedDays]);
  const ticks = useMemo(() => timeTicks(domain.min, domain.max, 7), [domain]);
  const yScale = useMemo(
    () => scaleLinear(domain.min, domain.max, TIME_PAD.top + TIME_PLOT_H, TIME_PAD.top),
    [domain],
  );

  const band = days.length ? TIME_PLOT_W / days.length : TIME_PLOT_W;
  const barW = Math.max(3, Math.min(18, band * 0.56));
  const every = labelEvery(band, 58);

  const activeDay = activeIdx !== null ? days[activeIdx] : null;
  const ariaLabel = `Start and end time range chart across ${workedDays.length} worked days. Average start ${
    totals.avgFirstIn !== null ? minutesToLabel(totals.avgFirstIn, timeFormat) : "unavailable"
  }, average end ${totals.avgLastOut !== null ? minutesToLabel(totals.avgLastOut, timeFormat) : "unavailable"}.`;

  return (
    <section className="glass-card insights-chart-card">
      <div className="insights-chart-header">
        <div>
          <h2>Start &amp; end times</h2>
          <p className="text-muted">
            First punch-in to last punch-out for each worked day. Times past midnight are marked with +1.
          </p>
        </div>
        <div className="insights-legend" aria-hidden="true">
          <span>
            <i className="legend-swatch is-work" /> Session span
          </span>
          <span>
            <i className="legend-line is-avg-in" /> Avg start / end
          </span>
          <span>
            <i className="legend-dot is-running" /> Running
          </span>
        </div>
      </div>

      <div className="insights-chart-stage" onMouseLeave={() => setActiveIdx(null)}>
        <div className="insights-chart-scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="insights-svg"
            role="img"
            aria-label={ariaLabel}
          >
            {ticks.map((t) => {
              const y = yScale(t);
              return (
                <g key={t}>
                  <line x1={TIME_PAD.left} x2={W - TIME_PAD.right} y1={y} y2={y} className="chart-grid" />
                  <text x={TIME_PAD.left - 10} y={y + 4} textAnchor="end" className="chart-axis-text">
                    {minutesToLabel(t, timeFormat)}
                  </text>
                </g>
              );
            })}

            {/* Average start / end guide lines */}
            {totals.avgFirstIn !== null && (
              <line
                x1={TIME_PAD.left}
                x2={W - TIME_PAD.right}
                y1={yScale(totals.avgFirstIn)}
                y2={yScale(totals.avgFirstIn)}
                className="chart-avg-line"
              />
            )}
            {totals.avgLastOut !== null && (
              <line
                x1={TIME_PAD.left}
                x2={W - TIME_PAD.right}
                y1={yScale(totals.avgLastOut)}
                y2={yScale(totals.avgLastOut)}
                className="chart-avg-line is-end"
              />
            )}

            {days.map((d, i) => {
              const xCenter = TIME_PAD.left + i * band + band / 2;
              const isFocused = activeIdx === i;
              const hasSpan = d.firstIn !== null && d.lastOut !== null;
              const yIn = d.firstIn !== null ? yScale(d.firstIn) : 0;
              const yOut = d.lastOut !== null ? yScale(d.lastOut) : 0;

              return (
                <g
                  key={d.date}
                  className="chart-hit-group"
                  tabIndex={d.firstIn !== null ? 0 : undefined}
                  aria-label={
                    d.firstIn === null
                      ? undefined
                      : `${longDay(d.date)}: start ${minutesToLabel(d.firstIn, timeFormat)}, end ${
                          d.lastOut !== null ? minutesToLabel(d.lastOut, timeFormat) : "running"
                        }`
                  }
                  onMouseEnter={() => setActiveIdx(i)}
                  onFocus={() => setActiveIdx(i)}
                  onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                >
                  {isFocused && (
                    <rect
                      x={TIME_PAD.left + i * band}
                      y={TIME_PAD.top}
                      width={band}
                      height={TIME_PLOT_H}
                      className="chart-hover-band"
                    />
                  )}
                  <rect
                    x={TIME_PAD.left + i * band}
                    y={TIME_PAD.top}
                    width={band}
                    height={TIME_PLOT_H}
                    fill="transparent"
                  />

                  {hasSpan && (
                    <rect
                      x={xCenter - barW / 2}
                      y={Math.min(yIn, yOut)}
                      width={barW}
                      height={Math.max(4, Math.abs(yIn - yOut))}
                      rx={Math.min(barW / 2, 6)}
                      fill={dayTypeColor(d.dayType)}
                      opacity={0.88}
                    />
                  )}

                  {d.firstIn !== null && d.lastOut === null && (
                    <circle
                      cx={xCenter}
                      cy={yIn}
                      r={Math.max(4, barW / 2)}
                      className="chart-dot-running"
                    />
                  )}

                  {(i % every === 0 || i === days.length - 1) && (
                    <text x={xCenter} y={H - 12} textAnchor="middle" className="chart-axis-text">
                      {shortDay(d.date)}
                    </text>
                  )}
                </g>
              );
            })}

            <line
              x1={TIME_PAD.left}
              x2={W - TIME_PAD.right}
              y1={TIME_PAD.top + TIME_PLOT_H}
              y2={TIME_PAD.top + TIME_PLOT_H}
              className="chart-axis-line"
            />
          </svg>
        </div>

        {activeDay && activeDay.firstIn !== null && activeIdx !== null && (
          <TooltipOverlay
            x={TIME_PAD.left + activeIdx * band + band / 2}
            y={yScale(activeDay.lastOut ?? activeDay.firstIn) - 10}
            viewBoxWidth={W}
            lines={[
              longDay(activeDay.date),
              `Start: ${minutesToLabel(activeDay.firstIn, timeFormat)} · End: ${
                activeDay.lastOut !== null ? minutesToLabel(activeDay.lastOut, timeFormat) : "running"
              }`,
              `Worked: ${formatHours(activeDay.workedMs)} · Sessions: ${activeDay.sessions}`,
            ]}
          />
        )}
      </div>

      <ChartDataTable
        summary={`View start & end times table (${workedDays.length} rows)`}
        headers={["Date", "Start", "End", "Worked", "Sessions"]}
        rows={workedDays.map((d) => [
          d.date,
          d.firstIn !== null ? minutesToLabel(d.firstIn, timeFormat) : "–",
          d.lastOut !== null ? minutesToLabel(d.lastOut, timeFormat) : d.isActive ? "Running" : "–",
          formatHours(d.workedMs),
          d.sessions,
        ])}
      />
    </section>
  );
}
