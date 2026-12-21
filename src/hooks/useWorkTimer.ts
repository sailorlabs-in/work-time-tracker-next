"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import * as offlineQueue from "@/lib/offlineQueue";
import { localDateKey, MS_PER_HOUR, MS_PER_MINUTE } from "@/lib/time";
import type { TimerStatus, TimerLog, CustomNotification, TimerState } from "@/types/timer";
import {
  DEFAULT_TIMER_STATE,
  LOG_IN,
  LOG_OUT,
  LOG_START,
  applyBreak,
  applySessionDelete,
  applySessionEdit,
  deriveStateFromLogs,
  getStaleInfo,
  mergeNotificationFlags,
  rebuildFromLogs,
  reconcile,
  sanitizeTimerState,
  validateNewBreak,
  validateSessionEdit,
  validateStaleEnd,
  type ActionResult,
} from "@/hooks/timerLogic";
import { serverNow, useTodayKey } from "@/hooks/useNow";

export type { TimerStatus, TimerLog, CustomNotification, TimerState };
export { buildSessionRows, computeTotals } from "@/hooks/timerLogic";
export type { SessionRow, StaleTimerInfo, ActionResult, TimerTotals } from "@/hooks/timerLogic";

const STORAGE_KEY = "wtt_state_next";
const CHANNEL_NAME = "wtt-sync";
const HANDSHAKE_INTERVAL_MS = 30_000;
const HANDSHAKE_DEBOUNCE_MS = 250;
const PUNCH_DEBOUNCE_MS = 1500;

type NotificationType = CustomNotification["type"];

type ChannelMessage =
  | { type: "state"; state: TimerState; lastUpdated: number; userId: string | null }
  | { type: "signed-out" }
  | { type: "worklog-changed" };

// ── Local persistence (owner-tagged) ────────────────────────────────────────

function readLocalState(userId: string | null): TimerState | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ownerId?: string } | null;
    if (!parsed || parsed.ownerId !== userId) {
      // Another user's (or an untagged legacy) state — never adopt it.
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return sanitizeTimerState(parsed);
  } catch {
    return null;
  }
}

function writeLocalState(state: TimerState, userId: string | null) {
  if (!userId) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, ownerId: userId }));
  } catch {
    // storage full / unavailable
  }
}

// ── Network helpers ─────────────────────────────────────────────────────────

interface SendResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
  queued: boolean;
}

async function sendJson(
  url: string,
  method: string,
  body?: object,
  { queueOnFailure = true, keepalive = false }: { queueOnFailure?: boolean; keepalive?: boolean } = {},
): Promise<SendResult> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      keepalive,
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok) return { ok: true, status: res.status, data, queued: false };
    if (queueOnFailure && offlineQueue.isRetryableStatus(res.status)) {
      offlineQueue.enqueue(url, method, body);
      return { ok: false, status: res.status, data, queued: true };
    }
    return { ok: false, status: res.status, data, queued: false };
  } catch {
    if (queueOnFailure) offlineQueue.enqueue(url, method, body);
    return { ok: false, status: 0, data: null, queued: queueOnFailure };
  }
}

function sendPunch(type: "punch-in" | "punch-out", timeMs: number) {
  // The server derives the day (user timezone) and the duration itself;
  // `date` is advisory only.
  return sendJson("/api/worklog", "POST", {
    type,
    time: new Date(timeMs).toISOString(),
    date: localDateKey(timeMs),
  });
}

function syncTodayLogs(logs: TimerLog[], keepalive = false) {
  return sendJson("/api/worklog/today/sync", "POST", { logs }, { keepalive });
}

async function fetchServerState(): Promise<{ ok: boolean; status: number; state: TimerState | null }> {
  try {
    const res = await fetch("/api/timer-sync", { cache: "no-store" });
    if (!res.ok) return { ok: false, status: res.status, state: null };
    return { ok: true, status: res.status, state: sanitizeTimerState(await res.json()) };
  } catch {
    return { ok: false, status: 0, state: null };
  }
}

