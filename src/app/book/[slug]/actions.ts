"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { BookingView } from "@/lib/booking";
import { getDictionary } from "@/i18n/server";
import { paymentsConfigured, startCheckout } from "@/lib/payments";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { verifyTurnstile } from "@/lib/turnstile";

export type BookState = { error: string | null; taken?: boolean };

export async function createBooking(_prev: BookState, formData: FormData): Promise<BookState> {
  const t = (await getDictionary()).t.book;
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim();
  if (name.length < 2 || name.length > 100) return { error: t.errName };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: t.errEmail };
  if (phone.length > 30) return { error: t.errPhone };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  if (!(await verifyTurnstile(formData.get("cf-turnstile-response") as string | null, ip))) {
    return { error: t.errBot };
  }
  if (!process.env.SUPABASE_SECRET_KEY) {
    console.error("SUPABASE_SECRET_KEY is missing: bookings are created by the server only.");
    return { error: t.errGeneric };
  }

  const staff = String(formData.get("staff") ?? "");
  const supabase = await createClient();
  // Only the server may create bookings (service role), after the bot check above.
  const { data: token, error } = await createAdminClient().rpc("create_booking", {
    p_slug: String(formData.get("slug")),
    p_service_id: String(formData.get("service")),
    p_staff_id: staff && staff !== "any" ? staff : null,
    p_starts_at: String(formData.get("time")),
    p_name: name,
    p_email: email,
    p_phone: phone || null,
  });

  if (error) {
    if (error.hint === "SLOT_TAKEN") {
      return { error: t.errTaken, taken: true };
    }
    if (error.hint === "LIMIT") {
      return { error: t.errLimit };
    }
    return { error: t.errGeneric };
  }

  const { data: view } = await supabase.rpc("get_booking", { p_token: token });
  if ((view as BookingView | null)?.status === "pending_payment") {
    if (!paymentsConfigured()) {
      // Never leave a slot held for a payment that cannot happen.
      await supabase.rpc("cancel_booking", { p_token: token });
      return { error: t.errNoPayments };
    }
    const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
    const url = await startCheckout(token as string, origin);
    if (url) redirect(url);
  }
  redirect(`/booking/${token}`);
}
