"use client";

import { useId, useState } from "react";
import {
  RiBarChart2Line,
  RiCalendarLine,
  RiErrorWarningLine,
  RiRefreshLine,
} from "@remixicon/react";
import { useFetchJson } from "@/hooks/useFetchJson";
import { useTodayKey } from "@/hooks/useNow";
import {
  MAX_RANGE_DAYS,
  RANGE_PRESETS,
  formatHours,
  minutesToLabel,
  presetRange,
  spanDays,
  type InsightsResponse,
  type RangePreset,
} from "./insightsMath";
import {
  DailyHoursChart,
  StartEndRangeChart,
  WeeklyOvertimeChart,
  WeeklyTrendChart,
} from "./InsightsCharts";

function signedHours(ms: number): string {
  if (ms === 0) return "0m";
  return ms > 0 ? `+${formatHours(ms)}` : formatHours(ms);
}

export default function InsightsClient({ timeFormat }: { timeFormat: string }) {
  const ids = useId();
  const todayKey = useTodayKey();
  const [preset, setPreset] = useState<RangePreset>("thisMonth");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const activeRange = (() => {
    if (!todayKey) return null;
    if (preset === "custom") {
      const fallback = presetRange("thisMonth", todayKey);
      return { from: customFrom || fallback.from, to: customTo || fallback.to };
    }
    return presetRange(preset, todayKey);
  })();

  const rangeError = (() => {
    if (!activeRange || !todayKey) return "";
    if (activeRange.from > activeRange.to) return "Start date must be on or before end date.";
    if (activeRange.to > todayKey) return "End date cannot be in the future.";
    const days = spanDays(activeRange.from, activeRange.to);
    if (days > MAX_RANGE_DAYS) {
      return `Please choose a range of at most ${MAX_RANGE_DAYS} days (currently ${days} days).`;
    }
    return "";
  })();

  const url =
    activeRange && !rangeError
      ? `/api/insights?from=${encodeURIComponent(activeRange.from)}&to=${encodeURIComponent(activeRange.to)}`
      : null;

  const { data, error, loading, reload } = useFetchJson<InsightsResponse>(
    url,
    "Failed to load insights.",
  );

  const selectPreset = (next: RangePreset) => {
    if (next === "custom" && todayKey && !customFrom && !customTo) {
      const seed = activeRange ?? presetRange("thisMonth", todayKey);
      setCustomFrom(seed.from);
      setCustomTo(seed.to);
    }
    setPreset(next);
  };

  const totals = data?.totals;
  const diffMs = totals ? totals.workedMs - totals.expectedMs : 0;
  const hasAnyWork = Boolean(data && data.days.some((d) => d.workedMs > 0 || d.sessions > 0));

  return (
    <div className="insights-container">
      <header className="insights-header">
        <div>
          <h1 className="gradient-text">Insights</h1>
          <p className="text-muted">
            Track your hours, weekly consistency, overtime and typical workday schedule.
          </p>
        </div>
        {data && (
          <button
            type="button"
            className="btn-secondary btn-compact insights-refresh-btn"
            onClick={reload}
            disabled={loading}
          >
            <RiRefreshLine size={16} aria-hidden="true" /> Refresh
          </button>
        )}
      </header>

      {/* Range Controls */}
      <section className="glass-card insights-controls-card" aria-label="Date range controls">
        <div className="insights-preset-row" role="group" aria-label="Range presets">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`insights-preset-btn ${preset === p.id ? "active" : ""}`}
              aria-pressed={preset === p.id}
              onClick={() => selectPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === "custom" && activeRange && (
          <div className="insights-custom-range">
            <div className="form-group">
              <label htmlFor={`${ids}-from`}>From</label>
              <input
                id={`${ids}-from`}
                type="date"
                value={customFrom || activeRange.from}
                max={customTo || todayKey || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label htmlFor={`${ids}-to`}>To</label>
              <input
                id={`${ids}-to`}
                type="date"
                value={customTo || activeRange.to}
                min={customFrom || undefined}
                max={todayKey || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          </div>
        )}

        {activeRange && !rangeError && (
          <p className="insights-range-meta text-muted">
            <RiCalendarLine size={15} aria-hidden="true" />
            <span>
              Showing <strong className="mono">{activeRange.from}</strong> to{" "}
              <strong className="mono">{activeRange.to}</strong> ({spanDays(activeRange.from, activeRange.to)} days)
              {data?.timezone ? ` · ${data.timezone}` : ""}
            </span>
          </p>
        )}

        {rangeError && (
          <div className="dm-message dm-message-error" role="alert">
            <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
            <span>{rangeError}</span>
          </div>
        )}
      </section>

      {error && !rangeError && (
        <div className="dm-message dm-message-error insights-error-banner" role="alert">
          <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="dm-inline-btn" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {(!todayKey || (loading && !data)) && !error && !rangeError && (
        <div className="glass-card insights-loading-card" role="status" aria-label="Loading insights">
          <div className="loader-spinner" aria-hidden="true" />
          <p className="text-muted">Loading insights…</p>
        </div>
      )}

      {data && totals && !rangeError && (
        <div className={loading ? "insights-content is-refreshing" : "insights-content"} aria-busy={loading}>
          {/* Stat tiles */}
          <section className="insights-stats-grid" aria-label="Summary statistics">
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Worked</span>
              <strong className="insights-stat-value mono">{formatHours(totals.workedMs)}</strong>
              <span className="insights-stat-sub text-muted">
                Break: {formatHours(totals.breakMs)}
              </span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Expected</span>
              <strong className="insights-stat-value mono">{formatHours(totals.expectedMs)}</strong>
              <span className="insights-stat-sub text-muted">
                Target: {formatHours(data.dailyWorkMs)} / day
              </span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Difference</span>
              <strong
                className={`insights-stat-value mono ${
                  diffMs > 0 ? "is-positive" : diffMs < 0 ? "is-negative" : ""
                }`}
              >
                {signedHours(diffMs)}
              </strong>
              <span className="insights-stat-sub text-muted">Worked minus expected</span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Overtime</span>
              <strong className="insights-stat-value mono is-positive">
                {formatHours(totals.overtimeMinutes * 60_000)}
              </strong>
              <span className="insights-stat-sub text-muted">{totals.overtimeMinutes} rounded min</span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Days worked</span>
              <strong className="insights-stat-value mono">{totals.daysWorked}</strong>
              <span className="insights-stat-sub text-muted">of {data.days.length} days in range</span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Avg start</span>
              <strong className="insights-stat-value mono">
                {totals.avgFirstIn !== null ? minutesToLabel(totals.avgFirstIn, timeFormat) : "–"}
              </strong>
              <span className="insights-stat-sub text-muted">First punch-in</span>
            </article>
            <article className="glass-card insights-stat-tile">
              <span className="insights-stat-label">Avg end</span>
              <strong className="insights-stat-value mono">
                {totals.avgLastOut !== null ? minutesToLabel(totals.avgLastOut, timeFormat) : "–"}
              </strong>
              <span className="insights-stat-sub text-muted">Last punch-out</span>
            </article>
          </section>

          {!hasAnyWork ? (
            <section className="glass-card insights-empty-card">
              <RiBarChart2Line size={36} aria-hidden="true" />
              <h2>No work logs in this range</h2>
              <p className="text-muted">
                No completed or active sessions were recorded between {data.from} and {data.to}. Try a wider date range.
              </p>
            </section>
          ) : (
            <div className="insights-charts-stack">
              <DailyHoursChart days={data.days} dailyWorkMs={data.dailyWorkMs} />
              <WeeklyTrendChart days={data.days} />
              <WeeklyOvertimeChart days={data.days} />
              <StartEndRangeChart days={data.days} totals={totals} timeFormat={timeFormat} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
