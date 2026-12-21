/** Placeholder shown while the FullCalendar chunk loads. */
export default function CalendarSkeleton() {
  return (
    <div className="calendar-skeleton" aria-busy="true" aria-label="Loading calendar">
      <div className="calendar-skeleton-header" />
      <div className="calendar-skeleton-grid">
        {Array.from({ length: 35 }).map((_, i) => (
          <div key={i} className="calendar-skeleton-cell" />
        ))}
      </div>
    </div>
  );
}
