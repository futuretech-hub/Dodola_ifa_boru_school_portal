"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import PortalShell, { type PortalNavItem } from "@/components/PortalShell";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { homePathForRole, roleLabel, type AppRole } from "@/lib/auth/roles";

type TimetableEntry = {
  id: string;
  grade_section_id: string;
  subject_id: string;
  teacher_id: string;
  weekday: number;
  starts_at: string;
  ends_at: string;
  room: string | null;
};

type Section = { id: string; grade: number; section: string };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const STUDENT_MENU: PortalNavItem[] = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "attendance", label: "Attendance", icon: "◷" },
  { id: "grades", label: "Grades", icon: "▤" },
  { id: "assignments", label: "Assignments", icon: "✓" },
  { id: "materials", label: "Materials", icon: "↧" },
  { id: "timetable", label: "Timetable", icon: "▦" },
  { id: "report-card", label: "Report Card", icon: "▥" },
  { id: "meal-card", label: "Meal Card", icon: "▣" },
  { id: "announcements", label: "Announcements", icon: "✦" },
];
const TEACHER_MENU: PortalNavItem[] = [
  { id: "overview", label: "Dashboard", icon: "⌂" },
  { id: "classes", label: "My Classes", icon: "▦" },
  { id: "students", label: "Students", icon: "◎" },
  { id: "admissions", label: "Admissions", icon: "✦" },
  { id: "attendance", label: "Attendance", icon: "◷" },
  { id: "assignments", label: "Assignments", icon: "✓" },
  { id: "grades", label: "Grades", icon: "▤" },
  { id: "materials", label: "Materials", icon: "↥" },
  { id: "timetable", label: "Timetable", icon: "▦" },
  { id: "announcements", label: "Announcements", icon: "✦" },
];

function todayWeekday() {
  const day = new Date().getDay();
  return day >= 1 && day <= 5 ? day : 0;
}

