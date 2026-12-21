"use client";

import React, { useState } from "react";
import {
  RiNotification3Line,
  RiTimeLine,
  RiCheckLine,
  RiRocketLine,
  RiCupLine,
  RiDeleteBinLine,
} from "@remixicon/react";
import type { CustomNotification } from "@/types/timer";
import { formatClockTime } from "@/lib/time";

type NotifType = CustomNotification["type"];

const DEFAULT_VALUE: Record<NotifType, string> = {
  time: "18:00",
  complete: "08:00",
  overtime: "01:00",
  punch_out: "00:15",
};

/** "18:00" → "06:00 PM" / "18:00" following the user's preference. */
function formatAlertClock(value: string, timeFormat: "12h" | "24h"): string {
  const [h, m] = value.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return value;
  return formatClockTime(new Date(2000, 0, 1, h, m), timeFormat);
}

interface TodayNotificationsCardProps {
  customNotifications: CustomNotification[];
  timeFormat: "12h" | "24h";
  addCustomNotification: (type: NotifType, value: string, title?: string) => void;
  deleteCustomNotification: (id: string) => void;
}

export default function TodayNotificationsCard({
  customNotifications,
  timeFormat,
  addCustomNotification,
  deleteCustomNotification,
}: TodayNotificationsCardProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newNotifType, setNewNotifType] = useState<NotifType>("time");
  const [newNotifValue, setNewNotifValue] = useState(DEFAULT_VALUE.time);
  const [newNotifTitle, setNewNotifTitle] = useState("");
  const [formError, setFormError] = useState("");

  const resetForm = () => {
    // Reset to the default for the selected type so the next add works.
    setNewNotifValue(DEFAULT_VALUE[newNotifType]);
    setNewNotifTitle("");
    setFormError("");
    setShowAddForm(false);
  };

  const handleAddNotificationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNotifValue) {
      setFormError("Value is required.");
      return;
    }
    if (
      newNotifType === "complete" ||
      newNotifType === "overtime" ||
      newNotifType === "punch_out"
    ) {
      const parts = newNotifValue.split(":");
      if (
        parts.length !== 2 ||
        isNaN(Number(parts[0])) ||
        isNaN(Number(parts[1]))
      ) {
        setFormError("Format must be HH:MM.");
        return;
      }
    }
    addCustomNotification(
      newNotifType,
      newNotifValue,
      newNotifType === "time" ? newNotifTitle || "Clock Time Alert" : undefined,
    );
    resetForm();
  };

  return (
    <div className="notes-card glass-card animate-in">
      <div className="notif-header">
        <div className="notif-header-left">
          <span className="notes-header-icon">
            <RiNotification3Line size={20} />
          </span>
          <span className="notes-title">Today&apos;s Notifications</span>
        </div>
        {!showAddForm && (
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            className="btn-add-alert"
          >
            + Add Alert
          </button>
        )}
      </div>
      <div className="notif-body">
        {showAddForm && (
          <form
            onSubmit={handleAddNotificationSubmit}
            className="notif-add-form"
          >
            {formError && (
              <div className="notif-form-error" role="alert">
                {formError}
              </div>
            )}

            <div className="form-group">
              <label htmlFor="notifType">Alert Type</label>
              <select
                id="notifType"
                className="notif-select"
                value={newNotifType}
                onChange={(e) => {
                  const type = e.target.value as NotifType;
                  setNewNotifType(type);
                  setFormError("");
                  setNewNotifValue(DEFAULT_VALUE[type]);
                }}
              >
                <option value="time">Notify me at (local time)</option>
                <option value="complete">
                  Notify when completed (duration)
                </option>
                <option value="overtime">
                  Notify when Overtime reaches (duration)
                </option>
                <option value="punch_out">
                  Notify when Punched Out for more than
                </option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="notifValue">
                {newNotifType === "time" ? "Clock Time" : "Duration (HH:MM)"}
              </label>
              <input
                id="notifValue"
                type={newNotifType === "time" ? "time" : "text"}
                placeholder={
                  newNotifType === "time" ? undefined : "e.g. 08:00 or 00:15"
                }
                value={newNotifValue}
                onChange={(e) => setNewNotifValue(e.target.value)}
                required
              />
            </div>

            {newNotifType === "time" && (
              <div className="form-group">
                <label htmlFor="notifTitle">Title / Reason</label>
                <input
                  id="notifTitle"
                  type="text"
                  placeholder="e.g. Go home, Standup meeting"
                  value={newNotifTitle}
                  onChange={(e) => setNewNotifTitle(e.target.value)}
                />
              </div>
            )}

            <div className="notif-form-actions">
              <button
                type="button"
                onClick={resetForm}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
              >
                Save Alert
              </button>
            </div>
          </form>
        )}

        {/* List of active/fired custom notifications */}
        <div className="notif-list">
          {customNotifications.length === 0 ? (
            <div className="notif-empty">
              No custom notifications set for today.
            </div>
          ) : (
            customNotifications.map((notif) => {
              let icon = <RiTimeLine size={16} className="stat-icon" />;
              let text = "";

              if (notif.type === "time") {
                icon = <RiTimeLine size={16} className="stat-icon" />;
                text = `Notify at ${formatAlertClock(notif.value, timeFormat)} for reason: ${notif.title || "Clock Time Alert"}`;
              } else if (notif.type === "complete") {
                icon = <RiCheckLine size={16} className="stat-icon stat-icon-success" />;
                text = `You completed your ${notif.value} time`;
              } else if (notif.type === "overtime") {
                icon = <RiRocketLine size={16} className="stat-icon stat-icon-warning" />;
                text = `You completed Overtime of ${notif.value} time`;
              } else if (notif.type === "punch_out") {
                icon = <RiCupLine size={16} className="stat-icon stat-icon-accent" />;
                text = `Notify when punched out more than ${notif.value} mins`;
              }

              return (
                <div
                  key={notif.id}
                  className={`notif-item ${notif.hasFired ? "fired" : ""}`}
                >
                  <div className="notif-item-content">
                    {icon}
                    <span className="notif-item-text" title={text}>
                      {text}
                    </span>
                    {notif.hasFired && (
                      <span className="notif-badge-fired">
                        Sent
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteCustomNotification(notif.id)}
                    className="notif-delete-btn"
                    title="Delete notification"
                    aria-label={`Delete notification: ${text}`}
                  >
                    <RiDeleteBinLine size={15} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
