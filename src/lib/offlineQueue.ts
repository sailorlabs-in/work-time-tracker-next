/**
 * offlineQueue.ts
 *
 * Persistent queue (localStorage) of API calls that failed because the
 * network or server was unavailable. When connectivity returns the queue is
 * replayed in order so the backend catches up.
 *
 *  - Only one flush runs at a time: concurrent callers get the same promise,
 *    and navigator.locks keeps two tabs from replaying the same items.
 *  - Items are tagged with the signed-in user; items of another user are
 *    dropped instead of being replayed into the wrong account.
 *  - Permanent failures (4xx other than 401/408/429; e.g. 409 on a duplicate
 *    punch-in) are dropped. Retryable ones (network, 5xx, 401, 408, 429) stop
 *    the flush to keep ordering; flushes only run on events (mount, online,
 *    retry button), never in a loop, so a 401 can't spin.
 *  - Endpoints that act on "today" are dropped once the day is over.
 *  - A replayed timer-sync that the server rejects as stale ({conflict:true})
 *    is dropped and listeners are asked to re-handshake instead.
 */

import { localDateKey } from "@/lib/time";

export interface OfflineQueueItem {
  id: string;
  url: string;
  method: string;
  body?: object;
  createdAt: number;
  retryCount: number;
  /** Owner of the request. Items of a different user are never replayed. */
  userId?: string | null;
  /** Local day the request was made on. */
  dayKey?: string;
}

export interface QueueSnapshot {
  pending: number;
  flushing: boolean;
}

export interface FlushResult {
  synced: number;
  dropped: number;
  remaining: number;
  needsResync: boolean;
  skipped?: boolean;
}

const QUEUE_KEY = "wtt_offline_queue";
const LOCK_NAME = "wtt-offline-queue-flush";
const MAX_RETRIES = 20; // counted only for server-side failures, not for "offline"
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

let currentUserId: string | null = null;
let inFlight: Promise<FlushResult> | null = null;

// ── Helpers ──────────────────────────────────────────────────────────────────

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function readQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: OfflineQueueItem[]): void {
  try {
    if (queue.length === 0) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // localStorage might be full or unavailable — fail silently
  }
  emit();
}

const isTimerSyncPost = (i: Pick<OfflineQueueItem, "url" | "method">) =>
  i.url.includes("/api/timer-sync") && i.method === "POST";
const isTodaySyncPost = (i: Pick<OfflineQueueItem, "url" | "method">) =>
  i.url.includes("/api/worklog/today/sync") && i.method === "POST";
/** Requests whose meaning depends on the day they are sent ("today"). */
const isDayScoped = (i: Pick<OfflineQueueItem, "url">) => i.url.includes("/api/worklog/today");

/** Status codes worth retrying later. 0 = network error. */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 401 || status === 408 || status === 429 || status >= 500;
}

// ── Subscriptions (for "N changes pending" UI) ──────────────────────────────

const listeners = new Set<() => void>();
const resyncListeners = new Set<() => void>();
let snapshot: QueueSnapshot | null = null;
const SERVER_SNAPSHOT: QueueSnapshot = { pending: 0, flushing: false };

function computeSnapshot(): QueueSnapshot {
  const pending = typeof window === "undefined" ? 0 : readQueue().length;
  const flushing = inFlight !== null;
  if (snapshot && snapshot.pending === pending && snapshot.flushing === flushing) return snapshot;
  return { pending, flushing };
}

function emit() {
  const next = computeSnapshot();
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach((l) => l());
}

function onStorage(e: StorageEvent) {
  if (e.key === QUEUE_KEY || e.key === null) emit();
}

/** Subscribe to queue changes (this tab and other tabs). For useSyncExternalStore. */
export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

export function getSnapshot(): QueueSnapshot {
  if (!snapshot) snapshot = computeSnapshot();
  return snapshot;
}

export function getServerSnapshot(): QueueSnapshot {
  return SERVER_SNAPSHOT;
}

