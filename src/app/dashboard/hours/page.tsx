import { Suspense } from "react";
import { Card } from "@/components/ui";
import { getMembers } from "@/lib/data";
import { toFormValues, type HoursRow } from "@/lib/hours";
import { createClient } from "@/lib/supabase/server";
import { DashboardFallback, DashboardShell, loadDashboard } from "../shell";
import { HoursForm } from "./hours-form";

export const metadata = { title: "Working hours | SlotDesk" };

export default function HoursPage(props: PageProps<"/dashboard/hours">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Hours searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Hours({ searchParams }: { searchParams: PageProps<"/dashboard/hours">["searchParams"] }) {
  const { user, businesses, current, isOwner } = await loadDashboard(searchParams, "/dashboard/hours");
  const members = await getMembers(current.id);

  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("working_hours")
    .select("user_id, weekday, start_minute, end_minute")
    .eq("business_id", current.id);

  // Your own schedule first.
  const ordered = [...members].sort((a, b) => Number(b.userId === user.id) - Number(a.userId === user.id));

  return (
    <DashboardShell current={current} businesses={businesses} email={user.email ?? ""} active="/dashboard/hours">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Times are in the business time zone ({current.timezone}). Customers can only book inside these hours.
      </p>
      {ordered.map((m) => (
        <Card key={m.userId} title={m.userId === user.id ? `${m.name} (you)` : m.name}>
          <HoursForm
            businessId={current.id}
            userId={m.userId}
            name={m.name}
            editable={isOwner || m.userId === user.id}
            values={toFormValues(((rows ?? []) as (HoursRow & { user_id: string })[]).filter((r) => r.user_id === m.userId))}
          />
        </Card>
      ))}
    </DashboardShell>
  );
}
