"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { ProfileMenu } from "@/components/ProfileMenu";
import { PortalDialog } from "@/components/PortalDialog";
import {
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  SUPER_ADMIN_CREATABLE_ROLES,
  roleLabel,
  type AppRole,
} from "@/lib/auth/roles";

type Tab = "overview" | "approvals" | "staff" | "accounts" | "announcements" | "audit";

type Overview = Record<string, number>;

type Person = {
  id: string;
  full_name: string;
  role: AppRole;
  account_status: string;
  recovery_email: string | null;
  created_at: string;
};

type PendingApproval = {
  kind: "student" | "teacher";
  userId: string;
  fullName: string;
  detail: string;
  recoveryEmail: string | null;
  createdAt: string;
};

type AuditRow = {
  id: number;
  actor_name: string | null;
  action: string;
  target_name: string | null;
  detail: Record<string, unknown>;
  created_at: string;
};

type Announcement = {
  id: string;
  title: string;
  message: string;
  is_published: boolean;
  created_at: string;
};

type CreatedStaff = {
  fullName: string;
  role: string;
  loginEmail: string;
  recoveryEmail: string;
  temporaryPassword: string;
};

const STATUS_FILTERS = ["all", "active", "pending", "suspended", "disabled"] as const;
const ROLE_FILTERS: Array<AppRole | "all"> = ["all", "student", "teacher", "academic_leader", "super_admin"];

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "approvals", label: "Approvals", icon: "✓" },
  { id: "staff", label: "Staff accounts", icon: "＋" },
  { id: "accounts", label: "All accounts", icon: "☰" },
  { id: "announcements", label: "Announcements", icon: "◎" },
  { id: "audit", label: "Audit log", icon: "◷" },
];

