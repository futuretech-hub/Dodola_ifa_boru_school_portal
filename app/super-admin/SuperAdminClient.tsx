"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { describeQueryError, firstQueryError } from "@/lib/query-errors";
import { ProfileMenu } from "@/components/ProfileMenu";
import { PortalDialog } from "@/components/PortalDialog";

type Role = "super_admin" | "school_director" | "academic_leader";
type Tab = "overview" | "approvals" | "accounts" | "staff" | "announcements" | "audit";

type Overview = Record<string, number>;

type Person = {
  id: string;
  full_name: string;
  role: string;
  account_status: string;
  recovery_email: string | null;
  created_at: string;
};

type Application = {
  id: string;
  user_id: string;
  full_name: string;
  gender: string;
  grade: number;
  section: string;
  status: string;
  created_at: string;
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
  audience: string;
  grade: number | null;
  section: string | null;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
};

type NewStaff = {
  fullName: string;
  role: string;
  loginEmail: string;
  recoveryEmail: string;
  temporaryPassword: string;
};

const ROLE_LABELS: Record<string, string> = {
  student: "Student",
  teacher: "Teacher",
  admission_officer: "Admission officer",
  academic_leader: "Academic leader",
  school_director: "School director",
  super_admin: "Super admin",
};

const ASSIGNABLE_ROLES = ["student", "teacher", "admission_officer", "academic_leader", "school_director", "super_admin"];
const STATUSES = ["pending", "active", "suspended", "disabled"];
const STAFF_ROLES = ["teacher", "academic_leader", "school_director", "admission_officer", "super_admin"];

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: "overview", label: "Overview", icon: "⌂" },
  { id: "approvals", label: "Approvals", icon: "✓" },
  { id: "accounts", label: "Accounts", icon: "☰" },
  { id: "staff", label: "Add staff", icon: "＋" },
  { id: "announcements", label: "Announcements", icon: "◎" },
  { id: "audit", label: "Audit log", icon: "◷" },
];

