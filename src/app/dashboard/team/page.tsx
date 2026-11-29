import { Link } from "@/components/navigation-progress";
import { Suspense } from "react";
import { headers } from "next/headers";
import { Card } from "@/components/ui";
import { getMembers } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { revokeInvitation } from "./actions";
import { InviteForm } from "./invite-form";
import { RemoveMemberButton } from "./remove-member-button";
import { DashboardFallback, DashboardShell, loadDashboard } from "../shell";

export const metadata = { title: "Team | SlotDesk" };

export default function TeamPage(props: PageProps<"/dashboard/team">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Team searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Team({ searchParams }: { searchParams: PageProps<"/dashboard/team">["searchParams"] }) {
  const { user, businesses, current, isOwner, locale, t } = await loadDashboard(searchParams, "/dashboard/team");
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
    <DashboardShell current={current} businesses={businesses} email={user.email ?? ""} active="/dashboard/team" locale={locale} t={t}>
      <Card title={t.team.title}>
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-label={t.team.members}>
          {members.map((m) => (
            <li key={m.userId} className="flex items-center justify-between py-3">
              <div>
                <p className="font-medium text-zinc-900 dark:text-zinc-50">{m.name}</p>
                <p className="text-sm text-zinc-500">
                  {m.email} · {t.roles[m.role]}
                </p>
              </div>
              {isOwner && m.role === "staff" && (
                <RemoveMemberButton businessId={current.id} userId={m.userId} name={m.name} t={t.team} />
              )}
            </li>
          ))}
        </ul>
      </Card>

      {isOwner && (
        <Card title={t.team.inviteTitle}>
          <InviteForm businessId={current.id} t={t.team} />
          {invitations.length > 0 && (
            <ul className="mt-5 flex flex-col gap-3" aria-label={t.team.openInvites}>
              {invitations.map((inv) => (
                <li key={inv.id} className="rounded-md bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{inv.email}</span>
                    <form action={revokeInvitation}>
                      <input type="hidden" name="invitation_id" value={inv.id} />
                      <button className="text-red-600 underline">{t.team.revoke}</button>
                    </form>
                  </div>
                  <p className="mt-1 text-zinc-500">{t.team.sendLink}</p>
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
          {t.team.addBusiness}
        </Link>
      )}
    </DashboardShell>
  );
}
