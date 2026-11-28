"use server";

import { revalidatePath } from "next/cache";
import { paymentsConfigured, refundBooking } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";

export type StatusState = { error: string | null };

const STATUSES = ["confirmed", "cancelled", "completed", "no_show"] as const;

// The business cancelling is not the customer's fault: any paid deposit is refunded in full.

export async function changeStatus(_prev: StatusState, formData: FormData): Promise<StatusState> {
  const status = String(formData.get("status"));
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return { error: "Unknown status." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_booking_status", {
    p_booking_id: String(formData.get("booking_id")),
    p_status: status,
  });
  if (error) {
    if (error.hint === "SLOT_TAKEN") return { error: "That time was booked by someone else." };
    if (error.hint === "NOT_ALLOWED") return { error: "Only the owner or the assigned person can change this." };
    if (error.hint === "BAD_TRANSITION") return { error: "That change is not possible right now." };
    return { error: "Could not update the booking." };
  }
  if (status === "cancelled" && paymentsConfigured()) {
    await refundBooking(String(formData.get("booking_id")));
  }
  revalidatePath("/dashboard");
  return { error: null };
}
