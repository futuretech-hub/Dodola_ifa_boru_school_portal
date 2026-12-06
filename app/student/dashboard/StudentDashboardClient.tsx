"use client";

import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ProfileMenu } from "@/components/ProfileMenu";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";

type PortalSection = "overview" | "attendance" | "grades" | "assignments" | "materials" | "report-card" | "meal-card" | "announcements";
type MenuItem = { id: PortalSection; label: string; icon: string; description: string };
type Assignment = { id: string; title: string; description: string; due_at: string | null; max_score: number; subject_id: string; submitted?: Submission };
type Submission = { id: string; submission_text: string; status: string; score: number | null; feedback: string | null };
type Material = { id: string; title: string; description: string; file_path: string; file_name: string; file_type: string; file_size: number; subject_id: string; created_at: string };
type GradeRecord = { id: string; term: string; score: number; max_score: number; remarks: string | null; subject_id: string };
type AttendanceRecord = { id: string; status: string; note: string | null; session_id: string; date?: string; title?: string };
type DashboardState = {
  fullName: string;
  accountStatus: string;
  applicationStatus: string;
  grade: number | null;
  section: string;
  profileComplete: boolean;
  assignments: Assignment[];
  grades: GradeRecord[];
  attendance: AttendanceRecord[];
  announcements: { id: string; title: string; message: string; published_at: string | null }[];
  materials: Material[];
  subjects: Record<string, string>;
};

