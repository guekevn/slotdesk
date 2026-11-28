"use client";

import { useActionState } from "react";
import { fmt, type Dictionary } from "@/i18n";
import { removeMember, type RemoveState } from "./actions";

export function RemoveMemberButton({
  businessId,
  userId,
  name,
  t,
}: {
  businessId: string;
  userId: string;
  name: string;
  t: Dictionary["team"];
}) {
  const [state, action, pending] = useActionState<RemoveState, FormData>(removeMember, { error: null });
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="business_id" value={businessId} />
      <input type="hidden" name="user_id" value={userId} />
      <button className="text-sm text-red-600 underline" disabled={pending} aria-label={fmt(t.removeLabel, { name })}>
        {pending ? t.removing : t.remove}
      </button>
      {state.error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {state.error}
        </p>
      )}
    </form>
  );
}
