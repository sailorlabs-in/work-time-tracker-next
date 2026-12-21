"use client";

import { useState, useId, useMemo } from "react";
import {
  RiCloseLine,
  RiCalculatorLine,
  RiClipboardLine,
  RiCheckLine,
  RiWallet3Line,
  RiCalendarEventLine,
  RiInformationLine,
} from "@remixicon/react";
import { WeekendPolicyData, DEFAULT_WEEKEND_POLICY, isWeekendOffDay, getMonthWeekendOffs } from "@/lib/weekendPolicy";
import { roundOvertimeMinutes } from "@/lib/time";
import { useDialog } from "@/hooks/useDialog";
import { useMinuteNow } from "@/hooks/useMinuteNow";
import { eventDayKey, storedDayKey } from "./dayStats";
import { classifyPaidMonthOffs, isHalfDayEntry } from "./holidayHelpers";
import type { CalendarEvent, Holiday } from "./types";

// ─── Device-local storage (obfuscated, NOT encrypted) ─────────
// The base salary is kept only in this browser's localStorage. It is XOR-ed
// with a fixed key and base64-encoded so it isn't readable at a glance —
// anyone with access to this device can still recover it.
// The key name is historical and referenced elsewhere; don't rename it.
const SALARY_STORAGE_KEY = "wtt_salary_base_encrypted";
const OBFUSCATION_KEY = "wtt_sal_salt_2026";

function xorWithKey(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    out += String.fromCharCode(input.charCodeAt(i) ^ OBFUSCATION_KEY.charCodeAt(i % OBFUSCATION_KEY.length));
  }
  return out;
}

function obfuscateSalary(salaryStr: string): string {
  if (!salaryStr) return "";
  return btoa(xorWithKey(salaryStr));
}

function deobfuscateSalary(stored: string): string {
  if (!stored) return "";
  try {
    return xorWithKey(atob(stored));
  } catch {
    return "";
  }
}

interface Props {
  currentMonth: string; // YYYY-MM
  events: CalendarEvent[];
  holidays: Holiday[];
  onClose: () => void;
  workDurationMs?: number;
  weekendPolicy?: WeekendPolicyData;
}

function readStoredSalary(): string {
  if (typeof window === "undefined") return "";
  try {
    const saved = localStorage.getItem(SALARY_STORAGE_KEY);
    return saved ? deobfuscateSalary(saved) : "";
  } catch {
    return "";
  }
}

interface FieldOverrides {
  forKey: string;
  extraOffs?: number;
  reducedHours?: number;
  expectedOvertime?: number;
  takenLeave?: number;
  leaveUnit?: "days" | "hours";
}

