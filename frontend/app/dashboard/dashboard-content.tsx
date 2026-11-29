"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import AppShell from "@/components/app-shell";
import {
  EmptyState,
  ErrorState,
  Icon,
  ListRow,
  PageHeader,
  formatDate,
  formatDateTime,
  money,
  type IconName,
} from "@/components/ui";
import { apiFetch, ApiError } from "@/lib/api";
import type {
  Bill,
  CalendarEvent,
  DashboardActivity,
  DashboardSummary,
  Expense,
  Home,
  ListResponse,
  Profile,
} from "@/lib/types";

type DashboardData = DashboardSummary;

const ACTIVE_KEY = "shared-home-active-home";

function shortTodayLabel(timeZone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: timeZone || undefined,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date());
}

function homeToday(timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function compactMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(minor / 100);
}

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function categoryAccent(category?: string | null) {
  const value = (category ?? "").toLowerCase();
  if (/food|grocer|restaurant|coffee|meal/.test(value)) {
    return { accent: "var(--orange)", tint: "var(--orange-soft)" };
  }
  if (/transport|fuel|car|taxi|train|bus/.test(value)) {
    return { accent: "var(--blue)", tint: "var(--blue-soft)" };
  }
  if (/home|rent|util|bill|insurance/.test(value)) {
    return { accent: "var(--purple)", tint: "var(--purple-soft)" };
  }
  if (/health|med|doctor|gym|fitness/.test(value)) {
    return { accent: "var(--teal)", tint: "var(--teal-soft)" };
  }
  if (/fun|entertain|trip|holiday|game/.test(value)) {
    return { accent: "var(--indigo)", tint: "var(--indigo-soft)" };
  }
  return { accent: "var(--accent)", tint: "var(--accent-soft)" };
}

function activityPresentation(
  item: DashboardActivity,
  expenses: Expense[],
  balances: DashboardData["balances"],
): { icon: IconName; accent: string; detail: string } {
  const date = formatDate(item.at);
  if (item.kind === "expense") {
    const expense = expenses.find((candidate) => candidate.id === item.id);
    const category = expense?.category?.trim();
    const tone = categoryAccent(category);
    const parts = [category ? titleCase(category) : "Expense"];
    if (expense) parts.push(money(expense.amount_minor, expense.currency));
    const payer = expense
      ? balances.find((balance) => balance.user_id === expense.payer_id)?.display_name
      : null;
    if (payer) parts.push(payer);
    parts.push(date);
    return { icon: "wallet", accent: tone.accent, detail: parts.join(" · ") };
  }
  if (item.kind === "shopping") {
    return { icon: "cart", accent: "var(--orange)", detail: `Shopping · ${date}` };
  }
  if (item.kind === "task") {
    return { icon: "check", accent: "var(--teal)", detail: `Task · ${date}` };
  }
  return { icon: "repeat", accent: "var(--purple)", detail: `Settlement · ${date}` };
}

function DashboardCard({
  href,
  label,
  icon,
  value,
  detail,
  accent,
  tint,
  valueColor,
  className = "",
  compact = false,
  children,
}: {
  href: string;
  label: string;
  icon: IconName;
  value: ReactNode;
  detail?: ReactNode;
  accent: string;
  tint: string;
  valueColor?: string;
  className?: string;
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`ui-group dashboard-card ${compact ? "dashboard-card-compact" : ""} ${className} no-underline`}
    >
      <span className="dashboard-card-bar" style={{ background: accent }} />
      <span className="dashboard-card-head">
        <span className="dashboard-icon-chip" style={{ background: tint, color: accent }}>
          <Icon name={icon} size={16} />
        </span>
        <span className="dashboard-card-label">{label}</span>
      </span>
      <span className="dashboard-card-value" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </span>
      {detail ? <span className="dashboard-card-detail">{detail}</span> : null}
      {children}
    </Link>
  );
}

