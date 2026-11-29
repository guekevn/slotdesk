import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { dictionaryFor } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { confirmProposal, type ProposalFailure } from "@/lib/booking-status";
import { isUuid } from "@/lib/dates.mts";
import { createClient } from "@/lib/supabase/server";

// Carries out a status change the assistant proposed, after the user pressed Confirm on
// its card. Runs as the signed-in user; confirm_booking_proposal() in Postgres checks the
// proposal is theirs, unused, not expired and the booking unchanged, in one transaction.
//   POST /api/assistant/confirm   { "proposalId": "<uuid>" }
// Answers { ok, bookingId, status, refunded, message } or { error, message }.

const HTTP: Record<ProposalFailure, number> = {
  PROPOSAL_NOT_FOUND: 404,
  NOT_FOUND: 404,
  PROPOSAL_USED: 409,
  PROPOSAL_EXPIRED: 409,
  PROPOSAL_STALE: 409,
  SLOT_TAKEN: 409,
  BAD_TRANSITION: 409,
  NOT_ALLOWED: 403,
  UNKNOWN: 500,
};

export async function POST(request: NextRequest) {
  const locale = await getLocale();
  const dict = dictionaryFor(locale);
  const t = dict.assistant;
  const fail = (status: number, error: string, message: string) => NextResponse.json({ error, message }, { status });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail(401, "unauthorized", t.failed);

  const body = (await request.json().catch(() => null)) as { proposalId?: unknown } | null;
  if (!isUuid(body?.proposalId)) return fail(400, "bad_request", t.proposalNotFound);

  let result;
  try {
    result = await confirmProposal(supabase, body.proposalId);
  } catch (error) {
    // The status changed; only the Stripe refund threw.
    console.error("assistant confirm: refund failed", error);
    return fail(502, "REFUND_FAILED", t.refundFailed);
  }
  if (!result.ok) {
    const messages: Record<ProposalFailure, string> = {
      PROPOSAL_NOT_FOUND: t.proposalNotFound,
      NOT_FOUND: t.proposalNotFound,
      PROPOSAL_USED: t.proposalUsed,
      PROPOSAL_EXPIRED: t.proposalExpired,
      PROPOSAL_STALE: t.proposalStale,
      SLOT_TAKEN: dict.bookings.errTaken,
      BAD_TRANSITION: dict.bookings.errTransition,
      NOT_ALLOWED: dict.bookings.errNotAllowed,
      UNKNOWN: dict.bookings.errGeneric,
    };
    return fail(HTTP[result.reason], result.reason, messages[result.reason]);
  }
  revalidatePath("/dashboard");
  return NextResponse.json({
    ok: true,
    bookingId: result.bookingId,
    status: result.status,
    refunded: result.refunded,
    message: result.refunded ? t.doneRefunded : t.done,
  });
}
