"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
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

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type Tab =
  | "overview"
  | "approvals"
  | "staff"
  | "accounts"
  | "announcements"
  | "audit"
  | "exports"
  | "profile";

type Overview = Record<string, number>;

type Person = {
  id: string;
  full_name: string;
  role: AppRole;
  account_status: string;
  recovery_email: string | null;
  created_at: string;
};

type StudentApplication = {
  id: string;
  user_id: string;
  full_name: string;
  grade: number;
  section: string;
  status: string;
  reviewer_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type TeacherApplication = {
  id: string;
  user_id: string;
  full_name: string;
  recovery_email: string;
  phone: string | null;
  subject_interest: string | null;
  qualification: string | null;
  experience_note: string | null;
  status: string;
  reviewer_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

type PendingApproval = {
  kind: "student" | "teacher";
  userId: string;
  fullName: string;
  detail: string;
  recoveryEmail: string | null;
  createdAt: string;
  stranded: boolean;
};

type DecidedApproval = {
  kind: "student" | "teacher";
  userId: string;
  fullName: string;
  status: string;
  note: string | null;
  decidedAt: string | null;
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

type CreatedStaff = {
  fullName: string;
  role: string;
  loginEmail: string;
  recoveryEmail: string;
  temporaryPassword: string;
};

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const STATUS_FILTERS = ["all", "active", "pending", "suspended", "disabled"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const ROLE_FILTERS: Array<AppRole | "all"> = ["all", "student", "teacher", "academic_leader", "super_admin"];

const MENU: Array<{ id: Tab; label: string; icon: string; description: string }> = [
  { id: "overview", label: "Overview", icon: "⌂", description: "The whole school at a glance" },
  { id: "approvals", label: "Approvals", icon: "✓", description: "Unblock anyone who is stuck" },
  { id: "staff", label: "Staff accounts", icon: "＋", description: "Create academic leaders" },
  { id: "accounts", label: "All accounts", icon: "☰", description: "Search, filter, enable, disable" },
  { id: "announcements", label: "Announcements", icon: "◎", description: "Publish school notices" },
  { id: "audit", label: "Audit log", icon: "◷", description: "Every privileged action" },
  { id: "exports", label: "Data & exports", icon: "↧", description: "Download the school record" },
];

const GRADES = [9, 10, 11, 12];
const SECTIONS = ["A", "B", "C", "D", "E", "F"];

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

function formatDateTime(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function toCsv(rows: Array<Array<string | number | null | undefined>>) {
  return rows
    .map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

function downloadCsv(filename: string, rows: Array<Array<string | number | null | undefined>>) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function audienceLabel(item: Announcement) {
  if (item.audience === "grade") return `Grade ${item.grade ?? "?"} only`;
  if (item.audience === "section") return `Grade ${item.grade ?? "?"}${item.section ?? ""} only`;
  return "All students";
}

function statusTone(status: string) {
  if (status === "active" || status === "approved" || status === "published") return "status-present";
  if (status === "pending") return "status-pending";
  return "status-absent";
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export default function SuperAdminClient({ role }: { role: AppRole }) {
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("overview");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [name, setName] = useState("Super admin");
  const [myId, setMyId] = useState("");
  const [myProfile, setMyProfile] = useState<Person | null>(null);

  const [overview, setOverview] = useState<Overview>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [studentApplications, setStudentApplications] = useState<StudentApplication[]>([]);
  const [teacherApplications, setTeacherApplications] = useState<TeacherApplication[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastLoaded, setLastLoaded] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  /* Accounts tab */
  const [personQuery, setPersonQuery] = useState("");
  const [personRole, setPersonRole] = useState<AppRole | "all">("all");
  const [personStatus, setPersonStatus] = useState<StatusFilter>("all");
  const [personSort, setPersonSort] = useState<"newest" | "name" | "role">("newest");
  const [toggleTarget, setToggleTarget] = useState<Person | null>(null);

  /* Approvals tab */
  const [approvalQuery, setApprovalQuery] = useState("");
  const [approvalKind, setApprovalKind] = useState<"all" | "student" | "teacher">("all");
  const [confirming, setConfirming] = useState<{ approval: PendingApproval; action: "approve" | "reject" } | null>(null);
  const [decisionNote, setDecisionNote] = useState("");

  /* Staff tab */
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState<string>("academic_leader");
  const [staffEmail, setStaffEmail] = useState("");
  const [createdStaff, setCreatedStaff] = useState<CreatedStaff | null>(null);

  /* Announcements tab */
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [noticeAudience, setNoticeAudience] = useState<"all_students" | "grade" | "section">("all_students");
  const [noticeGrade, setNoticeGrade] = useState<number>(9);
  const [noticeSection, setNoticeSection] = useState<string>("A");
  const [noticePublish, setNoticePublish] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null);

  /* Audit tab */
  const [auditQuery, setAuditQuery] = useState("");
  const [auditAction, setAuditAction] = useState<string>("all");
  const [expandedAudit, setExpandedAudit] = useState<number | null>(null);

  const flash = useCallback((text: string) => {
    setError("");
    setMessage(text);
  }, []);

  const fail = useCallback((text: string) => {
    setMessage("");
    setError(text);
  }, []);

  const load = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (mode === "initial") setLoading(true);
      else setRefreshing(true);

      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        router.replace("/");
        return;
      }
      setMyId(userData.user.id);

      const [profile, overviewResult, peopleResult, studentAppResult, teacherAppResult, auditResult, noticeResult] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("id, full_name, role, account_status, recovery_email, created_at")
            .eq("id", userData.user.id)
            .maybeSingle(),
          supabase.rpc("super_admin_overview"),
          supabase
            .from("profiles")
            .select("id, full_name, role, account_status, recovery_email, created_at")
            .order("created_at", { ascending: false })
            .limit(500),
          supabase
            .from("student_applications")
            .select("id, user_id, full_name, grade, section, status, reviewer_note, reviewed_at, created_at")
            .order("created_at", { ascending: false })
            .limit(300),
          supabase
            .from("teacher_applications")
            .select(
              "id, user_id, full_name, recovery_email, phone, subject_interest, qualification, experience_note, status, reviewer_note, reviewed_at, created_at",
            )
            .order("created_at", { ascending: false })
            .limit(300),
          supabase
            .from("admin_audit_log")
            .select("id, actor_name, action, target_name, detail, created_at")
            .order("created_at", { ascending: false })
            .limit(200),
          supabase
            .from("announcements")
            .select("id, title, message, audience, grade, section, is_published, published_at, created_at")
            .order("created_at", { ascending: false })
            .limit(100),
        ]);

      const queryError = firstQueryError([profile, peopleResult, studentAppResult, teacherAppResult, auditResult, noticeResult]);
      if (queryError) {
        fail(describeQueryError(queryError, "Could not load the control plane."));
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (overviewResult.error) {
        fail(
          overviewResult.error.code === "PGRST202"
            ? "The super admin database functions are missing. Run supabase/super_admin.sql in the Supabase SQL editor, then reload."
            : describeQueryError(overviewResult.error, "Could not load the dashboard totals."),
        );
        setLoading(false);
        setRefreshing(false);
        return;
      }

      setName(profile.data?.full_name ?? "Super admin");
      setMyProfile((profile.data as Person | null) ?? null);
      setOverview((overviewResult.data ?? {}) as Overview);
      setPeople((peopleResult.data ?? []) as Person[]);
      setStudentApplications((studentAppResult.data ?? []) as StudentApplication[]);
      setTeacherApplications((teacherAppResult.data ?? []) as TeacherApplication[]);
      setAudit((auditResult.data ?? []) as AuditRow[]);
      setAnnouncements((noticeResult.data ?? []) as Announcement[]);
      setLastLoaded(new Date().toLocaleTimeString());
      setLoading(false);
      setRefreshing(false);
    },
    [fail, router],
  );

  // The workspace loads once on open; every mutation refreshes it explicitly.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load("initial"); }, [load]);

  useEffect(() => {
    if (!drawerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [drawerOpen]);

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/");
  };

  const select = (next: Tab) => {
    setTab(next);
    setDrawerOpen(false);
    setMessage("");
    setError("");
    if (next === "exports") setDeleteTarget(null);
  };

  const refresh = async () => {
    await load("refresh");
    flash("The control plane is up to date.");
  };

  /* ---------------------------------------------------------------------- */
  /* Derived data                                                           */
  /* ---------------------------------------------------------------------- */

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
          stranded: !application,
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
          stranded: false,
        });
      }
    }

    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [people, studentApplications, teacherApplications]);

  const filteredApprovals = useMemo(() => {
    const needle = approvalQuery.trim().toLowerCase();
    return pendingApprovals.filter((approval) => {
      if (approvalKind !== "all" && approval.kind !== approvalKind) return false;
      if (!needle) return true;
      return (
        approval.fullName.toLowerCase().includes(needle) ||
        (approval.recoveryEmail ?? "").toLowerCase().includes(needle) ||
        approval.detail.toLowerCase().includes(needle)
      );
    });
  }, [approvalKind, approvalQuery, pendingApprovals]);

  const decidedApprovals = useMemo<DecidedApproval[]>(() => {
    const students: DecidedApproval[] = studentApplications
      .filter((row) => row.status !== "pending")
      .map((row) => ({
        kind: "student",
        userId: row.user_id,
        fullName: row.full_name,
        status: row.status,
        note: row.reviewer_note,
        decidedAt: row.reviewed_at,
      }));
    const teachers: DecidedApproval[] = teacherApplications
      .filter((row) => row.status !== "pending")
      .map((row) => ({
        kind: "teacher",
        userId: row.user_id,
        fullName: row.full_name,
        status: row.status,
        note: row.reviewer_note,
        decidedAt: row.reviewed_at,
      }));
    return [...students, ...teachers]
      .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""))
      .slice(0, 12);
  }, [studentApplications, teacherApplications]);

  const filteredPeople = useMemo(() => {
    const needle = personQuery.trim().toLowerCase();
    const rows = people.filter((person) => {
      if (personRole !== "all" && person.role !== personRole) return false;
      if (personStatus !== "all" && person.account_status !== personStatus) return false;
      if (
        needle &&
        !person.full_name.toLowerCase().includes(needle) &&
        !(person.recovery_email ?? "").toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });

    if (personSort === "name") return [...rows].sort((a, b) => a.full_name.localeCompare(b.full_name));
    if (personSort === "role") return [...rows].sort((a, b) => a.role.localeCompare(b.role) || a.full_name.localeCompare(b.full_name));
    return rows;
  }, [people, personQuery, personRole, personStatus, personSort]);

  const filteredAudit = useMemo(() => {
    const needle = auditQuery.trim().toLowerCase();
    return audit.filter((row) => {
      if (auditAction !== "all" && row.action !== auditAction) return false;
      if (!needle) return true;
      return (
        (row.actor_name ?? "").toLowerCase().includes(needle) ||
        (row.target_name ?? "").toLowerCase().includes(needle) ||
        row.action.toLowerCase().includes(needle)
      );
    });
  }, [audit, auditAction, auditQuery]);

  const auditActions = useMemo(() => [...new Set(audit.map((row) => row.action))].sort(), [audit]);

  const suspendedAccounts = useMemo(
    () => people.filter((person) => person.account_status === "suspended" || person.account_status === "disabled"),
    [people],
  );

  const strandedTeachers = useMemo(() => pendingApprovals.filter((approval) => approval.stranded), [pendingApprovals]);

  const leaderAccounts = useMemo(
    () => people.filter((person) => person.role === "academic_leader" || person.role === "super_admin"),
    [people],
  );

  /* ---------------------------------------------------------------------- */
  /* Mutations                                                              */
  /* ---------------------------------------------------------------------- */

  const decideApproval = async () => {
    if (!confirming) return;
    const { approval, action } = confirming;
    setBusy(true);
    setBusyId(approval.userId);
    const rpcName = approval.kind === "teacher" ? "set_teacher_approval" : "set_student_approval";
    const { error: rpcError } = await supabase.rpc(rpcName, {
      p_user_id: approval.userId,
      p_approve: action === "approve",
      p_note: decisionNote.trim() || null,
    });
    setBusy(false);
    setBusyId("");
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
    await load("refresh");
  };

  const toggleAccount = async () => {
    if (!toggleTarget) return;
    const person = toggleTarget;
    const nextActive = person.account_status !== "active";
    setBusy(true);
    setBusyId(person.id);
    const { error: rpcError } = await supabase.rpc("set_account_status", {
      p_user_id: person.id,
      p_active: nextActive,
    });
    setBusy(false);
    setBusyId("");
    setToggleTarget(null);
    if (rpcError) {
      fail(rpcError.message);
      return;
    }
    flash(`${person.full_name} is now ${nextActive ? "active" : "disabled"}.`);
    await load("refresh");
  };

  const createStaff = async (event: FormEvent<HTMLFormElement>) => {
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
    await load("refresh");
  };

  const publishAnnouncement = async (event: FormEvent<HTMLFormElement>) => {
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
      grade: noticeAudience === "all_students" ? null : noticeGrade,
      section: noticeAudience === "section" ? noticeSection : null,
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
    await load("refresh");
  };

  const toggleAnnouncement = async (item: Announcement) => {
    setBusy(true);
    setBusyId(item.id);
    const next = !item.is_published;
    const { error: updateError } = await supabase
      .from("announcements")
      .update({ is_published: next, published_at: next ? new Date().toISOString() : null })
      .eq("id", item.id);
    setBusy(false);
    setBusyId("");
    if (updateError) {
      fail(describeQueryError(updateError, "The announcement could not be updated."));
      return;
    }
    flash(next ? "Announcement published." : "Announcement unpublished.");
    await load("refresh");
  };

  const deleteAnnouncement = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    const { error: deleteError } = await supabase.from("announcements").delete().eq("id", deleteTarget.id);
    setBusy(false);
    setDeleteTarget(null);
    if (deleteError) {
      fail(describeQueryError(deleteError, "The announcement could not be deleted."));
      return;
    }
    flash("Announcement deleted.");
    await load("refresh");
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

  /* ---------------------------------------------------------------------- */
  /* Exports                                                                */
  /* ---------------------------------------------------------------------- */

  const exportAccounts = () => {
    downloadCsv("accounts.csv", [
      ["Full name", "Role", "Status", "Recovery email", "Joined"],
      ...filteredPeople.map((person) => [
        person.full_name,
        roleLabel(person.role),
        person.account_status,
        person.recovery_email ?? "",
        formatDate(person.created_at),
      ]),
    ]);
    flash(`${filteredPeople.length} accounts exported.`);
  };

  const exportStudents = () => {
    downloadCsv("student-applications.csv", [
      ["Full name", "Grade", "Section", "Status", "Decision note", "Applied", "Decided"],
      ...studentApplications.map((row) => [
        row.full_name,
        row.grade,
        row.section,
        row.status,
        row.reviewer_note ?? "",
        formatDate(row.created_at),
        formatDate(row.reviewed_at),
      ]),
    ]);
    flash(`${studentApplications.length} student applications exported.`);
  };

  const exportTeachers = () => {
    downloadCsv("teacher-applications.csv", [
      ["Full name", "Recovery email", "Phone", "Subject", "Qualification", "Experience", "Status", "Decision note", "Applied"],
      ...teacherApplications.map((row) => [
        row.full_name,
        row.recovery_email,
        row.phone ?? "",
        row.subject_interest ?? "",
        row.qualification ?? "",
        row.experience_note ?? "",
        row.status,
        row.reviewer_note ?? "",
        formatDate(row.created_at),
      ]),
    ]);
    flash(`${teacherApplications.length} teacher applications exported.`);
  };

  const exportAudit = () => {
    downloadCsv("audit-log.csv", [
      ["When", "Actor", "Action", "Target", "Detail"],
      ...filteredAudit.map((row) => [
        formatDateTime(row.created_at),
        row.actor_name ?? "SQL / bootstrap",
        row.action,
        row.target_name ?? "",
        JSON.stringify(row.detail ?? {}),
      ]),
    ]);
    flash(`${filteredAudit.length} audit events exported.`);
  };

  /* ---------------------------------------------------------------------- */
  /* Render                                                                 */
  /* ---------------------------------------------------------------------- */

  if (loading) {
    return (
      <main className="dashboard-shell">
        <p className="dashboard-loading">Loading the control plane…</p>
      </main>
    );
  }

  const current = tab === "profile" ? { label: "My Profile" } : MENU.find((item) => item.id === tab) ?? MENU[0];
  const pendingCount = pendingApprovals.length;
  const staffRoles: AppRole[] = [...SUPER_ADMIN_CREATABLE_ROLES];
  const studentCount = people.filter((person) => person.role === "student").length;

  return (
    <main className="dashboard-shell portal-dashboard-shell">
      <div className="student-portal-layout teacher-portal-layout">
        <aside className={`student-sidebar teacher-sidebar super-sidebar${drawerOpen ? " is-open" : ""}`}>
          <div className="sidebar-brand">
            <Image src="/images/school-logo.png" alt="Dodola Ifa Boru School" width={52} height={52} />
            <div>
              <strong>Dodola Ifa Boru</strong>
              <span>Super admin</span>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Super admin menu">
            <p className="sidebar-label">School control</p>
            {MENU.map((item) => (
              <button
                className={`sidebar-nav-item${tab === item.id ? " is-active" : ""}`}
                type="button"
                key={item.id}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => select(item.id)}
              >
                <span className="sidebar-icon" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
                {item.id === "approvals" && pendingCount > 0 && <span className="sidebar-count">{pendingCount}</span>}
                {item.id === "accounts" && suspendedAccounts.length > 0 && (
                  <span className="sidebar-count sidebar-count-muted">{suspendedAccounts.length}</span>
                )}
              </button>
            ))}

            <p className="sidebar-label sidebar-label-secondary">My account</p>
            <button
              className={`sidebar-nav-item${tab === "profile" ? " is-active" : ""}`}
              type="button"
              aria-current={tab === "profile" ? "page" : undefined}
              onClick={() => select("profile")}
            >
              <span className="sidebar-icon" aria-hidden="true">◎</span>
              <span>My Profile</span>
            </button>
          </nav>

          <div className="sidebar-bottom">
            <div className="sidebar-help-card">
              <span className="sidebar-help-icon">⛨</span>
              <div>
                <strong>Highest authority</strong>
                <span>Every action here is logged.</span>
              </div>
            </div>
          </div>
        </aside>

        {drawerOpen && (
          <button
            className="sidebar-overlay"
            type="button"
            aria-label="Close super admin menu"
            onClick={() => setDrawerOpen(false)}
          />
        )}

        <div className="student-main-area teacher-main-area">
          <header className="student-topbar">
            <button
              className="mobile-menu-button"
              type="button"
              aria-label="Open super admin menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>
            <div className="topbar-heading">
              <p className="dashboard-eyebrow">Super admin workspace</p>
              <h1>{current.label}</h1>
            </div>
            <div className="topbar-actions">
              <button
                className="dashboard-outline-button compact-button topbar-refresh"
                type="button"
                onClick={() => void refresh()}
                disabled={refreshing}
              >
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
              <ProfileMenu name={name} onProfile={() => select("profile")} onSignOut={signOut} />
            </div>
          </header>

          <div className="dashboard-content-wrap teacher-content-wrap">
            {message && <p className="form-feedback admin-feedback" role="status">{message}</p>}
            {error && <p className="form-feedback admin-feedback is-error" role="alert">{error}</p>}

            {tab === "overview" && (
              <OverviewTab
                name={name}
                role={role}
                overview={overview}
                pendingApprovals={pendingApprovals}
                strandedTeachers={strandedTeachers}
                suspendedAccounts={suspendedAccounts}
                people={people}
                audit={audit}
                announcements={announcements}
                studentApplications={studentApplications}
                teacherApplications={teacherApplications}
                lastLoaded={lastLoaded}
                onNavigate={select}
              />
            )}

            {tab === "approvals" && (
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">Unblock anyone</p>
                  <h2>Accounts that are not approved</h2>
                  <p>
                    Homeroom teachers admit their own students and academic leaders approve teachers. Use this only for
                    someone who is stuck — for example a teacher whose application never arrived, or a student nobody has
                    picked up.
                  </p>
                </section>

                <section className="super-quick-grid">
                  <button className="super-quick-card" type="button" onClick={() => setApprovalKind("student")}>
                    <span>Students waiting</span>
                    <strong>{pendingApprovals.filter((item) => item.kind === "student").length}</strong>
                    <small>Show only student registrations</small>
                  </button>
                  <button className="super-quick-card" type="button" onClick={() => setApprovalKind("teacher")}>
                    <span>Teachers waiting</span>
                    <strong>{pendingApprovals.filter((item) => item.kind === "teacher").length}</strong>
                    <small>Show only teacher applications</small>
                  </button>
                  <button className="super-quick-card" type="button" onClick={() => setApprovalKind("all")}>
                    <span>Stuck without an application</span>
                    <strong>{strandedTeachers.length}</strong>
                    <small>Cannot be approved until they apply</small>
                  </button>
                </section>

                <section className="dashboard-panel">
                  <div className="super-toolbar">
                    <label>
                      <span>Search</span>
                      <input
                        value={approvalQuery}
                        onChange={(event) => setApprovalQuery(event.target.value)}
                        placeholder="Name, email or class"
                      />
                    </label>
                    <label>
                      <span>Kind</span>
                      <select value={approvalKind} onChange={(event) => setApprovalKind(event.target.value as typeof approvalKind)}>
                        <option value="all">Students and teachers</option>
                        <option value="student">Students only</option>
                        <option value="teacher">Teachers only</option>
                      </select>
                    </label>
                    <p className="super-toolbar-count">{filteredApprovals.length} of {pendingCount} waiting</p>
                  </div>

                  <div className="portal-list">
                    {filteredApprovals.map((approval) => (
                      <div className="portal-list-row super-approval-row" key={`${approval.kind}-${approval.userId}`}>
                        <div>
                          <strong>
                            {approval.fullName}
                            <span className={`super-kind-tag super-kind-${approval.kind}`}>{approval.kind}</span>
                          </strong>
                          <span>
                            {approval.detail}
                            {approval.recoveryEmail ? ` · ${approval.recoveryEmail}` : ""}
                            {" · registered "}
                            {formatDate(approval.createdAt)}
                          </span>
                        </div>
                        <div className="request-actions">
                          <button
                            className="dashboard-button compact-button"
                            type="button"
                            disabled={busy || approval.stranded}
                            title={approval.stranded ? "They must submit /teacher_registration first" : undefined}
                            onClick={() => setConfirming({ approval, action: "approve" })}
                          >
                            Approve
                          </button>
                          <button
                            className="dashboard-outline-button danger-button compact-button"
                            type="button"
                            disabled={busy || busyId === approval.userId}
                            onClick={() => setConfirming({ approval, action: "reject" })}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                    {!filteredApprovals.length && (
                      <p className="empty-dashboard-state">
                        {pendingCount ? "No waiting account matches those filters." : "Nobody is waiting for approval."}
                      </p>
                    )}
                  </div>
                </section>

                <section className="dashboard-panel table-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">History</p>
                      <h2>Recently decided</h2>
                    </div>
                    <span className="panel-count">{decidedApprovals.length} shown</span>
                  </div>
                  <div className="portal-list">
                    {decidedApprovals.map((row) => (
                      <div className="portal-list-row" key={`${row.kind}-${row.userId}`}>
                        <div>
                          <strong>
                            {row.fullName}
                            <span className={`super-kind-tag super-kind-${row.kind}`}>{row.kind}</span>
                          </strong>
                          <span>
                            {row.note ? `Note: ${row.note} · ` : ""}
                            decided {formatDateTime(row.decidedAt)}
                          </span>
                        </div>
                        <span className={`status-pill ${statusTone(row.status)}`}>{row.status.replaceAll("_", " ")}</span>
                      </div>
                    ))}
                    {!decidedApprovals.length && <p className="empty-dashboard-state">Nothing has been decided yet.</p>}
                  </div>
                </section>
              </div>
            )}

            {tab === "staff" && (
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">Staff</p>
                  <h2>Create an academic leader account</h2>
                  <p>
                    Only academic leader and super admin accounts can be created here. Teachers register themselves at{" "}
                    <code>/teacher_registration</code> and are approved by an academic leader.
                  </p>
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
                      <small>This becomes their sign-in name, so it cannot be changed later by them.</small>
                    </label>
                    <label>
                      <span>Role</span>
                      <select value={staffRole} onChange={(event) => setStaffRole(event.target.value)}>
                        {staffRoles.map((item) => (
                          <option value={item} key={item}>{ROLE_LABELS[item]}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Recovery email</span>
                      <input
                        type="email"
                        value={staffEmail}
                        onChange={(event) => setStaffEmail(event.target.value)}
                        placeholder="leader@example.com"
                        required
                      />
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
                        <button className="dashboard-button compact-button" type="button" onClick={() => void copyCredentials(createdStaff)}>
                          Copy sign-in details
                        </button>
                        <button className="dashboard-outline-button compact-button" type="button" onClick={() => setCreatedStaff(null)}>
                          Done
                        </button>
                      </div>
                      <p className="super-warning">
                        This password is not stored and cannot be shown again. Send it privately — the leader changes it from
                        the account menu after signing in.
                      </p>
                    </div>
                  )}
                </section>

                <section className="dashboard-panel table-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">Leadership</p>
                      <h2>Current leaders and super admins</h2>
                    </div>
                    <span className="panel-count">{leaderAccounts.length} accounts</span>
                  </div>
                  <div className="portal-list">
                    {leaderAccounts.map((person) => (
                      <div className="portal-list-row" key={person.id}>
                        <div>
                          <strong>
                            {person.full_name}
                            {person.id === myId && <span className="super-self-tag">you</span>}
                            <span className={`super-kind-tag super-kind-${person.role}`}>{roleLabel(person.role)}</span>
                          </strong>
                          <span>
                            {person.recovery_email ?? "no recovery email"} · joined {formatDate(person.created_at)}
                          </span>
                        </div>
                        <span className={`status-pill ${statusTone(person.account_status)}`}>{person.account_status}</span>
                      </div>
                    ))}
                    {!leaderAccounts.length && <p className="empty-dashboard-state">No leader accounts yet.</p>}
                  </div>
                </section>
              </div>
            )}

            {tab === "accounts" && (
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">Accounts</p>
                  <h2>Every account in the portal</h2>
                  <p>
                    Search and filter the whole school, then enable or disable an account. Roles are locked here — an
                    academic leader owns teaching accounts.
                  </p>
                </section>

                <section className="dashboard-panel">
                  <div className="super-toolbar">
                    <label>
                      <span>Search</span>
                      <input
                        value={personQuery}
                        onChange={(event) => setPersonQuery(event.target.value)}
                        placeholder="Name or recovery email"
                      />
                    </label>
                    <label>
                      <span>Role</span>
                      <select value={personRole} onChange={(event) => setPersonRole(event.target.value as AppRole | "all")}>
                        {ROLE_FILTERS.map((item) => (
                          <option value={item} key={item}>{item === "all" ? "All roles" : ROLE_LABELS[item]}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Status</span>
                      <select value={personStatus} onChange={(event) => setPersonStatus(event.target.value as StatusFilter)}>
                        {STATUS_FILTERS.map((item) => (
                          <option value={item} key={item}>{item === "all" ? "All statuses" : item}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Sort</span>
                      <select value={personSort} onChange={(event) => setPersonSort(event.target.value as typeof personSort)}>
                        <option value="newest">Newest first</option>
                        <option value="name">Name A–Z</option>
                        <option value="role">Role</option>
                      </select>
                    </label>
                    <button className="dashboard-outline-button compact-button" type="button" onClick={exportAccounts}>
                      Export CSV
                    </button>
                    <p className="super-toolbar-count">{filteredPeople.length} of {people.length}</p>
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
                            <span>
                              {person.recovery_email ?? "no recovery email"} · joined {formatDate(person.created_at)}
                            </span>
                          </div>
                          <div className="request-actions">
                            <span className={`status-pill ${statusTone(person.account_status)}`}>{person.account_status}</span>
                            {!isSelf && (
                              <button
                                className={`dashboard-outline-button compact-button${person.account_status === "active" ? " danger-button" : ""}`}
                                type="button"
                                disabled={busy || busyId === person.id}
                                onClick={() => setToggleTarget(person)}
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
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">School notices</p>
                  <h2>Publish an announcement</h2>
                  <p>Published notices reach students the moment they open their portal. You choose who sees each one.</p>
                </section>

                <section className="dashboard-panel portal-form">
                  <form onSubmit={publishAnnouncement} className="super-form">
                    <label>
                      <span>Title</span>
                      <input
                        value={noticeTitle}
                        onChange={(event) => setNoticeTitle(event.target.value)}
                        placeholder="e.g. Mid-term exam timetable"
                        required
                      />
                    </label>
                    <label>
                      <span>Message</span>
                      <textarea
                        value={noticeMessage}
                        onChange={(event) => setNoticeMessage(event.target.value)}
                        rows={4}
                        placeholder="Write the notice students should see."
                        required
                      />
                    </label>

                    <div className="super-form-row">
                      <label>
                        <span>Audience</span>
                        <select
                          value={noticeAudience}
                          onChange={(event) => setNoticeAudience(event.target.value as typeof noticeAudience)}
                        >
                          <option value="all_students">All students</option>
                          <option value="grade">One grade</option>
                          <option value="section">One class</option>
                        </select>
                      </label>
                      {noticeAudience !== "all_students" && (
                        <label>
                          <span>Grade</span>
                          <select value={noticeGrade} onChange={(event) => setNoticeGrade(Number(event.target.value))}>
                            {GRADES.map((grade) => (
                              <option value={grade} key={grade}>Grade {grade}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {noticeAudience === "section" && (
                        <label>
                          <span>Section</span>
                          <select value={noticeSection} onChange={(event) => setNoticeSection(event.target.value)}>
                            {SECTIONS.map((section) => (
                              <option value={section} key={section}>Section {section}</option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>

                    <label className="super-checkbox">
                      <input
                        type="checkbox"
                        checked={noticePublish}
                        onChange={(event) => setNoticePublish(event.target.checked)}
                      />
                      <span>Publish immediately</span>
                    </label>

                    <button className="dashboard-button" type="submit" disabled={busy}>
                      {busy ? "Saving…" : noticePublish ? "Publish announcement" : "Save draft"}
                    </button>
                  </form>
                </section>

                <section className="dashboard-panel table-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">Already written</p>
                      <h2>Existing announcements</h2>
                    </div>
                    <span className="panel-count">{announcements.length} notices</span>
                  </div>
                  <div className="portal-list">
                    {announcements.map((item) => (
                      <div className="portal-list-row super-announcement-row" key={item.id}>
                        <div>
                          <strong>{item.title}</strong>
                          <span>
                            {audienceLabel(item)} · {item.message.length > 120 ? `${item.message.slice(0, 120)}…` : item.message}
                          </span>
                        </div>
                        <div className="request-actions">
                          <span className={`status-pill ${item.is_published ? "status-present" : "status-pending"}`}>
                            {item.is_published ? "published" : "draft"}
                          </span>
                          <button
                            className="dashboard-outline-button compact-button"
                            type="button"
                            disabled={busy || busyId === item.id}
                            onClick={() => void toggleAnnouncement(item)}
                          >
                            {item.is_published ? "Unpublish" : "Publish"}
                          </button>
                          <button
                            className="dashboard-outline-button danger-button compact-button"
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(item)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                    {!announcements.length && <p className="empty-dashboard-state">No announcements yet.</p>}
                  </div>
                </section>
              </div>
            )}

            {tab === "audit" && (
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">Accountability</p>
                  <h2>Every privileged action</h2>
                  <p>
                    Approvals, admissions, staff creation and account state changes are recorded with who did it and when.
                    Open a row to see the detail the database stored.
                  </p>
                </section>

                <section className="dashboard-panel">
                  <div className="super-toolbar">
                    <label>
                      <span>Search</span>
                      <input
                        value={auditQuery}
                        onChange={(event) => setAuditQuery(event.target.value)}
                        placeholder="Actor, target or action"
                      />
                    </label>
                    <label>
                      <span>Action</span>
                      <select value={auditAction} onChange={(event) => setAuditAction(event.target.value)}>
                        <option value="all">All actions</option>
                        {auditActions.map((action) => (
                          <option value={action} key={action}>{action.replaceAll("_", " ")}</option>
                        ))}
                      </select>
                    </label>
                    <button className="dashboard-outline-button compact-button" type="button" onClick={exportAudit}>
                      Export CSV
                    </button>
                    <p className="super-toolbar-count">{filteredAudit.length} of {audit.length} events</p>
                  </div>

                  <div className="portal-list">
                    {filteredAudit.map((row) => (
                      <button
                        className="portal-list-row super-audit-row"
                        type="button"
                        key={row.id}
                        aria-expanded={expandedAudit === row.id}
                        onClick={() => setExpandedAudit((current) => (current === row.id ? null : row.id))}
                      >
                        <div>
                          <strong>
                            {row.action.replaceAll("_", " ")}
                            <span className="super-audit-target">{row.target_name ?? "unknown"}</span>
                          </strong>
                          <span>by {row.actor_name ?? "SQL / bootstrap"} · {formatDateTime(row.created_at)}</span>
                          {expandedAudit === row.id && (
                            <pre className="super-audit-detail">{JSON.stringify(row.detail ?? {}, null, 2)}</pre>
                          )}
                        </div>
                        <span className="status-pill status-present">{row.action.split("_")[0]}</span>
                      </button>
                    ))}
                    {!filteredAudit.length && (
                      <p className="empty-dashboard-state">
                        {audit.length ? "No event matches those filters." : "Nothing has been recorded yet."}
                      </p>
                    )}
                  </div>
                </section>
              </div>
            )}

            {tab === "exports" && (
              <div className="super-stack">
                <section className="dashboard-panel admin-section-intro">
                  <p className="dashboard-eyebrow">The school record</p>
                  <h2>Download what the portal holds</h2>
                  <p>
                    Every export is built from the records you can already see, opens in a spreadsheet, and keeps the
                    decision notes so nothing is lost on the way out.
                  </p>
                </section>

                <section className="super-export-grid">
                  <ExportCard
                    title="All accounts"
                    detail={`${filteredPeople.length} rows, honouring the filters on the All accounts tab`}
                    action="Download accounts.csv"
                    onClick={exportAccounts}
                  />
                  <ExportCard
                    title="Student applications"
                    detail={`${studentApplications.length} registrations with class and decision note`}
                    action="Download students.csv"
                    onClick={exportStudents}
                  />
                  <ExportCard
                    title="Teacher applications"
                    detail={`${teacherApplications.length} applications with qualification and subject`}
                    action="Download teachers.csv"
                    onClick={exportTeachers}
                  />
                  <ExportCard
                    title="Audit log"
                    detail={`${filteredAudit.length} events with actor, action and detail`}
                    action="Download audit-log.csv"
                    onClick={exportAudit}
                  />
                </section>

                <section className="dashboard-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">Coverage</p>
                      <h2>What those files contain</h2>
                    </div>
                    <span className="panel-count">{lastLoaded ? `loaded ${lastLoaded}` : "live"}</span>
                  </div>
                  <div className="super-metric-grid">
                    <Metric label="Accounts" value={overview.total_accounts} />
                    <Metric label="Students" value={overview.students} />
                    <Metric label="Teachers" value={overview.teachers} />
                    <Metric label="Academic leaders" value={overview.academic_leaders} />
                    <Metric label="Student applications" value={studentApplications.length} />
                    <Metric label="Teacher applications" value={teacherApplications.length} />
                    <Metric label="Announcements" value={announcements.length} />
                    <Metric label="Audit events loaded" value={audit.length} />
                  </div>
                </section>
              </div>
            )}

            {tab === "profile" && (
              <div className="super-stack">
                <section className="dashboard-panel profile-summary-card">
                  <span className="dashboard-avatar">{name.charAt(0).toUpperCase()}</span>
                  <h2>{name}</h2>
                  <p>{roleLabel(role)} · Dodola Ifa Boru Special Boarding School</p>
                  <p>{myProfile?.recovery_email ?? "No recovery email on file"}</p>
                </section>

                <section className="dashboard-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">Your remit</p>
                      <h2>What this account controls</h2>
                    </div>
                  </div>
                  <div className="super-metric-grid">
                    <Metric label="Accounts you can enable or disable" value={Math.max(people.length - 1, 0)} />
                    <Metric label="Students" value={studentCount} />
                    <Metric label="Teachers" value={overview.teachers} />
                    <Metric label="Leaders and super admins" value={leaderAccounts.length} />
                    <Metric label="Waiting for approval" value={pendingCount} />
                    <Metric label="Disabled accounts" value={suspendedAccounts.length} />
                  </div>
                  <p className="super-warning">
                    Roles are not editable here by design. Sign-in details, password changes and the theme switcher live in
                    the account menu at the top right.
                  </p>
                </section>

                <section className="dashboard-panel table-panel">
                  <div className="panel-heading-row">
                    <div>
                      <p className="dashboard-eyebrow">Recent activity</p>
                      <h2>Your last recorded actions</h2>
                    </div>
                    <button className="dashboard-outline-button compact-button" type="button" onClick={() => select("audit")}>
                      Open audit log
                    </button>
                  </div>
                  <div className="portal-list">
                    {audit.filter((row) => row.actor_name === name).slice(0, 8).map((row) => (
                      <div className="portal-list-row" key={row.id}>
                        <div>
                          <strong>{row.action.replaceAll("_", " ")} · {row.target_name ?? "unknown"}</strong>
                          <span>{formatDateTime(row.created_at)}</span>
                        </div>
                        <span className="status-pill status-present">{row.action.split("_")[0]}</span>
                      </div>
                    ))}
                    {!audit.some((row) => row.actor_name === name) && (
                      <p className="empty-dashboard-state">You have not taken a logged action yet.</p>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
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
        onCancel={() => {
          setConfirming(null);
          setDecisionNote("");
        }}
        onConfirm={() => void decideApproval()}
      >
        <label className="super-dialog-field">
          <span>{confirming?.action === "approve" ? "Note (optional)" : "Reason (optional)"}</span>
          <input
            value={decisionNote}
            onChange={(event) => setDecisionNote(event.target.value)}
            placeholder="Recorded in the audit log"
          />
        </label>
      </PortalDialog>

      <PortalDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.account_status === "active" ? `Disable ${toggleTarget?.full_name ?? "this account"}?` : `Enable ${toggleTarget?.full_name ?? "this account"}?`}
        description={
          toggleTarget?.account_status === "active"
            ? "They will not be able to sign in until you enable the account again. Their records are untouched."
            : "This lets the account sign in again with the same name and password."
        }
        confirmLabel={toggleTarget?.account_status === "active" ? "Disable account" : "Enable account"}
        tone={toggleTarget?.account_status === "active" ? "danger" : "default"}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => void toggleAccount()}
      />

      <PortalDialog
        open={Boolean(deleteTarget)}
        title={`Delete “${deleteTarget?.title ?? "announcement"}”?`}
        description="This removes the notice for every student. Unpublishing keeps it on record instead."
        confirmLabel="Delete announcement"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void deleteAnnouncement()}
      />
    </main>
  );
}

/* -------------------------------------------------------------------------- */
/* Overview                                                                   */
/* -------------------------------------------------------------------------- */

function OverviewTab({
  name,
  role,
  overview,
  pendingApprovals,
  strandedTeachers,
  suspendedAccounts,
  people,
  audit,
  announcements,
  studentApplications,
  teacherApplications,
  lastLoaded,
  onNavigate,
}: {
  name: string;
  role: AppRole;
  overview: Overview;
  pendingApprovals: PendingApproval[];
  strandedTeachers: PendingApproval[];
  suspendedAccounts: Person[];
  people: Person[];
  audit: AuditRow[];
  announcements: Announcement[];
  studentApplications: StudentApplication[];
  teacherApplications: TeacherApplication[];
  lastLoaded: string;
  onNavigate: (tab: Tab) => void;
}) {
  const published = announcements.filter((item) => item.is_published).length;
  const approvedStudents = studentApplications.filter((row) => row.status === "approved").length;
  const approvedTeachers = teacherApplications.filter((row) => row.status === "approved").length;

  return (
    <div className="super-stack">
      <section className="super-hero">
        <div>
          <p className="dashboard-eyebrow">{roleLabel(role)} · {lastLoaded ? `updated ${lastLoaded}` : "live"}</p>
          <h2>Welcome, {name.split(" ")[0]}</h2>
          <p>
            Create academic leader accounts, unblock anyone who is stuck, publish school notices and see exactly what the
            portal holds. Every action here is recorded.
          </p>
        </div>
        <div className="super-hero-actions">
          {pendingApprovals.length > 0 && (
            <button className="dashboard-button" type="button" onClick={() => onNavigate("approvals")}>
              {pendingApprovals.length} waiting
            </button>
          )}
          <button className="dashboard-outline-button hero-outline-button" type="button" onClick={() => onNavigate("exports")}>
            Download data
          </button>
        </div>
      </section>

      <section className="dashboard-card-grid" aria-label="School summary">
        <button className="dashboard-stat-card dashboard-stat-card-accent admin-stat-button" type="button" onClick={() => onNavigate("accounts")}>
          <span className="stat-icon">☰</span>
          <span className="stat-label">Total accounts</span>
          <strong>{overview.total_accounts ?? "—"}</strong>
          <span>{overview.active ?? 0} active · {people.length} loaded</span>
        </button>
        <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("approvals")}>
          <span className="stat-icon stat-icon-light">✓</span>
          <span className="stat-label">Waiting for approval</span>
          <strong>{pendingApprovals.length}</strong>
          <span>{overview.pending_teachers ?? 0} teachers · {overview.pending_students ?? 0} students</span>
        </button>
        <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("accounts")}>
          <span className="stat-icon stat-icon-light">◎</span>
          <span className="stat-label">Students</span>
          <strong>{overview.students ?? "—"}</strong>
          <span>{overview.enrollments ?? 0} enrolled · {approvedStudents} admitted</span>
        </button>
        <button className="dashboard-stat-card admin-stat-button" type="button" onClick={() => onNavigate("staff")}>
          <span className="stat-icon stat-icon-light">▦</span>
          <span className="stat-label">Teaching staff</span>
          <strong>{overview.teachers ?? "—"}</strong>
          <span>{overview.homerooms ?? 0} homerooms · {approvedTeachers} approved</span>
        </button>
      </section>

      <section className="dashboard-panel">
        <p className="dashboard-eyebrow">Needs attention</p>
        <h2>Keep the portal moving</h2>
        <div className="super-quick-grid">
          <button className="super-quick-card" type="button" onClick={() => onNavigate("approvals")}>
            <span>Waiting for a decision</span>
            <strong>{pendingApprovals.length}</strong>
            <small>Students and teachers who cannot sign in yet</small>
          </button>
          <button className="super-quick-card" type="button" onClick={() => onNavigate("approvals")}>
            <span>Stuck without an application</span>
            <strong>{strandedTeachers.length}</strong>
            <small>Teachers who never finished registration</small>
          </button>
          <button className="super-quick-card" type="button" onClick={() => onNavigate("accounts")}>
            <span>Disabled accounts</span>
            <strong>{suspendedAccounts.length}</strong>
            <small>Review whether they should come back</small>
          </button>
          <button className="super-quick-card" type="button" onClick={() => onNavigate("announcements")}>
            <span>Published notices</span>
            <strong>{published}</strong>
            <small>{announcements.length - published} saved as drafts</small>
          </button>
        </div>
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
          Role changes are not available here by design. Students and teachers are created by their own registration pages,
          and only an academic leader assigns teaching work.
        </p>
      </section>

      <section className="dashboard-panel">
        <div className="panel-heading-row">
          <div>
            <p className="dashboard-eyebrow">Everything the portal holds</p>
            <h2>School data</h2>
          </div>
          <button className="dashboard-outline-button compact-button" type="button" onClick={() => onNavigate("exports")}>
            Export
          </button>
        </div>
        <div className="super-metric-grid">
          <Metric label="Academic leaders" value={overview.academic_leaders} />
          <Metric label="Super admins" value={overview.super_admins} />
          <Metric label="Suspended / disabled" value={overview.suspended} />
          <Metric label="Student applications" value={overview.pending_applications} />
          <Metric label="Teacher applications" value={overview.pending_teacher_applications} />
          <Metric label="Approved applications" value={overview.approved_applications} />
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

      <section className="dashboard-panel table-panel">
        <div className="panel-heading-row">
          <div>
            <p className="dashboard-eyebrow">Last five events</p>
            <h2>Recent activity</h2>
          </div>
          <button className="dashboard-outline-button compact-button" type="button" onClick={() => onNavigate("audit")}>
            Open audit log
          </button>
        </div>
        <div className="portal-list">
          {audit.slice(0, 5).map((row) => (
            <div className="portal-list-row" key={row.id}>
              <div>
                <strong>{row.action.replaceAll("_", " ")} · {row.target_name ?? "unknown"}</strong>
                <span>by {row.actor_name ?? "SQL / bootstrap"} · {formatDateTime(row.created_at)}</span>
              </div>
              <span className="status-pill status-present">{row.action.split("_")[0]}</span>
            </div>
          ))}
          {!audit.length && <p className="empty-dashboard-state">Nothing has been recorded yet.</p>}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Presentational pieces                                                      */
/* -------------------------------------------------------------------------- */

function ExportCard({ title, detail, action, onClick }: { title: string; detail: string; action: string; onClick: () => void }) {
  return (
    <article className="super-export-card">
      <div>
        <h3>{title}</h3>
        <p>{detail}</p>
      </div>
      <button className="dashboard-outline-button compact-button" type="button" onClick={onClick}>
        {action}
      </button>
    </article>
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
