// Excel version of the work report. Two sheets:
//  - Report: one section per day (a date row, then its sessions grouped under
//    it). Day totals, differences and grand totals are live formulas.
//  - Summary: headline figures computed from the Report sheet with formulas.
// exceljs is loaded only when a workbook is requested.

import type { Cell, Worksheet } from "exceljs";
import { reportFileBase, downloadBlob, dayLabel, type WorkReport } from "./exportReport";

const DAY_MS = 86400000;

const DUR = '[h]:mm;-[h]:mm;""'; // zero shows as blank
const HOURS = '+0.00;-0.00;0.00';
const DATE = "ddd, d-m-yy";

const INK = "FF212529";
const MUTED = "FF6E747C";
const DAY_FILL = "FFF4F5F7";
const OFF_FILL = "FFECEDF0";
const LEAVE_FILL = "FFFDEAEA";
const LEAVE_INK = "FFB02A2A";
const RULE = "FFDEE2E6";

/** Excel stores wall-clock values; ExcelJS writes Dates as UTC, so shift local parts into UTC. */
function wallClock(ms: number): Date {
  const d = new Date(ms);
  return new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()),
  );
}

function keyToExcelDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Milliseconds → Excel duration (fraction of a day). */
const dur = (ms: number) => ms / DAY_MS;

function fill(cell: Cell, argb: string) {
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
}

const COLUMNS = [
  { header: "Day", key: "day", width: 17 },
  { header: "In", key: "in", width: 11 },
  { header: "Out", key: "out", width: 11 },
  { header: "Worked", key: "worked", width: 10 },
  { header: "Break", key: "break", width: 10 },
  { header: "Expected", key: "expected", width: 10 },
  { header: "Difference (h)", key: "diff", width: 14 },
  { header: "Overtime", key: "ot", width: 10 },
  { header: "Early going", key: "early", width: 11 },
  { header: "Day type", key: "type", width: 15 },
  { header: "Leave", key: "leave", width: 24 },
  { header: "Notes", key: "notes", width: 44 },
  { header: "Kind", key: "kind", width: 9 },
];

