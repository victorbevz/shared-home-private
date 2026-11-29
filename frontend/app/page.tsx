import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-8 px-5 py-12 sm:px-8">
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
          Shared Home
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Everything your home shares, in one place.
        </h1>
        <p className="text-base leading-7 text-slate-600">
          Track shared expenses, shopping, and chores with the people you live
          with. This first release sets up the foundation.
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-lg bg-emerald-700 px-5 text-base font-semibold text-white hover:bg-emerald-800"
          >
            Sign in
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-5 text-base font-medium hover:bg-slate-100"
          >
            Dashboard
          </Link>
        </div>
      </header>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold">Getting started</h2>
        <p className="mt-2 break-words text-sm leading-6 text-slate-600">
          The API is available at{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
            /api/v1/health
          </code>
          .
        </p>
      </section>
    </main>
  );
}
