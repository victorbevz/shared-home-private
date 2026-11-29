import Link from "next/link";

import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-5 py-12 sm:px-8">
      <header className="mb-8 space-y-2">
        <Link
          href="/"
          className="text-xs font-semibold uppercase tracking-widest text-emerald-700"
        >
          Shared Home
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">Welcome</h1>
        <p className="text-sm leading-6 text-slate-600">
          Sign in or create an account to continue.
        </p>
      </header>
      <LoginForm configured={configured} />
    </main>
  );
}
