import { Link } from "@/components/navigation-progress";
import { redirect } from "next/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { INTL_LOCALE, type Dictionary, type Locale } from "@/i18n";
import { getDictionary } from "@/i18n/server";
import { getMyBusinesses, getUser, type MyBusiness } from "@/lib/data";
import { Loading } from "@/components/ui";
import { assistantConfigured } from "@/lib/assistant/model";
import { AssistantPanel } from "./assistant-panel";

const TABS = [
  { href: "/dashboard", key: "bookings" },
  { href: "/dashboard/team", key: "team" },
  { href: "/dashboard/services", key: "services" },
  { href: "/dashboard/hours", key: "hours" },
  { href: "/dashboard/settings", key: "settings" },
] as const;

type TabHref = (typeof TABS)[number]["href"];

/** Signed-in user, their language, and the business picked with ?b=slug (first one by default). */
export async function loadDashboard(searchParams: Promise<Record<string, string | string[] | undefined>>, path: TabHref) {
  const user = await getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  const [businesses, { b }, { locale, t }] = await Promise.all([getMyBusinesses(), searchParams, getDictionary()]);
  if (businesses.length === 0) redirect("/onboarding");
  const current = businesses.find((biz) => biz.slug === b) ?? businesses[0];
  return { user, businesses, current, isOwner: current.role === "owner", locale, t };
}

export function DashboardShell({
  current,
  businesses,
  email,
  active,
  locale,
  t,
  children,
}: {
  current: MyBusiness;
  businesses: MyBusiness[];
  email: string;
  active: TabHref;
  locale: Locale;
  t: Dictionary;
  children: React.ReactNode;
}) {
  const assistant = assistantConfigured();
  return (
    <main lang={locale} className={`mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-10 ${assistant ? "pb-24" : "pb-10"}`}>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">SlotDesk</p>
          <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">{current.name}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t.dash.youAre} <span data-testid="my-role">{t.roles[current.role]}</span> · {email}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <LanguageSwitcher locale={locale} label={t.common.language} />
          <form action="/auth/signout" method="post">
            <button className="text-sm font-medium underline">{t.common.logOut}</button>
          </form>
        </div>
      </header>

      {businesses.length > 1 && (
        <nav aria-label={t.dash.businesses} className="flex flex-wrap gap-2 text-sm">
          {businesses.map((biz) => (
            <Link
              key={biz.id}
              href={`${active}?b=${biz.slug}`}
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

      <nav aria-label="Dashboard" className="-mx-6 flex gap-1 overflow-x-auto border-b border-zinc-200 px-6 dark:border-zinc-800">
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={`${tab.href}?b=${current.slug}`}
            aria-current={tab.href === active ? "page" : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
              tab.href === active
                ? "border-zinc-900 text-zinc-900 dark:border-zinc-50 dark:text-zinc-50"
                : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-50"
            }`}
          >
            {t.dash.tabs[tab.key]}
          </Link>
        ))}
      </nav>

      {children}

      {/* key: a business switch starts a separate conversation (each is stored per business).
          Without an API key (or the test model) there is no assistant to show. */}
      {assistant && (
        <AssistantPanel
          key={current.id}
          businessId={current.id}
          isOwner={current.role === "owner"}
          intlLocale={INTL_LOCALE[locale]}
          t={{
            assistant: t.assistant,
            bookings: {
              status: t.bookings.status,
              errTaken: t.bookings.errTaken,
              errTransition: t.bookings.errTransition,
              errNotAllowed: t.bookings.errNotAllowed,
              errGeneric: t.bookings.errGeneric,
            },
          }}
        />
      )}
    </main>
  );
}

export function DashboardFallback() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <Loading />
    </main>
  );
}
