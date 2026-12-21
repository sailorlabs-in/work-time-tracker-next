"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RiFileTextLine } from "@remixicon/react";
import * as offlineQueue from "@/lib/offlineQueue";
import { localDateKey } from "@/lib/time";

type SaveStatus = "idle" | "saving" | "saved" | "queued" | "error";

const SAVE_DEBOUNCE_MS = 1000;

const STATUS_TEXT: Record<SaveStatus, string> = {
  idle: "",
  saving: "Saving...",
  saved: "Saved",
  queued: "Saved offline · will sync",
  error: "Couldn't save",
};

/** Today's free-text note, auto-saved (debounced) to /api/notes. */
export default function DailyNoteCard() {
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<SaveStatus>("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<{ date: string; note: string } | null>(null);
  const editedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/notes?date=${localDateKey()}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        // Don't clobber what the user already typed while this was loading.
        if (!cancelled && !editedRef.current && typeof data?.note === "string") setNote(data.note);
      } catch (err) {
        console.error("Failed to fetch today's note:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(async (keepalive = false) => {
    const body = pendingRef.current;
    if (!body) return;
    pendingRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive,
      });
      if (res.ok) {
        setStatus("saved");
      } else if (offlineQueue.isRetryableStatus(res.status)) {
        offlineQueue.enqueue("/api/notes", "POST", body);
        setStatus("queued");
      } else {
        setStatus("error");
      }
    } catch {
      offlineQueue.enqueue("/api/notes", "POST", body);
      setStatus("queued");
    }
  }, []);

  // Don't lose the last keystrokes when navigating away within the debounce.
  useEffect(() => {
    const onPageHide = () => void save(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      void save(true);
    };
  }, [save]);

  const handleChange = (value: string) => {
    editedRef.current = true;
    setNote(value);
    setStatus("saving");
    pendingRef.current = { date: localDateKey(), note: value };
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void save(), SAVE_DEBOUNCE_MS);
  };

  return (
    <div className="notes-card glass-card animate-in">
      <div className="notes-header">
        <span className="notes-header-icon">
          <RiFileTextLine size={20} />
        </span>
        <span className="notes-title" id="daily-note-title">
          Daily Note
        </span>
        <span className={`notes-status notes-status--${status}`} role="status" aria-live="polite">
          {STATUS_TEXT[status]}
        </span>
      </div>
      <div className="notes-body">
        <textarea
          className="notes-textarea"
          aria-labelledby="daily-note-title"
          placeholder="Add notes for today (e.g. took a 2 hr lunch break, worked on task X...)"
          value={note}
          onChange={(e) => handleChange(e.target.value)}
        />
      </div>
    </div>
  );
}
