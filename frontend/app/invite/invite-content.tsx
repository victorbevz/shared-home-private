"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { apiFetch, ApiError, clearApiCache, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { Home } from "@/lib/types";

export default function InviteContent({ initialToken }: { initialToken: string }) {
  const router = useRouter();
  const [token, setToken] = useState(initialToken.trim());
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = token.trim();
    if (!value) {
      setError("Enter an invitation code.");
      return;
    }
    setBusy(true);
    setError(null);
    setHome(null);
    try {
      const joined = await apiFetch<Home>("/invites/accept", {
        method: "POST",
        body: jsonBody({ token: value }),
      });
      clearApiCache();
      setHome(joined);
      setToken("");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        await createClient().auth.signOut();
        clearApiCache();
        router.replace("/login?next=/invite");
        return;
      }
      setError(
        cause instanceof ApiError && cause.status === 404
          ? "This invitation code is not valid."
          : cause instanceof ApiError && cause.status === 409
            ? "This invitation has expired, was revoked, or was already used."
            : "Could not accept the invitation. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-6 px-5 py-10 sm:px-8">
      <header>
        <Link href="/dashboard" className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
          ← Dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Join a home</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Enter the invitation code shared with you to join an existing home.
        </p>
      </header>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {home ? (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <p className="font-semibold">You joined {home.name}.</p>
          <Link href={`/homes/${home.id}`} className="mt-2 inline-flex min-h-11 items-center font-medium underline">
            Open home settings
          </Link>
        </div>
      ) : (
        <form onSubmit={(event) => void accept(event)} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <label className="block text-sm font-medium">
            Invitation code
            <input
              value={token}
              onChange={(event) => setToken(event.target.value)}
              required
              autoComplete="off"
              className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 w-full rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Joining…" : "Join home"}
          </button>
        </form>
      )}
    </main>
  );
}
