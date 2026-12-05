"use client";

import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { ProfileMenu } from "@/components/ProfileMenu";

type Section = "overview" | "classes" | "students" | "admissions" | "attendance" | "assignments" | "grades" | "materials" | "announcements" | "profile";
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

const menu: MenuItem[] = [
  { id: "overview", label: "Dashboard", icon: "⌂", description: "Your teaching overview" },
  { id: "classes", label: "My Classes", icon: "▦", description: "View your class groups" },
  { id: "students", label: "Students", icon: "◎", description: "View your students" },
  { id: "admissions", label: "Admissions", icon: "✦", description: "Approve class registration requests" },
  { id: "attendance", label: "Attendance", icon: "◷", description: "Record daily attendance" },
  { id: "assignments", label: "Assignments", icon: "✓", description: "Publish and review classwork" },
  { id: "grades", label: "Grades", icon: "▤", description: "Publish student results" },
  { id: "materials", label: "Materials", icon: "↥", description: "Share files and images" },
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
    if (profile.error || teacherRows.error) { setError(profile.error?.message ?? teacherRows.error?.message ?? "Could not load the teacher workspace."); setLoading(false); return; }
    if (!profile.data || profile.data.role !== "teacher") { setError("This account is not configured as a teacher account."); setLoading(false); return; }
    const subjects = new Map((subjectRows.data ?? []).map((row) => [row.id, row.name]));
    const sections = new Map((sectionRows.data ?? []).map((row) => [row.id, row]));
    const rows = teacherRows.data ?? [];
    const sectionIds = [...new Set([...rows.map((row) => row.grade_section_id), ...(homeroomRows.data ?? []).map((row) => row.grade_section_id)])];
    const enrollments = sectionIds.length ? await supabase.from("student_enrollments").select("student_id, grade_section_id").in("grade_section_id", sectionIds).eq("status", "active") : { data: [] as { student_id: string; grade_section_id: string }[] };
    const homeroomGrades = sectionIds.length ? await supabase.from("grade_records").select("id, student_id, subject_id, grade_section_id, teacher_id, term, score, max_score, remarks").in("grade_section_id", sectionIds).order("created_at", { ascending: false }) : { data: [] as Grade[] };
    const studentIds = [...new Set((enrollments.data ?? []).map((row) => row.student_id))];
    const profiles = studentIds.length ? await supabase.from("profiles").select("id, full_name, account_status").in("id", studentIds) : { data: [] as { id: string; full_name: string; account_status: string }[] };
    const teacherAssignments = rows.map((row) => { const section = sections.get(row.grade_section_id); return { id: row.id, subjectId: row.subject_id, subject: subjects.get(row.subject_id) ?? "Subject", sectionId: row.grade_section_id, grade: section?.grade ?? 0, section: section?.section ?? "—" }; });
    const assignmentIds = (assignmentRows.data ?? []).map((row) => row.id);
    const submissionRows = assignmentIds.length ? await supabase.from("assignment_submissions").select("id, assignment_id, student_id, status, score, feedback").in("assignment_id", assignmentIds) : { data: [] as Submission[] };
    const sessionRows = await supabase.from("attendance_sessions").select("id, grade_section_id, attendance_date, title").eq("teacher_id", id).order("attendance_date", { ascending: false });
    setName(profile.data.full_name); setTeaching(teacherAssignments); setSubjectNames(Object.fromEntries((subjectRows.data ?? []).map((row) => [row.id, row.name]))); setHomeroomSections((homeroomRows.data ?? []).map((row) => sections.get(row.grade_section_id)).filter((section): section is { id: string; grade: number; section: string } => Boolean(section)));
    setStudents((enrollments.data ?? []).map((row) => ({ id: row.student_id, full_name: profiles.data?.find((p) => p.id === row.student_id)?.full_name ?? "Student", account_status: profiles.data?.find((p) => p.id === row.student_id)?.account_status ?? "active", sectionId: row.grade_section_id })));
    setRequests(requestRows.data ?? []);
    setAssignments(assignmentRows.data ?? []); setSubmissions(submissionRows.data ?? []); setGrades(homeroomGrades.data?.length ? homeroomGrades.data : gradeRows.data ?? []); setSessions(sessionRows.data ?? []); setMaterials(materialRows.data ?? []); setLoading(false);
  };

  // Authenticated workspace data is loaded once when the page opens.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [router]);
  useEffect(() => { if (!drawerOpen) return; const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setDrawerOpen(false); }; document.addEventListener("keydown", closeOnEscape); return () => document.removeEventListener("keydown", closeOnEscape); }, [drawerOpen]);
  const signOut = async () => { await supabase.auth.signOut(); router.replace("/"); };
  const select = (section: Section) => { setActive(section); setDrawerOpen(false); };
  const current = active === "profile" ? { label: "My Profile" } : menu.find((item) => item.id === active) ?? menu[0];

  if (loading) return <main className="dashboard-shell"><p className="dashboard-loading">Loading your teacher workspace…</p></main>;
  if (error) return <main className="dashboard-shell"><section className="dashboard-message-card"><Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} /><h1>Teacher portal unavailable</h1><p>{error}</p><button className="dashboard-button" onClick={signOut} type="button">Return to login</button></section></main>;

  return <main className="dashboard-shell portal-dashboard-shell"><div className="student-portal-layout teacher-portal-layout"><aside className={`student-sidebar teacher-sidebar${drawerOpen ? " is-open" : ""}`}><div className="sidebar-brand"><Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} /><div><strong>Dodola Ifa Boru</strong><span>Teacher portal</span></div></div><nav className="sidebar-nav" aria-label="Teacher portal menu"><p className="sidebar-label">Teacher workspace</p>{menu.map((item) => <button className={`sidebar-nav-item${active === item.id ? " is-active" : ""}`} key={item.id} type="button" aria-current={active === item.id ? "page" : undefined} onClick={() => select(item.id)}><span className="sidebar-icon">{item.icon}</span><span>{item.label}</span></button>)}</nav><div className="sidebar-bottom"><div className="sidebar-help-card"><span className="sidebar-help-icon">?</span><div><strong>Need help?</strong><span>Contact the school office.</span></div></div></div></aside>{drawerOpen && <button className="sidebar-overlay" type="button" aria-label="Close teacher menu" onClick={() => setDrawerOpen(false)} />}<div className="student-main-area teacher-main-area"><header className="student-topbar"><button className="mobile-menu-button" type="button" aria-label="Open teacher menu" aria-expanded={drawerOpen} onClick={() => setDrawerOpen((open) => !open)}><span /><span /><span /></button><div className="topbar-heading"><p className="dashboard-eyebrow">Teacher workspace</p><h1>{current.label}</h1></div><ProfileMenu name={name} onProfile={() => select("profile")} onSignOut={signOut} /></header>{active === "overview" && <Overview name={name} teaching={teaching} students={students} assignments={assignments} />}{active === "classes" && <Classes teaching={teaching} />}{active === "students" && <Students students={students} onSaved={load} />} {active === "admissions" && <Admissions requests={requests} onSaved={load} />}{active === "attendance" && <Attendance teaching={teaching} students={students} sessions={sessions} onSaved={load} />}{active === "assignments" && <AssignmentManager teaching={teaching} assignments={assignments} submissions={submissions} students={students} onSaved={load} />}{active === "grades" && <GradeManager teaching={teaching} students={students} grades={grades} subjectNames={subjectNames} homeroomSections={homeroomSections} onSaved={load} />} {active === "materials" && <MaterialManager teaching={teaching} materials={materials} subjectNames={subjectNames} onSaved={load} />}{active === "announcements" && <AnnouncementManager />}{active === "profile" && <Profile name={name} teaching={teaching} />}</div></div></main>;
}

