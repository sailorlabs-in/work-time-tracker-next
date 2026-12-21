"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import * as offlineQueue from "@/lib/offlineQueue";

const MS_PER_HOUR = 3600000;
const MS_PER_MINUTE = 60000;

export type TimerStatus = "idle" | "working" | "break" | "completed";

export interface TimerLog {
  type: string;
  time: number;
}

export interface CustomNotification {
  id: string;
  type: "time" | "complete" | "overtime" | "punch_out";
  value: string;
  title?: string;
  hasFired: boolean;
}

export interface TimerState {
  isActive: boolean;
  startTime: number | null;
  targetWorkMs: number;
  targetBreakMs: number;
  accumulatedWorkMs: number;
  accumulatedBreakMs: number;
  lastStatusChange: number | null;
  status: TimerStatus;
  logs: TimerLog[];
  hasFiredOtNotification?: boolean;
  lastNotifiedInterval?: number;
  lastUpdated?: number;
  customNotifications?: CustomNotification[];
}

const defaultState: TimerState = {
  isActive: false,
  startTime: null,
  targetWorkMs: 0,
  targetBreakMs: 0,
  accumulatedWorkMs: 0,
  accumulatedBreakMs: 0,
  lastStatusChange: null,
  status: "idle",
  logs: [],
  hasFiredOtNotification: false,
  lastNotifiedInterval: 0,
  lastUpdated: 0,
  customNotifications: [],
};

export function formatTime(ms: number): string {
  const absMs = Math.abs(ms);
  const totalSeconds = Math.floor(absMs / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatShortTime(ms: number): string {
  const totalMinutes = Math.floor(Math.abs(ms) / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${m}m`;
}

export function isSameDay(t1: number, t2: number): boolean {
  const d1 = new Date(t1);
  const d2 = new Date(t2);
  return (
    d1.getFullYear() === d2.getFullYear() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getDate() === d2.getDate()
  );
}

// ── Session Builder ──────────────────────────────────────────────────────────

export interface SessionRow {
  punchIn: number;
  punchOut: number | null;
  inLogIndex: number;
  outLogIndex: number | null;
}

export function buildSessionRows(logs: TimerLog[], status: TimerStatus): SessionRow[] {
  const sortedWithIndex = logs
    .map((log, index) => ({ ...log, originalIndex: index }))
    .sort((a, b) => a.time - b.time);

  const rows: SessionRow[] = [];
  let currentIn: { time: number; originalIndex: number } | null = null;

  for (const log of sortedWithIndex) {
    if (log.type === "Start" || log.type === "Punch In (Work)") {
      currentIn = { time: log.time, originalIndex: log.originalIndex };
    } else if (log.type === "Punch Out (Break)" && currentIn !== null) {
      rows.push({
        punchIn: currentIn.time,
        punchOut: log.time,
        inLogIndex: currentIn.originalIndex,
        outLogIndex: log.originalIndex,
      });
      currentIn = null;
    }
  }

  if (status === "working" && currentIn !== null) {
    rows.push({
      punchIn: currentIn.time,
      punchOut: null,
      inLogIndex: currentIn.originalIndex,
      outLogIndex: null,
    });
  }

  return rows;
}

// ── Offline-aware backend helpers ─────────────────────────────────────────────

async function sendLogToBackend(
  type: "punch-in" | "punch-out",
  time: string,
  totalHours?: string,
  getNow?: () => number,
) {
  const nowFn = getNow || Date.now;
  const body = {
    type,
    time,
    date: new Date(nowFn()).toISOString().split("T")[0],
    totalHours,
  };
  try {
    const res = await fetch("/api/worklog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Server error: ${res.status}`);
    }
  } catch {
    // Offline — queue for later
    offlineQueue.enqueue("/api/worklog", "POST", body);
  }
}

async function syncTimerStateToBackend(
  state: TimerState,
  force = false,
): Promise<{ success: boolean; conflict?: boolean; serverState?: TimerState | null }> {
  try {
    const res = await fetch("/api/timer-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...state, force }),
    });
    if (!res.ok) {
      throw new Error(`Server error: ${res.status}`);
    }
    const data = await res.json();
    return data;
  } catch {
    // Offline — queue (deduped: only keeps the latest timer-sync)
    offlineQueue.enqueue("/api/timer-sync", "POST", state as unknown as object);
    return { success: false };
  }
}