const menuItems: MenuItem[] = [
  { id: "overview", label: "Overview", icon: "⌂", description: "Your student overview" },
  { id: "attendance", label: "Attendance", icon: "◷", description: "Track your attendance" },
  { id: "grades", label: "Grades", icon: "▤", description: "View subject grades" },
  { id: "assignments", label: "Assignments", icon: "✓", description: "View and submit classwork" },
  { id: "materials", label: "Materials", icon: "↧", description: "Download teacher materials" },
  { id: "report-card", label: "Report Card", icon: "▥", description: "Review your academic results" },
  { id: "meal-card", label: "Meal Card", icon: "▣", description: "Your meal card information" },
  { id: "announcements", label: "Announcements", icon: "✦", description: "School updates and notices" },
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
      if (!userData.user) { router.replace("/"); return; }
      const userId = userData.user.id;
      const [profileResult, applicationResult, studentProfileResult, assignmentResult, submissionResult, gradeResult, attendanceResult, sessionResult, announcementsResult, materialsResult] = await Promise.all([
        supabase.from("profiles").select("full_name, role, account_status").eq("id", userId).single(),
        supabase.from("student_applications").select("status, grade, section").eq("user_id", userId).maybeSingle(),
        supabase.from("student_profiles").select("profile_completed").eq("id", userId).maybeSingle(),
        supabase.from("assignments").select("id, title, description, due_at, max_score, subject_id").order("due_at", { ascending: true }),
        supabase.from("assignment_submissions").select("id, assignment_id, submission_text, status, score, feedback").eq("student_id", userId),
        supabase.from("grade_records").select("id, term, score, max_score, remarks, subject_id").eq("student_id", userId).order("created_at", { ascending: false }),
        supabase.from("attendance_records").select("id, status, note, session_id").eq("student_id", userId),
        supabase.from("attendance_sessions").select("id, attendance_date, title").order("attendance_date", { ascending: false }),
        supabase.from("announcements").select("id, title, message, published_at").order("published_at", { ascending: false }).limit(8),
        supabase.from("teacher_materials").select("id, title, description, file_path, file_name, file_type, file_size, subject_id, created_at").order("created_at", { ascending: false }),
      ]);
      const queryError = firstQueryError([profileResult, applicationResult, studentProfileResult, assignmentResult, submissionResult, gradeResult, attendanceResult, sessionResult, announcementsResult, materialsResult]);
      if (queryError) { setErrorMessage(describeQueryError(queryError, "We could not load your student workspace.")); setLoading(false); return; }
      const profile = profileResult.data;
      if (!profile || profile.role !== "student") { setErrorMessage("This account is not configured as a student account."); setLoading(false); return; }
      const application = applicationResult.data;
      const submissions = submissionResult.data ?? [];
      const submissionMap = new Map(submissions.map((submission) => [submission.assignment_id, submission]));
      const sessions = sessionResult.data ?? [];
      const sessionMap = new Map(sessions.map((session) => [session.id, session]));
      const attendance = (attendanceResult.data ?? []).map((record) => ({ ...record, date: sessionMap.get(record.session_id)?.attendance_date, title: sessionMap.get(record.session_id)?.title }));
      const subjectIds = [...new Set([...(assignmentResult.data ?? []).map((row) => row.subject_id), ...(gradeResult.data ?? []).map((row) => row.subject_id), ...(materialsResult.data ?? []).map((row) => row.subject_id)])];
      const subjectResult = subjectIds.length ? await supabase.from("subjects").select("id, name").in("id", subjectIds) : { data: [] as { id: string; name: string }[], error: null };
      if (subjectResult.error) { setErrorMessage(describeQueryError(subjectResult.error, "We could not load subject names.")); setLoading(false); return; }
      const subjects = Object.fromEntries((subjectResult.data ?? []).map((subject) => [subject.id, subject.name]));
      setDashboard({
        fullName: profile.full_name,
        accountStatus: profile.account_status,
        applicationStatus: application?.status ?? "pending",
        grade: application?.grade ?? null,
        section: application?.section ?? "Not set",
        profileComplete: studentProfileResult.data?.profile_completed ?? false,
        assignments: (assignmentResult.data ?? []).map((assignment) => ({ ...assignment, submitted: submissionMap.get(assignment.id) })),
        grades: gradeResult.data ?? [],
        attendance,
        announcements: announcementsResult.data ?? [],
        materials: materialsResult.data ?? [],
        subjects,
      });
      setLoading(false);
    }
    void loadDashboard();
  }, [router]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileMenuOpen(false); };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [mobileMenuOpen]);

  const signOut = async () => { await supabase.auth.signOut(); router.replace("/"); };
  const selectSection = (section: PortalSection) => { setActiveSection(section); setMobileMenuOpen(false); };

  if (loading) return <main className="dashboard-shell"><p className="dashboard-loading">Loading your student portal…</p></main>;
  if (errorMessage || !dashboard) return <MessageCard title="Student portal unavailable" message={errorMessage || "We could not load your student account."} onSignOut={signOut} />;
  if (dashboard.accountStatus !== "active" || dashboard.applicationStatus !== "approved") return <MessageCard title="Your application is under review" message={`Application status: ${dashboard.applicationStatus}. Your account will open after approval.`} onSignOut={signOut} />;

  const activeItem = menuItems.find((item) => item.id === activeSection) ?? menuItems[0];
  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout">
        <aside className={`student-sidebar${mobileMenuOpen ? " is-open" : ""}`}>
          <div className="sidebar-brand"><Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} /><div><strong>Dodola Ifa Boru</strong><span>Student portal</span></div></div>
          <nav className="sidebar-nav" aria-label="Student portal menu">
            <p className="sidebar-label">Student workspace</p>
            {menuItems.map((item) => <button className={`sidebar-nav-item${activeSection === item.id ? " is-active" : ""}`} key={item.id} type="button" aria-current={activeSection === item.id ? "page" : undefined} onClick={() => selectSection(item.id)}><span className="sidebar-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span></button>)}
          </nav>
          <div className="sidebar-bottom"><div className="sidebar-help-card"><span className="sidebar-help-icon">?</span><div><strong>Need help?</strong><span>Contact your school office.</span></div></div></div>
        </aside>
        {mobileMenuOpen && <button className="sidebar-overlay" type="button" aria-label="Close student portal menu" onClick={() => setMobileMenuOpen(false)} />}
        <div className="student-main-area">
          <header className="student-topbar"><button className="mobile-menu-button" type="button" aria-label="Open student portal menu" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((current) => !current)}><span /><span /><span /></button><div className="topbar-heading"><p className="dashboard-eyebrow">Student workspace</p><h1>{activeItem.label}</h1></div><ProfileMenu name={dashboard.fullName} onProfile={() => router.push("/student/profile")} onSignOut={signOut} /></header>
          {activeSection === "overview" && <Overview dashboard={dashboard} onNavigate={selectSection} />}
          {activeSection === "attendance" && <AttendanceView dashboard={dashboard} />}
          {activeSection === "grades" && <GradesView dashboard={dashboard} />}
          {activeSection === "assignments" && <AssignmentsView dashboard={dashboard} onSaved={() => window.location.reload()} />}
          {activeSection === "materials" && <MaterialsView dashboard={dashboard} />}
          {activeSection === "report-card" && <ReportCard dashboard={dashboard} />}
          {activeSection === "meal-card" && <SimpleModule icon="▣" title="Meal Card" text="Meal card balance and serving history will appear here when the school activates meal services." />}
          {activeSection === "announcements" && <Announcements announcements={dashboard.announcements} />}
        </div>
      </div>
    </main>
  );
}

