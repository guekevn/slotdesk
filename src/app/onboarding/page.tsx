import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getMyBusinesses } from "@/lib/data";
import { OnboardingForm } from "./onboarding-form";

export const metadata = { title: "Set up your business | SlotDesk" };

export default function OnboardingPage(props: PageProps<"/onboarding">) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-6 py-16">
      <div>
        <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">Set up your business</h1>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">
          You will be the owner. You can invite your staff next.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Gate searchParams={props.searchParams}>
          <OnboardingForm />
        </Gate>
      </Suspense>
    </main>
  );
}

// Sends users who already own or work at a business to the dashboard,
// unless they explicitly asked to add another one.
async function Gate({
  searchParams,
  children,
}: {
  searchParams: PageProps<"/onboarding">["searchParams"];
  children: React.ReactNode;
}) {
  const { new: wantsAnother } = await searchParams;
  const businesses = await getMyBusinesses();
  if (businesses.length > 0 && !wantsAnother) redirect("/dashboard");
  return children;
}
