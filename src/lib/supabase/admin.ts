import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

/**
 * Supabase client with the SECRET key: bypasses RLS. Server-only.
 * Used for exactly one job: recording payments after Stripe has confirmed them.
 * Never import this from a Client Component; the key has no NEXT_PUBLIC_ prefix,
 * so Next.js will not send it to the browser.
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is not set (needed for deposits).");
  if (typeof window !== "undefined") throw new Error("createAdminClient must not run in the browser.");
  const { url } = getSupabaseEnv();
  return createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
