// PDF version of the work report: a short summary, then one section per day
// (date line + its sessions). jsPDF is loaded only when a PDF is requested.

import type { CellHookData, RowInput } from "jspdf-autotable";
import { localDateKey } from "@/lib/time";
import {
  clock,
  dayDetails,
  dayLabel,
  hoursMinutes,
  reportFileBase,
  shortDate,
  signedHoursMinutes,
  type ReportDay,
  type WorkReport,
} from "./exportReport";

type Rgb = [number, number, number];

const INK: Rgb = [33, 37, 41];
const MUTED: Rgb = [110, 116, 124];
const RULE: Rgb = [222, 226, 230];
const ACCENT: Rgb = [232, 133, 74];
const DAY_FILL: Rgb = [244, 245, 247];
const OFF_FILL: Rgb = [236, 237, 240];
const LEAVE_FILL: Rgb = [253, 234, 234];
const LEAVE_INK: Rgb = [176, 42, 42];
const GAIN: Rgb = [30, 126, 72];
const LOSS: Rgb = [176, 42, 42];

type RowKind = "day" | "session" | "total";
interface RowMeta {
  kind: RowKind;
  day?: ReportDay;
}

function balanceMs(day: Pick<ReportDay, "overtimeMs" | "earlyMs">): number {
  return day.overtimeMs - day.earlyMs;
}

function dayRow(day: ReportDay, report: WorkReport): RowInput {
  const first = day.sessions[0];
  const last = day.sessions[day.sessions.length - 1];
  const fmt = report.timeFormat;
  const worked = day.workMs > 0;
  return [
    dayLabel(day.date),
    first ? clock(first.startMs, fmt) : "",
    last ? (last.endMs === null ? "running" : clock(last.endMs, fmt)) : "",
    worked ? hoursMinutes(day.workMs) : "",
    day.breakMs > 0 ? hoursMinutes(day.breakMs) : "",
    day.expectedMs > 0 ? hoursMinutes(day.expectedMs) : "",
    worked ? signedHoursMinutes(balanceMs(day)) : "",
    dayDetails(day),
  ];
}

export async function downloadReportPdf(report: WorkReport): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const t = report.totals;

  // ── Heading ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...INK);
  doc.text(report.subjectName ? `Work report: ${report.subjectName}` : "Work report", margin, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(`${dayLabel(report.from)} to ${dayLabel(report.to)}`, margin, 26);
  doc.setFontSize(8);
  doc.text(
    `Generated ${shortDate(localDateKey(report.generatedAt))} at ${clock(report.generatedAt, report.timeFormat)}`,
    pageW - margin,
    20,
    { align: "right" },
  );

  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.8);
  doc.line(margin, 30, margin + 18, 30);

  // ── Summary ──
  const net = t.overtimeMs - t.earlyMs;
  const summary: [string, string][] = [
    ["Worked", hoursMinutes(t.workMs)],
    ["Expected", hoursMinutes(t.expectedMs)],
    ["Overtime", hoursMinutes(t.overtimeMs)],
    ["Early going", hoursMinutes(t.earlyMs)],
    ["Breaks", hoursMinutes(t.breakMs)],
    ["Days worked", String(t.daysWorked)],
    ...(report.options.includeLeave ? ([["Leave days", String(t.leaveDays)]] as [string, string][]) : []),
  ];
  const colW = (pageW - margin * 2) / summary.length;
  summary.forEach(([label, value], i) => {
    const x = margin + i * colW;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(value, x, 40);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label, x, 45);
  });

  // ── Day sections ──
  const meta: RowMeta[] = [];
  const body: RowInput[] = [];
  const fmt = report.timeFormat;

  for (const day of report.days) {
    body.push(dayRow(day, report));
    meta.push({ kind: "day", day });
    if (!report.options.includeSessions) continue;
    day.sessions.forEach((s, i) => {
      body.push([
        `Session ${i + 1}`,
        clock(s.startMs, fmt),
        s.endMs === null ? "running" : clock(s.endMs, fmt),
        hoursMinutes(s.durationMs),
        s.breakAfterMs !== null ? hoursMinutes(s.breakAfterMs) : "",
        "",
        "",
        s.notes,
      ]);
      meta.push({ kind: "session", day });
    });
  }

  body.push([
    `Total, ${t.daysListed} ${t.daysListed === 1 ? "day" : "days"}`,
    "",
    "",
    hoursMinutes(t.workMs),
    hoursMinutes(t.breakMs),
    hoursMinutes(t.expectedMs),
    signedHoursMinutes(net),
    "+/- is overtime minus early going, as on the calendar",
  ]);
  meta.push({ kind: "total" });

  autoTable(doc, {
    startY: 52,
    margin: { left: margin, right: margin, top: 16, bottom: 16 },
    head: [["Day", "In", "Out", "Worked", "Break", "Expected", "+/-", "Details"]],
    body,
    theme: "plain",
    styles: {
      font: "helvetica",
      fontSize: 8,
      textColor: INK,
      cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 },
      lineColor: RULE,
      valign: "top",
      overflow: "linebreak",
    },
    headStyles: { fillColor: INK, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 27 },
      1: { cellWidth: 17 },
      2: { cellWidth: 17 },
      3: { cellWidth: 15, halign: "right" },
      4: { cellWidth: 13, halign: "right" },
      5: { cellWidth: 18, halign: "right" },
      6: { cellWidth: 14, halign: "right" },
      7: { cellWidth: "auto" },
    },
    didParseCell: (data: CellHookData) => {
      if (data.section !== "body") return;
      const m = meta[data.row.index];
      if (!m) return;
      const s = data.cell.styles;
      if (m.kind === "day" && m.day) {
        const d = m.day;
        s.fontStyle = data.column.index === 7 ? "normal" : "bold";
        s.fillColor = d.leaveReason ? LEAVE_FILL : d.dayType === "Workday" || d.workMs > 0 ? DAY_FILL : OFF_FILL;
        s.lineWidth = { top: 0.2, bottom: 0, left: 0, right: 0 };
        if (d.leaveReason && (data.column.index === 0 || data.column.index === 7)) s.textColor = LEAVE_INK;
        else if (d.dayType !== "Workday" && d.workMs === 0) s.textColor = MUTED;
        if (data.column.index === 6) {
          const b = balanceMs(d);
          if (b > 0) s.textColor = GAIN;
          else if (b < 0) s.textColor = LOSS;
        }
      } else if (m.kind === "session") {
        s.textColor = data.column.index === 7 ? MUTED : INK;
        s.fontSize = 7.5;
        if (data.column.index === 0) s.cellPadding = { top: 1.2, bottom: 1.2, left: 6, right: 2 };
        else s.cellPadding = { top: 1.2, bottom: 1.2, left: 2, right: 2 };
      } else {
        s.fontStyle = "bold";
        s.lineWidth = { top: 0.6, bottom: 0, left: 0, right: 0 };
        s.lineColor = INK;
        if (data.column.index === 6) s.textColor = net > 0 ? GAIN : net < 0 ? LOSS : INK;
        if (data.column.index === 7) {
          s.fontStyle = "normal";
          s.textColor = MUTED;
        }
      }
    },
  });

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`${shortDate(report.from)} to ${shortDate(report.to)}`, margin, pageH - 8);
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 8, { align: "right" });
  }

  doc.save(`${reportFileBase(report)}.pdf`);
}
