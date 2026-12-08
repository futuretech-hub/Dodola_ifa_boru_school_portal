import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
}

// Persist the browser session in cookies so Next.js middleware and server
// route guards see the same authenticated user after navigation.
export const supabase = createBrowserClient(supabaseUrl, supabasePublishableKey);

export function studentAuthEmail(fullName: string) {
  const normalizedName = fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
  return `${normalizedName}@students.dodola.local`;
}

export function authEmailForIdentifier(identifier: string) {
  const normalized = identifier.trim();
  return normalized.includes("@") ? normalized : studentAuthEmail(normalized);
}
