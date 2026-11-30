"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog, EmptyState, ErrorState, GroupedList, Icon, OverflowMenu, PageHeader, SegmentedControl, Toast } from "@/components/ui";
import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import type { HouseholdTask, ListResponse, Member } from "@/lib/types";

type Filter = "open" | "completed" | "all";
type Action = { kind: "delete" | "archive" | "restore"; id: string; label: string };

function dueLabel(value: string | null): string {
  if (!value) return "No due date";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

export default function TasksManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [tasks, setTasks] = useState<HouseholdTask[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [assignee, setAssignee] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  const load = useCallback(() => {
    void Promise.all([
      apiFetch<ListResponse<HouseholdTask>>(`/homes/${homeId}/tasks?status=all`),
      apiFetch<ListResponse<Member>>(`/homes/${homeId}/members`),
    ]).then(([data, memberData]) => {
      setTasks(data.items);
      setCursor(data.next_cursor);
      setMembers(memberData.items);
    }).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load tasks."));
  }, [homeId]);

  useEffect(load, [load]);

  const toggle = (task: HouseholdTask, field: "completed" | "archived") => {
    void apiFetch(`/homes/${homeId}/tasks/${task.id}`, { method: "PATCH", body: jsonBody({ [field]: !task[field] }) })
      .then(load)
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not update the task."));
  };

  const runAction = () => {
    if (!action) return;
    void apiFetch(`/homes/${homeId}/tasks/${action.id}`, {
      method: action.kind === "delete" ? "DELETE" : "PATCH",
      body: action.kind === "delete" ? undefined : jsonBody({ archived: action.kind === "archive" }),
    }).then(() => { setAction(null); setNotice("Done."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not complete the action."));
  };

  const loadMore = () => {
    if (!cursor) return;
    void apiFetch<ListResponse<HouseholdTask>>(`/homes/${homeId}/tasks?status=all&cursor=${encodeURIComponent(cursor)}`)
      .then((data) => { setTasks((current) => [...current, ...data.items]); setCursor(data.next_cursor); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load more tasks."));
  };

  const visible = tasks.filter((task) =>
    (filter === "all" ? true : filter === "completed" ? task.completed : !task.completed)
    && (assignee === "all" || task.assignee_id === assignee));
  const completed = tasks.filter((task) => task.completed).length;
  const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  const today = new Date().toISOString().slice(0, 10);
  const nameFor = (id: string | null) => id ? members.find((member) => member.user_id === id)?.display_name ?? "Member" : "Unassigned";

  const row = (task: HouseholdTask) => {
    const overdue = Boolean(task.due_date && task.due_date < today && !task.completed);
    return (
      <div key={task.id} className="ui-row">
        <button
          type="button"
          className="flex min-h-11 min-w-11 items-center justify-center"
          aria-label={task.completed ? `Mark ${task.title} as not done` : `Mark ${task.title} as done`}
          aria-pressed={task.completed}
          onClick={() => toggle(task, "completed")}
        >
          <span className="ui-check" data-checked={task.completed}><Icon name="check" size={16} /></span>
        </button>
        <div className="min-w-0 flex-1" style={{ opacity: task.completed ? 0.6 : 1 }}>
          <p className="truncate text-[16px] font-medium">{task.title}</p>
          <p className="ui-muted mt-0.5 flex flex-wrap items-center gap-2 text-[13px]">
            <span>{nameFor(task.assignee_id)}</span>
            <span>·</span>
            <span>{dueLabel(task.due_date)}</span>
            {task.description ? <><span>·</span><span className="truncate">{task.description}</span></> : null}
          </p>
          {overdue ? <span className="ui-chip mt-1" style={{ color: "var(--destructive)" }}>Overdue</span> : null}
          {task.archived ? <span className="ui-chip ml-1 mt-1">Archived</span> : null}
        </div>
        <OverflowMenu label={`Actions for ${task.title}`} items={[
          { label: "Edit task", icon: "edit", onClick: () => {
            sessionStorage.setItem(`shared-home-form:tasks:${task.id}`, JSON.stringify(task));
            router.push(`/homes/${homeId}/tasks/${task.id}/edit`);
          } },
          { label: task.archived ? "Restore" : "Archive", icon: "archive", onClick: () => toggle(task, "archived") },
          { label: "Delete", icon: "trash", danger: true, onClick: () => setAction({ kind: "delete", id: task.id, label: `Delete ${task.title}?` }) },
        ]} />
      </div>
    );
  };

  return (
    <div className="ui-page">
      <PageHeader
        title="Tasks"
        homeHref="/dashboard"
        actions={<Link href={`/homes/${homeId}/tasks/new`} className="ui-button ui-button-primary"><Icon name="plus" size={18} /> New task</Link>}
      />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />

      <div className="ui-group mb-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium">{completed} of {tasks.length} done</p>
          <span className="ui-muted text-sm tabular-nums">{progress}%</span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full" style={{ background: "var(--elevated)" }}>
          <div className="h-full rounded-full" style={{ width: `${progress}%`, background: "var(--success)" }} />
        </div>
        <Link href={`/homes/${homeId}/rotations`} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--accent)" }}>
          <Icon name="repeat" size={17} /> Rotation duties
        </Link>
      </div>

      <div className="mb-4 flex items-center gap-3">
        <SegmentedControl className="" value={filter} onChange={setFilter} options={[{ value: "open", label: "Open" }, { value: "completed", label: "Done" }, { value: "all", label: "All" }]} />
        <OverflowMenu label="Filter by assignee" items={[
          { label: "Everyone", icon: "users", onClick: () => setAssignee("all") },
          ...members.map((member) => ({ label: member.display_name, icon: "person" as const, onClick: () => setAssignee(member.user_id) })),
        ]} />
        {assignee !== "all" ? <span className="ui-chip whitespace-nowrap">{nameFor(assignee)}</span> : null}
      </div>

      <GroupedList title="Tasks">
        {visible.length === 0 ? <EmptyState icon="check" title="Nothing here" message="Create a task to get started." /> : visible.map(row)}
        {cursor ? <div className="p-3"><button type="button" className="ui-button ui-button-secondary w-full" onClick={loadMore}>Load more</button></div> : null}
      </GroupedList>

      <ConfirmDialog open={Boolean(action)} title={action?.label ?? ""} message="This action cannot be undone." confirmLabel="Delete" destructive onConfirm={runAction} onCancel={() => setAction(null)} />
    </div>
  );
}
