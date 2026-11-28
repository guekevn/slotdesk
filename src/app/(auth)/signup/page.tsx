import { Suspense } from "react";
import { getDictionary } from "@/i18n/server";
import { safeNextPath } from "@/lib/safe-next";
import { AuthForm } from "../auth-form";

export const metadata = { title: "Create account | SlotDesk" };

export default function Page(props: PageProps<"/signup">) {
  return (
    <Suspense fallback={<FormSkeleton />}>
      <SignupForm searchParams={props.searchParams} />
    </Suspense>
  );
}

async function SignupForm({ searchParams }: { searchParams: PageProps<"/signup">["searchParams"] }) {
  const [{ next }, { locale, t }] = await Promise.all([searchParams, getDictionary()]);
  return (
    <div lang={locale} className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{t.auth.signupTitle}</h1>
      <AuthForm mode="signup" t={t.auth} next={next ? safeNextPath(next) : undefined} />
    </div>
  );
}

// Non-interactive placeholder, so nobody types into a form that is about to be replaced.
function FormSkeleton() {
  return <div aria-hidden className="h-80 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />;
}
