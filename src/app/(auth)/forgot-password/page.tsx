import { Suspense } from "react";
import { getDictionary } from "@/i18n/server";
import { ForgotForm } from "../password-forms";

export const metadata = { title: "Reset password | SlotDesk" };

export default function ForgotPasswordPage(props: PageProps<"/forgot-password">) {
  return (
    <Suspense fallback={<div aria-hidden className="h-48 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />}>
      <Forgot searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Forgot({ searchParams }: { searchParams: PageProps<"/forgot-password">["searchParams"] }) {
  const [{ error }, { locale, t }] = await Promise.all([searchParams, getDictionary()]);
  return (
    <div lang={locale} className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.auth.forgotTitle}</h1>
      {error === "link" && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {t.auth.errLinkInvalid}
        </p>
      )}
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t.auth.forgotBody}</p>
      <ForgotForm t={t.auth} />
    </div>
  );
}
