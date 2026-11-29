"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/server";
import { BOOKING_STATUSES, changeBookingStatus, type BookingStatus } from "@/lib/booking-status";
import { createClient } from "@/lib/supabase/server";

export type StatusState = { error: string | null };

export async function changeStatus(_prev: StatusState, formData: FormData): Promise<StatusState> {
  const tb = (await getDictionary()).t.bookings;
  const status = String(formData.get("status"));
  if (!BOOKING_STATUSES.includes(status as BookingStatus)) return { error: tb.errUnknown };

  const supabase = await createClient();
  const result = await changeBookingStatus(supabase, String(formData.get("booking_id")), status as BookingStatus);
  if (!result.ok) {
    if (result.reason === "SLOT_TAKEN") return { error: tb.errTaken };
    if (result.reason === "NOT_ALLOWED") return { error: tb.errNotAllowed };
    if (result.reason === "BAD_TRANSITION") return { error: tb.errTransition };
    return { error: tb.errGeneric };
  }
  revalidatePath("/dashboard");
  return { error: null };
}
