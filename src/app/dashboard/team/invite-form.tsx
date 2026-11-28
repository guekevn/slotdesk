"use client";

import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import { inviteStaff, type InviteState } from "./actions";

export function InviteForm({ businessId }: { businessId: string }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteStaff, { error: null });
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="business_id" value={businessId} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label="Invite staff by email" name="email" type="email" required />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Inviting…" : "Create invite link"}
        </Button>
      </div>
      <FormError message={state.error} />
    </form>
  );
}
