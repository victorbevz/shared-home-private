"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorState, Field, GroupedList, Icon, ListRow, PageHeader, Toast, useUnsavedChanges } from "@/components/ui";
import { apiFetch, ApiError, clearApiCache, jsonBody } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

type Theme = "system" | "light" | "dark";

export default function ProfileManager() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [theme, setTheme] = useState<Theme>("system");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);

  useEffect(() => {
    void apiFetch<Profile>("/profile")
      .then((data) => { setProfile(data); setName(data.display_name); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load your profile."));
    const stored = localStorage.getItem("shared-home-theme") as Theme | null;
    if (stored === "light" || stored === "dark" || stored === "system") setTheme(stored);
  }, []);

  const chooseTheme = (value: Theme) => {
    setTheme(value);
    localStorage.setItem("shared-home-theme", value);
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
  };

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    void apiFetch<Profile>("/profile", { method: "PATCH", body: jsonBody({ display_name: name.trim() }) })
      .then((data) => { clearApiCache(); setProfile(data); setDirty(false); setNotice("Profile saved."); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not save your profile."))
      .finally(() => setBusy(false));
  };

  const signOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    clearApiCache();
    localStorage.removeItem("shared-home-active-home");
    router.push("/login");
  };

  return (
    <div className="ui-page">
      <PageHeader title="Profile" subtitle={profile?.display_name ?? "Your account"} homeHref="/dashboard" />
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Account">
        <form onSubmit={save} className="grid gap-4 p-4">
          <Field label="Display name"><input className="ui-input" value={name} onChange={(event) => { setName(event.target.value); setDirty(true); }} /></Field>
          <button type="submit" disabled={busy} className="ui-button ui-button-primary">{busy ? "Saving…" : "Save profile"}</button>
        </form>
      </GroupedList>
      <GroupedList title="Appearance">
        {(["system", "light", "dark"] as Theme[]).map((value) => (
          <ListRow key={value} title={value.charAt(0).toUpperCase() + value.slice(1)} icon={value === "system" ? "settings" : value === "light" ? "home" : "person"} onClick={() => chooseTheme(value)} trailing={theme === value ? <Icon name="check" style={{ color: "var(--accent)" }} /> : undefined} />
        ))}
      </GroupedList>
      <GroupedList title="Application">
        <ListRow title="Install the app" detail="Use your browser's Add to Home Screen action." icon="home" href="/" />
        <ListRow title="Household settings" icon="settings" href="/dashboard" />
        <ListRow title="Sign out" icon="trash" danger onClick={() => void signOut()} />
      </GroupedList>
      <p className="ui-muted mt-4 text-xs">Signed in as {profile?.display_name ?? "—"}. <Link href="/dashboard" className="font-semibold" style={{ color: "var(--accent)" }}>Back to Home</Link></p>
    </div>
  );
}