export default function SalaryCalculatorModal({
  currentMonth,
  events,
  holidays,
  onClose,
  workDurationMs = 8 * 3600000,
  weekendPolicy = DEFAULT_WEEKEND_POLICY,
}: Props) {
  const titleId = useId();
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const nowMs = useMinuteNow();
  const workDurationHours = workDurationMs / 3600000;
  // ── State Variables ────────────────────────────────────────
  const [baseSalaryInput, setBaseSalaryInput] = useState<string>(() => readStoredSalary());
  const [dailyDurationOverride, setDailyDurationOverride] = useState<{
    baseHours: number;
    value: string;
  } | null>(null);
  const dailyDurationInput =
    dailyDurationOverride && dailyDurationOverride.baseHours === workDurationHours
      ? dailyDurationOverride.value
      : workDurationHours.toString();
  const setDailyDurationInput = (value: string) =>
    setDailyDurationOverride({ baseHours: workDurationHours, value });

  const dailyDuration = parseFloat(dailyDurationInput) || workDurationHours || 8;
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [overrides, setOverrides] = useState<FieldOverrides | null>(null);

  const [copied, setCopied] = useState<boolean>(false);
  const [showSavedNotification, setShowSavedNotification] = useState<boolean>(false);

  // Keep the base salary (obfuscated) on this device only
  const handleBaseSalaryChange = (val: string) => {
    const numericOnly = val.replace(/[^0-9]/g, "");
    setBaseSalaryInput(numericOnly);
    if (numericOnly) {
      try {
        localStorage.setItem(SALARY_STORAGE_KEY, obfuscateSalary(numericOnly));
      } catch {
        return;
      }
      setShowSavedNotification(true);
      setTimeout(() => setShowSavedNotification(false), 2000);
    }
  };

  // Work events grouped by the local day of their punch-in
  const workEventsByDay = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const e of events) {
      if (e.extendedProps.type !== "work") continue;
      const key = eventDayKey(e.start);
      (map[key] ||= []).push(e);
    }
    return map;
  }, [events]);

  // ── Calculate Default Values from Calendar ────────────────
  const calendarDefaults = useMemo(() => {
    if (!selectedMonth) return { extraOffs: 0, reducedHours: 0, overtime: 0, absentDays: 0, insufficientHours: 0, insufficientDays: 0, totalPresentWorkingHours: 0 };

    const [year, month] = selectedMonth.split("-").map(Number);
    const { daysInMonth } = getMonthWeekendOffs(year, month, weekendPolicy);

    const monthHolidays = holidays.filter((h) => storedDayKey(h.date).startsWith(selectedMonth));

    // 1. Classify Paid Holidays & Leaves (unpaid leave does NOT count as paid time off)
    const { extraOffs: defaultExtraOffs, reducedHours: defaultReducedHours, paidByDay } =
      classifyPaidMonthOffs(monthHolidays);

    // 2. Overtime & Leaves Daily Calculation
    let defaultOvertimeHours = 0;
    let defaultAbsentDays = 0;
    let defaultInsufficientHours = 0;
    let defaultInsufficientDays = 0;
    let totalPresentWorkingHours = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dateObj = new Date(year, month - 1, d);
      const isOffDay = isWeekendOffDay(dateObj, weekendPolicy);
      const holidayForDay = paidByDay[dateStr];
      
      const isFullHoliday = Boolean(holidayForDay && holidayForDay.durationMinutes === null);
      const isHalfHoliday = Boolean(holidayForDay && isHalfDayEntry(holidayForDay));

      // Find work log events for this day
      const dayWorkEvents = workEventsByDay[dateStr] || [];
      const hasActiveWork = dayWorkEvents.some((e) => e.extendedProps.isActive);

      const totalWorkMs = dayWorkEvents.reduce((sum, e) => {
        const start = new Date(e.start).getTime();
        const end = e.end ? new Date(e.end).getTime() : nowMs || start;
        return sum + Math.max(0, end - start);
      }, 0);

      const totalWorkHours = totalWorkMs / 3600000;
      totalPresentWorkingHours += totalWorkHours;

      // Expected working hours on this day
      let expectedHours = dailyDuration;
      if (isOffDay || isFullHoliday) {
        expectedHours = 0;
      } else if (isHalfHoliday) {
        expectedHours = dailyDuration / 2;
      } else if (holidayForDay && holidayForDay.durationMinutes !== null) {
        expectedHours = Math.max(0, dailyDuration - (holidayForDay.durationMinutes / 60));
      }

      // ── Overtime calculation ──
      if (totalWorkMs > 60000) { // worked more than a minute
        let dayOvertimeMs = 0;
        if (isOffDay || isFullHoliday) {
          dayOvertimeMs = totalWorkMs;
        } else {
          const requiredWorkMs = expectedHours * 3600000;
          if (totalWorkMs > requiredWorkMs) {
            dayOvertimeMs = totalWorkMs - requiredWorkMs;
          }
        }

        const dayOtMin = dayOvertimeMs / 60000;
        const roundedOtMin = dayOtMin >= 30 ? roundOvertimeMinutes(dayOtMin) : 0;
        defaultOvertimeHours += roundedOtMin / 60;
      }

      // ── Absent & Insufficient hours calculation ──
      if (expectedHours > 0) {
        if (totalWorkMs === 0) {
          // Absent on working day
          defaultAbsentDays += isHalfHoliday ? 0.5 : 1.0;
        } else if (totalWorkHours < expectedHours && !hasActiveWork) {
          // Worked less than expected (excluding active timer)
          const earlyMin = (expectedHours - totalWorkHours) * 60;
          const roundedEarlyMin = earlyMin > 30 ? roundOvertimeMinutes(earlyMin) : 0;
          const roundedEarlyHours = roundedEarlyMin / 60;
          defaultInsufficientHours += roundedEarlyHours;
          if (roundedEarlyHours > 0) {
            defaultInsufficientDays += 1;
          }
        }
      }
    }

    return {
      extraOffs: defaultExtraOffs,
      reducedHours: defaultReducedHours,
      overtime: parseFloat(defaultOvertimeHours.toFixed(2)),
      absentDays: defaultAbsentDays,
      insufficientHours: parseFloat(defaultInsufficientHours.toFixed(2)),
      insufficientDays: defaultInsufficientDays,
      totalPresentWorkingHours: parseFloat(totalPresentWorkingHours.toFixed(2)),
    };
  }, [selectedMonth, workEventsByDay, holidays, dailyDuration, weekendPolicy, nowMs]);

  // Derive editable fields from calendarDefaults, preserving user edits until defaults change.
  const defaultsKey = `${selectedMonth}|${calendarDefaults.extraOffs}|${calendarDefaults.reducedHours}|${calendarDefaults.overtime}|${calendarDefaults.absentDays}`;
  const activeOverrides = overrides && overrides.forKey === defaultsKey ? overrides : null;
  const extraOffs = activeOverrides?.extraOffs ?? calendarDefaults.extraOffs;
  const reducedHours = activeOverrides?.reducedHours ?? calendarDefaults.reducedHours;
  const expectedOvertime = activeOverrides?.expectedOvertime ?? calendarDefaults.overtime;
  const takenLeave = activeOverrides?.takenLeave ?? calendarDefaults.absentDays;
  const leaveUnit = activeOverrides?.leaveUnit ?? "days";

  const updateOverrides = (patch: Omit<FieldOverrides, "forKey">) =>
    setOverrides((prev) => ({
      ...(prev && prev.forKey === defaultsKey ? prev : { forKey: defaultsKey }),
      forKey: defaultsKey,
      ...patch,
    }));

  const setExtraOffs = (v: number) => updateOverrides({ extraOffs: v });
  const setReducedHours = (v: number) => updateOverrides({ reducedHours: v });
  const setExpectedOvertime = (v: number) => updateOverrides({ expectedOvertime: v });
  const setTakenLeave = (v: number) => updateOverrides({ takenLeave: v });

  // Handle Leave Unit toggle without resetting user edits if they match old units
  const handleLeaveUnitChange = (newUnit: "days" | "hours") => {
    if (newUnit === "days" && leaveUnit === "hours") {
      updateOverrides({ leaveUnit: newUnit, takenLeave: parseFloat((takenLeave / dailyDuration).toFixed(2)) });
    } else if (newUnit === "hours" && leaveUnit === "days") {
      updateOverrides({ leaveUnit: newUnit, takenLeave: parseFloat((takenLeave * dailyDuration).toFixed(2)) });
    }
  };

  // ── Main Salary Calculations ──────────────────────────────
  const calculationResults = useMemo(() => {
    const baseSalary = parseFloat(baseSalaryInput) || 0;
    if (baseSalary <= 0 || !selectedMonth) {
      return { 
        hourlySalary: 0, 
        overtimeSalary: 0, 
        expectedTotal: 0, 
        workableDays: 0, 
        workableHours: 0,
        dailySalary: 0,
        extraLeavePay: 0,
        leaveDeduction: 0,
      };
    }

    const [year, month] = selectedMonth.split("-").map(Number);
    const { sundays, offSaturdays, daysInMonth } = getMonthWeekendOffs(year, month, weekendPolicy);

    // Total Workable Days = Month days - Sundays - Off Saturdays - extraOffs
    const workableDays = Math.max(
      0.5,
      daysInMonth - sundays - offSaturdays - extraOffs
    );

    // Total workable hours = workableDays * dailyDuration - reducedHours
    const workableHours = Math.max(1, workableDays * dailyDuration - reducedHours);

    // Hourly Salary (N / C)
    const hourlySalary = baseSalary / workableHours;

    // Daily Salary (N / workableDays)
    const dailySalary = baseSalary / workableDays;

    // Overtime Pay (O = ROUND(N/C*L, 0))
    const overtimeSalary = Math.round(hourlySalary * expectedOvertime);

    // Total leave taken in hours
    const totalLeaveHours = leaveUnit === "days" ? takenLeave * dailyDuration : takenLeave;

    // Unused leave allowance (in hours, out of dailyDuration / 1 day allowance)
    const unusedLeaveHours = Math.max(0, dailyDuration - totalLeaveHours);

    // Unpaid leave hours (exceeding 1-day paid leave allowance)
    const unpaidLeaveHours = Math.max(0, totalLeaveHours - dailyDuration);

    // Deduction Hours (M = unpaidLeaveHours + insufficientHours)
    const deductionHours = unpaidLeaveHours + calendarDefaults.insufficientHours;

    // Deduction Pay (P = ROUND(N/C*M, 0))
    const leaveDeduction = Math.round(hourlySalary * deductionHours);

    // Extra Leave Pay (pro-rated payout for the unused portion of the 1-day allowance)
    const extraLeavePay = Math.round(dailySalary * (unusedLeaveHours / dailyDuration));

    // Final Salary = N + O - P
    const expectedTotal = baseSalary + extraLeavePay + overtimeSalary - leaveDeduction;

    return {
      hourlySalary: parseFloat(hourlySalary.toFixed(2)),
      overtimeSalary: Math.round(overtimeSalary),
      expectedTotal: Math.round(expectedTotal),
      workableDays,
      workableHours,
      dailySalary: Math.round(dailySalary),
      extraLeavePay: Math.round(extraLeavePay),
      leaveDeduction: Math.round(leaveDeduction),
    };
  }, [baseSalaryInput, selectedMonth, extraOffs, reducedHours, expectedOvertime, takenLeave, leaveUnit, calendarDefaults, dailyDuration, weekendPolicy]);

  // Generate exact copy text requested by user
  const formattedOutputText = useMemo(() => {
    return `Hourly Salary: ₹${calculationResults.hourlySalary.toFixed(2)}
Total Overtime Salary: ₹${calculationResults.overtimeSalary}
Expected Total Salary: ₹${calculationResults.expectedTotal}`;
  }, [calculationResults]);

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(formattedOutputText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard permission denied — the text is still selectable below
    }
  };

  // Generate Month list for past 6 months and next 6 months to make selection easy
  const monthOptions = useMemo(() => {
    const list = [];
    const now = new Date();
    for (let i = -6; i <= 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const label = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      list.push({ value: `${yyyy}-${mm}`, label });
    }
    return list;
  }, []);


  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="modal-card day-modal-card animate-in"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: "600px", padding: "28px" }}
      >
        {/* Header */}
        <div className="day-modal-header" style={{ marginBottom: "16px" }}>
          <div className="day-modal-title-block">
            <h2 id={titleId} className="day-modal-date" style={{ fontSize: "1.4rem", gap: "8px", alignItems: "center" }}>
              <RiCalculatorLine size={24} className="gradient-text" aria-hidden="true" />
              Salary Calculator
              <span
                className="tooltip-container"
                tabIndex={0}
                role="img"
                aria-label="Privacy information"
                aria-describedby={`${titleId}-privacy`}
              >
                <RiInformationLine size={16} style={{ color: "var(--text-muted)", opacity: 0.8 }} aria-hidden="true" />
                <span className="tooltip-text" role="tooltip" id={`${titleId}-privacy`}>
                  Nothing in this calculator is sent to our servers. Your base salary is stored only on this device
                  (lightly obfuscated in browser storage, not encrypted).
                </span>
              </span>
            </h2>
            <p className="mini-stat-label" style={{ textAlign: "left", marginTop: "2px" }}>
              Compute expected monthly earnings based on attendance &amp; overtime rules
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close salary calculator">
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <div className="salary-calculator-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          
          {/* Base Salary & Daily Work Duration */}
          <div className="dual-input">
            <div className="input-half">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label htmlFor="baseSalary" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <RiWallet3Line size={14} /> Base Monthly Salary (₹)
                </label>
                {showSavedNotification && (
                  <span style={{ fontSize: "0.75rem", color: "var(--success)", fontWeight: 600 }}>
                    ✓ Saved on this device
                  </span>
                )}
              </div>
              <input
                type="text"
                id="baseSalary"
                placeholder="e.g. 25000"
                value={baseSalaryInput}
                onChange={(e) => handleBaseSalaryChange(e.target.value)}
                className="mono"
                style={{ padding: "10px 14px", fontSize: "1.05rem" }}
              />
            </div>

            <div className="input-half">
              <label htmlFor="dailyDuration" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                Daily Work Duration (Hrs)
              </label>
              <input
                type="number"
                id="dailyDuration"
                min="1"
                max="24"
                step="0.5"
                placeholder="e.g. 8"
                value={dailyDurationInput}
                onChange={(e) => setDailyDurationInput(e.target.value)}
                className="mono"
                style={{ padding: "10px 14px", fontSize: "1.05rem" }}
              />
            </div>
          </div>

          {/* Month / Year Selector */}
          <div className="form-group">
            <label htmlFor="monthYear" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <RiCalendarEventLine size={14} /> Month &amp; Year
            </label>
            <select
              id="monthYear"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={{
                background: "var(--input-bg)",
                border: "1px solid var(--input-border)",
                color: "var(--text-main)",
                padding: "10px 14px",
                borderRadius: "var(--radius-md)",
                fontSize: "1rem",
                outline: "none",
                width: "100%",
                cursor: "pointer",
              }}
            >
              {monthOptions.map((opt) => (
                <option key={opt.value} value={opt.value} style={{ background: "var(--card-bg)" }}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="dual-input">
            {/* Extra Offs */}
            <div className="input-half">
              <label htmlFor="extraOffs" className="input-label-small" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                Holidays / Extra Offs (Days)
              </label>
              <input
                type="number"
                id="extraOffs"
                min="0"
                max="31"
                step="0.5"
                value={extraOffs}
                onChange={(e) => setExtraOffs(Math.max(0, parseFloat(e.target.value) || 0))}
                className="mono"
                style={{ padding: "8px 12px", fontSize: "0.95rem" }}
              />
            </div>

            {/* Reduced Work Hours */}
            <div className="input-half">
              <label htmlFor="reducedHours" className="input-label-small" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                Reduced Hours Events (Hrs)
              </label>
              <input
                type="number"
                id="reducedHours"
                min="0"
                value={reducedHours}
                onChange={(e) => setReducedHours(Math.max(0, parseFloat(e.target.value) || 0))}
                className="mono"
                style={{ padding: "8px 12px", fontSize: "0.95rem" }}
              />
            </div>
          </div>

          <div className="dual-input">
            {/* Expected Overtime */}
            <div className="input-half">
              <label htmlFor="expectedOvertime" className="input-label-small" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                Expected Overtime (Hrs)
              </label>
              <input
                type="number"
                id="expectedOvertime"
                min="0"
                step="0.5"
                value={expectedOvertime}
                onChange={(e) => setExpectedOvertime(Math.max(0, parseFloat(e.target.value) || 0))}
                className="mono"
                style={{ padding: "8px 12px", fontSize: "0.95rem" }}
              />
            </div>

            {/* Taken Leave */}
            <div className="input-half">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label htmlFor="takenLeave" className="input-label-small">
                  Taken Leave
                </label>
                <div style={{ display: "flex", gap: "6px", marginBottom: "2px" }}>
                  <button
                    type="button"
                    aria-pressed={leaveUnit === "days"}
                    onClick={() => handleLeaveUnitChange("days")}
                    style={{
                      background: leaveUnit === "days" ? "var(--accent-primary)" : "var(--slate-bg)",
                      color: leaveUnit === "days" ? "white" : "var(--text-muted)",
                      border: "none",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      fontSize: "0.65rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Days
                  </button>
                  <button
                    type="button"
                    aria-pressed={leaveUnit === "hours"}
                    aria-label="Hours"
                    onClick={() => handleLeaveUnitChange("hours")}
                    style={{
                      background: leaveUnit === "hours" ? "var(--accent-primary)" : "var(--slate-bg)",
                      color: leaveUnit === "hours" ? "white" : "var(--text-muted)",
                      border: "none",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      fontSize: "0.65rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Hrs
                  </button>
                </div>
              </div>
              <input
                type="number"
                id="takenLeave"
                min="0"
                step="0.5"
                value={takenLeave}
                onChange={(e) => setTakenLeave(Math.max(0, parseFloat(e.target.value) || 0))}
                className="mono"
                style={{ padding: "8px 12px", fontSize: "0.95rem" }}
              />
            </div>
          </div>

          {/* Quick Informational Notice */}
          <div
            style={{
              background: "var(--accent-subtle)",
              border: "1px solid var(--accent-glow)",
              borderRadius: "var(--radius-md)",
              padding: "10px 14px",
              display: "flex",
              gap: "8px",
              alignItems: "flex-start",
            }}
          >
            <RiInformationLine size={18} style={{ color: "var(--accent-primary)", flexShrink: 0, marginTop: "2px" }} />
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", lineHeight: 1.4, margin: 0 }}>
              Calculations assume a standard {dailyDuration}-hour workday. A monthly paid leave allowance of 1 day is factored. Taking 0 leaves awards a 1-day bonus payout. Off-days are calculated based on your weekend policy.
            </p>
          </div>

          {/* output results container */}
          <div
            className="glass-card"
            style={{
              background: "rgba(10, 10, 12, 0.4)",
              border: "1px solid var(--card-border)",
              borderRadius: "var(--radius-lg)",
              padding: "16px 20px",
              marginTop: "4px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              position: "relative",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="mini-stat-label" style={{ fontWeight: 700, color: "var(--accent-primary)" }}>
                CALCULATION OUTPUT
              </span>
              <button
                type="button"
                onClick={copyToClipboard}
                style={{
                  background: "transparent",
                  border: "1px solid var(--card-border)",
                  borderRadius: "var(--radius-sm)",
                  color: "var(--text-muted)",
                  padding: "4px 8px",
                  fontSize: "0.75rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  transition: "all var(--transition)",
                }}
                className="btn-copy-ot"
              >
                {copied ? <RiCheckLine size={14} style={{ color: "var(--success)" }} /> : <RiClipboardLine size={14} />}
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>

            {/* Fenced Output Display Block */}
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: "12px 14px",
                background: "rgba(0,0,0,0.3)",
                border: "1px dashed var(--accent-glow)",
                borderRadius: "var(--radius-md)",
                color: "var(--text-main)",
                fontSize: "1rem",
                fontWeight: "700",
                lineHeight: "1.6",
                whiteSpace: "pre-line",
                textAlign: "left",
              }}
            >
              {formattedOutputText}
            </pre>
          </div>

        </div>
      </div>
    </div>
  );
}
