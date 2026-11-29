"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { EmptyState, ErrorState, GroupedList, Icon, ListRow, PageHeader, Toast, formatDate } from "@/components/ui";
import { apiFetch, ApiError } from "@/lib/api";
import type { ListResponse, RotationDuty } from "@/lib/types";

export default function RotationsManager({ homeId }: { homeId: string }) {
  const [duties, setDuties] = useState<RotationDuty[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void apiFetch<ListResponse<RotationDuty>>(`/homes/${homeId}/rotations`)
      .then((data) => setDuties(data.items))
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load rotations."));
  }, [homeId]);
  useEffect(load, [load]);

  const advance = (duty: RotationDuty) => {
    setBusy(true);
    void apiFetch(`/homes/${homeId}/rotations/${duty.id}/advance`, { method: "POST" })
      .then(() => { setNotice("Rotation advanced."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not advance the rotation."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="ui-page">
      <PageHeader title="Rotations" subtitle="Who takes the next turn" homeHref="/dashboard" actions={<Link href={`/homes/${homeId}/rotations/new`} className="ui-button ui-button-primary"><Icon name="plus" size={18} /> New rotation</Link>} />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Duties">
        {duties.length === 0 ? <EmptyState title="No rotations" message="Create a duty with an ordered member list." /> : duties.map((duty) => (
          <ListRow key={duty.id} title={duty.title} icon="repeat" detail={`Current: ${duty.current_user_id ?? "—"} · ${duty.member_ids.length} members`} trailing={<button type="button" disabled={busy} className="ui-button ui-button-secondary" onClick={() => advance(duty)}>Next turn</button>} />
        ))}
      </GroupedList>
      <GroupedList title="History">
        {duties.flatMap((duty) => duty.entries.map((entry) => (
          <ListRow key={entry.id} title={`${duty.title} · ${entry.user_id}`} detail={`#${entry.sequence} · ${formatDate(entry.assigned_at)}`} icon="clock" />
        )))}
      </GroupedList>
    </div>
  );
}
