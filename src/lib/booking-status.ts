// Booking status changes by the business (owner or staff). Server-only: a cancellation
// may refund a deposit through Stripe.
import type { SupabaseClient } from "@supabase/supabase-js";
import { paymentsConfigured, refundBooking } from "@/lib/payments";

export const BOOKING_STATUSES = ["confirmed", "cancelled", "completed", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export type StatusFailure = "NOT_FOUND" | "SLOT_TAKEN" | "NOT_ALLOWED" | "BAD_TRANSITION" | "UNKNOWN";
export type StatusResult = { ok: true; refunded: boolean } | { ok: false; reason: StatusFailure };

const KNOWN: readonly string[] = ["SLOT_TAKEN", "NOT_ALLOWED", "BAD_TRANSITION"];

/**
 * Changes a booking's status as the user `supabase` is signed in as: RLS and
 * set_booking_status() decide what that user may do. The business cancelling is not the
 * customer's fault, so a paid deposit is refunded in full. Used by the dashboard and by
 * the API that the MCP server calls, so both paths behave the same.
 */
export async function changeBookingStatus(
  supabase: SupabaseClient,
  bookingId: string,
  status: BookingStatus,
): Promise<StatusResult> {
  const { error } = await supabase.rpc("set_booking_status", { p_booking_id: bookingId, p_status: status });
  if (error) {
    // Bookings of businesses the user does not belong to look the same as missing ones.
    if (error.code === "P0002") return { ok: false, reason: "NOT_FOUND" };
    if (error.hint && KNOWN.includes(error.hint)) return { ok: false, reason: error.hint as StatusFailure };
    console.error("set_booking_status failed:", error.message);
    return { ok: false, reason: "UNKNOWN" };
  }
  const refunded = status === "cancelled" && paymentsConfigured() ? await refundBooking(bookingId) : false;
  return { ok: true, refunded };
}
