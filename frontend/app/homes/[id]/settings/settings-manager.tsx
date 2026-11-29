"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { ConfirmDialog, EmptyState, ErrorState, Field, GroupedList, Icon, ListRow, OverflowMenu, PageHeader, Toast, useUnsavedChanges } from "@/components/ui";
import { apiFetch, ApiError, clearApiCache, jsonBody } from "@/lib/api";
import type { Home, Invite, ListResponse, Member, Profile } from "@/lib/types";

type Action = { kind: "revoke" | "remove" | "leave"; id?: string; label: string };

export default function SettingsManager({ homeId }: { homeId: string }) {
  const router = useRouter();
  const [home, setHome] = useState<Home | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [timeZone, setTimeZone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<Action | null>(null);
  useUnsavedChanges(dirty);

  const load = useCallback(() => {
    void Promise.all([
      apiFetch<Home>(`/homes/${homeId}`),
      apiFetch<ListResponse<Member>>(`/homes/${homeId}/members`),
      apiFetch<Profile>("/me"),
      apiFetch<ListResponse<Invite>>(`/homes/${homeId}/invites`).catch(() => ({ items: [], next_cursor: null })),
    ]).then(([homeData, memberData, profileData, inviteData]) => {
      setHome(homeData);
      setName(homeData.name);
      setTimeZone(homeData.time_zone);
      setMembers(memberData.items);
      setProfile(profileData);
      setInvites(inviteData.items);
    }).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load household settings."));
  }, [homeId]);

  useEffect(load, [load]);
  const isOwner = members.find((member) => member.user_id === profile?.id)?.role === "owner";

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    void apiFetch<Home>(`/homes/${homeId}`, { method: "PATCH", body: jsonBody({ name: name.trim(), time_zone: timeZone.trim() || null }) })
      .then(() => { clearApiCache(); setDirty(false); setNotice("Household settings saved."); load(); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not save settings."))
      .finally(() => setBusy(false));
  };

  const runAction = () => {
    if (!confirm || busy) return;
    setBusy(true);
    const path = confirm.kind === "revoke" ? `/homes/${homeId}/invites/${confirm.id}`
      : confirm.kind === "remove" ? `/homes/${homeId}/members/${confirm.id}`
      : `/homes/${homeId}/leave`;
    void apiFetch(path, { method: confirm.kind === "leave" ? "POST" : "DELETE" })
      .then(() => {
        setConfirm(null);
        setNotice("Done.");
        if (confirm.kind === "leave") { clearApiCache(); localStorage.removeItem("shared-home-active-home"); router.push("/dashboard"); }
        else load();
      })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not complete the action."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="ui-page">
      <PageHeader title="Household settings" subtitle={home?.name} homeHref="/dashboard" />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Details">
        <form onSubmit={save} className="grid gap-4 p-4">
          <Field label="Household name"><input className="ui-input" value={name} onChange={(event) => { setName(event.target.value); setDirty(true); }} /></Field>
          <Field label="Time zone" hint="IANA name, for example Europe/Berlin"><input className="ui-input" value={timeZone} onChange={(event) => { setTimeZone(event.target.value); setDirty(true); }} /></Field>
          <button type="submit" disabled={busy || !isOwner} className="ui-button ui-button-primary">{busy ? "Saving…" : "Save settings"}</button>
          {!isOwner ? <p className="ui-muted text-xs">Only the owner can change household settings.</p> : null}
        </form>
      </GroupedList>
      <GroupedList title="Members">
        {members.length === 0 ? <EmptyState title="No members" message="Invite someone to share this household." /> : members.map((member) => (
          <ListRow
            key={member.user_id}
            title={member.display_name}
            detail={`${member.role}${member.is_active ? "" : " · inactive"}`}
            icon="person"
            trailing={isOwner && member.user_id !== profile?.id ? (
              <OverflowMenu items={[{ label: "Remove member", icon: "trash", danger: true, onClick: () => setConfirm({ kind: "remove", id: member.user_id, label: `Remove ${member.display_name}?` }) }]} />
            ) : undefined}
          />
        ))}
      </GroupedList>
      <GroupedList title="Invitations" action={<Link href={`/homes/${homeId}/invites/new`} className="text-sm font-semibold" style={{ color: "var(--accent)" }}>New link</Link>}>
        {invites.length === 0 ? <p className="ui-muted p-4 text-sm">No invitations yet.</p> : invites.map((invite) => {
          const link = invite.token ? `/invite?token=${invite.token}` : "Link unavailable";
          return (
            <ListRow
              key={invite.id}
              title={link}
              detail={invite.revoked_at ? "Revoked" : `Expires ${new Date(invite.expires_at).toLocaleDateString()}`}
              icon="users"
              trailing={isOwner && !invite.revoked_at ? (
                <OverflowMenu items={[
                  { label: "Copy link", icon: "chevron", onClick: () => { const absoluteLink = link === "Link unavailable" ? link : new URL(link, window.location.origin).toString(); void navigator.clipboard?.writeText(absoluteLink); setNotice("Link copied."); } },
                  { label: "Revoke invitation", icon: "trash", danger: true, onClick: () => setConfirm({ kind: "revoke", id: invite.id, label: "Revoke this invitation?" }) },
                ]} />
              ) : undefined}
            />
          );
        })}
      </GroupedList>
      <GroupedList title="Membership">
        <ListRow title="Leave household" icon="trash" danger onClick={() => setConfirm({ kind: "leave", label: "Leave this household?" })} />
        <ListRow title="Profile and appearance" icon="person" href="/profile" />
      </GroupedList>
      <ConfirmDialog open={Boolean(confirm)} title={confirm?.label ?? ""} message="This action cannot be undone." confirmLabel={confirm?.kind === "leave" ? "Leave" : "Confirm"} destructive onConfirm={runAction} onCancel={() => setConfirm(null)} />
    </div>
  );
}
