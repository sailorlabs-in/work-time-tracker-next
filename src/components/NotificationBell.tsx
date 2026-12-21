"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { RiCheckDoubleLine, RiCheckLine, RiNotification3Line } from "@remixicon/react";
import { formatRelative, useMinuteNow } from "@/hooks/useMinuteNow";

interface AppNotification {
  id: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
}

const POLL_MS = 60_000;

/** Best-effort error text from a failed response. */
async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string" && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}

export default function NotificationBell({ isAdmin = false }: { isAdmin?: boolean }) {
  const panelId = useId();
  const titleId = useId();
  const now = useMinuteNow();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) {
        setError(await errorText(res, "Couldn't load notifications."));
        return;
      }
      const data = (await res.json()) as NotificationsResponse;
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
      setUnread(typeof data.unreadCount === "number" ? data.unreadCount : 0);
      setError("");
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      inFlight.current = false;
    }
  }, []);

  // Poll while the tab is visible; refresh when it regains focus.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const first = setTimeout(refreshIfVisible, 0);
    const interval = setInterval(refreshIfVisible, POLL_MS);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [load]);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Escape / click outside close the popover; focus moves into it on open.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close]);

  const markRead = async (ids: string[] | "all") => {
    if (!items) return;
    const prevItems = items;
    const prevUnread = unread;
    const target = new Set(ids === "all" ? items.filter((n) => !n.isRead).map((n) => n.id) : ids);
    setItems(items.map((n) => (target.has(n.id) ? { ...n, isRead: true } : n)));
    setUnread(ids === "all" ? 0 : Math.max(0, unread - items.filter((n) => target.has(n.id) && !n.isRead).length));
    setBusy(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids === "all" ? { all: true } : { ids }),
      });
      if (!res.ok) {
        setItems(prevItems);
        setUnread(prevUnread);
        setError(await errorText(res, "Couldn't mark as read."));
      } else {
        setError("");
      }
    } catch {
      setItems(prevItems);
      setUnread(prevUnread);
      setError("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <div className="notif-bell" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`notif-bell-btn ${open ? "is-open" : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => {
          if (open) close(false);
          else {
            setOpen(true);
            void load();
          }
        }}
      >
        <RiNotification3Line size={19} aria-hidden="true" />
        {unread > 0 && (
          <span className="notif-badge" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="notif-panel"
          onBlur={(e) => {
            // Tabbing out of the popover closes it.
            if (e.relatedTarget && wrapRef.current && !wrapRef.current.contains(e.relatedTarget as Node)) close(false);
          }}
        >
          <div className="notif-panel-header">
            <h2 id={titleId}>Notifications</h2>
            <button
              type="button"
              className="notif-text-btn"
              onClick={() => void markRead("all")}
              disabled={busy || unread === 0}
            >
              <RiCheckDoubleLine size={15} aria-hidden="true" /> Mark all read
            </button>
          </div>

          {error && (
            <p className="notif-error" role="alert">
              {error}
            </p>
          )}

          {items === null && !error && (
            <p className="notif-empty" role="status">
              Loading…
            </p>
          )}
          {items && items.length === 0 && <p className="notif-empty">You&apos;re all caught up.</p>}
          {items && items.length > 0 && (
            <ul className="notif-list">
              {items.map((n) => (
                <li key={n.id} className={`notif-item ${n.isRead ? "" : "is-unread"}`}>
                  <span className="notif-dot" aria-hidden="true" />
                  <div className="notif-body">
                    <p className="notif-message">
                      {!n.isRead && <span className="sr-only">Unread: </span>}
                      {n.message}
                    </p>
                    <time className="notif-time" dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString()}>
                      {formatRelative(n.createdAt, now) || new Date(n.createdAt).toLocaleString()}
                    </time>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      className="notif-read-btn"
                      onClick={() => void markRead([n.id])}
                      disabled={busy}
                      aria-label="Mark as read"
                      title="Mark as read"
                    >
                      <RiCheckLine size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="notif-panel-footer">
            <Link href="/leave" className="notif-footer-link" onClick={() => close(false)}>
              My leave
            </Link>
            {isAdmin && (
              <Link href="/admin?tab=leave" className="notif-footer-link" onClick={() => close(false)}>
                Review leave requests
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