function Shell({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) { return <div className="dashboard-content-wrap teacher-content-wrap"><section className="dashboard-welcome dashboard-welcome-compact"><div><p className="dashboard-eyebrow">Teacher portal</p><h2>{title}</h2><p>{intro}</p></div></section>{children}</div>; }
function Overview({ name, teaching, students, assignments }: { name: string; teaching: Teaching[]; students: Student[]; assignments: Assignment[] }) { return <Shell title={`Welcome, ${name.split(" ")[0]}`} intro="Manage Mathematics, Grade 11A homeroom, attendance, assignments, and grades from one place."><section className="teacher-summary-grid"><article className="dashboard-stat-card dashboard-stat-card-accent"><span className="stat-label">Teaching classes</span><strong>{teaching.length}</strong><span>Assigned groups</span></article><article className="dashboard-stat-card"><span className="stat-label">Students</span><strong>{students.length}</strong><span>Active enrollments</span></article><article className="dashboard-stat-card"><span className="stat-label">Assignments</span><strong>{assignments.length}</strong><span>Published classwork</span></article></section><section className="teacher-panel"><p className="dashboard-eyebrow">Responsibilities</p><h2>Teaching and homeroom classes</h2><div className="teacher-assignment-list">{teaching.map((item) => <article className="teacher-assignment-item" key={item.id}><div className="teacher-assignment-icon">M</div><div><strong>{item.subject}</strong><span>Grade {item.grade} · Section {item.section}</span></div><span className="homeroom-pill">Class tools</span></article>)}</div></section></Shell>; }
function Classes({ teaching }: { teaching: Teaching[] }) { return <Shell title="My Classes" intro="Your assigned subjects and class groups."><div className="assignment-grid">{teaching.map((item) => <article className="dashboard-panel" key={item.id}><p className="dashboard-eyebrow">{item.subject}</p><h2>Grade {item.grade}{item.section}</h2><p>Use Attendance, Assignments, and Grades to manage this class.</p></article>)}</div></Shell>; }
function Students({ students, onSaved }: { students: Student[]; onSaved: () => void }) { const deactivate = async (student: Student) => { if (!window.confirm(`Deactivate ${student.full_name}? This withdraws the enrollment but preserves academic history.`)) return; const result = await supabase.rpc("deactivate_student", { p_student_id: student.id }); if (result.error) window.alert(result.error.message); else onSaved(); }; return <Shell title="Students" intro="Students enrolled in your assigned classes. Deactivation withdraws a student without deleting their records."><div className="dashboard-panel table-panel"><div className="portal-list">{students.length ? students.map((student, i) => <div className="portal-list-row" key={student.id}><div><strong>{i + 1}. {student.full_name}</strong><span>Account: {student.account_status}</span></div><div className="request-actions"><span className={`status-pill ${student.account_status === "active" ? "status-present" : "status-absent"}`}>{student.account_status}</span>{student.account_status === "active" && <button className="dashboard-outline-button danger-button" type="button" onClick={() => void deactivate(student)}>Deactivate</button>}</div></div>) : <p className="empty-dashboard-state">No active students yet.</p>}</div></div></Shell>; }

function Admissions({ requests, onSaved }: { requests: RegistrationRequest[]; onSaved: () => void }) { const [message, setMessage] = useState(""); const approve = async (request: RegistrationRequest) => { const result = await supabase.rpc("approve_student_application", { p_application_id: request.id }); setMessage(result.error ? result.error.message : `${request.full_name} was approved and enrolled in your homeroom class.`); if (!result.error) onSaved(); }; return <Shell title="Admissions" intro="Review pending registration requests for your homeroom class. Approval activates the student account and creates the class enrollment."><div className="dashboard-panel table-panel"><div className="portal-list">{requests.length ? requests.map((request) => <div className="portal-list-row" key={request.id}><div><strong>{request.full_name}</strong><span>{request.gender} · Grade {request.grade}{request.section} · Requested {new Date(request.created_at).toLocaleDateString()}</span></div><button className="dashboard-button compact-button" type="button" onClick={() => void approve(request)}>Approve</button></div>) : <p className="empty-dashboard-state">There are no pending registration requests for your homeroom class.</p>}</div>{message && <small className="form-feedback">{message}</small>}</div></Shell>; }

function Attendance({ teaching, students, sessions, onSaved }: { teaching: Teaching[]; students: Student[]; sessions: Session[]; onSaved: () => void }) { const [sectionId, setSectionId] = useState(teaching[0]?.sectionId ?? ""); const [date, setDate] = useState(new Date().toISOString().slice(0, 10)); const [status, setStatus] = useState<Record<string, string>>({}); const [message, setMessage] = useState(""); const roster = students.filter((student) => student.sectionId === sectionId); const save = async (event: FormEvent) => { event.preventDefault(); const { data } = await supabase.auth.getUser(); if (!data.user) return; const session = await supabase.from("attendance_sessions").upsert({ teacher_id: data.user.id, grade_section_id: sectionId, attendance_date: date, title: "Daily attendance" }, { onConflict: "teacher_id,grade_section_id,attendance_date" }).select("id").single(); if (session.error || !session.data) { setMessage(session.error?.message ?? "Could not save the session."); return; } const result = await supabase.from("attendance_records").upsert(roster.map((student) => ({ session_id: session.data.id, student_id: student.id, status: status[student.id] || "present" })), { onConflict: "session_id,student_id" }); setMessage(result.error ? result.error.message : "Attendance saved for this class."); if (!result.error) onSaved(); }; return <Shell title="Attendance" intro="Choose a class and mark each student present, absent, late, or excused."><form className="dashboard-panel portal-form" onSubmit={save}><label>Class<select value={sectionId} onChange={(event) => { setSectionId(event.target.value); }}>{teaching.map((item) => <option key={item.id} value={item.sectionId}>Grade {item.grade}{item.section} · {item.subject}</option>)}</select></label><label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label><div className="portal-list attendance-editor">{roster.length ? roster.map((student) => <div className="portal-list-row" key={student.id}><strong>{student.full_name}</strong><select value={status[student.id] || "present"} onChange={(event) => setStatus((current) => ({ ...current, [student.id]: event.target.value }))}><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option><option value="excused">Excused</option></select></div>) : <p className="empty-dashboard-state">No students are enrolled in this class yet.</p>}</div><button className="dashboard-button" type="submit" disabled={!roster.length}>Save attendance</button>{message && <small className="form-feedback">{message}</small>}</form><div className="dashboard-panel table-panel"><p className="dashboard-eyebrow">Recent sessions</p>{sessions.slice(0, 5).map((session) => <div className="portal-list-row" key={session.id}><strong>{session.title}</strong><span>{new Date(session.attendance_date).toLocaleDateString()}</span></div>)}</div></Shell>; }

function AssignmentManager({ teaching, assignments, submissions, students, onSaved }: { teaching: Teaching[]; assignments: Assignment[]; submissions: Submission[]; students: Student[]; onSaved: () => void }) {
  const [teachingId, setTeachingId] = useState(teaching[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  const [message, setMessage] = useState("");
  const [publishing, setPublishing] = useState(false);
  const selected = teaching.find((item) => item.id === teachingId) ?? teaching[0];

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) { setMessage("Choose a class and subject first."); return; }
    setPublishing(true);
    const { data } = await supabase.auth.getUser();
    if (!data.user) { setMessage("Your session has expired. Please log in again."); setPublishing(false); return; }
    const result = await supabase.from("assignments").insert({ teacher_id: data.user.id, subject_id: selected.subjectId, grade_section_id: selected.sectionId, title: title.trim(), description: description.trim(), due_at: due ? new Date(due).toISOString() : null, max_score: 100, is_published: true });
    setMessage(result.error ? result.error.message : `Assignment published for Grade ${selected.grade}${selected.section} · ${selected.subject}.`);
    if (!result.error) { setTitle(""); setDescription(""); setDue(""); onSaved(); }
    setPublishing(false);
  };

  const grade = async (submission: Submission) => {
    const score = window.prompt("Score out of 100", submission.score?.toString() || "");
    if (score === null) return;
    const numericScore = Number(score);
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > 100) { setMessage("Score must be a number from 0 to 100."); return; }
    const feedback = window.prompt("Feedback", submission.feedback || "") || "";
    await supabase.from("assignment_submissions").update({ score: numericScore, feedback, status: "graded" }).eq("id", submission.id);
    onSaved();
  };

  return <Shell title="Assignments" intro="Publish classwork and review student submissions.">
    <form className="dashboard-panel portal-form" onSubmit={publish}>
      <div className="form-section-heading"><div><p className="dashboard-eyebrow">Publishing target</p><h2>{selected ? `Grade ${selected.grade}${selected.section} · ${selected.subject}` : "Choose a class"}</h2></div><span className="field-hint">Students see this immediately after publishing.</span></div>
      <label>Class and subject<select value={teachingId} onChange={(event) => setTeachingId(event.target.value)} required>{teaching.map((item) => <option key={item.id} value={item.id}>Grade {item.grade}{item.section} · {item.subject}</option>)}</select></label>
      <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Algebra practice" required /></label>
      <label>Instructions<textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Explain what students should complete." required /></label>
      <label>Due date<input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} /></label>
      <button className="dashboard-button" type="submit" disabled={publishing || !selected}>{publishing ? "Publishing…" : "Publish assignment"}</button>
      {message && <small className="form-feedback" role="status">{message}</small>}
    </form>
    <div className="assignment-grid">{assignments.map((item) => <article className="dashboard-panel assignment-card" key={item.id}><p className="dashboard-eyebrow">Published assignment</p><h2>{item.title}</h2><p>{item.description}</p><span className="assignment-due">{submissions.filter((row) => row.assignment_id === item.id).length} submissions · Due {item.due_at ? new Date(item.due_at).toLocaleDateString() : "No date"}</span>{submissions.filter((row) => row.assignment_id === item.id).map((row) => <div className="portal-list-row" key={row.id}><div><strong>{students.find((student) => student.id === row.student_id)?.full_name || "Student"}</strong><span>{row.status}{row.score !== null ? ` · ${row.score}/100` : ""}</span></div><button className="dashboard-outline-button" type="button" onClick={() => void grade(row)}>Grade</button></div>)}</article>)}</div>
  </Shell>;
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
