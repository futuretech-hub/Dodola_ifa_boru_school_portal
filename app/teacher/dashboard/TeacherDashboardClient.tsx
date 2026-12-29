"use client";

import Image from "next/image";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import PortalShell from "@/components/PortalShell";
import { PortalDialog } from "@/components/PortalDialog";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { flushOfflineMutations, queueOfflineAttendance, registerOfflineSyncEvents, type OfflineAttendanceMutation } from "@/lib/offline-sync";
import { schoolCalendarEvents, type SchoolCalendarEvent } from "@/lib/school-calendar";

type Section = "overview" | "classes" | "students" | "admissions" | "attendance" | "assignments" | "grades" | "materials" | "timetable" | "calendar" | "announcements" | "profile";
type MenuItem = { id: Section; label: string; icon: string; description: string };
type Teaching = { id: string; subjectId: string; subject: string; sectionId: string; grade: number; section: string };
type Student = { id: string; full_name: string; account_status: string; sectionId: string };
type RegistrationRequest = { id: string; user_id: string; full_name: string; gender: string; grade: number; section: string; status: string; created_at: string };
type Assignment = { id: string; title: string; description: string; due_at: string | null; max_score: number; subject_id: string; grade_section_id: string };
type Submission = { id: string; assignment_id: string; student_id: string; status: string; score: number | null; feedback: string | null };
type GradeSectionOption = { id: string; grade: number; section: string };
type Grade = { id: string; student_id: string; subject_id: string; grade_section_id: string; teacher_id: string; term: string; score: number; max_score: number; remarks: string | null };
type Session = { id: string; grade_section_id: string; attendance_date: string; title: string };
type Material = { id: string; title: string; description: string; file_path: string; file_name: string; file_type: string; file_size: number; subject_id: string; grade_section_id: string; created_at: string };
type TimetableEntry = { id: string; grade_section_id: string; subject_id: string; teacher_id: string; weekday: number; starts_at: string; ends_at: string; room: string | null };

const menu: MenuItem[] = [
  { id: "overview", label: "Dashboard", icon: "⌂", description: "Your teaching overview" },
  { id: "classes", label: "My Classes", icon: "▦", description: "View your class groups" },
  { id: "students", label: "Students", icon: "◎", description: "View your students" },
  { id: "admissions", label: "Admissions", icon: "✦", description: "Approve class registration requests" },
  { id: "attendance", label: "Attendance", icon: "◷", description: "Record daily attendance" },
  { id: "assignments", label: "Assignments", icon: "✓", description: "Publish and review classwork" },
  { id: "grades", label: "Grades", icon: "▤", description: "Publish student results" },
  { id: "materials", label: "Materials", icon: "↥", description: "Share files and images" },
  { id: "timetable", label: "Timetable", icon: "▦", description: "Your weekly teaching schedule" },
  { id: "calendar", label: "Calendar", icon: "▩", description: "Due dates and school days" },
  { id: "announcements", label: "Announcements", icon: "✦", description: "Share updates with students" },
];

