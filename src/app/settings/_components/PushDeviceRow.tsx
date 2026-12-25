"use client";

import { useCallback, useEffect, useState } from "react";
import {
  PUSH_ENABLED_EVENT,
  enablePush,
  getMutedUntil,
  getPushDeviceStatus,
  pausePush,
  resumePush,
  vibeClient,
  type PushDeviceStatus,
} from "@/lib/vibe-client";

const PAUSE_HOURS = [1, 8, 24];

const STATUS_TEXT: Record<PushDeviceStatus, string> = {
  on: "This browser receives push notifications.",
  off: "Push notifications are not turned on in this browser.",
  blocked: "Notifications are blocked. Allow them for this site in your browser settings, then reload.",
  "needs-install": "On iPhone and iPad, notifications only work after you add the app to your Home Screen.",
  unavailable: "This browser does not support push notifications.",
};

/** Settings row: push status of the current browser, with turn on / pause / resume. */
export default function PushDeviceRow({ email, disabled }: { email: string; disabled: boolean }) {
  // null until read in the browser
  const [status, setStatus] = useState<PushDeviceStatus | null>(null);
  const [mutedUntil, setMutedUntil] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(() => {
    setStatus(getPushDeviceStatus(email));
    setMutedUntil(getMutedUntil());
  }, [email]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    // Registration may finish after this row is shown (ServiceWorkerRegistrar).
    window.addEventListener(PUSH_ENABLED_EVENT, refresh);
    // Permission can change in the browser's site settings, and a pause can end.
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(first);
      window.removeEventListener(PUSH_ENABLED_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      console.error("[push]", err);
      setError(failure);
    } finally {
      refresh();
      setBusy(false);
    }
  };

  if (!status) return null;

  const text =
    status === "on" && mutedUntil
      ? `Paused until ${mutedUntil.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}. Alerts sent before then are skipped.`
      : STATUS_TEXT[status];
  const isOff = disabled || busy;

  return (
    <div className={`settings-row ${disabled ? "disabled-row" : ""}`}>
      <div className="settings-row-info">
        <h3 id="settings-push-device">This Device</h3>
        <p role="status">{text}</p>
        {error && <p className="settings-push-error" role="alert">{error}</p>}
      </div>
      <div className="settings-row-control">
        <div className="settings-push-actions" role="group" aria-labelledby="settings-push-device">
          {status === "off" && (
            <button
              type="button"
              className="btn-secondary"
              disabled={isOff}
              onClick={() => run(() => enablePush(email), "Couldn't turn on notifications. Please try again.")}
            >
              Turn on
            </button>
          )}
          {status === "needs-install" && (
            <button
              type="button"
              className="btn-secondary"
              disabled={isOff}
              onClick={() =>
                vibeClient?.showInstallGuide({
                  theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
                })
              }
            >
              Show me how
            </button>
          )}
          {status === "on" && mutedUntil && (
            <button
              type="button"
              className="btn-secondary"
              disabled={isOff}
              onClick={() => run(resumePush, "Couldn't resume notifications. Please try again.")}
            >
              Resume
            </button>
          )}
          {status === "on" &&
            !mutedUntil &&
            PAUSE_HOURS.map((hours) => (
              <button
                key={hours}
                type="button"
                className="btn-secondary"
                disabled={isOff}
                aria-label={`Pause notifications for ${hours} hour${hours === 1 ? "" : "s"}`}
                onClick={() => run(() => pausePush(hours), "Couldn't pause notifications. Please try again.")}
              >
                Pause {hours} h
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
