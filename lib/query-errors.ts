import type { PostgrestError } from "@supabase/supabase-js";

export function describeQueryError(error: PostgrestError | Error | null | undefined, fallback: string) {
  if (!error) return fallback;
  if (error.message.includes("Failed to fetch") || error.message.includes("NetworkError")) return "The school portal could not reach Supabase. Check your connection and try again.";
  if (error.message.includes("JWT") || error.message.includes("Auth session missing")) return "Your session has expired. Please log in again.";
  return error.message || fallback;
}

export function firstQueryError(results: Array<{ error?: PostgrestError | null }>) {
  return results.find((result) => result.error)?.error ?? null;
}
