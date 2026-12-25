"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { ConfirmationModal } from "@/components/ConfirmationModal";
import { enablePush, getPushDeviceStatus } from "@/lib/vibe-client";
import PushDeviceRow from "./PushDeviceRow";
import {
  RiUserSettingsLine,
  RiErrorWarningLine,
  RiCheckboxCircleLine,
  RiNotification3Line,
  RiLockPasswordLine,
  RiEyeOffLine,
  RiEyeLine,
  RiTimerLine,
  RiCalendarEventLine,
  RiGlobalLine,
  RiDeleteBinLine,
  RiEdit2Line,
} from "@remixicon/react";

type Message = { type: "" | "success" | "error"; text: string };

const MIN_PASSWORD_LENGTH = 8;

/** Pull a readable error message out of a failed JSON response. */
async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string" && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}

function showToast(message: string) {
  window.dispatchEvent(new CustomEvent("show-toast", { detail: { message } }));
}

function InlineMessage({ message }: { message: Message }) {
  if (!message.text) return null;
  return (
    <div
      className={`dm-message dm-message-${message.type}`}
      role={message.type === "error" ? "alert" : "status"}
      style={{ marginBottom: "16px" }}
    >
      {message.type === "error" ? (
        <RiErrorWarningLine className="dm-msg-icon" size={18} aria-hidden="true" />
      ) : (
        <RiCheckboxCircleLine className="dm-msg-icon" size={18} aria-hidden="true" />
      )}
      {message.text}
    </div>
  );
}