export default function TimetableClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [role, setRole] = useState<AppRole>("student");
  const [userName, setUserName] = useState("");
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [subjects, setSubjects] = useState<Record<string, string>>({});
  const [teachers, setTeachers] = useState<Record<string, string>>({});
  const [mobileOpen, setMobileOpen] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);

  const load = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) {
      router.replace("/");
      return;
    }
    const userId = auth.user.id;
    const [profileResult, applicationResult, enrollmentResult, teachingResult, homeroomResult] = await Promise.all([
      supabase.from("profiles").select("full_name, role, account_status").eq("id", userId).single(),
      supabase.from("student_applications").select("grade, section").eq("user_id", userId).maybeSingle(),
      supabase.from("student_enrollments").select("grade_section_id").eq("student_id", userId).eq("status", "active").maybeSingle(),
      supabase.from("teacher_assignments").select("grade_section_id").eq("teacher_id", userId),
      supabase.from("homeroom_assignments").select("grade_section_id").eq("teacher_id", userId),
    ]);
    const firstError = firstQueryError([profileResult, applicationResult, enrollmentResult, teachingResult, homeroomResult]);
    if (firstError) {
      setError(describeQueryError(firstError, "We could not load your timetable."));
      setLoading(false);
      return;
    }
    const profile = profileResult.data;
    if (!profile) {
      setError("We could not load your account.");
      setLoading(false);
      return;
    }
    const resolvedRole = profile.role as AppRole;
    setRole(resolvedRole);
    setUserName(profile.full_name);

    const { data: sectionRows, error: sectionError } = await supabase.from("grade_sections").select("id, grade, section").order("grade").order("section");
    if (sectionError) {
      setError(describeQueryError(sectionError, "We could not load class sections."));
      setLoading(false);
      return;
    }
    const allSections = (sectionRows ?? []) as Section[];
    setSections(allSections);

    let ownSectionId: string | null = enrollmentResult.data?.grade_section_id ?? null;
    const application = applicationResult.data;
    if (!ownSectionId && application) {
      const match = allSections.find(
        (section) => section.grade === application.grade && section.section === application.section,
      );
      ownSectionId = match?.id ?? null;
    }
    if (resolvedRole === "teacher") {
      ownSectionId = teachingResult.data?.[0]?.grade_section_id ?? homeroomResult.data?.[0]?.grade_section_id ?? ownSectionId;
    }
    setSectionId(ownSectionId ?? allSections[0]?.id ?? null);
    setLoading(false);
  }, [router]);

  // Workspace data loads once when the page opens (same pattern as the dashboards).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!sectionId) return;
    let cancelled = false;
    (async () => {
      const { data: entryRows, error: entryError } = await supabase
        .from("timetable_entries")
        .select("id, grade_section_id, subject_id, teacher_id, weekday, starts_at, ends_at, room")
        .eq("grade_section_id", sectionId)
        .order("weekday")
        .order("starts_at");
      if (cancelled) return;
      if (entryError) {
        setError(describeQueryError(entryError, "We could not load timetable entries."));
        return;
      }
      const rows = (entryRows ?? []) as TimetableEntry[];
      setEntries(rows);
      const subjectIds = [...new Set(rows.map((row) => row.subject_id))];
      const teacherIds = [...new Set(rows.map((row) => row.teacher_id))];
      const [subjectResult, teacherResult] = await Promise.all([
        subjectIds.length ? supabase.from("subjects").select("id, name").in("id", subjectIds) : Promise.resolve({ data: [], error: null }),
        teacherIds.length ? supabase.from("profiles").select("id, full_name").in("id", teacherIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (cancelled) return;
      setSubjects(Object.fromEntries(((subjectResult.data ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name])));
      setTeachers(Object.fromEntries(((teacherResult.data ?? []) as { id: string; full_name: string }[]).map((row) => [row.id, row.full_name])));
    })();
    return () => {
      cancelled = true;
    };
  }, [sectionId]);

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  const menu = role === "teacher" ? TEACHER_MENU : STUDENT_MENU;
  const brandSubtitle = role === "teacher" ? "Teacher portal" : "Student portal";
  const navLabel = role === "teacher" ? "Teacher portal menu" : "Student portal menu";

  const selectNav = (id: string) => {
    setMobileOpen(false);
    if (id === "timetable") return;
    if (role === "teacher" && id === "overview") {
      router.push("/teacher/dashboard");
      return;
    }
    router.push(`${homePathForRole(role)}?section=${id}`);
  };

  const byWeekday = useMemo(() => {
    const grouped = new Map<number, TimetableEntry[]>();
    for (const entry of entries) {
      const list = grouped.get(entry.weekday) ?? [];
      list.push(entry);
      grouped.set(entry.weekday, list);
    }
    return grouped;
  }, [entries]);

  const today = todayWeekday();
  const selectedSection = sections.find((section) => section.id === sectionId);

  if (loading) {
    return (
      <main className="dashboard-shell">
        <p className="dashboard-loading">Loading your timetable…</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="dashboard-shell">
        <section className="dashboard-message-card">
          <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={86} height={86} />
          <h1>Timetable unavailable</h1>
          <p>{error}</p>
          <button className="dashboard-button" type="button" onClick={signOut}>Log out</button>
        </section>
      </main>
    );
  }

  return (
    <PortalShell
      brandSubtitle={brandSubtitle}
      workspaceLabel={role === "teacher" ? "Teacher workspace" : "Student workspace"}
      navLabel={navLabel}
      items={menu}
      activeId="timetable"
      heading="Timetable"
      userName={userName}
      mobileOpen={mobileOpen}
      onToggleMobile={() => setMobileOpen((current) => !current)}
      onCloseMobile={() => setMobileOpen(false)}
      onSelect={selectNav}
      onProfile={() => router.push(role === "student" ? "/student/profile" : `${homePathForRole(role)}?section=profile`)}
      onSignOut={signOut}
    >
      <div className="dashboard-content-wrap">
        <section className="dashboard-welcome dashboard-welcome-compact">
          <div>
            <p className="dashboard-eyebrow">Weekly schedule</p>
            <h2>{selectedSection ? `Grade ${selectedSection.grade}${selectedSection.section} timetable` : "School timetable"}</h2>
            <p>Your lessons for the week, built by the academic leadership office.</p>
          </div>
        </section>

        <div className="timetable-controls dashboard-panel">
          <label>
            Class
            <select value={sectionId ?? ""} onChange={(event) => setSectionId(event.target.value || null)}>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  Grade {section.grade}{section.section}
                </option>
              ))}
            </select>
          </label>
          <div className="timetable-week-switch" role="group" aria-label="Choose timetable view">
            <button type="button" className={weekOffset === 0 ? "dashboard-button compact-button" : "dashboard-outline-button compact-button"} onClick={() => setWeekOffset(0)}>
              This week
            </button>
            <button type="button" className={weekOffset === 1 ? "dashboard-button compact-button" : "dashboard-outline-button compact-button"} onClick={() => setWeekOffset(1)}>
              Full week
            </button>
          </div>
          {role !== "student" && role !== "teacher" ? (
            <span className="status-pill status-present">{roleLabel(role)} view</span>
          ) : null}
        </div>

        <div className="timetable-grid" role="list" aria-label="Weekly timetable">
          {WEEKDAYS.map((dayName, index) => {
            const weekday = index + 1;
            const dayEntries = byWeekday.get(weekday) ?? [];
            const isToday = weekday === today;
            const visibleEntries = weekOffset === 0 && today !== 0 && !isToday ? [] : dayEntries;
            return (
              <section className={`dashboard-panel timetable-day${isToday ? " is-today" : ""}`} key={dayName} role="listitem">
                <div className="timetable-day-heading">
                  <h3>{dayName}</h3>
                  {isToday ? <span className="timetable-today-pill">Today</span> : null}
                </div>
                {visibleEntries.length ? (
                  <ul className="timetable-lessons">
                    {visibleEntries.map((entry) => (
                      <li className="timetable-lesson" key={entry.id}>
                        <span className="timetable-lesson-time">
                          {entry.starts_at.slice(0, 5)}–{entry.ends_at.slice(0, 5)}
                        </span>
                        <span className="timetable-lesson-body">
                          <strong>{subjects[entry.subject_id] ?? "Lesson"}</strong>
                          <small>
                            {teachers[entry.teacher_id] ?? "Teacher"}
                            {entry.room ? ` · Room ${entry.room}` : ""}
                          </small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty-dashboard-state timetable-empty">
                    {weekOffset === 0 && today !== 0 && !isToday ? "Lessons appear on their day." : "No lessons scheduled."}
                  </p>
                )}
              </section>
            );
          })}
        </div>

        <section className="dashboard-panel timetable-today-panel">
          <div className="panel-heading-row">
            <div>
              <p className="dashboard-eyebrow">Today at school</p>
              <h2>{today ? `${WEEKDAYS[today - 1]} lessons` : "School is closed today"}</h2>
            </div>
            <span className="panel-count">{(byWeekday.get(today) ?? []).length} lessons</span>
          </div>
          {today && (byWeekday.get(today) ?? []).length ? (
            <div className="portal-list">
              {(byWeekday.get(today) ?? []).map((entry) => (
                <div className="portal-list-row" key={entry.id}>
                  <div>
                    <strong>{subjects[entry.subject_id] ?? "Lesson"}</strong>
                    <span>
                      {entry.starts_at.slice(0, 5)}–{entry.ends_at.slice(0, 5)}
                      {entry.room ? ` · Room ${entry.room}` : ""}
                    </span>
                  </div>
                  <span className="status-pill status-present">{teachers[entry.teacher_id] ?? "Teacher"}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-dashboard-state">
              {today ? "No lessons are scheduled for today yet." : "Lessons run Monday to Friday. Enjoy the break!"}
            </p>
          )}
        </section>
      </div>
    </PortalShell>
  );
}
