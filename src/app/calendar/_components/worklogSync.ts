"use client";

/** Tell other open tabs (e.g. the dashboard) that the user's work logs changed. */
export function notifyWorklogChanged(): void {
  try {
    const channel = new BroadcastChannel("wtt-sync");
    channel.postMessage({ type: "worklog-changed" });
    channel.close();
  } catch {
    // BroadcastChannel unsupported — other tabs will catch up on their next sync
  }
}

/** Pull a readable error message out of a failed JSON response. */
export async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string" && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}
