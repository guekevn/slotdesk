import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./env";

const PROTECTED_PREFIXES = ["/dashboard", "/onboarding", "/reset-password"];
const AUTH_PAGES = ["/login", "/signup"];

// Refreshes the Supabase session cookie on every request and does an
// optimistic redirect. Real authorization is enforced by RLS in the database.
export async function updateSession(request: NextRequest) {
  const { url, anonKey } = getSupabaseEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Do not put code between createServerClient and getClaims: it refreshes the session.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const { pathname, search } = request.nextUrl;

  const redirectTo = (path: string) => {
    const target = request.nextUrl.clone();
    target.pathname = path;
    target.search = "";
    const redirect = NextResponse.redirect(target);
    // Keep any refreshed session cookies on the redirect.
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!signedIn && PROTECTED_PREFIXES.some((p) => pathname.startsWith(p))) {
    const r = redirectTo("/login");
    const loc = new URL(r.headers.get("location")!);
    loc.searchParams.set("next", pathname + search);
    r.headers.set("location", loc.toString());
    return r;
  }
  if (signedIn && AUTH_PAGES.includes(pathname)) {
    // getClaims only checks the token's signature. Pages ask the Auth server, so a session
    // revoked there (a password change, a sign-out elsewhere) would bounce forever between
    // /login and /dashboard. Ask the server too before sending someone away from here,
    // and drop the dead session so the login form shows.
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) return redirectTo("/dashboard");
    await supabase.auth.signOut({ scope: "local" });
  }
  return response;
}
