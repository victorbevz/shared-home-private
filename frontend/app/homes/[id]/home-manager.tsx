"use client";

import { useEffect, useState } from "react";

import { ErrorState, GroupedList, Icon, ListRow, PageHeader, type IconName } from "@/components/ui";
import { apiFetch, ApiError } from "@/lib/api";
import type { Home } from "@/lib/types";

const modules: Array<{ label: string; detail: string; icon: IconName; href: (id: string) => string }> = [
  { label: "Money", detail: "Expenses, payments and bills", icon: "wallet", href: (id) => `/homes/${id}/expenses` },
  { label: "Shopping", detail: "What the home needs", icon: "cart", href: (id) => `/homes/${id}/shopping` },
  { label: "Tasks", detail: "Shared to-dos and rotations", icon: "check", href: (id) => `/homes/${id}/tasks` },
  { label: "Calendar", detail: "Events and deadlines", icon: "calendar", href: (id) => `/homes/${id}/calendar` },
  { label: "Inventory", detail: "Supplies kept at home", icon: "box", href: (id) => `/homes/${id}/inventory` },
  { label: "Rotations", detail: "Who is responsible next", icon: "repeat", href: (id) => `/homes/${id}/rotations` },
];

export default function HomeManager({ homeId }: { homeId: string }) {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<Home>(`/homes/${homeId}`)
      .then(setHome)
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load the household."));
  }, [homeId]);

  return (
    <div className="ui-page">
      <PageHeader title={home?.name ?? "Household"} subtitle={home ? `${home.currency} · ${home.time_zone}` : "Loading household…"} homeHref="/dashboard" />
      {error ? <ErrorState message={error} /> : null}
      <GroupedList title="Modules">
        {modules.map((module) => <ListRow key={module.label} title={module.label} detail={module.detail} icon={module.icon} href={module.href(homeId)} />)}
      </GroupedList>
      <GroupedList title="Manage">
        <ListRow title="Members and invitations" icon="users" href={`/homes/${homeId}/settings`} />
        <ListRow title="Household settings" icon="settings" href={`/homes/${homeId}/settings`} />
        <ListRow title="More" icon="more" href={`/homes/${homeId}/more`} />
      </GroupedList>
      <p className="ui-muted mt-4 flex items-center gap-2 text-xs"><Icon name="home" size={15} /> Use Home in the navigation to return to the dashboard.</p>
    </div>
  );
}
