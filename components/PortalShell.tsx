"use client";

import Image from "next/image";
import { useEffect } from "react";
import { ProfileMenu } from "@/components/ProfileMenu";

/**
 * Shared portal chrome (sidebar + topbar) used by the student and teacher
 * dashboards and the timetable page. It renders exactly the class names the
 * existing dashboards use, so all workspaces share one school design:
 * deep navy sidebar, gold-ringed crest, pill navigation, serif headings.
 */

export type PortalNavItem = {
  id: string;
  label: string;
  icon: string;
  /** Optional count shown as a gold badge next to the label. */
  badge?: number;
};

type PortalShellProps = {
  brandSubtitle: string;
  workspaceLabel: string;
  navLabel: string;
  items: PortalNavItem[];
  activeId: string;
  heading: string;
  userName: string;
  mobileOpen: boolean;
  onToggleMobile: () => void;
  onCloseMobile: () => void;
  onSelect: (id: string) => void;
  onProfile: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
};

export default function PortalShell({
  brandSubtitle,
  workspaceLabel,
  navLabel,
  items,
  activeId,
  heading,
  userName,
  mobileOpen,
  onToggleMobile,
  onCloseMobile,
  onSelect,
  onProfile,
  onSignOut,
  children,
}: PortalShellProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen, onCloseMobile]);

  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout">
        <aside className={`student-sidebar${mobileOpen ? " is-open" : ""}`}>
          <div className="sidebar-brand">
            <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} />
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>{brandSubtitle}</span>
            </div>
          </div>
          <nav className="sidebar-nav" aria-label={navLabel}>
            <p className="sidebar-label">{workspaceLabel}</p>
            {items.map((item) => (
              <button
                className={`sidebar-nav-item${activeId === item.id ? " is-active" : ""}`}
                key={item.id}
                type="button"
                aria-current={activeId === item.id ? "page" : undefined}
                onClick={() => onSelect(item.id)}
              >
                <span className="sidebar-icon" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
                {item.badge ? <span className="sidebar-nav-badge" aria-label={`${item.badge} waiting`}>{item.badge}</span> : null}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-help-card">
              <span className="sidebar-help-icon">?</span>
              <div>
                <strong>Need help?</strong>
                <span>Contact your school office.</span>
              </div>
            </div>
          </div>
        </aside>
        {mobileOpen && (
          <button className="sidebar-overlay" type="button" aria-label={`Close ${navLabel} menu`} onClick={onCloseMobile} />
        )}
        <div className="student-main-area">
          <header className="student-topbar">
            <button
              className="mobile-menu-button"
              type="button"
              aria-label={`Open ${navLabel} menu`}
              aria-expanded={mobileOpen}
              onClick={onToggleMobile}
            >
              <span /><span /><span />
            </button>
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">{workspaceLabel}</p>
              <h1>{heading}</h1>
            </div>
            <ProfileMenu name={userName} onProfile={onProfile} onSignOut={onSignOut} />
          </header>
          {children}
        </div>
      </div>
    </main>
  );
}
