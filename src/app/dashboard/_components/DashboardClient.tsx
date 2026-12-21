"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  RiCupLine,
  RiPauseCircleFill,
  RiPauseFill,
  RiPlayFill,
  RiRecordCircleFill,
  RiTimeLine,
  RiErrorWarningLine,
  RiDeleteBinLine,
  RiFlagLine,
  RiRefreshLine,
} from "@remixicon/react";
import { useWorkTimer, type SessionRow, type TimerState } from "@/hooks/useWorkTimer";
import { useServerTime } from "@/hooks/useServerTime";
import { serverNow } from "@/hooks/useNow";
import { formatClockTime, localDateKey } from "@/lib/time";
import OfflineBanner from "@/components/OfflineBanner";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import TodayNotificationsCard from "./TodayNotificationsCard";
import DailyNoteCard from "./DailyNoteCard";
import SessionPanel from "./SessionPanel";
import StartDayCard from "./StartDayCard";
import StaleTimerPanel from "./StaleTimerPanel";
import OtMilestonesModal from "./OtMilestonesModal";
import AddBreakModal from "./AddBreakModal";
import PunchTimeModal from "./PunchTimeModal";
import EditSessionModal from "./EditSessionModal";
import UndoToast from "./UndoToast";
import { LiveClock, StatsGrid, TimerHero } from "./LiveStats";
import { timeStrToMs } from "./dashboardUtils";

interface UserProfile {
  timeFormat?: string;
  workHours?: number;
  workMinutes?: number;
  breakMinutes?: number;
  notificationsEnabled?: boolean;
  notifyOnCompletion?: boolean;
  notifyConstant?: boolean;
  notifyInterval?: number;
  timezone?: string | null;
}

interface DashboardClientProps {
  initialTimerState: TimerState | null;
  userProfile: UserProfile | null;
  userId: string;
}

const UNDO_MS = 6000;
const PUNCH_SHORTCUT = "Alt+P";

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

