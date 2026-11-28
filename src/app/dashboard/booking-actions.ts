"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/server";
import { paymentsConfigured, refundBooking } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";

export type StatusState = { error: string | null };

const STATUSES = ["confirmed", "cancelled", "completed", "no_show"] as const;

// The business cancelling is not the customer's fault: any paid deposit is refunded in full.

export async function changeStatus(_prev: StatusState, formData: FormData): Promise<StatusState> {
  const tb = (await getDictionary()).t.bookings;
  const status = String(formData.get("status"));
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return { error: tb.errUnknown };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_booking_status", {
    p_booking_id: String(formData.get("booking_id")),
    p_status: status,
  });
  if (error) {
    if (error.hint === "SLOT_TAKEN") return { error: tb.errTaken };
    if (error.hint === "NOT_ALLOWED") return { error: tb.errNotAllowed };
    if (error.hint === "BAD_TRANSITION") return { error: tb.errTransition };
    return { error: tb.errGeneric };
  }
  if (status === "cancelled" && paymentsConfigured()) {
    await refundBooking(String(formData.get("booking_id")));
  }
  revalidatePath("/dashboard");
  return { error: null };
}
