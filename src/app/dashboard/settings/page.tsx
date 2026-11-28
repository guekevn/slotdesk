import { Suspense } from "react";
import { Card } from "@/components/ui";
import { CURRENCIES } from "@/lib/format";
import { paymentsConfigured } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { DashboardFallback, DashboardShell, loadDashboard } from "../shell";
import { DepositForm } from "./deposit-form";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings | SlotDesk" };

export default function SettingsPage(props: PageProps<"/dashboard/settings">) {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Settings searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Settings({ searchParams }: { searchParams: PageProps<"/dashboard/settings">["searchParams"] }) {
  const { user, businesses, current, isOwner, locale, t } = await loadDashboard(searchParams, "/dashboard/settings");
  const supabase = await createClient();
  const { data: biz } = await supabase.from("businesses").select("deposit_percent").eq("id", current.id).single();

  const zones = Intl.supportedValuesOf("timeZone");
  const timezones = zones.includes(current.timezone) ? zones : [current.timezone, ...zones];

  return (
    <DashboardShell
      current={current}
      businesses={businesses}
      email={user.email ?? ""}
      active="/dashboard/settings"
      locale={locale}
      t={t}
    >
      {!isOwner && <p className="text-sm text-zinc-500">{t.settings.ownerOnly}</p>}
      <Card title={t.settings.title}>
        <SettingsForm
          businessId={current.id}
          name={current.name}
          timezone={current.timezone}
          currency={current.currency}
          timezones={timezones}
          currencies={CURRENCIES}
          editable={isOwner}
          t={t.settings}
          common={t.common}
        />
      </Card>
      {isOwner && (
        <Card title={t.services.depositTitle}>
          <DepositForm
            businessId={current.id}
            percent={biz?.deposit_percent ?? 0}
            paymentsReady={paymentsConfigured()}
            t={t.services}
            common={t.common}
          />
        </Card>
      )}
    </DashboardShell>
  );
}
