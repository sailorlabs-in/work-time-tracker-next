"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export const UNDO_WINDOW_MS = 6000;

interface PendingAction<M> {
  meta: M;
  commit: () => void | Promise<void>;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Deferred destructive actions with an "Undo" window.
 *
 * `schedule(meta, commit)` shows the pending action (via `pending`) and runs
 * `commit` after UNDO_WINDOW_MS unless `undo()` is called first. A pending
 * action is committed immediately when another one is scheduled, when the
 * component unmounts, or when the page is being hidden/unloaded (commit
 * functions should use `fetch(..., { keepalive: true })` for that case).
 */
export function useUndoableAction<M>() {
  const pendingRef = useRef<PendingAction<M> | null>(null);
  const [pending, setPending] = useState<M | null>(null);

  const flush = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPending(null);
    void p.commit();
  }, []);

  const schedule = useCallback(
    (meta: M, commit: () => void | Promise<void>) => {
      flush();
      const timer = setTimeout(flush, UNDO_WINDOW_MS);
      pendingRef.current = { meta, commit, timer };
      setPending(meta);
    },
    [flush],
  );

  const undo = useCallback((): M | null => {
    const p = pendingRef.current;
    if (!p) return null;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPending(null);
    return p.meta;
  }, []);

  useEffect(() => {
    const onPageHide = () => flush();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      flush();
    };
  }, [flush]);

  return { pending, schedule, undo, flush };
}
