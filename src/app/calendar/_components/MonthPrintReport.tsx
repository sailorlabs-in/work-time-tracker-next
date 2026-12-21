"use client";

import { hoursMinutes, type MonthReport } from "./monthReport";

interface Props {
  report: MonthReport;
  subjectName?: string;
}

/**
 * Print-only monthly report (hidden on screen, see `.calendar-print-report`
 * in _calendar.scss). Rendered just before window.print().
 */
export default function MonthPrintReport({ report, subjectName }: Props) {
  const t = report.totals;
  return (
    <section className="calendar-print-report">
      <header className="cpr-header">
        <h1>Work report — {report.title}</h1>
        {subjectName && <p className="cpr-subject">{subjectName}</p>}
        <p className="cpr-generated">Generated {new Date().toLocaleString()}</p>
      </header>

      <div className="cpr-summary">
        <div>
          <strong>{hoursMinutes(t.workMs)}</strong>
          <span>Worked</span>
        </div>
        <div>
          <strong>{hoursMinutes(t.expectedMs)}</strong>
          <span>Expected</span>
        </div>
        <div>
          <strong>{hoursMinutes(t.overtimeMs)}</strong>
          <span>Overtime</span>
        </div>
        <div>
          <strong>{hoursMinutes(t.earlyMs)}</strong>
          <span>Early going</span>
        </div>
        <div>
          <strong>{t.daysWorked}</strong>
          <span>Days worked</span>
        </div>
      </div>

      <h2>Daily totals</h2>
      <table className="cpr-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Day</th>
            <th>Worked</th>
            <th>Break</th>
            <th>Expected</th>
            <th>Overtime</th>
            <th>Early</th>
            <th>Type</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {report.days.map((d) => (
            <tr key={d.date} className={d.dayType !== "Workday" ? "cpr-off" : undefined}>
              <td>{d.date}</td>
              <td>{d.weekday}</td>
              <td>{d.workMs ? hoursMinutes(d.workMs) : "–"}</td>
              <td>{d.breakMs ? hoursMinutes(d.breakMs) : "–"}</td>
              <td>{hoursMinutes(d.expectedMs)}</td>
              <td>{d.overtimeMs ? hoursMinutes(d.overtimeMs) : ""}</td>
              <td>{d.earlyMs ? hoursMinutes(d.earlyMs) : ""}</td>
              <td>{d.holidayName ? `${d.dayType}: ${d.holidayName}` : d.dayType}</td>
              <td>{d.note}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Total</td>
            <td>{hoursMinutes(t.workMs)}</td>
            <td>{hoursMinutes(t.breakMs)}</td>
            <td>{hoursMinutes(t.expectedMs)}</td>
            <td>{hoursMinutes(t.overtimeMs)}</td>
            <td>{hoursMinutes(t.earlyMs)}</td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>

      {report.sessions.length > 0 && (
        <>
          <h2>Sessions</h2>
          <table className="cpr-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Day</th>
                <th>Punch in</th>
                <th>Punch out</th>
                <th>Duration</th>
                <th>Break after</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {report.sessions.map((s, i) => (
                <tr key={`${s.date}-${i}`}>
                  <td>{s.date}</td>
                  <td>{s.weekday}</td>
                  <td>{s.punchIn}</td>
                  <td>{s.punchOut}</td>
                  <td>{hoursMinutes(s.durationMs)}</td>
                  <td>{hoursMinutes(s.breakAfterMs)}</td>
                  <td>{s.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
