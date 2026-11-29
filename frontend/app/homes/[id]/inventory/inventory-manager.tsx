"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { EmptyState, ErrorState, GroupedList, Icon, ListRow, PageHeader, Toast } from "@/components/ui";
import { apiFetch, ApiError } from "@/lib/api";
import type { InventoryItem, ListResponse } from "@/lib/types";

export default function InventoryManager({ homeId }: { homeId: string }) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void apiFetch<ListResponse<InventoryItem>>(`/homes/${homeId}/inventory`)
      .then((data) => setItems(data.items))
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load inventory."));
  }, [homeId]);
  useEffect(load, [load]);

  const addToShopping = (item: InventoryItem) => {
    setBusy(true);
    void apiFetch(`/homes/${homeId}/inventory/${item.id}/add-to-shopping`, { method: "POST" })
      .then(() => { setNotice(`${item.name} added to shopping.`); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not add the item to shopping."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="ui-page">
      <PageHeader title="Inventory" subtitle="Supplies kept at home" homeHref="/dashboard" actions={<Link href={`/homes/${homeId}/inventory/new`} className="ui-button ui-button-primary"><Icon name="plus" size={18} /> New supply</Link>} />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Supplies">
        {items.length === 0 ? <EmptyState title="No supplies" message="Add something the household keeps at home." /> : items.map((item) => (
          <ListRow key={item.id} title={item.name} icon="box" detail={`${item.quantity || "No quantity"}${item.added_to_shopping_at ? " · in shopping list" : ""}`} trailing={<button type="button" disabled={busy} className="ui-button ui-button-secondary" onClick={() => addToShopping(item)}>Add to shopping</button>} />
        ))}
      </GroupedList>
    </div>
  );
}
