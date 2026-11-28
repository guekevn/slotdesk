import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { getMyBusinesses, getUser } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { removeMember, revokeInvitation } from "./actions";
import { InviteForm } from "./invite-form";

export const metadata = { title: "Dashboard | SlotDesk" };

export default function DashboardPage(props: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<main className="mx-auto max-w-3xl px-6 py-10 text-sm text-zinc-500">Loading dashboard…</main>}>
      <Dashboard searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Dashboard({ searchParams }: { searchParams: PageProps<"/dashboard">["searchParams"] }) {
  const user = await getUser();
  if (!user) redirect("/login?next=/dashboard");

  const businesses = await getMyBusinesses();
  if (businesses.length === 0) redirect("/onboarding");

  const { b } = await searchParams;
  const current = businesses.find((biz) => biz.slug === b) ?? businesses[0];
  const isOwner = current.role === "owner";

  const supabase = await createClient();
  const { data: members } = await supabase
    .from("memberships")
    .select("user_id, role, created_at")
    .eq("business_id", current.id)
    .order("created_at");
  const memberIds = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .in("id", memberIds);
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  const invitations = isOwner
    ? (
        await supabase
          .from("invitations")
          .select("id, email, token, expires_at")
          .eq("business_id", current.id)
          .is("accepted_at", null)
          .order("created_at")
      ).data ?? []
    : [];

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">SlotDesk</p>
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{current.name}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You are <span data-testid="my-role">{current.role}</span> · {user.email}
          </p>
        </div>
        <form action="/auth/signout" method="post">
          <button className="text-sm font-medium underline">Log out</button>
        </form>
      </header>

      {businesses.length > 1 && (
        <nav aria-label="Your businesses" className="flex flex-wrap gap-2 text-sm">
          {businesses.map((biz) => (
            <Link
              key={biz.id}
              href={`/dashboard?b=${biz.slug}`}
              className={`rounded-full border px-3 py-1 ${
                biz.id === current.id
                  ? "border-zinc-900 font-medium dark:border-zinc-50"
                  : "border-zinc-300 dark:border-zinc-700"
              }`}
            >
              {biz.name}
            </Link>
          ))}
        </nav>
      )}

      <Card title="Team">
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-label="Team members">
          {(members ?? []).map((m) => {
            const p = profileById.get(m.user_id);
            return (
              <li key={m.user_id} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium text-zinc-900 dark:text-zinc-50">{p?.full_name || p?.email}</p>
                  <p className="text-sm text-zinc-500">
                    {p?.email} · {m.role}
                  </p>
                </div>
                {isOwner && m.role === "staff" && (
                  <form action={removeMember}>
                    <input type="hidden" name="business_id" value={current.id} />
                    <input type="hidden" name="user_id" value={m.user_id} />
                    <button className="text-sm text-red-600 underline">Remove</button>
                  </form>
                )}
              </li>
            );
          })}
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

      <Card title="Next up">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Services, staff hours and the public booking page arrive in the next stage.
        </p>
        {isOwner && (
          <Link href="/onboarding?new=1" className="mt-3 inline-block text-sm underline">
            Add another business
          </Link>
        )}
      </Card>
    </main>
  );
}