async function loadTimerStateFromBackend(): Promise<TimerState | null> {
  try {
    const res = await fetch("/api/timer-sync");
    if (res.ok) {
      const data = await res.json();
      if (data) {
        return {
          isActive: data.isActive || false,
          startTime: data.startTime,
          targetWorkMs: data.targetWorkMs || 0,
          targetBreakMs: data.targetBreakMs || 0,
          accumulatedWorkMs: data.accumulatedWorkMs || 0,
          accumulatedBreakMs: data.accumulatedBreakMs || 0,
          lastStatusChange: data.lastStatusChange,
          status: (data.status as TimerStatus) || "idle",
          logs: Array.isArray(data.logs) ? data.logs : [],
          hasFiredOtNotification: data.hasFiredOtNotification || false,
          lastNotifiedInterval: data.lastNotifiedInterval || 0,
          lastUpdated: data.lastUpdated || 0,
          customNotifications: Array.isArray(data.customNotifications) ? data.customNotifications : [],
        };
      }
    }
  } catch {
    console.error("Failed to load timer state from backend (offline?)");
  }
  return null;
}

async function clearTimerStateFromBackend() {
  try {
    const res = await fetch("/api/timer-sync", { method: "DELETE" });
    if (!res.ok) {
      throw new Error(`Server error: ${res.status}`);
    }
  } catch {
    offlineQueue.enqueue("/api/timer-sync", "DELETE");
  }
}

// ── Hook ──────────────────────────────────────────────────────────────────────

const HANDSHAKE_INTERVAL_MS = 30 * 1000; // 30 seconds

// ── Hook ──────────────────────────────────────────────────────────────────────

