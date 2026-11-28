import { setLocale } from "@/i18n/actions";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/i18n";

/** Two small buttons (EN / ID). Works without JavaScript: it is a plain form. */
export function LanguageSwitcher({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={setLocale} className="flex items-center gap-1 text-xs" aria-label={label}>
      {LOCALES.map((l) => (
        <button
          key={l}
          name="locale"
          value={l}
          lang={l}
          aria-pressed={l === locale}
          title={LOCALE_NAMES[l]}
          className={`rounded px-2 py-1 font-medium uppercase ${
            l === locale
              ? "bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900"
              : "text-zinc-600 underline hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-50"
          }`}
        >
          {l}
          <span className="sr-only"> {LOCALE_NAMES[l]}</span>
        </button>
      ))}
    </form>
  );
}
