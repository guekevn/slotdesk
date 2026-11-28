import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 px-6 py-16">
      <Link href="/" className="text-sm font-medium uppercase tracking-widest text-zinc-500">
        SlotDesk
      </Link>
      {children}
    </main>
  );
}
