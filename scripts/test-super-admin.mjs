#!/usr/bin/env node
/**
 * Self-test for the super admin control plane.
 *
 *   npm run test:super-admin
 *
 * The control plane is the most privileged surface in the portal, so these checks
 * are mostly about what it must NOT allow:
 *
 *  - no privileged table access; every mutation goes through a SECURITY DEFINER
 *    function that re-checks the caller;
 *  - role/status changes from the browser cannot touch the caller's own row;
 *  - the last active super admin can never be demoted, disabled or deleted;
 *  - staff passwords are generated on the server and never sent to Auth by the
 *    browser;
 *  - every privileged action writes an audit row.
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
const api = readFileSync("app/api/super-admin/staff/route.ts", "utf8");
const client = readFileSync("app/super-admin/SuperAdminClient.tsx", "utf8");
const page = readFileSync("app/super-admin/page.tsx", "utf8");
const guard = readFileSync("lib/auth/guards.ts", "utf8");
const proxy = readFileSync("proxy.ts", "utf8");
const login = readFileSync("app/page.tsx", "utf8");

console.log("\nOnly a super admin gets in");
check("the page is server-guarded", /requireRole\(\["super_admin"\]\)/.test(page));
check("guards reject disabled and suspended accounts", guard.includes('account_status === "disabled"') && guard.includes('account_status === "suspended"'));
check("the middleware protects /super-admin", proxy.includes('"/super-admin/:path*"'));
check("login sends a super admin to /super-admin", login.includes('"/super-admin"'));

console.log("\nNo privileged writes from the browser");
check("no client-side profile writes", !/\.from\("profiles"\)\.update/.test(client));
check("no client-side student_profiles writes", !client.includes('from("student_applications").update'));
check("role changes go through the RPC", client.includes('supabase.rpc("set_account_role"'));
check("approvals go through the RPC", client.includes('supabase.rpc("set_account_approval"'));
check("overview totals come from the RPC", client.includes('supabase.rpc("super_admin_overview"'));

for (const fn of ["is_super_admin", "is_school_leadership"]) {
  check(`${fn} is security definer`, new RegExp(`function public\\.${fn}\\(\\)[\\s\\S]{0,200}security definer`).test(sql));
}
for (const fn of ["set_account_approval", "set_account_role", "super_admin_overview"]) {
  check(`${fn} is security definer`, new RegExp(`function public\\.${fn}\\([\\s\\S]{0,300}?security definer`).test(sql));
  check(`${fn} re-checks is_super_admin()`, new RegExp(`function public\\.${fn}\\([\\s\\S]*?is_super_admin\\(\\)[\\s\\S]*?raise exception`).test(sql));
}

console.log("\nLockout protection");
check("a super admin cannot edit their own row", sql.includes("if p_user_id = auth.uid() then"));
check("the last active super admin is protected", sql.includes("The last active super admin cannot be demoted or disabled."));
check("count_active_super_admins is not callable from the browser", sql.includes("revoke all on function public.count_active_super_admins() from anon, authenticated"));
check("bootstrap is not callable from the browser", sql.includes("revoke all on function public.bootstrap_super_admin(text) from anon, authenticated"));
check("bootstrap by id is not callable from the browser", sql.includes("revoke all on function public.bootstrap_super_admin_for(uuid) from anon, authenticated"));

console.log("\nApprove / reject");
check("approving activates the account", /set account_status = 'active'/.test(sql));
check("approving enrolls the student in their applied class", sql.includes("insert into public.student_enrollments"));
check("approving marks the application approved", /set status = 'approved'/.test(sql));
check("rejecting disables the account", /set account_status = 'disabled'/.test(sql));
check("rejecting withdraws active enrollment", /set status = 'withdrawn'/.test(sql));
check("the reviewer and note are recorded", sql.includes("reviewed_by = auth.uid()") && sql.includes("reviewer_note = p_note"));

console.log("\nAudit log");
check("the audit table exists", sql.includes("create table if not exists public.admin_audit_log"));
check("it is protected by RLS", sql.includes("alter table public.admin_audit_log enable row level security"));
check("only super admins can read it", sql.includes('create policy "Super admins read the audit log"'));
check("the writer is not callable from the browser", sql.includes("revoke all on function public.log_admin_action"));
check("approvals are logged", sql.includes("'approve_registration'"));
check("rejections are logged", sql.includes("'reject_registration'"));
check("role changes are logged", sql.includes("'change_role'"));
check("staff creation is logged", api.includes('action: "create_staff"'));

console.log("\nStaff accounts are created server-side");
check("the route checks the caller's role", api.includes('caller.role !== "super_admin"'));
check("the caller's session is verified, not a header", api.includes("supabase.auth.getUser()"));
check("a temporary password is generated on the server", api.includes("generateTempPassword()"));
check("the password never comes from the request", !/body\.password/.test(api));
check("the account is confirmed immediately", api.includes("email_confirm: true"));
check("duplicate full names are refused", api.includes("ilike(\"full_name\", fullName)"));
check("a failed profile update removes the orphan Auth user", api.includes("deleteUser(created.user.id)"));
check("the role allow-list excludes students", api.includes('const ALLOWED_ROLES = ["teacher"'));
check("the recovery email is validated", api.includes("@[^@\\s]+\\.[^@\\s]+$"));
check("the client shows the password once and warns", client.includes("This password is not stored anywhere"));

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