function MessageCard({ title, message, onSignOut }: { title: string; message: string; onSignOut: () => void }) { return <main className="dashboard-shell"><section className="dashboard-message-card"><Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} /><h1>{title}</h1><p>{message}</p><button className="dashboard-button" type="button" onClick={onSignOut}>Log out</button></section></main>; }

function Overview({ dashboard, onNavigate }: { dashboard: DashboardState; onNavigate: (section: PortalSection) => void }) {
  const present = dashboard.attendance.filter((row) => row.status === "present").length;
  const attendanceTotal = dashboard.attendance.length;
  const completion = dashboard.profileComplete ? 100 : 25;
  return <div className="dashboard-content-wrap"><section className="dashboard-welcome dashboard-welcome-compact"><div><p className="dashboard-eyebrow">Your school overview</p><h2>Welcome back, {dashboard.fullName.split(" ")[0]}</h2><p>Stay up to date with your classes, attendance, assignments, and results.</p></div></section><section className="dashboard-card-grid" aria-label="Student summary"><article className="dashboard-stat-card dashboard-stat-card-accent"><span className="stat-icon">⌂</span><span className="stat-label">My class</span><strong>{dashboard.grade ? `Grade ${dashboard.grade}` : "Not assigned"}</strong><span>Section {dashboard.section}</span></article><article className="dashboard-stat-card"><span className="stat-icon stat-icon-light">◒</span><span className="stat-label">Profile completion</span><strong>{completion}%</strong><span>{dashboard.profileComplete ? "Profile complete" : "Add details on Profile"}</span></article><article className="dashboard-stat-card"><span className="stat-icon stat-icon-light">◷</span><span className="stat-label">Attendance</span><strong>{attendanceTotal ? `${Math.round((present / attendanceTotal) * 100)}%` : "—"}</strong><span>{attendanceTotal ? `${present} of ${attendanceTotal} marked present` : "No records yet"}</span></article><article className="dashboard-stat-card"><span className="stat-icon stat-icon-light">✓</span><span className="stat-label">Assignments</span><strong>{dashboard.assignments.filter((item) => !item.submitted).length}</strong><span>Need your attention</span></article></section><section className="student-action-grid" aria-label="Student actions"><button className="student-action-card" type="button" onClick={() => onNavigate("assignments")}><strong>{dashboard.assignments.filter((item) => !item.submitted).length} assignments due</strong><span>Open your classwork queue</span></button><button className="student-action-card" type="button" onClick={() => onNavigate("grades")}><strong>{dashboard.grades.length ? `${dashboard.grades.length} published grades` : "View grades"}</strong><span>Review your latest results</span></button><button className="student-action-card" type="button" onClick={() => onNavigate("attendance")}><strong>{dashboard.attendance.length ? `${Math.round((present / attendanceTotal) * 100)}% attendance` : "Check attendance"}</strong><span>See your attendance record</span></button></section><section className="dashboard-content-grid"><article className="dashboard-panel"><div className="panel-heading-row"><div><p className="dashboard-eyebrow">School updates</p><h2>Recent announcements</h2></div><span className="panel-count">{dashboard.announcements.length} updates</span></div><AnnouncementsList announcements={dashboard.announcements.slice(0, 3)} /></article><aside className="dashboard-panel quick-actions"><p className="dashboard-eyebrow">Academic snapshot</p><h2>{dashboard.grades.length ? `${dashboard.grades.length} grade records` : "No grades yet"}</h2><div className="profile-progress"><span style={{ width: `${completion}%` }} /></div><p>Your profile is {completion}% complete. Use the sidebar to review each part of your school record.</p></aside></section></div>;
}

