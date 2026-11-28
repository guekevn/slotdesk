import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getSupabaseEnv } from "./env";

// Supabase client for Server Components, Server Functions and Route Handlers.
// Create a new one per request; never share it between requests.
export async function createClient() {
  // The Supabase client reads the clock when it starts; mark this as
  // request-time work so Next.js does not try to prerender it.
  await connection();
  const { url, anonKey } = getSupabaseEnv();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The session refresh in proxy.ts (stage 2) takes care of it.
        }
      },
    },
  });
}
