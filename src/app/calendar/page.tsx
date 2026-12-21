import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getWorkLogs, getUserProfile, getHolidays, getDayNotes, getEffectiveWeekendPolicy } from "@/lib/api-services";
import { getLeavesInRange } from "@/lib/leaveApi";
import { addDaysToKey, dateKeyInTz, safeTimeZone } from "@/lib/time";
import CalendarClient from "./_components/CalendarClient";

// The month grid shows up to 6 days of the neighbouring months.
const GRID_PADDING_DAYS = 6;

/** Inclusive day-key range covering the current month's grid, in `tz`. */
function visibleMonthRange(tz: string): { start: string; end: string } {
  const today = dateKeyInTz(Date.now(), tz);
  const [y, m] = today.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthKey = `${y}-${String(m).padStart(2, "0")}`;
  return {
    start: addDaysToKey(`${monthKey}-01`, -GRID_PADDING_DAYS),
    end: addDaysToKey(`${monthKey}-${String(daysInMonth).padStart(2, "0")}`, GRID_PADDING_DAYS),
  };
}

export default async function CalendarPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const userId = session.user.id;

  // Graceful SSR degradation: if server/DB is unreachable, return empty arrays.
  // CalendarClient will load from wtt_calendar_cache (localStorage) when offline.
  let events: Awaited<ReturnType<typeof getWorkLogs>> = [];
  let userProfile: Awaited<ReturnType<typeof getUserProfile>> = null;
  let holidays: Awaited<ReturnType<typeof getHolidays>> = [];
  let notes: Awaited<ReturnType<typeof getDayNotes>> = [];
  let leaves: Awaited<ReturnType<typeof getLeavesInRange>> = [];
  let weekendPolicy = undefined;
  let range: { start: string; end: string } | undefined;

  try {
    userProfile = await getUserProfile(userId);
    range = visibleMonthRange(safeTimeZone(userProfile?.timezone));
    // Stored dates are UTC midnight of their calendar day.
    const startDate = `${range.start}T00:00:00.000Z`;
    const endDate = `${range.end}T23:59:59.999Z`;

    [events, holidays, notes, weekendPolicy, leaves] = await Promise.all([
      getWorkLogs(userId, startDate, endDate),
      getHolidays(userId, startDate, endDate),
      getDayNotes(userId, startDate, endDate),
      getEffectiveWeekendPolicy(userId),
      getLeavesInRange(userId, range.start, range.end),
    ]);
  } catch {
    // Server unreachable — CalendarClient will fall back to cached data
    range = undefined;
  }

  const workDurationMs = userProfile
    ? userProfile.workHours * 3600000 + userProfile.workMinutes * 60000
    : 8 * 3600000;

  return (
    <CalendarClient
      initialEvents={events}
      initialHolidays={holidays}
      initialNotes={notes}
      initialLeaves={leaves}
      initialRange={range}
      timeFormat={userProfile?.timeFormat || "12h"}
      workDurationMs={workDurationMs}
      initialWeekendPolicy={weekendPolicy}
    />
  );
}
