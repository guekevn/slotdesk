"use client";

import { useActionState } from "react";
import { changeStatus, type StatusState } from "./booking-actions";

export type StatusAction = { status: string; label: string; danger?: boolean };

export function StatusButtons({ bookingId, actions }: { bookingId: string; actions: StatusAction[] }) {
  const [state, action, pending] = useActionState<StatusState, FormData>(changeStatus, { error: null });
  if (actions.length === 0) return null;

  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="booking_id" value={bookingId} />
      <div className="flex flex-wrap justify-end gap-2">
        {actions.map((a) => (
          <button
            key={a.status}
            name="status"
            value={a.status}
            disabled={pending}
            className={`rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-50 ${
              a.danger
                ? "border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                : "border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>
      {state.error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {state.error}
        </p>
      )}
    </form>
  );
}