const isTimerQueueItem = (i: offlineQueue.OfflineQueueItem) =>
  i.url.includes("/api/worklog") || i.url.includes("/api/timer-sync");

// ── Hook ─────────────────────────────────────────────────────────────────────

export interface UseWorkTimerOptions {
  /** State rendered on the server (SSR). Used for the first render. */
  initialState?: TimerState | null;
  /** Signed-in user; scopes localStorage, the offline queue and tab sync. */
  userId?: string | null;
  /** Re-measures the server clock offset (from useServerTime). */
  resyncServerTime?: (force?: boolean) => Promise<void>;
}

export function useWorkTimer({ initialState = null, userId = null, resyncServerTime }: UseWorkTimerOptions = {}) {
  const [state, setState] = useState<TimerState>(() => sanitizeTimerState(initialState) ?? DEFAULT_TIMER_STATE);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<number | null>(null);
  const [isPunching, setIsPunching] = useState(false);
  const todayKey = useTodayKey();

  // stateRef is the source of truth for actions; it is updated synchronously
  // in commit() so back-to-back actions always see the latest state.
  const stateRef = useRef(state);
  const userIdRef = useRef(userId);
  const resyncRef = useRef(resyncServerTime);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const punchBusyRef = useRef(false);
  const lastPunchAtRef = useRef(0);
  const handshakeRunRef = useRef<Promise<void> | null>(null);
  const handshakeAgainRef = useRef(false);
  const handshakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    userIdRef.current = userId;
    resyncRef.current = resyncServerTime;
    offlineQueue.setQueueUser(userId);
  }, [userId, resyncServerTime]);

  const commit = useCallback((next: TimerState, { broadcast = true }: { broadcast?: boolean } = {}) => {
    stateRef.current = next;
    setState(next);
    writeLocalState(next, userIdRef.current);
    if (broadcast) {
      const msg: ChannelMessage = {
        type: "state",
        state: next,
        lastUpdated: next.lastUpdated ?? 0,
        userId: userIdRef.current,
      };
      try {
        channelRef.current?.postMessage(msg);
      } catch {
        // channel closed
      }
    }
  }, []);

  /** Adopt `incoming` if it is newer; otherwise only merge its notification flags. */
  const adoptIfNewer = useCallback(
    (incoming: TimerState, opts?: { broadcast?: boolean }) => {
      const current = stateRef.current;
      if ((incoming.lastUpdated ?? 0) > (current.lastUpdated ?? 0)) {
        commit(mergeNotificationFlags(incoming, current), opts);
        return true;
      }
      const merged = mergeNotificationFlags(current, incoming);
      if (merged !== current) commit(merged, opts);
      return false;
    },
    [commit],
  );

  const notifyWorklogChanged = useCallback(() => {
    try {
      channelRef.current?.postMessage({ type: "worklog-changed" } satisfies ChannelMessage);
    } catch {
      // channel closed
    }
  }, []);

  /** Push a state snapshot to the server; adopt the server's if it is newer. */
  const pushState = useCallback(
    async (next: TimerState, { keepalive = false }: { keepalive?: boolean } = {}) => {
      const res = await sendJson("/api/timer-sync", "POST", next, { keepalive });
      if (res.ok) {
        setLastSynced(serverNow());
        if (res.data?.conflict) {
          const serverState = sanitizeTimerState(res.data.serverState);
          if (serverState) adoptIfNewer(serverState);
          return "conflict" as const;
        }
        // The server may merge fired-notification flags and bump lastUpdated;
        // adopt its resolved state when it is newer than ours.
        const resolved = sanitizeTimerState(res.data?.timerState);
        if (resolved) adoptIfNewer(resolved);
        return "pushed" as const;
      }
      return res.queued ? ("queued" as const) : ("failed" as const);
    },
    [adoptIfNewer],
  );

  // ── Handshake (single-flight, debounced) ──────────────────────────────────

  const handshakeOnce = useCallback(
    async (manual: boolean) => {
      setIsSyncing(true);
      if (manual) setSyncStatusText("Syncing...");
      try {
        await resyncRef.current?.(manual).catch(() => {});
        const server = await fetchServerState();
        if (!server.ok) {
          setSyncStatusText(
            server.status === 401
              ? "Session expired · sign in again to sync"
              : "Offline · changes are kept on this device",
          );
          return;
        }
        const local = stateRef.current;
        const decision = reconcile(local, server.state);
        if (decision.kind === "adopt") {
          commit(decision.state);
          setSyncStatusText("Synced (server state adopted)");
        } else if (decision.kind === "push") {
          if (decision.state !== local) commit(decision.state);
          const r = await pushState(decision.state);
          setSyncStatusText(
            r === "conflict" ? "Synced (resolved with server)" : r === "pushed" ? "Synced (local pushed)" : "Sync pending",
          );
        } else {
          if (decision.state !== local) commit(decision.state);
          setSyncStatusText("In sync");
        }
        setLastSynced(serverNow());
      } catch (err) {
        console.error("Handshake sync error:", err);
        setSyncStatusText("Sync error");
      } finally {
        setIsSyncing(false);
      }
    },
    [commit, pushState],
  );

  const syncHandshake = useCallback(
    (manual = false): Promise<void> => {
      if (handshakeRunRef.current) {
        // Something changed while a handshake was running — run once more after it.
        handshakeAgainRef.current = true;
        return handshakeRunRef.current;
      }
      const run = (async () => {
        try {
          let first = true;
          do {
            handshakeAgainRef.current = false;
            await handshakeOnce(first && manual);
            first = false;
          } while (handshakeAgainRef.current);
        } finally {
          handshakeRunRef.current = null;
        }
      })();
      handshakeRunRef.current = run;
      return run;
    },
    [handshakeOnce],
  );

  /** Coalesces focus + visibilitychange + broadcast triggers into one handshake. */
  const requestHandshake = useCallback(() => {
    if (handshakeTimerRef.current) clearTimeout(handshakeTimerRef.current);
    handshakeTimerRef.current = setTimeout(() => {
      handshakeTimerRef.current = null;
      void syncHandshake(false);
    }, HANDSHAKE_DEBOUNCE_MS);
  }, [syncHandshake]);

  useEffect(
    () => () => {
      if (handshakeTimerRef.current) clearTimeout(handshakeTimerRef.current);
    },
    [],
  );

  // ── Initial load: SSR state vs localStorage vs server ─────────────────────

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let server = sanitizeTimerState(initialState);
      if (!server) {
        // SSR had nothing (no row, or DB unreachable) — ask once more.
        const r = await fetchServerState();
        server = r.state;
      } else {
        await Promise.resolve();
      }
      if (cancelled) return;

      const local = readLocalState(userId);
      if (local) {
        const decision = reconcile(local, server);
        commit(decision.state, { broadcast: false });
        if (decision.kind === "push") void pushState(decision.state);
      } else if (server) {
        commit(mergeNotificationFlags(server, stateRef.current), { broadcast: false });
      }
      setIsLoaded(true);
      setLastSynced(serverNow());
    })();
    return () => {
      cancelled = true;
    };
  }, [initialState, userId, commit, pushState]);

  // ── Offline queue, focus/visibility/online, periodic handshake ────────────

  useEffect(() => {
    const offResync = offlineQueue.onResyncNeeded(requestHandshake);
    if (navigator.onLine) void offlineQueue.flush();

    const onVisibleOrFocus = () => {
      if (document.visibilityState === "visible") requestHandshake();
    };
    const onOnline = () => {
      void offlineQueue.flush().finally(requestHandshake);
    };

    window.addEventListener("focus", onVisibleOrFocus);
    document.addEventListener("visibilitychange", onVisibleOrFocus);
    window.addEventListener("online", onOnline);
    return () => {
      offResync();
      window.removeEventListener("focus", onVisibleOrFocus);
      document.removeEventListener("visibilitychange", onVisibleOrFocus);
      window.removeEventListener("online", onOnline);
    };
  }, [requestHandshake]);

  useEffect(() => {
    if (!state.isActive) return;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void syncHandshake(false);
    }, HANDSHAKE_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [state.isActive, syncHandshake]);

  // ── Multi-tab sync ────────────────────────────────────────────────────────

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;
    channel.onmessage = (e: MessageEvent<ChannelMessage>) => {
      const msg = e.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "state") {
        if (!msg.userId || msg.userId !== userIdRef.current) return;
        const incoming = sanitizeTimerState(msg.state);
        if (incoming) adoptIfNewer(incoming, { broadcast: false });
      } else if (msg.type === "signed-out") {
        // Storage was already wiped by the tab that signed out; stop writing.
        userIdRef.current = null;
        offlineQueue.setQueueUser(null);
        stateRef.current = DEFAULT_TIMER_STATE;
        setState(DEFAULT_TIMER_STATE);
      } else if (msg.type === "worklog-changed") {
        requestHandshake();
      }
    };
    return () => {
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [adoptIfNewer, requestHandshake]);

  // ── Stale timer (left running past midnight) ──────────────────────────────

  const staleTimer = useMemo(() => getStaleInfo(state, todayKey), [state, todayKey]);

  // ── Punch guard ───────────────────────────────────────────────────────────

  const checkPunchGuard = useCallback((): ActionResult | null => {
    if (punchBusyRef.current) return { success: false, error: "A punch is already being processed.", ignored: true };
    if (Date.now() - lastPunchAtRef.current < PUNCH_DEBOUNCE_MS) {
      return { success: false, error: "Please wait a moment before punching again.", ignored: true };
    }
    return null;
  }, []);

  const runPunch = useCallback((effects: () => Promise<unknown>) => {
    punchBusyRef.current = true;
    lastPunchAtRef.current = Date.now();
    setIsPunching(true);
    void effects()
      .catch((err) => console.error("Punch sync failed:", err))
      .finally(() => {
        punchBusyRef.current = false;
        setIsPunching(false);
      });
  }, []);

  // ── Actions ───────────────────────────────────────────────────────────────

  const startDay = useCallback(
    (workHours: number, workMinutes: number, breakMinutes: number, entryTimeStr: string): ActionResult => {
      const guard = checkPunchGuard();
      if (guard) return guard;

      const now = serverNow();
      const [h, m] = entryTimeStr.split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) return { success: false, error: "Pick a valid start time." };
      const nowDate = new Date(now);
      const entryDate = new Date(now);
      entryDate.setHours(h, m, 0, 0);
      const entryMs = h === nowDate.getHours() && m === nowDate.getMinutes() ? now : entryDate.getTime();
      if (entryMs > now) return { success: false, error: "Start time cannot be in the future." };

      const prev = stateRef.current;
      if (prev.isActive) return { success: false, error: "The timer is already running." };
      const totalWorkMs = (workHours + workMinutes / 60) * MS_PER_HOUR;
      const hasPriorSessionToday = Boolean(
        prev.startTime && localDateKey(prev.startTime) === localDateKey(now) && prev.logs.length > 0,
      );

      let next: TimerState;
      let punchInMs: number;
      if (hasPriorSessionToday) {
        const t = rebuildFromLogs(prev.logs);
        const lastLog = t.lastLogTime ?? prev.lastStatusChange ?? prev.startTime ?? entryMs;
        if (entryMs < lastLog) return { success: false, error: "Resume time must be at or after your last stop time." };
        punchInMs = Math.max(entryMs, lastLog + 1000);
        next = deriveStateFromLogs(
          {
            ...prev,
            isActive: true,
            targetWorkMs: prev.targetWorkMs || totalWorkMs,
            targetBreakMs: prev.targetBreakMs || breakMinutes * MS_PER_MINUTE,
          },
          [{ type: LOG_IN, time: punchInMs }, ...prev.logs],
          now,
        );
      } else {
        punchInMs = entryMs;
        next = {
          ...DEFAULT_TIMER_STATE,
          isActive: true,
          startTime: entryMs,
          targetWorkMs: totalWorkMs,
          targetBreakMs: breakMinutes * MS_PER_MINUTE,
          lastStatusChange: entryMs,
          status: "working",
          logs: [{ type: LOG_START, time: entryMs }],
          lastUpdated: now,
          customNotifications: [],
        };
      }

      commit(next);
      runPunch(async () => {
        const r = await sendPunch("punch-in", punchInMs);
        if (r.status === 409) requestHandshake();
        await pushState(next);
      });
      return { success: true };
    },
    [checkPunchGuard, commit, pushState, requestHandshake, runPunch],
  );

  const punchToggle = useCallback(
    (manualTimeMs?: number): ActionResult => {
      const guard = checkPunchGuard();
      if (guard) return guard;

      const now = serverNow();
      const punchTime = manualTimeMs ?? now;
      if (punchTime > now) return { success: false, error: "Cannot punch in the future." };

      const prev = stateRef.current;
      if (!prev.isActive || (prev.status !== "working" && prev.status !== "break")) {
        return { success: false, error: "The timer is not running." };
      }
      if (getStaleInfo(prev, localDateKey(now))) {
        return { success: false, error: "Close the timer left running on a previous day first." };
      }
      if (prev.lastStatusChange && punchTime <= prev.lastStatusChange) {
        return { success: false, error: "New punch time must be after the last action." };
      }

      const goingOut = prev.status === "working";
      const next = deriveStateFromLogs(
        prev,
        [{ type: goingOut ? LOG_OUT : LOG_IN, time: punchTime }, ...prev.logs],
        now,
      );

      commit(next);
      runPunch(async () => {
        const r = goingOut
          ? await sendPunch("punch-out", punchTime)
          : await sendPunch("punch-in", punchTime);
        if (r.status === 409) requestHandshake();
        await pushState(next);
      });
      return { success: true };
    },
    [checkPunchGuard, commit, pushState, requestHandshake, runPunch],
  );

  const endDay = useCallback((): ActionResult => {
    const guard = checkPunchGuard();
    if (guard) return guard;
    const prev = stateRef.current;
    if (!prev.isActive) return { success: false, error: "The timer is not running." };
    const now = serverNow();

    const wasWorking = prev.status === "working";
    const logs = wasWorking ? [{ type: LOG_OUT, time: now }, ...prev.logs] : prev.logs;
    const derived = deriveStateFromLogs(prev, logs, now);
    const trailingBreak = prev.status === "break" && prev.lastStatusChange ? now - prev.lastStatusChange : 0;
    const next: TimerState = {
      ...derived,
      isActive: false,
      status: "idle",
      accumulatedBreakMs: derived.accumulatedBreakMs + trailingBreak,
      lastStatusChange: now,
    };

    commit(next);
    runPunch(async () => {
      if (wasWorking) await sendPunch("punch-out", now);
      await pushState(next);
    });
    return { success: true };
  }, [checkPunchGuard, commit, pushState, runPunch]);

  const clearToday = useCallback(async (): Promise<ActionResult> => {
    // Queued punches for today would otherwise re-create the cleared logs.
    offlineQueue.clearQueue(isTimerQueueItem);
    commit({ ...DEFAULT_TIMER_STATE, lastUpdated: serverNow() });

    const r = await sendJson("/api/worklog/today", "DELETE");
    if (r.ok) {
      notifyWorklogChanged();
      return { success: true };
    }
    if (r.queued) return { success: true }; // replayed when back online (same day only)
    return { success: false, error: (r.data?.error as string) || "Failed to clear today's data on server." };
  }, [commit, notifyWorklogChanged]);

  /** Shared tail of every log edit: commit, then sync logs + state once. */
  const commitLogEdit = useCallback(
    (next: TimerState, { keepalive = false }: { keepalive?: boolean } = {}) => {
      commit(next);
      void (async () => {
        const r = await syncTodayLogs(next.logs, keepalive);
        await pushState(next, { keepalive });
        if (r.ok) notifyWorklogChanged();
      })();
    },
    [commit, pushState, notifyWorklogChanged],
  );

  const addHistoricalBreak = useCallback(
    (punchOutMs: number, punchInMs: number): ActionResult => {
      const prev = stateRef.current;
      const now = serverNow();
      const error = validateNewBreak(prev.logs, prev.status, punchOutMs, punchInMs, now);
      if (error) return { success: false, error };
      commitLogEdit(deriveStateFromLogs(prev, applyBreak(prev.logs, punchOutMs, punchInMs), now));
      return { success: true };
    },
    [commitLogEdit],
  );

  const updateSession = useCallback(
    (rowPunchIn: number, newPunchIn: number, newPunchOut: number | null): ActionResult => {
      const prev = stateRef.current;
      const now = serverNow();
      const error = validateSessionEdit(prev.logs, prev.status, rowPunchIn, newPunchIn, newPunchOut, now);
      if (error) return { success: false, error };
      const logs = applySessionEdit(prev.logs, prev.status, rowPunchIn, newPunchIn, newPunchOut);
      if (!logs) return { success: false, error: "That session no longer exists." };
      commitLogEdit(deriveStateFromLogs(prev, logs, now));
      return { success: true };
    },
    [commitLogEdit],
  );

  /**
   * Delete the session that started at `rowPunchIn`. Deleting the ongoing
   * session moves the timer to "break" (or back to idle if it was the only one).
   * Pass keepalive when committing during page unload.
   */
  const deleteSession = useCallback(
    (rowPunchIn: number, { keepalive = false }: { keepalive?: boolean } = {}): ActionResult => {
      const prev = stateRef.current;
      const logs = applySessionDelete(prev.logs, prev.status, rowPunchIn);
      if (!logs) return { success: false, error: "That session no longer exists." };
      commitLogEdit(deriveStateFromLogs(prev, logs, serverNow()), { keepalive });
      return { success: true };
    },
    [commitLogEdit],
  );

  const terminatePreviousTimer = useCallback(
    async (endTimeMs: number): Promise<ActionResult> => {
      const now = serverNow();
      const info = getStaleInfo(stateRef.current, localDateKey(now));
      if (info) {
        const error = validateStaleEnd(info, endTimeMs, now);
        if (error) return { success: false, error };
      }

      // Make sure queued punches of that day reach the server first.
      await offlineQueue.flush().catch(() => undefined);

      const r = await sendJson(
        "/api/worklog/terminate-previous",
        "POST",
        { endTime: new Date(endTimeMs).toISOString() },
        { queueOnFailure: false },
      );
      if (!r.ok) {
        return {
          success: false,
          error:
            r.status === 0
              ? "You're offline. Reconnect to close the previous day."
              : (r.data?.error as string) || "Failed to close the previous timer.",
        };
      }
      // The server cleared its TimerState; start today fresh.
      commit({ ...DEFAULT_TIMER_STATE, lastUpdated: serverNow() });
      notifyWorklogChanged();
      return { success: true };
    },
    [commit, notifyWorklogChanged],
  );

  const addCustomNotification = useCallback(
    (type: NotificationType, value: string, title?: string) => {
      const prev = stateRef.current;
      const notification: CustomNotification = {
        id:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : Math.random().toString(36).slice(2, 11),
        type,
        value,
        title,
        hasFired: false,
      };
      const next = {
        ...prev,
        customNotifications: [...(prev.customNotifications || []), notification],
        lastUpdated: serverNow(),
      };
      commit(next);
      void pushState(next);
    },
    [commit, pushState],
  );

  const deleteCustomNotification = useCallback(
    (id: string) => {
      const prev = stateRef.current;
      const next = {
        ...prev,
        customNotifications: (prev.customNotifications || []).filter((n) => n.id !== id),
        lastUpdated: serverNow(),
      };
      commit(next);
      void pushState(next);
    },
    [commit, pushState],
  );

  return {
    state,
    todayKey,
    staleTimer,
    isLoaded,
    isSyncing,
    isPunching,
    syncStatusText,
    lastSynced,
    startDay,
    punchToggle,
    endDay,
    clearToday,
    addHistoricalBreak,
    updateSession,
    deleteSession,
    terminatePreviousTimer,
    syncHandshake,
    addCustomNotification,
    deleteCustomNotification,
  };
}
