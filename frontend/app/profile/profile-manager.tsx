"use client";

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
  const [homeId, setHomeId] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  useUnsavedChanges(dirty);

  useEffect(() => {
    void apiFetch<Profile>("/profile")
      .then((data) => { setProfile(data); setName(data.display_name); })
      .catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not load your profile."));
    const stored = localStorage.getItem("shared-home-theme") as Theme | null;
    if (stored === "light" || stored === "dark" || stored === "system") setTheme(stored);
    const activeHome = localStorage.getItem("shared-home-active-home");
    if (activeHome) setHomeId(activeHome);
  }, []);

  const chooseTheme = (value: Theme) => {
    setTheme(value);
    localStorage.setItem("shared-home-theme", value);
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
  };

  const trimmedName = name.trim();
  const canSave = Boolean(profile) && trimmedName.length > 0 && trimmedName.length <= 100 && trimmedName !== profile?.display_name;

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setError(null);
    setFieldError(null);
    void apiFetch<Profile>("/profile", { method: "PATCH", body: jsonBody({ display_name: trimmedName }) })
      .then((data) => { clearApiCache(); setProfile(data); setName(data.display_name); setDirty(false); setNotice("Profile saved."); })
      .catch((cause) => {
        if (cause instanceof ApiError && cause.fields.display_name) {
          setFieldError("Enter a display name between 1 and 100 characters.");
          requestAnimationFrame(() => document.getElementById("field-display-name")?.focus());
        } else {
          setError(cause instanceof ApiError ? cause.message : "Could not save your profile.");
        }
      })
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
    <div className="ui-page ui-page-narrow">
      <div className="hidden lg:block"><PageHeader title="Profile" subtitle={profile?.display_name ?? "Your account"} homeHref="/dashboard" /></div>
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />
      <GroupedList title="Account">
        <form onSubmit={save} className="grid gap-4 p-4">
          <Field label="Display name" error={fieldError ?? undefined} errorId="field-error-display-name">
            <input id="field-display-name" aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? "field-error-display-name" : undefined} className="ui-input" value={name} onChange={(event) => { setName(event.target.value); setFieldError(null); setDirty(true); }} />
          </Field>
          <button type="submit" disabled={busy || !canSave} className="ui-button ui-button-primary">{busy ? "Saving…" : "Save profile"}</button>
        </form>
      </GroupedList>
      <GroupedList title="Appearance">
        {(["system", "light", "dark"] as Theme[]).map((value) => (
          <ListRow key={value} title={value.charAt(0).toUpperCase() + value.slice(1)} icon={value === "system" ? "monitor" : value === "light" ? "sun" : "moon"} onClick={() => chooseTheme(value)} trailing={theme === value ? <Icon name="check" style={{ color: "var(--accent)" }} /> : undefined} />
        ))}
      </GroupedList>
      <GroupedList title="Application">
        <ListRow title="Install the app" detail="Use your browser's Add to Home Screen action." icon="download" href="/" />
        <ListRow title="Household settings" icon="settings" href={homeId ? `/homes/${homeId}/settings` : "/dashboard"} />
        <ListRow title="Sign out" icon="logout" danger onClick={() => void signOut()} />
      </GroupedList>
    </div>
  );
}
