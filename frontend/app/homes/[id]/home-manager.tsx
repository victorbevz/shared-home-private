"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { Home, Invite, ListResponse, Member } from "@/lib/types";

type Me = { id: string; email: string | null };

export default function HomeManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("");
  const [timeZone, setTimeZone] = useState("");
  const [ttlHours, setTtlHours] = useState("168");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [homeData, meData, memberData, inviteData] = await Promise.all([
          apiFetch<Home>(`/homes/${homeId}`),
          apiFetch<Me>("/me"),
          apiFetch<ListResponse<Member>>(`/homes/${homeId}/members`),
          apiFetch<ListResponse<Invite>>(`/homes/${homeId}/invites`).catch(
            (cause: unknown) => {
              if (cause instanceof ApiError && cause.status === 403) {
                return { items: [], next_cursor: null };
              }
              throw cause;
            },
          ),
        ]);
        if (cancelled) return;
        setHome(homeData);
        setName(homeData.name);
        setCurrency(homeData.currency);
        setTimeZone(homeData.time_zone);
        setMembers(memberData.items);
        setInvites(inviteData.items);
        setIsOwner(
          memberData.items.some(
            (member) => member.user_id === meData.id && member.role === "owner",
          ),
        );
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof ApiError && cause.status === 401) {
          await createClient().auth.signOut();
          router.replace("/login");
          return;
        }
        setError(
          cause instanceof ApiError && cause.status === 404
            ? "Home not found or you are not a member."
            : "Could not load this home. Please try again.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt, homeId, router]);

  const run = useCallback(
    async (key: string, work: () => Promise<void>) => {
      setBusy(key);
      setError(null);
      setNotice(null);
      try {
        await work();
      } catch (cause) {
        setError(cause instanceof ApiError ? cause.message : "Request failed.");
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const saveSettings = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void run("settings", async () => {
        const updated = await apiFetch<Home>(`/homes/${homeId}`, {
          method: "PATCH",
          body: jsonBody({
            name: name.trim(),
            currency: currency.trim(),
            time_zone: timeZone.trim(),
          }),
        });
        setHome(updated);
        setNotice("Home settings saved.");
      });
    },
    [currency, homeId, name, run, timeZone],
  );

  const createInvite = useCallback(
    () => {
      void run("invite", async () => {
        const hours = Number(ttlHours);
        const invite = await apiFetch<Invite>(`/homes/${homeId}/invites`, {
          method: "POST",
          body: jsonBody({ ttl_hours: Number.isFinite(hours) ? hours : 168 }),
        });
        setNewToken(invite.token ?? null);
        setInvites((current) => [invite, ...current]);
      });
    },
    [homeId, run, ttlHours],
  );

  const copyInvite = useCallback(async (token: string) => {
    const link = `${window.location.origin}/invite?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Invitation link copied.");
    } catch {
      setNotice(link);
    }
  }, []);

  const revokeInvite = useCallback(
    (inviteId: string) => {
      if (!window.confirm("Revoke this invitation?")) return;
      void run(`revoke-${inviteId}`, async () => {
        await apiFetch<void>(`/homes/${homeId}/invites/${inviteId}`, {
          method: "DELETE",
        });
        setInvites((current) => current.filter((item) => item.id !== inviteId));
      });
    },
    [homeId, run],
  );

  const removeMember = useCallback(
    (memberId: string) => {
      if (!window.confirm("Remove this member from the home?")) return;
      void run(`remove-${memberId}`, async () => {
        await apiFetch<void>(`/homes/${homeId}/members/${memberId}`, {
          method: "DELETE",
        });
        setMembers((current) => current.filter((item) => item.id !== memberId));
      });
    },
    [homeId, run],
  );

  const leave = useCallback(() => {
    if (!window.confirm("Leave this home?")) return;
    void run("leave", async () => {
      await apiFetch<void>(`/homes/${homeId}/leave`, { method: "POST" });
      router.push("/dashboard");
      router.refresh();
    });
  }, [homeId, router, run]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
            ← Dashboard
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            {home?.name ?? "Home"}
          </h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href={`/homes/${homeId}/expenses`}
              className="inline-flex min-h-11 items-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white"
            >
              Expenses & balances
            </Link>
            <Link
              href={`/homes/${homeId}/shopping`}
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium"
            >
              Shopping list
            </Link>
            <Link
              href={`/homes/${homeId}/tasks`}
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium"
            >
              Tasks
            </Link>
          </div>
        </div>
        {home && !isOwner ? (
          <button
            type="button"
            onClick={leave}
            disabled={busy === "leave"}
            className="min-h-11 rounded-lg border border-red-300 px-4 text-sm font-medium text-red-700 disabled:opacity-60"
          >
            {busy === "leave" ? "Leaving…" : "Leave home"}
          </button>
        ) : null}
      </header>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
            className="ml-3 min-h-11 font-semibold underline"
          >
            Retry
          </button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="break-all rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-slate-600" aria-live="polite">Loading home…</p>
      ) : home ? (
        <>
          {isOwner ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-semibold">Home settings</h2>
              <form onSubmit={saveSettings} className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium sm:col-span-2">
                  Name
                  <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
                </label>
                <label className="text-sm font-medium">
                  Currency
                  <input value={currency} onChange={(event) => setCurrency(event.target.value)} required maxLength={8} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
                </label>
                <label className="text-sm font-medium">
                  Time zone
                  <input value={timeZone} onChange={(event) => setTimeZone(event.target.value)} required maxLength={64} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
                </label>
                <button type="submit" disabled={busy === "settings"} className="min-h-11 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60 sm:w-fit">
                  {busy === "settings" ? "Saving…" : "Save settings"}
                </button>
              </form>
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Members</h2>
            <ul className="mt-4 space-y-3">
              {members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                  <div className="text-sm">
                    <p className="font-medium">{member.display_name}</p>
                    <p className="text-xs capitalize text-slate-500">{member.role}{member.is_active ? "" : " · inactive"}</p>
                  </div>
                  {isOwner && member.role !== "owner" ? (
                    <button
                      type="button"
                      onClick={() => removeMember(member.id)}
                      disabled={busy === `remove-${member.id}`}
                      className="min-h-11 rounded-lg border border-red-300 px-4 text-sm font-medium text-red-700 disabled:opacity-60"
                    >
                      Remove
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {isOwner ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-semibold">Invitations</h2>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <label className="flex-1 text-sm font-medium">
                  Valid for (hours)
                  <input value={ttlHours} onChange={(event) => setTtlHours(event.target.value)} inputMode="numeric" min={1} max={720} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
                </label>
                <button type="button" onClick={createInvite} disabled={busy === "invite"} className="min-h-11 self-end rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60">
                  {busy === "invite" ? "Creating…" : "Create invitation"}
                </button>
              </div>
              {newToken ? (
                <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-sm font-medium">Share this link once:</p>
                  <button type="button" onClick={() => void copyInvite(newToken)} className="mt-2 min-h-11 break-all text-left text-sm text-emerald-800 underline">
                    {`${typeof window === "undefined" ? "" : window.location.origin}/invite?token=${encodeURIComponent(newToken)}`}
                  </button>
                </div>
              ) : null}
              <ul className="mt-4 space-y-3">
                {invites.map((invite) => (
                  <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                    <span className="text-slate-600">
                      Expires {new Date(invite.expires_at).toLocaleString()}
                      {invite.revoked_at ? " · revoked" : ""}
                      {invite.redeemed_at ? " · used" : ""}
                    </span>
                    {!invite.revoked_at && !invite.redeemed_at ? (
                      <button type="button" onClick={() => revokeInvite(invite.id)} disabled={busy === `revoke-${invite.id}`} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-medium disabled:opacity-60">
                        Revoke
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
