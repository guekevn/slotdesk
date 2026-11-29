import { Link } from "@/components/navigation-progress";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getDictionary } from "@/i18n/server";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 px-6 py-16">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm font-medium uppercase tracking-widest text-zinc-500">
          SlotDesk
        </Link>
        <Suspense fallback={null}>
          <Switcher />
        </Suspense>
      </div>
      {children}
    </main>
  );
}

async function Switcher() {
  const { locale, t } = await getDictionary();
  return <LanguageSwitcher locale={locale} label={t.common.language} />;
}