export function useWorkTimer(
  initialState: TimerState | null = null,
  userProfile: {
    notificationsEnabled?: boolean;
    notifyOnCompletion?: boolean;
    notifyConstant?: boolean;
    notifyInterval?: number;
  } | null = null,
  getServerNow?: () => number,
  resyncServerTime?: () => Promise<void>,
) {
  // Use server time if provided, otherwise fall back to Date.now
  const getNow = getServerNow || Date.now;

  const [state, setState] = useState<TimerState>(initialState || defaultState);
  const [currentTime, setCurrentTime] = useState(() => getNow());
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState<string | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Handshake function: syncs server time offset and resolves latest state between server & local
  const syncHandshake = useCallback(
    async (manual = false) => {
      setIsSyncing(true);
      if (manual) {
        setSyncStatusText("Syncing...");
      }
      try {
        if (resyncServerTime) {
          await resyncServerTime().catch(() => {});
        }

        const backendState = await loadTimerStateFromBackend();
        const localState = stateRef.current;
        const nowMs = getNow();

        // Check for stale dates
        const isBackendStale = Boolean(
          backendState?.startTime && !isSameDay(backendState.startTime, nowMs),
        );
        const isLocalStale = Boolean(
          localState?.startTime && !isSameDay(localState.startTime, nowMs),
        );

        if (isBackendStale && isLocalStale) {
          setState(defaultState);
          localStorage.removeItem("wtt_state_next");
          setSyncStatusText("Reset for new day");
          setLastSynced(new Date(nowMs));
          return;
        }

        const effectiveBackendState = isBackendStale ? null : backendState;
        const effectiveLocalState = isLocalStale ? null : localState;

        if (effectiveBackendState && effectiveLocalState) {
          const backendUpdated = effectiveBackendState.lastUpdated || 0;
          const localUpdated = effectiveLocalState.lastUpdated || 0;

          if (backendUpdated > localUpdated) {
            // Server has newer data -> adopt
            setState(effectiveBackendState);
            localStorage.setItem(
              "wtt_state_next",
              JSON.stringify(effectiveBackendState),
            );
            setSyncStatusText("Synced (server state adopted)");
          } else if (localUpdated > backendUpdated) {
            // Local has newer data -> push to server
            const res = await syncTimerStateToBackend(effectiveLocalState);
            if (res.conflict && res.serverState) {
              setState(res.serverState);
              localStorage.setItem(
                "wtt_state_next",
                JSON.stringify(res.serverState),
              );
              setSyncStatusText("Synced (resolved with server)");
            } else {
              setSyncStatusText("Synced (local pushed)");
            }
          } else {
            setSyncStatusText("In sync");
          }
        } else if (effectiveBackendState) {
          setState(effectiveBackendState);
          localStorage.setItem(
            "wtt_state_next",
            JSON.stringify(effectiveBackendState),
          );
          setSyncStatusText("Synced with server");
        } else if (
          effectiveLocalState &&
          (effectiveLocalState.isActive || effectiveLocalState.logs.length > 0)
        ) {
          await syncTimerStateToBackend(effectiveLocalState);
          setSyncStatusText("Synced with server");
        } else {
          setSyncStatusText("In sync");
        }

        setLastSynced(new Date(nowMs));
      } catch (err) {
        console.error("Handshake sync error:", err);
        setSyncStatusText("Sync error");
      } finally {
        setIsSyncing(false);
      }
    },
    [getNow, resyncServerTime],
  );

  // Load state on mount: compare SSR initialState, backend state, and localStorage whichever is latest
  useEffect(() => {
    async function initLoad() {
      const nowMs = getNow();
      let localState: TimerState | null = null;
      const saved = localStorage.getItem("wtt_state_next");
      if (saved) {
        try {
          localState = JSON.parse(saved);
        } catch {
          // invalid JSON
        }
      }

      if (localState?.startTime && !isSameDay(localState.startTime, nowMs)) {
        localState = null;
        localStorage.removeItem("wtt_state_next");
      }

      let backendState = initialState;
      if (!backendState) {
        backendState = await loadTimerStateFromBackend();
      }

      if (backendState?.startTime && !isSameDay(backendState.startTime, nowMs)) {
        backendState = null;
      }

      if (backendState && localState) {
        const backendUpdated = backendState.lastUpdated || 0;
        const localUpdated = localState.lastUpdated || 0;

        if (backendUpdated > localUpdated) {
          setState(backendState);
          localStorage.setItem("wtt_state_next", JSON.stringify(backendState));
        } else if (localUpdated > backendUpdated) {
          setState(localState);
          syncTimerStateToBackend(localState);
        } else {
          setState(backendState);
        }
      } else if (backendState) {
        setState(backendState);
        localStorage.setItem("wtt_state_next", JSON.stringify(backendState));
      } else if (localState) {
        setState(localState);
        syncTimerStateToBackend(localState);
      } else {
        setState(defaultState);
      }

      setIsLoaded(true);
      setLastSynced(new Date(nowMs));
    }

    initLoad();
  }, [initialState, getNow]);

  // Flush any pending offline queue on mount
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine) {
      offlineQueue.flush().catch(() => {});
    }
  }, []);

  // Periodic handshake when timer is active
  useEffect(() => {
    if (state.isActive) {
      const interval = setInterval(() => {
        syncHandshake();
      }, HANDSHAKE_INTERVAL_MS);

      return () => clearInterval(interval);
    }
  }, [state.isActive, syncHandshake]);

  // Window focus, visibility, & online handshake
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        syncHandshake();
      }
    };

    const handleOnline = () => {
      offlineQueue.flush().catch(() => {});
      syncHandshake();
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("online", handleOnline);
    };
  }, [syncHandshake]);

  // Computed values
  const now = currentTime;
  let currentSessionWork = 0;
  let currentSessionBreak = 0;

  if (state.status === "working" && state.lastStatusChange) {
    currentSessionWork = now - state.lastStatusChange;
  } else if (state.status === "break" && state.lastStatusChange) {
    currentSessionBreak = now - state.lastStatusChange;
  }

  const totalWork = state.accumulatedWorkMs + currentSessionWork;
  const totalBreak = state.accumulatedBreakMs + currentSessionBreak;
  const remainingWork = state.targetWorkMs - totalWork;
  const remainingBreak = state.targetBreakMs - totalBreak;
  const isOvertime = remainingWork <= 0;

  const startDay = useCallback(
    (
      workHours: number,
      workMinutes: number,
      breakMinutes: number,
      entryTimeStr: string,
    ) => {
      const totalWorkHours = workHours + workMinutes / 60;
      const nowMs = getNow();

      const [h, m] = entryTimeStr.split(":").map(Number);
      const entryDate = new Date(nowMs);
      entryDate.setHours(h, m, 0, 0);

      const currentDate = new Date(nowMs);
      if (h === currentDate.getHours() && m === currentDate.getMinutes()) {
        entryDate.setTime(nowMs);
      }
      const entryMs = entryDate.getTime();

      const prevState = stateRef.current;
      const hasPriorSessionToday = Boolean(
        prevState.startTime &&
        isSameDay(prevState.startTime, nowMs) &&
        prevState.logs.length > 0,
      );

      if (hasPriorSessionToday) {
        // Resuming from a previous session on the same day
        const sortedLogs = [...prevState.logs].sort((a, b) => a.time - b.time);
        const lastLog = sortedLogs[sortedLogs.length - 1];
        const lastPunchOutTime = lastLog
          ? lastLog.time
          : (prevState.lastStatusChange || prevState.startTime || entryMs);

        const effectiveEntryMs = Math.max(entryMs, lastPunchOutTime + 1000);

        // Prepend new Punch In (Work) log (logs stored descending)
        const newLogs: TimerLog[] = [
          { type: "Punch In (Work)", time: effectiveEntryMs },
          ...prevState.logs,
        ];

        // Recalculate accumulated work and break strictly from all logs
        const sortedAsc = [...newLogs].sort((a, b) => a.time - b.time);
        let accWork = 0;
        let accBreak = 0;
        let lastOut: number | null = null;
        let currentIn: number | null = null;

        for (const log of sortedAsc) {
          if (log.type === "Start" || log.type === "Punch In (Work)") {
            currentIn = log.time;
            if (lastOut !== null) {
              accBreak += currentIn - lastOut;
            }
          } else if (log.type === "Punch Out (Break)" && currentIn !== null) {
            accWork += log.time - currentIn;
            lastOut = log.time;
            currentIn = null;
          }
        }

        const newState: TimerState = {
          ...prevState,
          isActive: true,
          status: "working",
          startTime: prevState.startTime,
          targetWorkMs: prevState.targetWorkMs || totalWorkHours * MS_PER_HOUR,
          targetBreakMs: prevState.targetBreakMs || breakMinutes * MS_PER_MINUTE,
          accumulatedWorkMs: accWork,
          accumulatedBreakMs: accBreak,
          lastStatusChange: effectiveEntryMs,
          logs: newLogs,
          lastUpdated: nowMs,
        };

        setState(newState);
        localStorage.setItem("wtt_state_next", JSON.stringify(newState));
        sendLogToBackend("punch-in", new Date(effectiveEntryMs).toISOString(), undefined, getNow);
        syncTimerStateToBackend(newState);
        setLastSynced(new Date(nowMs));
      } else {
        const newState: TimerState = {
          isActive: true,
          startTime: entryMs,
          targetWorkMs: totalWorkHours * MS_PER_HOUR,
          targetBreakMs: breakMinutes * MS_PER_MINUTE,
          accumulatedWorkMs: 0,
          accumulatedBreakMs: 0,
          lastStatusChange: entryMs,
          status: "working",
          logs: [{ type: "Start", time: entryMs }],
          hasFiredOtNotification: false,
          lastNotifiedInterval: 0,
          lastUpdated: nowMs,
          customNotifications: [],
        };

        setState(newState);
        localStorage.setItem("wtt_state_next", JSON.stringify(newState));
        sendLogToBackend("punch-in", entryDate.toISOString(), undefined, getNow);
        syncTimerStateToBackend(newState);
        setLastSynced(new Date(nowMs));
      }
    },
    [getNow],
  );

  const punchToggle = useCallback((manualTimeMs?: number) => {
    const nowMs = getNow();
    const punchTime = manualTimeMs || nowMs;

    if (punchTime > nowMs) {
      return { success: false, error: "Cannot punch in the future." };
    }

    const prevState = stateRef.current;
    if (prevState.lastStatusChange && punchTime <= prevState.lastStatusChange) {
      return {
        success: false,
        error: "New punch time must be after the last action.",
      };
    }

    setState((prev) => {
      let newState: TimerState;
      const effectiveNow = punchTime;

      if (prev.status === "working") {
        const sessionDuration =
          effectiveNow - (prev.lastStatusChange || effectiveNow);
        const newAccWork = prev.accumulatedWorkMs + sessionDuration;

        sendLogToBackend(
          "punch-out",
          new Date(effectiveNow).toISOString(),
          formatShortTime(newAccWork),
          getNow,
        );

        newState = {
          ...prev,
          accumulatedWorkMs: newAccWork,
          status: "break" as TimerStatus,
          lastStatusChange: effectiveNow,
          logs: [
            { type: "Punch Out (Break)", time: effectiveNow },
            ...prev.logs,
          ].slice(0, 50),
          lastUpdated: getNow(),
        };
      } else if (prev.status === "break") {
        const sessionDuration =
          effectiveNow - (prev.lastStatusChange || effectiveNow);
        const newAccBreak = prev.accumulatedBreakMs + sessionDuration;

        sendLogToBackend("punch-in", new Date(effectiveNow).toISOString(), undefined, getNow);

        newState = {
          ...prev,
          accumulatedBreakMs: newAccBreak,
          status: "working" as TimerStatus,
          lastStatusChange: effectiveNow,
          logs: [
            { type: "Punch In (Work)", time: effectiveNow },
            ...prev.logs,
          ].slice(0, 50),
          lastUpdated: getNow(),
        };
      } else {
        return prev;
      }

      syncTimerStateToBackend(newState);
      setLastSynced(new Date(getNow()));
      return newState;
    });

    return { success: true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getNow]);

  const endDay = useCallback(async () => {
    const prev = stateRef.current;
    const nowMs = getNow();

    let updatedLogs = [...prev.logs];
    let newAccWork = prev.accumulatedWorkMs;
    let newAccBreak = prev.accumulatedBreakMs;

    if (prev.isActive) {
      if (prev.status === "working" && prev.lastStatusChange) {
        const sessionDuration = nowMs - prev.lastStatusChange;
        newAccWork += sessionDuration;
        updatedLogs = [
          { type: "Punch Out (Break)", time: nowMs },
          ...prev.logs,
        ];
        await sendLogToBackend(
          "punch-out",
          new Date(nowMs).toISOString(),
          formatShortTime(newAccWork),
          getNow,
        );
      } else if (prev.status === "break" && prev.lastStatusChange) {
        const breakDuration = nowMs - prev.lastStatusChange;
        newAccBreak += breakDuration;
      }
    }

    const endedState: TimerState = {
      ...prev,
      isActive: false,
      status: "idle",
      accumulatedWorkMs: newAccWork,
      accumulatedBreakMs: newAccBreak,
      lastStatusChange: nowMs,
      logs: updatedLogs,
      lastUpdated: nowMs,
    };

    setState(endedState);
    localStorage.setItem("wtt_state_next", JSON.stringify(endedState));
    await syncTimerStateToBackend(endedState);

    setLastSynced(new Date(nowMs));
  }, [getNow]);

  const resetDay = endDay;

  const clearToday = useCallback(async () => {
    // Always reset local state immediately (offline-safe)
    localStorage.removeItem("wtt_state_next");
    setState(defaultState);

    try {
      const res = await fetch("/api/worklog/today", { method: "DELETE" });
      if (res.ok) {
        return { success: true };
      }
      // Server responded but with an error
      const data = await res.json().catch(() => ({}));
      // Even on error, local state is already cleared — queue the DELETE
      offlineQueue.enqueue("/api/worklog/today", "DELETE");
      return {
        success: false,
        error: data.error || "Failed to clear today's data on server.",
      };
    } catch {
      // Offline — queue the DELETE for when connectivity returns
      offlineQueue.enqueue("/api/worklog/today", "DELETE");
      return { success: true }; // Local clear succeeded
    }
  }, []);

  const addHistoricalBreak = useCallback(
    (
      punchOutMs: number,
      punchInMs: number,
    ): { success: boolean; error?: string } => {
      const nowMs = getNow();

      if (punchOutMs >= punchInMs) {
        return {
          success: false,
          error: "Punch-In time must be after Punch-Out time.",
        };
      }
      if (punchOutMs >= nowMs) {
        return {
          success: false,
          error: "Punch-Out time cannot be in the future.",
        };
      }
      if (punchInMs > nowMs) {
        return {
          success: false,
          error: "Punch-In time cannot be in the future.",
        };
      }

      const breakDuration = punchInMs - punchOutMs;
      const prevVal = stateRef.current;
      const newLogs = [
        { type: "Punch Out (Break)", time: punchOutMs },
        { type: "Punch In (Work)", time: punchInMs },
        ...prevVal.logs,
      ]
        .sort((a, b) => b.time - a.time)
        .slice(0, 50);

      setState((prev) => {
        const lastChange = prev.lastStatusChange ?? prev.startTime ?? 0;
        const isWorking = prev.status === "working";

        let committedDeduction = breakDuration;
        let liveDeduction = 0;

        if (isWorking && punchInMs > lastChange) {
          const overlapStart = Math.max(punchOutMs, lastChange);
          liveDeduction = punchInMs - overlapStart;
          committedDeduction = breakDuration - liveDeduction;
        }

        const newAccWork = Math.max(
          0,
          prev.accumulatedWorkMs - committedDeduction,
        );
        const newAccBreak = prev.accumulatedBreakMs + breakDuration;

        const newLastStatusChange =
          isWorking && liveDeduction > 0
            ? lastChange + liveDeduction
            : prev.lastStatusChange;

        const newState: TimerState = {
          ...prev,
          accumulatedWorkMs: newAccWork,
          accumulatedBreakMs: newAccBreak,
          lastStatusChange: newLastStatusChange,
          logs: newLogs,
          lastUpdated: getNow(),
        };

        syncTimerStateToBackend(newState);
        return newState;
      });

      // Fire-and-forget today/sync DB sync (enqueue on failure)
      const syncBody = { logs: newLogs };
      fetch("/api/worklog/today/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(syncBody),
      })
        .then((res) => {
          if (!res.ok) {
            offlineQueue.enqueue("/api/worklog/today/sync", "POST", syncBody);
          }
        })
        .catch(() => {
          offlineQueue.enqueue("/api/worklog/today/sync", "POST", syncBody);
        });

      setLastSynced(new Date(getNow()));
      return { success: true };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getNow],
  );
  // Save state to localStorage on change and check if stale (date changed)
  useEffect(() => {
    if (state.isActive) {
      localStorage.setItem("wtt_state_next", JSON.stringify(state));

      if (state.startTime) {
        const startDate = new Date(state.startTime);
        const today = new Date(getNow());
        const isStale =
          startDate.getFullYear() !== today.getFullYear() ||
          startDate.getMonth() !== today.getMonth() ||
          startDate.getDate() !== today.getDate();

        if (isStale) {
          clearToday();
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, clearToday, getNow]);

  // Timer interval (tick every second + overtime notification + date change auto-reset check)
  useEffect(() => {
    if (state.isActive) {
      intervalRef.current = setInterval(() => {
        const nowMs = getNow();
        setCurrentTime(nowMs);

        // Check if date changed (timer is stale)
        const startDate = state.startTime ? new Date(state.startTime) : null;
        const today = new Date(nowMs);
        const isStale = startDate && (
          startDate.getFullYear() !== today.getFullYear() ||
          startDate.getMonth() !== today.getMonth() ||
          startDate.getDate() !== today.getDate()
        );

        if (isStale) {
          clearToday();
          return;
        }

        const currentWork =
          state.status === "working" && state.lastStatusChange
            ? nowMs - state.lastStatusChange
            : 0;
        const totalWorkNow = state.accumulatedWorkMs + currentWork;

        // 1. Track completion state (cron handles the actual push notification)
        if (
          state.status === "working" &&
          !state.hasFiredOtNotification &&
          state.targetWorkMs > 0 &&
          totalWorkNow >= state.targetWorkMs
        ) {
          setState((prev) => ({ ...prev, hasFiredOtNotification: true }));
        }

        // 2. Track interval state (cron handles the actual push notification)
        const notifyIntervalMins = userProfile ? userProfile.notifyInterval ?? 30 : 30;
        const intervalMs = notifyIntervalMins * 60 * 1000;

        if (
          state.status === "working" &&
          state.targetWorkMs > 0 &&
          totalWorkNow < state.targetWorkMs // Only until time completes
        ) {
          const currentMultiple = Math.floor(totalWorkNow / intervalMs);
          const lastNotified = state.lastNotifiedInterval || 0;

          if (currentMultiple > lastNotified) {
            // Update local state so DB sync keeps the cron up-to-date
            setState((prev) => ({ ...prev, lastNotifiedInterval: currentMultiple }));
          }
        }
      }, 1000);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [
    state.isActive,
    state.startTime,
    state.status,
    state.lastStatusChange,
    state.accumulatedWorkMs,
    state.targetWorkMs,
    state.hasFiredOtNotification,
    state.lastNotifiedInterval,
    userProfile,
    clearToday,
    getNow,
  ]);

  // Stale timer detection: timer started on a different calendar day
  const isStaleTimer = (() => {
    if (!state.isActive || !state.startTime) return false;
    const startDate = new Date(state.startTime);
    const today = new Date(getNow());
    return (
      startDate.getFullYear() !== today.getFullYear() ||
      startDate.getMonth() !== today.getMonth() ||
      startDate.getDate() !== today.getDate()
    );
  })();

  const terminatePreviousTimer = useCallback(
    async (endTimeMs: number): Promise<{ success: boolean; error?: string }> => {
      try {
        const res = await fetch("/api/worklog/terminate-previous", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endTime: new Date(endTimeMs).toISOString() }),
        });
        if (!res.ok) {
          const data = await res.json();
          return {
            success: false,
            error: data.error || "Failed to terminate previous timer.",
          };
        }
        // Clear local state
        localStorage.removeItem("wtt_state_next");
        setState(defaultState);
        await clearTimerStateFromBackend();
        return { success: true };
      } catch (err) {
        console.error("terminatePreviousTimer error:", err);
        return { success: false, error: "Network error." };
      }
    },
    [],
  );

  return {
    state,
    totalWork,
    totalBreak,
    remainingWork,
    remainingBreak,
    isOvertime,
    currentTime,
    lastSynced,
    isLoaded,
    isStaleTimer,
    isSyncing,
    syncStatusText,
    startDay,
    punchToggle,
    addHistoricalBreak,
    endDay,
    resetDay,
    clearToday,
    syncHandshake,
    terminatePreviousTimer,
    updateSession: useCallback(
      (index: number, newPunchIn: number, newPunchOut: number | null) => {
        setState((prev) => {
          const rows = buildSessionRows(prev.logs, prev.status);
          const rowToEdit = rows[index];
          if (!rowToEdit) return prev;

          const newLogs = [...prev.logs];
          newLogs[rowToEdit.inLogIndex] = {
            ...newLogs[rowToEdit.inLogIndex],
            time: newPunchIn,
          };
          if (rowToEdit.outLogIndex !== null && newPunchOut !== null) {
            newLogs[rowToEdit.outLogIndex] = {
              ...newLogs[rowToEdit.outLogIndex],
              time: newPunchOut,
            };
          }

          // Sort logs descending (latest first) as per useWorkTimer convention
          newLogs.sort((a, b) => b.time - a.time);

          // Recalculate accumulated times
          const sortedAsc = [...newLogs].sort((a, b) => a.time - b.time);
          let accWork = 0;
          let accBreak = 0;
          let lastOut: number | null = null;
          let currentIn: number | null = null;

          for (const log of sortedAsc) {
            if (log.type === "Start" || log.type === "Punch In (Work)") {
              currentIn = log.time;
              if (lastOut !== null) {
                accBreak += currentIn - lastOut;
              }
            } else if (log.type === "Punch Out (Break)" && currentIn !== null) {
              accWork += log.time - currentIn;
              lastOut = log.time;
              currentIn = null;
            }
          }

          // If the last session is ongoing, status remains 'working'
          // and we only care about accumulated completed work.
          // currentSessionWork will be added in the computed values.

          const newState: TimerState = {
            ...prev,
            logs: newLogs,
            accumulatedWorkMs: accWork,
            accumulatedBreakMs: accBreak,
            startTime: index === 0 ? newPunchIn : prev.startTime,
            // If the edited row was the most recent one, update lastStatusChange
            lastStatusChange:
              index === rows.length - 1
                ? (prev.status === "working" ? newPunchIn : (newPunchOut ?? prev.lastStatusChange))
                : prev.lastStatusChange,
            lastUpdated: getNow(),
          };

          syncTimerStateToBackend(newState);
          // Also sync to worklog table
          fetch("/api/worklog/today/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ logs: newLogs }),
          })
            .then((res) => {
              if (!res.ok) {
                offlineQueue.enqueue("/api/worklog/today/sync", "POST", { logs: newLogs });
              }
            })
            .catch(() => {
              offlineQueue.enqueue("/api/worklog/today/sync", "POST", { logs: newLogs });
            });

          return newState;
        });
      },
      [],
    ),
    deleteSession: useCallback((index: number) => {
      setState((prev) => {
        const rows = buildSessionRows(prev.logs, prev.status);
        const rowToDelete = rows[index];
        if (!rowToDelete) return prev;

        const newLogs = prev.logs.filter(
          (_, i) =>
            i !== rowToDelete.inLogIndex && i !== rowToDelete.outLogIndex,
        );

        // Recalculate accumulated times
        const sortedAsc = [...newLogs].sort((a, b) => a.time - b.time);
        let accWork = 0;
        let accBreak = 0;
        let lastOut: number | null = null;
        let currentIn: number | null = null;

        for (const log of sortedAsc) {
          if (log.type === "Start" || log.type === "Punch In (Work)") {
            currentIn = log.time;
            if (lastOut !== null) {
              accBreak += currentIn - lastOut;
            }
          } else if (log.type === "Punch Out (Break)" && currentIn !== null) {
            accWork += log.time - currentIn;
            lastOut = log.time;
            currentIn = null;
          }
        }

        const newState: TimerState = {
          ...prev,
          logs: newLogs,
          accumulatedWorkMs: accWork,
          accumulatedBreakMs: accBreak,
          lastUpdated: getNow(),
          };

        // If we deleted all logs, reset active state? Or just let it be empty?
        if (newLogs.length === 0) {
           newState.isActive = false;
           newState.status = "idle";
           newState.startTime = null;
           newState.lastStatusChange = null;
        }

        syncTimerStateToBackend(newState);
        fetch("/api/worklog/today/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ logs: newLogs }),
        })
          .then((res) => {
            if (!res.ok) {
              offlineQueue.enqueue("/api/worklog/today/sync", "POST", { logs: newLogs });
            }
          })
          .catch(() => {
            offlineQueue.enqueue("/api/worklog/today/sync", "POST", { logs: newLogs });
          });

        return newState;
      });
    }, []),
    addCustomNotification: useCallback(
      (type: "time" | "complete" | "overtime" | "punch_out", value: string, title?: string) => {
        setState((prev) => {
          const currentList = prev.customNotifications || [];
          const newNotif: CustomNotification = {
            id: Math.random().toString(36).substr(2, 9),
            type,
            value,
            title,
            hasFired: false,
          };
          const newState = {
            ...prev,
            customNotifications: [...currentList, newNotif],
            lastUpdated: getNow(),
          };
          syncTimerStateToBackend(newState);
          return newState;
        });
      },
      [],
    ),
    deleteCustomNotification: useCallback(
      (id: string) => {
        setState((prev) => {
          const currentList = prev.customNotifications || [];
          const newState = {
            ...prev,
            customNotifications: currentList.filter((n) => n.id !== id),
            lastUpdated: getNow(),
          };
          syncTimerStateToBackend(newState);
          return newState;
        });
      },
      [],
    ),
    formatTime,
    formatShortTime,
  };
}
