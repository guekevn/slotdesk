"use client";

import { useActionState, useState } from "react";
import { Button, Field, FormError } from "@/components/ui";
import { fmt, type Dictionary } from "@/i18n";
import { createBusiness, type OnboardingState } from "./actions";

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function OnboardingForm({ t }: { t: Dictionary["onboarding"] }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createBusiness, { error: null });
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field
        label={t.name}
        name="name"
        placeholder={t.namePlaceholder}
        required
        onChange={(e) => {
          if (!slugTouched) setSlug(slugify(e.target.value));
        }}
      />
      <Field
        label={t.slug}
        name="slug"
        value={slug}
        required
        onChange={(e) => {
          setSlugTouched(true);
          setSlug(e.target.value.toLowerCase());
        }}
      />
      <p className="-mt-2 text-xs text-zinc-500">{fmt(t.slugHint, { slug: slug || t.slugFallback })}</p>
      <FormError message={state.error} />
      <Button type="submit" disabled={pending}>
        {pending ? t.creating : t.create}
      </Button>
    </form>
  );
}