export default function DashboardClient({ initialTimerState, userProfile, userId }: DashboardClientProps) {
  const { resync } = useServerTime();
  const {
    state,
    todayKey,
    staleTimer,
    isSyncing,
    isPunching,
    syncStatusText,
    lastSynced,
    startDay,
    punchToggle,
    addHistoricalBreak,
    endDay,
    clearToday,
    syncHandshake,
    updateSession,
    deleteSession,
    terminatePreviousTimer,
    addCustomNotification,
    deleteCustomNotification,
  } = useWorkTimer({ initialState: initialTimerState, userId, resyncServerTime: resync });

  const workHours = userProfile?.workHours ?? 8;
  const workMinutes = userProfile?.workMinutes ?? 0;
  const breakMinutes = userProfile?.breakMinutes ?? 60;
  const timeFormat = userProfile?.timeFormat === "24h" ? "24h" : "12h";

  const [showOtMilestonesModal, setShowOtMilestonesModal] = useState(false);
  const [showBreakModal, setShowBreakModal] = useState(false);
  const [punchTimeModal, setPunchTimeModal] = useState<"in" | "out" | null>(null);
  const [editing, setEditing] = useState<{ row: SessionRow; index: number } | null>(null);
  const [isConfirmingClearToday, setIsConfirmingClearToday] = useState(false);
  const [isConfirmingEndDay, setIsConfirmingEndDay] = useState(false);
  const [actionError, setActionError] = useState("");

  const isRunning = state.isActive && !staleTimer;
  const hasPriorSessionToday = Boolean(
    todayKey &&
      !state.isActive &&
      state.startTime &&
      state.logs.length > 0 &&
      localDateKey(state.startTime) === todayKey,
  );

  // ── Punch (button + Alt+P) ────────────────────────────────────────────────

  const handlePunch = useCallback(() => {
    const r = punchToggle();
    setActionError(r.success || r.ignored ? "" : (r.error ?? "Punch failed."));
  }, [punchToggle]);

  useEffect(() => {
    if (!isRunning) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.code !== "KeyP") return;
      if (isTypingTarget(e.target) || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      handlePunch();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isRunning, handlePunch]);

  // ── Session delete with undo ──────────────────────────────────────────────

  const pendingDeleteRef = useRef<{ punchIn: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ punchIn: number; label: string } | null>(null);

  const commitPendingDelete = useCallback(
    (keepalive = false) => {
      const pending = pendingDeleteRef.current;
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingDeleteRef.current = null;
      deleteSession(pending.punchIn, { keepalive });
      setPendingDelete(null);
    },
    [deleteSession],
  );

  const requestDelete = useCallback(
    (row: SessionRow, index: number) => {
      commitPendingDelete(); // only one pending delete at a time
      const timer = setTimeout(() => commitPendingDelete(), UNDO_MS);
      pendingDeleteRef.current = { punchIn: row.punchIn, timer };
      setPendingDelete({ punchIn: row.punchIn, label: `Session ${index + 1} deleted` });
    },
    [commitPendingDelete],
  );

  const undoDelete = useCallback(() => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setPendingDelete(null);
  }, []);

  // A pending delete is committed when the page goes away (keepalive fetches
  // survive unload) or the dashboard unmounts.
  useEffect(() => {
    const onPageHide = () => commitPendingDelete(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      commitPendingDelete(true);
    };
  }, [commitPendingDelete]);

  const handleEdit = useCallback((row: SessionRow, index: number) => setEditing({ row, index }), []);
  const openOtModal = useCallback(() => setShowOtMilestonesModal(true), []);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleStartDay = (entryTime: string): string | null => {
    const r = startDay(workHours, workMinutes, breakMinutes, entryTime);
    return r.success || r.ignored ? null : (r.error ?? "Could not start the timer.");
  };

  const handleAddBreak = (punchOutStr: string, punchInStr: string): string | null => {
    const ref = state.startTime ?? serverNow();
    const r = addHistoricalBreak(timeStrToMs(punchOutStr, ref), timeStrToMs(punchInStr, ref));
    if (!r.success) return r.error ?? "Failed to add break.";
    setShowBreakModal(false);
    return null;
  };

  const handlePunchAtTime = (timeStr: string): string | null => {
    const expected = punchTimeModal === "out" ? "working" : "break";
    if (state.status !== expected) {
      return expected === "working" ? "You are not currently working." : "You are not currently on break.";
    }
    const ms = timeStrToMs(timeStr, state.startTime ?? serverNow());
    if (ms > serverNow()) return "That time is in the future.";
    const r = punchToggle(ms);
    if (!r.success) return r.error ?? "Failed to save the punch.";
    setPunchTimeModal(null);
    return null;
  };

  const handleEditSubmit = (inStr: string, outStr: string | null): string | null => {
    if (!editing) return null;
    const { row } = editing;
    const r = updateSession(
      row.punchIn,
      timeStrToMs(inStr, row.punchIn),
      outStr ? timeStrToMs(outStr, row.punchIn) : null,
    );
    if (!r.success) return r.error ?? "Failed to update the session.";
    setEditing(null);
    return null;
  };

  // ── Render ────────────────────────────────────────────────────────────────

  let content: React.ReactNode;
  if (staleTimer) {
    content = <StaleTimerPanel info={staleTimer} timeFormat={timeFormat} onClose={terminatePreviousTimer} />;
  } else if (!state.isActive) {
    content = (
      <StartDayCard
        mode={hasPriorSessionToday ? "resume" : "new"}
        state={state}
        timeFormat={timeFormat}
        workHours={workHours}
        workMinutes={workMinutes}
        breakMinutes={breakMinutes}
        isPunching={isPunching}
        onStart={handleStartDay}
        onClearToday={() => setIsConfirmingClearToday(true)}
      />
    );
  } else {
    const isWorking = state.status === "working";
    content = (
      <div className="dashboard-grid">
        {/* LEFT: Timer card */}
        <div className="glass-card dashboard-card animate-in">
          <div className="dash-header">
            <div style={{ display: "flex", alignItems: "center" }}>
              <span className={`status-badge ${isWorking ? "working" : "on-break"}`} role="status" aria-live="polite">
                {isWorking ? (
                  <>
                    <RiRecordCircleFill size={14} /> Working
                  </>
                ) : (
                  <>
                    <RiPauseCircleFill size={14} /> On Break
                  </>
                )}
              </span>
            </div>
            <LiveClock timeFormat={timeFormat} />
          </div>

          <TimerHero state={state} timeFormat={timeFormat} />

          <div className="sync-status">
            <span className={`sync-dot ${isSyncing ? "syncing" : ""}`} />
            <span>
              {isSyncing ? "Syncing handshake..." : syncStatusText || "Auto-sync active"}
              {lastSynced && <> · Last synced {formatClockTime(lastSynced, timeFormat)}</>}
            </span>
            <button
              type="button"
              className="btn-sync-now"
              onClick={() => void syncHandshake(true)}
              disabled={isSyncing}
              title="Synchronize server & local time (handshake)"
            >
              <RiRefreshLine size={13} className={isSyncing ? "spinning" : ""} />
              <span>Sync Now</span>
            </button>
          </div>

          <StatsGrid state={state} timeFormat={timeFormat} />

          {actionError && (
            <div className="auth-error" role="alert">
              {actionError}
            </div>
          )}

          <div className="punch-actions">
            {isWorking ? (
              <>
                <button
                  type="button"
                  onClick={handlePunch}
                  className="btn-punch-out btn-full"
                  disabled={isPunching}
                  aria-keyshortcuts={PUNCH_SHORTCUT}
                  title={`Punch out now (${PUNCH_SHORTCUT})`}
                >
                  <RiPauseFill size={20} /> Punch Out (Now)
                  <kbd className="kbd-hint" aria-hidden="true">
                    {PUNCH_SHORTCUT}
                  </kbd>
                </button>
                <button type="button" onClick={() => setPunchTimeModal("out")} className="btn-late-punchin btn-full">
                  <RiTimeLine size={20} /> I Already Stopped — Set Time
                </button>
                <button type="button" onClick={() => setShowBreakModal(true)} className="btn-break btn-full">
                  <RiCupLine size={20} /> Add Break Entry
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePunch}
                  className="btn-punch-in btn-full"
                  disabled={isPunching}
                  aria-keyshortcuts={PUNCH_SHORTCUT}
                  title={`Punch in now (${PUNCH_SHORTCUT})`}
                >
                  <RiPlayFill size={20} /> Punch In (Now)
                  <kbd className="kbd-hint" aria-hidden="true">
                    {PUNCH_SHORTCUT}
                  </kbd>
                </button>
                <button type="button" onClick={() => setPunchTimeModal("in")} className="btn-late-punchin btn-full">
                  <RiTimeLine size={20} /> I Already Resumed — Set Time
                </button>
              </>
            )}
          </div>

          <div className="danger-zone">
            <div className="danger-zone-header">
              <div className="danger-zone-title-wrap">
                <RiErrorWarningLine size={18} />
                <span className="danger-zone-title">Danger Zone</span>
              </div>
              <button
                type="button"
                onClick={() => setIsConfirmingClearToday(true)}
                className="btn-danger-icon"
                title="Clear Today's Logs"
                aria-label="Clear today's logs"
              >
                <RiDeleteBinLine size={16} />
              </button>
            </div>
            <div className="danger-actions">
              <button type="button" onClick={() => setIsConfirmingEndDay(true)} className="btn-danger">
                <RiFlagLine size={18} /> End Day
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT: Sessions, note, notifications */}
        <div className="dashboard-sidebar">
          <SessionPanel
            logs={state.logs}
            status={state.status}
            timeFormat={timeFormat}
            hiddenPunchIn={pendingDelete?.punchIn ?? null}
            onEdit={handleEdit}
            onDelete={requestDelete}
            onOpenOtModal={openOtModal}
          />
          <DailyNoteCard />
          <TodayNotificationsCard
            customNotifications={state.customNotifications || []}
            timeFormat={timeFormat}
            addCustomNotification={addCustomNotification}
            deleteCustomNotification={deleteCustomNotification}
          />
        </div>
      </div>
    );
  }

  return (
    <>
      {punchTimeModal && (
        <PunchTimeModal mode={punchTimeModal} onClose={() => setPunchTimeModal(null)} onSubmit={handlePunchAtTime} />
      )}
      {showBreakModal && <AddBreakModal onClose={() => setShowBreakModal(false)} onSubmit={handleAddBreak} />}
      {editing && (
        <EditSessionModal
          session={editing.row}
          index={editing.index}
          onClose={() => setEditing(null)}
          onSubmit={handleEditSubmit}
        />
      )}
      {showOtMilestonesModal && (
        <OtMilestonesModal onClose={() => setShowOtMilestonesModal(false)} state={state} timeFormat={timeFormat} />
      )}

      <div className={`main-content${isRunning ? " dashboard-page" : ""}`}>
        <div className="dashboard-sync-strip">
          <OfflineBanner />
        </div>
        {content}
      </div>

      {pendingDelete && (
        <UndoToast message={`${pendingDelete.label}`} durationMs={UNDO_MS} onUndo={undoDelete} />
      )}

      {isConfirmingClearToday && (
        <ConfirmationModal
          title="Clear Today's Logs"
          message="Are you sure you want to clear ALL work logs for today? This cannot be undone."
          confirmText="Clear Today"
          confirmBtnClass="btn-danger"
          onClose={() => setIsConfirmingClearToday(false)}
          onConfirm={() => {
            void clearToday();
            setIsConfirmingClearToday(false);
          }}
        />
      )}

      {isConfirmingEndDay && (
        <ConfirmationModal
          title="End Work Day"
          message="Are you sure you want to end your work day? If you restart the timer again today, you will resume from this state and the time away will count as break."
          confirmText="End Day"
          confirmBtnClass="btn-danger"
          onClose={() => setIsConfirmingEndDay(false)}
          onConfirm={() => {
            const r = endDay();
            setActionError(r.success || r.ignored ? "" : (r.error ?? "Could not end the day."));
            setIsConfirmingEndDay(false);
          }}
        />
      )}
    </>
  );
}
