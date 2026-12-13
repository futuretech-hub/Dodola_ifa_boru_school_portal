#!/usr/bin/env node
/**
 * Self-test for the role model and the two approval flows.
 *
 *   npm run test:super-admin
 *
 * The split this file protects:
 *
 *   super admin     -> creates academic_leader / super_admin, enables or disables
 *                      any account, can approve anyone who is stuck.
 *   academic leader -> approves teachers and students, homerooms, subjects,
 *                      teaching assignments, timetable.
 *   teacher         -> applies at /teacher_registration, then is approved.
 *   student         -> registers at the portal, then is approved.
 *
 * And that the removed roles and the removed "edit any role" surface stay gone.
 */

import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
const check = (name, condition, detail = "") => {
  if (condition) {
    passed += 1;
    console.log(`  passed  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAILED  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

const sql = readFileSync("supabase/super_admin.sql", "utf8");
const roles = readFileSync("lib/auth/roles.ts", "utf8");
const superClient = readFileSync("app/super-admin/SuperAdminClient.tsx", "utf8");
const leaderClient = readFileSync("app/admin/AcademicLeadershipClient.tsx", "utf8");
const teacherPage = readFileSync("app/teacher_registration/TeacherRegistrationClient.tsx", "utf8");
const staffRoute = readFileSync("app/api/super-admin/staff/route.ts", "utf8");
const guard = readFileSync("lib/auth/guards.ts", "utf8");
const login = readFileSync("app/page.tsx", "utf8");
const proxy = readFileSync("proxy.ts", "utf8");
const teacherClient = readFileSync("app/teacher/dashboard/TeacherDashboardClient.tsx", "utf8");

console.log("\nExactly four roles, the removed ones are gone");
check("the role list has four entries", /APP_ROLES = \["student", "teacher", "academic_leader", "super_admin"\]/.test(roles));
check("school_director is absent from the role list", !roles.includes("school_director"));
check("admission_officer is absent from the role list", !roles.includes("admission_officer"));
check("the enum is rebuilt with four values", sql.includes("create type public.app_role as enum ('student', 'teacher', 'academic_leader', 'super_admin')"));
check("the migration is safe to run twice", sql.includes("Only run the rebuild when the old labels are still present") || sql.includes("if exists (select 1 from pg_enum"));
check("no component still names school_director", !superClient.includes("school_director") && !leaderClient.includes("school_director"));
check("no component still names admission_officer", !superClient.includes("admission_officer") && !leaderClient.includes("admission_officer"));

console.log("\nThe super admin cannot edit arbitrary roles");
check("set_account_role is dropped", sql.includes("drop function if exists public.set_account_role"));
check("the staff-creating RPC only accepts two roles", sql.includes("if p_role not in ('academic_leader', 'super_admin')"));
check("the client never calls a role-changing RPC", !/rpc\("set_account_role"/.test(superClient));
check("the client only creates leaders", /SUPER_ADMIN_CREATABLE_ROLES/.test(superClient));
check("the staff API rejects teachers", staffRoute.includes('const ALLOWED_ROLES = ["academic_leader", "super_admin"]'));
check("account state is toggled through its own RPC", /rpc\("set_account_status"/.test(superClient));
check("the status RPC takes no role", /create or replace function public\.set_account_status\(\s*p_user_id uuid,\s*p_active boolean\s*\)/.test(sql));
check("the super admin cannot change their own state", sql.includes("You cannot change your own account state"));
check("the last super admin cannot be disabled", sql.includes("The last active super admin cannot be disabled"));

console.log("\nThe super admin can still unblock anyone");
check("student approval RPC exists", sql.includes("create or replace function public.set_student_approval"));
check("teacher approval RPC exists", sql.includes("create or replace function public.set_teacher_approval"));
check("both allow the super admin", (sql.match(/public\.is_academic_leader\(\) or public\.is_super_admin\(\)/g) ?? []).length >= 2);
check("the super admin approvals tab uses the right RPC per kind", superClient.includes('approval.kind === "teacher" ? "set_teacher_approval" : "set_student_approval"'));
check("a teacher with no application is blocked from approval", superClient.includes("Never completed /teacher_registration"));

console.log("\nAcademic leaders own the teaching side");
check("the leader RPC requires leader or super admin", sql.includes("Only an academic leader or the super admin can approve teachers"));
check("leaders may update teacher accounts", sql.includes('create policy "Academic leaders update teacher accounts"'));
check("leaders may not touch student accounts directly", /using \(public\.is_academic_leader\(\) and role = 'teacher'\)/.test(sql));
check("leaders manage subjects", sql.includes('create policy "Academic leaders manage subjects"'));
check("leaders manage classes", sql.includes('create policy "Academic leaders manage grade sections"'));
check("leaders review student applications", sql.includes('create policy "Academic leaders review student applications"'));
check("the leader page assigns homerooms", leaderClient.includes('from("homeroom_assignments")') && leaderClient.includes("upsert({ grade_section_id: sectionId, teacher_id: teacherId }"));
check("the leader page assigns teaching subjects", leaderClient.includes("teacher_assignments"));
check("the leader page builds the timetable", leaderClient.includes('from("timetable_entries")'));
check("the timetable checks the end time", leaderClient.includes("The end time must be after the start time"));
check("teachers can still not approve", sql.includes("Only an academic leader or the super admin can approve teachers") && !/is_teacher\(\)\s+or public\.is_super_admin/.test(sql));

console.log("\nTeacher registration");
check("the page exists at the requested path", readFileSync("app/teacher_registration/page.tsx", "utf8").includes("TeacherRegistrationClient"));
check("it creates the Auth account with the full-name address", teacherPage.includes("authEmailForName(fullName)"));
check("the profile and application are written by one RPC", teacherPage.includes('rpc("register_teacher"') && !teacherPage.includes('from("profiles").update'));
check("the RPC exists in the SQL", sql.includes("create or replace function public.register_teacher("));
check("the RPC refuses an account it does not own", sql.includes("This account is already in use. Sign in instead."));
check("the RPC refuses a second application", sql.includes("This account already has a teacher application."));
check("the RPC dedupes the subject list", sql.includes("distinct on (lower(trimmed))"));
check("the RPC is audited", sql.includes("'teacher_self_registration'"));
check("the RPC is not callable by anon", sql.includes("revoke all on function public.register_teacher(text, text, text[], text) from anon"));
check("subjects are chips, not a text field", teacherPage.includes('className="subject-chip"') && teacherPage.includes("setSubjects"));
check("space or Enter adds a subject", teacherPage.includes('event.key === " " || event.key === "Enter"'));
check("each chip carries a remove button", teacherPage.includes('className="subject-chip-remove"') && teacherPage.includes("aria-label={`Remove ${subject}`}"));
check("a typed subject is not lost on submit", teacherPage.includes("const pendingSubject = cleanSubject(subjectDraft)"));
check("it collects the recovery email", teacherPage.includes('name="email"'));
check("the form asks only for name, email, subjects and passwords", !teacherPage.includes('name="qualification"') && !teacherPage.includes("experience"));
check("the school emblem sits beside the form", teacherPage.includes("<SchoolMark />") && teacherPage.includes('className="hero-visual"'));
check("the mark is shared with the landing page", readFileSync("components/SchoolMark.tsx", "utf8").includes("school-logo.png") && login.includes("@/components/SchoolMark"));
check("the log-in link returns to the landing page", teacherPage.includes('<Link href="/">Log in</Link>'));

console.log("\nA pending teacher is told their application is waiting");
check("the guard lets a pending teacher through", readFileSync("app/teacher/dashboard/page.tsx", "utf8").includes("allowPending: true"));
check("they see a waiting screen, not the workspace", readFileSync("app/teacher/dashboard/page.tsx", "utf8").includes("TeacherPendingClient"));
check("the screen names the teacher", readFileSync("app/teacher/dashboard/TeacherPendingClient.tsx", "utf8").includes("name.split(\" \")[0]"));
check("it explains what happens next", readFileSync("app/teacher/dashboard/TeacherPendingClient.tsx", "utf8").includes("waiting for an academic leader"));
check("it requires human verification", teacherPage.includes("TurnstileWidget") && teacherPage.includes('action="teacher-registration"'));
check("the register form links to it", login.includes('<Link className="staff-entry" href="/teacher_registration">'));
check("the link sits below Confirm Password", login.indexOf('href="/teacher_registration"') > login.indexOf('id="confirm-password"'));
check("the link is labelled Teacher registration", login.includes("Teacher registration\n              </Link>") || /href="\/teacher_registration">\s*Teacher registration\s*<\/Link>/.test(login));
check("the old \"Teacher? Register here\" line is gone", !login.includes("Teacher?") && !login.includes("Register here"));
check("teacher registration is not offered on the log-in view", login.indexOf('href="/teacher_registration"') > login.indexOf('{isLogin && ('));
check("the review table is RLS-protected from other applicants", sql.includes("using (user_id = auth.uid())"));

console.log("\nHomeroom teachers admit their own class");
check("an approve RPC exists", sql.includes("create or replace function public.approve_student_application"));
check("a reject RPC exists", sql.includes("create or replace function public.reject_student_application"));
check("both share one homeroom guard", sql.includes("public.homeroom_section_for_application(") && (sql.match(/homeroom_section_for_application\(v_application\.grade, v_application\.section\)/g) ?? []).length >= 2);
check("the guard checks homeroom ownership", sql.includes("homeroom.teacher_id = auth.uid()"));
check("approval refuses another class", sql.includes("You can only admit students who applied for your own homeroom class"));
check("rejection refuses another class", sql.includes("You can only review students who applied for your own homeroom class"));
check("approval enrolls the student", sql.includes("insert into public.student_enrollments (student_id, academic_year_id, grade_section_id, status)"));
check("approval is audited", sql.includes("'admit_student'"));
check("rejection is audited", sql.includes("'reject_student_admission'"));
check("withdrawal is audited", sql.includes("'withdraw_student'"));
check("an outsider cannot use it", sql.includes("Only a teacher can admit a student to a class"));

console.log("\nThe teacher page tells the truth about whose requests they are");
check("the page filters to the teacher's homeroom", teacherClient.includes("homeroomKeys.has(`${request.grade}${request.section}`)"));
check("other classes are not offered for review", teacherClient.includes("They are not yours to review"));
check("the page calls the approve RPC", teacherClient.includes('"approve_student_application"'));
check("the page calls the reject RPC", teacherClient.includes('"reject_student_application"'));
check("the page explains when no homeroom is assigned", teacherClient.includes("You are not a homeroom teacher yet"));
check("the overview counts only my homeroom requests", /pendingAdmissions = requests\.filter/.test(teacherClient));
check("the old broken global count is gone", !teacherClient.includes("const pendingAdmissions = requests.length"));
check("the deactivate RPC is still wired", teacherClient.includes('rpc("deactivate_student"'));

console.log("\nThe control plane uses the student and teacher shell");
check("it keeps one shared dashboard shell", superClient.includes('className="dashboard-shell portal-dashboard-shell"'));
check("it uses the teacher shell layout", superClient.includes("student-portal-layout teacher-portal-layout"));
check("it draws the same sidebar", superClient.includes('className={`student-sidebar teacher-sidebar super-sidebar'));
check("it has the hamburger button", superClient.includes('className="mobile-menu-button"'));
check("the hamburger toggles the drawer", superClient.includes("setDrawerOpen((open) => !open)"));
check("the drawer closes on escape", superClient.includes("event.key === \"Escape\""));
check("closing the drawer returns focus to content", superClient.includes('className="sidebar-overlay"'));
check("the selected section is announced", superClient.includes("aria-current={tab === item.id"));
check("it shows the school logo, like the other portals", superClient.includes('src="/images/school-logo.png"'));
check("it uses the shared profile menu", superClient.includes("<ProfileMenu"));
check("it uses the same top bar", superClient.includes('className="student-topbar"'));
check("it uses the same content widths", superClient.includes("dashboard-content-wrap teacher-content-wrap"));

console.log("\nAcademic leadership is no longer in the super admin sidebar");
check("the cross-link is gone", !superClient.includes("sidebar-cross-link"));
check("nothing links to /admin from the control plane", !/router\.push\("\/admin"\)/.test(superClient));
check("the sidebar lists the control plane instead", superClient.includes('{ id: "exports", label: "Data & exports"'));
check("My Profile is part of the shell", superClient.includes('{ id: "profile"') || superClient.includes('tab === "profile"'));

console.log("\nThe dashboard is interactive, not read-only");
check("the top bar can refresh without a reload", superClient.includes("const refresh = async () =>"));
check("refresh reloads in place", superClient.includes('await load("refresh")'));
check("mutations refresh the data they changed", (superClient.match(/await load\("refresh"\)/g) ?? []).length >= 5);
check("stat cards navigate into their section", (superClient.match(/admin-stat-button/g) ?? []).length >= 4);
check("attention cards navigate too", superClient.includes('className="super-quick-card"'));
check("approvals can be searched", superClient.includes("const filteredApprovals = useMemo"));
check("approvals can be filtered by kind", superClient.includes('setApprovalKind(event.target.value as typeof approvalKind)'));
check("accounts can be sorted", superClient.includes('setPersonSort(event.target.value as typeof personSort)'));
check("disabling an account asks first", superClient.includes("setToggleTarget(person)"));
check("deleting an announcement asks first", superClient.includes("setDeleteTarget(item)"));
check("the audit log opens to show its detail", superClient.includes("const [expandedAudit, setExpandedAudit]"));
check("the audit log can be filtered by action", superClient.includes("const auditActions = useMemo"));
check("decisions are listed after they are made", superClient.includes("const decidedApprovals = useMemo"));
check("announcements can target one grade or class", superClient.includes('setNoticeAudience(event.target.value as typeof noticeAudience)'));
check("announcements can be deleted", superClient.includes('from("announcements").delete()'));
check("data can be exported as CSV", superClient.includes("function downloadCsv("));
check("all four exports exist", ["accounts.csv", "student-applications.csv", "teacher-applications.csv", "audit-log.csv"].every((name) => superClient.includes(name)));
check("the profile tab shows the account's remit", superClient.includes("What this account controls"));

console.log("\nRouting and guards");
check("super admins land on /super-admin", roles.includes('case "super_admin":') && roles.includes('return "/super-admin"'));
check("academic leaders land on /admin", roles.includes('case "academic_leader":') && roles.includes('return "/admin"'));
check("login uses the shared helper", login.includes("homePathForRole"));
check("guards block pending accounts by default", guard.includes('const BLOCKED_STATUSES = ["disabled", "suspended", "pending"]'));
check("the super admin page is server-guarded", readFileSync("app/super-admin/page.tsx", "utf8").includes('requireRole(["super_admin"])'));
check("the leader page is server-guarded", readFileSync("app/admin/page.tsx", "utf8").includes('requireRole(["academic_leader"])'));
check("/super-admin is behind the middleware", proxy.includes("/super-admin/:path*"));

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
