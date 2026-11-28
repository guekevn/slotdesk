import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { Card } from "@/components/ui";
import { getMembers } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { removeMember, revokeInvitation } from "./actions";
import { InviteForm } from "./invite-form";
import { DashboardFallback, DashboardShell, loadDashboard } from "./shell";

export const metadata = { title: "Team | SlotDesk" };

export default function TeamPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Team searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Team({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  const { user, businesses, current, isOwner } = await loadDashboard(searchParams, "/dashboard");
  const members = await getMembers(current.id);

  const supabase = await createClient();
  const invitations = isOwner
    ? ((
        await supabase
          .from("invitations")
          .select("id, email, token, expires_at")
          .eq("business_id", current.id)
          .is("accepted_at", null)
          .order("created_at")
      ).data ?? [])
    : [];

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <DashboardShell current={current} businesses={businesses} email={user.email ?? ""} active="/dashboard">
      <Card title="Team">
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-label="Team members">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between py-3">
              <div>
                <p className="font-medium text-zinc-900 dark:text-zinc-50">{m.name}</p>
                <p className="text-sm text-zinc-500">
                  {m.email} · {m.role}
                </p>
              </div>
              {isOwner && m.role === "staff" && (
                <form action={removeMember}>
                  <input type="hidden" name="business_id" value={current.id} />
                  <input type="hidden" name="user_id" value={m.userId} />
                  <button className="text-sm text-red-600 underline">Remove</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {isOwner && (
        <Card title="Invite staff">
          <InviteForm businessId={current.id} />
          {invitations.length > 0 && (
            <ul className="mt-5 flex flex-col gap-3" aria-label="Open invitations">
              {invitations.map((inv) => (
                <li key={inv.id} className="rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{inv.email}</span>
                    <form action={revokeInvitation}>
                      <input type="hidden" name="invitation_id" value={inv.id} />
                      <button className="text-red-600 underline">Revoke</button>
                    </form>
                  </div>
                  <p className="mt-1 text-zinc-500">Send this link (valid 7 days):</p>
                  <code data-testid="invite-link" className="block break-all text-xs">
                    {origin}/invite/{inv.token}
                  </code>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {isOwner && (
        <Link href="/onboarding?new=1" className="text-sm underline">
          Add another business
        </Link>
      )}
    </DashboardShell>
  );
}
