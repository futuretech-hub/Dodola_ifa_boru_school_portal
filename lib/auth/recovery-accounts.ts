import "server-only";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { normalizeEmail, normalizeName } from "@/lib/auth/recovery";

export type RecoverableAccount = {
  id: string;
  fullName: string;
  email: string;
  role: string;
};

type ProfileRow = {
  id: string;
  full_name: string;
  role: string;
  account_status: string;
  recovery_email: string | null;
};

/**
 * Resolve one active account from a full name and its recovery email.
 *
 * The lookup is on `profiles.recovery_email`, which every role can have, so a
 * teacher or an administrator can recover too. It deliberately does not touch
 * `auth.users.email`: that address is the synthetic login identity and must not
 * be part of the matching rules.
 *
 * Returns null when nothing matches, when the account is not active, or when the
 * address is ambiguous, so the caller can always answer with the same generic
 * message.
 */
export async function findRecoverableAccount(
  fullName: string,
  email: string,
): Promise<RecoverableAccount | null> {
  const admin = getSupabaseAdminClient();
  const wantedEmail = normalizeEmail(email);
  const wantedName = normalizeName(fullName);

  // Escape LIKE metacharacters; an address may legitimately contain "_".
  const likePattern = wantedEmail.replace(/[\\%_]/g, (match) => `\\${match}`);

  const { data, error } = await admin
    .from("profiles")
    .select("id, full_name, role, account_status, recovery_email")
    .ilike("recovery_email", likePattern)
    .limit(5);
  if (error) throw new Error(`Could not read profiles: ${error.message}`);

  const matches = ((data ?? []) as ProfileRow[]).filter(
    (row) =>
      row.account_status === "active" &&
      row.recovery_email !== null &&
      normalizeEmail(row.recovery_email) === wantedEmail &&
      normalizeName(row.full_name) === wantedName,
  );

  // Zero matches is a normal "no such pair". More than one means two accounts
  // claim the same address; refuse rather than guess which one to reset.
  if (matches.length !== 1) return null;

  const account = matches[0];
  return {
    id: account.id,
    fullName: account.full_name,
    email: wantedEmail,
    role: account.role,
  };
}

export async function loadAccountById(userId: string) {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select("id, full_name, role, account_status, recovery_email")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the profile: ${error.message}`);
  return data as ProfileRow | null;
}
