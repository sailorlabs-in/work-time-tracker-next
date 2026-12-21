"use client";

import { RiDatabase2Line } from "@remixicon/react";
import AdminModal from "./AdminModal";
import type { SyncDirection, SyncMode } from "../types";

export default function SyncConfirmModal({
  direction,
  syncMode,
  startDate,
  endDate,
  onClose,
  onConfirm,
  isLoading,
}: {
  direction: SyncDirection;
  syncMode: SyncMode;
  startDate: string;
  endDate: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  isLoading: boolean;
}) {
  const dirLabel = direction === "prod-to-dev" ? "Production → Development" : "Development → Production";

  const modeLabel =
    syncMode === "24h"
      ? "Last 24 Hours Data"
      : syncMode === "range"
        ? `Custom Range (${startDate} to ${endDate})`
        : "FULL Database (All records)";

  const isFull = syncMode === "full";

  return (
    <AdminModal
      onClose={onClose}
      busy={isLoading}
      cardStyle={{ maxWidth: "480px", padding: "26px" }}
      header={(titleId) => (
        <div
          className="modal-header confirmation-modal-header"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: "40px",
              height: "40px",
              borderRadius: "50%",
              background: isFull ? "rgba(239, 68, 68, 0.15)" : "rgba(59, 130, 246, 0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: isFull ? "#ef4444" : "var(--accent-primary)",
              flexShrink: 0,
            }}
          >
            <RiDatabase2Line size={24} />
          </div>
          <div style={{ textAlign: "left" }}>
            <h2 id={titleId} style={{ fontSize: "1.2rem", margin: 0 }}>
              Database Synchronization
            </h2>
            <p className="text-muted" style={{ fontSize: "0.85rem", margin: "2px 0 0 0" }}>
              Confirm data migration
            </p>
          </div>
        </div>
      )}
    >
      <div className="modal-body confirmation-modal-body" style={{ textAlign: "left", padding: "8px 0" }}>
        <p style={{ margin: "0 0 14px 0", fontSize: "0.95rem" }}>
          Are you sure you want to trigger database synchronization?
        </p>

        <div
          style={{
            padding: "12px 14px",
            borderRadius: "8px",
            background: "var(--card-bg-light, rgba(255,255,255,0.04))",
            border: "1px solid var(--card-border)",
            marginBottom: "14px",
            fontSize: "0.88rem",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "8px",
            }}
          >
            <span className="text-muted">Direction:</span>
            <strong style={{ color: "var(--text-main)" }}>{dirLabel}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="text-muted">Scope:</span>
            <span style={{ fontWeight: 600 }}>{modeLabel}</span>
          </div>
        </div>

        {isFull ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(239, 68, 68, 0.08)",
              border: "1px solid rgba(239, 68, 68, 0.25)",
              color: "var(--text-main)",
              fontSize: "0.85rem",
              lineHeight: 1.45,
            }}
          >
            ⚠️ <strong>WARNING:</strong> Full sync will overwrite target database tables!
          </div>
        ) : (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(59, 130, 246, 0.08)",
              border: "1px solid rgba(59, 130, 246, 0.25)",
              color: "var(--text-main)",
              fontSize: "0.85rem",
              lineHeight: 1.45,
            }}
          >
            ℹ️ This will migrate matching records into the target database.
          </div>
        )}
      </div>

      <div
        className="modal-footer confirmation-modal-footer"
        style={{
          display: "flex",
          justifyContent: "flex-end",
          gap: "10px",
          marginTop: "20px",
        }}
      >
        <button type="button" className="btn-secondary" onClick={onClose} disabled={isLoading}>
          Cancel
        </button>
        <button
          type="button"
          className={isFull ? "btn-modal-danger" : "btn-primary"}
          onClick={onConfirm}
          disabled={isLoading}
        >
          {isLoading ? "Syncing..." : isFull ? "Confirm Full Sync" : "Confirm Sync"}
        </button>
      </div>
    </AdminModal>
  );
}
