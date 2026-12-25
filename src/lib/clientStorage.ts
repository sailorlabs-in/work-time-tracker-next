"use client";

// Every localStorage key that holds data belonging to the signed-in user.
// Cleared on sign-out so the next person on the same browser never inherits
// another user's timer, offline queue, calendar cache or push registration.
// (The theme preference "wtt-theme" is intentionally kept.)
export const USER_SCOPED_STORAGE_KEYS = [
  "wtt_state_next",
  "wtt_offline_queue",
  "wtt_calendar_cache",
  "wtt_salary_base_encrypted",
  "wtt_vapid_key",
  "wtt_user_email",
  "wtt_push_muted_until",
] as const;

export function clearUserLocalData(): void {
  try {
    for (const key of USER_SCOPED_STORAGE_KEYS) localStorage.removeItem(key);
  } catch {
    // storage unavailable (private mode etc.) — nothing to clear
  }
  try {
    const channel = new BroadcastChannel("wtt-sync");
    channel.postMessage({ type: "signed-out" });
    channel.close();
  } catch {
    // BroadcastChannel unsupported
  }
  // Cached pages contain the previous user's server-rendered data.
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_PAGE_CACHE" });
  } catch {
    // no service worker
  }
}