function buildReportSheet(ws: Worksheet, report: WorkReport): { lastDataRow: number; totalRow: number } {
  const timeFmt = report.timeFormat === "24h" ? "hh:mm" : "h:mm AM/PM";
  ws.columns = COLUMNS;
  ws.getColumn("kind").hidden = true;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false };

  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.alignment = { vertical: "middle" };
  head.height = 20;
  head.eachCell((c) => fill(c, INK));

  let r = 2;
  for (const day of report.days) {
    const dayRowNum = r;
    const sessions = report.options.includeSessions ? day.sessions : [];
    const firstS = dayRowNum + 1;
    const lastS = dayRowNum + sessions.length;
    const hasSessions = sessions.length > 0;

    const row = ws.getRow(dayRowNum);
    row.getCell("day").value = keyToExcelDate(day.date);
    row.getCell("day").numFmt = DATE;

    const first = day.sessions[0];
    const last = day.sessions[day.sessions.length - 1];
    if (hasSessions) {
      row.getCell("in").value = { formula: `B${firstS}`, result: wallClock(first.startMs) };
      row.getCell("out").value = {
        formula: `IF(C${lastS}="","",C${lastS})`,
        result: last.endMs === null ? "" : wallClock(last.endMs),
      };
      row.getCell("worked").value = { formula: `SUM(D${firstS}:D${lastS})`, result: dur(day.workMs) };
      row.getCell("break").value = {
        formula: `SUM(E${firstS}:E${lastS})`,
        result: dur(sessions.reduce((s, x) => s + (x.breakAfterMs ?? 0), 0)),
      };
    } else {
      if (first) row.getCell("in").value = wallClock(first.startMs);
      if (last?.endMs) row.getCell("out").value = wallClock(last.endMs);
      row.getCell("worked").value = dur(day.workMs);
      row.getCell("break").value = dur(day.breakMs);
    }
    row.getCell("in").numFmt = timeFmt;
    row.getCell("out").numFmt = timeFmt;
    row.getCell("expected").value = dur(day.expectedMs);
    row.getCell("diff").value = {
      formula: `IF(D${dayRowNum}=0,"",ROUND((D${dayRowNum}-F${dayRowNum})*24,2))`,
      result: day.workMs === 0 ? "" : Math.round(((day.workMs - day.expectedMs) / 3600000) * 100) / 100,
    };
    row.getCell("diff").numFmt = HOURS;
    row.getCell("ot").value = dur(day.overtimeMs);
    row.getCell("early").value = dur(day.earlyMs);
    for (const k of ["worked", "break", "expected", "ot", "early"]) row.getCell(k).numFmt = DUR;
    row.getCell("type").value = day.dayType;
    row.getCell("leave").value = day.leaveReason || null;
    row.getCell("notes").value =
      [day.holidayName && `${day.dayType}: ${day.holidayName}`, day.note].filter(Boolean).join("\n") || null;
    row.getCell("kind").value = "Day";

    const offDay = day.dayType !== "Workday" && day.workMs === 0;
    row.font = { bold: true, color: { argb: offDay ? MUTED : INK } };
    row.eachCell({ includeEmpty: true }, (c, col) => {
      if (col > COLUMNS.length) return;
      fill(c, day.leaveReason ? LEAVE_FILL : offDay ? OFF_FILL : DAY_FILL);
      c.border = { top: { style: "thin", color: { argb: RULE } } };
    });
    row.getCell("notes").font = { color: { argb: MUTED } };
    if (day.leaveReason) {
      row.getCell("day").font = { bold: true, color: { argb: LEAVE_INK } };
      row.getCell("leave").font = { color: { argb: LEAVE_INK } };
    }
    row.getCell("notes").alignment = { wrapText: true, vertical: "top" };
    row.getCell("leave").alignment = { wrapText: true, vertical: "top" };
    r++;

    sessions.forEach((s, i) => {
      const sr = ws.getRow(r);
      sr.outlineLevel = 1;
      sr.getCell("day").value = `Session ${i + 1}`;
      sr.getCell("day").alignment = { indent: 1 };
      sr.getCell("in").value = wallClock(s.startMs);
      sr.getCell("in").numFmt = timeFmt;
      if (s.endMs !== null) {
        sr.getCell("out").value = wallClock(s.endMs);
        sr.getCell("out").numFmt = timeFmt;
        sr.getCell("worked").value = { formula: `C${r}-B${r}`, result: dur(s.durationMs) };
      } else {
        // Still running: no punch-out yet, so the duration so far is a value.
        sr.getCell("worked").value = dur(s.durationMs);
        sr.getCell("notes").value = "Running";
      }
      if (s.breakAfterMs !== null) {
        sr.getCell("break").value = { formula: `B${r + 1}-C${r}`, result: dur(s.breakAfterMs) };
      }
      sr.getCell("worked").numFmt = DUR;
      sr.getCell("break").numFmt = DUR;
      if (s.notes) sr.getCell("notes").value = s.notes;
      sr.getCell("notes").alignment = { wrapText: true, vertical: "top" };
      sr.getCell("notes").font = { color: { argb: MUTED } };
      sr.getCell("kind").value = "Session";
      r++;
    });
  }

  const lastDataRow = Math.max(2, r - 1);
  r++; // blank line before the totals

  const totalRow = r;
  const t = report.totals;
  const sumDays = (col: string) => `SUMIFS(${col}2:${col}${lastDataRow},M2:M${lastDataRow},"Day")`;
  const tr = ws.getRow(totalRow);
  tr.getCell("day").value = "Total";
  tr.getCell("worked").value = { formula: sumDays("D"), result: dur(t.workMs) };
  tr.getCell("break").value = { formula: sumDays("E"), result: dur(t.breakMs) };
  tr.getCell("expected").value = { formula: sumDays("F"), result: dur(t.expectedMs) };
  tr.getCell("diff").value = {
    formula: `ROUND((D${totalRow}-F${totalRow})*24,2)`,
    result: Math.round(((t.workMs - t.expectedMs) / 3600000) * 100) / 100,
  };
  tr.getCell("ot").value = { formula: sumDays("H"), result: dur(t.overtimeMs) };
  tr.getCell("early").value = { formula: sumDays("I"), result: dur(t.earlyMs) };
  for (const k of ["worked", "break", "expected", "ot", "early"]) tr.getCell(k).numFmt = '[h]:mm';
  tr.getCell("diff").numFmt = HOURS;
  tr.font = { bold: true, color: { argb: INK } };
  for (let c = 1; c < COLUMNS.length; c++) {
    tr.getCell(c).border = { top: { style: "medium", color: { argb: INK } } };
  }

  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length - 1 } };
  return { lastDataRow, totalRow };
}

