import { Suspense } from "react";
import { fmt } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { DEMO } from "@/lib/demo-seed";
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
  const [{ next, error }, { locale, t }] = await Promise.all([searchParams, getDictionary()]);
  return (
    <div lang={locale} className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.auth.loginTitle}</h1>
      {error === "link" && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {t.auth.errConfirmLink}
        </p>
      )}
      {process.env.NEXT_PUBLIC_DEMO_MODE === "1" && (
        <div className="rounded-md border border-dashed border-zinc-300 p-3 text-sm dark:border-zinc-700" data-testid="demo-login">
          <p className="font-medium">{t.demo.loginTitle}</p>
          <p className="text-zinc-600 dark:text-zinc-400">
            {fmt(t.demo.loginBody, { email: DEMO.owner.email, password: DEMO.password })}
          </p>
        </div>
      )}
      <AuthForm mode="login" t={t.auth} next={next ? safeNextPath(next) : undefined} />
    </div>
  );
}

// Non-interactive placeholder, so nobody types into a form that is about to be replaced.
function FormSkeleton() {
  return <div aria-hidden className="h-72 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />;
}