/** Called when a replayed request shows that the server state moved on. */
export function onResyncNeeded(cb: () => void): () => void {
  resyncListeners.add(cb);
  return () => resyncListeners.delete(cb);
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Set the signed-in user. Until this is called, flush() does nothing. */
export function setQueueUser(userId: string | null | undefined): void {
  currentUserId = userId ?? null;
}

/** Add a request to the queue. Timer-sync / today-sync entries keep only the latest snapshot. */
export function enqueue(url: string, method: string, body?: object): void {
  const item: OfflineQueueItem = {
    id: uuid(),
    url,
    method,
    body,
    createdAt: Date.now(),
    retryCount: 0,
    userId: currentUserId,
    dayKey: localDateKey(),
  };
  const filtered = readQueue().filter((i) => {
    if (i.userId !== item.userId) return true;
    if (isTimerSyncPost(item) && isTimerSyncPost(i)) return false;
    if (isTodaySyncPost(item) && isTodaySyncPost(i)) return false;
    return true;
  });
  filtered.push(item);
  writeQueue(filtered);
}

/** Return the current queue (oldest first). */
export function getQueue(): OfflineQueueItem[] {
  return readQueue().sort((a, b) => a.createdAt - b.createdAt);
}

export function getPendingCount(): number {
  return readQueue().length;
}

/**
 * Remove all queued items, or only those matching `filter`.
 * Used by "Clear today's logs" so queued punches can't resurrect the day.
 */
export function clearQueue(filter?: (item: OfflineQueueItem) => boolean): void {
  writeQueue(filter ? readQueue().filter((i) => !filter(i)) : []);
}

function shouldDrop(item: OfflineQueueItem, today: string, now: number): boolean {
  if (item.userId !== currentUserId) return true; // another user's (or untagged legacy) item
  if (now - item.createdAt > MAX_AGE_MS) return true;
  if (item.retryCount >= MAX_RETRIES) return true;
  if (isDayScoped(item) && (item.dayKey ?? localDateKey(item.createdAt)) !== today) return true;
  return false;
}

async function doFlush(onProgress?: (pending: number) => void): Promise<FlushResult> {
  const queue = getQueue();
  const result: FlushResult = { synced: 0, dropped: 0, remaining: queue.length, needsResync: false };
  if (queue.length === 0) return result;

  const processed = new Set<string>();
  const retried = new Map<string, number>();
  const today = localDateKey();
  const now = Date.now();

  for (const item of queue) {
    if (shouldDrop(item, today, now)) {
      processed.add(item.id);
      result.dropped++;
      continue;
    }

    let status = 0;
    let data: { conflict?: boolean } | null = null;
    try {
      const res = await fetch(item.url, {
        method: item.method,
        headers: item.body ? { "Content-Type": "application/json" } : undefined,
        body: item.body ? JSON.stringify(item.body) : undefined,
      });
      status = res.status;
      if (res.ok && isTimerSyncPost(item)) data = await res.json().catch(() => null);
    } catch {
      status = 0;
    }

    if (status >= 200 && status < 300) {
      processed.add(item.id);
      if (data?.conflict) {
        // Server already has newer state — replaying ours would be wrong.
        result.needsResync = true;
        result.dropped++;
      } else {
        result.synced++;
      }
    } else if (isRetryableStatus(status)) {
      // Count only real server failures. Offline (0) and signed-out (401) keep
      // the item untouched until the next flush trigger (online / sign-in).
      if (status !== 0 && status !== 401) retried.set(item.id, item.retryCount + 1);
      break; // keep order: later items (e.g. a punch-out) depend on this one
    } else {
      // Permanent failure: 400/403/404/409... (409 on punch-in = already recorded)
      processed.add(item.id);
      result.dropped++;
      if (status === 409) result.needsResync = true;
    }
    onProgress?.(queue.length - processed.size);
  }

  // Re-read: items may have been enqueued while we were sending.
  const next = readQueue()
    .filter((i) => !processed.has(i.id))
    .map((i) => (retried.has(i.id) ? { ...i, retryCount: retried.get(i.id) as number } : i));
  writeQueue(next);
  result.remaining = next.length;

  if (result.needsResync) resyncListeners.forEach((l) => l());
  return result;
}

/**
 * Replay queued requests in chronological order. Concurrent calls share one
 * in-flight flush; another tab holding the lock makes this a no-op.
 */
export function flush(onProgress?: (pending: number) => void): Promise<FlushResult> {
  if (inFlight) return inFlight;
  if (typeof window === "undefined" || !currentUserId) {
    return Promise.resolve({ synced: 0, dropped: 0, remaining: 0, needsResync: false, skipped: true });
  }

  inFlight = (async () => {
    try {
      const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
      if (locks?.request) {
        return await locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) =>
          lock
            ? doFlush(onProgress)
            : { synced: 0, dropped: 0, remaining: readQueue().length, needsResync: false, skipped: true },
        );
      }
      return await doFlush(onProgress);
    } finally {
      inFlight = null;
      emit();
    }
  })();
  emit();
  return inFlight;
}
