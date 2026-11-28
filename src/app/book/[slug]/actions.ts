"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { BookingView } from "@/lib/booking";
import { paymentsConfigured, startCheckout } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";

export type BookState = { error: string | null; taken?: boolean };

export async function createBooking(_prev: BookState, formData: FormData): Promise<BookState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim();
  if (name.length < 2 || name.length > 100) return { error: "Please enter your name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Please enter a valid email address." };
  if (phone.length > 30) return { error: "Phone number is too long." };

  const staff = String(formData.get("staff") ?? "");
  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc("create_booking", {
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
      return { error: "Sorry, someone just booked this time. Please pick another one.", taken: true };
    }
    if (error.hint === "LIMIT") {
      return { error: "This email already has 3 upcoming bookings here. Cancel one first." };
    }
    return { error: "We could not make this booking. Please try again." };
  }

  const { data: view } = await supabase.rpc("get_booking", { p_token: token });
  if ((view as BookingView | null)?.status === "pending_payment") {
    if (!paymentsConfigured()) {
      // Never leave a slot held for a payment that cannot happen.
      await supabase.rpc("cancel_booking", { p_token: token });
      return { error: "Online payment is not set up for this business yet. Please contact them directly." };
    }
    const h = await headers();
    const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
    const url = await startCheckout(token as string, origin);
    if (url) redirect(url);
  }
  redirect(`/booking/${token}`);
}
