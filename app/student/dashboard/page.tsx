"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type DashboardState = {
  fullName: string;
  accountStatus: string;
  applicationStatus: string;
  grade: number | null;
  section: string;
  profileComplete: boolean;
  announcements: { id: string; title: string; message: string; published_at: string | null }[];
};

type PortalSection = "overview" | "attendance" | "grades" | "meal-card" | "assignments" | "report-card";

type MenuItem = {
  id: PortalSection;
  label: string;
  icon: string;
  description: string;
};

const menuItems: MenuItem[] = [
  { id: "overview", label: "Overview", icon: "⌂", description: "Your student overview" },
  { id: "attendance", label: "Attendance", icon: "◷", description: "Track your attendance" },
  { id: "grades", label: "Grades", icon: "▤", description: "View subject grades" },
  { id: "meal-card", label: "Meal Card", icon: "▣", description: "Your meal card balance" },
  { id: "assignments", label: "Assignments", icon: "✓", description: "Keep up with classwork" },
  { id: "report-card", label: "Report Card", icon: "▥", description: "View published reports" },
];

export default function StudentDashboard() {
  const router = useRouter();
  const [dashboard, setDashboard] = useState<DashboardState | null>(null);
  const [activeSection, setActiveSection] = useState<PortalSection>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    async function loadDashboard() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        router.replace("/");
        return;
      }

      const userId = userData.user.id;
      const [{ data: profile, error: profileError }, { data: application }, { data: studentProfile }, { data: announcements }] = await Promise.all([
        supabase.from("profiles").select("full_name, role, account_status").eq("id", userId).single(),
        supabase.from("student_applications").select("status, grade, section, gender").eq("user_id", userId).maybeSingle(),
        supabase.from("student_profiles").select("profile_completed").eq("id", userId).maybeSingle(),
        supabase.from("announcements").select("id, title, message, published_at").order("published_at", { ascending: false }).limit(5),
      ]);

      if (profileError) {
        setErrorMessage(`Supabase could not read your profile: ${profileError.message}`);
        setLoading(false);
        return;
      }

      if (!profile) {
        setErrorMessage("Your Auth account exists, but no matching public.profiles record was found.");
        setLoading(false);
        return;
      }

      if (profile.role !== "student") {
        setErrorMessage(`This account has the role “${profile.role}”, not “student”.`);
        setLoading(false);
        return;
      }

      setDashboard({
        fullName: profile.full_name,
        accountStatus: profile.account_status,
        applicationStatus: application?.status ?? "pending",
        grade: application?.grade ?? null,
        section: application?.section ?? "Not set",
        profileComplete: studentProfile?.profile_completed ?? false,
        announcements: announcements ?? [],
      });
      setLoading(false);
    }

    void loadDashboard();
  }, [router]);

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  const selectSection = (section: PortalSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  if (loading) {
    return <main className="dashboard-shell"><p className="dashboard-loading">Loading your student portal…</p></main>;
  }

  if (errorMessage || !dashboard) {
    return (
      <main className="dashboard-shell">
        <section className="dashboard-message-card">
          <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} />
          <h1>Student portal unavailable</h1>
          <p>{errorMessage || "We could not load your student account."}</p>
          <button className="dashboard-button" type="button" onClick={signOut}>Return to login</button>
        </section>
      </main>
    );
  }

  if (dashboard.accountStatus !== "active" || dashboard.applicationStatus !== "approved") {
    return (
      <main className="dashboard-shell">
        <section className="dashboard-message-card">
          <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} />
          <p className="dashboard-eyebrow">Student portal</p>
          <h1>Your application is under review</h1>
          <p>Your account will open after your homeroom teacher approves your registration request.</p>
          <div className="status-pill">Application: {dashboard.applicationStatus}</div>
          <button className="dashboard-button" type="button" onClick={signOut}>Log out</button>
        </section>
      </main>
    );
  }

  const profilePercent = dashboard.profileComplete ? 100 : 25;
  const activeItem = menuItems.find((item) => item.id === activeSection) ?? menuItems[0];

  return (
    <main className="dashboard-shell">
      <div className="student-portal-layout">
        <aside className={`student-sidebar${mobileMenuOpen ? " is-open" : ""}`}>
          <div className="sidebar-brand">
            <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} />
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Student portal</span>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Student portal menu">
            <p className="sidebar-label">Main menu</p>
            {menuItems.map((item) => (
              <button
                className={`sidebar-nav-item${activeSection === item.id ? " is-active" : ""}`}
                key={item.id}
                type="button"
                aria-current={activeSection === item.id ? "page" : undefined}
                onClick={() => selectSection(item.id)}
              >
                <span className="sidebar-icon" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
            <p className="sidebar-label sidebar-label-secondary">Account</p>
            <button className="sidebar-nav-item" type="button" onClick={() => { setMobileMenuOpen(false); router.push("/student/profile"); }}>
              <span className="sidebar-icon" aria-hidden="true">◎</span>
              <span>My Profile</span>
            </button>
            <button className="sidebar-nav-item sidebar-logout" type="button" onClick={signOut}>
              <span className="sidebar-icon" aria-hidden="true">↪</span>
              <span>Log out</span>
            </button>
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
        {mobileMenuOpen && (
          <button
            className="sidebar-overlay"
            type="button"
            aria-label="Close student portal menu"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        <div className="student-main-area">
          <header className="student-topbar">
            <button className="mobile-menu-button" type="button" aria-label="Open student portal menu" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((current) => !current)}>
              <span /><span /><span />
            </button>
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">Student workspace</p>
              <h1>{activeItem.label}</h1>
            </div>
            <div className="topbar-account">
              <div className="topbar-account-copy">
                <strong>{dashboard.fullName}</strong>
                <span>{dashboard.grade ? `Grade ${dashboard.grade} · Section ${dashboard.section}` : "Student"}</span>
              </div>
              <span className="dashboard-avatar">{dashboard.fullName.charAt(0).toUpperCase()}</span>
            </div>
          </header>

          {activeSection === "overview" ? (
            <OverviewContent dashboard={dashboard} profilePercent={profilePercent} onProfile={() => router.push("/student/profile")} />
          ) : (
            <FeaturePlaceholder item={activeItem} />
          )}
        </div>
      </div>
    </main>
  );
}

function OverviewContent({ dashboard, profilePercent, onProfile }: { dashboard: DashboardState; profilePercent: number; onProfile: () => void }) {
  return (
    <div className="dashboard-content-wrap">
      <section className="dashboard-welcome dashboard-welcome-compact">
        <div>
          <p className="dashboard-eyebrow">Your school overview</p>
          <h2>Welcome back, {dashboard.fullName.split(" ")[0]}</h2>
          <p>Here is what is happening in your student portal today.</p>
        </div>
        <button className="dashboard-button" type="button" onClick={onProfile}>Complete profile</button>
      </section>

      <section className="dashboard-card-grid" aria-label="Student summary">
        <article className="dashboard-stat-card dashboard-stat-card-accent">
          <span className="stat-icon">⌂</span>
          <span className="stat-label">My class</span>
          <strong>{dashboard.grade ? `Grade ${dashboard.grade}` : "Not assigned"}</strong>
          <span>Section {dashboard.section}</span>
        </article>
        <article className="dashboard-stat-card">
          <span className="stat-icon stat-icon-light">◒</span>
          <span className="stat-label">Profile completion</span>
          <strong>{profilePercent}%</strong>
          <span>{dashboard.profileComplete ? "Profile complete" : "More details can be added"}</span>
        </article>
        <article className="dashboard-stat-card">
          <span className="stat-icon stat-icon-light">◷</span>
          <span className="stat-label">Attendance</span>
          <strong>—</strong>
          <span>No records yet</span>
        </article>
        <article className="dashboard-stat-card">
          <span className="stat-icon stat-icon-light">▤</span>
          <span className="stat-label">Latest result</span>
          <strong>—</strong>
          <span>No results published</span>
        </article>
      </section>

      <section className="dashboard-content-grid">
        <article className="dashboard-panel">
          <div className="panel-heading-row">
            <div>
              <p className="dashboard-eyebrow">School updates</p>
              <h2>Recent announcements</h2>
            </div>
            <span className="panel-count">{dashboard.announcements.length} updates</span>
          </div>
          {dashboard.announcements.length === 0 ? (
            <p className="empty-dashboard-state">No announcements have been published yet.</p>
          ) : (
            <div className="announcement-list">
              {dashboard.announcements.map((announcement) => (
                <article className="announcement-item" key={announcement.id}>
                  <span className="announcement-dot" aria-hidden="true" />
                  <div>
                    <h3>{announcement.title}</h3>
                    <p>{announcement.message}</p>
                    {announcement.published_at && <time dateTime={announcement.published_at}>{new Date(announcement.published_at).toLocaleDateString()}</time>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </article>

        <aside className="dashboard-panel quick-actions">
          <p className="dashboard-eyebrow">Profile status</p>
          <h2>Keep your profile current</h2>
          <div className="profile-progress"><span style={{ width: `${profilePercent}%` }} /></div>
          <p>{profilePercent}% complete. Add your date of birth, photo, phone number, and emergency contact after approval.</p>
          <button className="dashboard-outline-button" type="button" onClick={onProfile}>Open my profile</button>
        </aside>
      </section>
    </div>
  );
}

function FeaturePlaceholder({ item }: { item: MenuItem }) {
  return (
    <div className="dashboard-content-wrap">
      <section className="feature-empty-state">
        <span className="feature-empty-icon">{item.icon}</span>
        <p className="dashboard-eyebrow">Student portal module</p>
        <h2>{item.label}</h2>
        <p>{item.description} will appear here once the school begins publishing this information.</p>
        <span className="coming-soon-pill">Coming soon</span>
      </section>
    </div>
  );
}
