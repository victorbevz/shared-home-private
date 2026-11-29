"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Field, FormLayout, GroupedList } from "@/components/ui";
import { apiFetch, ApiError, clearApiCache, jsonBody } from "@/lib/api";
import type { Home } from "@/lib/types";

export default function NewHomeForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [timeZone, setTimeZone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    void apiFetch<Home>("/homes", {
      method: "POST",
      body: jsonBody({ name: name.trim(), currency: currency.trim() || null, time_zone: timeZone.trim() || null }),
    }).then((home) => {
      localStorage.setItem("shared-home-active-home", home.id);
      clearApiCache();
      router.push(`/homes/${home.id}`);
    }).catch((cause) => setError(cause instanceof ApiError ? cause.message : "Could not create the household."))
      .finally(() => setBusy(false));
  };

  return (
    <FormLayout title="New household" subtitle="Create a space shared with the people you live with." homeHref="/dashboard" cancelHref="/dashboard" onSubmit={submit} busy={busy} submitLabel="Create household" error={error} dirty={Boolean(name || timeZone)}>
      <GroupedList title="Details">
        <div className="grid gap-4 p-4">
          <Field label="Household name"><input required className="ui-input" value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="Currency" hint="Three-letter code, for example EUR or USD"><input className="ui-input" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></Field>
          <Field label="Time zone" hint="IANA name, for example Europe/Berlin"><input className="ui-input" value={timeZone} onChange={(event) => setTimeZone(event.target.value)} /></Field>
        </div>
      </GroupedList>
    </FormLayout>
  );
}
