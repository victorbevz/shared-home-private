import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Offline — Shared Home",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-4 px-5 py-12">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
        Shared Home
      </p>
      <h1 className="text-2xl font-semibold tracking-tight">You are offline</h1>
      <p className="text-sm leading-6 text-slate-600">
        Private home data is not stored offline. Reconnect to load your dashboard, expenses,
        shopping list, and tasks.
      </p>
      <Link
        href="/"
        className="inline-flex min-h-11 items-center self-start rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white"
      >
        Try again
      </Link>
    </main>
  );
}
