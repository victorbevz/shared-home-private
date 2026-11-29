"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog, EmptyState, ErrorState, GroupedList, Icon, OverflowMenu, PageHeader, SegmentedControl, Toast } from "@/components/ui";
import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import type { ListResponse, ShoppingItem } from "@/lib/types";

type Filter = "active" | "purchased" | "all";
type Action = { kind: "delete"; id: string; label: string };

export default function ShoppingManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    void apiFetch<ListResponse<ShoppingItem>>(`/homes/${homeId}/shopping?include_archived=${includeArchived}`)
      .then((data) => { setItems(data.items); setCursor(data.next_cursor); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load the shopping list."));
  }, [homeId, includeArchived]);

  useEffect(load, [load]);

  const quickAdd = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    void apiFetch(`/homes/${homeId}/shopping`, { method: "POST", body: jsonBody({ name: name.trim(), quantity: null }) })
      .then(() => {
        setName("");
        setNotice("Added.");
        load();
        inputRef.current?.focus();
      })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not add the item."))
      .finally(() => setBusy(false));
  };

  const toggle = (item: ShoppingItem, field: "purchased" | "archived") => {
    void apiFetch(`/homes/${homeId}/shopping/${item.id}`, {
      method: "PATCH",
      body: jsonBody({ [field]: !item[field === "purchased" ? "purchased" : "archived"] }),
    }).then(load).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not update the item."));
  };

  const runAction = () => {
    if (!action) return;
    void apiFetch(`/homes/${homeId}/shopping/${action.id}`, { method: "DELETE" })
      .then(() => { setAction(null); setNotice("Item deleted."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not delete the item."));
  };

  const loadMore = () => {
    if (!cursor) return;
    void apiFetch<ListResponse<ShoppingItem>>(`/homes/${homeId}/shopping?include_archived=${includeArchived}&cursor=${encodeURIComponent(cursor)}`)
      .then((data) => { setItems((current) => [...current, ...data.items]); setCursor(data.next_cursor); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load more items."));
  };

  const visible = items.filter((item) => filter === "all" ? true : filter === "purchased" ? item.purchased : !item.purchased && !item.archived);
  const unpurchased = visible.filter((item) => !item.purchased);
  const purchased = visible.filter((item) => item.purchased);

  const row = (item: ShoppingItem) => (
    <div key={item.id} className="ui-row">
      <button
        type="button"
        className="flex min-h-11 min-w-11 items-center justify-center"
        aria-label={item.purchased ? `Mark ${item.name} as not purchased` : `Mark ${item.name} as purchased`}
        aria-pressed={item.purchased}
        onClick={() => toggle(item, "purchased")}
      >
        <span className="ui-check" data-checked={item.purchased}><Icon name="check" size={16} /></span>
      </button>
      <div className="min-w-0 flex-1" style={{ opacity: item.purchased ? 0.6 : 1 }}>
        <p className="truncate text-[16px] font-medium">{item.name}</p>
        {item.quantity ? <p className="ui-muted mt-0.5 text-[13px]">{item.quantity}</p> : null}
        {item.archived ? <span className="ui-chip mt-1">Archived</span> : null}
      </div>
      <OverflowMenu label={`Actions for ${item.name}`} items={[
        { label: "Edit details", icon: "edit", onClick: () => {
          sessionStorage.setItem(`shared-home-form:shopping:${item.id}`, JSON.stringify(item));
          router.push(`/homes/${homeId}/shopping/${item.id}/edit`);
        } },
        { label: item.archived ? "Restore" : "Archive", icon: "archive", onClick: () => toggle(item, "archived") },
        { label: "Delete", icon: "trash", danger: true, onClick: () => setAction({ kind: "delete", id: item.id, label: `Delete ${item.name}?` }) },
      ]} />
    </div>
  );

  return (
    <div className="ui-page">
      <PageHeader
        title="Shopping"
        homeHref="/dashboard"
        actions={<Link href={`/homes/${homeId}/shopping/new`} className="ui-button ui-button-secondary" aria-label="New item with details" title="New item with details"><Icon name="plus" size={18} /><span className="hidden sm:inline">Details</span></Link>}
      />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />

      <form onSubmit={quickAdd} className="ui-group mb-4 flex items-center gap-2 p-2">
        <Icon name="plus" size={20} />
        <input ref={inputRef} className="ui-input min-h-11 flex-1 border-0 bg-transparent" aria-label="New shopping item" placeholder="Add an item and press Enter" value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="sr-only">Add item</button>
      </form>

      <SegmentedControl value={filter} onChange={setFilter} options={[{ value: "active", label: "To buy" }, { value: "purchased", label: "Purchased" }, { value: "all", label: "All" }]} />

      <div className="mt-4">
        <GroupedList
          title="To buy"
          action={<OverflowMenu label="List filters" items={[{ label: includeArchived ? "Hide archived" : "Show archived", icon: "archive", onClick: () => setIncludeArchived(!includeArchived) }]} />}
        >
          {unpurchased.length === 0 ? <EmptyState icon="cart" title="Nothing to buy" message="Add an item above." /> : unpurchased.map(row)}
          {cursor && filter !== "purchased" ? <div className="p-3"><button type="button" className="ui-button ui-button-secondary w-full" onClick={loadMore}>Load more</button></div> : null}
        </GroupedList>
        {purchased.length ? <GroupedList title="Purchased">{purchased.map(row)}</GroupedList> : null}
      </div>

      <ConfirmDialog open={Boolean(action)} title={action?.label ?? ""} message="This action cannot be undone." confirmLabel="Delete" destructive onConfirm={runAction} onCancel={() => setAction(null)} />
    </div>
  );
}