async function fetchUserHolidays() {
  const res = await fetch("/api/user/holidays");
  if (!res.ok) throw new Error(await readError(res, "Failed to load your holidays."));
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

export default function SettingsClient() {
  const { data: session, update: updateSession } = useSession();

  const [name, setName] = useState("");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notifyOnCompletion, setNotifyOnCompletion] = useState(true);
  const [notifyConstant, setNotifyConstant] = useState(false);
  const [notifyInterval, setNotifyInterval] = useState(30);
  const [timeFormat, setTimeFormat] = useState("12h");
  const [workHours, setWorkHours] = useState(8);
  const [workMinutes, setWorkMinutes] = useState(0);
  const [breakMinutes, setBreakMinutes] = useState(60);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [profileMessage, setProfileMessage] = useState({ type: "", text: "" });
  const [passwordMessage, setPasswordMessage] = useState({
    type: "",
    text: "",
  });

  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  // Timezone
  const [timezone, setTimezone] = useState("");

  // Events & Weekend Policy
  const [useServerPolicy, setUseServerPolicy] = useState(true);
  const [customSundayOff, setCustomSundayOff] = useState(true);
  const [customSaturdayRule, setCustomSaturdayRule] = useState("alternate_135");
  const [customSaturdays, setCustomSaturdays] = useState<number[]>([]);
  const [isSavingWeekendPolicy, setIsSavingWeekendPolicy] = useState(false);

  // Custom Holidays
  type UserHolidayItem = { id: string; name: string; date: string; durationMinutes: number | null };
  const [userHolidays, setUserHolidays] = useState<UserHolidayItem[]>([]);
  const [newHolName, setNewHolName] = useState("");
  const [newHolDate, setNewHolDate] = useState("");
  const [newHolType, setNewHolType] = useState<"full" | "partial">("full");
  const [newHolDurationH, setNewHolDurationH] = useState(0);
  const [newHolDurationM, setNewHolDurationM] = useState(0);
  const [editingHolId, setEditingHolId] = useState<string | null>(null);
  const [holidaysLoaded, setHolidaysLoaded] = useState(false);
  const isLoadingHolidays = !useServerPolicy && Boolean(session?.user) && !holidaysLoaded;
  const [isSavingHoliday, setIsSavingHoliday] = useState(false);
  const [policyMessage, setPolicyMessage] = useState<Message>({ type: "", text: "" });
  const [holidayMessage, setHolidayMessage] = useState<Message>({ type: "", text: "" });
  const [holidayToDelete, setHolidayToDelete] = useState<UserHolidayItem | null>(null);
  const [isDeletingHoliday, setIsDeletingHoliday] = useState(false);

  useEffect(() => {
    const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    async function fetchProfile() {
      if (!session?.user) return;
      try {
        const res = await fetch("/api/user/profile");
        if (res.ok) {
          const data = await res.json();
          setName(data.name || "");
          setNotificationsEnabled(data.notificationsEnabled ?? true);
          setNotifyOnCompletion(data.notifyOnCompletion ?? true);
          setNotifyConstant(data.notifyConstant ?? false);
          setNotifyInterval(data.notifyInterval ?? 30);
          setTimeFormat(data.timeFormat || "12h");
          setWorkHours(data.workHours ?? 8);
          setWorkMinutes(data.workMinutes ?? 0);
          setBreakMinutes(data.breakMinutes ?? 60);
          setTimezone(data.timezone || detectedTz || "");
          setUseServerPolicy(data.useServerPolicy ?? true);
        } else if (detectedTz) {
          setTimezone(detectedTz);
        }
      } catch (error) {
        console.error("Failed to load profile:", error);
        if (detectedTz) setTimezone(detectedTz);
      } finally {
        setIsLoadingProfile(false);
      }
    }
    fetchProfile();
  }, [session]);

  // Fetch custom weekend policy and holidays when useServerPolicy is toggled off
  useEffect(() => {
    if (!useServerPolicy && session?.user) {
      let cancelled = false;
      // Fetch user's custom weekend policy
      fetch("/api/user/weekend-policy")
        .then(async (r) => {
          if (!r.ok) throw new Error(await readError(r, "Failed to load your weekend policy."));
          return r.json();
        })
        .then((data) => {
          if (!cancelled && data) {
            setCustomSundayOff(data.sundayOff ?? true);
            setCustomSaturdayRule(data.saturdayRule || "alternate_135");
            setCustomSaturdays(data.customSaturdays || []);
          }
        })
        .catch((err: Error) => {
          if (!cancelled) {
            setPolicyMessage({ type: "error", text: err.message || "Failed to load your weekend policy." });
          }
        });

      // Fetch user's custom holidays (loading state is derived from holidaysLoaded)
      fetchUserHolidays()
        .then((list) => {
          if (!cancelled) setUserHolidays(list);
        })
        .catch((err: Error) => {
          if (!cancelled) setHolidayMessage({ type: "error", text: err.message });
        })
        .finally(() => {
          if (!cancelled) setHolidaysLoaded(true);
        });

      return () => {
        cancelled = true;
      };
    }
  }, [useServerPolicy, session]);

  const resetHolidayForm = () => {
    setEditingHolId(null);
    setNewHolName("");
    setNewHolDate("");
    setNewHolType("full");
    setNewHolDurationH(0);
    setNewHolDurationM(0);
  };

  const handleUseServerPolicyChange = async (checked: boolean) => {
    const previous = useServerPolicy;
    setUseServerPolicy(checked);
    setPolicyMessage({ type: "", text: "" });
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ useServerPolicy: checked }),
      });
      if (!res.ok) {
        setUseServerPolicy(previous);
        setPolicyMessage({ type: "error", text: await readError(res, "Failed to change the policy source.") });
        return;
      }
      showToast(checked ? "Using server policy" : "Using custom policy");
    } catch {
      setUseServerPolicy(previous);
      setPolicyMessage({ type: "error", text: "Network error — the policy source was not changed." });
    }
  };

  const handleSaveWeekendPolicy = async () => {
    setIsSavingWeekendPolicy(true);
    setPolicyMessage({ type: "", text: "" });
    try {
      const res = await fetch("/api/user/weekend-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sundayOff: customSundayOff,
          saturdayRule: customSaturdayRule,
          customSaturdays,
        }),
      });
      if (!res.ok) {
        setPolicyMessage({ type: "error", text: await readError(res, "Failed to save weekend policy.") });
        return;
      }
      setPolicyMessage({ type: "success", text: "Weekend policy saved." });
      showToast("Weekend policy saved!");
    } catch {
      setPolicyMessage({ type: "error", text: "Network error — failed to save weekend policy." });
    } finally {
      setIsSavingWeekendPolicy(false);
    }
  };

  const handleHolidaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolName || !newHolDate) return;
    const durationMinutes = newHolType === "full" ? null : newHolDurationH * 60 + newHolDurationM;
    if (durationMinutes !== null && (durationMinutes < 1 || durationMinutes > 1440)) {
      setHolidayMessage({ type: "error", text: "A partial-day holiday needs a duration between 1 minute and 24 hours." });
      return;
    }
    const wasEditing = Boolean(editingHolId);

    setIsSavingHoliday(true);
    setHolidayMessage({ type: "", text: "" });
    try {
      const res = await fetch(wasEditing ? `/api/user/holidays/${editingHolId}` : "/api/user/holidays", {
        method: wasEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newHolName, date: newHolDate, durationMinutes }),
      });
      if (!res.ok) {
        setHolidayMessage({ type: "error", text: await readError(res, "Failed to save holiday.") });
        return;
      }

      resetHolidayForm();
      setHolidayMessage({ type: "success", text: wasEditing ? "Holiday updated." : "Holiday added." });
      showToast(wasEditing ? "Holiday updated!" : "Holiday added!");
      try {
        setUserHolidays(await fetchUserHolidays());
      } catch (err) {
        setHolidayMessage({ type: "error", text: (err as Error).message });
      }
    } catch {
      setHolidayMessage({ type: "error", text: "Network error — failed to save holiday." });
    } finally {
      setIsSavingHoliday(false);
    }
  };

  const confirmDeleteHoliday = async () => {
    if (!holidayToDelete) return;
    const h = holidayToDelete;
    setIsDeletingHoliday(true);
    setHolidayMessage({ type: "", text: "" });
    try {
      const res = await fetch(`/api/user/holidays/${h.id}`, { method: "DELETE" });
      if (!res.ok) {
        setHolidayMessage({ type: "error", text: await readError(res, "Failed to delete holiday.") });
        return;
      }
      setUserHolidays((prev) => prev.filter((x) => x.id !== h.id));
      if (editingHolId === h.id) resetHolidayForm();
      setHolidayMessage({ type: "success", text: `Deleted “${h.name}”.` });
    } catch {
      setHolidayMessage({ type: "error", text: "Network error — failed to delete holiday." });
    } finally {
      setIsDeletingHoliday(false);
      setHolidayToDelete(null);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    setProfileMessage({ type: "", text: "" });

    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          notificationsEnabled,
          notifyOnCompletion,
          notifyConstant,
          notifyInterval,
          timeFormat,
          workHours,
          workMinutes,
          breakMinutes,
          timezone,
          useServerPolicy,
        }),
      });

      if (res.ok) {
        showToast("Profile updated successfully!");
        // Asks for permission if the user has not decided yet
        const email = session?.user?.email;
        if (notificationsEnabled && email && getPushDeviceStatus(email) === "off") {
          enablePush(email).catch((err) => console.error("[push] Could not turn on notifications:", err));
        }
      } else {
        setProfileMessage({
          type: "error",
          text: await readError(res, "Failed to update profile."),
        });
      }
    } catch {
      setProfileMessage({ type: "error", text: "Network error occurred." });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPassword(true);
    setPasswordMessage({ type: "", text: "" });

    if (newPassword !== confirmPassword) {
      setPasswordMessage({
        type: "error",
        text: "New passwords do not match.",
      });
      setIsSavingPassword(false);
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordMessage({
        type: "error",
        text: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
      setIsSavingPassword(false);
      return;
    }

    try {
      const res = await fetch("/api/user/password", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (res.ok) {
        // The change bumps sessionVersion, which invalidates every existing
        // session. Upgrade this one with the token so this tab stays signed in.
        const data = await res.json().catch(() => ({}));
        try {
          if (data?.sessionUpgradeToken) {
            await updateSession({ sessionUpgradeToken: data.sessionUpgradeToken });
          }
        } catch (err) {
          console.error("Failed to refresh session after password change:", err);
        }
        setPasswordMessage({
          type: "success",
          text: "Password changed successfully! Other signed-in devices will need to sign in again.",
        });
        showToast("Password changed successfully!");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setPasswordMessage({
          type: "error",
          text: await readError(res, "Failed to change password."),
        });
      }
    } catch {
      setPasswordMessage({ type: "error", text: "Network error occurred." });
    } finally {
      setIsSavingPassword(false);
    }
  };

  if (isLoadingProfile) {
    return (
      <div className="page-loader">
        <div className="loader-spinner" />
      </div>
    );
  }

  return (
    <div className="settings-container">
      <div className="settings-header">
        <h1>Account Settings</h1>
        <p>Manage your profile, password, and preferences</p>
      </div>

      <div className="settings-stack">
        
        {/* Profile Details Card */}
        <div className="glass-card settings-section animate-in">
          <div className="settings-section-header">
            <div className="title">
              <RiUserSettingsLine size={20} />
              <h2>Profile Details</h2>
            </div>
            <p>Your personal information and connected email address.</p>
          </div>

          <form onSubmit={handleProfileSubmit}>
            <div className="settings-section-body">
              {profileMessage.text && (
                <div className={`dm-message dm-message-${profileMessage.type}`} style={{ marginBottom: "16px" }}>
                  {profileMessage.type === "error" ? (
                    <RiErrorWarningLine className="dm-msg-icon" size={18} />
                  ) : (
                    <RiCheckboxCircleLine className="dm-msg-icon" size={18} />
                  )}
                  {profileMessage.text}
                </div>
              )}

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="email">Email</label>
                  <p>The email address associated with your account.</p>
                </div>
                <div className="settings-row-control">
                  <input
                    type="email"
                    id="email"
                    value={session?.user?.email || ""}
                    disabled
                    className="input-disabled"
                  />
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="name">Display Name</label>
                  <p>Your public-facing name across the application.</p>
                </div>
                <div className="settings-row-control">
                  <input
                    type="text"
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                  />
                </div>
              </div>

            </div>
            <div className="settings-card-footer">
              <button
                type="submit"
                className="btn-primary"
                disabled={isSavingProfile}
              >
                {isSavingProfile ? <span className="spinner"></span> : "Save Profile"}
              </button>
            </div>
          </form>
        </div>

        {/* Timezone Card */}
        <div className="glass-card settings-section animate-in delay-1">
          <div className="settings-section-header">
            <div className="title">
              <RiGlobalLine size={20} />
              <h2>Timezone</h2>
            </div>
            <p>Your timezone is auto-detected from your browser and used for time tracking.</p>
          </div>
          <div className="settings-section-body">
            <div className="settings-row">
              <div className="settings-row-info">
                <label htmlFor="settings-timezone">Detected Timezone</label>
                <p>This timezone is automatically detected and saved with your profile.</p>
              </div>
              <div className="settings-row-control">
                <input
                  id="settings-timezone"
                  type="text"
                  value={timezone}
                  disabled
                  className="input-disabled settings-input-md"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Notification Preferences Card */}
        <div className="glass-card settings-section animate-in delay-1">
          <div className="settings-section-header">
            <div className="title">
              <RiNotification3Line size={20} />
              <h2>Notification Preferences</h2>
            </div>
            <p>Choose when and how often you want to receive alerts.</p>
          </div>

          <form onSubmit={handleProfileSubmit}>
            <div className="settings-section-body">
              {/* Global Switch: Desktop Notifications */}
              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="settings-notifications">Desktop Notifications</label>
                  <p>Enable push alerts and desktop popup notifications for work tracker activities.</p>
                </div>
                <div className="settings-row-control settings-control-end">
                  <label className="toggle-wrapper">
                    <input
                      id="settings-notifications"
                      type="checkbox"
                      className="toggle-checkbox"
                      checked={notificationsEnabled}
                      onChange={(e) => setNotificationsEnabled(e.target.checked)}
                    />
                    <div className="toggle-slider"></div>
                  </label>
                </div>
              </div>

              {session?.user?.email && (
                <PushDeviceRow email={session.user.email} disabled={!notificationsEnabled} />
              )}

              {/* Toggle 1: Notify on completion */}
              <div className={`settings-row ${!notificationsEnabled ? "disabled-row" : ""}`}>
                <div className="settings-row-info">
                  <label htmlFor="settings-notify-completion">Notify on Completion</label>
                  <p>Send a desktop alert as soon as you complete your target work hours.</p>
                </div>
                <div className="settings-row-control settings-control-end">
                  <label className="toggle-wrapper">
                    <input
                      id="settings-notify-completion"
                      type="checkbox"
                      className="toggle-checkbox"
                      checked={notifyOnCompletion}
                      onChange={(e) => setNotifyOnCompletion(e.target.checked)}
                      disabled={!notificationsEnabled}
                    />
                    <div className="toggle-slider"></div>
                  </label>
                </div>
              </div>

              {/* Toggle 2: Constant notifications */}
              <div className={`settings-row ${!notificationsEnabled ? "disabled-row" : ""}`}>
                <div className="settings-row-info">
                  <label htmlFor="settings-notify-constant">Periodic Progress Alerts</label>
                  <p>Receive constant updates of completed work time and remaining hours until complete.</p>
                </div>
                <div className="settings-row-control settings-control-end">
                  <label className="toggle-wrapper">
                    <input
                      id="settings-notify-constant"
                      type="checkbox"
                      className="toggle-checkbox"
                      checked={notifyConstant}
                      onChange={(e) => setNotifyConstant(e.target.checked)}
                      disabled={!notificationsEnabled}
                    />
                    <div className="toggle-slider"></div>
                  </label>
                </div>
              </div>

              {/* Select Option: Interval (Visible if Constant Notifications is checked) */}
              {notifyConstant && (
                <div className={`settings-row animate-in ${!notificationsEnabled ? "disabled-row" : ""}`}>
                  <div className="settings-row-info">
                    <label htmlFor="settings-notify-interval">Alert Interval</label>
                    <p>Choose how frequently you receive progress updates.</p>
                  </div>
                  <div className="settings-row-control">
                    <select
                      id="settings-notify-interval"
                      value={notifyInterval}
                      onChange={(e) => setNotifyInterval(Number(e.target.value))}
                      disabled={!notificationsEnabled}
                      className="settings-select"
                    >
                      <option value={30}>30 minutes</option>
                      <option value={60}>1 hour</option>
                      <option value={90}>1.5 hours</option>
                      <option value={120}>2 hours</option>
                    </select>
                  </div>
                </div>
              )}

            </div>
            <div className="settings-card-footer">
              <button
                type="submit"
                className="btn-primary"
                disabled={isSavingProfile}
              >
                {isSavingProfile ? <span className="spinner"></span> : "Save Preferences"}
              </button>
            </div>
          </form>
        </div>

        {/* Work Preferences Card */}
        <div className="glass-card settings-section animate-in delay-1">
          <div className="settings-section-header">
            <div className="title">
              <RiTimerLine size={20} />
              <h2>Work Preferences</h2>
            </div>
            <p>Customize your tracking experience and daily target hours.</p>
          </div>

          <form onSubmit={handleProfileSubmit}>
            <div className="settings-section-body">
              <div className="settings-row">
                <div className="settings-row-info">
                  <label id="settings-time-format-label">Time Format</label>
                  <p>Choose between 12-hour (AM/PM) and 24-hour display modes.</p>
                </div>
                <div className="settings-row-control">
                  <div className="radio-group row-radio" role="radiogroup" aria-labelledby="settings-time-format-label">
                    <label className="radio-label">
                      <input
                        type="radio"
                        name="timeFormat"
                        value="12h"
                        checked={timeFormat === "12h"}
                        onChange={(e) => setTimeFormat(e.target.value)}
                      />
                      <span>12-hour</span>
                    </label>
                    <label className="radio-label">
                      <input
                        type="radio"
                        name="timeFormat"
                        value="24h"
                        checked={timeFormat === "24h"}
                        onChange={(e) => setTimeFormat(e.target.value)}
                      />
                      <span>24-hour</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="settings-work-hours">Work Duration</label>
                  <p>The daily quota of hours to track before hitting Overtime.</p>
                </div>
                <div className="settings-row-control">
                  <div className="dual-input">
                    <div className="input-half">
                      <span className="input-label-small" aria-hidden="true">Hrs</span>
                      <input
                        id="settings-work-hours"
                        aria-label="Work duration hours"
                        type="number"
                        value={workHours}
                        onChange={(e) => setWorkHours(Number(e.target.value))}
                        min="0"
                        max="24"
                      />
                    </div>
                    <div className="input-half">
                      <span className="input-label-small" aria-hidden="true">Min</span>
                      <input
                        aria-label="Work duration minutes"
                        type="number"
                        value={workMinutes}
                        onChange={(e) => setWorkMinutes(Number(e.target.value))}
                        min="0"
                        max="59"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="settings-break-quota">Break Time Quota</label>
                  <p>Total allocated break limit per day in minutes.</p>
                </div>
                <div className="settings-row-control">
                  <input
                    id="settings-break-quota"
                    type="number"
                    value={breakMinutes}
                    onChange={(e) => setBreakMinutes(Number(e.target.value))}
                    min="0"
                    className="settings-input-sm"
                  />
                </div>
              </div>

            </div>
            <div className="settings-card-footer">
              <button
                type="submit"
                className="btn-primary"
                disabled={isSavingProfile}
              >
                {isSavingProfile ? <span className="spinner"></span> : "Save Preferences"}
              </button>
            </div>
          </form>
        </div>

        {/* Security Card */}
        <div className="glass-card settings-section animate-in delay-2">
          <div className="settings-section-header">
            <div className="title">
              <RiLockPasswordLine size={20} />
              <h2>Security</h2>
            </div>
            <p>Update your password to ensure your account stays protected.</p>
          </div>

          <form onSubmit={handlePasswordSubmit}>
            <div className="settings-section-body">
              {passwordMessage.text && (
                <div className={`dm-message dm-message-${passwordMessage.type}`} style={{ marginBottom: "16px" }}>
                  {passwordMessage.type === "error" ? (
                    <RiErrorWarningLine className="dm-msg-icon" size={18} />
                  ) : (
                    <RiCheckboxCircleLine className="dm-msg-icon" size={18} />
                  )}
                  {passwordMessage.text}
                </div>
              )}

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="currentPassword">Current Password</label>
                  <p>Verify your identity by entering your current password.</p>
                </div>
                <div className="settings-row-control">
                  <div className="password-field-wrapper">
                    <input
                      type={showCurrentPassword ? "text" : "password"}
                      id="currentPassword"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                      aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                      aria-pressed={showCurrentPassword}
                    >
                      {showCurrentPassword ? <RiEyeOffLine size={18} /> : <RiEyeLine size={18} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="newPassword">New Password</label>
                  <p>Must be at least {MIN_PASSWORD_LENGTH} characters long.</p>
                </div>
                <div className="settings-row-control">
                  <div className="password-field-wrapper">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      id="newPassword"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={MIN_PASSWORD_LENGTH}
                      autoComplete="new-password"
                      placeholder="New password"
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      aria-pressed={showNewPassword}
                    >
                      {showNewPassword ? <RiEyeOffLine size={18} /> : <RiEyeLine size={18} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <label htmlFor="confirmPassword">Confirm Password</label>
                  <p>Please type your new password again.</p>
                </div>
                <div className="settings-row-control">
                  <div className="password-field-wrapper">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      id="confirmPassword"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={MIN_PASSWORD_LENGTH}
                      autoComplete="new-password"
                      placeholder="Confirm new password"
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      aria-label={showConfirmPassword ? "Hide password confirmation" : "Show password confirmation"}
                      aria-pressed={showConfirmPassword}
                    >
                      {showConfirmPassword ? <RiEyeOffLine size={18} /> : <RiEyeLine size={18} />}
                    </button>
                  </div>
                </div>
              </div>

            </div>
            <div className="settings-card-footer">
              <button
                type="submit"
                className="btn-secondary"
                disabled={isSavingPassword}
              >
                {isSavingPassword ? <span className="spinner"></span> : "Update Password"}
              </button>
            </div>
          </form>
        </div>

      </div>

        {/* Events & Weekend Policy Card */}
        <div className="glass-card settings-section animate-in delay-2">
          <div className="settings-section-header">
            <div className="title">
              <RiCalendarEventLine size={20} />
              <h2>Events &amp; Weekend Policy</h2>
            </div>
            <p>Choose to follow admin-managed holidays and weekend schedule, or set your own custom policy.</p>
          </div>

          <div className="settings-section-body">
            <InlineMessage message={policyMessage} />

            {/* Toggle: Use Server Policy */}
            <div className="settings-row">
              <div className="settings-row-info">
                <label htmlFor="settings-use-server-policy">Use Events &amp; Holidays from Server</label>
                <p>When enabled, holidays and weekend-off schedule managed by admin will apply. When disabled, you can define your own.</p>
              </div>
              <div className="settings-row-control settings-control-end">
                <label className="toggle-wrapper">
                  <input
                    id="settings-use-server-policy"
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={useServerPolicy}
                    // Auto-saves this preference
                    onChange={(e) => void handleUseServerPolicyChange(e.target.checked)}
                  />
                  <div className="toggle-slider"></div>
                </label>
              </div>
            </div>

            {useServerPolicy && (
              <div className="settings-row disabled-row">
                <div className="settings-row-info">
                  <label style={{ fontStyle: "italic" }}>Admin-managed</label>
                  <p>Your calendar uses holidays and weekend schedule set by your admin. No action needed.</p>
                </div>
              </div>
            )}

            {/* Custom Weekend Policy - shown when useServerPolicy is OFF */}
            {!useServerPolicy && (
              <>
                <div className="settings-row">
                  <div className="settings-row-info">
                    <label htmlFor="settings-saturday-rule">Saturday Off Rule</label>
                    <p>Choose which Saturdays are off-days.</p>
                  </div>
                  <div className="settings-row-control">
                    <select
                      id="settings-saturday-rule"
                      value={customSaturdayRule}
                      onChange={(e) => {
                        setCustomSaturdayRule(e.target.value);
                        if (e.target.value !== "custom") setCustomSaturdays([]);
                      }}
                      className="settings-select"
                    >
                      <option value="all">Every Saturday Off</option>
                      <option value="none">No Saturdays Off</option>
                      <option value="alternate_135">1st, 3rd &amp; 5th Saturdays Off</option>
                      <option value="alternate_24">2nd &amp; 4th Saturdays Off</option>
                      <option value="custom">Custom (select specific weeks)</option>
                    </select>
                  </div>
                </div>

                {customSaturdayRule === "custom" && (
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <label id="settings-off-saturdays-label">Off Saturdays (Week #)</label>
                      <p>Select which week numbers have Saturday off.</p>
                    </div>
                    <div className="settings-row-control">
                      <div className="week-checkbox-group" role="group" aria-labelledby="settings-off-saturdays-label">
                        {[1, 2, 3, 4, 5].map((w) => (
                          <label key={w} className="week-checkbox-item">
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
                            />
                            Week {w}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {!useServerPolicy && (
            <div className="settings-card-footer">
              <button
                type="button"
                className="btn-primary"
                disabled={isSavingWeekendPolicy}
                onClick={handleSaveWeekendPolicy}
              >
                {isSavingWeekendPolicy ? <span className="spinner"></span> : "Save Weekend Policy"}
              </button>
            </div>
          )}
        </div>

        {/* Custom Holidays Card - Only shown when useServerPolicy is OFF */}
        {!useServerPolicy && (
          <div className="glass-card settings-section animate-in delay-2">
            <div className="settings-section-header">
              <div className="title">
                <RiCalendarEventLine size={20} />
                <h2>Custom Holidays</h2>
              </div>
              <p>Add your own holidays and events. These will be shown on your calendar instead of admin-managed ones.</p>
            </div>

            <div className="settings-section-body">
              <InlineMessage message={holidayMessage} />

              <form
                onSubmit={handleHolidaySubmit}
                className="holiday-form"
              >
                <div className="settings-grid-2">
                  <div className="form-group">
                    <label htmlFor="settings-hol-name">Holiday Name</label>
                    <input
                      id="settings-hol-name"
                      type="text"
                      required
                      value={newHolName}
                      onChange={(e) => setNewHolName(e.target.value)}
                      placeholder="e.g. Personal Day"
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="settings-hol-date">Date</label>
                    <input
                      id="settings-hol-date"
                      type="date"
                      required
                      value={newHolDate}
                      onChange={(e) => setNewHolDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="settings-grid-2">
                  <div className="form-group">
                    <label htmlFor="settings-hol-type">Type</label>
                    <select
                      id="settings-hol-type"
                      value={newHolType}
                      onChange={(e) => setNewHolType(e.target.value as "full" | "partial")}
                      className="settings-select"
                    >
                      <option value="full">Full Day Off</option>
                      <option value="partial">Partial Day (Custom Hours)</option>
                    </select>
                  </div>
                  {newHolType === "partial" && (
                    <div className="form-group">
                      <label htmlFor="settings-hol-hours">Duration</label>
                      <div className="duration-inputs">
                        <input
                          id="settings-hol-hours"
                          aria-label="Duration hours"
                          type="number"
                          min="0"
                          max="23"
                          value={newHolDurationH}
                          onChange={(e) => setNewHolDurationH(parseInt(e.target.value) || 0)}
                          placeholder="Hrs"
                        />
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={newHolDurationM}
                          onChange={(e) => setNewHolDurationM(parseInt(e.target.value) || 0)}
                          aria-label="Duration minutes"
                          placeholder="Mins"
                        />
                      </div>
                    </div>
                  )}
                </div>
                <div className="holiday-form-actions">
                  {editingHolId && (
                    <button type="button" className="btn-secondary" onClick={resetHolidayForm}>
                      Cancel
                    </button>
                  )}
                  <button type="submit" className="btn-primary" disabled={isSavingHoliday}>
                    {isSavingHoliday ? <span className="spinner"></span> : editingHolId ? "Update Holiday" : "Add Holiday"}
                  </button>
                </div>
              </form>

              {/* Holiday List */}
              {isLoadingHolidays ? (
                <div className="page-loader" style={{ minHeight: "60px" }}>
                  <div className="loader-spinner" />
                </div>
              ) : userHolidays.length === 0 ? (
                <p className="text-muted" style={{ textAlign: "center", padding: "16px", fontStyle: "italic" }}>
                  No custom holidays added yet.
                </p>
              ) : (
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
                    {userHolidays.map((h) => (
                      <tr key={h.id}>
                        <td style={{ fontWeight: 600 }}>{h.name}</td>
                        <td>{h.date ? h.date.split("T")[0] : ""}</td>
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
                          <div className="holiday-table-actions">
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => {
                                setHolidayMessage({ type: "", text: "" });
                                setEditingHolId(h.id);
                                setNewHolName(h.name);
                                setNewHolDate(h.date ? h.date.split("T")[0] : "");
                                if (h.durationMinutes === null) {
                                  setNewHolType("full");
                                  setNewHolDurationH(0);
                                  setNewHolDurationM(0);
                                } else {
                                  setNewHolType("partial");
                                  setNewHolDurationH(Math.floor(h.durationMinutes / 60));
                                  setNewHolDurationM(h.durationMinutes % 60);
                                }
                              }}
                              title="Edit Holiday"
                              aria-label={`Edit holiday ${h.name}`}
                            >
                              <RiEdit2Line size={14} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn-secondary btn-delete-sm"
                              onClick={() => setHolidayToDelete(h)}
                              title="Delete Holiday"
                              aria-label={`Delete holiday ${h.name}`}
                            >
                              <RiDeleteBinLine size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {holidayToDelete && (
          <ConfirmationModal
            title="Delete Holiday"
            message={`Delete holiday: ${holidayToDelete.name}?`}
            confirmText="Delete"
            confirmBtnClass="btn-modal-danger"
            onClose={() => setHolidayToDelete(null)}
            onConfirm={confirmDeleteHoliday}
            isLoading={isDeletingHoliday}
          />
        )}
    </div>
  );
}
