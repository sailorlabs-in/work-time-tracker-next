"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RiNotification3Line, RiCloseLine } from "@remixicon/react";
import { useSession } from "next-auth/react";
import { vibeClient } from "@/lib/vibe-client";
import { getAppName } from "@/lib/brand";

interface AppNotification {
  id: string;
  title: string;
  message: string;
  /** In-app page the notification points to. */
  url?: string;
}

const TOAST_DURATION_MS = 8000;
let toastSeq = 0;
const nextToastId = () => `${Date.now()}-${++toastSeq}`;

export default function NotificationBanner() {
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const { status } = useSession();
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const removeToast = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, title = "New Notification", url?: string) => {
      const id = nextToastId();
      setToasts((prev) => [...prev.slice(-4), { id, title, message, url }]);
      timers.current.set(
        id,
        setTimeout(() => removeToast(id), TOAST_DURATION_MS),
      );
    },
    [removeToast],
  );

  // Pause auto-dismiss while the pointer is over a toast.
  const pauseToast = (id: string) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
  };
  const resumeToast = (id: string) => {
    timers.current.set(id, setTimeout(() => removeToast(id), TOAST_DURATION_MS / 2));
  };

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => clearTimeout(t));
  }, []);

  useEffect(() => {
    const handleLocalToast = (e: Event) => {
      const customEvent = e as CustomEvent<{ message: string }>;
      pushToast(customEvent.detail?.message || "Action completed successfully!");
    };

    window.addEventListener("show-toast", handleLocalToast);
    return () => {
      window.removeEventListener("show-toast", handleLocalToast);
    };
  }, [pushToast]);

  useEffect(() => {
    if (status !== "authenticated") return;

    // Returns the function that removes the listener
    return vibeClient?.addMessageListener("foreground", (payload) => {
      const url = payload.click_action;
      pushToast(
        payload.body || payload.title,
        payload.body ? payload.title : undefined,
        url && /^\/(?!\/)/.test(url) ? url : undefined,
      );

      // Trigger desktop notifications if permitted, and page is not in view
      if (
        "Notification" in window &&
        Notification.permission === "granted" &&
        document.visibilityState !== "visible"
      ) {
        new Notification(payload.title || `${getAppName()} Alert`, { 
          body: payload.body || payload.title 
        });
      }
    });
  }, [status, pushToast]);

  if (status !== "authenticated") return null;

  return (
    <>
      {/* Stackable toasts (bottom right). The live region stays mounted so
          screen readers announce new toasts. */}
      <div
          role="status"
          aria-live="polite"
          aria-atomic="false"
          style={{
            position: "fixed",
            bottom: "20px",
            right: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            zIndex: 9999,
          }}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="glass-card animate-in"
              onMouseEnter={() => pauseToast(toast.id)}
              onMouseLeave={() => resumeToast(toast.id)}
              style={{
                padding: "16px",
                minWidth: "300px",
                maxWidth: "400px",
                boxShadow: "0 10px 30px rgba(0,0,0,0.2)",
                borderLeft: "4px solid var(--accent-primary)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: "12px",
                  alignItems: "flex-start",
                }}
              >
                <div
                  style={{ color: "var(--accent-primary)", marginTop: "2px" }}
                >
                  <RiNotification3Line size={20} />
                </div>
                <div>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: "0.95rem",
                      marginBottom: "4px",
                    }}
                  >
                    {toast.title}
                  </div>
                  <div
                    style={{
                      fontSize: "0.85rem",
                      color: "var(--text-secondary)",
                      lineHeight: 1.4,
                    }}
                  >
                    {toast.message}
                  </div>
                  {toast.url && (
                    <Link
                      href={toast.url}
                      onClick={() => removeToast(toast.id)}
                      style={{
                        display: "inline-block",
                        marginTop: "6px",
                        fontSize: "0.85rem",
                        fontWeight: 600,
                        color: "var(--accent-primary)",
                      }}
                    >
                      Open
                    </Link>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => removeToast(toast.id)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                  padding: "4px",
                  marginTop: "-4px",
                  marginRight: "-8px",
                }}
              >
                <RiCloseLine size={20} />
              </button>
            </div>
          ))}
      </div>
    </>
  );
}
