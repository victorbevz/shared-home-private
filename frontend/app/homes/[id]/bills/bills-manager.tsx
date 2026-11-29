"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { EmptyState, ErrorState, GroupedList, Icon, ListRow, PageHeader, Toast, formatDate, money } from "@/components/ui";
import { apiFetch, ApiError } from "@/lib/api";
import type { Bill, BillCharge, ListResponse } from "@/lib/types";

export default function BillsManager({ homeId }: { homeId: string }) {
  const [bills, setBills] = useState<Bill[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void apiFetch<ListResponse<Bill>>(`/homes/${homeId}/bills`)
      .then((data) => setBills(data.items))
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load bills."));
  }, [homeId]);
  useEffect(load, [load]);

  const charge = (bill: Bill) => {
    setBusy(true);
    void apiFetch<BillCharge>(`/homes/${homeId}/bills/${bill.id}/charge`, { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() } })
      .then((result) => { setNotice(`Expense recorded for ${result.next_due_date}.`); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not record the bill."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="ui-page">
      <PageHeader title="Bills" subtitle="Recurring household payments" homeHref="/dashboard" actions={<Link href={`/homes/${homeId}/bills/new`} className="ui-button ui-button-primary"><Icon name="plus" size={18} /> New bill</Link>} />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Upcoming and recurring">
        {bills.length === 0 ? <EmptyState title="No bills" message="Add a recurring bill to track it here." /> : bills.map((bill) => (
          <ListRow key={bill.id} title={bill.title} icon="repeat" detail={`${money(bill.amount_minor, bill.currency)} · every ${bill.cadence_days} days · due ${formatDate(bill.next_due_date)}`} trailing={<button type="button" disabled={busy} className="ui-button ui-button-secondary" onClick={() => charge(bill)}>Record</button>} />
        ))}
      </GroupedList>
    </div>
  );
}
