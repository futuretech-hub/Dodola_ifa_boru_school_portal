"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { ProfileMenu } from "@/components/ProfileMenu";

type Role = "academic_leader" | "school_director" | "super_admin";
type Section = { id: string; grade: number; section: string; academic_year_id: string };
type Person = { id: string; full_name: string; role: string; account_status: string };
type Subject = { id: string; name: string; code: string | null };
type Homeroom = { id: string; teacher_id: string; grade_section_id: string };
type Assignment = { id: string; teacher_id: string; subject_id: string; grade_section_id: string };
type Timetable = { id: string; grade_section_id: string; subject_id: string; teacher_id: string; weekday: number; starts_at: string; ends_at: string; room: string | null };

type Props = { role: Role };
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export default function AcademicLeadershipClient({ role }: Props) {
  const router = useRouter();
  const [name, setName] = useState("Academic leader");
  const [sections, setSections] = useState<Section[]>([]);
  const [teachers, setTeachers] = useState<Person[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [homerooms, setHomerooms] = useState<Homeroom[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [timetable, setTimetable] = useState<Timetable[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "homerooms" | "teaching" | "timetable">("overview");
  const [sectionId, setSectionId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [weekday, setWeekday] = useState("1");
  const [startsAt, setStartsAt] = useState("08:00");
  const [endsAt, setEndsAt] = useState("08:45");
  const [room, setRoom] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  const sectionLabel = (id: string) => { const section = sections.find((item) => item.id === id); return section ? `Grade ${section.grade}${section.section}` : "Unknown class"; };
  const teacherName = (id: string) => teachers.find((item) => item.id === id)?.full_name ?? "Unassigned";
  const subjectName = (id: string) => subjects.find((item) => item.id === id)?.name ?? "Subject";
  const currentYearSections = useMemo(() => sections, [sections]);

  const load = async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const [profile, sectionResult, teacherResult, subjectResult, homeroomResult, assignmentResult, timetableResult] = await Promise.all([
      supabase.from("profiles").select("full_name").eq("id", userData.user.id).single(),
      supabase.from("grade_sections").select("id, grade, section, academic_year_id").eq("is_active", true).order("grade").order("section"),
      supabase.from("profiles").select("id, full_name, role, account_status").in("role", ["teacher", "academic_leader", "school_director"]).eq("account_status", "active").order("full_name"),
      supabase.from("subjects").select("id, name, code").eq("is_active", true).order("name"),
      supabase.from("homeroom_assignments").select("id, teacher_id, grade_section_id"),
      supabase.from("teacher_assignments").select("id, teacher_id, subject_id, grade_section_id"),
      supabase.from("timetable_entries").select("id, grade_section_id, subject_id, teacher_id, weekday, starts_at, ends_at, room").order("weekday").order("starts_at"),
    ]);
    const error = firstQueryError([profile, sectionResult, teacherResult, subjectResult, homeroomResult, assignmentResult, timetableResult]);
    if (error) { setMessage(describeQueryError(error, "Could not load academic leadership data.")); setLoading(false); return; }
    setName(profile.data?.full_name ?? "Academic leader");
    setSections(sectionResult.data ?? []); setTeachers(teacherResult.data ?? []); setSubjects(subjectResult.data ?? []);
    setHomerooms(homeroomResult.data ?? []); setAssignments(assignmentResult.data ?? []); setTimetable(timetableResult.data ?? []);
    setLoading(false);
  };

  // Load the authenticated workspace once when the protected page opens.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const saveHomeroom = async (event: FormEvent) => {
    event.preventDefault(); setMessage("");
    if (!sectionId || !teacherId) return;
    const result = await supabase.from("homeroom_assignments").upsert({ grade_section_id: sectionId, teacher_id: teacherId }, { onConflict: "grade_section_id" });
    setMessage(result.error ? describeQueryError(result.error, "Could not assign the homeroom teacher.") : "Homeroom teacher assigned successfully.");
    if (!result.error) { setSectionId(""); setTeacherId(""); await load(); }
  };

  const saveTeachingAssignment = async (event: FormEvent) => {
    event.preventDefault(); setMessage("");
    if (!sectionId || !teacherId || !subjectId) return;
    const result = await supabase.from("teacher_assignments").upsert({ grade_section_id: sectionId, teacher_id: teacherId, subject_id: subjectId }, { onConflict: "teacher_id,subject_id,grade_section_id" });
    setMessage(result.error ? describeQueryError(result.error, "Could not assign the subject.") : "Teaching assignment saved successfully.");
    if (!result.error) { setSectionId(""); setTeacherId(""); setSubjectId(""); await load(); }
  };

  const saveTimetable = async (event: FormEvent) => {
    event.preventDefault(); setMessage("");
    if (!sectionId || !teacherId || !subjectId) return;
    const result = await supabase.from("timetable_entries").insert({ grade_section_id: sectionId, teacher_id: teacherId, subject_id: subjectId, weekday: Number(weekday), starts_at: startsAt, ends_at: endsAt, room: room.trim() || null });
    setMessage(result.error ? describeQueryError(result.error, "Could not create the timetable entry.") : "Timetable entry created successfully.");
    if (!result.error) { setRoom(""); await load(); }
  };

  const removeTimetableEntry = async (id: string) => {
    const result = await supabase.from("timetable_entries").delete().eq("id", id);
    setMessage(result.error ? describeQueryError(result.error, "Could not delete the timetable entry.") : "Timetable entry removed.");
    if (!result.error) await load();
  };

  if (loading) return <main className="dashboard-shell"><p className="dashboard-loading">Loading academic leadership workspace…</p></main>;
  return <main className="dashboard-shell portal-dashboard-shell"><div className="student-portal-layout admin-portal-layout"><aside className="student-sidebar"><div className="sidebar-brand"><div className="admin-brand-mark">AL</div><div><strong>Dodola Ifa Boru</strong><span>Academic leadership · {role.replaceAll("_", " ")}</span></div></div><nav className="sidebar-nav" aria-label="Academic leadership menu"><p className="sidebar-label">Learning operations</p>{([["overview", "Dashboard", "⌂"], ["homerooms", "Homeroom teachers", "◎"], ["teaching", "Teaching assignments", "▦"], ["timetable", "Timetable", "◷"]] as const).map(([id, label, icon]) => <button className={`sidebar-nav-item${activeTab === id ? " is-active" : ""}`} type="button" key={id} onClick={() => setActiveTab(id)}><span className="sidebar-icon">{icon}</span><span>{label}</span></button>)}</nav><div className="sidebar-bottom">{role === "super_admin" && <button className="sidebar-nav-item sidebar-cross-link" type="button" onClick={() => router.push("/super-admin")}><span className="sidebar-icon">⛨</span><span>Super admin</span></button>}<div className="sidebar-help-card"><span className="sidebar-help-icon">✓</span><div><strong>Planning control</strong><span>Keep classes coordinated.</span></div></div></div></aside><div className="student-main-area teacher-main-area"><header className="student-topbar"><div className="topbar-heading"><p className="dashboard-eyebrow">Academic leadership</p><h1>{activeTab === "overview" ? "Learning process" : activeTab === "homerooms" ? "Homeroom teachers" : activeTab === "teaching" ? "Teaching assignments" : "Timetable"}</h1></div><ProfileMenu name={name} onProfile={() => setActiveTab("overview")} onSignOut={async () => { await supabase.auth.signOut(); router.replace("/"); }} /></header>{message && <p className="form-feedback admin-feedback" role="status">{message}</p>}{activeTab === "overview" && <Overview sections={sections} teachers={teachers} homerooms={homerooms} assignments={assignments} timetable={timetable} onNavigate={setActiveTab} />}{activeTab === "homerooms" && <ManagementCard title="Assign homeroom teacher" intro="Each class has one accountable homeroom teacher for attendance, admissions, and student follow-up."><form className="dashboard-panel portal-form" onSubmit={saveHomeroom}><label>Class<select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required><option value="">Choose a class</option>{currentYearSections.map((item) => <option value={item.id} key={item.id}>{sectionLabel(item.id)}</option>)}</select></label><label>Teacher<select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required><option value="">Choose a teacher</option>{teachers.filter((item) => item.role === "teacher").map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}</select></label><button className="dashboard-button" type="submit">Save homeroom assignment</button></form><div className="dashboard-panel table-panel"><div className="portal-list">{homerooms.map((item) => <div className="portal-list-row" key={item.id}><div><strong>{sectionLabel(item.grade_section_id)}</strong><span>{teacherName(item.teacher_id)}</span></div><span className="status-pill status-present">Assigned</span></div>)}</div></div></ManagementCard>}{activeTab === "teaching" && <ManagementCard title="Assign subjects to teachers" intro="Control who teaches each subject and class. These assignments drive gradebooks and learning materials."><form className="dashboard-panel portal-form" onSubmit={saveTeachingAssignment}><label>Class<select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required><option value="">Choose a class</option>{currentYearSections.map((item) => <option value={item.id} key={item.id}>{sectionLabel(item.id)}</option>)}</select></label><label>Teacher<select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required><option value="">Choose a teacher</option>{teachers.filter((item) => item.role === "teacher").map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}</select></label><label>Subject<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required><option value="">Choose a subject</option>{subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><button className="dashboard-button" type="submit">Save teaching assignment</button></form><div className="dashboard-panel table-panel"><div className="portal-list">{assignments.map((item) => <div className="portal-list-row" key={item.id}><div><strong>{sectionLabel(item.grade_section_id)} · {subjectName(item.subject_id)}</strong><span>{teacherName(item.teacher_id)}</span></div><span className="status-pill status-present">Assigned</span></div>)}</div></div></ManagementCard>}{activeTab === "timetable" && <ManagementCard title="Build the learning timetable" intro="Create a weekly timetable with class, subject, teacher, time, and room so the school can coordinate learning periods."><form className="dashboard-panel portal-form" onSubmit={saveTimetable}><label>Class<select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required><option value="">Choose a class</option>{currentYearSections.map((item) => <option value={item.id} key={item.id}>{sectionLabel(item.id)}</option>)}</select></label><label>Teacher<select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required><option value="">Choose a teacher</option>{teachers.filter((item) => item.role === "teacher").map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}</select></label><label>Subject<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required><option value="">Choose a subject</option>{subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label>Day<select value={weekday} onChange={(event) => setWeekday(event.target.value)}>{weekdays.map((day, index) => <option value={index + 1} key={day}>{day}</option>)}</select></label><label>Starts<input type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required /></label><label>Ends<input type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required /></label><label>Room<input value={room} onChange={(event) => setRoom(event.target.value)} placeholder="Room 3" /></label><button className="dashboard-button" type="submit">Add timetable period</button></form><div className="dashboard-panel table-panel"><div className="portal-list">{timetable.map((item) => <div className="portal-list-row" key={item.id}><div><strong>{weekdays[item.weekday - 1] ?? "Day"} · {item.starts_at.slice(0, 5)}–{item.ends_at.slice(0, 5)} · {sectionLabel(item.grade_section_id)}</strong><span>{subjectName(item.subject_id)} · {teacherName(item.teacher_id)}{item.room ? ` · ${item.room}` : ""}</span></div><button className="dashboard-outline-button danger-button" type="button" onClick={() => void removeTimetableEntry(item.id)}>Remove</button></div>)}</div></div></ManagementCard>}</div></div></main>;
}

function Overview({ sections, teachers, homerooms, assignments, timetable, onNavigate }: { sections: Section[]; teachers: Person[]; homerooms: Homeroom[]; assignments: Assignment[]; timetable: Timetable[]; onNavigate: (tab: "overview" | "homerooms" | "teaching" | "timetable") => void }) { return <div className="dashboard-content-wrap teacher-content-wrap"><section className="dashboard-welcome dashboard-welcome-compact"><div><p className="dashboard-eyebrow">Academic leadership</p><h2>Coordinate the learning process</h2><p>Manage class ownership, teacher responsibilities, and the weekly timetable from one workspace.</p></div></section><section className="dashboard-card-grid"><button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("homerooms")}><span className="stat-label">Classes</span><strong>{sections.length}</strong><span>Homeroom coverage</span></button><button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("homerooms")}><span className="stat-label">Homeroom teachers</span><strong>{homerooms.length}</strong><span>Assigned classes</span></button><button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("teaching")}><span className="stat-label">Teaching assignments</span><strong>{assignments.length}</strong><span>Subject responsibilities</span></button><button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("timetable")}><span className="stat-label">Timetable periods</span><strong>{timetable.length}</strong><span>{teachers.length} active teachers</span></button></section><section className="dashboard-panel"><p className="dashboard-eyebrow">Control centre</p><h2>Keep every class covered</h2><p className="empty-dashboard-state">Use Homeroom teachers to assign daily student accountability, Teaching assignments to control subject delivery, and Timetable to coordinate when and where learning happens.</p></section></div>;
}

function ManagementCard({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) { return <div className="dashboard-content-wrap teacher-content-wrap"><section className="dashboard-panel admin-section-intro"><p className="dashboard-eyebrow">Academic leadership</p><h2>{title}</h2><p>{intro}</p></section>{children}</div>; }