export default function SuperAdminClient({ role }: { role: AppRole }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [name, setName] = useState("Super admin");
  const [myId, setMyId] = useState("");
  const [overview, setOverview] = useState<Overview>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [studentApplications, setStudentApplications] = useState<Array<{ user_id: string; full_name: string; grade: number; section: string; status: string; created_at: string }>>([]);
  const [teacherApplications, setTeacherApplications] = useState<Array<{ user_id: string; full_name: string; recovery_email: string; subject_interest: string | null; qualification: string | null; status: string; created_at: string }>>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [personQuery, setPersonQuery] = useState("");
  const [personRole, setPersonRole] = useState<AppRole | "all">("all");
  const [personStatus, setPersonStatus] = useState<(typeof STATUS_FILTERS)[number]>("all");
  const [confirming, setConfirming] = useState<{ approval: PendingApproval; action: "approve" | "reject" } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState<string>("academic_leader");
  const [staffEmail, setStaffEmail] = useState("");
  const [createdStaff, setCreatedStaff] = useState<CreatedStaff | null>(null);

  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [noticePublish, setNoticePublish] = useState(true);

  const flash = (text: string) => { setError(""); setMessage(text); };
  const fail = (text: string) => { setMessage(""); setError(text); };

  const load = useCallback(async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      router.replace("/");
      return;
    }
    setMyId(userData.user.id);

    const [profile, overviewResult, peopleResult, studentAppResult, teacherAppResult, auditResult, noticeResult] = await Promise.all([
      supabase.from("profiles").select("full_name").eq("id", userData.user.id).maybeSingle(),
      supabase.rpc("super_admin_overview"),
      supabase.from("profiles").select("id, full_name, role, account_status, recovery_email, created_at").order("created_at", { ascending: false }).limit(500),
      supabase.from("student_applications").select("user_id, full_name, grade, section, status, created_at").order("created_at", { ascending: false }).limit(200),
      supabase.from("teacher_applications").select("user_id, full_name, recovery_email, subject_interest, qualification, status, created_at").order("created_at", { ascending: false }).limit(200),
      supabase.from("admin_audit_log").select("id, actor_name, action, target_name, detail, created_at").order("created_at", { ascending: false }).limit(60),
      supabase.from("announcements").select("id, title, message, is_published, created_at").order("created_at", { ascending: false }).limit(50),
    ]);

    const queryError = firstQueryError([profile, peopleResult, studentAppResult, teacherAppResult, auditResult, noticeResult]);
    if (queryError) {
      fail(describeQueryError(queryError, "Could not load the control plane."));
      setLoading(false);
      return;
    }
    if (overviewResult.error) {
      fail(
        overviewResult.error.code === "PGRST202"
          ? "The super admin database functions are missing. Run supabase/super_admin.sql in the Supabase SQL editor, then reload."
          : describeQueryError(overviewResult.error, "Could not load the dashboard totals."),
      );
      setLoading(false);
      return;
    }

    setName(profile.data?.full_name ?? "Super admin");
    setOverview((overviewResult.data ?? {}) as Overview);
    setPeople((peopleResult.data ?? []) as Person[]);
    setStudentApplications(studentAppResult.data ?? []);
    setTeacherApplications(teacherAppResult.data ?? []);
    setAudit(auditResult.data ?? []);
    setAnnouncements(noticeResult.data ?? []);
    setLoading(false);
  }, [router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  /**
   * Anyone who is stuck, of either kind. A teacher whose application was never
   * filed shows up too, because they can never be approved without one.
   */
  const pendingApprovals = useMemo<PendingApproval[]>(() => {
    const studentByUser = new Map(studentApplications.map((row) => [row.user_id, row]));
    const teacherByUser = new Map(teacherApplications.map((row) => [row.user_id, row]));
    const items: PendingApproval[] = [];

    for (const person of people) {
      if (person.account_status !== "pending") continue;

      if (person.role === "teacher") {
        const application = teacherByUser.get(person.id);
        items.push({
          kind: "teacher",
          userId: person.id,
          fullName: person.full_name,
          detail: application
            ? `${application.subject_interest ?? "Subject not given"} · ${application.qualification ?? "Qualification not given"}`
            : "Never completed /teacher_registration — cannot be approved as a teacher until they apply",
          recoveryEmail: application?.recovery_email ?? person.recovery_email,
          createdAt: application?.created_at ?? person.created_at,
        });
        continue;
      }

      if (person.role === "student") {
        const application = studentByUser.get(person.id);
        items.push({
          kind: "student",
          userId: person.id,
          fullName: person.full_name,
          detail: application ? `Grade ${application.grade}${application.section}` : "No class chosen yet",
          recoveryEmail: person.recovery_email,
          createdAt: application?.created_at ?? person.created_at,
        });
      }
    }

    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [people, studentApplications, teacherApplications]);

  const filteredPeople = useMemo(() => {
    const needle = personQuery.trim().toLowerCase();
    return people.filter((person) => {
      if (personRole !== "all" && person.role !== personRole) return false;
      if (personStatus !== "all" && person.account_status !== personStatus) return false;
      if (needle && !person.full_name.toLowerCase().includes(needle) && !(person.recovery_email ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [people, personQuery, personRole, personStatus]);

  const decideApproval = async () => {
    if (!confirming) return;
    const { approval, action } = confirming;
    setBusy(true);
    const rpcName = approval.kind === "teacher" ? "set_teacher_approval" : "set_student_approval";
    const { error: rpcError } = await supabase.rpc(rpcName, {
      p_user_id: approval.userId,
      p_approve: action === "approve",
      p_note: decisionNote.trim() || null,
    });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(
      action === "approve"
        ? `${approval.fullName} approved as a ${approval.kind}.`
        : `${approval.fullName} rejected and their access disabled.`,
    );
    setConfirming(null);
    setDecisionNote("");
    await load();
  };

  const toggleAccount = async (person: Person) => {
    const nextActive = person.account_status !== "active";
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("set_account_status", {
      p_user_id: person.id,
      p_active: nextActive,
    });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(`${person.full_name} is now ${nextActive ? "active" : "disabled"}.`);
    await load();
  };

  const createStaff = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setCreatedStaff(null);
    const response = await fetch("/api/super-admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: staffName, role: staffRole, recoveryEmail: staffEmail }),
    });
    const result = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      fail(result.error ?? "The account could not be created.");
      return;
    }
    setCreatedStaff(result.account as CreatedStaff);
    setStaffName("");
    setStaffEmail("");
    flash(`${result.account.fullName} can now sign in as ${roleLabel(result.account.role)}.`);
    await load();
  };

  const publishAnnouncement = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!noticeTitle.trim() || !noticeMessage.trim()) {
      fail("Give the announcement a title and a message.");
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase.from("announcements").insert({
      title: noticeTitle.trim(),
      message: noticeMessage.trim(),
      audience: "all_students",
      is_published: noticePublish,
      published_at: noticePublish ? new Date().toISOString() : null,
    });
    setBusy(false);
    if (insertError) {
      fail(describeQueryError(insertError, "The announcement could not be saved."));
      return;
    }
    setNoticeTitle("");
    setNoticeMessage("");
    flash(noticePublish ? "Announcement published." : "Announcement saved as a draft.");
    await load();
  };

  const toggleAnnouncement = async (item: Announcement) => {
    setBusy(true);
    const next = !item.is_published;
    const { error: updateError } = await supabase
      .from("announcements")
      .update({ is_published: next, published_at: next ? new Date().toISOString() : null })
      .eq("id", item.id);
    setBusy(false);
    if (updateError) {
      fail(describeQueryError(updateError, "The announcement could not be updated."));
      return;
    }
    flash(next ? "Announcement published." : "Announcement unpublished.");
    await load();
  };

  const copyCredentials = async (account: CreatedStaff) => {
    const text = [
      "Dodola Ifa Boru School Portal",
      `Sign in: ${typeof window === "undefined" ? "" : window.location.origin}`,
      `Full name: ${account.fullName}`,
      `Temporary password: ${account.temporaryPassword}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      flash("Sign-in details copied. Send them privately.");
    } catch {
      fail("Copying was blocked by the browser. Select the password and copy it manually.");
    }
  };

  if (loading) {
    return (
      <main className="dashboard-shell">
        <p className="dashboard-loading">Loading the control plane…</p>
      </main>
    );
  }

  const pendingCount = pendingApprovals.length;
  const staffRoles: AppRole[] = [...SUPER_ADMIN_CREATABLE_ROLES];

  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout admin-portal-layout">
        <aside className="student-sidebar">
          <div className="sidebar-brand">
            <div className="admin-brand-mark">SA</div>
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Super admin · {roleLabel(role)}</span>
            </div>
          </div>
          <nav className="sidebar-nav" aria-label="Super admin menu">
            <p className="sidebar-label">School control</p>
            {TABS.map((item) => (
              <button
                className={`sidebar-nav-item${tab === item.id ? " is-active" : ""}`}
                type="button"
                key={item.id}
                onClick={() => { setTab(item.id); setMessage(""); setError(""); }}
              >
                <span className="sidebar-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.id === "approvals" && pendingCount > 0 && <span className="sidebar-count">{pendingCount}</span>}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <button className="sidebar-nav-item sidebar-cross-link" type="button" onClick={() => router.push("/admin")}>
              <span className="sidebar-icon">▦</span>
              <span>Academic leadership</span>
            </button>
            <div className="sidebar-help-card">
              <span className="sidebar-help-icon">⛨</span>
              <div>
                <strong>Highest authority</strong>
                <span>Every action here is logged.</span>
              </div>
            </div>
          </div>
        </aside>

        <div className="student-main-area teacher-main-area">
          <header className="student-topbar">
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">Super admin</p>
              <h1>
                {tab === "overview" && "School at a glance"}
                {tab === "approvals" && "Waiting for approval"}
                {tab === "staff" && "Staff accounts"}
                {tab === "accounts" && "All accounts"}
                {tab === "announcements" && "Announcements"}
                {tab === "audit" && "Audit log"}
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
              <section className="super-hero">
                <div>
                  <p className="dashboard-eyebrow">Highest authority</p>
                  <h2>Everything in the portal, in one place</h2>
                  <p>Create academic leader accounts, unblock anyone who is stuck, and see what the portal actually holds.</p>
                </div>
                {pendingCount > 0 && (
                  <button className="dashboard-button" type="button" onClick={() => setTab("approvals")}>
                    {pendingCount} waiting
                  </button>
                )}
              </section>

              <section className="dashboard-card-grid">
                <StatCard label="Total accounts" value={overview.total_accounts} hint={`${overview.active ?? 0} active`} />
                <StatCard label="Waiting for approval" value={pendingCount} hint={`${overview.pending_teachers ?? 0} teachers · ${overview.pending_students ?? 0} students`} />
                <StatCard label="Students" value={overview.students} hint={`${overview.enrollments ?? 0} enrolled`} />
                <StatCard label="Teachers" value={overview.teachers} hint={`${overview.homerooms ?? 0} homerooms`} />
              </section>

              <section className="dashboard-panel">
                <p className="dashboard-eyebrow">Who does what</p>
                <h2>The four roles</h2>
                <div className="super-role-grid">
                  {(Object.keys(ROLE_LABELS) as AppRole[]).map((item) => (
                    <div className="super-role-card" key={item}>
                      <div className="super-role-head">
                        <strong>{ROLE_LABELS[item]}</strong>
                        <span className="status-pill">{people.filter((person) => person.role === item).length}</span>
                      </div>
                      <p>{ROLE_DESCRIPTIONS[item]}</p>
                    </div>
                  ))}
                </div>
                <p className="super-warning">
                  Role changes are not available here by design. Students and teachers are created by their own registration pages, and only an academic leader assigns teaching work.
                </p>
              </section>

              <section className="dashboard-panel">
                <p className="dashboard-eyebrow">Everything the portal holds</p>
                <h2>School data</h2>
                <div className="super-metric-grid">
                  <Metric label="Academic leaders" value={overview.academic_leaders} />
                  <Metric label="Super admins" value={overview.super_admins} />
                  <Metric label="Suspended / disabled" value={overview.suspended} />
                  <Metric label="Student applications" value={overview.pending_applications} />
                  <Metric label="Teacher applications" value={overview.pending_teacher_applications} />
                  <Metric label="Classes" value={overview.classes} />
                  <Metric label="Subjects" value={overview.subjects} />
                  <Metric label="Teaching assignments" value={overview.teaching_assignments} />
                  <Metric label="Timetable periods" value={overview.timetable_periods} />
                  <Metric label="Attendance sessions" value={overview.attendance_sessions} />
                  <Metric label="Assignments" value={overview.assignments} />
                  <Metric label="Submissions" value={overview.submissions} />
                  <Metric label="Grade records" value={overview.grades} />
                  <Metric label="Learning materials" value={overview.materials} />
                  <Metric label="Announcements" value={overview.announcements} />
                  <Metric label="Recovery requests" value={overview.recovery_challenges} />
                  <Metric label="Audit events" value={overview.audit_events} />
                </div>
              </section>

              <section className="dashboard-panel">
                <p className="dashboard-eyebrow">Health</p>
                <h2>Account status</h2>
                <div className="super-bar-list">
                  <Bar label="Active" count={overview.active ?? 0} total={overview.total_accounts ?? 0} tone="good" />
                  <Bar label="Pending" count={overview.pending ?? 0} total={overview.total_accounts ?? 0} tone="wait" />
                  <Bar label="Suspended / disabled" count={overview.suspended ?? 0} total={overview.total_accounts ?? 0} tone="bad" />
                </div>
              </section>
            </div>
          )}

          {tab === "approvals" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Unblock anyone</p>
                <h2>Accounts that are not approved</h2>
                <p>
                  Academic leaders approve their own teachers and students. Use this only for someone who is stuck — for example a teacher whose application never arrived, or a student nobody has picked up.
                </p>
              </section>

              <section className="dashboard-panel table-panel">
                <h2>Waiting · {pendingCount}</h2>
                <div className="portal-list">
                  {pendingCount ? pendingApprovals.map((approval) => (
                    <div className="portal-list-row" key={`${approval.kind}-${approval.userId}`}>
                      <div>
                        <strong>
                          {approval.fullName}
                          <span className={`super-kind-tag super-kind-${approval.kind}`}>{approval.kind}</span>
                        </strong>
                        <span>
                          {approval.detail}
                          {approval.recoveryEmail ? ` · ${approval.recoveryEmail}` : ""}
                          {" · registered "}{new Date(approval.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="request-actions">
                        <button
                          className="dashboard-button"
                          type="button"
                          disabled={busy || approval.detail.startsWith("Never completed")}
                          title={approval.detail.startsWith("Never completed") ? "They must submit /teacher_registration first" : undefined}
                          onClick={() => setConfirming({ approval, action: "approve" })}
                        >
                          Approve
                        </button>
                        <button
                          className="dashboard-outline-button danger-button"
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirming({ approval, action: "reject" })}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )) : <p className="empty-dashboard-state">Nobody is waiting for approval.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "staff" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Staff</p>
                <h2>Create an academic leader account</h2>
                <p>
                  Only academic leader and super admin accounts can be created here. Teachers register themselves at
                  {" "}<code>/teacher_registration</code>{" "}and are approved by an academic leader.
                </p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={createStaff} className="super-form">
                  <label>
                    <span>Full name</span>
                    <input value={staffName} onChange={(event) => setStaffName(event.target.value)} placeholder="e.g. Abebe Bekele" required minLength={3} maxLength={80} />
                    <small>This becomes their sign-in name, so it cannot be changed later by them.</small>
                  </label>
                  <label>
                    <span>Role</span>
                    <select value={staffRole} onChange={(event) => setStaffRole(event.target.value)}>
                      {staffRoles.map((item) => <option value={item} key={item}>{ROLE_LABELS[item]}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Recovery email</span>
                    <input type="email" value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)} placeholder="leader@example.com" required />
                    <small>Needed for password recovery, and used if you ever need to reach them.</small>
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>
                    {busy ? "Creating…" : "Create account"}
                  </button>
                </form>

                {createdStaff && (
                  <div className="super-credential-card">
                    <p className="dashboard-eyebrow">Show once</p>
                    <h3>{createdStaff.fullName}</h3>
                    <dl>
                      <div><dt>Role</dt><dd>{roleLabel(createdStaff.role)}</dd></div>
                      <div><dt>Full-name sign-in</dt><dd>{createdStaff.fullName}</dd></div>
                      <div><dt>Recovery email</dt><dd>{createdStaff.recoveryEmail}</dd></div>
                      <div><dt>Temporary password</dt><dd><code>{createdStaff.temporaryPassword}</code></dd></div>
                    </dl>
                    <div className="super-credential-actions">
                      <button className="dashboard-button" type="button" onClick={() => void copyCredentials(createdStaff)}>Copy sign-in details</button>
                      <button className="dashboard-outline-button" type="button" onClick={() => setCreatedStaff(null)}>Done</button>
                    </div>
                    <p className="super-warning">
                      This password is not stored and cannot be shown again. Send it privately — the leader changes it from the account menu after signing in.
                    </p>
                  </div>
                )}

                <div className="super-note">
                  <strong>Current leaders</strong>
                  <div className="portal-list">
                    {people.filter((person) => person.role === "academic_leader" || person.role === "super_admin").map((person) => (
                      <div className="portal-list-row" key={person.id}>
                        <div>
                          <strong>{person.full_name}</strong>
                          <span>{roleLabel(person.role)} · {person.account_status}{person.recovery_email ? ` · ${person.recovery_email}` : ""}</span>
                        </div>
                        <span className={`status-pill ${person.account_status === "active" ? "status-present" : "status-pending"}`}>{person.account_status}</span>
                      </div>
                    ))}
                    {!people.some((person) => person.role === "academic_leader" || person.role === "super_admin") && (
                      <p className="empty-dashboard-state">No leader accounts yet.</p>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === "accounts" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Accounts</p>
                <h2>Every account in the portal</h2>
                <p>You can enable or disable an account. Roles are locked here — an academic leader owns teaching accounts.</p>
              </section>

              <section className="dashboard-panel">
                <div className="super-filter-bar">
                  <label>
                    <span>Search</span>
                    <input value={personQuery} onChange={(event) => setPersonQuery(event.target.value)} placeholder="Name or recovery email" />
                  </label>
                  <label>
                    <span>Role</span>
                    <select value={personRole} onChange={(event) => setPersonRole(event.target.value as AppRole | "all")}>
                      {ROLE_FILTERS.map((item) => <option value={item} key={item}>{item === "all" ? "All roles" : ROLE_LABELS[item]}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Status</span>
                    <select value={personStatus} onChange={(event) => setPersonStatus(event.target.value as (typeof STATUS_FILTERS)[number])}>
                      {STATUS_FILTERS.map((item) => <option value={item} key={item}>{item === "all" ? "All statuses" : item}</option>)}
                    </select>
                  </label>
                  <p className="super-filter-count">{filteredPeople.length} of {people.length}</p>
                </div>

                <div className="portal-list">
                  {filteredPeople.map((person) => {
                    const isSelf = person.id === myId;
                    return (
                      <div className="portal-list-row super-account-row" key={person.id}>
                        <div>
                          <strong>
                            {person.full_name}
                            {isSelf && <span className="super-self-tag">you</span>}
                            <span className={`super-kind-tag super-kind-${person.role}`}>{roleLabel(person.role)}</span>
                          </strong>
                          <span>{person.recovery_email ?? "no recovery email"} · joined {new Date(person.created_at).toLocaleDateString()}</span>
                        </div>
                        <div className="request-actions">
                          <span className={`status-pill ${person.account_status === "active" ? "status-present" : person.account_status === "pending" ? "status-pending" : "status-absent"}`}>
                            {person.account_status}
                          </span>
                          {!isSelf && (
                            <button
                              className={`dashboard-outline-button${person.account_status === "active" ? " danger-button" : ""}`}
                              type="button"
                              disabled={busy}
                              onClick={() => void toggleAccount(person)}
                            >
                              {person.account_status === "active" ? "Disable" : "Enable"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {!filteredPeople.length && <p className="empty-dashboard-state">No account matches those filters.</p>}
                </div>
              </section>
            </div>
          )}

          {tab === "announcements" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">School notices</p>
                <h2>Publish an announcement</h2>
                <p>Published notices reach every student who is signed in.</p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={publishAnnouncement} className="super-form">
                  <label>
                    <span>Title</span>
                    <input value={noticeTitle} onChange={(event) => setNoticeTitle(event.target.value)} placeholder="e.g. Mid-term exam timetable" required />
                  </label>
                  <label>
                    <span>Message</span>
                    <textarea value={noticeMessage} onChange={(event) => setNoticeMessage(event.target.value)} rows={4} placeholder="Write the notice students should see." required />
                  </label>
                  <label className="super-checkbox">
                    <input type="checkbox" checked={noticePublish} onChange={(event) => setNoticePublish(event.target.checked)} />
                    <span>Publish immediately</span>
                  </label>
                  <button className="dashboard-button" type="submit" disabled={busy}>
                    {busy ? "Saving…" : noticePublish ? "Publish announcement" : "Save draft"}
                  </button>
                </form>

                <div className="super-note">
                  <strong>Existing announcements</strong>
                  <div className="portal-list">
                    {announcements.map((item) => (
                      <div className="portal-list-row" key={item.id}>
                        <div>
                          <strong>{item.title}</strong>
                          <span>{item.message.length > 120 ? `${item.message.slice(0, 120)}…` : item.message}</span>
                        </div>
                        <div className="request-actions">
                          <span className={`status-pill ${item.is_published ? "status-present" : "status-pending"}`}>{item.is_published ? "published" : "draft"}</span>
                          <button className="dashboard-outline-button" type="button" disabled={busy} onClick={() => void toggleAnnouncement(item)}>
                            {item.is_published ? "Unpublish" : "Publish"}
                          </button>
                        </div>
                      </div>
                    ))}
                    {!announcements.length && <p className="empty-dashboard-state">No announcements yet.</p>}
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === "audit" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Accountability</p>
                <h2>Every privileged action</h2>
                <p>Approvals, staff creation and account state changes are recorded with who did it and when.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {audit.map((row) => (
                    <div className="portal-list-row" key={row.id}>
                      <div>
                        <strong>{row.action.replaceAll("_", " ")} · {row.target_name ?? "unknown"}</strong>
                        <span>by {row.actor_name ?? "SQL / bootstrap"} · {new Date(row.created_at).toLocaleString()}</span>
                      </div>
                      <span className="status-pill status-present">{row.action.split("_")[0]}</span>
                    </div>
                  ))}
                  {!audit.length && <p className="empty-dashboard-state">Nothing has been recorded yet.</p>}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      <PortalDialog
        open={Boolean(confirming)}
        title={
          confirming?.action === "approve"
            ? `Approve ${confirming?.approval.fullName ?? "this account"}?`
            : `Reject ${confirming?.approval.fullName ?? "this account"}?`
        }
        description={
          confirming?.action === "approve"
            ? confirming?.approval.kind === "teacher"
              ? "This activates the teacher immediately. Give them subjects and a homeroom afterwards from Academic leadership."
              : "This activates the student and enrolls them in the class they applied for."
            : "This disables the account. Records are kept, so nothing is lost."
        }
        confirmLabel={confirming?.action === "approve" ? "Approve" : "Reject"}
        tone={confirming?.action === "approve" ? "default" : "danger"}
        onCancel={() => { setConfirming(null); setDecisionNote(""); }}
        onConfirm={() => void decideApproval()}
      >
        {confirming?.action === "reject" && (
          <label className="super-dialog-field">
            <span>Reason (optional)</span>
            <input value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Recorded in the audit log" />
          </label>
        )}
      </PortalDialog>
    </main>
  );
}

function StatCard({ label, value, hint }: { label: string; value?: number; hint: string }) {
  return (
    <div className="dashboard-stat-card">
      <span className="stat-label">{label}</span>
      <strong>{value ?? "—"}</strong>
      <span>{hint}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value?: number }) {
  return (
    <div className="super-metric">
      <span>{label}</span>
      <strong>{value ?? 0}</strong>
    </div>
  );
}

function Bar({ label, count, total, tone }: { label: string; count: number; total: number; tone: "good" | "wait" | "bad" }) {
  const pct = total ? `${Math.round((count / total) * 100)}%` : "0%";
  return (
    <div className={`super-bar super-bar-${tone}`}>
      <div className="super-bar-head">
        <span>{label}</span>
        <strong>{count} <small>{pct}</small></strong>
      </div>
      <div className="super-bar-track">
        <span style={{ width: pct }} />
      </div>
    </div>
  );
}
