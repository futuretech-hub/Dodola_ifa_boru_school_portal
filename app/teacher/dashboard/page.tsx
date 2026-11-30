"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

type Assignment = {
  id: string;
  subject: string;
  grade: number;
  section: string;
  isHomeroom: boolean;
};

type TeacherSection =
  | "overview"
  | "classes"
  | "students"
  | "attendance"
  | "grades"
  | "assignments"
  | "announcements"
  | "profile";

type TeacherMenuItem = {
  id: TeacherSection;
  label: string;
  icon: string;
  description: string;
};

const teacherMenuItems: TeacherMenuItem[] = [
  { id: "overview", label: "Dashboard", icon: "⌂", description: "Your teaching overview" },
  { id: "classes", label: "My Classes", icon: "▦", description: "View your teaching classes" },
  { id: "students", label: "Students", icon: "◎", description: "View students in your classes" },
  { id: "attendance", label: "Attendance", icon: "◷", description: "Record and review attendance" },
  { id: "grades", label: "Grades", icon: "▤", description: "Manage student results" },
  { id: "assignments", label: "Assignments", icon: "✓", description: "Create and review classwork" },
  { id: "announcements", label: "Announcements", icon: "✦", description: "Share updates with students" },
];

export default function TeacherDashboard() {
  const router = useRouter();
  const [teacherName, setTeacherName] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [activeSection, setActiveSection] = useState<TeacherSection>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    async function loadTeacherDashboard() {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        router.replace("/");
        return;
      }

      const userId = userData.user.id;
      const [
        { data: profile, error: profileError },
        { data: teachingRows, error: teachingError },
        { data: homeroomRows, error: homeroomError },
      ] = await Promise.all([
        supabase.from("profiles").select("full_name, role, account_status").eq("id", userId).single(),
        supabase.from("teacher_assignments").select("id, subject_id, grade_section_id").eq("teacher_id", userId),
        supabase.from("homeroom_assignments").select("grade_section_id").eq("teacher_id", userId),
      ]);

      if (profileError || teachingError || homeroomError) {
        setErrorMessage(profileError?.message ?? teachingError?.message ?? homeroomError?.message ?? "We could not load the teacher workspace.");
        setLoading(false);
        return;
      }

      if (!profile || profile.role !== "teacher") {
        setErrorMessage("This account is not configured as a teacher account.");
        setLoading(false);
        return;
      }

      const subjectIds = [...new Set((teachingRows ?? []).map((row) => row.subject_id))];
      const sectionIds = [...new Set([
        ...(teachingRows ?? []).map((row) => row.grade_section_id),
        ...(homeroomRows ?? []).map((row) => row.grade_section_id),
      ])];
      const [{ data: subjects }, { data: sections }] = await Promise.all([
        subjectIds.length
          ? supabase.from("subjects").select("id, name").in("id", subjectIds)
          : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        sectionIds.length
          ? supabase.from("grade_sections").select("id, grade, section").in("id", sectionIds)
          : Promise.resolve({ data: [] as { id: string; grade: number; section: string }[] }),
      ]);

      const subjectMap = new Map((subjects ?? []).map((subject) => [subject.id, subject.name]));
      const sectionMap = new Map((sections ?? []).map((section) => [section.id, section]));
      const homeroomIds = new Set((homeroomRows ?? []).map((row) => row.grade_section_id));

      setTeacherName(profile.full_name);
      setAssignments((teachingRows ?? []).map((row) => {
        const section = sectionMap.get(row.grade_section_id);
        return {
          id: row.id,
          subject: subjectMap.get(row.subject_id) ?? "Subject",
          grade: section?.grade ?? 0,
          section: section?.section ?? "—",
          isHomeroom: homeroomIds.has(row.grade_section_id),
        };
      }));
      setLoading(false);
    }

    void loadTeacherDashboard();
  }, [router]);

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  const selectSection = (section: TeacherSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  if (loading) return <main className="teacher-shell"><p className="dashboard-loading">Loading your teacher workspace…</p></main>;

  if (errorMessage) {
    return (
      <main className="teacher-shell">
        <section className="dashboard-message-card">
          <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} />
          <h1>Teacher portal unavailable</h1>
          <p>{errorMessage}</p>
          <button className="dashboard-button" type="button" onClick={signOut}>Return to login</button>
        </section>
      </main>
    );
  }

  const activeItem = activeSection === "profile"
    ? { id: "profile" as const, label: "My Profile", icon: "◎", description: "Manage your teacher profile" }
    : teacherMenuItems.find((item) => item.id === activeSection) ?? teacherMenuItems[0];

  return (
    <main className="dashboard-shell teacher-shell">
      <div className="student-portal-layout teacher-portal-layout">
        <aside className={`student-sidebar teacher-sidebar${mobileMenuOpen ? " is-open" : ""}`}>
          <div className="sidebar-brand">
            <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} />
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Teacher portal</span>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Teacher portal menu">
            <p className="sidebar-label">Workspace</p>
            {teacherMenuItems.map((item) => (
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
            <button
              className={`sidebar-nav-item${activeSection === "profile" ? " is-active" : ""}`}
              type="button"
              aria-current={activeSection === "profile" ? "page" : undefined}
              onClick={() => selectSection("profile")}
            >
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
                <span>Contact the school office.</span>
              </div>
            </div>
          </div>
        </aside>

        {mobileMenuOpen && (
          <button
            className="sidebar-overlay"
            type="button"
            aria-label="Close teacher portal menu"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        <div className="student-main-area teacher-main-area">
          <header className="student-topbar">
            <button className="mobile-menu-button" type="button" aria-label="Open teacher portal menu" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((current) => !current)}>
              <span /><span /><span />
            </button>
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">Teacher workspace</p>
              <h1>{activeItem.label}</h1>
            </div>
            <div className="topbar-account">
              <div className="topbar-account-copy">
                <strong>{teacherName}</strong>
                <span>Mathematics · Grade 11A homeroom</span>
              </div>
              <span className="dashboard-avatar">{teacherName.charAt(0).toUpperCase()}</span>
            </div>
          </header>

          {activeSection === "overview" ? (
            <TeacherOverview teacherName={teacherName} assignments={assignments} />
          ) : (
            <TeacherPlaceholder item={activeItem} />
          )}
        </div>
      </div>
    </main>
  );
}

function TeacherOverview({ teacherName, assignments }: { teacherName: string; assignments: Assignment[] }) {
  const homeroomCount = assignments.filter((assignment) => assignment.isHomeroom).length;

  return (
    <div className="dashboard-content-wrap teacher-content-wrap">
      <section className="teacher-hero">
        <div>
          <p className="dashboard-eyebrow">Academic workspace</p>
          <h2>Welcome, {teacherName.split(" ")[0]}</h2>
          <p>Manage your Mathematics classes and Grade 11A homeroom responsibilities from one place.</p>
        </div>
        <div className="teacher-hero-mark">M</div>
      </section>

      <section className="teacher-summary-grid" aria-label="Teacher summary">
        <article className="dashboard-stat-card dashboard-stat-card-accent"><span className="stat-label">Teaching classes</span><strong>{assignments.length}</strong><span>Assigned class groups</span></article>
        <article className="dashboard-stat-card"><span className="stat-label">Subject</span><strong>Mathematics</strong><span>Current teaching subject</span></article>
        <article className="dashboard-stat-card"><span className="stat-label">Homeroom</span><strong>{homeroomCount ? "Grade 11A" : "Not assigned"}</strong><span>Class leadership</span></article>
      </section>

      <section className="teacher-panel">
        <div className="panel-heading-row">
          <div><p className="dashboard-eyebrow">Your assignments</p><h2>Teaching and homeroom classes</h2></div>
        </div>
        {assignments.length === 0 ? (
          <p className="empty-dashboard-state">No teaching assignments have been added yet.</p>
        ) : (
          <div className="teacher-assignment-list">
            {assignments.map((assignment) => (
              <article className="teacher-assignment-item" key={assignment.id}>
                <div className="teacher-assignment-icon">M</div>
                <div><strong>{assignment.subject}</strong><span>Grade {assignment.grade} · Section {assignment.section}</span></div>
                {assignment.isHomeroom && <span className="homeroom-pill">Homeroom</span>}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function TeacherPlaceholder({ item }: { item: TeacherMenuItem }) {
  return (
    <div className="dashboard-content-wrap teacher-content-wrap">
      <section className="feature-empty-state">
        <span className="feature-empty-icon">{item.icon}</span>
        <p className="dashboard-eyebrow">Teacher portal module</p>
        <h2>{item.label}</h2>
        <p>{item.description} will appear here as the school enables this module.</p>
        <span className="coming-soon-pill">Coming soon</span>
      </section>
    </div>
  );
}
