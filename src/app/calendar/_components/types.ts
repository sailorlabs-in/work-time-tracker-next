// Shapes shared by the calendar components (as returned by /api/worklog etc.).

export interface WorkLog {
  id: string;
  date: string;
  punchIn: string;
  punchOut: string | null;
  totalHours: number | null;
  breakMinutes: number;
  status: string;
  notes: string | null;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end?: string;
  backgroundColor?: string;
  borderColor?: string;
  textColor?: string;
  extendedProps: {
    log: WorkLog;
    type: "work" | "break";
    isActive?: boolean;
    previousLogId?: string;
    nextLogId?: string;
  };
}

export interface Holiday {
  id: string;
  name: string;
  /** UTC midnight of the holiday's calendar day (ISO string). */
  date: string;
  durationMinutes: number | null;
  /** True when the entry represents an approved leave day. */
  isLeave?: boolean;
  leaveId?: string;
  leaveType?: string;
  dayPart?: string;
}

export interface DayNote {
  id: string;
  userId: string;
  /** UTC midnight of the note's calendar day (ISO string). */
  date: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}
