import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui";
import { getUser } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { acceptInvitation } from "./actions";

export const metadata = { title: "Invitation | SlotDesk" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type InvitationInfo = { business_name: string; email: string; expired: boolean; accepted: boolean };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">SlotDesk</p>
      {children}
    </main>
  );
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <Suspense fallback={<Shell><p className="text-sm text-zinc-500">Loading invitation…</p></Shell>}>
      <Invite params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Invite({
  params,
  searchParams,
}: {
  params: PageProps<"/invite/[token]">["params"];
  searchParams: PageProps<"/invite/[token]">["searchParams"];
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const user = await getUser();
  const here = `/invite/${token}`;

  if (!user) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">You have been invited</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Create an account or log in with the email address the invitation was sent to.
        </p>
        <div className="flex gap-4">
          <Link className="underline" href={`/signup?next=${encodeURIComponent(here)}`}>
            Create account
          </Link>
          <Link className="underline" href={`/login?next=${encodeURIComponent(here)}`}>
            Log in
          </Link>
        </div>
      </Shell>
    );
  }

  let invitation: InvitationInfo | null = null;
  if (UUID.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("get_invitation", { p_token: token }).maybeSingle<InvitationInfo>();
    invitation = data;
  }

  if (!invitation || invitation.expired || invitation.accepted) {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold">Invitation not valid</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          It was already used, revoked or has expired. Ask the owner for a new link.
        </p>
      </Shell>
    );
  }

  const wrongEmail = invitation.email !== user.email?.toLowerCase();
  return (
    <Shell>
      <h1 className="text-2xl font-semibold">Join {invitation.business_name}</h1>
      {wrongEmail ? (
        <p role="alert" className="text-red-700 dark:text-red-300">
          This invitation is for {invitation.email}, but you are logged in as {user.email}. Log out and use the
          invited email.
        </p>
      ) : (
        <form action={acceptInvitation} className="flex flex-col gap-3">
          <input type="hidden" name="token" value={token} />
          {error && (
            <p role="alert" className="text-red-700">
              Could not accept the invitation. Try again.
            </p>
          )}
          <Button type="submit">Accept and join as staff</Button>
        </form>
      )}
    </Shell>
  );
}
