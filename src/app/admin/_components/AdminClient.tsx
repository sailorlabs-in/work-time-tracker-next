"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RiShieldStarLine,
  RiNotification3Line,
  RiCalendarLine,
  RiUserAddLine,
  RiCalendarEventLine,
  RiDatabase2Line,
  RiSuitcaseLine,
  RiUserSettingsLine,
  RiFileList3Line,
} from "@remixicon/react";
import UserTimelogsTab from "./UserTimelogsTab";
import PushNotificationsTab from "./PushNotificationsTab";
import AdminsTab from "./AdminsTab";
import ManageHolidaysTab from "./ManageHolidaysTab";
import DatabaseSyncTab from "./DatabaseSyncTab";
import SignupSettingsTab from "./SignupSettingsTab";
import AuditLogTab from "./AuditLogTab";
import LeaveRequestsTab from "./LeaveRequestsTab";
import { useFetchJson } from "@/hooks/useFetchJson";
import type { AdminLeave } from "@/types/leave";
import type { AdminTab, AdminUser, AdminUsersState } from "./types";

const TABS: { id: AdminTab; label: string; Icon: typeof RiCalendarLine }[] = [
  { id: "timelogs", label: "User Timelogs", Icon: RiCalendarLine },
  { id: "leave", label: "Leave Requests", Icon: RiSuitcaseLine },
  { id: "notifications", label: "Announcements", Icon: RiNotification3Line },
  { id: "admins", label: "Access Control", Icon: RiUserAddLine },
  { id: "signup", label: "Sign-up", Icon: RiUserSettingsLine },
  { id: "holidays", label: "Holidays", Icon: RiCalendarEventLine },
  { id: "audit", label: "Audit Log", Icon: RiFileList3Line },
  { id: "sync", label: "Database Sync", Icon: RiDatabase2Line },
];

/** The admin user list, loaded once and shared by every tab. */
function useAdminUsers(): AdminUsersState {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const inFlight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    // Collapse concurrent refreshes (polling + an action) into one request
    if (inFlight.current) return inFlight.current;
    const p = (async () => {
      try {
        const res = await fetch("/api/admin/users");
        const data = await res.json().catch(() => null);
        if (res.ok && Array.isArray(data)) {
          setUsers(data);
          setError("");
        } else {
          setError((data && data.error) || "Failed to load users.");
        }
      } catch (err) {
        console.error("Failed to load users:", err);
        setError("Failed to load users.");
      } finally {
        setLoading(false);
        inFlight.current = null;
      }
    })();
    inFlight.current = p;
    return p;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return useMemo(() => ({ users, loading, error, refresh }), [users, loading, error, refresh]);
}

const PENDING_POLL_MS = 120_000;

/** Number of pending leave requests, for the tab badge. */
function usePendingLeaveCount() {
  const { data, reload } = useFetchJson<{ leaves: AdminLeave[] }>(
    "/api/admin/leave?status=pending",
    "Failed to load pending leave requests.",
  );
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, PENDING_POLL_MS);
    return () => clearInterval(id);
  }, [reload]);
  return { count: data?.leaves.length ?? 0, reload };
}

export default function AdminClient({
  currentUserId,
  timeFormat,
  initialTab = "timelogs",
}: {
  currentUserId: string;
  timeFormat?: string;
  initialTab?: AdminTab;
}) {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const usersState = useAdminUsers();
  const pendingLeave = usePendingLeaveCount();

  return (
    <div className="admin-container">
      <div className="admin-header" style={{ marginBottom: "24px" }}>
        <h1>
          <RiShieldStarLine
            style={{
              display: "inline",
              verticalAlign: "bottom",
              marginRight: "8px",
            }}
            size={28}
            aria-hidden="true"
          />
          Admin Panel
        </h1>
        <p className="text-muted">Manage users, view timelogs, and send notifications.</p>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Admin sections">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`admin-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls="admin-tabpanel"
            className={`tab-btn ${activeTab === id ? "active" : ""}`}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={18} aria-hidden="true" /> {label}
            {id === "leave" && pendingLeave.count > 0 && (
              <span className="tab-badge" aria-label={`${pendingLeave.count} pending`}>
                {pendingLeave.count > 99 ? "99+" : pendingLeave.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {usersState.error && !usersState.loading && (activeTab === "timelogs" ||
          activeTab === "admins" ||
          activeTab === "notifications" ||
          activeTab === "leave" ||
          activeTab === "audit") && (
        <div className="dm-message dm-message-error" role="alert" style={{ marginBottom: "16px" }}>
          {usersState.error}
        </div>
      )}

      <div className="admin-content" role="tabpanel" id="admin-tabpanel" aria-labelledby={`admin-tab-${activeTab}`}>
        {activeTab === "timelogs" && <UserTimelogsTab timeFormat={timeFormat} usersState={usersState} />}
        {activeTab === "notifications" && <PushNotificationsTab usersState={usersState} />}
        {activeTab === "admins" && <AdminsTab currentUserId={currentUserId} usersState={usersState} />}
        {activeTab === "holidays" && <ManageHolidaysTab />}
        {activeTab === "sync" && <DatabaseSyncTab />}
        {activeTab === "leave" && <LeaveRequestsTab usersState={usersState} onChanged={pendingLeave.reload} />}
        {activeTab === "signup" && <SignupSettingsTab usersState={usersState} />}
        {activeTab === "audit" && <AuditLogTab usersState={usersState} timeFormat={timeFormat} />}
      </div>
    </div>
  );
}
