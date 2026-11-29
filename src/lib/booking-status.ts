// Booking status changes by the business (owner or staff). Server-only: a cancellation
// may refund a deposit through Stripe.
import type { SupabaseClient } from "@supabase/supabase-js";
import { paymentsConfigured, refundBooking } from "@/lib/payments";

export const BOOKING_STATUSES = ["confirmed", "cancelled", "completed", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export type StatusFailure = "NOT_FOUND" | "SLOT_TAKEN" | "NOT_ALLOWED" | "BAD_TRANSITION" | "UNKNOWN";
export type StatusResult = { ok: true; refunded: boolean } | { ok: false; reason: StatusFailure };

const KNOWN: readonly string[] = ["SLOT_TAKEN", "NOT_ALLOWED", "BAD_TRANSITION"];

type RpcError = { code?: string; hint?: string; message: string };

function failure(fn: string, error: RpcError): StatusFailure {
  // Bookings of businesses the user does not belong to look the same as missing ones.
  if (error.code === "P0002") return "NOT_FOUND";
  if (error.hint && KNOWN.includes(error.hint)) return error.hint as StatusFailure;
  console.error(`${fn} failed:`, error.message);
  return "UNKNOWN";
}

/** The business cancelling is not the customer's fault, so a paid deposit is refunded in full. */
const refundIfCancelled = async (bookingId: string, status: string) =>
  status === "cancelled" && paymentsConfigured() ? await refundBooking(bookingId) : false;

/**
 * Changes a booking's status as the user `supabase` is signed in as: RLS and
 * set_booking_status() decide what that user may do. Used by the dashboard and by the
 * API that the MCP server calls, so both paths behave the same.
 */
export async function changeBookingStatus(
  supabase: SupabaseClient,
  bookingId: string,
  status: BookingStatus,
): Promise<StatusResult> {
  const { error } = await supabase.rpc("set_booking_status", { p_booking_id: bookingId, p_status: status });
  if (error) return { ok: false, reason: failure("set_booking_status", error) };
  return { ok: true, refunded: await refundIfCancelled(bookingId, status) };
}

export type ProposalFailure = StatusFailure | "PROPOSAL_NOT_FOUND" | "PROPOSAL_USED" | "PROPOSAL_EXPIRED" | "PROPOSAL_STALE";
export type ProposalResult =
  | { ok: true; bookingId: string; status: BookingStatus; refunded: boolean }
  | { ok: false; reason: ProposalFailure };

const PROPOSAL: readonly string[] = ["PROPOSAL_NOT_FOUND", "PROPOSAL_USED", "PROPOSAL_EXPIRED", "PROPOSAL_STALE"];

/**
 * Carries out a status change the assistant proposed, after the user clicked Confirm.
 * confirm_booking_proposal() checks the proposal (the caller's, unused, not expired,
 * booking unchanged) and applies it with set_booking_status() in one transaction.
 */
export async function confirmProposal(supabase: SupabaseClient, proposalId: string): Promise<ProposalResult> {
  const { data, error } = await supabase.rpc("confirm_booking_proposal", { p_proposal_id: proposalId });
  if (error) {
    if (error.hint && PROPOSAL.includes(error.hint)) return { ok: false, reason: error.hint as ProposalFailure };
    return { ok: false, reason: failure("confirm_booking_proposal", error) };
  }
  const { booking_id: bookingId, status } = data as { booking_id: string; status: BookingStatus };
  return { ok: true, bookingId, status, refunded: await refundIfCancelled(bookingId, status) };
}
