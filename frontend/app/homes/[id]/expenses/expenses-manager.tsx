"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  GroupedList,
  Icon,
  ListRow,
  OverflowMenu,
  PageHeader,
  SegmentedControl,
  SummaryCard,
  Toast,
  money,
  type IconName,
} from "@/components/ui";
import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import type { BalanceSummary, Bill, Expense, Home, ListResponse, Profile, Settlement } from "@/lib/types";

type Tab = "expenses" | "payments" | "bills";
type Action = { kind: "delete-expense" | "reverse" | "delete-settlement"; id: string; label: string };

function categoryIcon(category: string | null): IconName {
  const value = (category ?? "").toLowerCase();
  if (value.includes("food") || value.includes("grocer")) return "cart";
  if (value.includes("home") || value.includes("rent") || value.includes("util")) return "home";
  if (value.includes("bill") || value.includes("subscri")) return "repeat";
  if (value.includes("transport") || value.includes("fuel")) return "clock";
  return "wallet";
}

function longDate(value: string): string {
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
}

export default function ExpensesManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("expenses");
  const [home, setHome] = useState<Home | null>(null);
  const [balances, setBalances] = useState<BalanceSummary | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [expenseCursor, setExpenseCursor] = useState<string | null>(null);
  const [settlementCursor, setSettlementCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    void Promise.all([
      apiFetch<Home>(`/homes/${homeId}`),
      apiFetch<BalanceSummary>(`/homes/${homeId}/balances`),
      apiFetch<Profile>("/me"),
      apiFetch<ListResponse<Expense>>(`/homes/${homeId}/expenses`),
      apiFetch<ListResponse<Settlement>>(`/homes/${homeId}/settlements`),
      apiFetch<ListResponse<Bill>>(`/homes/${homeId}/bills`),
    ]).then(([homeData, balanceData, profileData, expenseData, settlementData, billData]) => {
      setHome(homeData);
      setBalances(balanceData);
      setProfile(profileData);
      setExpenses(expenseData.items);
      setExpenseCursor(expenseData.next_cursor);
      setSettlements(settlementData.items);
      setSettlementCursor(settlementData.next_cursor);
      setBills(billData.items);
    }).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load financial records."));
  }, [homeId]);

  useEffect(load, [load]);

  const loadMore = (kind: "expenses" | "payments") => {
    const cursor = kind === "expenses" ? expenseCursor : settlementCursor;
    if (!cursor) return;
    void apiFetch<ListResponse<Expense | Settlement>>(`/homes/${homeId}/${kind}?cursor=${encodeURIComponent(cursor)}`)
      .then((data) => {
        if (kind === "expenses") {
          setExpenses((current) => [...current, ...data.items as Expense[]]);
          setExpenseCursor(data.next_cursor);
        } else {
          setSettlements((current) => [...current, ...data.items as Settlement[]]);
          setSettlementCursor(data.next_cursor);
        }
      })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load more records."));
  };

  const charge = (bill: Bill) => {
    setBusy(true);
    void apiFetch(`/homes/${homeId}/bills/${bill.id}/charge`, {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
    })
      .then(() => { setNotice(`Recorded ${bill.title}.`); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not record the bill."))
      .finally(() => setBusy(false));
  };

  const runAction = () => {
    if (!action || busy) return;
    let path: string;
    let method = "DELETE";
    let body: string | undefined;
    if (action.kind === "reverse") {
      path = `/homes/${homeId}/expenses/${action.id}/reversal`;
      method = "POST";
      body = jsonBody({ reason: reason.trim() || "Reversed" });
    } else if (action.kind === "delete-expense") {
      path = `/homes/${homeId}/expenses/${action.id}`;
    } else {
      path = `/homes/${homeId}/settlements/${action.id}`;
    }
    setBusy(true);
    void apiFetch(path, {
      method,
      body,
      headers: method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : undefined,
    })
      .then(() => { setAction(null); setReason(""); setNotice("Done."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not complete the action."))
      .finally(() => setBusy(false));
  };

  const currency = home?.currency ?? "EUR";
  const nameFor = (id: string) => balances?.items.find((item) => item.user_id === id)?.display_name ?? "Member";
  const myBalance = balances?.items.find((item) => item.user_id === profile?.id)?.net_minor ?? 0;
  const groups = useMemo(() => {
    const byDate = new Map<string, Expense[]>();
    for (const expense of expenses) {
      const key = expense.spent_on.slice(0, 10);
      const rows = byDate.get(key) ?? [];
      rows.push(expense);
      byDate.set(key, rows);
    }
    return [...byDate.entries()].sort(([left], [right]) => right.localeCompare(left));
  }, [expenses]);

  const primary = tab === "expenses"
    ? { href: `/homes/${homeId}/expenses/new`, label: "Add expense", icon: "plus" as const }
    : tab === "payments"
      ? { href: `/homes/${homeId}/settlements/new`, label: "Add payment", icon: "plus" as const }
      : { href: `/homes/${homeId}/bills/new`, label: "Add bill", icon: "plus" as const };

  return (
    <div className="ui-page">
      <PageHeader
        title="Money"
        subtitle={home?.name ?? "Household finances"}
        homeHref="/dashboard"
        actions={<Link href={primary.href} className="ui-button ui-button-primary"><Icon name={primary.icon} size={18} /> {primary.label}</Link>}
      />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />

      <section className="ui-group p-5" aria-label="Personal balance">
        <div className="flex items-center gap-2 ui-muted text-sm font-medium"><Icon name="wallet" size={18} /> Your balance</div>
        <p className={`ui-metric mt-2 ${myBalance > 0 ? "ui-positive" : myBalance < 0 ? "ui-negative" : ""}`}>{money(myBalance, currency)}</p>
        <p className="ui-muted mt-1 text-sm">{myBalance > 0 ? "Others owe you" : myBalance < 0 ? "You owe others" : "All settled"}</p>
      </section>

      <section className="ui-grid mt-4">
        <SummaryCard label="Total expenses" value={money(balances?.total_expenses_minor ?? 0, currency)} detail="Household spending" icon="wallet" />
        <SummaryCard label="Payments recorded" value={money(balances?.total_settlements_minor ?? 0, currency)} detail={`${settlements.length} shown`} icon="check" />
      </section>

      {balances?.suggestions?.length ? (
        <div className="mt-5">
          <GroupedList title="Suggested payments">
            {balances.suggestions.map((suggestion, index) => (
              <ListRow
                key={index}
                icon="repeat"
                title={`${nameFor(suggestion.from_user_id)} pays ${nameFor(suggestion.to_user_id)}`}
                detail="Settle balances with this payment"
                trailing={<span className="whitespace-nowrap font-semibold">{money(suggestion.amount_minor, currency)}</span>}
                href={`/homes/${homeId}/settlements/new`}
              />
            ))}
          </GroupedList>
        </div>
      ) : null}

      <div className="mt-5">
        <SegmentedControl value={tab} onChange={setTab} options={[{ value: "expenses", label: "Expenses" }, { value: "payments", label: "Payments" }, { value: "bills", label: "Bills" }]} />
      </div>

      {tab === "expenses" ? (
        <div className="mt-4 space-y-4">
          {groups.length === 0 ? <EmptyState icon="wallet" title="No expenses" message="Record the first shared expense." /> : groups.map(([date, rows]) => (
            <GroupedList key={date} title={longDate(date)}>
              {rows.map((expense) => {
                const canEdit = expense.created_by === profile?.id && !expense.reversed;
                return (
                  <ListRow
                    key={expense.id}
                    icon={categoryIcon(expense.category)}
                    title={expense.title}
                    detail={`Paid by ${nameFor(expense.payer_id)} · ${expense.category ?? "Uncategorised"}${expense.description ? ` · ${expense.description}` : ""}`}
                    trailing={
                      <div className="flex items-center gap-2">
                        {expense.reversed ? <span className="ui-chip">Reversed</span> : null}
                        <span className={`whitespace-nowrap font-semibold ${expense.reversed ? "ui-muted line-through" : ""}`}>{money(expense.amount_minor, expense.currency)}</span>
                        {canEdit ? (
                          <OverflowMenu label={`Actions for ${expense.title}`} items={[
                            { label: "Edit", icon: "edit", onClick: () => {
                              sessionStorage.setItem(`shared-home-form:expenses:${expense.id}`, JSON.stringify(expense));
                              router.push(`/homes/${homeId}/expenses/${expense.id}/edit`);
                            } },
                            { label: "Reverse", icon: "undo", onClick: () => { setAction({ kind: "reverse", id: expense.id, label: `Reverse ${expense.title}?` }); setReason(""); } },
                            { label: "Delete", icon: "trash", danger: true, onClick: () => setAction({ kind: "delete-expense", id: expense.id, label: `Delete ${expense.title}?` }) },
                          ]} />
                        ) : null}
                      </div>
                    }
                  />
                );
              })}
            </GroupedList>
          ))}
          {expenseCursor ? <button type="button" className="ui-button ui-button-secondary w-full" onClick={() => loadMore("expenses")}>Load more expenses</button> : null}
        </div>
      ) : null}

      {tab === "payments" ? (
        <div className="mt-4">
          <GroupedList title="Payments">
            {settlements.length === 0 ? <EmptyState icon="check" title="No payments" message="Settle balances when you are ready." /> : settlements.map((settlement) => (
              <ListRow
                key={settlement.id}
                icon="check"
                title={`${nameFor(settlement.sender_id)} paid ${nameFor(settlement.recipient_id)}`}
                detail={longDate(settlement.created_at)}
                trailing={
                  <div className="flex items-center gap-2">
                    <span className="whitespace-nowrap font-semibold">{money(settlement.amount_minor, settlement.currency ?? currency)}</span>
                    {settlement.created_by === profile?.id ? (
                      <OverflowMenu label="Payment actions" items={[{ label: "Delete payment", icon: "trash", danger: true, onClick: () => setAction({ kind: "delete-settlement", id: settlement.id, label: "Delete this payment?" }) }]} />
                    ) : null}
                  </div>
                }
              />
            ))}
          </GroupedList>
          {settlementCursor ? <button type="button" className="ui-button ui-button-secondary mt-3 w-full" onClick={() => loadMore("payments")}>Load more payments</button> : null}
        </div>
      ) : null}

      {tab === "bills" ? (
        <div className="mt-4">
          <GroupedList title="Recurring bills">
            {bills.length === 0 ? <EmptyState icon="repeat" title="No bills" message="Add a recurring household bill." /> : bills.map((bill) => (
              <ListRow
                key={bill.id}
                icon="repeat"
                title={bill.title}
                detail={`${money(bill.amount_minor, bill.currency)} · every ${bill.cadence_days} days · due ${longDate(bill.next_due_date)}`}
                trailing={<button type="button" disabled={busy} className="ui-button ui-button-secondary" onClick={() => charge(bill)}>Record</button>}
              />
            ))}
          </GroupedList>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(action)}
        title={action?.label ?? ""}
        message={action?.kind === "reverse" ? "The expense stays in history but leaves the balances." : "This action cannot be undone."}
        confirmLabel={action?.kind === "reverse" ? "Reverse" : "Delete"}
        destructive
        onConfirm={runAction}
        onCancel={() => setAction(null)}
      >
        {action?.kind === "reverse" ? <input className="ui-input mt-3" aria-label="Reason" placeholder="Reason (optional)" value={reason} onChange={(event) => setReason(event.target.value)} /> : null}
      </ConfirmDialog>
    </div>
  );
}
