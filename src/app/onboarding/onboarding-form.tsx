"use client";

import { useActionState, useState } from "react";
import { keepValuesOnSubmit } from "@/components/keep-values";
import { Button, Field, FormError } from "@/components/ui";
import { fmt, type Dictionary } from "@/i18n";
import { CURRENCIES } from "@/lib/format";
import { createBusiness, type OnboardingState } from "./actions";

function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function OnboardingForm({ t, defaultCurrency }: { t: Dictionary["onboarding"]; defaultCurrency: string }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createBusiness, { error: null });
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);

  return (
    <form action={action} onSubmit={keepValuesOnSubmit(action)} className="flex flex-col gap-4">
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
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">
        {t.currency}
        <select
          name="currency"
          defaultValue={defaultCurrency}
          aria-describedby="currency-help"
          className="w-40 rounded-md border border-zinc-300 bg-white px-3 py-2 text-base font-normal text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
        >
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <span id="currency-help" className="text-xs font-normal text-zinc-500">
          {t.currencyHelp}
        </span>
      </label>
      <FormError message={state.error} />
      <Button type="submit" disabled={pending}>
        {pending ? t.creating : t.create}
      </Button>
    </form>
  );
}
