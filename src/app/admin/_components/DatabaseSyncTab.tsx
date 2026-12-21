"use client";

import { useId, useState } from "react";
import { RiCheckLine, RiDatabase2Line, RiErrorWarningLine, RiRefreshLine } from "@remixicon/react";
import { addDaysToKey, localDateKey } from "@/lib/time";
import SyncConfirmModal from "./modals/SyncConfirmModal";
import type { SyncDirection, SyncMode, SyncResponseData } from "./types";

export default function DatabaseSyncTab() {
  const ids = useId();
  const [direction, setDirection] = useState<SyncDirection>("prod-to-dev");
  const [syncMode, setSyncMode] = useState<SyncMode>("24h");

  // Default custom range: yesterday → today (local calendar days)
  const [startDate, setStartDate] = useState(() => addDaysToKey(localDateKey(), -1));
  const [endDate, setEndDate] = useState(() => localDateKey());

  const [loading, setLoading] = useState(false);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error" | "";
    text: string;
    details?: SyncResponseData;
  }>({ type: "", text: "" });

  const handleSyncTrigger = () => {
    if (syncMode === "range" && startDate && endDate && startDate > endDate) {
      setStatus({ type: "error", text: "Start date cannot be after end date." });
      return;
    }
    setIsConfirmModalOpen(true);
  };

  const executeSync = async () => {
    setIsConfirmModalOpen(false);
    setLoading(true);
    setStatus({ type: "", text: "" });

    try {
      const payload: {
        direction: SyncDirection;
        fullSync: boolean;
        startDate?: string;
        endDate?: string;
      } = {
        direction,
        fullSync: syncMode === "full",
      };

      if (syncMode === "range") {
        payload.startDate = startDate;
        payload.endDate = endDate;
      }

      const res = await fetch("/api/cron/sync-db", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data: SyncResponseData = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));

      if (!res.ok || data.error) {
        setStatus({
          type: "error",
          text: data.error || "Database synchronization failed",
          details: data,
        });
      } else {
        setStatus({
          type: "success",
          text: data.message || "Database synchronization completed successfully!",
          details: data,
        });
      }
    } catch (err: unknown) {
      setStatus({
        type: "error",
        text: "Failed to communicate with sync endpoint",
        details: { details: err instanceof Error ? err.message : String(err) },
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="glass-card animate-in" style={{ padding: "32px", maxWidth: "800px" }}>
      <div style={{ marginBottom: "24px" }}>
        <h2
          style={{
            fontSize: "1.5rem",
            marginBottom: "8px",
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <RiDatabase2Line size={24} color="var(--accent-primary)" />
          Database Sync & Migration
        </h2>
        <p className="text-muted">
          Migrate data between Production and Development databases with customizable range options.
        </p>
      </div>

      {status.text && (
        <div
          className={`dm-message dm-message-${status.type}`}
          role={status.type === "error" ? "alert" : "status"}
          style={{
            marginBottom: "24px",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600 }}>
            {status.type === "error" ? <RiErrorWarningLine size={20} /> : <RiCheckLine size={20} />}
            {status.text}
          </div>
          {status.details?.details && (
            <div style={{ fontSize: "0.85rem", opacity: 0.9 }}>{status.details.details}</div>
          )}
          {status.details?.syncedCounts && (
            <div
              style={{
                marginTop: "8px",
                padding: "12px",
                background: "rgba(0,0,0,0.1)",
                borderRadius: "8px",
                width: "100%",
                fontSize: "0.85rem",
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: "6px" }}>Synced Records Summary:</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "8px" }}>
                <div>👥 Users: {status.details.syncedCounts.users}</div>
                <div>⏱️ Work Logs: {status.details.syncedCounts.workLogs}</div>
                <div>⌛ Timer States: {status.details.syncedCounts.timerStates}</div>
                <div>📝 Day Notes: {status.details.syncedCounts.dayNotes}</div>
                <div>🎉 Holidays: {status.details.syncedCounts.holidays}</div>
                <div>🏖️ User Holidays: {status.details.syncedCounts.userHolidays}</div>
                <div>📅 Weekend Policies: {status.details.syncedCounts.weekendPolicies}</div>
                <div>👤 User Weekend: {status.details.syncedCounts.userWeekendPolicies}</div>
                <div>🔔 Notifications: {status.details.syncedCounts.notifications}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sync Direction Selection */}
      <div className="form-group" style={{ marginBottom: "28px" }}>
        <p id={`${ids}-dir`} className="admin-group-label" style={{ fontWeight: 600, fontSize: "0.95rem", display: "block", marginBottom: "12px" }}>
          1. Select Sync Direction
        </p>
        <div role="group" aria-labelledby={`${ids}-dir`} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
          <button
            type="button"
            aria-pressed={direction === "prod-to-dev"}
            onClick={() => setDirection("prod-to-dev")}
            style={{
              font: "inherit",
              color: "inherit",
              textAlign: "left",
              width: "100%",
              padding: "16px",
              borderRadius: "12px",
              border: "2px solid",
              borderColor: direction === "prod-to-dev" ? "var(--accent-primary)" : "var(--card-border)",
              background: direction === "prod-to-dev" ? "rgba(99, 102, 241, 0.08)" : "var(--input-bg)",
              cursor: "pointer",
              transition: "all 0.2s ease",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "1rem", color: "var(--text-main)", marginBottom: "4px" }}>
              Prod → Dev
            </div>
            <div style={{ fontSize: "0.85rem" }} className="text-muted">
              Copy live production data to development/backup database
            </div>
          </button>

          <button
            type="button"
            aria-pressed={direction === "dev-to-prod"}
            onClick={() => setDirection("dev-to-prod")}
            style={{
              font: "inherit",
              color: "inherit",
              textAlign: "left",
              width: "100%",
              padding: "16px",
              borderRadius: "12px",
              border: "2px solid",
              borderColor: direction === "dev-to-prod" ? "var(--accent-primary)" : "var(--card-border)",
              background: direction === "dev-to-prod" ? "rgba(99, 102, 241, 0.08)" : "var(--input-bg)",
              cursor: "pointer",
              transition: "all 0.2s ease",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "1rem", color: "var(--text-main)", marginBottom: "4px" }}>
              Dev → Prod
            </div>
            <div style={{ fontSize: "0.85rem" }} className="text-muted">
              Copy dev/backup database data to production database
            </div>
          </button>
        </div>
      </div>

      {/* Sync Scope Selection */}
      <div className="form-group" style={{ marginBottom: "28px" }}>
        <p id={`${ids}-scope`} className="admin-group-label" style={{ fontWeight: 600, fontSize: "0.95rem", display: "block", marginBottom: "12px" }}>
          2. Select Date Range Scope
        </p>
        <div role="group" aria-labelledby={`${ids}-scope`} style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginBottom: "16px" }}>
          {[
            { id: "24h" as const, label: "Last 24 Hours (Default)" },
            { id: "range" as const, label: "Custom Date Range" },
            { id: "full" as const, label: "Full Database Sync" },
          ].map((mode) => (
            <button
              key={mode.id}
              type="button"
              aria-pressed={syncMode === mode.id}
              onClick={() => setSyncMode(mode.id)}
              className={syncMode === mode.id ? "btn-primary" : "btn-secondary"}
              style={{ padding: "10px 18px", fontSize: "0.9rem" }}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {syncMode === "range" && (
          <div
            className="animate-in"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "16px",
              padding: "16px",
              borderRadius: "12px",
              border: "1px solid var(--card-border)",
              background: "var(--input-bg)",
            }}
          >
            <div>
              <label htmlFor={`${ids}-start`} style={{ fontSize: "0.85rem", fontWeight: 600, display: "block", marginBottom: "6px" }}>
                Start Date
              </label>
              <input
                id={`${ids}-start`}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid var(--card-border)",
                  background: "var(--bg-main)",
                  color: "var(--text-main)",
                }}
              />
            </div>
            <div>
              <label htmlFor={`${ids}-end`} style={{ fontSize: "0.85rem", fontWeight: 600, display: "block", marginBottom: "6px" }}>
                End Date
              </label>
              <input
                id={`${ids}-end`}
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid var(--card-border)",
                  background: "var(--bg-main)",
                  color: "var(--text-main)",
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Action Button */}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={handleSyncTrigger}
          className="btn-primary"
          disabled={loading}
          style={{
            padding: "12px 28px",
            fontSize: "1rem",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          {loading ? (
            <>
              <span className="spinner" style={{ width: "20px", height: "20px" }}></span>
              Syncing Database...
            </>
          ) : (
            <>
              <RiRefreshLine size={20} />
              Trigger One-Click Sync
            </>
          )}
        </button>
      </div>

      {isConfirmModalOpen && (
        <SyncConfirmModal
          direction={direction}
          syncMode={syncMode}
          startDate={startDate}
          endDate={endDate}
          onClose={() => setIsConfirmModalOpen(false)}
          onConfirm={executeSync}
          isLoading={loading}
        />
      )}
    </div>
  );
}
