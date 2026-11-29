import { Link } from "@/components/navigation-progress";
import { Suspense } from "react";
import { LanguageSwitcher } from "@/components/language-switcher";
import { dictionaryFor, type Dictionary, type Locale } from "@/i18n";
import { getDictionary } from "@/i18n/server";

export default function Home() {
  return (
    // The English version is the static shell; the visitor's language streams in.
    <Suspense fallback={<HomeContent locale="en" t={dictionaryFor("en")} />}>
      <LocalizedHome />
    </Suspense>
  );
}

async function LocalizedHome() {
  const { locale, t } = await getDictionary();
  return <HomeContent locale={locale} t={t} />;
}

function HomeContent({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <main lang={locale} className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-24">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">{t.home.eyebrow}</p>
        <LanguageSwitcher locale={locale} label={t.common.language} />
      </div>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">{t.home.title}</h1>
      <p className="text-lg leading-8 text-zinc-600 dark:text-zinc-400">{t.home.body}</p>
      <div className="flex gap-4">
        <Link
          href="/signup"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-50 dark:text-zinc-900"
        >
          {t.home.start}
        </Link>
        <Link href="/login" className="px-4 py-2 text-sm font-medium underline">
          {t.home.logIn}
        </Link>
      </div>
    </main>
  );
}
