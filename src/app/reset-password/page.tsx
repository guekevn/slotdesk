import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ResetForm } from "@/app/(auth)/password-forms";
import { getDictionary } from "@/i18n/server";
import { getUser } from "@/lib/data";

export const metadata = { title: "New password | SlotDesk" };

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 px-6 py-16">
      <Suspense fallback={<div aria-hidden className="h-40 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />}>
        <Reset />
      </Suspense>
    </main>
  );
}

// Reached through the email link: /auth/confirm signs the user in with the recovery token first.
async function Reset() {
  const [user, { locale, t }] = await Promise.all([getUser(), getDictionary()]);
  if (!user) redirect("/forgot-password?error=link");
  return (
    <div lang={locale} className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.auth.resetTitle}</h1>
      <p className="text-sm text-zinc-500">{user.email}</p>
      <ResetForm t={t.auth} />
    </div>
  );
}
