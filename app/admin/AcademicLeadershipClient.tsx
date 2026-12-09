"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { ProfileMenu } from "@/components/ProfileMenu";
import { PortalDialog } from "@/components/PortalDialog";
import { roleLabel, type AppRole } from "@/lib/auth/roles";

type Tab = "overview" | "approvals" | "teachers" | "homerooms" | "teaching" | "timetable" | "students";

type Section = { id: string; grade: number; section: string };
type Person = { id: string; full_name: string; role: AppRole; account_status: string; recovery_email: string | null; created_at: string };
type Subject = { id: string; name: string; code: string | null };
type Homeroom = { id: string; teacher_id: string; grade_section_id: string };
type Assignment = { id: string; teacher_id: string; subject_id: string; grade_section_id: string };
type TimetableEntry = { id: string; grade_section_id: string; subject_id: string; teacher_id: string; weekday: number; starts_at: string; ends_at: string; room: string | null };

type TeacherApplication = {
  user_id: string;
  full_name: string;
  recovery_email: string;
  phone: string | null;
  qualification: string | null;
  subject_interest: string | null;
  experience_note: string | null;
  status: string;
  created_at: string;
};

type StudentApplication = {
  user_id: string;
  full_name: string;
  gender: string;
  grade: number;
  section: string;
  status: string;
  created_at: string;
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "approvals", label: "Approvals", icon: "✓" },
  { id: "teachers", label: "Teachers", icon: "☰" },
  { id: "homerooms", label: "Homerooms", icon: "◎" },
  { id: "teaching", label: "Subjects", icon: "▦" },
  { id: "timetable", label: "Timetable", icon: "◷" },
  { id: "students", label: "Students", icon: "◌" },
];

