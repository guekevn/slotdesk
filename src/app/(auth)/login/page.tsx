import { Suspense } from "react";
import { getDictionary } from "@/i18n/server";
import { safeNextPath } from "@/lib/safe-next";
import { AuthForm } from "../auth-form";

export const metadata = { title: "Log in | SlotDesk" };

export default function Page(props: PageProps<"/login">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <LoginForm searchParams={props.searchParams} />
    </Suspense>
  );
}

async function LoginForm({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const [{ next }, { locale, t }] = await Promise.all([searchParams, getDictionary()]);
  return (
    <div lang={locale} className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.auth.loginTitle}</h1>
      <AuthForm mode="login" t={t.auth} next={next ? safeNextPath(next) : undefined} />
    </div>
  );
}

// Non-interactive placeholder, so nobody types into a form that is about to be replaced.
function FormSkeleton() {
  return <div aria-hidden className="h-72 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />;
}
