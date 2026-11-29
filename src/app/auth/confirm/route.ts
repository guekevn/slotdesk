import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

/**
 * Landing point for links in Supabase auth emails (password reset, sign-up confirmation).
 * - Recommended template: /auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password
 * - Default template (PKCE): Supabase redirects here with ?code=...
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), "/dashboard");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  const supabase = await createClient();
  let ok = false;
  if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }

  const target = request.nextUrl.clone();
  target.search = "";
  // A failed reset link leads to a new request; a failed sign-up link to the login
  // (Supabase confirms the address before redirecting, so logging in usually works).
  target.pathname = ok ? next : next === "/reset-password" ? "/forgot-password" : "/login";
  if (!ok) target.searchParams.set("error", "link");
  return NextResponse.redirect(target);
}
