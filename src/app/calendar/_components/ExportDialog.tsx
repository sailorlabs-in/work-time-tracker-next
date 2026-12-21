"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { RiCloseLine, RiErrorWarningLine, RiFileExcel2Line, RiFilePdf2Line } from "@remixicon/react";
import { useDialog } from "@/hooks/useDialog";
import { addDaysToKey, localDateKey } from "@/lib/time";
import { dayLabel, type DayFilter, type ExportOptions, type WorkReport } from "./exportReport";

/** Longest range one export can cover. */
export const MAX_EXPORT_DAYS = 366;

type Preset = "viewed" | "thisMonth" | "lastMonth" | "last3" | "thisYear" | "custom";
type Format = "pdf" | "xlsx";

interface Props {
  /** Month shown in the calendar, "YYYY-MM". */
  viewedMonth: string;
  /** Day notes are private: offered only on your own calendar. */
  canIncludeNotes: boolean;
  /** Loads the data for [from, to] and builds the report. */
  loadReport: (from: string, to: string, options: ExportOptions) => Promise<WorkReport>;
  onClose: () => void;
}

function monthStart(month: string): string {
  return `${month}-01`;
}
function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}
function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
const minKey = (a: string, b: string) => (a < b ? a : b);

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

function presetRange(preset: Exclude<Preset, "custom">, today: string, viewedMonth: string) {
  const thisMonth = today.slice(0, 7);
  switch (preset) {
    case "viewed":
      return { from: monthStart(viewedMonth), to: minKey(monthEnd(viewedMonth), today) };
    case "thisMonth":
      return { from: monthStart(thisMonth), to: today };
    case "lastMonth": {
      const m = shiftMonth(thisMonth, -1);
      return { from: monthStart(m), to: monthEnd(m) };
    }
    case "last3":
      return { from: monthStart(shiftMonth(thisMonth, -2)), to: today };
    case "thisYear":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

const DAY_FILTERS: { value: DayFilter; label: string; help: string }[] = [
  { value: "all", label: "Every day", help: "Each date in the range, including weekends and days off." },
  { value: "workdays", label: "Working days", help: "Skips weekends and holidays, unless you worked on them." },
  { value: "worked", label: "Days with work", help: "Only days that have at least one session." },
];

export default function ExportDialog({ viewedMonth, canIncludeNotes, loadReport, onClose }: Props) {
  const ids = useId();
  const today = localDateKey();
  const thisMonth = today.slice(0, 7);
  // Looking at another month? Offer it first, it's most likely what you want.
  const showViewed = Boolean(viewedMonth) && viewedMonth !== thisMonth && viewedMonth !== shiftMonth(thisMonth, -1);

  const [preset, setPreset] = useState<Preset>(showViewed ? "viewed" : "thisMonth");
  const initial = presetRange(showViewed ? "viewed" : "thisMonth", today, viewedMonth);
  const [customFrom, setCustomFrom] = useState(initial.from);
  const [customTo, setCustomTo] = useState(initial.to);
  const [dayFilter, setDayFilter] = useState<DayFilter>("all");
  const [includeSessions, setIncludeSessions] = useState(true);
  const [includeLeave, setIncludeLeave] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(canIncludeNotes);
  const [busy, setBusy] = useState<Format | null>(null);
  const [error, setError] = useState("");

  const close = () => {
    if (!busy) onClose();
  };
  const dialogRef = useDialog<HTMLDivElement>(close);

  const { from, to } = preset === "custom" ? { from: customFrom, to: customTo } : presetRange(preset, today, viewedMonth);
  const span = from && to ? daysBetween(from, to) : 0;
  const rangeError = !from || !to
    ? "Choose both a first and a last day."
    : to < from
      ? "The last day must be on or after the first day."
      : span > MAX_EXPORT_DAYS
        ? `One export can cover at most ${MAX_EXPORT_DAYS} days.`
        : "";

  const presets: { value: Preset; label: string }[] = [
    ...(showViewed ? [{ value: "viewed" as const, label: monthName(viewedMonth) }] : []),
    { value: "thisMonth", label: "This month" },
    { value: "lastMonth", label: "Last month" },
    { value: "last3", label: "Last 3 months" },
    { value: "thisYear", label: "This year" },
    { value: "custom", label: "Custom" },
  ];

  const choosePreset = (p: Preset) => {
    if (p === "custom" && preset !== "custom") {
      // Start the custom range from whatever was selected.
      setCustomFrom(from);
      setCustomTo(to);
    }
    setPreset(p);
    setError("");
  };

  const download = async (format: Format) => {
    if (rangeError || busy) return;
    setBusy(format);
    setError("");
    try {
      const report = await loadReport(from, to, {
        dayFilter,
        includeSessions,
        includeLeave,
        includeNotes: canIncludeNotes && includeNotes,
      });
      if (report.days.length === 0) {
        setError("No days match these filters. Try a wider range or “Every day”.");
        return;
      }
      if (format === "pdf") {
        const { downloadReportPdf } = await import("./exportPdf");
        await downloadReportPdf(report);
      } else {
        const { downloadReportExcel } = await import("./exportExcel");
        await downloadReportExcel(report);
      }
      onClose();
    } catch (err) {
      console.error("Export failed:", err);
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Couldn't create the file. Check your connection and try again.",
      );
    } finally {
      setBusy(null);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        aria-busy={Boolean(busy) || undefined}
        className="modal-card export-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id={`${ids}-title`}>Export work report</h2>
          <button type="button" className="modal-close" onClick={close} aria-label="Close">
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>

        <form
          className="modal-body"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            download("pdf");
          }}
        >
          <fieldset className="export-fieldset" disabled={Boolean(busy)}>
            <legend>Period</legend>
            <div className="export-presets">
              {presets.map((p) => (
                <label key={p.value} className="export-choice">
                  <input
                    type="radio"
                    name={`${ids}-preset`}
                    value={p.value}
                    checked={preset === p.value}
                    onChange={() => choosePreset(p.value)}
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>

            {preset === "custom" && (
              <div className="export-dates">
                <div className="form-group">
                  <label htmlFor={`${ids}-from`}>First day</label>
                  <input
                    id={`${ids}-from`}
                    type="date"
                    value={customFrom}
                    max={today}
                    onChange={(e) => setCustomFrom(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor={`${ids}-to`}>Last day</label>
                  <input
                    id={`${ids}-to`}
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    max={customFrom ? addDaysToKey(customFrom, MAX_EXPORT_DAYS - 1) : undefined}
                    aria-invalid={Boolean(rangeError) || undefined}
                    onChange={(e) => setCustomTo(e.target.value)}
                  />
                </div>
              </div>
            )}

            <p className={`export-range-line ${rangeError ? "text-danger" : ""}`} aria-live="polite">
              {rangeError || (
                <>
                  <strong>{dayLabel(from)}</strong> to <strong>{dayLabel(to)}</strong>, {span} {span === 1 ? "day" : "days"}
                </>
              )}
            </p>
          </fieldset>

          <fieldset className="export-fieldset" disabled={Boolean(busy)}>
            <legend>Days to list</legend>
            {DAY_FILTERS.map((f) => (
              <label key={f.value} className="export-option">
                <input
                  type="radio"
                  name={`${ids}-days`}
                  value={f.value}
                  checked={dayFilter === f.value}
                  onChange={() => setDayFilter(f.value)}
                />
                <b>{f.label}</b>
                <small>{f.help}</small>
              </label>
            ))}
          </fieldset>

          <fieldset className="export-fieldset" disabled={Boolean(busy)}>
            <legend>Under each day</legend>
            <div className="export-options-grid">
              <label className="export-option">
                <input type="checkbox" checked={includeSessions} onChange={(e) => setIncludeSessions(e.target.checked)} />
                <b>Sessions</b>
                <small>Each punch in and out, with breaks between.</small>
              </label>
              <label className="export-option">
                <input type="checkbox" checked={includeLeave} onChange={(e) => setIncludeLeave(e.target.checked)} />
                <b>Leave</b>
                <small>Marked leave and its reason.</small>
              </label>
              {canIncludeNotes && (
                <label className="export-option">
                  <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} />
                  <b>Day notes</b>
                  <small>Your private note for the day.</small>
                </label>
              )}
            </div>
          </fieldset>

          {error && (
            <div className="dm-message dm-message-error" role="alert">
              <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="modal-footer export-footer">
            <button type="button" className="btn-secondary" onClick={() => download("xlsx")} disabled={Boolean(rangeError) || Boolean(busy)}>
              {busy === "xlsx" ? (
                <span className="btn-loading">
                  <span className="spinner" /> Preparing…
                </span>
              ) : (
                <>
                  <RiFileExcel2Line size={16} aria-hidden="true" /> Download Excel
                </>
              )}
            </button>
            <button type="submit" className="btn-primary" disabled={Boolean(rangeError) || Boolean(busy)}>
              {busy === "pdf" ? (
                <span className="btn-loading">
                  <span className="spinner" /> Preparing…
                </span>
              ) : (
                <>
                  <RiFilePdf2Line size={16} aria-hidden="true" /> Download PDF
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