export default function TeacherDashboard() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [teaching, setTeaching] = useState<Teaching[]>([]);
  const [subjectNames, setSubjectNames] = useState<Record<string, string>>({});
  const [homeroomSections, setHomeroomSections] = useState<GradeSectionOption[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [requests, setRequests] = useState<RegistrationRequest[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [active, setActive] = useState<Section>("overview");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { router.replace("/"); return; }
    const id = auth.user.id;
    const [profile, teacherRows, subjectRows, sectionRows, assignmentRows, gradeRows, homeroomRows, materialRows, requestRows] = await Promise.all([
      supabase.from("profiles").select("full_name, role").eq("id", id).single(),
      supabase.from("teacher_assignments").select("id, subject_id, grade_section_id").eq("teacher_id", id),
      supabase.from("subjects").select("id, name"),
      supabase.from("grade_sections").select("id, grade, section"),
      supabase.from("assignments").select("id, title, description, due_at, max_score, subject_id, grade_section_id").eq("teacher_id", id).order("created_at", { ascending: false }),
      supabase.from("grade_records").select("id, student_id, subject_id, grade_section_id, teacher_id, term, score, max_score, remarks").eq("teacher_id", id).order("created_at", { ascending: false }),
      supabase.from("homeroom_assignments").select("grade_section_id").eq("teacher_id", id),
      supabase.from("teacher_materials").select("id, title, description, file_path, file_name, file_type, file_size, subject_id, grade_section_id, created_at").eq("teacher_id", id).order("created_at", { ascending: false }),
      supabase.from("student_applications").select("id, user_id, full_name, gender, grade, section, status, created_at").eq("status", "pending").order("created_at", { ascending: true }),
    ]);
    const initialError = firstQueryError([profile, teacherRows, subjectRows, sectionRows, assignmentRows, gradeRows, homeroomRows, materialRows, requestRows]);
    if (initialError) { setError(describeQueryError(initialError, "Could not load the teacher workspace.")); setLoading(false); return; }
    if (!profile.data || profile.data.role !== "teacher") { setError("This account is not configured as a teacher account."); setLoading(false); return; }
    const subjects = new Map((subjectRows.data ?? []).map((row) => [row.id, row.name]));
    const sections = new Map((sectionRows.data ?? []).map((row) => [row.id, row]));
    const rows = teacherRows.data ?? [];
    const sectionIds = [...new Set([...rows.map((row) => row.grade_section_id), ...(homeroomRows.data ?? []).map((row) => row.grade_section_id)])];
    const enrollments = sectionIds.length ? await supabase.from("student_enrollments").select("student_id, grade_section_id").in("grade_section_id", sectionIds).eq("status", "active") : { data: [] as { student_id: string; grade_section_id: string }[], error: null };
    const homeroomGrades = sectionIds.length ? await supabase.from("grade_records").select("id, student_id, subject_id, grade_section_id, teacher_id, term, score, max_score, remarks").in("grade_section_id", sectionIds).order("created_at", { ascending: false }) : { data: [] as Grade[], error: null };
    const studentIds = [...new Set((enrollments.data ?? []).map((row) => row.student_id))];
    const profiles = studentIds.length ? await supabase.from("profiles").select("id, full_name, account_status").in("id", studentIds) : { data: [] as { id: string; full_name: string; account_status: string }[], error: null };
    const teacherAssignments = rows.map((row) => { const section = sections.get(row.grade_section_id); return { id: row.id, subjectId: row.subject_id, subject: subjects.get(row.subject_id) ?? "Subject", sectionId: row.grade_section_id, grade: section?.grade ?? 0, section: section?.section ?? "—" }; });
    const assignmentIds = (assignmentRows.data ?? []).map((row) => row.id);
    const submissionRows = assignmentIds.length ? await supabase.from("assignment_submissions").select("id, assignment_id, student_id, status, score, feedback").in("assignment_id", assignmentIds) : { data: [] as Submission[], error: null };
    const sessionRows = await supabase.from("attendance_sessions").select("id, grade_section_id, attendance_date, title").eq("teacher_id", id).order("attendance_date", { ascending: false });
    const timetableRows = sectionIds.length ? await supabase.from("timetable_entries").select("id, grade_section_id, subject_id, teacher_id, weekday, starts_at, ends_at, room").in("grade_section_id", sectionIds).order("weekday").order("starts_at") : { data: [] as TimetableEntry[], error: null };
    const secondaryError = firstQueryError([enrollments, homeroomGrades, profiles, submissionRows, sessionRows, timetableRows]);
    if (secondaryError) { setError(describeQueryError(secondaryError, "Could not load all teacher workspace data.")); setLoading(false); return; }
    setName(profile.data.full_name); setTeaching(teacherAssignments); setSubjectNames(Object.fromEntries((subjectRows.data ?? []).map((row) => [row.id, row.name]))); setHomeroomSections((homeroomRows.data ?? []).map((row) => sections.get(row.grade_section_id)).filter((section): section is { id: string; grade: number; section: string } => Boolean(section)));
    setStudents((enrollments.data ?? []).map((row) => ({ id: row.student_id, full_name: profiles.data?.find((p) => p.id === row.student_id)?.full_name ?? "Student", account_status: profiles.data?.find((p) => p.id === row.student_id)?.account_status ?? "active", sectionId: row.grade_section_id })));
    setRequests(requestRows.data ?? []);
    setAssignments(assignmentRows.data ?? []); setSubmissions(submissionRows.data ?? []); setGrades(homeroomGrades.data?.length ? homeroomGrades.data : gradeRows.data ?? []); setSessions(sessionRows.data ?? []); setMaterials(materialRows.data ?? []); setTimetable((timetableRows.data ?? []) as TimetableEntry[]); setLoading(false);
  };

  // Authenticated workspace data is loaded once when the page opens.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [router]);
  // Deep links such as /timetable "View timetable" land here as ?section=timetable.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("section") as Section | null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (requested && menu.some((item) => item.id === requested)) setActive(requested);
  }, []);
  const signOut = async () => { await supabase.auth.signOut(); router.replace("/"); };
  const select = (section: Section) => { setActive(section); setDrawerOpen(false); };
  const current = active === "profile" ? { label: "My Profile" } : menu.find((item) => item.id === active) ?? menu[0];

  if (loading) return <main className="dashboard-shell"><p className="dashboard-loading">Loading your teacher workspace…</p></main>;
  if (error) return <main className="dashboard-shell"><section className="dashboard-message-card"><Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} /><h1>Teacher portal unavailable</h1><p>{error}</p><button className="dashboard-button" onClick={signOut} type="button">Return to login</button></section></main>;

  const homeroomKeysForBadge = new Set(homeroomSections.map((section) => `${section.grade}${section.section}`));
  const pendingAdmissionsCount = requests.filter((request) => homeroomKeysForBadge.has(`${request.grade}${request.section}`)).length;
  const ungradedCount = submissions.filter((submission) => submission.score === null).length;
  return (
    <PortalShell
      brandSubtitle="Teacher portal"
      workspaceLabel="Teacher workspace"
      navLabel="Teacher portal menu"
      items={menu.map((item) => ({
        ...item,
        badge: item.id === "admissions" && pendingAdmissionsCount > 0 ? pendingAdmissionsCount : item.id === "assignments" && ungradedCount > 0 ? ungradedCount : undefined,
      }))}
      activeId={active}
      heading={current.label}
      userName={name}
      mobileOpen={drawerOpen}
      onToggleMobile={() => setDrawerOpen((open) => !open)}
      onCloseMobile={() => setDrawerOpen(false)}
      onSelect={(id) => select(id as Section)}
      onProfile={() => select("profile")}
      onSignOut={signOut}
    >
      {active === "overview" && <Overview name={name} teaching={teaching} homeroomSections={homeroomSections} students={students} assignments={assignments} requests={requests} submissions={submissions} timetable={timetable} subjectNames={subjectNames} onNavigate={select} />}
      {active === "classes" && <Classes teaching={teaching} homeroomSections={homeroomSections} students={students} onNavigate={select} />}
      {active === "students" && <Students students={students} onSaved={load} />}
      {active === "admissions" && <Admissions requests={requests} homeroomSections={homeroomSections} onSaved={load} />}
      {active === "attendance" && <Attendance teaching={teaching} homeroomSections={homeroomSections} students={students} sessions={sessions} onSaved={load} />}
      {active === "assignments" && <AssignmentManager teaching={teaching} assignments={assignments} submissions={submissions} students={students} onSaved={load} />}
      {active === "grades" && <GradeManager teaching={teaching} students={students} grades={grades} subjectNames={subjectNames} homeroomSections={homeroomSections} onSaved={load} />}
      {active === "materials" && <MaterialManager teaching={teaching} materials={materials} subjectNames={subjectNames} onSaved={load} />}
      {active === "timetable" && <TeacherTimetable timetable={timetable} teaching={teaching} homeroomSections={homeroomSections} subjectNames={subjectNames} />}
      {active === "calendar" && <TeacherCalendar assignments={assignments} sessions={sessions} teaching={teaching} />}
      {active === "announcements" && <AnnouncementManager />}
      {active === "profile" && <Profile name={name} teaching={teaching} />}
    </PortalShell>
  );
}

