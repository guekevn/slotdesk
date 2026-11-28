export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6 py-24">
      <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">
        SlotDesk
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Online booking for salons and barbershops
      </h1>
      <p className="text-lg leading-8 text-zinc-600 dark:text-zinc-400">
        Customers book a free slot themselves. No double bookings, no
        spreadsheet, and the owner sees every booking and payment in one
        dashboard.
      </p>
    </main>
  );
}
