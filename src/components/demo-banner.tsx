import { Link } from "@/components/navigation-progress";
import { getDictionary } from "@/i18n/server";
import { DEMO } from "@/lib/demo-seed";

/** Shown on the public demo deployment only (NEXT_PUBLIC_DEMO_MODE=1). */
export async function DemoBanner() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "1") return null;
  const { locale, t } = await getDictionary();
  return (
    <div
      lang={locale}
      role="note"
      className="bg-amber-100 px-4 py-2 text-center text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      {t.demo.banner}{" "}
      <Link href={`/book/${DEMO.slug}`} className="font-medium underline">
        {t.demo.tryBooking}
      </Link>
    </div>
  );
}