function buildSummarySheet(ws: Worksheet, report: WorkReport, lastDataRow: number, totalRow: number) {
  const t = report.totals;
  const n = lastDataRow;
  const R = (col: string) => `Report!$${col}$2:$${col}$${n}`;
  ws.columns = [
    { key: "label", width: 26 },
    { key: "value", width: 18 },
    { key: "help", width: 46 },
  ];

  ws.getCell("A1").value = report.subjectName ? `Work report: ${report.subjectName}` : "Work report";
  ws.getCell("A1").font = { bold: true, size: 16, color: { argb: INK } };
  ws.getCell("A2").value = `${dayLabel(report.from)} to ${dayLabel(report.to)}`;
  ws.getCell("A2").font = { color: { argb: MUTED } };

  // Row of each figure (rows start at 4), so formulas can point at each other.
  const ORDER = ["from", "to", "listed", "worked_days", "leave", "holidays", "worked", "expected", "diff", "breaks", "ot", "early", "avg"];
  const at = (id: string) => `B${4 + ORDER.indexOf(id)}`;

  type Line = [label: string, value: Cell["value"], numFmt?: string, help?: string];
  const rows: Line[] = [
    ["From", keyToExcelDate(report.from), DATE],
    ["To", keyToExcelDate(report.to), DATE],
    [
      "Days listed",
      { formula: `COUNTIF(${R("M")},"Day")`, result: t.daysListed },
      "0",
    ],
    [
      "Days worked",
      { formula: `COUNTIFS(${R("M")},"Day",${R("D")},">0")`, result: t.daysWorked },
      "0",
    ],
    [
      "Leave days",
      { formula: `COUNTIFS(${R("M")},"Day",${R("K")},"<>")`, result: t.leaveDays },
      "0",
    ],
    [
      "Holidays",
      {
        formula: `COUNTIFS(${R("M")},"Day",${R("J")},"Holiday")`,
        result: report.days.filter((d) => d.dayType === "Holiday").length,
      },
      "0",
    ],
    ["Worked", { formula: `Report!D${totalRow}`, result: dur(t.workMs) }, "[h]:mm"],
    ["Expected", { formula: `Report!F${totalRow}`, result: dur(t.expectedMs) }, "[h]:mm"],
    [
      "Difference (hours)",
      { formula: `ROUND((${at("worked")}-${at("expected")})*24,2)`, result: Math.round(((t.workMs - t.expectedMs) / 3600000) * 100) / 100 },
      HOURS,
      "Worked minus expected, exact",
    ],
    ["Breaks", { formula: `Report!E${totalRow}`, result: dur(t.breakMs) }, "[h]:mm"],
    [
      "Overtime",
      { formula: `Report!H${totalRow}`, result: dur(t.overtimeMs) },
      "[h]:mm",
      "Counted from 30 min a day, rounded to the half hour",
    ],
    [
      "Early going",
      { formula: `Report!I${totalRow}`, result: dur(t.earlyMs) },
      "[h]:mm",
      "Counted above 30 min a day, rounded to the half hour",
    ],
    [
      "Average per day worked",
      { formula: `IFERROR(${at("worked")}/${at("worked_days")},0)`, result: t.daysWorked ? dur(t.workMs / t.daysWorked) : 0 },
      "[h]:mm",
    ],
  ];

  rows.forEach(([label, value, numFmt, help], i) => {
    const row = ws.getRow(4 + i);
    row.getCell("label").value = label;
    row.getCell("label").font = { color: { argb: MUTED } };
    row.getCell("value").value = value;
    row.getCell("value").font = { bold: true, color: { argb: INK } };
    row.getCell("value").alignment = { horizontal: "right" };
    if (numFmt) row.getCell("value").numFmt = numFmt;
    if (help) {
      row.getCell("help").value = help;
      row.getCell("help").font = { italic: true, color: { argb: MUTED } };
    }
  });

  const note = ws.getRow(4 + rows.length + 1);
  note.getCell("label").value = "Figures update from the Report sheet. Sessions are grouped under their day: use the 1 / 2 buttons on the left of Report to collapse or expand them.";
  note.getCell("label").font = { italic: true, color: { argb: MUTED } };
}

export async function downloadReportExcel(report: WorkReport): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Work Time Tracker";
  wb.created = new Date(report.generatedAt);
  wb.calcProperties.fullCalcOnLoad = true;

  const summary = wb.addWorksheet("Summary", { properties: { tabColor: { argb: "FFE8854A" } } });
  const sheet = wb.addWorksheet("Report");
  const { lastDataRow, totalRow } = buildReportSheet(sheet, report);
  buildSummarySheet(summary, report, lastDataRow, totalRow);

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    `${reportFileBase(report)}.xlsx`,
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
}
