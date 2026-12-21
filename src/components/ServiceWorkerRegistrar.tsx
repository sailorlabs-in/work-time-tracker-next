"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { vibeClient, getStoredUserEmail } from "@/lib/vibe-client";

/**
 * ServiceWorkerRegistrar
 *
 * Registers /sw.js (the app's only service worker; it also carries the push
 * handlers) and keeps the push registration bound to the signed-in user.
 */
export default function ServiceWorkerRegistrar() {
  const { data: session } = useSession();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        // Immediately check for updates on page load
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.error("[SW] Registration failed:", err);
      });
  }, []);

  // Keep the push registration pointed at the CURRENT user. If this browser
  // was previously registered for someone else, move it over to this user.
  useEffect(() => {
    const currentEmail = session?.user?.email;
    if (!currentEmail || !vibeClient) return;
    const client = vibeClient;
    const storedEmail = getStoredUserEmail();

    (async () => {
      try {
        if (storedEmail && storedEmail !== currentEmail) {
          await client.unregisterDevice(storedEmail).catch(() => {});
        }
        // Only (re-)register if the user already opted in on this browser,
        // or the browser permission was granted earlier.
        const permitted =
          typeof Notification !== "undefined" && Notification.permission === "granted";
        if (storedEmail || permitted) {
          await client.registerDevice({ externalUserId: currentEmail });
        }
      } catch (err) {
        console.error("[push] Failed to refresh push registration:", err);
      }
    })();
  }, [session?.user?.email]);

  // Renders nothing — purely side-effect
  return null;
}
