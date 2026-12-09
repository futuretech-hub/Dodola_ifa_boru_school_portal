#!/usr/bin/env node
/**
 * Create or promote the first super admin.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run bootstrap:super-admin -- "Samuel Alemu"
 *
 * Run it from a machine you trust, with the service-role key only in the
 * environment — never in a file you commit and never in the browser.
 *
 * Why not just flip the role in the SQL editor? This script also:
 *   - refuses to run if the account does not exist (so you cannot typo a name and
 *     end up with no super admin);
 *   - refuses an ambiguous name;
 *   - confirms the new role by reading it back;
 *   - prints what to do next.
 *
 * After it succeeds, sign in with the full name and the existing password. The
 * login screen sends super admins to /super-admin.
 */

import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const fullName = process.argv.slice(2).join(" ").trim();

function stop(message) {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
}

if (!url) stop("Set SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL).");
if (!key) stop("Set SUPABASE_SERVICE_ROLE_KEY. This key must never be committed or used in the browser.");
if (!fullName) stop('Pass the exact full name, e.g. npm run bootstrap:super-admin -- "Samuel Alemu"');

const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

console.log(`\nLooking for the account named "${fullName}" …`);

const { data: matches, error: findError } = await admin
  .from("profiles")
  .select("id, full_name, role, account_status, recovery_email")
  .ilike("full_name", fullName);

if (findError) stop(`Could not read profiles: ${findError.message}`);
if (!matches?.length) {
  stop(
    `No account is named "${fullName}". Register it on the portal first (Register tab), then run this again.\n` +
      `  Students sign in by full name, so the name here must match exactly.`,
  );
}
if (matches.length > 1) {
  stop(
    `More than one account is named "${fullName}":\n` +
      matches.map((row) => `    ${row.id}  role=${row.role}  status=${row.account_status}`).join("\n") +
      `\n  Use the SQL editor: select public.bootstrap_super_admin_for('<uuid>');`,
  );
}

const account = matches[0];

const { error: updateError } = await admin
  .from("profiles")
  .update({ role: "super_admin", account_status: "active", updated_at: new Date().toISOString() })
  .eq("id", account.id);

if (updateError) stop(`Could not promote the account: ${updateError.message}`);

const { data: verify } = await admin
  .from("profiles")
  .select("role, account_status")
  .eq("id", account.id)
  .single();

if (verify?.role !== "super_admin" || verify?.account_status !== "active") {
  stop(`The update reported success but the account reads back as ${verify?.role}/${verify?.account_status}.`);
}

await admin.from("admin_audit_log").insert({
  actor_id: null,
  actor_name: "bootstrap-script",
  action: "bootstrap_super_admin",
  target_id: account.id,
  target_name: account.full_name,
  detail: { via: "scripts/bootstrap-super-admin.mjs", previous_role: account.role },
});

console.log(`\n  ✓ ${account.full_name} is now an active super admin.`);
console.log(`    id: ${account.id}`);
console.log(`    previous role: ${account.role} (${account.account_status})`);
console.log(`    recovery email: ${account.recovery_email ?? "not set — add one so password recovery works"}`);
console.log(`\n  Next:`);
console.log(`    1. Sign in on the portal with the full name "${account.full_name}" and its current password.`);
console.log(`    2. You land on /super-admin.`);
console.log(`    3. Add teachers and admins from "Add staff" — the temporary password is shown once.`);
console.log(`\n  If the account has no recovery email, set one now or password resets will not reach it.\n`);
