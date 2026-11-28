// Stripe Checkout for booking deposits. Server-only (uses secret keys).
import Stripe from "stripe";
import { sendBookingConfirmation } from "./booking-email";
import { createAdminClient } from "./supabase/admin";

export const CHECKOUT_MINUTES = 30; // Stripe's minimum session lifetime; the DB holds the slot 45.

let stripe: Stripe | null = null;

export function paymentsConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") && process.env.SUPABASE_SECRET_KEY);
}

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set.");
  // Portfolio project: refuse live keys so no real money can ever move.
  if (!key.startsWith("sk_test_")) throw new Error("Only Stripe TEST keys (sk_test_...) are allowed.");
  stripe ??= new Stripe(key);
  return stripe;
}

type PayableBooking = {
  id: string;
  status: string;
  deposit_cents: number;
  hold_expires_at: string | null;
  paid_at: string | null;
  refunded_at: string | null;
  customer_email: string;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  starts_at: string;
  businesses: { name: string; currency: string } | null;
  services: { name: string } | null;
};

async function bookingByToken(token: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("bookings")
    .select(
      "id, status, deposit_cents, hold_expires_at, paid_at, refunded_at, customer_email, stripe_session_id, stripe_payment_intent, starts_at, businesses ( name, currency ), services ( name )",
    )
    .eq("manage_token", token)
    .maybeSingle();
  if (error) throw error; // a failed read must never look like "no such booking"
  return data as unknown as PayableBooking | null;
}

/** Creates (or reuses) a Checkout Session for a pending booking and returns its URL. */
export async function startCheckout(token: string, origin: string): Promise<string | null> {
  const booking = await bookingByToken(token);
  if (!booking || booking.status !== "pending_payment" || booking.paid_at) return null;
  if (!booking.hold_expires_at || new Date(booking.hold_expires_at).getTime() <= Date.now()) return null;

  const s = getStripe();
  if (booking.stripe_session_id) {
    const existing = await s.checkout.sessions.retrieve(booking.stripe_session_id);
    if (existing.status === "open" && existing.url) return existing.url;
  }

  // Never let the session outlive the hold.
  const holdLeftMs = new Date(booking.hold_expires_at).getTime() - Date.now();
  if (holdLeftMs < CHECKOUT_MINUTES * 60_000 + 60_000) return null;

  const session = await s.checkout.sessions.create(
    {
      mode: "payment",
      customer_email: booking.customer_email,
      client_reference_id: booking.id,
      metadata: { booking_id: booking.id },
      payment_intent_data: { metadata: { booking_id: booking.id } },
      expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: (booking.businesses?.currency ?? "USD").toLowerCase(),
            unit_amount: booking.deposit_cents,
            product_data: {
              name: `Deposit: ${booking.services?.name ?? "Appointment"}`,
              description: booking.businesses?.name,
            },
          },
        },
      ],
      success_url: `${origin}/booking/${token}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/booking/${token}`,
    },
  );

  const { error } = await createAdminClient()
    .from("bookings")
    .update({ stripe_session_id: session.id })
    .eq("id", booking.id);
  if (error) {
    // Without the session id we could not expire it on cancel: close it now instead.
    await s.checkout.sessions.expire(session.id);
    throw error;
  }
  return session.url;
}

/**
 * Records a paid session. Called by the webhook and by the success page, so it
 * must be idempotent. Refunds when the booking was cancelled meanwhile or the
 * slot was lost.
 */
export async function syncCheckoutSession(sessionId: string) {
  const session = await getStripe().checkout.sessions.retrieve(sessionId);
  const bookingId = session.metadata?.booking_id;
  if (!bookingId || session.payment_status !== "paid") return "not_paid";

  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  // Adaptive Pricing: when the customer pays in their own currency, amount_total is in
  // that currency and the amount we asked for (business currency) is in currency_conversion.
  const amountInBusinessCurrency = session.currency_conversion?.amount_total ?? session.amount_total ?? -1;
  const { data: result, error } = await createAdminClient().rpc("confirm_booking_payment", {
    p_booking_id: bookingId,
    p_session_id: session.id,
    p_payment_intent: paymentIntent ?? null,
    p_amount_cents: amountInBusinessCurrency,
  });
  if (error) throw error;
  if (result === "slot_lost" || result === "cancelled") await refundBooking(bookingId);
  if (result === "confirmed") await sendBookingConfirmation(bookingId);
  if (result === "amount_mismatch" && paymentIntent) {
    // Paid, but not what the booking asks for: never keep money for an unconfirmed booking.
    console.error("stripe: amount mismatch, refunding", { bookingId, session: session.id });
    await getStripe().refunds.create({ payment_intent: paymentIntent }, { idempotencyKey: `refund-${paymentIntent}` });
    return "mismatch_refunded";
  }
  if (result === "already_paid" && paymentIntent) {
    // A second, different payment for the same booking (e.g. two tabs): give it back.
    const { data: bk, error: readError } = await createAdminClient()
      .from("bookings")
      .select("stripe_payment_intent")
      .eq("id", bookingId)
      .single();
    // A failed read must not refund the payment that actually confirmed the booking.
    if (readError) throw readError;
    if (bk.stripe_payment_intent !== paymentIntent) {
      await getStripe().refunds.create({ payment_intent: paymentIntent }, { idempotencyKey: `refund-${paymentIntent}` });
      return "duplicate_refunded";
    }
  }
  return result as string;
}

/** Full refund of the deposit, at most once per booking. */
export async function refundBooking(bookingId: string) {
  const admin = createAdminClient();
  const { data: bk, error } = await admin
    .from("bookings")
    .select("stripe_payment_intent, paid_at, refunded_at")
    .eq("id", bookingId)
    .single();
  if (error) throw error;
  if (!bk.paid_at || bk.refunded_at || !bk.stripe_payment_intent) return false;

  await getStripe().refunds.create(
    { payment_intent: bk.stripe_payment_intent },
    { idempotencyKey: `refund-${bookingId}` },
  );
  // The refund itself is idempotent, so a failed write here is safe to retry.
  const { error: writeError } = await admin
    .from("bookings")
    .update({ refunded_at: new Date().toISOString() })
    .eq("id", bookingId);
  if (writeError) throw writeError;
  return true;
}

/** After a pending booking is cancelled: close its open payment page. */
export async function expireOpenCheckout(token: string) {
  const booking = await bookingByToken(token);
  if (!booking?.stripe_session_id || booking.paid_at) return;
  const s = getStripe();
  const session = await s.checkout.sessions.retrieve(booking.stripe_session_id);
  if (session.status === "open") await s.checkout.sessions.expire(session.id);
}

export async function bookingIdForToken(token: string) {
  return (await bookingByToken(token))?.id ?? null;
}

export function verifyWebhook(body: string, signature: string) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set.");
  return getStripe().webhooks.constructEvent(body, signature, secret);
}