function AttendanceView({ dashboard }: { dashboard: DashboardState }) { const counts = ["present", "late", "absent", "excused"].map((status) => [status, dashboard.attendance.filter((row) => row.status === status).length] as const); return <ModuleLayout eyebrow="Student record" title="Attendance" intro="Review the attendance records entered by your teachers."><div className="dashboard-card-grid compact-stat-grid">{counts.map(([status, count]) => <article className="dashboard-stat-card" key={status}><span className="stat-label">{status}</span><strong>{count}</strong><span>School days</span></article>)}</div><div className="dashboard-panel table-panel"><div className="panel-heading-row"><h2>Attendance history</h2><span className="panel-count">{dashboard.attendance.length} records</span></div>{dashboard.attendance.length ? <div className="portal-list">{dashboard.attendance.map((row) => <div className="portal-list-row" key={row.id}><div><strong>{row.title || "Daily attendance"}</strong><span>{row.date ? new Date(row.date).toLocaleDateString() : "Date not set"}</span></div><span className={`status-pill status-${row.status}`}>{row.status}</span></div>)}</div> : <p className="empty-dashboard-state">Your teacher has not entered attendance yet.</p>}</div></ModuleLayout>; }

function GradesView({ dashboard }: { dashboard: DashboardState }) { return <ModuleLayout eyebrow="Academic record" title="Grades" intro="See the results published by your teachers."><div className="dashboard-panel table-panel"><div className="portal-list">{dashboard.grades.length ? dashboard.grades.map((grade) => <div className="portal-list-row" key={grade.id}><div><strong>{dashboard.subjects[grade.subject_id] || "Subject"}</strong><span>{grade.term}{grade.remarks ? ` · ${grade.remarks}` : ""}</span></div><strong>{grade.score}/{grade.max_score}</strong></div>) : <p className="empty-dashboard-state">No grades have been published yet.</p>}</div></div></ModuleLayout>; }

function ReportCard({ dashboard }: { dashboard: DashboardState }) { const total = dashboard.grades.reduce((sum, grade) => sum + grade.score, 0); const max = dashboard.grades.reduce((sum, grade) => sum + grade.max_score, 0); return <ModuleLayout eyebrow="Academic record" title="Report Card" intro="Your report card is built from published subject results."><section className="dashboard-welcome dashboard-welcome-compact report-summary"><div><p className="dashboard-eyebrow">Current average</p><h2>{max ? `${Math.round((total / max) * 100)}%` : "Not available"}</h2><p>{dashboard.grades.length ? `${dashboard.grades.length} subject records included.` : "Your teachers have not published results yet."}</p></div></section><GradesView dashboard={dashboard} /></ModuleLayout>; }

function AssignmentsView({ dashboard, onSaved }: { dashboard: DashboardState; onSaved: () => void }) { return <ModuleLayout eyebrow="Classwork" title="Assignments" intro="Read your teacher's instructions and submit your work here."><div className="assignment-grid">{dashboard.assignments.length ? dashboard.assignments.map((assignment) => <AssignmentCard key={assignment.id} assignment={assignment} subject={dashboard.subjects[assignment.subject_id] || "Subject"} onSaved={onSaved} />) : <div className="dashboard-panel"><p className="empty-dashboard-state">No assignments have been published yet.</p></div>}</div></ModuleLayout>; }

