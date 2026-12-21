"use client";

// Everything that pulls in FullCalendar lives in this module, so the whole
// library (core + plugins) is code-split and only loaded on the client when a
// calendar is actually rendered. Import it via next/dynamic (see CalendarClient).

import { useEffect, useRef } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { CalendarOptions } from "@fullcalendar/core";

const MOBILE_BREAKPOINT = 640;
const PLUGINS = [dayGridPlugin, interactionPlugin];

export type FullCalendarViewProps = Omit<CalendarOptions, "plugins" | "initialView">;

/** Month grid on desktop, week strip on phones. */
export default function FullCalendarView(props: FullCalendarViewProps) {
  const calendarRef = useRef<FullCalendar>(null);

  useEffect(() => {
    const syncView = () => {
      const api = calendarRef.current?.getApi();
      if (!api) return;
      const wanted = window.innerWidth < MOBILE_BREAKPOINT ? "dayGridWeek" : "dayGridMonth";
      if (api.view.type !== wanted) api.changeView(wanted);
    };
    syncView();
    window.addEventListener("resize", syncView);
    return () => window.removeEventListener("resize", syncView);
  }, []);

  return (
    <FullCalendar
      ref={calendarRef}
      plugins={PLUGINS}
      initialView={
        typeof window !== "undefined" && window.innerWidth < MOBILE_BREAKPOINT ? "dayGridWeek" : "dayGridMonth"
      }
      {...props}
    />
  );
}