function SpendingChart({
  expenses,
  currency,
  partial,
}: {
  expenses: Expense[];
  currency: string;
  partial: boolean;
}) {
  const months = useMemo(() => {
    const totals = new Map<string, number>();
    for (const expense of expenses) {
      if (expense.reversed) continue;
      const key = expense.spent_on.slice(0, 7);
      totals.set(key, (totals.get(key) ?? 0) + expense.amount_minor);
    }
    return [...totals.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(-6)
      .map(([key, value]) => ({
        key,
        value,
        label: new Intl.DateTimeFormat(undefined, { month: "short" }).format(
          new Date(`${key}-01T12:00:00`),
        ),
      }));
  }, [expenses]);

  if (months.length === 0) {
    return <EmptyState icon="wallet" title="No expenses yet" message="Add an expense to see your spending trend." />;
  }

  const max = Math.max(...months.map((month) => month.value), 1);
  const total = months.reduce((sum, month) => sum + month.value, 0);
  const average = Math.round(total / months.length);
  const peak = months.reduce((best, month) => (month.value > best.value ? month : best), months[0]);
  const latestKey = months[months.length - 1].key;
  const description = months
    .map((month) => `${month.label} ${money(month.value, currency)}`)
    .join(", ");

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="ui-muted text-xs">
          Loaded total{" "}
          <strong className="text-[13px] font-semibold" style={{ color: "var(--text)" }}>
            {money(total, currency)}
          </strong>
        </span>
        <span className="ui-muted text-xs">Avg {compactMoney(average, currency)} / mo</span>
      </div>
      <div className="dashboard-chart mt-3" role="img" aria-label={`Monthly spending: ${description}`}>
        {months.map((month) => (
          <div key={month.key} className="dashboard-chart-column">
            <span className="dashboard-chart-value">{compactMoney(month.value, currency)}</span>
            <div className="dashboard-chart-track">
              <div
                className="dashboard-chart-bar"
                style={{
                  height: `${Math.max((month.value / max) * 100, 5)}%`,
                  background: month.key === latestKey ? "var(--indigo)" : "var(--accent)",
                }}
                title={`${month.label}: ${money(month.value, currency)}`}
              />
            </div>
            <span className="dashboard-chart-label">{month.label}</span>
          </div>
        ))}
      </div>
      <p className="ui-muted mt-2 text-[11px]">
        Peak {peak.label} · {money(peak.value, currency)} · loaded, non-reversed expenses
      </p>
      {partial ? (
        <p className="mt-1 text-[11px] font-medium" style={{ color: "var(--orange)" }}>
          Partial data — totals cover the loaded records only.
        </p>
      ) : null}
    </div>
  );
}