function Shell({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) { return <div className="dashboard-content-wrap teacher-content-wrap"><section className="dashboard-welcome dashboard-welcome-compact"><div><p className="dashboard-eyebrow">Teacher portal</p><h2>{title}</h2><p>{intro}</p></div></section>{children}</div>; }
function Overview({ name, teaching, homeroomSections, students, assignments, requests, submissions, timetable, subjectNames, onNavigate }: { name: string; teaching: Teaching[]; homeroomSections: GradeSectionOption[]; students: Student[]; assignments: Assignment[]; requests: RegistrationRequest[]; submissions: Submission[]; timetable: TimetableEntry[]; subjectNames: Record<string, string>; onNavigate: (section: Section) => void }) { const [now] = useState(() => Date.now()); const homeroomKeys = new Set(homeroomSections.map((section) => `${section.grade}${section.section}`));
  const pendingAdmissions = requests.filter((request) => homeroomKeys.has(`${request.grade}${request.section}`)).length; const ungradedSubmissions = submissions.filter((submission) => submission.score === null).length; const overdueAssignments = assignments.filter((assignment) => assignment.due_at && new Date(assignment.due_at).getTime() < now).length;
  const subjectsLine = [...new Set(teaching.map((item) => item.subject))].join(", ");
  const homeroomLine = homeroomSections.map((section) => `Grade ${section.grade}${section.section}`).join(", ");
  const intro = [subjectsLine ? `Teach ${subjectsLine}` : "", homeroomLine ? `${homeroomLine} homeroom` : "", "attendance, assignments, and grades from one place"].filter(Boolean).join(" · ");
  const weekday = new Date().getDay();
  const todayLessons = (weekday >= 1 && weekday <= 5 ? timetable.filter((entry) => entry.weekday === weekday) : []).slice().sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return <Shell title={`Welcome, ${name.split(" ")[0]}`} intro={intro || "Manage attendance, assignments, and grades from one place."}><section className="teacher-summary-grid"><article className="dashboard-stat-card dashboard-stat-card-accent"><span className="stat-label">Teaching classes</span><strong>{teaching.length}</strong><span>Assigned groups</span></article><article className="dashboard-stat-card"><span className="stat-label">Students</span><strong>{students.length}</strong><span>Active enrollments</span></article><article className="dashboard-stat-card"><span className="stat-label">Assignments</span><strong>{assignments.length}</strong><span>Published classwork</span></article></section><section className="teacher-panel"><p className="dashboard-eyebrow">Needs attention</p><h2>Keep the teaching queue moving</h2><div className="teacher-attention-grid"><article className="attention-card"><span>Pending admissions</span><strong>{pendingAdmissions}</strong><span>Registration requests waiting for review</span><button type="button" onClick={() => onNavigate("admissions")}>Review admissions</button></article><article className="attention-card"><span>Ungraded submissions</span><strong>{ungradedSubmissions}</strong><span>Student submissions without a score</span><button type="button" onClick={() => onNavigate("assignments")}>Open submissions</button></article><article className="attention-card"><span>Past-due assignments</span><strong>{overdueAssignments}</strong><span>Published work past its due date</span><button type="button" onClick={() => onNavigate("assignments")}>View assignments</button></article></div></section><section className="teacher-panel"><p className="dashboard-eyebrow">Responsibilities</p><h2>Teaching and homeroom classes</h2><div className="teacher-assignment-list">{teaching.map((item) => <article className="teacher-assignment-item" key={item.id}><div className="teacher-assignment-icon">{item.subject.charAt(0).toUpperCase()}</div><div><strong>{item.subject}</strong><span>Grade {item.grade} · Section {item.section}</span></div><span className="homeroom-pill">Class tools</span></article>)}</div></section>{todayLessons.length > 0 && <section className="teacher-panel today-lessons"><p className="dashboard-eyebrow">Today at school</p><h2>Your lessons today</h2><div className="portal-list">{todayLessons.map((entry) => <div className="portal-list-row" key={entry.id}><div><strong>{subjectNames[entry.subject_id] || "Lesson"}</strong><span>{entry.starts_at.slice(0, 5)}–{entry.ends_at.slice(0, 5)}{entry.room ? ` · Room ${entry.room}` : ""}</span></div><span className="status-pill status-present">Today</span></div>)}</div><button className="dashboard-outline-button compact-button" type="button" onClick={() => onNavigate("timetable")}>Full timetable</button></section>}</Shell>; }
function Classes({ teaching, homeroomSections, students, onNavigate }: { teaching: Teaching[]; homeroomSections: GradeSectionOption[]; students: Student[]; onNavigate: (section: Section) => void }) {
  const homeroomIds = new Set(homeroomSections.map((section) => section.id));
  const studentCounts = new Map<string, number>();
  for (const student of students) studentCounts.set(student.sectionId, (studentCounts.get(student.sectionId) ?? 0) + 1);
  const rows = teaching.map((item) => ({ key: item.id, subject: item.subject, grade: item.grade, section: item.section, sectionId: item.sectionId, isHomeroom: homeroomIds.has(item.sectionId) }));
  const taughtSectionIds = new Set(teaching.map((item) => item.sectionId));
  for (const homeroom of homeroomSections) {
    if (!taughtSectionIds.has(homeroom.id)) rows.push({ key: `homeroom-${homeroom.id}`, subject: "Homeroom class", grade: homeroom.grade, section: homeroom.section, sectionId: homeroom.id, isHomeroom: true });
  }
  rows.sort((a, b) => Number(b.isHomeroom) - Number(a.isHomeroom) || a.grade - b.grade || a.section.localeCompare(b.section) || a.subject.localeCompare(b.subject));
  return (
    <Shell title="My Classes" intro="Your assigned subjects and class groups, one row per class. Your homeroom class is tagged below.">
      <div className="dashboard-panel table-panel classes-panel">
        <div className="panel-heading-row">
          <h2>Assigned classes</h2>
          <span className="panel-count">{rows.length} {rows.length === 1 ? "class" : "classes"}</span>
        </div>
        {rows.length ? (
          <div className="portal-list classes-list">
            {rows.map((row) => (
              <div className="portal-list-row class-row" key={row.key}>
                <span className="teacher-assignment-icon" aria-hidden="true">{row.subject.charAt(0).toUpperCase()}</span>
                <div>
                  <strong>Grade {row.grade} · Section {row.section}</strong>
                  <span>{row.subject} · {studentCounts.get(row.sectionId) ?? 0} students</span>
                </div>
                <div className="class-row-tags">
                  {row.isHomeroom && <span className="homeroom-pill">Homeroom</span>}
                  <button className="dashboard-outline-button compact-button" type="button" onClick={() => onNavigate("students")}>View students</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-dashboard-state">No classes assigned yet. Your subjects and class groups will appear here once the school assigns them.</p>
        )}
      </div>
    </Shell>
  );
}
function Students({ students, onSaved }: { students: Student[]; onSaved: () => void }) {
  const [selected, setSelected] = useState<Student | null>(null);
  const [message, setMessage] = useState("");
  const deactivate = async () => {
    if (!selected) return;
    const result = await supabase.rpc("deactivate_student", { p_student_id: selected.id });
    setMessage(result.error ? describeQueryError(result.error, "Could not deactivate this student.") : `${selected.full_name} was withdrawn without deleting academic history.`);
    setSelected(null);
    if (!result.error) onSaved();
  };
  return <><Shell title="Students" intro="Students enrolled in your assigned classes. Deactivation withdraws a student without deleting their records."><div className="dashboard-panel table-panel"><div className="portal-list">{students.length ? students.map((student, i) => <div className="portal-list-row" key={student.id}><div><strong>{i + 1}. {student.full_name}</strong><span>Account: {student.account_status}</span></div><div className="request-actions"><span className={`status-pill ${student.account_status === "active" ? "status-present" : "status-absent"}`}>{student.account_status}</span>{student.account_status === "active" && <button className="dashboard-outline-button danger-button" type="button" onClick={() => setSelected(student)}>Deactivate</button>}</div></div>) : <p className="empty-dashboard-state">No active students yet.</p>}</div>{message && <small className="form-feedback" role="status">{message}</small>}</div></Shell><PortalDialog open={Boolean(selected)} title={`Deactivate ${selected?.full_name ?? "student"}?`} description="This withdraws the active enrollment and disables portal access, but preserves grades, attendance, assignments, and submissions." confirmLabel="Deactivate student" tone="danger" onCancel={() => setSelected(null)} onConfirm={() => void deactivate()} /></>;
}
function Admissions({ requests, homeroomSections, onSaved }: { requests: RegistrationRequest[]; homeroomSections: GradeSectionOption[]; onSaved: () => void }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [decision, setDecision] = useState<{ request: RegistrationRequest; action: "approve" | "reject" } | null>(null);
  const [note, setNote] = useState("");

  // Only registrations for a class this teacher is the homeroom teacher of.
  // The database enforces the same rule; filtering here stops the list lying.
  const homeroomKeys = new Set(homeroomSections.map((section) => `${section.grade}${section.section}`));
  const mine = requests.filter((request) => homeroomKeys.has(`${request.grade}${request.section}`));
  const others = requests.filter((request) => !homeroomKeys.has(`${request.grade}${request.section}`));

  const decide = async () => {
    if (!decision) return;
    const { request, action } = decision;
    setBusyId(request.id);
    setMessage("");
    setError("");
    const rpcName = action === "approve" ? "approve_student_application" : "reject_student_application";
    const result = await supabase.rpc(rpcName, { p_application_id: request.id, p_note: note.trim() || null });
    setBusyId("");
    setDecision(null);
    setNote("");
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setMessage(
      action === "approve"
        ? `${request.full_name} was admitted to Grade ${request.grade}${request.section} and can sign in now.`
        : `${request.full_name} was not admitted. The decision is recorded.`,
    );
    onSaved();
  };

  const homeroomLabel = homeroomSections.length
    ? homeroomSections.map((section) => `Grade ${section.grade}${section.section}`).join(", ")
    : "";

  return (
    <>
      <Shell
        title="Admissions"
        intro={
          homeroomSections.length
            ? `Registration requests for your homeroom class${homeroomSections.length > 1 ? "es" : ""}: ${homeroomLabel}. Approving activates the student account and enrolls them in that class.`
            : "You are not a homeroom teacher yet, so you have no class to admit students into. An academic leader assigns homeroom teachers."
        }
      >
        <div className="dashboard-panel table-panel">
          <div className="portal-list">
            {mine.length ? mine.map((request) => (
              <div className="portal-list-row" key={request.id}>
                <div>
                  <strong>{request.full_name}</strong>
                  <span>{request.gender} · Grade {request.grade}{request.section} · Requested {new Date(request.created_at).toLocaleDateString()}</span>
                </div>
                <div className="request-actions">
                  <span className="status-pill status-pending">pending</span>
                  <button className="dashboard-button compact-button" type="button" disabled={busyId === request.id} onClick={() => setDecision({ request, action: "approve" })}>
                    Approve
                  </button>
                  <button className="dashboard-outline-button danger-button" type="button" disabled={busyId === request.id} onClick={() => setDecision({ request, action: "reject" })}>
                    Reject
                  </button>
                </div>
              </div>
            )) : (
              <p className="empty-dashboard-state">
                {homeroomSections.length
                  ? "No pending registration for your homeroom class right now."
                  : "No homeroom class is assigned to you yet."}
              </p>
            )}
          </div>
          {message && <small className="form-feedback" role="status">{message}</small>}
          {error && <small className="form-feedback is-error" role="alert">{error}</small>}
          {others.length > 0 && (
            <p className="admissions-note">
              {others.length} other registration{others.length === 1 ? "" : "s"} are waiting for their own homeroom teacher.
              They are not yours to review.
            </p>
          )}
        </div>
      </Shell>

      <PortalDialog
        open={Boolean(decision)}
        title={decision?.action === "approve" ? `Admit ${decision?.request.full_name ?? "this student"}?` : `Reject ${decision?.request.full_name ?? "this student"}?`}
        description={
          decision?.action === "approve"
            ? `They are enrolled in Grade ${decision?.request.grade ?? ""}${decision?.request.section ?? ""} and can sign in immediately.`
            : "Their account is disabled. The request stays on record, so an academic leader can still review it."
        }
        confirmLabel={decision?.action === "approve" ? "Admit student" : "Reject request"}
        tone={decision?.action === "approve" ? "default" : "danger"}
        onCancel={() => { setDecision(null); setNote(""); }}
        onConfirm={() => void decide()}
      >
        <div className="portal-dialog-form">
          <label>
            {decision?.action === "approve" ? "Note to keep on record (optional)" : "Reason (optional)"}
            <textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Recorded with your decision" />
          </label>
        </div>
      </PortalDialog>
    </>
  );
}

function Attendance({ teaching, homeroomSections, students, sessions, onSaved }: { teaching: Teaching[]; homeroomSections: GradeSectionOption[]; students: Student[]; sessions: Session[]; onSaved: () => void }) {
  const sectionOptions = [...new Map([...teaching.map((item) => ({ id: item.sectionId, grade: item.grade, section: item.section, label: `${item.subject} · Grade ${item.grade}${item.section}` })), ...homeroomSections.map((item) => ({ ...item, label: `Homeroom · Grade ${item.grade}${item.section}` }))].map((item) => [item.id, item])).values()];
  const [sectionId, setSectionId] = useState(sectionOptions[0]?.id ?? "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState("Daily homeroom attendance");
  const [status, setStatus] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const roster = students.filter((student) => student.sectionId === sectionId);
  const counts = { present: roster.filter((student) => (status[student.id] || "present") === "present").length, absent: roster.filter((student) => status[student.id] === "absent").length, late: roster.filter((student) => status[student.id] === "late").length, excused: roster.filter((student) => status[student.id] === "excused").length };
  const markAll = (nextStatus: string) => setStatus(Object.fromEntries(roster.map((student) => [student.id, nextStatus])));
  const syncMutation = async (mutation: OfflineAttendanceMutation) => {
    const session = await supabase.from("attendance_sessions").upsert({ teacher_id: mutation.payload.teacherId, grade_section_id: mutation.payload.gradeSectionId, attendance_date: mutation.payload.attendanceDate, title: mutation.payload.title }, { onConflict: "teacher_id,grade_section_id,attendance_date" }).select("id").single();
    if (session.error || !session.data) throw session.error ?? new Error("Could not sync the offline attendance session.");
    const result = await supabase.from("attendance_records").upsert(mutation.payload.records.map((record) => ({ session_id: session.data.id, student_id: record.studentId, status: record.status, note: record.note })), { onConflict: "session_id,student_id" });
    if (result.error) throw result.error;
  };
  const syncQueuedAttendance = async () => {
    if (!navigator.onLine) return;
    const count = await flushOfflineMutations(syncMutation);
    if (count) { setMessage(`${count} saved attendance register${count === 1 ? "" : "s"} synchronized successfully.`); onSaved(); }
  };
  // The active attendance screen owns synchronization for queued attendance records.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => registerOfflineSyncEvents(() => { void syncQueuedAttendance(); }), [sectionId]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setMessage(""); setSaving(true);
    const { data } = await supabase.auth.getUser();
    if (!data.user) { setMessage("Your session has expired. Please log in again."); setSaving(false); return; }
    if (!sectionId || !roster.length) { setMessage("Choose a class with active students first."); setSaving(false); return; }
    const payload = { teacherId: data.user.id, gradeSectionId: sectionId, attendanceDate: date, title: title.trim() || "Daily homeroom attendance", records: roster.map((student) => ({ studentId: student.id, status: status[student.id] || "present", note: notes[student.id]?.trim() || null })) };
    if (!navigator.onLine) {
      try { await queueOfflineAttendance(payload); setMessage("This attendance register is saved on this device and will synchronize automatically when the connection returns."); } catch { setMessage("Local storage is unavailable. Keep this page open and reconnect before saving again."); }
      setSaving(false); return;
    }
    const session = await supabase.from("attendance_sessions").upsert({ teacher_id: data.user.id, grade_section_id: sectionId, attendance_date: date, title: payload.title }, { onConflict: "teacher_id,grade_section_id,attendance_date" }).select("id").single();
    if (session.error || !session.data) { setMessage(describeQueryError(session.error, "Could not save the attendance session.")); setSaving(false); return; }
    const result = await supabase.from("attendance_records").upsert(payload.records.map((record) => ({ session_id: session.data.id, student_id: record.studentId, status: record.status, note: record.note })), { onConflict: "session_id,student_id" });
    setMessage(result.error ? describeQueryError(result.error, "Could not save attendance records.") : `Attendance saved for ${roster.length} students. Present ${counts.present}, absent ${counts.absent}, late ${counts.late}, excused ${counts.excused}.`);
    setSaving(false); if (!result.error) onSaved();
  };
  return <Shell title="Homeroom attendance" intro="Take one reliable daily register for your homeroom. Bulk mark the class, adjust individual students, add notes, and save a dated record."><form className="dashboard-panel portal-form attendance-workspace" onSubmit={save}><div className="attendance-toolbar"><label>Class<select value={sectionId} onChange={(event) => { setSectionId(event.target.value); setStatus({}); setNotes({}); }} required><option value="">Choose a class</option>{sectionOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label><label>Register title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label></div><div className="attendance-bulk-actions" aria-label="Bulk attendance actions"><span>Mark whole class:</span><button type="button" className="dashboard-outline-button" onClick={() => markAll("present")}>All present</button><button type="button" className="dashboard-outline-button" onClick={() => markAll("absent")}>All absent</button><button type="button" className="dashboard-outline-button" onClick={() => markAll("late")}>All late</button></div><div className="attendance-summary" aria-live="polite"><span><b>{roster.length}</b> students</span><span className="attendance-summary-present"><b>{counts.present}</b> present</span><span className="attendance-summary-absent"><b>{counts.absent}</b> absent</span><span className="attendance-summary-late"><b>{counts.late}</b> late</span><span className="attendance-summary-excused"><b>{counts.excused}</b> excused</span></div><div className="portal-list attendance-editor">{roster.length ? roster.map((student, index) => <div className="portal-list-row attendance-row" key={student.id}><div className="attendance-student"><span className="attendance-number">{index + 1}</span><strong>{student.full_name}</strong></div><select aria-label={`Attendance status for ${student.full_name}`} value={status[student.id] || "present"} onChange={(event) => setStatus((current) => ({ ...current, [student.id]: event.target.value }))}><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option><option value="excused">Excused</option></select><input aria-label={`Attendance note for ${student.full_name}`} placeholder="Optional note" value={notes[student.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [student.id]: event.target.value }))} /></div>) : <p className="empty-dashboard-state">No active students are enrolled in this homeroom class yet.</p>}</div><button className="dashboard-button" type="submit" disabled={saving || !roster.length}>{saving ? "Saving attendance…" : "Save daily attendance"}</button>{message && <small className="form-feedback" role="status">{message}</small>}</form><div className="dashboard-panel table-panel"><p className="dashboard-eyebrow">Recent registers</p>{sessions.filter((session) => session.grade_section_id === sectionId).slice(0, 7).map((session) => <div className="portal-list-row" key={session.id}><strong>{session.title}</strong><span>{new Date(session.attendance_date).toLocaleDateString()}</span></div>)}{!sessions.filter((session) => session.grade_section_id === sectionId).length && <p className="empty-dashboard-state">No register has been saved for this class yet.</p>}</div></Shell>;
}
function AssignmentManager({ teaching, assignments, submissions, students, onSaved }: { teaching: Teaching[]; assignments: Assignment[]; submissions: Submission[]; students: Student[]; onSaved: () => void }) {
  const [teachingId, setTeachingId] = useState(teaching[0]?.id ?? "");
  const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [due, setDue] = useState(""); const [message, setMessage] = useState(""); const [publishing, setPublishing] = useState(false);
  const [grading, setGrading] = useState<Submission | null>(null); const [score, setScore] = useState(""); const [feedback, setFeedback] = useState("");
  const selected = teaching.find((item) => item.id === teachingId) ?? teaching[0];
  const publish = async (event: FormEvent) => { event.preventDefault(); if (!selected) { setMessage("Choose a class and subject first."); return; } setPublishing(true); const { data } = await supabase.auth.getUser(); if (!data.user) { setMessage("Your session has expired. Please log in again."); setPublishing(false); return; } const result = await supabase.from("assignments").insert({ teacher_id: data.user.id, subject_id: selected.subjectId, grade_section_id: selected.sectionId, title: title.trim(), description: description.trim(), due_at: due ? new Date(due).toISOString() : null, max_score: 100, is_published: true }); setMessage(result.error ? describeQueryError(result.error, "Could not publish the assignment.") : `Assignment published for Grade ${selected.grade}${selected.section} · ${selected.subject}.`); if (!result.error) { setTitle(""); setDescription(""); setDue(""); onSaved(); } setPublishing(false); };
  const openGrade = (submission: Submission) => { setGrading(submission); setScore(submission.score?.toString() ?? ""); setFeedback(submission.feedback ?? ""); };
  const saveGrade = async () => { if (!grading) return; const numericScore = Number(score); if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) { setMessage("Score must be a number from 0 to 100."); return; } const result = await supabase.from("assignment_submissions").update({ score: numericScore, feedback: feedback.trim(), status: "graded" }).eq("id", grading.id); setMessage(result.error ? describeQueryError(result.error, "Could not save the grade.") : "Submission graded successfully."); setGrading(null); if (!result.error) onSaved(); };
  return <><Shell title="Assignments" intro="Publish classwork and review student submissions."><form className="dashboard-panel portal-form" onSubmit={publish}><div className="form-section-heading"><div><p className="dashboard-eyebrow">Publishing target</p><h2>{selected ? `Grade ${selected.grade}${selected.section} · ${selected.subject}` : "Choose a class"}</h2></div></div><label>Class and subject<select value={teachingId} onChange={(event) => setTeachingId(event.target.value)} required>{teaching.map((item) => <option key={item.id} value={item.id}>Grade {item.grade}{item.section} · {item.subject}</option>)}</select></label><label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Algebra practice" required /></label><label>Instructions<textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Explain what students should complete." required /></label><label>Due date<input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} /></label><button className="dashboard-button" type="submit" disabled={publishing || !selected}>{publishing ? "Publishing…" : "Publish assignment"}</button>{message && <small className="form-feedback" role="status">{message}</small>}</form><div className="assignment-grid">{assignments.map((item) => <article className="dashboard-panel assignment-card" key={item.id}><p className="dashboard-eyebrow">Published assignment</p><h2>{item.title}</h2><p>{item.description}</p><span className="assignment-due">{submissions.filter((row) => row.assignment_id === item.id).length} submissions · Due {item.due_at ? new Date(item.due_at).toLocaleDateString() : "No date"}</span>{submissions.filter((row) => row.assignment_id === item.id).map((row) => <div className="portal-list-row" key={row.id}><div><strong>{students.find((student) => student.id === row.student_id)?.full_name || "Student"}</strong><span>{row.status}{row.score !== null ? ` · ${row.score}/100` : ""}</span></div><button className="dashboard-outline-button" type="button" onClick={() => openGrade(row)}>Grade</button></div>)}</article>)}</div></Shell><PortalDialog open={Boolean(grading)} title="Grade submission" description="Record a score and feedback for the student." confirmLabel="Save grade" onCancel={() => setGrading(null)} onConfirm={() => void saveGrade()}><div className="portal-dialog-form"><label>Score out of 100<input type="number" min="0" max="100" value={score} onChange={(event) => setScore(event.target.value)} /></label><label>Feedback<textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="Add helpful feedback" /></label></div></PortalDialog></>;
}
function GradeManager({ teaching, students, grades, subjectNames, homeroomSections, onSaved }: { teaching: Teaching[]; students: Student[]; grades: Grade[]; subjectNames: Record<string, string>; homeroomSections: GradeSectionOption[]; onSaved: () => void }) {
  const [sectionId, setSectionId] = useState(teaching[0]?.sectionId ?? "");
  const activeSectionId = sectionId || teaching[0]?.sectionId || "";
  const sectionTeaching = teaching.filter((item) => item.sectionId === activeSectionId);
  const sectionOptions = [...new Map([...teaching.map((item) => ({ id: item.sectionId, grade: item.grade, section: item.section })), ...homeroomSections].map((item) => [item.id, item])).values()];
  const [subjectId, setSubjectId] = useState("");
  const [term, setTerm] = useState("Term 1");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const activeSubjectId = subjectId || sectionTeaching[0]?.subjectId || "";
  const selected = teaching.find((item) => item.sectionId === activeSectionId && item.subjectId === activeSubjectId);
  const roster = students.filter((student) => student.sectionId === activeSectionId);
  const editableGrades = grades.filter((grade) => grade.grade_section_id === activeSectionId && grade.subject_id === activeSubjectId && grade.term === term && grade.teacher_id === teacherId);
  const classGrades = grades.filter((grade) => grade.grade_section_id === activeSectionId && grade.term === term);
  const scoreFor = (studentId: string) => drafts[studentId] ?? editableGrades.find((grade) => grade.student_id === studentId)?.score?.toString() ?? "";
  const setScore = (studentId: string, value: string) => setDrafts((current) => ({ ...current, [studentId]: value }));
  const save = async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user || !selected) return;
    const rows = roster.filter((student) => scoreFor(student.id) !== "").map((student) => ({ teacher_id: data.user.id, student_id: student.id, subject_id: selected.subjectId, grade_section_id: selected.sectionId, term, score: Number(scoreFor(student.id)), max_score: 100, remarks: null }));
    if (rows.some((row) => !Number.isFinite(row.score) || row.score < 0 || row.score > row.max_score)) { setMessage("Scores must be numbers from 0 to 100."); return; }
    const result = await supabase.from("grade_records").upsert(rows, { onConflict: "teacher_id,student_id,subject_id,grade_section_id,term" });
    setMessage(result.error ? result.error.message : "Gradebook saved. Students can now see the updated results.");
    if (!result.error) { setDrafts({}); onSaved(); }
  };
  const downloadCsv = () => {
    const header = ["Student", "Class", "Subject", "Term", "Score", "Max score", "Remarks"];
    const rows = classGrades.map((grade) => [students.find((student) => student.id === grade.student_id)?.full_name ?? "Student", activeSectionId, subjectNames[grade.subject_id] ?? "Subject", grade.term, grade.score, grade.max_score, grade.remarks ?? ""]);
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = `gradebook-${activeSectionId || "class"}-${term.replaceAll(" ", "-")}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  useEffect(() => { void supabase.auth.getUser().then(({ data }) => setTeacherId(data.user?.id ?? "")); }, []);
  return <Shell title="Grades" intro="Enter grades in a spreadsheet-style classbook. Teachers can edit only subjects they teach; homeroom teachers can review all subjects for their class."><div className="gradebook-toolbar dashboard-panel"><label>Class<select value={activeSectionId} onChange={(event) => { setSectionId(event.target.value); setSubjectId(""); setDrafts({}); }}>{sectionOptions.map((item) => <option key={item.id} value={item.id}>Grade {item.grade}{item.section}</option>)}</select></label><label>Subject<select value={activeSubjectId} onChange={(event) => setSubjectId(event.target.value)} disabled={!sectionTeaching.length}>{sectionTeaching.map((item) => <option key={item.subjectId} value={item.subjectId}>{item.subject}</option>)}</select></label><label>Term<input value={term} onChange={(event) => setTerm(event.target.value)} /></label><button className="dashboard-button" type="button" onClick={() => void save()} disabled={!selected || !roster.length}>Save gradebook</button><button className="dashboard-outline-button" type="button" onClick={downloadCsv} disabled={!classGrades.length}>Download CSV</button></div>{message && <p className="form-feedback gradebook-message">{message}</p>}<div className="dashboard-panel gradebook-panel"><div className="gradebook-heading"><div><p className="dashboard-eyebrow">Editable subject gradebook</p><h2>{selected?.subject ?? "Choose a subject"}</h2></div><span>{roster.length} students</span></div><div className="gradebook-scroll"><table className="gradebook-table"><thead><tr><th>#</th><th>Student</th><th>Score / 100</th><th>Status</th></tr></thead><tbody>{roster.map((student, index) => <tr key={student.id}><td>{index + 1}</td><td><strong>{student.full_name}</strong></td><td><input aria-label={`Score for ${student.full_name}`} type="number" min="0" max="100" value={scoreFor(student.id)} onChange={(event) => setScore(student.id, event.target.value)} /></td><td>{editableGrades.some((grade) => grade.student_id === student.id) ? <span className="status-pill status-present">Saved</span> : <span className="status-pill status-pending">New</span>}</td></tr>)}</tbody></table></div>{!roster.length && <p className="empty-dashboard-state">No active students are enrolled in this class.</p>}</div><div className="dashboard-panel gradebook-panel homeroom-grade-panel"><div className="gradebook-heading"><div><p className="dashboard-eyebrow">Homeroom view</p><h2>All subject grades for this class</h2></div><span>{classGrades.length} records</span></div><div className="gradebook-scroll"><table className="gradebook-table"><thead><tr><th>Student</th><th>Subject</th><th>Term</th><th>Score</th><th>Entered by</th></tr></thead><tbody>{classGrades.map((grade) => <tr key={grade.id}><td>{students.find((student) => student.id === grade.student_id)?.full_name ?? "Student"}</td><td>{subjectNames[grade.subject_id] ?? "Other subject"}</td><td>{grade.term}</td><td><strong>{grade.score}/{grade.max_score}</strong></td><td>{grade.teacher_id === teacherId ? "You" : "Teacher"}</td></tr>)}</tbody></table></div>{!classGrades.length && <p className="empty-dashboard-state">No grades have been entered for this class yet.</p>}</div></Shell>; }
function MaterialManager({ teaching, materials, subjectNames, onSaved }: { teaching: Teaching[]; materials: Material[]; subjectNames: Record<string, string>; onSaved: () => void }) {
  const [teachingId, setTeachingId] = useState(teaching[0]?.id ?? "");
  const [title, setTitle] = useState(""); const [description, setDescription] = useState(""); const [message, setMessage] = useState(""); const [uploading, setUploading] = useState(false);
  const selected = teaching.find((item) => item.id === teachingId);
  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setMessage("");
    const input = event.currentTarget.elements.namedItem("material-file") as HTMLInputElement | null; const file = input?.files?.[0];
    if (!file || !selected) { setMessage("Choose a class and a file or image first."); return; }
    if (file.size > 10 * 1024 * 1024) { setMessage("Files must be 10 MB or smaller."); return; }
    setUploading(true); const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setMessage("Your session has expired. Please log in again."); setUploading(false); return; }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-"); const path = `${auth.user.id}/${crypto.randomUUID()}-${safeName}`;
    const stored = await supabase.storage.from("learning-materials").upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (stored.error) { setMessage(stored.error.message); setUploading(false); return; }
    const saved = await supabase.from("teacher_materials").insert({ teacher_id: auth.user.id, subject_id: selected.subjectId, grade_section_id: selected.sectionId, title: title.trim(), description: description.trim(), file_path: path, file_name: file.name, file_type: file.type || "application/octet-stream", file_size: file.size, is_published: true });
    if (saved.error) { await supabase.storage.from("learning-materials").remove([path]); setMessage(saved.error.message); } else { setTitle(""); setDescription(""); if (input) input.value = ""; setMessage("Material uploaded and shared with the selected class."); onSaved(); }
    setUploading(false);
  };
  return <Shell title="Materials" intro="Upload files or images and share them with students in your assigned class and subject."><form className="dashboard-panel portal-form material-upload-form" onSubmit={upload}><label>Class and subject<select value={teachingId} onChange={(event) => setTeachingId(event.target.value)} required>{teaching.map((item) => <option key={item.id} value={item.id}>Grade {item.grade}{item.section} · {item.subject}</option>)}</select></label><label>Material title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Chapter 1 study guide" required /></label><label>Description <span className="field-hint">Optional</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Tell students what this material contains." /></label><label className="file-picker-label">File or image<input id="material-file" name="material-file" type="file" accept="image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt" required /><span className="file-picker-note">PDF, Office files, text, or images up to 10 MB.</span></label><button className="dashboard-button" type="submit" disabled={uploading || !selected}>{uploading ? "Uploading…" : "Upload and share material"}</button>{message && <small className="form-feedback">{message}</small>}</form><div className="dashboard-panel table-panel material-list-panel"><div className="panel-heading-row"><div><p className="dashboard-eyebrow">Published materials</p><h2>Shared with your classes</h2></div><span className="panel-count">{materials.length} files</span></div>{materials.length ? <div className="material-list">{materials.map((material) => <a className="material-item" key={material.id} href={supabase.storage.from("learning-materials").getPublicUrl(material.file_path).data.publicUrl} target="_blank" rel="noreferrer"><span className="material-icon">{material.file_type.startsWith("image/") ? "▧" : "▤"}</span><span><strong>{material.title}</strong><small>{subjectNames[material.subject_id] ?? "Subject"} · {material.file_name}</small></span><span className="material-arrow">↗</span></a>)}</div> : <p className="empty-dashboard-state">No materials uploaded yet.</p>}</div></Shell>;
}

function AnnouncementManager() { const [title, setTitle] = useState(""); const [message, setMessage] = useState(""); const [feedback, setFeedback] = useState(""); const publish = async (event: FormEvent) => { event.preventDefault(); const result = await supabase.from("announcements").insert({ title, message, audience: "all_students", is_published: true, published_at: new Date().toISOString() }); setFeedback(result.error ? result.error.message : "Announcement published for students."); if (!result.error) { setTitle(""); setMessage(""); } }; return <Shell title="Announcements" intro="Publish school updates that students can read from their portal."><form className="dashboard-panel portal-form" onSubmit={publish}><label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label><label>Message<textarea value={message} onChange={(event) => setMessage(event.target.value)} required /></label><button className="dashboard-button" type="submit">Publish announcement</button>{feedback && <small className="form-feedback">{feedback}</small>}</form></Shell>; }
function Profile({ name, teaching }: { name: string; teaching: Teaching[] }) { return <Shell title="My Profile" intro="Your teacher account and current responsibilities."><div className="dashboard-panel profile-summary-card"><span className="dashboard-avatar">{name.charAt(0).toUpperCase()}</span><h2>{name}</h2><p>Teacher · Mathematics</p><p>{teaching.map((item) => `Grade ${item.grade}${item.section}`).join(", ") || "No class assignment"}</p></div></Shell>; }

const TEACHER_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

function TeacherTimetable({ timetable, teaching, homeroomSections, subjectNames }: { timetable: TimetableEntry[]; teaching: Teaching[]; homeroomSections: GradeSectionOption[]; subjectNames: Record<string, string> }) {
  const sectionOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const item of teaching) map.set(item.sectionId, { id: item.sectionId, label: `Grade ${item.grade}${item.section}` });
    for (const item of homeroomSections) map.set(item.id, { id: item.id, label: `Grade ${item.grade}${item.section}` });
    return [...map.values()];
  }, [teaching, homeroomSections]);
  const [sectionId, setSectionId] = useState(sectionOptions[0]?.id ?? "");
  const activeSectionId = sectionId || sectionOptions[0]?.id || "";
  const today = new Date().getDay();
  const todayWeekday = today >= 1 && today <= 5 ? today : 0;
  const mine = timetable.filter((entry) => entry.grade_section_id === activeSectionId);
  return (
    <Shell title="Timetable" intro="Your weekly teaching schedule, built by the academic leadership office.">
      <div className="timetable-controls dashboard-panel">
        <label>
          Class
          <select value={activeSectionId} onChange={(event) => setSectionId(event.target.value)}>
            {sectionOptions.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </label>
        <span className="panel-count">{mine.length} lessons this week</span>
      </div>
      <div className="timetable-grid">
        {TEACHER_WEEKDAYS.map((dayName, index) => {
          const weekday = index + 1;
          const lessons = mine.filter((entry) => entry.weekday === weekday);
          return (
            <section className={`dashboard-panel timetable-day${weekday === todayWeekday ? " is-today" : ""}`} key={dayName}>
              <div className="timetable-day-heading">
                <h3>{dayName}</h3>
                {weekday === todayWeekday && <span className="timetable-today-pill">Today</span>}
              </div>
              {lessons.length ? (
                <ul className="timetable-lessons">
                  {lessons.map((entry) => (
                    <li className="timetable-lesson" key={entry.id}>
                      <span className="timetable-lesson-time">{entry.starts_at.slice(0, 5)}–{entry.ends_at.slice(0, 5)}</span>
                      <span className="timetable-lesson-body">
                        <strong>{subjectNames[entry.subject_id] || "Lesson"}</strong>
                        {entry.room && <small>Room {entry.room}</small>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-dashboard-state timetable-empty">No lessons scheduled.</p>
              )}
            </section>
          );
        })}
      </div>
    </Shell>
  );
}

function TeacherCalendar({ assignments, sessions, teaching }: { assignments: Assignment[]; sessions: Session[]; teaching: Teaching[] }) {
  const [filter, setFilter] = useState<"all" | SchoolCalendarEvent["kind"]>("all");
  const events = useMemo(
    () =>
      schoolCalendarEvents({
        assignments: assignments.map((assignment) => ({
          id: assignment.id,
          title: assignment.title,
          due_at: assignment.due_at,
          subjectName: teaching.find((item) => item.subjectId === assignment.subject_id)?.subject,
          submitted: false,
        })),
        attendance: sessions.map((session) => ({ id: session.id, date: session.attendance_date, title: session.title })),
        announcements: [],
      }),
    [assignments, sessions, teaching],
  );
  const visible = filter === "all" ? events : events.filter((event) => event.kind === filter);
  const filters: { id: "all" | SchoolCalendarEvent["kind"]; label: string }[] = [
    { id: "all", label: "All dates" },
    { id: "assignment", label: "Due dates" },
    { id: "attendance", label: "Attendance days" },
  ];
  return (
    <Shell title="Calendar" intro="Assignment due dates and attendance registers in one timeline.">
      <div className="calendar-filters" role="group" aria-label="Filter calendar events">
        {filters.map((item) => (
          <button key={item.id} type="button" className={filter === item.id ? "dashboard-button compact-button" : "dashboard-outline-button compact-button"} onClick={() => setFilter(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <section className="dashboard-panel">
        {visible.length ? (
          <div className="portal-list">
            {visible.map((event) => (
              <div className="portal-list-row calendar-row" key={event.id}>
                <div className="calendar-date-badge">
                  <strong>{event.date.getDate()}</strong>
                  <span>{event.date.toLocaleDateString(undefined, { month: "short" })}</span>
                </div>
                <div>
                  <strong>{event.title}</strong>
                  <span>{event.detail}</span>
                </div>
                <span className={`status-pill calendar-pill-${event.kind}`}>{event.kindLabel}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-dashboard-state">No dates in this view yet. Published due dates and saved registers will appear here.</p>
        )}
      </section>
    </Shell>
  );
}
