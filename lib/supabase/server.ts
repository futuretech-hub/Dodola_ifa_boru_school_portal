import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Fall back to harmless placeholders when the public env vars are absent
// (e.g. env-less preview builds) so prerendering does not crash. Real
// requests still fail visibly at runtime; see lib/supabase.ts.
const FALLBACK_URL = "https://missing-supabase-config.invalid";
const FALLBACK_KEY = "missing-publishable-key";

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || FALLBACK_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || FALLBACK_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server components cannot always mutate cookies; middleware performs the refresh.
          }
        },
      },
    },
  );
}
