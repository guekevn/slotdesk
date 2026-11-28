import Link from "next/link";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Button } from "@/components/ui";
import { fmt, type Locale } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { getUser } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { acceptInvitation } from "./actions";

export const metadata = { title: "Invitation | SlotDesk" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type InvitationInfo = { business_name: string; email: string; expired: boolean; accepted: boolean };

function Shell({ children, locale, switcher }: { children: React.ReactNode; locale?: Locale; switcher?: React.ReactNode }) {
  return (
    <main lang={locale} className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 px-6 py-16">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">SlotDesk</p>
        {switcher}
      </div>
      {children}
    </main>
  );
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <Suspense
      fallback={
        <Shell>
          <p className="text-sm text-zinc-500">Loading…</p>
        </Shell>
      }
    >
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
  const [{ token }, { error }, user, { locale, t }] = await Promise.all([
    params,
    searchParams,
    getUser(),
    getDictionary(),
  ]);
  const here = `/invite/${token}`;
  const shell = (body: React.ReactNode) => (
    <Shell locale={locale} switcher={<LanguageSwitcher locale={locale} label={t.common.language} />}>
      {body}
    </Shell>
  );

  if (!user) {
    return shell(
      <>
        <h1 className="text-2xl font-semibold">{t.invite.invitedTitle}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">{t.invite.invitedBody}</p>
        <div className="flex gap-4">
          <Link className="underline" href={`/signup?next=${encodeURIComponent(here)}`}>
            {t.auth.createAccount}
          </Link>
          <Link className="underline" href={`/login?next=${encodeURIComponent(here)}`}>
            {t.auth.logIn}
          </Link>
        </div>
      </>,
    );
  }

  let invitation: InvitationInfo | null = null;
  if (UUID.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("get_invitation", { p_token: token }).maybeSingle<InvitationInfo>();
    invitation = data;
  }

  if (!invitation || invitation.expired || invitation.accepted) {
    return shell(
      <>
        <h1 className="text-2xl font-semibold">{t.invite.invalidTitle}</h1>
        <p className="text-zinc-600 dark:text-zinc-400">{t.invite.invalidBody}</p>
      </>,
    );
  }

  const wrongEmail = invitation.email !== user.email?.toLowerCase();
  return shell(
    <>
      <h1 className="text-2xl font-semibold">{fmt(t.invite.joinTitle, { business: invitation.business_name })}</h1>
      {wrongEmail ? (
        <p role="alert" className="text-red-700 dark:text-red-300">
          {fmt(t.invite.wrongEmail, { invited: invitation.email, current: user.email ?? "" })}
        </p>
      ) : (
        <form action={acceptInvitation} className="flex flex-col gap-3">
          <input type="hidden" name="token" value={token} />
          {error && (
            <p role="alert" className="text-red-700">
              {t.invite.acceptError}
            </p>
          )}
          <Button type="submit">{t.invite.accept}</Button>
        </form>
      )}
    </>,
  );
}
