import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

// Tests talk to a real Supabase project: the one in .env.local locally,
// or the one CI points at. Without real credentials those tests skip.
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local (CI): rely on the environment.
}

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const hasSupabase =
  /^https?:\/\//.test(supabaseUrl) &&
  !supabaseUrl.includes("your-project-ref") &&
  supabaseKey.length > 20;

export function uniqueEmail(label: string) {
  return `e2e-${label}-${randomUUID().slice(0, 8)}@slotdesk-test.dev`;
}

export function uniqueSlug(label: string) {
  return `e2e-${label}-${randomUUID().slice(0, 8)}`;
}

export const TEST_PASSWORD = "Test-password-123!";

/** Signs up a fresh user and returns a client logged in as that user. */
export async function signUpUser(label: string) {
  const client: SupabaseClient = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = uniqueEmail(label);
  const { data, error } = await client.auth.signUp({
    email,
    password: TEST_PASSWORD,
  });
  if (error) throw error;
  if (!data.session) {
    throw new Error("No session after sign-up: turn off 'Confirm email' in Supabase Auth.");
  }
  return { client, email, userId: data.user!.id };
}
