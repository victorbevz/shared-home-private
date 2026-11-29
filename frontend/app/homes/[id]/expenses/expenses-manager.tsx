"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type {
  BalanceSummary,
  Expense,
  Home,
  ListResponse,
  Settlement,
} from "@/lib/types";

type Me = { id: string; email: string | null };

type ExpenseFields = {
  title: string;
  description: string;
  category: string;
  amount: string;
  payer_id: string;
  spent_on: string;
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyExpense(payerId = ""): ExpenseFields {
  return {
    title: "",
    description: "",
    category: "",
    amount: "",
    payer_id: payerId,
    spent_on: today(),
  };
}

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

export default function ExpensesManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [balances, setBalances] = useState<BalanceSummary | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [fields, setFields] = useState<ExpenseFields>(emptyExpense());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recipientId, setRecipientId] = useState("");
  const [settleAmount, setSettleAmount] = useState("");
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
        const [homeData, balanceData, expenseData, settlementData, meData] =
          await Promise.all([
            apiFetch<Home>(`/homes/${homeId}`),
            apiFetch<BalanceSummary>(`/homes/${homeId}/balances`),
            apiFetch<ListResponse<Expense>>(`/homes/${homeId}/expenses`),
            apiFetch<ListResponse<Settlement>>(`/homes/${homeId}/settlements`),
            apiFetch<Me>("/me"),
          ]);
        if (cancelled) return;
        setHome(homeData);
        setBalances(balanceData);
        setExpenses(expenseData.items);
        setSettlements(settlementData.items);
        setMe(meData);
        setFields((current) =>
          current.payer_id ? current : { ...current, payer_id: meData.id },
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
            : "Could not load expenses. Please try again.",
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
    async (key: string, work: () => Promise<void>, success?: string) => {
      setBusy(key);
      setError(null);
      setNotice(null);
      try {
        await work();
        if (success) setNotice(success);
        setAttempt((value) => value + 1);
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) {
          await createClient().auth.signOut();
          router.replace("/login");
          return;
        }
        setError(cause instanceof ApiError ? cause.message : "Request failed.");
      } finally {
        setBusy(null);
      }
    },
    [router],
  );

  const submitExpense = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const amount = Number(fields.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setError("Enter an amount greater than zero.");
        return;
      }
      const body = {
        title: fields.title.trim(),
        description: fields.description.trim() || null,
        category: fields.category.trim() || null,
        amount_minor: Math.round(amount * 100),
        payer_id: fields.payer_id || undefined,
        spent_on: fields.spent_on,
      };
      const editing = editingId;
      void run(
        editing ? `expense-edit-${editing}` : "expense-create",
        async () => {
          await apiFetch(
            editing ? `/homes/${homeId}/expenses/${editing}` : `/homes/${homeId}/expenses`,
            {
              method: editing ? "PATCH" : "POST",
              headers: editing ? undefined : { "Idempotency-Key": crypto.randomUUID() },
              body: jsonBody(body),
            },
          );
          setFields(emptyExpense(me?.id ?? ""));
          setEditingId(null);
        },
        editing ? "Expense updated." : "Expense added and split equally.",
      );
    },
    [editingId, fields, homeId, me, run],
  );

  const editExpense = useCallback((expense: Expense) => {
    setEditingId(expense.id);
    setFields({
      title: expense.title,
      description: expense.description ?? "",
      category: expense.category ?? "",
      amount: (expense.amount_minor / 100).toFixed(2),
      payer_id: expense.payer_id,
      spent_on: expense.spent_on,
    });
    setError(null);
    setNotice(null);
  }, []);

  const deleteExpense = useCallback(
    (expenseId: string) => {
      if (!window.confirm("Delete this expense?")) return;
      void run(`expense-delete-${expenseId}`, async () => {
        await apiFetch<void>(`/homes/${homeId}/expenses/${expenseId}`, {
          method: "DELETE",
        });
      }, "Expense deleted.");
    },
    [homeId, run],
  );

  const createSettlement = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const amount = Number(settleAmount);
      if (!recipientId || !Number.isFinite(amount) || amount <= 0) {
        setError("Choose a recipient and enter an amount greater than zero.");
        return;
      }
      void run(
        "settlement-create",
        async () => {
          await apiFetch(`/homes/${homeId}/settlements`, {
            method: "POST",
            headers: { "Idempotency-Key": crypto.randomUUID() },
            body: jsonBody({
              recipient_id: recipientId,
              amount_minor: Math.round(amount * 100),
            }),
          });
          setRecipientId("");
          setSettleAmount("");
        },
        "Payment recorded.",
      );
    },
    [homeId, recipientId, run, settleAmount],
  );

  const deleteSettlement = useCallback(
    (settlementId: string) => {
      if (!window.confirm("Remove this payment?")) return;
      void run(`settlement-delete-${settlementId}`, async () => {
        await apiFetch<void>(`/homes/${homeId}/settlements/${settlementId}`, {
          method: "DELETE",
        });
      }, "Payment removed.");
    },
    [homeId, run],
  );

  const currency = home?.currency ?? "PLN";
  const activeMembers = (balances?.items ?? []).filter((item) => item.is_active);
  const names = new Map((balances?.items ?? []).map((item) => [item.user_id, item.display_name]));
  const nameOf = (userId: string) => names.get(userId) ?? "Former member";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-6 px-5 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/homes/${homeId}`} className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
            ← Home settings
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Expenses & balances
          </h1>
        </div>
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
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-slate-600" aria-live="polite">Loading expenses…</p>
      ) : home ? (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Overview</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <p className="rounded-lg bg-slate-50 p-3 text-sm">
                <span className="block text-slate-500">Total expenses</span>
                <strong className="text-base">{formatMoney(balances?.total_expenses_minor ?? 0, currency)}</strong>
              </p>
              <p className="rounded-lg bg-slate-50 p-3 text-sm">
                <span className="block text-slate-500">Recorded payments</span>
                <strong className="text-base">{formatMoney(balances?.total_settlements_minor ?? 0, currency)}</strong>
              </p>
              <p className="rounded-lg bg-slate-50 p-3 text-sm">
                <span className="block text-slate-500">Members</span>
                <strong className="text-base">{balances?.member_count ?? 0}</strong>
              </p>
            </div>
            <ul className="mt-4 space-y-2">
              {(balances?.items ?? []).map((item) => (
                <li key={item.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                  <span className="font-medium">
                    {item.display_name}
                    {item.is_active ? "" : " · inactive"}
                  </span>
                  <span className={item.net_minor > 0 ? "text-emerald-700" : item.net_minor < 0 ? "text-red-700" : "text-slate-600"}>
                    {item.net_minor > 0 ? "gets back " : item.net_minor < 0 ? "owes " : "settled "}
                    {formatMoney(Math.abs(item.net_minor), currency)}
                  </span>
                </li>
              ))}
            </ul>
            {(balances?.suggestions.length ?? 0) > 0 ? (
              <div className="mt-4">
                <h3 className="text-sm font-semibold">Suggested payments</h3>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {(balances?.suggestions ?? []).map((suggestion, index) => (
                    <li key={`${suggestion.from_user_id}-${suggestion.to_user_id}-${index}`}>
                      {nameOf(suggestion.from_user_id)} → {nameOf(suggestion.to_user_id)}:{" "}
                      {formatMoney(suggestion.amount_minor, currency)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-600">All balances are settled.</p>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">
              {editingId ? "Edit expense" : "Add expense"}
            </h2>
            <form id="expense-form" onSubmit={submitExpense} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium sm:col-span-2">
                Title
                <input value={fields.title} onChange={(event) => setFields({ ...fields, title: event.target.value })} required maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
              </label>
              <label className="text-sm font-medium">
                Amount
                <input value={fields.amount} onChange={(event) => setFields({ ...fields, amount: event.target.value })} inputMode="decimal" min="0.01" step="0.01" required className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
              </label>
              <label className="text-sm font-medium">
                Date
                <input type="date" value={fields.spent_on} onChange={(event) => setFields({ ...fields, spent_on: event.target.value })} required className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
              </label>
              <label className="text-sm font-medium">
                Paid by
                <select value={fields.payer_id} onChange={(event) => setFields({ ...fields, payer_id: event.target.value })} required className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base">
                  <option value="">Select a member</option>
                  {activeMembers.map((member) => (
                    <option key={member.user_id} value={member.user_id}>{member.display_name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Category
                <input value={fields.category} onChange={(event) => setFields({ ...fields, category: event.target.value })} maxLength={50} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                Description
                <textarea value={fields.description} onChange={(event) => setFields({ ...fields, description: event.target.value })} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base" />
              </label>
              <div className="flex flex-wrap gap-3 sm:col-span-2">
                <button type="submit" disabled={busy !== null} className="min-h-11 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60">
                  {busy?.startsWith("expense") ? "Saving…" : editingId ? "Save changes" : "Add expense"}
                </button>
                {editingId ? (
                  <button type="button" onClick={() => { setEditingId(null); setFields(emptyExpense(me?.id ?? "")); }} className="min-h-11 rounded-lg border border-slate-300 px-5 text-sm font-medium">
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
            <p className="mt-3 text-xs text-slate-500">
              shortcut: amounts are split equally among active members; custom shares are not in Phase 2.
            </p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Expense history</h2>
            {expenses.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">No expenses recorded yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {expenses.map((expense) => (
                  <li key={expense.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">{expense.title}</p>
                        <p className="text-xs text-slate-500">
                          {expense.spent_on} · {nameOf(expense.payer_id)} paid
                          {expense.category ? ` · ${expense.category}` : ""}
                        </p>
                        {expense.description ? <p className="mt-1 break-words text-sm text-slate-600">{expense.description}</p> : null}
                      </div>
                      <strong className="text-base">{formatMoney(expense.amount_minor, expense.currency)}</strong>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => editExpense(expense)} disabled={busy !== null} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-medium disabled:opacity-60">
                        Edit
                      </button>
                      <button type="button" onClick={() => deleteExpense(expense.id)} disabled={busy !== null} className="min-h-11 rounded-lg border border-red-300 px-3 text-sm font-medium text-red-700 disabled:opacity-60">
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">Settle up</h2>
            <form id="settlement-form" onSubmit={createSettlement} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Pay to
                <select value={recipientId} onChange={(event) => setRecipientId(event.target.value)} required className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base">
                  <option value="">Select a member</option>
                  {activeMembers.filter((member) => member.user_id !== me?.id).map((member) => (
                    <option key={member.user_id} value={member.user_id}>{member.display_name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Amount
                <input value={settleAmount} onChange={(event) => setSettleAmount(event.target.value)} inputMode="decimal" min="0.01" step="0.01" required className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
              </label>
              <button type="submit" disabled={busy !== null} className="min-h-11 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-60 sm:w-fit">
                {busy === "settlement-create" ? "Recording…" : "Record payment"}
              </button>
            </form>

            <h3 className="mt-6 text-sm font-semibold">Payment history</h3>
            {settlements.length === 0 ? (
              <p className="mt-2 text-sm text-slate-600">No payments recorded yet.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {settlements.map((settlement) => (
                  <li key={settlement.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                    <span>
                      {nameOf(settlement.sender_id)} → {nameOf(settlement.recipient_id)}
                      <span className="ml-2 text-xs text-slate-500">{settlement.created_at.slice(0, 10)}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-3">
                      <strong>{formatMoney(settlement.amount_minor, settlement.currency)}</strong>
                      {(me?.id === settlement.created_by || me?.id === settlement.sender_id) ? (
                        <button type="button" onClick={() => deleteSettlement(settlement.id)} disabled={busy !== null} className="min-h-11 rounded-lg border border-red-300 px-3 text-xs font-medium text-red-700 disabled:opacity-60">
                          Remove
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </main>
  );
}
