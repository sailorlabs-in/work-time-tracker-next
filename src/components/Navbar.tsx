"use client";

import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import { clearUserLocalData } from "@/lib/clientStorage";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import ThemeToggle from "./ThemeToggle";
import ConfirmationModal from "./ConfirmationModal";
import {
  RiCloseLine,
  RiMenuLine,
  RiShieldStarLine,
  RiDashboardLine,
  RiCalendarLine,
  RiSettings4Line,
  RiLogoutBoxRLine,
  RiSuitcaseLine,
  RiBarChart2Line,
  RiUserLine,
} from "@remixicon/react";
import NotificationBell from "./NotificationBell";
import { vibeClient } from "@/lib/vibe-client";
import { getAppName } from "@/lib/brand";

export default function Navbar() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const menuId = useId();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSignoutModalOpen, setIsSignoutModalOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const menuWrapRef = useRef<HTMLDivElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback((returnFocus = false) => {
    setIsMenuOpen(false);
    if (returnFocus) menuBtnRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMenu(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        closeMenu(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isMenuOpen, closeMenu]);

  if (!session) return null;

  const openSignoutModal = () => {
    closeMenu(false);
    setIsSignoutModalOpen(true);
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      const email = session?.user?.email;
      if (vibeClient && email) {
        await vibeClient.unregisterDevice(email);
      }
    } catch (pushErr) {
      console.error("Failed to unregister push notifications:", pushErr);
    }
    clearUserLocalData();
    signOut();
  };

  const displayName =
    session.user?.name || session.user?.email?.split("@")[0] || "My Account";
  const userEmail = session.user?.email || "";

  const isDashboard = pathname === "/dashboard";
  const isCalendar = pathname === "/calendar";
  const isInsights = pathname === "/insights";
  const isLeave = pathname === "/leave";
  const isAdmin = pathname.startsWith("/admin");
  const isSettings = pathname === "/settings";

  return (
    <nav className={`navbar ${isMenuOpen ? "navbar-menu-open" : ""}`} aria-label="Main navigation">
      <div className="navbar-inner">
        <Link href="/dashboard" className="navbar-brand" onClick={() => closeMenu(false)}>
          <img src="/favicon.ico" alt="" className="brand-logo" />
          <span className="brand-text">{getAppName()}</span>
        </Link>

        {/* Primary desktop links */}
        <div className="navbar-primary-links">
          <Link
            href="/dashboard"
            className={`nav-link ${isDashboard ? "active" : ""}`}
            aria-current={isDashboard ? "page" : undefined}
          >
            <RiDashboardLine size={18} aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
          <Link
            href="/calendar"
            className={`nav-link ${isCalendar ? "active" : ""}`}
            aria-current={isCalendar ? "page" : undefined}
          >
            <RiCalendarLine size={18} aria-hidden="true" />
            <span>Calendar</span>
          </Link>
        </div>

        {/* Right utility bar + menu dropdown */}
        <div className="navbar-actions">
          <div className="navbar-theme-desktop">
            <ThemeToggle />
          </div>

          <NotificationBell isAdmin={Boolean(session.user?.isAdmin)} />

          <div className="navbar-menu-wrap" ref={menuWrapRef}>
            <button
              ref={menuBtnRef}
              type="button"
              className={`navbar-menu-btn ${isMenuOpen ? "is-open" : ""}`}
              onClick={() => setIsMenuOpen((open) => !open)}
              aria-label={isMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={isMenuOpen}
              aria-controls={menuId}
            >
              {isMenuOpen ? (
                <RiCloseLine size={20} aria-hidden="true" />
              ) : (
                <RiMenuLine size={20} aria-hidden="true" />
              )}
            </button>

            {isMenuOpen && (
              <div
                id={menuId}
                className="navbar-dropdown animate-in"
                role="region"
                aria-label="Account and navigation menu"
                onBlur={(e) => {
                  if (
                    e.relatedTarget &&
                    menuWrapRef.current &&
                    !menuWrapRef.current.contains(e.relatedTarget as Node)
                  ) {
                    closeMenu(false);
                  }
                }}
              >
                <Link
                  href="/settings"
                  className={`navbar-dropdown-user ${isSettings ? "active" : ""}`}
                  onClick={() => closeMenu(false)}
                >
                  <span className="dropdown-user-avatar" aria-hidden="true">
                    <RiUserLine size={18} />
                  </span>
                  <span className="dropdown-user-info">
                    <span className="dropdown-user-name">{displayName}</span>
                    {userEmail && <span className="dropdown-user-email">{userEmail}</span>}
                  </span>
                </Link>

                {/* Primary links shown inside menu on mobile only */}
                <div className="dropdown-section dropdown-primary-mobile">
                  <Link
                    href="/dashboard"
                    className={`dropdown-item ${isDashboard ? "active" : ""}`}
                    aria-current={isDashboard ? "page" : undefined}
                    onClick={() => closeMenu(false)}
                  >
                    <RiDashboardLine size={18} aria-hidden="true" />
                    <span>Dashboard</span>
                  </Link>
                  <Link
                    href="/calendar"
                    className={`dropdown-item ${isCalendar ? "active" : ""}`}
                    aria-current={isCalendar ? "page" : undefined}
                    onClick={() => closeMenu(false)}
                  >
                    <RiCalendarLine size={18} aria-hidden="true" />
                    <span>Calendar</span>
                  </Link>
                </div>

                <div className="dropdown-section">
                  <Link
                    href="/insights"
                    className={`dropdown-item ${isInsights ? "active" : ""}`}
                    aria-current={isInsights ? "page" : undefined}
                    onClick={() => closeMenu(false)}
                  >
                    <RiBarChart2Line size={18} aria-hidden="true" />
                    <span>Insights</span>
                  </Link>
                  <Link
                    href="/leave"
                    className={`dropdown-item ${isLeave ? "active" : ""}`}
                    aria-current={isLeave ? "page" : undefined}
                    onClick={() => closeMenu(false)}
                  >
                    <RiSuitcaseLine size={18} aria-hidden="true" />
                    <span>Leave</span>
                  </Link>
                  {session.user?.isAdmin && (
                    <Link
                      href="/admin"
                      className={`dropdown-item ${isAdmin ? "active" : ""}`}
                      aria-current={isAdmin ? "page" : undefined}
                      onClick={() => closeMenu(false)}
                    >
                      <RiShieldStarLine size={18} aria-hidden="true" />
                      <span>Admin</span>
                    </Link>
                  )}
                </div>

                <div className="dropdown-divider" />

                <div className="dropdown-section">
                  <Link
                    href="/settings"
                    className={`dropdown-item ${isSettings ? "active" : ""}`}
                    aria-current={isSettings ? "page" : undefined}
                    onClick={() => closeMenu(false)}
                  >
                    <RiSettings4Line size={18} aria-hidden="true" />
                    <span>Settings</span>
                  </Link>
                </div>

                {/* Theme toggle shown inside menu on mobile only */}
                <div className="dropdown-theme-mobile">
                  <span className="dropdown-theme-label">Theme</span>
                  <ThemeToggle />
                </div>

                <div className="dropdown-divider" />

                <button
                  type="button"
                  onClick={openSignoutModal}
                  className="dropdown-item dropdown-item-danger"
                >
                  <RiLogoutBoxRLine size={18} aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {isSignoutModalOpen && (
        <ConfirmationModal
          title="Sign Out"
          message="Are you sure you want to sign out from your session?"
          confirmText="Yes, Sign Out"
          cancelText="Cancel"
          confirmBtnClass="btn-modal-danger"
          onClose={() => {
            if (!isSigningOut) setIsSignoutModalOpen(false);
          }}
          onConfirm={handleSignOut}
          isLoading={isSigningOut}
        />
      )}
    </nav>
  );
}
