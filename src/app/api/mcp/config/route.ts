import { connection, NextResponse } from "next/server";
import { getSupabaseEnv } from "@/lib/supabase/env";

// Public connection settings for the SlotDesk MCP server (mcp/server.mts), so it only
// needs the site URL and a login. Both values are already public: every browser that
// opens the site receives them.
export async function GET() {
  await connection();
  const { url, anonKey } = getSupabaseEnv();
  return NextResponse.json({ supabaseUrl: url, supabaseKey: anonKey });
}
