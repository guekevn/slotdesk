import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { BOOKING_STATUSES, changeBookingStatus, type BookingStatus } from "@/lib/booking-status";
import { isUuid } from "@/lib/dates.mts";
import { getSupabaseEnv } from "@/lib/supabase/env";

// Booking status changes for API clients such as the SlotDesk MCP server (mcp/server.mts).
// The caller sends its own Supabase access token, so the change runs as that user under
// RLS, through the same function as the dashboard (including the refund on cancel).
//   POST /api/bookings/status   Authorization: Bearer <access token>
//   { "bookingId": "<uuid>", "status": "cancelled" | "confirmed" | "completed" | "no_show" }

const HTTP_STATUS = { NOT_FOUND: 404, SLOT_TAKEN: 409, BAD_TRANSITION: 409, NOT_ALLOWED: 403, UNKNOWN: 500 } as const;

export async function POST(request: NextRequest) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { url, anonKey } = getSupabaseEnv();
  const supabase = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: claims, error: authError } = await supabase.auth.getClaims(token);
  if (authError || !claims?.claims.sub) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { bookingId?: unknown; status?: unknown } | null;
  const status = body?.status;
  if (!isUuid(body?.bookingId) || !BOOKING_STATUSES.includes(status as BookingStatus)) {
    return NextResponse.json(
      { error: "bad_request", detail: `bookingId must be a UUID; status one of ${BOOKING_STATUSES.join(", ")}` },
      { status: 400 },
    );
  }

  try {
    const result = await changeBookingStatus(supabase, body.bookingId, status as BookingStatus);
    if (!result.ok) return NextResponse.json({ error: result.reason }, { status: HTTP_STATUS[result.reason] });
    return NextResponse.json({ ok: true, status, refunded: result.refunded });
  } catch (error) {
    // The status changed but the refund failed: say so instead of claiming success.
    console.error("refund after cancel failed:", error);
    return NextResponse.json({ error: "REFUND_FAILED", status }, { status: 502 });
  }
}
