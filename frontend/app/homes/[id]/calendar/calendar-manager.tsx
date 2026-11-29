"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { EmptyState, ErrorState, GroupedList, Icon, ListRow, OverflowMenu, PageHeader, Toast, formatDateTime } from "@/components/ui";
import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import type { CalendarEvent, ListResponse, Profile } from "@/lib/types";

export default function CalendarManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    void Promise.all([
      apiFetch<ListResponse<CalendarEvent>>(`/homes/${homeId}/calendar`),
      apiFetch<Profile>("/me"),
    ]).then(([data, current]) => { setEvents(data.items); setProfile(current); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load events."));
  }, [homeId]);
  useEffect(load, [load]);

  const archive = (event: CalendarEvent) => {
    void apiFetch(`/homes/${homeId}/calendar/${event.id}`, { method: "PATCH", body: jsonBody({ archived: true }) })
      .then(() => { setNotice("Event archived."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Only the owner can archive this event."));
  };

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = events.filter((event) => !event.archived && event.starts_at.slice(0, 10) >= today);
  const past = events.filter((event) => event.archived || event.starts_at.slice(0, 10) < today);

  return (
    <div className="ui-page">
      <PageHeader title="Calendar" subtitle="Shared events and deadlines" homeHref="/dashboard" actions={<Link href={`/homes/${homeId}/calendar/new`} className="ui-button ui-button-primary"><Icon name="plus" size={18} /> New event</Link>} />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Upcoming">
        {upcoming.length === 0 ? <EmptyState title="Nothing upcoming" message="Add an event to the shared calendar." /> : upcoming.map((event) => (
          <ListRow key={event.id} title={event.title} icon="calendar" detail={`${formatDateTime(event.starts_at)} – ${formatDateTime(event.ends_at)}`} trailing={
            event.created_by === profile?.id ? <OverflowMenu label={`Actions for ${event.title}`} items={[
              { label: "Edit event", icon: "edit", onClick: () => { sessionStorage.setItem(`shared-home-form:calendar:${event.id}`, JSON.stringify(event)); router.push(`/homes/${homeId}/calendar/${event.id}/edit`); } },
              { label: "Archive", icon: "archive", onClick: () => archive(event) },
            ]} /> : undefined
          } />
        ))}
      </GroupedList>
      {past.length ? <GroupedList title="Earlier and archived">
        {past.map((event) => <ListRow key={event.id} title={event.title} icon="clock" detail={`${formatDateTime(event.starts_at)}${event.archived ? " · archived" : ""}`} />)}
      </GroupedList> : null}
    </div>
  );
}
