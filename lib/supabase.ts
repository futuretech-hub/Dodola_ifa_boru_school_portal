import { createBrowserClient } from "@supabase/ssr";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Do NOT throw at module scope. This client is imported by the landing page
// (app/page.tsx), which Next prerenders at build time. If the build runs
// without NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
// (e.g. a Vercel Preview deployment where Preview env vars were never set),
// throwing here kills the whole build with a prerender error on "/".
// Instead, fall back to a placeholder URL/key so prerendering succeeds;
// any real auth/query call will still fail visibly at runtime, and the
// warning below makes the misconfiguration obvious in logs.
const missingConfig = !supabaseUrl || !supabasePublishableKey;

if (missingConfig) {
  console.warn(
    "[supabase] Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. " +
      "Set them in the deployment environment (Vercel: Settings -> Environment Variables). " +
      "The portal cannot sign users in until they are configured.",
  );
}

// Persist the browser session in cookies so Next.js middleware and server
// route guards see the same authenticated user after navigation.
export const supabase = createBrowserClient(
  supabaseUrl || "https://missing-supabase-config.invalid",
  supabasePublishableKey || "missing-publishable-key",
);

/** True when the public Supabase env vars are configured. */
export const isSupabaseConfigured = !missingConfig;

export function studentAuthEmail(fullName: string) {
  const normalizedName = fullName.trim().toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
  return `${normalizedName}@students.dodola.local`;
}