export default function AcademicLeadershipClient() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [name, setName] = useState("Academic leader");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [sections, setSections] = useState<Section[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [homerooms, setHomerooms] = useState<Homeroom[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [teacherApplications, setTeacherApplications] = useState<TeacherApplication[]>([]);
  const [studentApplications, setStudentApplications] = useState<StudentApplication[]>([]);

  const [decision, setDecision] = useState<{ kind: "teacher" | "student"; userId: string; fullName: string; action: "approve" | "reject" } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  const [sectionId, setSectionId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [weekday, setWeekday] = useState("1");
  const [startsAt, setStartsAt] = useState("08:00");
  const [endsAt, setEndsAt] = useState("08:45");
  const [room, setRoom] = useState("");

  const flash = (text: string) => { setError(""); setMessage(text); };
  const fail = (text: string) => { setMessage(""); setError(text); };

  const load = useCallback(async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      router.replace("/");
      return;
    }

    const [profile, sectionResult, peopleResult, subjectResult, homeroomResult, assignmentResult, timetableResult, teacherAppResult, studentAppResult] = await Promise.all([
      supabase.from("profiles").select("full_name").eq("id", userData.user.id).maybeSingle(),
      supabase.from("grade_sections").select("id, grade, section").eq("is_active", true).order("grade").order("section"),
      supabase.from("profiles").select("id, full_name, role, account_status, recovery_email, created_at").order("full_name"),
      supabase.from("subjects").select("id, name, code").eq("is_active", true).order("name"),
      supabase.from("homeroom_assignments").select("id, teacher_id, grade_section_id"),
      supabase.from("teacher_assignments").select("id, teacher_id, subject_id, grade_section_id"),
      supabase.from("timetable_entries").select("id, grade_section_id, subject_id, teacher_id, weekday, starts_at, ends_at, room").order("weekday").order("starts_at"),
      supabase.from("teacher_applications").select("user_id, full_name, recovery_email, phone, qualification, subject_interest, experience_note, status, created_at").order("created_at", { ascending: true }),
      supabase.from("student_applications").select("user_id, full_name, gender, grade, section, status, created_at").order("created_at", { ascending: true }),
    ]);

    const queryError = firstQueryError([profile, sectionResult, peopleResult, subjectResult, homeroomResult, assignmentResult, timetableResult, teacherAppResult, studentAppResult]);
    if (queryError) {
      fail(describeQueryError(queryError, "Could not load the academic leadership workspace."));
      setLoading(false);
      return;
    }

    setName(profile.data?.full_name ?? "Academic leader");
    setSections(sectionResult.data ?? []);
    setPeople((peopleResult.data ?? []) as Person[]);
    setSubjects(subjectResult.data ?? []);
    setHomerooms(homeroomResult.data ?? []);
    setAssignments(assignmentResult.data ?? []);
    setTimetable(timetableResult.data ?? []);
    setTeacherApplications(teacherAppResult.data ?? []);
    setStudentApplications(studentAppResult.data ?? []);
    setLoading(false);
  }, [router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const sectionLabel = (id: string) => {
    const section = sections.find((item) => item.id === id);
    return section ? `Grade ${section.grade}${section.section}` : "Unknown class";
  };
  const teacherName = (id: string) => people.find((item) => item.id === id)?.full_name ?? "Unassigned";
  const subjectNameOf = (id: string) => subjects.find((item) => item.id === id)?.name ?? "Subject";

  const teachers = useMemo(() => people.filter((person) => person.role === "teacher"), [people]);
  const activeTeachers = useMemo(() => teachers.filter((person) => person.account_status === "active"), [teachers]);
  const students = useMemo(() => people.filter((person) => person.role === "student"), [people]);

  /** Pending teacher accounts whose application actually arrived. */
  const pendingTeachers = useMemo(() => {
    const byUser = new Map(teacherApplications.map((row) => [row.user_id, row]));
    return teachers
      .filter((person) => person.account_status === "pending")
      .map((person) => ({ person, application: byUser.get(person.id) ?? null }))
      .filter((entry) => entry.application !== null);
  }, [teachers, teacherApplications]);

  /** Pending teachers who never filed the form — shown so nobody vanishes. */
  const orphanTeachers = useMemo(() => {
    const byUser = new Map(teacherApplications.map((row) => [row.user_id, row]));
    return teachers.filter((person) => person.account_status === "pending" && !byUser.has(person.id));
  }, [teachers, teacherApplications]);

  const pendingStudents = useMemo(
    () => studentApplications.filter((application) => application.status === "pending"),
    [studentApplications],
  );

  /** Students a homeroom teacher admitted, most recent first. */
  const admittedStudents = useMemo(
    () => studentApplications.filter((application) => application.status === "approved"),
    [studentApplications],
  );

  const recoveryEmailOf = (userId: string) =>
    people.find((person) => person.id === userId)?.recovery_email ?? "";

  const decide = async () => {
    if (!decision) return;
    setBusy(true);
    const rpcName = decision.kind === "teacher" ? "set_teacher_approval" : "set_student_approval";
    const { error: rpcError } = await supabase.rpc(rpcName, {
      p_user_id: decision.userId,
      p_approve: decision.action === "approve",
      p_note: decisionNote.trim() || null,
    });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(decision.action === "approve" ? `${decision.fullName} approved.` : `${decision.fullName} rejected.`);
    setDecision(null);
    setDecisionNote("");
    await load();
  };

  const saveSubject = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (subjectName.trim().length < 2) {
      fail("Enter the subject name.");
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase
      .from("subjects")
      .insert({ name: subjectName.trim(), code: subjectCode.trim().toUpperCase() || null });
    setBusy(false);
    if (insertError) {
      fail(describeQueryError(insertError, "The subject could not be saved."));
      return;
    }
    setSubjectName("");
    setSubjectCode("");
    flash("Subject added.");
    await load();
  };

  const saveHomeroom = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sectionId || !teacherId) return;
    setBusy(true);
    const { error: upsertError } = await supabase
      .from("homeroom_assignments")
      .upsert({ grade_section_id: sectionId, teacher_id: teacherId }, { onConflict: "grade_section_id" });
    setBusy(false);
    if (upsertError) {
      fail(describeQueryError(upsertError, "Could not assign the homeroom teacher."));
      return;
    }
    setSectionId("");
    setTeacherId("");
    flash("Homeroom teacher assigned.");
    await load();
  };

  const saveTeachingAssignment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sectionId || !teacherId || !subjectId) return;
    setBusy(true);
    const { error: upsertError } = await supabase
      .from("teacher_assignments")
      .upsert({ grade_section_id: sectionId, teacher_id: teacherId, subject_id: subjectId }, { onConflict: "teacher_id,subject_id,grade_section_id" });
    setBusy(false);
    if (upsertError) {
      fail(describeQueryError(upsertError, "Could not assign the subject."));
      return;
    }
    setSectionId("");
    setTeacherId("");
    setSubjectId("");
    flash("Teaching assignment saved.");
    await load();
  };

  const saveTimetable = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sectionId || !teacherId || !subjectId) return;
    if (endsAt <= startsAt) {
      fail("The end time must be after the start time.");
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase.from("timetable_entries").insert({
      grade_section_id: sectionId,
      teacher_id: teacherId,
      subject_id: subjectId,
      weekday: Number(weekday),
      starts_at: startsAt,
      ends_at: endsAt,
      room: room.trim() || null,
    });
    setBusy(false);
    if (insertError) {
      fail(describeQueryError(insertError, "Could not create the timetable entry."));
      return;
    }
    setRoom("");
    flash("Timetable period added.");
    await load();
  };

  const removeTimetableEntry = async (id: string) => {
    setBusy(true);
    const { error: deleteError } = await supabase.from("timetable_entries").delete().eq("id", id);
    setBusy(false);
    if (deleteError) {
      fail(describeQueryError(deleteError, "Could not delete the timetable entry."));
      return;
    }
    flash("Timetable period removed.");
    await load();
  };

  const deactivateTeacher = async (person: Person) => {
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("set_account_status", { p_user_id: person.id, p_active: false });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(`${person.full_name} disabled.`);
    await load();
  };

  if (loading) {
    return (
      <main className="dashboard-shell">
        <p className="dashboard-loading">Loading academic leadership workspace…</p>
      </main>
    );
  }

  const approvalCount = pendingTeachers.length + pendingStudents.length;

  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout admin-portal-layout">
        <aside className="student-sidebar">
          <div className="sidebar-brand">
            <div className="admin-brand-mark">AL</div>
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Academic leadership</span>
            </div>
          </div>
          <nav className="sidebar-nav" aria-label="Academic leadership menu">
            <p className="sidebar-label">Learning operations</p>
            {TABS.map((item) => (
              <button
                className={`sidebar-nav-item${tab === item.id ? " is-active" : ""}`}
                type="button"
                key={item.id}
                onClick={() => { setTab(item.id); setMessage(""); setError(""); }}
              >
                <span className="sidebar-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.id === "approvals" && approvalCount > 0 && <span className="sidebar-count">{approvalCount}</span>}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-help-card">
              <span className="sidebar-help-icon">✓</span>
              <div>
                <strong>Teaching control</strong>
                <span>Approve, assign, timetable.</span>
              </div>
            </div>
          </div>
        </aside>

        <div className="student-main-area teacher-main-area">
          <header className="student-topbar">
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">Academic leadership</p>
              <h1>
                {tab === "overview" && "Learning process"}
                {tab === "approvals" && "Approvals"}
                {tab === "teachers" && "Teachers"}
                {tab === "homerooms" && "Homeroom teachers"}
                {tab === "teaching" && "Subjects and teaching"}
                {tab === "timetable" && "Timetable"}
                {tab === "students" && "Students"}
              </h1>
            </div>
            <ProfileMenu
              name={name}
              onProfile={() => setTab("overview")}
              onSignOut={async () => { await supabase.auth.signOut(); router.replace("/"); }}
            />
          </header>

          {message && <p className="form-feedback admin-feedback" role="status">{message}</p>}
          {error && <p className="form-feedback admin-feedback is-error" role="alert">{error}</p>}

          {tab === "overview" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-welcome dashboard-welcome-compact">
                <div>
                  <p className="dashboard-eyebrow">Academic leadership</p>
                  <h2>Coordinate the learning process</h2>
                  <p>Approve teachers, give them subjects and homerooms, and build the timetable.</p>
                </div>
              </section>

              <section className="dashboard-card-grid">
                <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => setTab("approvals")}>
                  <span className="stat-label">Waiting for approval</span>
                  <strong>{approvalCount}</strong>
                  <span>{pendingTeachers.length} teachers · {pendingStudents.length} students</span>
                </button>
                <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => setTab("teachers")}>
                  <span className="stat-label">Teachers</span>
                  <strong>{activeTeachers.length}</strong>
                  <span>{teachers.length} registered</span>
                </button>
                <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => setTab("homerooms")}>
                  <span className="stat-label">Homerooms filled</span>
                  <strong>{homerooms.length}</strong>
                  <span>of {sections.length} classes</span>
                </button>
                <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => setTab("timetable")}>
                  <span className="stat-label">Timetable periods</span>
                  <strong>{timetable.length}</strong>
                  <span>{assignments.length} teaching assignments</span>
                </button>
              </section>

              <section className="dashboard-panel">
                <p className="dashboard-eyebrow">Your role</p>
                <h2>What you control</h2>
                <div className="super-role-grid">
                  <div className="super-role-card">
                    <strong>Approve people</strong>
                    <p>Teacher applications from <code>/teacher_registration</code>, and student registrations from the portal.</p>
                  </div>
                  <div className="super-role-card">
                    <strong>Assign teaching work</strong>
                    <p>One homeroom teacher per class, and the subjects each teacher delivers to each class.</p>
                  </div>
                  <div className="super-role-card">
                    <strong>Build the timetable</strong>
                    <p>Day, period, teacher, subject and room for every class, adjustable at any time.</p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === "approvals" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Registration</p>
                <h2>Teacher applications</h2>
                <p>Approving activates the teacher. Give them subjects and a homeroom once they are in.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {pendingTeachers.length ? pendingTeachers.map(({ person, application }) => (
                    <div className="portal-list-row" key={person.id}>
                      <div>
                        <strong>{application!.full_name}</strong>
                        <span>
                          {application!.subject_interest ?? "Subject not given"} · {application!.qualification ?? "Qualification not given"}
                          {application!.phone ? ` · ${application!.phone}` : ""} · {application!.recovery_email}
                        </span>
                        {application!.experience_note && <span>{application!.experience_note}</span>}
                      </div>
                      <div className="request-actions">
                        <span className="status-pill status-pending">pending</span>
                        <button className="dashboard-button" type="button" disabled={busy} onClick={() => setDecision({ kind: "teacher", userId: person.id, fullName: application!.full_name, action: "approve" })}>Approve</button>
                        <button className="dashboard-outline-button danger-button" type="button" disabled={busy} onClick={() => setDecision({ kind: "teacher", userId: person.id, fullName: application!.full_name, action: "reject" })}>Reject</button>
                      </div>
                    </div>
                  )) : <p className="empty-dashboard-state">No teacher application is waiting.</p>}
                </div>

                {orphanTeachers.length > 0 && (
                  <p className="super-warning">
                    {orphanTeachers.length} account{orphanTeachers.length === 1 ? "" : "s"} registered as a teacher but never submitted the form:{" "}
                    {orphanTeachers.map((person) => person.full_name).join(", ")}. Ask them to complete{" "}
                    <code>/teacher_registration</code>, or ask the super admin to disable the account.
                  </p>
                )}
              </section>

              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Registration</p>
                <h2>Student registrations</h2>
                <p>Approving activates the student and enrolls them in the class they applied for.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {admittedStudents.length > 0 && <p className="admissions-note">{admittedStudents.length} student{admittedStudents.length === 1 ? "" : "s"} already admitted by homeroom teachers. You can still review or override them here.</p>}
                  {pendingStudents.length ? pendingStudents.map((application) => (
                    <div className="portal-list-row" key={application.user_id}>
                      <div>
                        <strong>{application.full_name}</strong>
                        <span>
                          Grade {application.grade}{application.section} · {application.gender}
                          {recoveryEmailOf(application.user_id) ? ` · ${recoveryEmailOf(application.user_id)}` : ""}
                          {" · applied "}{new Date(application.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="request-actions">
                        <button className="dashboard-button" type="button" disabled={busy} onClick={() => setDecision({ kind: "student", userId: application.user_id, fullName: application.full_name, action: "approve" })}>Approve</button>
                        <button className="dashboard-outline-button danger-button" type="button" disabled={busy} onClick={() => setDecision({ kind: "student", userId: application.user_id, fullName: application.full_name, action: "reject" })}>Reject</button>
                      </div>
                    </div>
                  )) : <p className="empty-dashboard-state">No student registration is waiting.</p>}
                </div>
              </section>

              {admittedStudents.length > 0 && (
                <section className="dashboard-panel table-panel">
                  <h2>Already admitted by homeroom teachers</h2>
                  <div className="portal-list">
                    {admittedStudents.slice(0, 20).map((application) => (
                      <div className="portal-list-row" key={application.user_id}>
                        <div>
                          <strong>{application.full_name}</strong>
                          <span>Grade {application.grade}{application.section} · {application.gender} · {recoveryEmailOf(application.user_id) || "no recovery email"}</span>
                        </div>
                        <span className="status-pill status-present">approved</span>
                      </div>
                    ))}
                  </div>
                  <p className="admissions-note">
                    Homeroom teachers admit students by default. If a class has no homeroom teacher, approve it here instead.
                  </p>
                </section>
              )}
            </div>
          )}

          {tab === "teachers" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Teaching staff</p>
                <h2>Teachers</h2>
                <p>Every teacher account, with their homeroom and how many subjects they deliver.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {teachers.map((person) => {
                    const homeroom = homerooms.find((item) => item.teacher_id === person.id);
                    const taught = assignments.filter((item) => item.teacher_id === person.id).length;
                    return (
                      <div className="portal-list-row" key={person.id}>
                        <div>
                          <strong>{person.full_name}</strong>
                          <span>
                            {roleLabel(person.role)} · {person.account_status} · {homeroom ? `homeroom of ${sectionLabel(homeroom.grade_section_id)}` : "no homeroom"} · {taught} subject{taught === 1 ? "" : "s"}
                          </span>
                        </div>
                        <div className="request-actions">
                          <span className={`status-pill ${person.account_status === "active" ? "status-present" : "status-pending"}`}>{person.account_status}</span>
                          {person.account_status === "active" && (
                            <button className="dashboard-outline-button danger-button" type="button" disabled={busy} onClick={() => void deactivateTeacher(person)}>
                              Disable
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {!teachers.length && <p className="empty-dashboard-state">No teacher has registered yet. Teachers apply at /teacher_registration.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "homerooms" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Class ownership</p>
                <h2>Assign homeroom teachers</h2>
                <p>One homeroom teacher per class. They own daily attendance and follow-up for that class.</p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={saveHomeroom} className="super-form">
                  <label>
                    <span>Class</span>
                    <select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required>
                      <option value="">Choose a class</option>
                      {sections.map((item) => <option value={item.id} key={item.id}>Grade {item.grade}{item.section}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Teacher</span>
                    <select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required>
                      <option value="">Choose a teacher</option>
                      {activeTeachers.map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}
                    </select>
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>Save homeroom</button>
                </form>

                <div className="super-note">
                  <strong>Current homerooms</strong>
                  <div className="portal-list">
                    {homerooms.map((item) => (
                      <div className="portal-list-row" key={item.id}>
                        <div>
                          <strong>{sectionLabel(item.grade_section_id)}</strong>
                          <span>{teacherName(item.teacher_id)}</span>
                        </div>
                        <span className="status-pill status-present">assigned</span>
                      </div>
                    ))}
                    {!homerooms.length && <p className="empty-dashboard-state">No homeroom assigned yet.</p>}
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === "teaching" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Subjects</p>
                <h2>Subjects and teaching assignments</h2>
                <p>Add the school&apos;s subjects, then give each teacher the subjects they deliver to each class.</p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={saveSubject} className="super-form">
                  <label>
                    <span>New subject</span>
                    <input value={subjectName} onChange={(event) => setSubjectName(event.target.value)} placeholder="e.g. Biology" required />
                  </label>
                  <label>
                    <span>Short code (optional)</span>
                    <input value={subjectCode} onChange={(event) => setSubjectCode(event.target.value)} placeholder="e.g. BIO" maxLength={12} />
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>Add subject</button>
                </form>

                <div className="super-note">
                  <strong>Subjects</strong>
                  <div className="portal-list">
                    {subjects.map((item) => (
                      <div className="portal-list-row" key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <span>{item.code ?? "no code"} · {assignments.filter((row) => row.subject_id === item.id).length} teaching assignments</span>
                        </div>
                      </div>
                    ))}
                    {!subjects.length && <p className="empty-dashboard-state">No subject yet. Add the first one above.</p>}
                  </div>
                </div>
              </section>

              <section className="dashboard-panel portal-form">
                <h2>Give a teacher a subject and a class</h2>
                <form onSubmit={saveTeachingAssignment} className="super-form">
                  <label>
                    <span>Class</span>
                    <select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required>
                      <option value="">Choose a class</option>
                      {sections.map((item) => <option value={item.id} key={item.id}>Grade {item.grade}{item.section}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Teacher</span>
                    <select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required>
                      <option value="">Choose a teacher</option>
                      {activeTeachers.map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Subject</span>
                    <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required>
                      <option value="">Choose a subject</option>
                      {subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>Save assignment</button>
                </form>

                <div className="portal-list">
                  {assignments.map((item) => (
                    <div className="portal-list-row" key={item.id}>
                      <div>
                        <strong>{sectionLabel(item.grade_section_id)} · {subjectNameOf(item.subject_id)}</strong>
                        <span>{teacherName(item.teacher_id)}</span>
                      </div>
                      <span className="status-pill status-present">assigned</span>
                    </div>
                  ))}
                  {!assignments.length && <p className="empty-dashboard-state">No teaching assignment yet.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "timetable" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Weekly plan</p>
                <h2>Build and adjust the timetable</h2>
                <p>Add a period, then remove any period that changes. Teachers and students see the result.</p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={saveTimetable} className="super-form">
                  <label>
                    <span>Class</span>
                    <select value={sectionId} onChange={(event) => setSectionId(event.target.value)} required>
                      <option value="">Choose a class</option>
                      {sections.map((item) => <option value={item.id} key={item.id}>Grade {item.grade}{item.section}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Teacher</span>
                    <select value={teacherId} onChange={(event) => setTeacherId(event.target.value)} required>
                      <option value="">Choose a teacher</option>
                      {activeTeachers.map((item) => <option value={item.id} key={item.id}>{item.full_name}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Subject</span>
                    <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required>
                      <option value="">Choose a subject</option>
                      {subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Day</span>
                    <select value={weekday} onChange={(event) => setWeekday(event.target.value)}>
                      {WEEKDAYS.map((day, index) => <option value={index + 1} key={day}>{day}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Starts</span>
                    <input type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} required />
                  </label>
                  <label>
                    <span>Ends</span>
                    <input type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} required />
                  </label>
                  <label>
                    <span>Room (optional)</span>
                    <input value={room} onChange={(event) => setRoom(event.target.value)} placeholder="Room 3" />
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>Add period</button>
                </form>

                <div className="portal-list">
                  {timetable.map((item) => (
                    <div className="portal-list-row" key={item.id}>
                      <div>
                        <strong>
                          {WEEKDAYS[item.weekday - 1] ?? "Day"} · {item.starts_at.slice(0, 5)}–{item.ends_at.slice(0, 5)} · {sectionLabel(item.grade_section_id)}
                        </strong>
                        <span>{subjectNameOf(item.subject_id)} · {teacherName(item.teacher_id)}{item.room ? ` · ${item.room}` : ""}</span>
                      </div>
                      <button className="dashboard-outline-button danger-button" type="button" disabled={busy} onClick={() => void removeTimetableEntry(item.id)}>
                        Remove
                      </button>
                    </div>
                  ))}
                  {!timetable.length && <p className="empty-dashboard-state">No timetable period yet.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "students" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Students</p>
                <h2>Student accounts</h2>
                <p>Read-only view. Approvals happen in the Approvals tab; homeroom teachers handle daily follow-up.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {students.map((person) => (
                    <div className="portal-list-row" key={person.id}>
                      <div>
                        <strong>{person.full_name}</strong>
                        <span>{person.recovery_email ?? "no recovery email"} · joined {new Date(person.created_at).toLocaleDateString()}</span>
                      </div>
                      <span className={`status-pill ${person.account_status === "active" ? "status-present" : person.account_status === "pending" ? "status-pending" : "status-absent"}`}>
                        {person.account_status}
                      </span>
                    </div>
                  ))}
                  {!students.length && <p className="empty-dashboard-state">No student has registered yet.</p>}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      <PortalDialog
        open={Boolean(decision)}
        title={decision?.action === "approve" ? `Approve ${decision?.fullName ?? ""}?` : `Reject ${decision?.fullName ?? ""}?`}
        description={
          decision?.action === "approve"
            ? decision?.kind === "teacher"
              ? "They can sign in immediately. Give them subjects and a homeroom next."
              : "They are activated and enrolled in the class they applied for."
            : "Their access is disabled. Records are kept."
        }
        confirmLabel={decision?.action === "approve" ? "Approve" : "Reject"}
        tone={decision?.action === "approve" ? "default" : "danger"}
        onCancel={() => { setDecision(null); setDecisionNote(""); }}
        onConfirm={() => void decide()}
      >
        {decision?.action === "reject" && (
          <label className="super-dialog-field">
            <span>Reason (optional)</span>
            <input value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Recorded in the audit log" />
          </label>
        )}
      </PortalDialog>
    </main>
  );
}