export default function DashboardContent() {
  const [homes, setHomes] = useState<Home[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [homeId, setHomeId] = useState<string | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expensesPartial, setExpensesPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [homeList, me] = await Promise.all([
          apiFetch<ListResponse<Home>>("/homes"),
          apiFetch<Profile>("/profile"),
        ]);
        if (!alive) return;
        setHomes(homeList.items);
        setProfile(me);
        const stored = window.localStorage.getItem(ACTIVE_KEY);
        const selected = homeList.items.find((home) => home.id === stored) ?? homeList.items[0] ?? null;
        setHomeId(selected?.id ?? null);
      } catch (cause) {
        if (alive) setError(cause instanceof ApiError ? cause.message : "Could not load your homes.");
      }
    })();
    return () => { alive = false; };
  }, []);

  const loadHome = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const [summary, billList, eventList, expenseLoad] = await Promise.all([
        apiFetch<DashboardData>(`/homes/${id}/dashboard`),
        apiFetch<ListResponse<Bill>>(`/homes/${id}/bills`),
        apiFetch<ListResponse<CalendarEvent>>(`/homes/${id}/calendar`),
        (async () => {
          const items: Expense[] = [];
          let cursor: string | null = null;
          for (let page = 0; page < 10; page += 1) {
            const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
            const result: ListResponse<Expense> = await apiFetch<ListResponse<Expense>>(`/homes/${id}/expenses${query}`);
            items.push(...result.items);
            cursor = result.next_cursor ?? null;
            if (!cursor) break;
          }
          return { items, partial: cursor !== null };
        })(),
      ]);
      setData(summary);
      setBills(billList.items);
      setEvents(eventList.items);
      setExpenses(expenseLoad.items);
      setExpensesPartial(expenseLoad.partial);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!homeId) return;
    window.localStorage.setItem(ACTIVE_KEY, homeId);
    void loadHome(homeId);
  }, [homeId, loadHome]);

  const home = homes.find((item) => item.id === homeId) ?? null;
  const currency = data?.currency ?? home?.currency ?? "USD";
  const today = homeToday(home?.time_zone);
  const todayTasks = (data?.tasks ?? []).filter((task) => task.due_date === today && !task.completed);
  const overdueTasks = (data?.tasks ?? []).filter((task) => task.is_overdue);
  const upcomingBills = bills.filter((bill) => bill.next_due_date >= today).slice(0, 3);
  const upcomingEvents = events
    .filter((event) => !event.archived && event.starts_at.slice(0, 10) >= today)
    .slice(0, 3);

  const balanceAccent = data
    ? data.balance_minor > 0
      ? "var(--success)"
      : data.balance_minor < 0
        ? "var(--destructive)"
        : "var(--accent)"
    : "var(--accent)";
  const balanceTint = data
    ? data.balance_minor > 0
      ? "var(--success-soft)"
      : data.balance_minor < 0
        ? "var(--destructive-soft)"
        : "var(--accent-soft)"
    : "var(--accent-soft)";
  const balanceDetail = data
    ? data.balance_minor > 0
      ? "Others owe you"
      : data.balance_minor < 0
        ? "You owe others"
        : "All settled"
    : "";
  const activeMemberCount = data
    ? data.balances.filter((balance) => balance.is_active).length || data.member_count
    : 0;
  const unsettledCount = data?.balances.filter((balance) => balance.net_minor !== 0).length ?? 0;
  const taskProgress = data && data.task_total_count
    ? Math.round((data.completed_task_count / data.task_total_count) * 100)
    : 0;

  if (!homeId) {
    return (
      <AppShell homeId="">
        <div className="ui-page">
          <PageHeader title="Overview" homeHref="/dashboard" subtitle={shortTodayLabel()} />
          {error ? <ErrorState message={error} /> : <EmptyState icon="home" title="Create a household" message="Add a household to start tracking your home." actionHref="/homes/new" actionLabel="New household" />}
        </div>
      </AppShell>
    );
  }

  const quickActions: Array<{ href: string; label: string; icon: IconName; accent: string; tint: string }> = [
    { href: `/homes/${homeId}/shopping/new`, label: "Add item", icon: "cart", accent: "var(--orange)", tint: "var(--orange-soft)" },
    { href: `/homes/${homeId}/tasks/new`, label: "Add task", icon: "check", accent: "var(--teal)", tint: "var(--teal-soft)" },
    { href: `/homes/${homeId}/calendar/new`, label: "Add event", icon: "calendar", accent: "var(--purple)", tint: "var(--purple-soft)" },
  ];

  return (
    <AppShell homeId={homeId}>
      <div className="ui-page">
        <PageHeader
          title="Overview"
          subtitle={shortTodayLabel(home?.time_zone)}
          homeHref="/dashboard"
          actions={
            <Link
              href={`/homes/${homeId}/expenses/new`}
              className="ui-button ui-button-primary dashboard-add-expense"
              aria-label="Add expense"
            >
              <Icon name="plus" size={18} />
              <span className="dashboard-add-expense-label">Add expense</span>
            </Link>
          }
        />
        {error ? <ErrorState message={error} /> : null}
        {loading && !data ? <p className="ui-muted py-8 text-center">Loading overview…</p> : null}

        {data ? (
          <div className="dashboard-stack">
            <section className="dashboard-money-grid" aria-label="Financial summary">
              <DashboardCard
                href={`/homes/${homeId}/expenses`}
                label="Personal balance"
                icon="wallet"
                value={money(data.balance_minor, currency)}
                detail={balanceDetail}
                accent={balanceAccent}
                tint={balanceTint}
                valueColor={balanceAccent}
                className="dashboard-card-balance"
              />
              <DashboardCard
                href={`/homes/${homeId}/expenses`}
                label="Total expenses"
                icon="wallet"
                value={money(data.total_expenses_minor, currency)}
                detail="All recorded household spending"
                accent="var(--blue)"
                tint="var(--blue-soft)"
                valueColor="var(--blue)"
                compact
              />
              <DashboardCard
                href={`/homes/${homeId}/bills`}
                label="Upcoming bills"
                icon="repeat"
                value={upcomingBills.length}
                detail={upcomingBills[0] ? `Next: ${upcomingBills[0].title} · ${formatDate(upcomingBills[0].next_due_date)}` : "No bills scheduled"}
                accent="var(--orange)"
                tint="var(--orange-soft)"
                valueColor="var(--orange)"
                compact
              />
            </section>

            <section className="dashboard-quick-section" aria-label="Quick actions">
              <h2 className="ui-group-title">Quick actions</h2>
              <div className="dashboard-quick-grid">
                {quickActions.map((action) => (
                  <Link key={action.href} href={action.href} className="dashboard-quick-action">
                    <span className="dashboard-icon-chip" style={{ background: action.tint, color: action.accent }}>
                      <Icon name={action.icon} size={17} />
                    </span>
                    <span>{action.label}</span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="dashboard-insights-section ui-grid" aria-label="Spending and agenda">
              <div className="ui-group p-4 sm:p-5">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 className="ui-section-title">Spending overview</h2>
                  <span className="ui-muted text-xs">{expenses.length} records loaded</span>
                </div>
                <SpendingChart expenses={expenses} currency={currency} partial={expensesPartial} />
              </div>
              <div className="ui-group p-4 sm:p-5">
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <h2 className="ui-section-title">Today</h2>
                  <Link href={`/homes/${homeId}/tasks`} className="text-sm font-semibold" style={{ color: "var(--accent)" }}>See all</Link>
                </div>
                {todayTasks.length === 0 && overdueTasks.length === 0 && upcomingBills.length === 0 && upcomingEvents.length === 0 ? (
                  <EmptyState icon="check" title="Nothing due" message="Tasks, bills and events will appear here." />
                ) : (
                  <div className="ui-group">
                    {overdueTasks.slice(0, 2).map((task) => (
                      <ListRow key={`overdue-${task.id}`} icon="clock" iconColor="var(--destructive)" title={task.title} detail={`Overdue · ${formatDate(task.due_date ?? "")}`} href={`/homes/${homeId}/tasks`} />
                    ))}
                    {todayTasks.slice(0, 3).map((task) => (
                      <ListRow key={task.id} icon="check" iconColor="var(--teal)" title={task.title} detail="Due today" href={`/homes/${homeId}/tasks`} />
                    ))}
                    {upcomingBills.map((bill) => (
                      <ListRow key={bill.id} icon="repeat" iconColor="var(--orange)" title={bill.title} detail={`Bill · ${formatDate(bill.next_due_date)} · ${money(bill.amount_minor, bill.currency)}`} href={`/homes/${homeId}/bills`} />
                    ))}
                    {upcomingEvents.map((event) => (
                      <ListRow key={event.id} icon="calendar" iconColor="var(--purple)" title={event.title} detail={formatDateTime(event.starts_at)} href={`/homes/${homeId}/calendar`} />
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="dashboard-household-section ui-grid ui-grid-3" aria-label="Household summaries">
              <DashboardCard
                href={`/homes/${homeId}/shopping`}
                label="Shopping"
                icon="cart"
                value={data.open_shopping_count}
                detail={`${data.purchased_shopping_count} purchased`}
                accent="var(--orange)"
                tint="var(--orange-soft)"
                valueColor="var(--orange)"
              />
              <DashboardCard
                href={`/homes/${homeId}/tasks`}
                label="Tasks"
                icon="check"
                value={data.open_task_count}
                detail={`${data.completed_task_count} of ${data.task_total_count} completed`}
                accent="var(--teal)"
                tint="var(--teal-soft)"
                valueColor="var(--teal)"
              >
                <div className="mt-3 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--elevated)" }}>
                  <div className="h-full rounded-full" style={{ width: `${taskProgress}%`, background: "var(--teal)" }} />
                </div>
              </DashboardCard>
              <DashboardCard
                href={`/homes/${homeId}/settings`}
                label="Household"
                icon="users"
                value={activeMemberCount}
                detail={unsettledCount === 0 ? "All settled up" : `${unsettledCount} with open balances`}
                accent="var(--purple)"
                tint="var(--purple-soft)"
                valueColor="var(--purple)"
              />
            </section>

            <section className="ui-group dashboard-activity dashboard-activity-section p-4 sm:p-5" aria-label="Recent activity">
              <h2 className="ui-section-title mb-3">Recent activity</h2>
              {data.recent_activity.length === 0 ? (
                <EmptyState icon="clock" title="No activity yet" message="Expenses, settlements, shopping and tasks will show up here." />
              ) : (
                <div className="ui-group">
                  {data.recent_activity.map((item) => {
                    const present = activityPresentation(item, expenses, data.balances);
                    return (
                      <ListRow
                        key={`${item.kind}-${item.id}`}
                        icon={present.icon}
                        iconColor={present.accent}
                        title={item.title}
                        detail={present.detail}
                        href={item.kind === "expense" ? `/homes/${homeId}/expenses` : item.kind === "shopping" ? `/homes/${homeId}/shopping` : item.kind === "task" ? `/homes/${homeId}/tasks` : `/homes/${homeId}/expenses`}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
