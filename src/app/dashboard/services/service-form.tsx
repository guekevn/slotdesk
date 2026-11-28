"use client";

import { useActionState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import type { Member } from "@/lib/data";
import { createService, updateService, type ServiceFormState } from "./actions";

type Service = { id: string; name: string; duration_minutes: number; price_cents: number };

export function ServiceForm({
  businessId,
  currency,
  members,
  service,
  assigned = [],
}: {
  businessId: string;
  currency: string;
  members: Member[];
  service?: Service;
  assigned?: string[];
}) {
  const [state, action, pending] = useActionState<ServiceFormState, FormData>(
    service ? updateService : createService,
    { error: null },
  );

  return (
    <form
      action={action}
      aria-label={service ? `Edit ${service.name}` : "Add service"}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="business_id" value={businessId} />
      {service && <input type="hidden" name="service_id" value={service.id} />}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label="Service name" name="name" defaultValue={service?.name} placeholder="Haircut" required />
        <Field
          label="Minutes"
          name="duration_minutes"
          type="number"
          min={5}
          max={480}
          step={5}
          defaultValue={service?.duration_minutes ?? 30}
          required
        />
        <Field
          label={`Price (${currency})`}
          name="price"
          inputMode="decimal"
          defaultValue={service ? (service.price_cents / 100).toFixed(2) : ""}
          placeholder="25.00"
          required
        />
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <legend className="mb-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">Who does it</legend>
        {members.map((m) => (
          <label key={m.userId} className="flex items-center gap-2">
            <input type="checkbox" name="staff_ids" value={m.userId} defaultChecked={assigned.includes(m.userId)} />
            {m.name}
          </label>
        ))}
      </fieldset>
      <FormError message={state.error} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : service ? "Save" : "Add service"}
        </Button>
        {state.saved && !state.error && (
          <span role="status" className="text-sm text-green-700 dark:text-green-400">
            Saved
          </span>
        )}
      </div>
    </form>
  );
}
