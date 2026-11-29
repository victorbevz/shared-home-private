"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { HouseholdTask, Home, ListResponse, Member } from "@/lib/types";

type Fields = { title: string; description: string; assignee_id: string; due_date: string };
type Filter = "open" | "completed" | "all";

const emptyFields: Fields = { title: "", description: "", assignee_id: "", due_date: "" };

export default function TasksManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [tasks, setTasks] = useState<HouseholdTask[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [fields, setFields] = useState<Fields>(emptyFields);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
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
        const [homeData, taskData, memberData] = await Promise.all([
          apiFetch<Home>(`/homes/${homeId}`),
          apiFetch<ListResponse<HouseholdTask>>(`/homes/${homeId}/tasks?status=all`),
          apiFetch<ListResponse<Member>>(`/homes/${homeId}/members`),
        ]);
        if (cancelled) return;
        setHome(homeData);
        setTasks(taskData.items);
        setNextCursor(taskData.next_cursor);
        setMembers(memberData.items);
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
            : "Could not load tasks. Please try again.",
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

  const submit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const title = fields.title.trim();
      if (!title) {
        setError("Task title is required.");
        return;
      }
      const body = {
        title,
        description: fields.description.trim() || null,
        assignee_id: fields.assignee_id || null,
        due_date: fields.due_date || null,
      };
      const id = editingId;
      void run(
        id ? `task-${id}` : "task-create",
        async () => {
          await apiFetch(
            id ? `/homes/${homeId}/tasks/${id}` : `/homes/${homeId}/tasks`,
            { method: id ? "PATCH" : "POST", body: jsonBody(body) },
          );
          setFields(emptyFields);
          setEditingId(null);
        },
        id ? "Task updated." : "Task added.",
      );
    },
    [editingId, fields, homeId, run],
  );

  const change = useCallback(
    (task: HouseholdTask, body: Record<string, boolean>) => {
      void run(`task-${task.id}`, async () => {
        await apiFetch(`/homes/${homeId}/tasks/${task.id}`, {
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
        const data = await apiFetch<ListResponse<HouseholdTask>>(
          `/homes/${homeId}/tasks?status=all&cursor=${encodeURIComponent(nextCursor)}`,
        );
        setTasks((current) => [...current, ...data.items]);
        setNextCursor(data.next_cursor);
      } catch (cause) {
        setError(cause instanceof ApiError ? cause.message : "Could not load more tasks.");
      } finally {
        setBusy(null);
      }
    })();
  }, [homeId, nextCursor]);

  const remove = useCallback(
    (task: HouseholdTask) => {
      if (!window.confirm("Delete this task permanently?")) return;
      void run(
        `task-${task.id}`,
        async () => {
          await apiFetch<void>(`/homes/${homeId}/tasks/${task.id}`, { method: "DELETE" });
        },
        "Task deleted.",
      );
    },
    [homeId, run],
  );

  const visible = tasks.filter((task) =>
    filter === "all" ? true : filter === "open" ? !task.completed : task.completed,
  );
  const completedCount = tasks.filter((task) => task.completed).length;
  const progress = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;
  const today = new Date().toISOString().slice(0, 10);
  const nameOf = (userId: string | null) =>
    userId ? (members.find((member) => member.user_id === userId)?.display_name ?? "Member") : "Unassigned";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 px-5 py-8 sm:px-8">
      <header>
        <Link href={`/homes/${homeId}`} className="text-xs font-semibold uppercase tracking-widest text-emerald-700">
          ← {home?.name ?? "Home"}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Household tasks</h1>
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
        <p className="text-sm text-slate-600" aria-live="polite">Loading tasks…</p>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold">{editingId ? "Edit task" : "New task"}</h2>
            <form id="new-task" onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium sm:col-span-2">
                Title
                <input
                  value={fields.title}
                  onChange={(event) => setFields({ ...fields, title: event.target.value })}
                  required
                  maxLength={200}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <label className="text-sm font-medium sm:col-span-2">
                Notes
                <input
                  value={fields.description}
                  onChange={(event) => setFields({ ...fields, description: event.target.value })}
                  maxLength={1000}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <label className="text-sm font-medium">
                Assignee
                <select
                  value={fields.assignee_id}
                  onChange={(event) => setFields({ ...fields, assignee_id: event.target.value })}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                >
                  <option value="">Unassigned</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.user_id}>
                      {member.display_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Due date
                <input
                  type="date"
                  value={fields.due_date}
                  onChange={(event) => setFields({ ...fields, due_date: event.target.value })}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base"
                />
              </label>
              <div className="flex gap-3 sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="min-h-11 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {editingId ? "Save" : "Add task"}
                </button>
                {editingId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setFields(emptyFields);
                    }}
                    className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm"
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Progress</h2>
              <p className="text-sm text-slate-600" aria-live="polite">
                {completedCount} of {tasks.length} done · {progress}%
              </p>
            </div>
            <div
              className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${progress}%` }} />
            </div>
            <div className="mt-4 flex gap-2" role="group" aria-label="Filter tasks">
              {(["open", "completed", "all"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  aria-pressed={filter === value}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm capitalize"
                >
                  {value}
                </button>
              ))}
            </div>

            {visible.length === 0 ? (
              <p className="mt-4 text-sm text-slate-600">No tasks in this view.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {visible.map((task) => (
                  <li
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div className="min-w-0">
                      <p className={`break-words text-sm font-medium ${task.completed ? "text-slate-400 line-through" : ""}`}>
                        {task.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {nameOf(task.assignee_id)}
                        {task.due_date ? ` · due ${task.due_date}` : ""}
                        {task.due_date && task.due_date < today && !task.completed ? (
                          <span className="ml-1 font-semibold text-red-700">Overdue</span>
                        ) : null}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => change(task, { completed: !task.completed })}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm disabled:opacity-60"
                      >
                        {task.completed ? "Reopen" : "Done"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(task.id);
                          setFields({
                            title: task.title,
                            description: task.description ?? "",
                            assignee_id: task.assignee_id ?? "",
                            due_date: task.due_date ?? "",
                          });
                        }}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          if (!window.confirm("Archive this task?")) return;
                          change(task, { archived: true });
                        }}
                        className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm disabled:opacity-60"
                      >
                        Archive
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => remove(task)}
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