function percentage(part: number, whole: number) {
  if (!whole) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

export default function SuperAdminClient({ role }: { role: Role }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [name, setName] = useState("Super admin");
  const [myId, setMyId] = useState("");
  const [overview, setOverview] = useState<Overview>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Filters
  const [personQuery, setPersonQuery] = useState("");
  const [personRole, setPersonRole] = useState("all");
  const [personStatus, setPersonStatus] = useState("all");
  const [confirming, setConfirming] = useState<{ person: Person; action: "approve" | "reject" } | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  // Add staff form
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState("teacher");
  const [staffEmail, setStaffEmail] = useState("");
  const [createdStaff, setCreatedStaff] = useState<NewStaff | null>(null);

  // Announcement form
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [noticeAudience, setNoticeAudience] = useState("all_students");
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

    const [profile, overviewResult, peopleResult, applicationResult, auditResult, noticeResult] = await Promise.all([
      supabase.from("profiles").select("full_name").eq("id", userData.user.id).maybeSingle(),
      supabase.rpc("super_admin_overview"),
      supabase
        .from("profiles")
        .select("id, full_name, role, account_status, recovery_email, created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("student_applications")
        .select("id, user_id, full_name, gender, grade, section, status, created_at")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("admin_audit_log")
        .select("id, actor_name, action, target_name, detail, created_at")
        .order("created_at", { ascending: false })
        .limit(60),
      supabase
        .from("announcements")
        .select("id, title, message, audience, grade, section, is_published, published_at, created_at")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const queryError = firstQueryError([profile, peopleResult, applicationResult, auditResult, noticeResult]);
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
    setPeople(peopleResult.data ?? []);
    setApplications(applicationResult.data ?? []);
    setAudit(auditResult.data ?? []);
    setAnnouncements(noticeResult.data ?? []);
    setLoading(false);
  }, [router]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const pendingApplications = useMemo(
    () => applications.filter((item) => item.status === "pending"),
    [applications],
  );

  const filteredPeople = useMemo(() => {
    const needle = personQuery.trim().toLowerCase();
    return people.filter((person) => {
      if (personRole !== "all" && person.role !== personRole) return false;
      if (personStatus !== "all" && person.account_status !== personStatus) return false;
      if (needle && !person.full_name.toLowerCase().includes(needle) && !(person.recovery_email ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [people, personQuery, personRole, personStatus]);

  const pendingByMe = useMemo(() => {
    const map = new Map<string, Application>();
    for (const item of applications) if (item.status === "pending") map.set(item.user_id, item);
    return map;
  }, [applications]);

  const decideApplication = async () => {
    if (!confirming) return;
    const { person, action } = confirming;
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("set_account_approval", {
      p_user_id: person.id,
      p_approve: action === "approve",
      p_note: action === "reject" ? rejectNote.trim() || null : null,
    });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(
      action === "approve"
        ? `${person.full_name} approved and enrolled.`
        : `${person.full_name} rejected and their access is disabled.`,
    );
    setConfirming(null);
    setRejectNote("");
    await load();
  };

  const changeRole = async (person: Person, nextRole: string, nextStatus: string) => {
    if (nextRole === person.role && nextStatus === person.account_status) return;
    setBusy(true);
    const { error: rpcError } = await supabase.rpc("set_account_role", {
      p_user_id: person.id,
      p_role: nextRole,
      p_status: nextStatus,
    });
    setBusy(false);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(`${person.full_name} is now ${ROLE_LABELS[nextRole] ?? nextRole} · ${nextStatus}.`);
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
      fail(result.error ?? "The staff account could not be created.");
      return;
    }
    setCreatedStaff(result.account as NewStaff);
    setStaffName("");
    setStaffEmail("");
    flash(`${result.account.fullName} can now sign in as ${ROLE_LABELS[result.account.role] ?? result.account.role}.`);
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
      audience: noticeAudience,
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
    flash(noticePublish ? "Announcement published to students." : "Announcement saved as a draft.");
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

  const copyStaffPassword = async (account: NewStaff) => {
    const text = `Dodola Ifa Boru School Portal\nSign in: ${typeof window === "undefined" ? "" : window.location.origin}\nFull name: ${account.fullName}\nTemporary password: ${account.temporaryPassword}`;
    try {
      await navigator.clipboard.writeText(text);
      flash("Sign-in details copied. Send them to the staff member privately.");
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

  const approvalCount = overview.pending_applications ?? pendingApplications.length;

  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout admin-portal-layout">
        <aside className="student-sidebar">
          <div className="sidebar-brand">
            <div className="admin-brand-mark">SA</div>
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Super admin · {role.replaceAll("_", " ")}</span>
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
                {item.id === "approvals" && approvalCount > 0 && <span className="sidebar-count">{approvalCount}</span>}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <button
              className="sidebar-nav-item sidebar-cross-link"
              type="button"
              onClick={() => router.push("/admin")}
            >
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
                {tab === "approvals" && "Approvals"}
                {tab === "accounts" && "All accounts"}
                {tab === "staff" && "Add staff"}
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
                  <p>Approve registrations, create and control staff accounts, publish school notices, and see what the portal actually holds.</p>
                </div>
                {approvalCount > 0 && (
                  <button className="dashboard-button" type="button" onClick={() => setTab("approvals")}>
                    {approvalCount} waiting for approval
                  </button>
                )}
              </section>

              <section className="dashboard-card-grid">
                <StatCard label="Total accounts" value={overview.total_accounts} hint={`${overview.active ?? 0} active`} />
                <StatCard label="Pending approvals" value={approvalCount} hint={`${overview.pending ?? 0} accounts pending`} />
                <StatCard label="Students" value={overview.students} hint={`${overview.enrollments ?? 0} enrolled`} />
                <StatCard label="Teachers" value={overview.teachers} hint={`${overview.homerooms ?? 0} homerooms`} />
              </section>

              <section className="dashboard-panel">
                <p className="dashboard-eyebrow">Everything the portal holds</p>
                <h2>School data</h2>
                <div className="super-metric-grid">
                  <Metric label="Staff accounts" value={overview.staff} />
                  <Metric label="Super admins" value={overview.super_admins} />
                  <Metric label="Suspended / disabled" value={overview.suspended} />
                  <Metric label="Approved applications" value={overview.approved_applications} />
                  <Metric label="Rejected applications" value={overview.rejected_applications} />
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
                <h2>Account status spread</h2>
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
                <p className="dashboard-eyebrow">Registration</p>
                <h2>Approve or reject new accounts</h2>
                <p>Approving activates the account and enrolls the student in the grade and section they applied for. Rejecting disables access and withdraws any enrollment.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <h2>Waiting for approval · {pendingApplications.length}</h2>
                <div className="portal-list">
                  {pendingApplications.length ? (
                    pendingApplications.map((item) => {
                      const person = people.find((row) => row.id === item.user_id);
                      if (!person) return null;
                      return (
                        <div className="portal-list-row" key={item.id}>
                          <div>
                            <strong>{item.full_name}</strong>
                            <span>
                              Grade {item.grade}{item.section} · {item.gender} · applied {new Date(item.created_at).toLocaleDateString()}
                              {person.recovery_email ? ` · ${person.recovery_email}` : " · no recovery email"}
                            </span>
                          </div>
                          <div className="request-actions">
                            <span className="status-pill status-pending">pending</span>
                            <button
                              className="dashboard-button"
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirming({ person, action: "approve" })}
                            >
                              Approve
                            </button>
                            <button
                              className="dashboard-outline-button danger-button"
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirming({ person, action: "reject" })}
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <p className="empty-dashboard-state">No registration is waiting for approval.</p>
                  )}
                </div>
              </section>

              <section className="dashboard-panel table-panel">
                <h2>Recently reviewed</h2>
                <div className="portal-list">
                  {applications.filter((item) => item.status !== "pending").slice(0, 12).map((item) => (
                    <div className="portal-list-row" key={item.id}>
                      <div>
                        <strong>{item.full_name}</strong>
                        <span>Grade {item.grade}{item.section} · {new Date(item.created_at).toLocaleDateString()}</span>
                      </div>
                      <span className={`status-pill ${item.status === "approved" ? "status-present" : "status-absent"}`}>
                        {item.status.replaceAll("_", " ")}
                      </span>
                    </div>
                  ))}
                  {!applications.some((item) => item.status !== "pending") && (
                    <p className="empty-dashboard-state">Nothing has been reviewed yet.</p>
                  )}
                </div>
              </section>
            </div>
          )}

          {tab === "accounts" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Accounts</p>
                <h2>Every account in the portal</h2>
                <p>Change a role or status directly. Your own row is locked, and the last active super admin cannot be demoted or disabled.</p>
              </section>

              <section className="dashboard-panel">
                <div className="super-filter-bar">
                  <label>
                    <span>Search</span>
                    <input value={personQuery} onChange={(event) => setPersonQuery(event.target.value)} placeholder="Name or recovery email" />
                  </label>
                  <label>
                    <span>Role</span>
                    <select value={personRole} onChange={(event) => setPersonRole(event.target.value)}>
                      <option value="all">All roles</option>
                      {ASSIGNABLE_ROLES.map((item) => <option value={item} key={item}>{ROLE_LABELS[item]}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Status</span>
                    <select value={personStatus} onChange={(event) => setPersonStatus(event.target.value)}>
                      <option value="all">All statuses</option>
                      {STATUSES.map((item) => <option value={item} key={item}>{item}</option>)}
                    </select>
                  </label>
                  <p className="super-filter-count">{filteredPeople.length} of {people.length}</p>
                </div>

                <div className="portal-list">
                  {filteredPeople.map((person) => {
                    const isSelf = person.id === myId;
                    const application = pendingByMe.get(person.id);
                    return (
                      <div className="portal-list-row super-account-row" key={person.id}>
                        <div>
                          <strong>
                            {person.full_name}
                            {isSelf && <span className="super-self-tag">you</span>}
                          </strong>
                          <span>
                            {person.recovery_email ?? "no recovery email"} · joined {new Date(person.created_at).toLocaleDateString()}
                            {application ? ` · applied for Grade ${application.grade}${application.section}` : ""}
                          </span>
                        </div>
                        <div className="request-actions">
                          {isSelf ? (
                            <span className="status-pill status-present">{ROLE_LABELS[person.role] ?? person.role}</span>
                          ) : (
                            <>
                              <label className="super-inline-select">
                                <span className="sr-only">Role for {person.full_name}</span>
                                <select
                                  value={person.role}
                                  disabled={busy}
                                  onChange={(event) => void changeRole(person, event.target.value, person.account_status)}
                                >
                                  {ASSIGNABLE_ROLES.map((item) => <option value={item} key={item}>{ROLE_LABELS[item]}</option>)}
                                </select>
                              </label>
                              <label className="super-inline-select">
                                <span className="sr-only">Status for {person.full_name}</span>
                                <select
                                  value={person.account_status}
                                  disabled={busy}
                                  onChange={(event) => void changeRole(person, person.role, event.target.value)}
                                >
                                  {STATUSES.map((item) => <option value={item} key={item}>{item}</option>)}
                                </select>
                              </label>
                              {person.account_status !== "active" && (
                                <button
                                  className="dashboard-outline-button"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirming({ person, action: "approve" })}
                                >
                                  Activate
                                </button>
                              )}
                            </>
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

          {tab === "staff" && (
            <div className="dashboard-content-wrap teacher-content-wrap">
              <section className="dashboard-panel admin-section-intro">
                <p className="dashboard-eyebrow">Staff</p>
                <h2>Create a teacher or admin account</h2>
                <p>The account is active immediately and uses the same full-name sign-in as students. The temporary password is generated on the server and shown once.</p>
              </section>

              <section className="dashboard-panel portal-form">
                <form onSubmit={createStaff} className="super-form">
                  <label>
                    <span>Full name</span>
                    <input
                      value={staffName}
                      onChange={(event) => setStaffName(event.target.value)}
                      placeholder="e.g. Abebe Bekele"
                      required
                      minLength={3}
                      maxLength={80}
                    />
                  </label>
                  <label>
                    <span>Role</span>
                    <select value={staffRole} onChange={(event) => setStaffRole(event.target.value)}>
                      {STAFF_ROLES.map((item) => <option value={item} key={item}>{ROLE_LABELS[item]}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Recovery email</span>
                    <input
                      type="email"
                      value={staffEmail}
                      onChange={(event) => setStaffEmail(event.target.value)}
                      placeholder="staff@example.com"
                      required
                    />
                    <small>Needed for password recovery. Must belong to the staff member.</small>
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
                      <div><dt>Role</dt><dd>{ROLE_LABELS[createdStaff.role] ?? createdStaff.role}</dd></div>
                      <div><dt>Full-name sign-in</dt><dd>{createdStaff.fullName}</dd></div>
                      <div><dt>Internal email</dt><dd>{createdStaff.loginEmail}</dd></div>
                      <div><dt>Recovery email</dt><dd>{createdStaff.recoveryEmail}</dd></div>
                      <div><dt>Temporary password</dt><dd><code>{createdStaff.temporaryPassword}</code></dd></div>
                    </dl>
                    <div className="super-credential-actions">
                      <button className="dashboard-button" type="button" onClick={() => void copyStaffPassword(createdStaff)}>
                        Copy sign-in details
                      </button>
                      <button className="dashboard-outline-button" type="button" onClick={() => setCreatedStaff(null)}>
                        Done
                      </button>
                    </div>
                    <p className="super-warning">
                      This password is not stored anywhere and cannot be shown again. Send it privately, then ask the staff member to change it from the account menu.
                    </p>
                  </div>
                )}

                <div className="super-note">
                  <strong>Current staff</strong>
                  <div className="portal-list">
                    {people.filter((person) => person.role !== "student").map((person) => (
                      <div className="portal-list-row" key={person.id}>
                        <div>
                          <strong>{person.full_name}</strong>
                          <span>{ROLE_LABELS[person.role] ?? person.role} · {person.account_status}{person.recovery_email ? ` · ${person.recovery_email}` : ""}</span>
                        </div>
                        <span className={`status-pill ${person.account_status === "active" ? "status-present" : "status-pending"}`}>
                          {person.account_status}
                        </span>
                      </div>
                    ))}
                    {!people.some((person) => person.role !== "student") && (
                      <p className="empty-dashboard-state">No staff accounts exist yet.</p>
                    )}
                  </div>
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
                  <label>
                    <span>Audience</span>
                    <select value={noticeAudience} onChange={(event) => setNoticeAudience(event.target.value)}>
                      <option value="all_students">All students</option>
                    </select>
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
                          <span className={`status-pill ${item.is_published ? "status-present" : "status-pending"}`}>
                            {item.is_published ? "published" : "draft"}
                          </span>
                          <button
                            className="dashboard-outline-button"
                            type="button"
                            disabled={busy}
                            onClick={() => void toggleAnnouncement(item)}
                          >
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
                <p>Approvals, rejections, role changes and staff creation are recorded with who did it and when. Rows can never be edited from the portal.</p>
              </section>

              <section className="dashboard-panel table-panel">
                <div className="portal-list">
                  {audit.map((row) => (
                    <div className="portal-list-row" key={row.id}>
                      <div>
                        <strong>{row.action.replaceAll("_", " ")} · {row.target_name ?? "unknown"}</strong>
                        <span>
                          by {row.actor_name ?? "SQL / bootstrap"} · {new Date(row.created_at).toLocaleString()}
                          {typeof row.detail?.to_role === "string" ? ` · ${String(row.detail.from_role)} → ${String(row.detail.to_role)}` : ""}
                          {typeof row.detail?.to_status === "string" && typeof row.detail?.to_role !== "string"
                            ? ` · status ${String(row.detail.to_status)}`
                            : ""}
                        </span>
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
            ? `Approve ${confirming?.person.full_name ?? "this account"}?`
            : `Reject ${confirming?.person.full_name ?? "this account"}?`
        }
        description={
          confirming?.action === "approve"
            ? "This activates the account and enrolls the student in the class they applied for. They can sign in immediately with their full name and password."
            : "This disables the account and withdraws any active enrollment. Records are kept so nothing is lost."
        }
        confirmLabel={confirming?.action === "approve" ? "Approve account" : "Reject account"}
        tone={confirming?.action === "approve" ? "default" : "danger"}
        onCancel={() => { setConfirming(null); setRejectNote(""); }}
        onConfirm={() => void decideApplication()}
      >
        {confirming?.action === "reject" && (
          <label className="super-dialog-field">
            <span>Reason (optional)</span>
            <input value={rejectNote} onChange={(event) => setRejectNote(event.target.value)} placeholder="Shown in the audit log" />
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
  return (
    <div className={`super-bar super-bar-${tone}`}>
      <div className="super-bar-head">
        <span>{label}</span>
        <strong>{count} <small>{percentage(count, total)}</small></strong>
      </div>
      <div className="super-bar-track">
        <span style={{ width: percentage(count, total) }} />
      </div>
    </div>
  );
}
