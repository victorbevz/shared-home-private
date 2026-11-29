"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { DashboardSummary, Home, ListResponse, Profile } from "@/lib/types";

const ACTIVE_HOME_KEY = "shared-home-active-home";

function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export default function DashboardContent() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [homes, setHomes] = useState<Home[]>([]);
  const [activeHomeId, setActiveHomeId] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [newHomeName, setNewHomeName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"profile" | "home" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [profileData, homesData] = await Promise.all([
          apiFetch<Profile>("/profile"),
          apiFetch<ListResponse<Home>>("/homes"),
        ]);
        if (cancelled) return;
        setProfile(profileData);
        setDisplayName(profileData.display_name);
        setHomes(homesData.items);
        const stored = window.localStorage.getItem(ACTIVE_HOME_KEY);
        const active =
          stored && homesData.items.some((home) => home.id === stored)
            ? stored
            : (homesData.items[0]?.id ?? null);
        setActiveHomeId(active);
        if (active) window.localStorage.setItem(ACTIVE_HOME_KEY, active);
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 401) {
          await createClient().auth.signOut();
          router.replace("/login");
          return;
        }
        setError("Could not load your account. Please try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt, router]);

  useEffect(() => {
    if (!activeHomeId) {
      setSummary(null);
      setSummaryError(null);
      return;
    }
    let cancelled = false;
    setSummary(null);
    setSummaryLoading(true);
    setSummaryError(null);
    apiFetch<DashboardSummary>(`/homes/${activeHomeId}/dashboard`)
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setSummary(null);
          setSummaryError(
            cause instanceof ApiError && cause.status === 404
              ? "Home not found or you are not a member."
              : "Could not load the home summary.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeHomeId, attempt]);

  const signOut = useCallback(async () => {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }, [router]);

  const selectHome = useCallback((id: string) => {
    setActiveHomeId(id);
    window.localStorage.setItem(ACTIVE_HOME_KEY, id);
  }, []);

  const saveProfile = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!displayName.trim()) {
        setError("Display name is required.");
        return;
      }
      setError(null);
      setBusy("profile");
      try {
        const updated = await apiFetch<Profile>("/profile", {
          method: "PATCH",
          body: jsonBody({ display_name: displayName.trim() }),
        });
        setProfile(updated);
      } catch (cause) {
        setError(cause instanceof ApiError ? cause.message : "Could not save your name.");
      } finally {
        setBusy(null);
      }
    },
    [displayName],
  );

  const createHome = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = newHomeName.trim();
      if (!name) {
        setError("Home name is required.");
        return;
      }
      setError(null);
      setBusy("home");
      try {
        const home = await apiFetch<Home>("/homes", {
          method: "POST",
          body: jsonBody({ name }),
        });
        const nextHomes = [home, ...homes];
        setHomes(nextHomes);
        setNewHomeName("");
        selectHome(home.id);
      } catch (cause) {
        setError(cause instanceof ApiError ? cause.message : "Could not create the home.");
      } finally {
        setBusy(null);
      }
    },
    [homes, newHomeName, selectHome],
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
            Shared Home
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Dashboard</h1>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-medium hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          Sign out
        </button>
      </header>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-600" aria-live="polite">
          Loading your homes…
        </p>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Your profile</h2>
            <form onSubmit={(event) => void saveProfile(event)} className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                Display name
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  required
                  maxLength={100}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <button
                type="submit"
                disabled={busy === "profile"}
                className="min-h-11 self-end rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy === "profile" ? "Saving…" : "Save"}
              </button>
            </form>
            {profile ? (
              <p className="mt-3 break-all text-xs text-slate-500">Account ID: {profile.id}</p>
            ) : null}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Homes</h2>
            {homes.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">You are not a member of any home yet. Create one or accept an invitation.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {homes.map((home) => (
                  <li
                    key={home.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <button
                      type="button"
                      onClick={() => selectHome(home.id)}
                      aria-pressed={activeHomeId === home.id}
                      className="min-h-11 text-left text-sm font-medium focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      {home.name}
                      {activeHomeId === home.id ? (
                        <span className="ml-2 text-xs font-normal text-emerald-700">Active</span>
                      ) : null}
                      <span className="block text-xs font-normal text-slate-500">
                        {home.currency} · {home.time_zone}
                      </span>
                    </button>
                    <Link
                      href={`/homes/${home.id}`}
                      className="inline-flex min-h-11 items-center rounded-lg bg-slate-900 px-4 text-sm font-medium text-white"
                    >
                      Manage
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={(event) => void createHome(event)} className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                New home name
                <input
                  value={newHomeName}
                  onChange={(event) => setNewHomeName(event.target.value)}
                  required
                  maxLength={200}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <button
                type="submit"
                disabled={busy === "home"}
                className="min-h-11 self-end rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy === "home" ? "Creating…" : "Create home"}
              </button>
            </form>
            <p className="mt-3 text-xs text-slate-500">
              Received an invitation? <Link href="/invite" className="font-medium text-emerald-700 underline">Enter your invite code</Link>.
            </p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Home summary</h2>
            {summaryLoading ? (
              <p className="mt-2 text-sm text-slate-600" aria-live="polite">Loading summary…</p>
            ) : summaryError ? (
              <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm text-red-700">
                <span>{summaryError}</span>
                <button
                  type="button"
                  onClick={() => setAttempt((value) => value + 1)}
                  className="min-h-11 rounded-lg border border-red-300 px-3 font-semibold"
                >
                  Retry
                </button>
              </div>
            ) : !activeHomeId ? (
              <p className="mt-2 text-sm text-slate-600">Create a home to see its summary.</p>
            ) : summary ? (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="min-w-0 rounded-lg border border-slate-200 p-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">Your balance</p>
                    <p className="mt-1 break-words text-lg font-semibold">
                      {formatMoney(summary.balance_minor, summary.currency)}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-slate-200 p-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">Expenses</p>
                    <p className="mt-1 break-words text-lg font-semibold">
                      {formatMoney(summary.total_expenses_minor, summary.currency)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Settled {formatMoney(summary.total_settlements_minor, summary.currency)} · {summary.settlement_count} payments
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-slate-200 p-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">Shopping</p>
                    <p className="mt-1 text-lg font-semibold">{summary.open_shopping_count} to buy</p>
                    <p className="mt-1 text-xs text-slate-500">{summary.purchased_shopping_count} bought</p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-slate-200 p-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">Tasks</p>
                    <p className="mt-1 text-lg font-semibold">
                      {summary.open_task_count} open
                      {summary.overdue_task_count ? (
                        <span className="ml-2 text-xs font-medium text-red-700">{summary.overdue_task_count} overdue</span>
                      ) : null}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {summary.completed_task_count}/{summary.task_total_count} done · {summary.upcoming_task_count} due within 7 days
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2" aria-label="Quick actions">
                  <Link href={`/homes/${summary.home_id}/expenses#expense-form`} className="inline-flex min-h-11 items-center rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white">
                    Add expense
                  </Link>
                  <Link href={`/homes/${summary.home_id}/expenses#settlement-form`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium">
                    Settle up
                  </Link>
                  <Link href={`/homes/${summary.home_id}/shopping#new-item`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium">
                    Add item
                  </Link>
                  <Link href={`/homes/${summary.home_id}/tasks#new-task`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium">
                    New task
                  </Link>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Shopping list</h3>
                      <Link href={`/homes/${summary.home_id}/shopping`} className="text-xs font-medium text-emerald-700 underline">
                        Open all
                      </Link>
                    </div>
                    {summary.shopping_items.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-600">Nothing to buy.</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {summary.shopping_items.map((item) => (
                          <li key={item.id} className="break-words">
                            {item.name}
                            {item.quantity ? <span className="text-slate-500"> · {item.quantity}</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Upcoming tasks</h3>
                      <Link href={`/homes/${summary.home_id}/tasks`} className="text-xs font-medium text-emerald-700 underline">
                        Open all
                      </Link>
                    </div>
                    {summary.tasks.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-600">No open tasks.</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {summary.tasks.map((task) => (
                          <li key={task.id} className="break-words">
                            {task.title}
                            {task.due_date ? (
                              <span className={`ml-2 text-xs ${task.is_overdue ? "font-semibold text-red-700" : "text-slate-500"}`}>
                                {task.due_date}{task.is_overdue ? " · overdue" : ""}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold">Member balances</h3>
                    {summary.balances.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-600">No members yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {summary.balances.map((balance) => (
                          <li key={balance.user_id} className="flex flex-wrap justify-between gap-2 break-words">
                            <span>{balance.display_name}{balance.is_active ? "" : " (inactive)"}</span>
                            <span className="font-medium">{formatMoney(balance.net_minor, summary.currency)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Recent activity</h3>
                      <Link href={`/homes/${summary.home_id}/expenses`} className="text-xs font-medium text-emerald-700 underline">
                        Expenses
                      </Link>
                    </div>
                    {summary.recent_activity.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-600">No activity yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {summary.recent_activity.map((activity) => (
                          <li key={`${activity.kind}-${activity.id}`} className="break-words">
                            <span className="text-xs uppercase text-slate-500">{activity.kind}: </span>
                            {activity.title}
                            <span className="ml-2 text-xs text-slate-500">{activity.at.slice(0, 10)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <p className="mt-4 text-xs text-slate-500">
                  Last settlement: {summary.last_settlement_at ? summary.last_settlement_at.slice(0, 10) : "none"} · {summary.member_count} active members
                </p>
              </>
            ) : null}
          </section>
        </>
      )}
    </main>
  );
}
