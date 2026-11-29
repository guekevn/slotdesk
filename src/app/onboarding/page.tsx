import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getDictionary } from "@/i18n/server";
import { getMyBusinesses } from "@/lib/data";
import { OnboardingForm } from "./onboarding-form";
import { Loading } from "@/components/ui";

export const metadata = { title: "Set up your business | SlotDesk" };

export default function OnboardingPage(props: PageProps<"/onboarding">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-6 py-16">
      <Suspense fallback={<Loading />}>
        <Onboarding searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

// Sends users who already own or work at a business to the dashboard,
// unless they explicitly asked to add another one.
async function Onboarding({ searchParams }: { searchParams: PageProps<"/onboarding">["searchParams"] }) {
  const [{ new: wantsAnother }, businesses, { locale, t }] = await Promise.all([
    searchParams,
    getMyBusinesses(),
    getDictionary(),
  ]);
  if (businesses.length > 0 && !wantsAnother) redirect("/dashboard");

  return (
    <div lang={locale} className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.onboarding.title}</h1>
          <p className="mt-1 text-zinc-600 dark:text-zinc-400">{t.onboarding.subtitle}</p>
        </div>
        <LanguageSwitcher locale={locale} label={t.common.language} />
      </div>
      <OnboardingForm t={t.onboarding} defaultCurrency={locale === "id" ? "IDR" : "USD"} />
    </div>
  );
}
