import { connection, NextResponse, type NextRequest } from "next/server";
import { resetDemo } from "@/lib/demo-seed";
import { getSupabaseEnv } from "@/lib/supabase/env";

// Daily by Vercel Cron (vercel.json), or by hand:
//   curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/demo/reset
// Only on a deployment marked as the demo, and only with the cron secret.
export async function GET(request: NextRequest) {
  await connection(); // never prerender: the answer depends on the request and env at runtime
  const secret = process.env.CRON_SECRET;
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "1" || !secret) {
    return NextResponse.json({ error: "not a demo deployment" }, { status: 404 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return NextResponse.json({ error: "SUPABASE_SECRET_KEY missing" }, { status: 500 });

  const result = await resetDemo(getSupabaseEnv().url, key);
  return NextResponse.json({ ok: true, ...result });
}
