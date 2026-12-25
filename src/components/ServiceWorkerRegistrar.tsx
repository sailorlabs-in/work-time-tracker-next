"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import { enablePush, serviceWorkerUrl, vibeClient } from "@/lib/vibe-client";

// Module-level so a remount (or StrictMode's double effect) can't open a second prompt.
let isAsking = false;

/**
 * ServiceWorkerRegistrar
 *
 * Registers /sw.js (the app's only service worker; it also carries the push
 * handlers), keeps the push registration bound to the signed-in user, and asks
 * users who have not decided yet whether they want notifications.
 */
export default function ServiceWorkerRegistrar() {
  const { data: session } = useSession();
  const email = session?.user?.email;
  const wantsNotifications = session?.user?.notificationsEnabled !== false;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker
      .register(serviceWorkerUrl(), { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        // Immediately check for updates on page load
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.error("[SW] Registration failed:", err);
      });
  }, []);

  useEffect(() => {
    if (!email || !vibeClient) return;
    const client = vibeClient;

    (async () => {
      try {
        // Already allowed: point the registration at the CURRENT user.
        if (client.getPermissionState() === "granted") {
          await enablePush(email);
          return;
        }
        if (!wantsNotifications || isAsking) return;

        // Not decided yet: ask in the page first, because a "no" to the
        // browser's own prompt is permanent. "Not now" is remembered for a
        // week. Does nothing if notifications are blocked or unsupported.
        isAsking = true;
        const answer = await client
          .showSoftAsk({
            title: "Get work alerts?",
            message: "We'll tell you when your workday is complete, when a timer was left running, and at the times you set.",
            allowText: "Turn on",
            position: "bottom",
            icon: "/favicon.ico",
            theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
          })
          .finally(() => {
            isAsking = false;
          });
        if (answer === "granted") await enablePush(email);
      } catch (err) {
        console.error("[push] Failed to refresh push registration:", err);
      }
    })();
  }, [email, wantsNotifications]);

  // Renders nothing — purely side-effect
  return null;
}
