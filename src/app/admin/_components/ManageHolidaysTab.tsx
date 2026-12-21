"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { RiCheckLine, RiErrorWarningLine } from "@remixicon/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { readError, type AdminHoliday, type InlineMessage } from "./types";

function StatusMessage({ status }: { status: InlineMessage }) {
  if (!status) return null;
  return (
    <div
      className={`dm-message dm-message-${status.type}`}
      role={status.type === "error" ? "alert" : "status"}
      style={{ marginBottom: "20px" }}
    >
      {status.type === "error" ? (
        <RiErrorWarningLine size={18} aria-hidden="true" />
      ) : (
        <RiCheckLine size={18} aria-hidden="true" />
      )}{" "}
      {status.text}
    </div>
  );
}

export default function ManageHolidaysTab() {
  const ids = useId();
  const [holidays, setHolidays] = useState<AdminHoliday[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState<"full" | "partial">("full");
  const [durationHours, setDurationHours] = useState(0);
  const [durationMinutesStr, setDurationMinutesStr] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [holidayStatus, setHolidayStatus] = useState<InlineMessage>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminHoliday | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Weekend policy state
  const [saturdayRule, setSaturdayRule] = useState("alternate_135");
  const [sundayOff, setSundayOff] = useState(true);
  const [customSaturdays, setCustomSaturdays] = useState<number[]>([]);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyStatus, setPolicyStatus] = useState<InlineMessage>(null);

  const fetchHolidays = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/holidays");
      const data = await res.json();
      if (res.ok && Array.isArray(data)) setHolidays(data);
      else setHolidayStatus({ type: "error", text: data?.error || "Failed to load holidays." });
    } catch {
      setHolidayStatus({ type: "error", text: "Failed to load holidays." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/holidays")
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && Array.isArray(data)) setHolidays(data);
        else setHolidayStatus({ type: "error", text: data?.error || "Failed to load holidays." });
      })
      .catch(() => {
        if (!cancelled) setHolidayStatus({ type: "error", text: "Failed to load holidays." });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    fetch("/api/admin/weekend-policy")
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data) {
          setSundayOff(data.sundayOff ?? true);
          setSaturdayRule(data.saturdayRule || "alternate_135");
          setCustomSaturdays(data.customSaturdays || []);
        }
      })
      .catch(() => {
        if (!cancelled) setPolicyStatus({ type: "error", text: "Failed to load the weekend policy." });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDate("");
    setType("full");
    setDurationHours(0);
    setDurationMinutesStr(0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setHolidayStatus(null);
    const durationMinutes = type === "full" ? null : durationHours * 60 + durationMinutesStr;
    if (durationMinutes !== null && (durationMinutes < 1 || durationMinutes > 1440)) {
      setHolidayStatus({ type: "error", text: "A partial-day holiday needs a duration between 1 minute and 24 hours." });
      return;
    }
    setLoading(true);
    const wasEditing = Boolean(editingId);

    try {
      const url = editingId ? `/api/admin/holidays/${editingId}` : "/api/admin/holidays";
      const method = editingId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, date, durationMinutes }),
      });

      if (res.ok) {
        resetForm();
        setHolidayStatus({ type: "success", text: wasEditing ? "Holiday updated." : "Holiday added." });
        await fetchHolidays();
      } else {
        setHolidayStatus({
          type: "error",
          text: await readError(res, wasEditing ? "Failed to update holiday." : "Failed to create holiday."),
        });
      }
    } catch {
      setHolidayStatus({ type: "error", text: wasEditing ? "Error updating holiday." : "Error creating holiday." });
    } finally {
      setLoading(false);
    }
  };

  const handleEditClick = (h: AdminHoliday) => {
    setHolidayStatus(null);
    setEditingId(h.id);
    setName(h.name);
    setDate(h.date ? h.date.split("T")[0] : "");
    if (h.durationMinutes === null) {
      setType("full");
      setDurationHours(0);
      setDurationMinutesStr(0);
    } else {
      setType("partial");
      setDurationHours(Math.floor(h.durationMinutes / 60));
      setDurationMinutesStr(h.durationMinutes % 60);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const { id, name: holidayName } = pendingDelete;
    setIsDeleting(true);
    setHolidayStatus(null);
    try {
      const res = await fetch(`/api/admin/holidays/${id}`, { method: "DELETE" });
      if (res.ok) {
        if (editingId === id) resetForm();
        setHolidayStatus({ type: "success", text: `Deleted “${holidayName}”.` });
        await fetchHolidays();
      } else {
        setHolidayStatus({ type: "error", text: await readError(res, "Failed to delete holiday.") });
      }
    } catch {
      setHolidayStatus({ type: "error", text: "Failed to delete holiday." });
    } finally {
      setIsDeleting(false);
      setPendingDelete(null);
    }
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    setPolicyStatus(null);
    try {
      const res = await fetch("/api/admin/weekend-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sundayOff, saturdayRule, customSaturdays }),
      });
      if (res.ok) setPolicyStatus({ type: "success", text: "Weekend policy saved successfully!" });
      else setPolicyStatus({ type: "error", text: await readError(res, "Failed to update policy.") });
    } catch {
      setPolicyStatus({ type: "error", text: "Error saving policy." });
    } finally {
      setSavingPolicy(false);
    }
  };

  if (loading && holidays.length === 0)
    return (
      <div className="page-loader">
        <div className="loader-spinner" />
      </div>
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Global Weekend Policy Card */}
      <div className="glass-card animate-in">
        <h2 style={{ fontSize: "1.3rem", fontWeight: 700, marginBottom: "4px" }}>Global Weekend Off Policy</h2>
        <p className="text-muted" style={{ marginBottom: "20px", fontSize: "0.9rem" }}>
          Configure the company-wide weekend off policy for users following server settings.
        </p>

        <StatusMessage status={policyStatus} />

        <form className="manage-holidays-form" onSubmit={savePolicy}>
          <div className="form-group" style={{ marginBottom: "16px" }}>
            <label htmlFor={`${ids}-satrule`} style={{ display: "block", marginBottom: "8px" }}>
              Saturday Off Rule
            </label>
            <select
              id={`${ids}-satrule`}
              value={saturdayRule}
              onChange={(e) => {
                setSaturdayRule(e.target.value);
                if (e.target.value !== "custom") setCustomSaturdays([]);
              }}
              style={{
                width: "100%",
                padding: "10px 14px",
                borderRadius: "10px",
                border: "1px solid var(--card-border)",
                background: "var(--input-bg)",
                color: "var(--text-main)",
                fontSize: "0.95rem",
                minHeight: "44px",
                outline: "none",
              }}
            >
              <option value="all">Every Saturday Off</option>
              <option value="none">No Saturdays Off</option>
              <option value="alternate_135">1st, 3rd &amp; 5th Saturdays Off</option>
              <option value="alternate_24">2nd &amp; 4th Saturdays Off</option>
              <option value="custom">Custom Saturdays (select week #)</option>
            </select>
          </div>

          {saturdayRule === "custom" && (
            <fieldset className="form-group" style={{ marginTop: "16px", marginBottom: "16px", border: "none", padding: 0 }}>
              <legend className="admin-group-label" style={{ display: "block", marginBottom: "10px" }}>Select Off Saturdays (Week # of Month)</legend>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
                {[1, 2, 3, 4, 5].map((w) => (
                  <label
                    key={w}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1px solid var(--card-border)",
                      background: customSaturdays.includes(w) ? "rgba(99, 102, 241, 0.15)" : "var(--input-bg)",
                      borderColor: customSaturdays.includes(w) ? "var(--accent-primary)" : "var(--card-border)",
                      color: customSaturdays.includes(w) ? "var(--accent-primary)" : "var(--text-main)",
                      fontSize: "0.9rem",
                      fontWeight: 500,
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={customSaturdays.includes(w)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setCustomSaturdays((prev) => [...prev, w].sort());
                        } else {
                          setCustomSaturdays((prev) => prev.filter((v) => v !== w));
                        }
                      }}
                      style={{ width: "auto", margin: 0, cursor: "pointer" }}
                    />
                    Week {w} Saturday
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="form-actions" style={{ display: "flex", justifyContent: "flex-end", marginTop: "20px" }}>
            <button
              type="submit"
              className="btn-primary"
              disabled={savingPolicy}
              style={{ padding: "10px 24px", fontSize: "0.95rem", fontWeight: 600 }}
            >
              {savingPolicy ? "Saving Policy..." : "Save Weekend Policy"}
            </button>
          </div>
        </form>
      </div>

      {/* Holidays List & Add Card */}
      <div className="glass-card animate-in">
        <h2>Manage Holidays</h2>
        <p className="text-muted" style={{ marginBottom: "20px" }}>
          Add global holidays that reflect on every user&apos;s calendar.
        </p>

        <StatusMessage status={holidayStatus} />

        <form onSubmit={handleSubmit} className="manage-holidays-form">
          <div className="holidays-form-row">
            <div className="form-group">
              <label htmlFor={`${ids}-name`}>Holiday Name</label>
              <input
                id={`${ids}-name`}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. New Year"
              />
            </div>
            <div className="form-group">
              <label htmlFor={`${ids}-date`}>Date</label>
              <input id={`${ids}-date`} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <div className="holidays-form-row">
            <div className="form-group">
              <label htmlFor={`${ids}-type`}>Type</label>
              <select
                id={`${ids}-type`}
                value={type}
                onChange={(e) => setType(e.target.value as "full" | "partial")}
              >
                <option value="full">Full Day (All work counts as OT)</option>
                <option value="partial">Partial Day (Custom Work Hours)</option>
              </select>
            </div>

            {type === "partial" && (
              <div className="form-group">
                <label htmlFor={`${ids}-dh`}>Holiday Duration</label>
                <div className="duration-inputs">
                  <input
                    id={`${ids}-dh`}
                    type="number"
                    min="0"
                    max="23"
                    value={durationHours}
                    onChange={(e) => setDurationHours(parseInt(e.target.value) || 0)}
                    placeholder="Hrs"
                    aria-label="Duration hours"
                  />
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={durationMinutesStr}
                    onChange={(e) => setDurationMinutesStr(parseInt(e.target.value) || 0)}
                    placeholder="Mins"
                    aria-label="Duration minutes"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="form-actions" style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            {editingId && (
              <button type="button" className="btn-secondary" onClick={resetForm} style={{ padding: "10px 20px" }}>
                Cancel
              </button>
            )}
            <button type="submit" className="btn-primary" disabled={loading} style={{ padding: "10px 20px" }}>
              {loading ? (editingId ? "Updating..." : "Adding...") : editingId ? "Update Holiday" : "Add Holiday"}
            </button>
          </div>
        </form>

        <table className="session-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Date</th>
              <th>Type</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {holidays.map((h) => (
              <tr key={h.id}>
                <td style={{ fontWeight: 600 }}>{h.name}</td>
                <td>
                  {(() => {
                    if (!h.date) return "";
                    const dateStr = h.date.split("T")[0];
                    if (!dateStr.includes("-")) return new Date(h.date).toLocaleDateString();
                    return dateStr;
                  })()}
                </td>
                <td>
                  {h.durationMinutes === null ? (
                    <span className="status-badge holiday-full">Full Day</span>
                  ) : (
                    <span className="status-badge holiday-partial">
                      Partial ({Math.floor(h.durationMinutes / 60)}h {h.durationMinutes % 60}m)
                    </span>
                  )}
                </td>
                <td>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "6px 12px", fontSize: "0.8rem" }}
                      onClick={() => handleEditClick(h)}
                      aria-label={`Edit ${h.name}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-delete-sm"
                      onClick={() => setPendingDelete(h)}
                      aria-label={`Delete ${h.name}`}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {holidays.length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", fontStyle: "italic", padding: "20px" }}>
                  No holidays found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pendingDelete && (
        <ConfirmationModal
          title="Delete Holiday"
          message={`Are you sure you want to delete the holiday: ${pendingDelete.name}?`}
          confirmText="Delete"
          confirmBtnClass="btn-modal-danger"
          onClose={() => setPendingDelete(null)}
          onConfirm={confirmDelete}
          isLoading={isDeleting}
        />
      )}
    </div>
  );
}
