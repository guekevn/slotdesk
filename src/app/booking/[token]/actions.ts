"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { bookingIdForToken, expireOpenCheckout, paymentsConfigured, refundBooking, startCheckout } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";

export async function cancelBooking(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const supabase = await createClient();
  const { data } = await supabase.rpc("cancel_booking", { p_token: token });
  const result = data as { cancelled: boolean; refund: boolean } | null;

  if (result?.cancelled && paymentsConfigured()) {
    await expireOpenCheckout(token);
    if (result.refund) {
      const id = await bookingIdForToken(token);
      if (id) await refundBooking(id);
    }
  }
  revalidatePath(`/booking/${token}`);
}

export async function payDeposit(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const url = paymentsConfigured() ? await startCheckout(token, origin) : null;
  redirect(url ?? `/booking/${token}?pay_error=1`);
}
