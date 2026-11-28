import { Suspense } from "react";
import { AuthForm } from "../auth-form";
import { safeNextPath } from "@/lib/safe-next";

export const metadata = { title: "Log in | SlotDesk" };

export default function Page(props: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">Log in</h1>
      <Suspense fallback={<FormSkeleton />}>
        <FormWithNext searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function FormWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <AuthForm mode="login" next={next ? safeNextPath(next) : undefined} />;
}

// Non-interactive placeholder, so nobody types into a form that is about to be replaced.
function FormSkeleton() {
  return <div aria-hidden className="h-64 animate-pulse rounded-md bg-zinc-100 dark:bg-zinc-900" />;
}
