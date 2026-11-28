import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { getMembers } from "@/lib/data";
import { fmt } from "@/i18n";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { DashboardFallback, DashboardShell, loadDashboard } from "../shell";
import { setServiceActive } from "./actions";
import { DepositForm } from "./deposit-form";
import { ServiceForm } from "./service-form";
import { paymentsConfigured } from "@/lib/payments";

export const metadata = { title: "Services | SlotDesk" };

export default function ServicesPage(props: PageProps<"/dashboard/services">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Services searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Services({ searchParams }: { searchParams: PageProps<"/dashboard/services">["searchParams"] }) {
  const { user, businesses, current, isOwner, locale, t } = await loadDashboard(searchParams, "/dashboard/services");
  const members = await getMembers(current.id);
  const nameById = new Map(members.map((m) => [m.userId, m.name]));

  const supabase = await createClient();
  const { data: bizRow } = await supabase.from("businesses").select("deposit_percent").eq("id", current.id).single();
  const [{ data: services }, { data: links }] = await Promise.all([
    supabase
      .from("services")
      .select("id, name, duration_minutes, price_cents, active")
      .eq("business_id", current.id)
      .order("active", { ascending: false })
      .order("name"),
    supabase.from("staff_services").select("service_id, user_id").eq("business_id", current.id),
  ]);
  const staffFor = (serviceId: string) =>
    (links ?? []).filter((l) => l.service_id === serviceId).map((l) => l.user_id as string);

  return (
    <DashboardShell current={current} businesses={businesses} email={user.email ?? ""} active="/dashboard/services" locale={locale} t={t}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t.services.publicPage}{" "}
        <Link href={`/book/${current.slug}`} className="font-medium underline" target="_blank">
          /book/{current.slug}
        </Link>{" "}
        {t.services.publicHint}
      </p>
      {isOwner && (
        <Card title={t.services.depositTitle}>
          <DepositForm
            businessId={current.id}
            percent={bizRow?.deposit_percent ?? 0}
            paymentsReady={paymentsConfigured()}
            t={t.services}
            common={t.common}
          />
        </Card>
      )}
      {isOwner && (
        <section className="rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-zinc-50">{t.services.addTitle}</h2>
          <ServiceForm businessId={current.id} currency={current.currency} members={members} t={t.services} common={t.common} />
        </section>
      )}

      <Card title={t.services.listTitle}>
        {(services ?? []).length === 0 ? (
          <p className="text-sm text-zinc-500">{t.services.none}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-zinc-200 dark:divide-zinc-800" aria-label={t.services.listTitle}>
            {(services ?? []).map((s) => (
              <li key={s.id} className={`flex flex-col gap-3 py-4 ${s.active ? "" : "opacity-60"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium text-zinc-900 dark:text-zinc-50">
                      {s.name} {!s.active && <span className="text-xs text-zinc-500">{t.services.archived}</span>}
                    </p>
                    <p className="text-sm text-zinc-500">
                      {fmt(t.services.minutesShort, { n: s.duration_minutes })} · {formatPrice(s.price_cents, current.currency, locale)} ·{" "}
                      {staffFor(s.id)
                        .map((id) => nameById.get(id))
                        .join(", ") || t.services.nobody}
                    </p>
                  </div>
                  {isOwner && (
                    <form action={setServiceActive}>
                      <input type="hidden" name="service_id" value={s.id} />
                      <input type="hidden" name="active" value={String(!s.active)} />
                      <button className="text-sm underline">{s.active ? t.services.archive : t.services.restore}</button>
                    </form>
                  )}
                </div>
                {isOwner && s.active && (
                  <details>
                    <summary className="cursor-pointer text-sm underline">{t.services.edit}</summary>
                    <div className="mt-3">
                      <ServiceForm
                        businessId={current.id}
                        currency={current.currency}
                        members={members}
                        service={s}
                        assigned={staffFor(s.id)}
                        t={t.services}
                        common={t.common}
                      />
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </DashboardShell>
  );
}
