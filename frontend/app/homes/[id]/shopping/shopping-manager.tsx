"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { Home, ListResponse, ShoppingItem } from "@/lib/types";

type Fields = { name: string; quantity: string };
type Filter = "active" | "purchased" | "all";

const emptyFields: Fields = { name: "", quantity: "" };

export default function ShoppingManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [fields, setFields] = useState<Fields>(emptyFields);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [includeArchived, setIncludeArchived] = useState(false);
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
        const [homeData, itemData] = await Promise.all([
          apiFetch<Home>(`/homes/${homeId}`),
          apiFetch<ListResponse<ShoppingItem>>(
            `/homes/${homeId}/shopping?include_archived=${includeArchived}`,
          ),
        ]);
        if (cancelled) return;
        setHome(homeData);
        setItems(itemData.items);
        setNextCursor(itemData.next_cursor);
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
            : "Could not load the shopping list. Please try again.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [attempt, homeId, includeArchived, router]);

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

  const submit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = fields.name.trim();
      if (!name) {
        setError("Item name is required.");
        return;
      }
      const body = { name, quantity: fields.quantity.trim() || null };
      const id = editingId;
      void run(
        id ? `item-${id}` : "item-create",
        async () => {
          await apiFetch(
            id ? `/homes/${homeId}/shopping/${id}` : `/homes/${homeId}/shopping`,
            { method: id ? "PATCH" : "POST", body: jsonBody(body) },
          );
          setFields(emptyFields);
          setEditingId(null);
        },
        id ? "Item updated." : "Item added.",
      );
    },
    [editingId, fields, homeId, run],
  );

  const change = useCallback(
    (item: ShoppingItem, body: Record<string, boolean>) => {
      void run(`item-${item.id}`, async () => {
        await apiFetch(`/homes/${homeId}/shopping/${item.id}`, {
          method: "PATCH",
          body: jsonBody(body),
        });
      });
    },
    [homeId, run],
  );

  const loadMore = useCallback(() => {
    if (!nextCursor) return;
    void (async () => {
      setBusy("more");
      setError(null);
      try {
        const data = await apiFetch<ListResponse<ShoppingItem>>(
          `/homes/${homeId}/shopping?include_archived=${includeArchived}&cursor=${encodeURIComponent(nextCursor)}`,
        );
        setItems((current) => [...current, ...data.items]);
        setNextCursor(data.next_cursor);
      } catch (cause) {
        setError(cause instanceof ApiError ? cause.message : "Could not load more items.");
      } finally {
        setBusy(null);
      }
    })();
  }, [homeId, includeArchived, nextCursor]);

  const remove = useCallback(
    (item: ShoppingItem) => {
      if (!window.confirm("Delete this item permanently?")) return;
      void run(
        `item-${item.id}`,
        async () => {
          await apiFetch<void>(`/homes/${homeId}/shopping/${item.id}`, {
            method: "DELETE",
          });
        },
        "Item deleted.",
      );
    },
    [homeId, run],
  );

  const visible = items.filter((item) =>
    filter === "all" ? true : filter === "active" ? !item.purchased : item.purchased,
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8">
      <header>
        <Link href={`/homes/${homeId}`} className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
          ← {home?.name ?? "Home"}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Shopping list</h1>
      </header>

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-600" aria-live="polite">Loading shopping list…</p>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">{editingId ? "Edit item" : "Add an item"}</h2>
            <form id="new-item" onSubmit={submit} className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="flex-1 text-sm font-medium">
                Name
                <input
                  value={fields.name}
                  onChange={(event) => setFields({ ...fields, name: event.target.value })}
                  required
                  maxLength={200}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <label className="sm:w-40 text-sm font-medium">
                Quantity
                <input
                  value={fields.quantity}
                  onChange={(event) => setFields({ ...fields, quantity: event.target.value })}
                  maxLength={100}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <button
                type="submit"
                disabled={busy !== null}
                className="min-h-11 self-end rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {editingId ? "Save" : "Add"}
              </button>
              {editingId ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setFields(emptyFields);
                  }}
                  className="min-h-11 self-end rounded-lg border border-slate-300 px-4 text-sm"
                >
                  Cancel
                </button>
              ) : null}
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2" role="group" aria-label="Filter items">
                {(["active", "purchased", "all"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setFilter(value)}
                    aria-pressed={filter === value}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm capitalize disabled:opacity-60"
                  >
                    {value}
                  </button>
                ))}
              </div>
              <label className="flex min-h-11 items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(event) => setIncludeArchived(event.target.checked)}
                  className="h-5 w-5 accent-emerald-700"
                />
                Show archived
              </label>
            </div>

            {visible.length === 0 ? (
              <p className="mt-4 text-sm text-slate-600">No items in this view.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {visible.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div className="min-w-0">
                      <p className={`break-words text-sm font-medium ${item.purchased ? "text-slate-400 line-through" : ""}`}>
                        {item.name}
                        {item.quantity ? <span className="font-normal text-slate-500"> · {item.quantity}</span> : null}
                      </p>
                      {item.archived ? (
                        <p className="text-xs text-slate-500">Archived</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => change(item, { purchased: !item.purchased })}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm disabled:opacity-60"
                      >
                        {item.purchased ? "Undo" : "Bought"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setFields({ name: item.name, quantity: item.quantity ?? "" });
                        }}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          if (!item.archived && !window.confirm("Archive this item?")) return;
                          change(item, { archived: !item.archived });
                        }}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm disabled:opacity-60"
                      >
                        {item.archived ? "Restore" : "Archive"}
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => remove(item)}
                        className="min-h-11 rounded-lg border border-red-300 px-3 text-sm text-red-700 disabled:opacity-60"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {nextCursor ? (
              <button
                type="button"
                onClick={loadMore}
                disabled={busy !== null}
                className="mt-4 min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-medium disabled:opacity-60"
              >
                {busy === "more" ? "Loading…" : "Load more"}
              </button>
            ) : null}
          </section>
        </>
      )}
    </main>
  );
}
