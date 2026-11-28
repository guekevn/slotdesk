import { NextResponse, type NextRequest } from "next/server";
import { syncCheckoutSession, verifyWebhook } from "@/lib/payments";

// Stripe calls this after Checkout. The signature check proves the event is from Stripe.
export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });

  let event;
  try {
    event = verifyWebhook(await request.text(), signature);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    // Re-reads the session from Stripe instead of trusting the event body.
    await syncCheckoutSession(event.data.object.id);
  }
  return NextResponse.json({ received: true });
}