function AssignmentCard({ assignment, subject, onSaved }: { assignment: Assignment; subject: string; onSaved: () => void }) { const [text, setText] = useState(assignment.submitted?.submission_text || ""); const [saving, setSaving] = useState(false); const [message, setMessage] = useState(""); const submit = async (event: FormEvent) => { event.preventDefault(); setSaving(true); const { data: user } = await supabase.auth.getUser(); if (!user.user) return; const { error } = await supabase.from("assignment_submissions").upsert({ assignment_id: assignment.id, student_id: user.user.id, submission_text: text, status: "submitted", submitted_at: new Date().toISOString() }, { onConflict: "assignment_id,student_id" }); setMessage(error ? error.message : "Assignment submitted successfully."); setSaving(false); if (!error) onSaved(); }; return <article className="dashboard-panel assignment-card"><div className="panel-heading-row"><div><p className="dashboard-eyebrow">{subject}</p><h2>{assignment.title}</h2></div><span className={`status-pill ${assignment.submitted ? "status-present" : "status-pending"}`}>{assignment.submitted ? assignment.submitted.status : "Not submitted"}</span></div><p>{assignment.description}</p><span className="assignment-due">Due: {assignment.due_at ? new Date(assignment.due_at).toLocaleDateString() : "No due date"} · {assignment.max_score} points</span><form onSubmit={submit} className="portal-form"><textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Write your answer or submission note…" required /><button className="dashboard-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Submit assignment"}</button>{message && <small className="form-feedback">{message}</small>}</form>{assignment.submitted?.feedback && <div className="feedback-box"><strong>Teacher feedback</strong><p>{assignment.submitted.feedback}</p></div>}</article>; }

function MaterialsView({ dashboard }: { dashboard: DashboardState }) { return <ModuleLayout eyebrow="Class resources" title="Materials" intro="Download files and images shared by your teachers."><div className="material-list student-material-list">{dashboard.materials.length ? dashboard.materials.map((material) => { const url = supabase.storage.from("learning-materials").getPublicUrl(material.file_path).data.publicUrl; return <a className="dashboard-panel material-item" key={material.id} href={url} target="_blank" rel="noreferrer"><span className="material-icon">{material.file_type.startsWith("image/") ? "▧" : "▤"}</span><span><strong>{material.title}</strong><small>{dashboard.subjects[material.subject_id] ?? "Subject"} · {material.file_name}{material.description ? ` · ${material.description}` : ""}</small></span><span className="material-arrow">Download ↗</span></a>; }) : <div className="dashboard-panel"><p className="empty-dashboard-state">Your teachers have not shared any materials yet.</p></div>}</div></ModuleLayout>; }

function Announcements({ announcements }: { announcements: DashboardState["announcements"] }) { return <ModuleLayout eyebrow="School communication" title="Announcements" intro="Important messages from Dodola Ifa Boru School."><div className="dashboard-panel"><AnnouncementsList announcements={announcements} /></div></ModuleLayout>; }
function AnnouncementsList({ announcements }: { announcements: DashboardState["announcements"] }) { return announcements.length ? <div className="announcement-list">{announcements.map((announcement) => <article className="announcement-item" key={announcement.id}><span className="announcement-dot" /><div><h3>{announcement.title}</h3><p>{announcement.message}</p>{announcement.published_at && <time dateTime={announcement.published_at}>{new Date(announcement.published_at).toLocaleDateString()}</time>}</div></article>)}</div> : <p className="empty-dashboard-state">No announcements have been published yet.</p>; }
function SimpleModule({ icon, title, text }: { icon: string; title: string; text: string }) { return <ModuleLayout eyebrow="Student portal module" title={title} intro={text}><section className="feature-empty-state"><span className="feature-empty-icon">{icon}</span><p>Connect this service when the school is ready to manage it.</p></section></ModuleLayout>; }
function ModuleLayout({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro: string; children: React.ReactNode }) { return <div className="dashboard-content-wrap"><section className="dashboard-welcome dashboard-welcome-compact"><div><p className="dashboard-eyebrow">{eyebrow}</p><h2>{title}</h2><p>{intro}</p></div></section>{children}</div>; }
