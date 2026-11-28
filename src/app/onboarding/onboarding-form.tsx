"use client";

import { useActionState, useState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import { createBusiness, type OnboardingState } from "./actions";

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function OnboardingForm() {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createBusiness, { error: null });
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field
        label="Business name"
        name="name"
        placeholder="Sharp Cuts Barbershop"
        required
        onChange={(e) => {
          if (!slugTouched) setSlug(slugify(e.target.value));
        }}
      />
      <Field
        label="Booking link"
        name="slug"
        value={slug}
        required
        onChange={(e) => {
          setSlugTouched(true);
          setSlug(e.target.value.toLowerCase());
        }}
      />
      <p className="-mt-2 text-xs text-zinc-500">Customers will book at /book/{slug || "your-business"}</p>
      <FormError message={state.error} />
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create business"}
      </Button>
    </form>
  );
}
