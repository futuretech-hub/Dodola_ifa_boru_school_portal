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

export default function TeacherDashboard() {
  const router = useRouter();
  const [teacherName, setTeacherName] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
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
      const [{ data: profile, error: profileError }, { data: teachingRows, error: teachingError }, { data: homeroomRows, error: homeroomError }] = await Promise.all([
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
        subjectIds.length ? supabase.from("subjects").select("id, name").in("id", subjectIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
        sectionIds.length ? supabase.from("grade_sections").select("id, grade, section").in("id", sectionIds) : Promise.resolve({ data: [] as { id: string; grade: number; section: string }[] }),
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

  const homeroomCount = assignments.filter((assignment) => assignment.isHomeroom).length;

  return (
    <main className="teacher-shell">
      <div className="teacher-frame">
        <header className="teacher-header">
          <div className="dashboard-brand">
            <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={54} height={54} />
            <div>
              <p className="dashboard-eyebrow">Dodola Ifa Boru</p>
              <strong>Teacher workspace</strong>
            </div>
          </div>
          <div className="teacher-account">
            <span className="dashboard-avatar">{teacherName.charAt(0).toUpperCase()}</span>
            <div><strong>{teacherName}</strong><span>Teacher</span></div>
            <button className="dashboard-link-button" type="button" onClick={signOut}>Log out</button>
          </div>
        </header>

        <section className="teacher-hero">
          <div>
            <p className="dashboard-eyebrow">Academic workspace</p>
            <h1>Welcome, {teacherName.split(" ")[0]}</h1>
            <p>Manage your teaching assignments and homeroom responsibilities from one place.</p>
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
    </main>
  );
}
