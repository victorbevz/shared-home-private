"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiFetch, ApiError, jsonBody } from "@/lib/api";
import { forms, type FormField } from "@/lib/forms";
import type { Home, ListResponse, Member, Profile } from "@/lib/types";

import { Field, FormLayout, GroupedList, ListRow } from "./ui";

function snapshot(module: string, entityId?: string): Record<string, unknown> {
  if (!entityId) return {};
  try {
    const raw = sessionStorage.getItem(`shared-home-form:${module}:${entityId}`);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function valueFrom(row: Record<string, unknown>, field: FormField): string {
  const raw = row[field.name];
  if (raw == null) return field.initial ?? "";
  if (field.name === "amount" && typeof raw === "number") return String(raw / 100);
  const text = String(raw);
  if (field.type === "datetime-local" && text.includes("T")) return text.slice(0, 16);
  if (field.type === "date" && text.includes("T")) return text.slice(0, 10);
  return text;
}

function friendlyFieldError(label: string, message: string): string {
  if (/required|blank|empty/i.test(message)) return `${label} is required.`;
  if (/uuid/i.test(message)) return `Choose a valid ${label.toLowerCase()}.`;
  if (/date|datetime/i.test(message)) return `Enter a valid ${label.toLowerCase()}.`;
  if (/greater than zero|> 0|greater than 0/i.test(message)) return `${label} must be greater than zero.`;
  if (/at least/i.test(message)) return `${label} is too short.`;
  if (/at most/i.test(message)) return `${label} is too long.`;
  return `${label} is invalid.`;
}

export default function EntityForm({ homeId, module, entityId }: { homeId: string; module: string; entityId?: string }) {
  const config = forms[module];
  const router = useRouter();
  const [members, setMembers] = useState<Member[]>([]);
  const [currency, setCurrency] = useState("");
  const [values, setValues] = useState<Record<string, string | string[]>>(() => {
    const row = snapshot(module, entityId);
    const initial: Record<string, string | string[]> = {};
    for (const field of config.fields) {
      initial[field.name] = field.type === "members"
        ? Array.isArray(row[field.name]) ? (row[field.name] as string[]) : []
        : valueFrom(row, field);
    }
    return initial;
  });
  const [selectedMembers, setSelectedMembers] = useState<string[]>(() => {
    const row = snapshot(module, entityId);
    return Array.isArray(row.member_ids) ? row.member_ids as string[] : [];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const originRef = useRef<string | null>(null);

  const primaryFields = useMemo(() => config.fields.filter((field) => field.group !== "details" && field.type !== "members"), [config]);
  const detailFields = useMemo(() => config.fields.filter((field) => field.group === "details" && field.type !== "members"), [config]);
  const memberFields = useMemo(() => config.fields.filter((field) => field.type === "members"), [config]);
  const inputProps = (name: string) => ({
    id: `field-${name}`,
    "aria-invalid": Boolean(fieldErrors[name]),
    "aria-describedby": fieldErrors[name] ? `field-error-${name}` : undefined,
  });

  useEffect(() => {
    let alive = true;
    void Promise.all([
      apiFetch<ListResponse<Member>>(`/homes/${homeId}/members`),
      apiFetch<Home>(`/homes/${homeId}`),
      apiFetch<Profile>("/me"),
    ]).then(([memberData, homeData, me]) => {
      if (!alive) return;
      setMembers(memberData.items);
      setCurrency(homeData.currency);
      if (module === "expenses" && !entityId && !snapshot(module).payer_id) {
        setValues((current) => current.payer_id ? current : { ...current, payer_id: me.id });
      }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [homeId, module, entityId]);

  useEffect(() => {
    try {
      const referrer = new URL(document.referrer);
      const path = `${referrer.pathname}${referrer.search}`;
      if (referrer.origin === window.location.origin && path.startsWith(`/homes/${homeId}`) && !path.includes("/new") && !path.includes("/edit")) {
        originRef.current = path;
      }
    } catch {
      originRef.current = null;
    }
  }, [homeId]);

  const update = useCallback((name: string, value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
    setDirty(true);
  }, []);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const payload: Record<string, unknown> = {};
    for (const field of config.fields) {
      const raw = values[field.name];
      if (field.type === "members") {
        payload[field.name] = selectedMembers;
        continue;
      }
      const text = String(raw ?? "").trim();
      if (!text) {
        if (field.required) { setError(`${field.label} is required.`); return; }
        payload[field.name] = null;
        continue;
      }
      if (field.minor) {
        const amount = Number(text);
        if (!Number.isFinite(amount) || amount <= 0) { setError(`${field.label} must be greater than zero.`); return; }
        payload.amount_minor = Math.round(amount * 100);
        continue;
      }
      if (field.name === "cadence_days" || field.name === "ttl_hours") {
        const count = Number(text);
        if (!Number.isInteger(count) || count <= 0) { setError("Enter a whole number greater than zero."); return; }
        payload[field.name] = count;
        continue;
      }
      if (field.type === "member") payload[field.name] = text;
      else if (field.type === "datetime-local") payload[field.name] = new Date(text).toISOString();
      else payload[field.name] = text;
    }
    const patch = Boolean(entityId) && ["expenses", "tasks", "shopping", "calendar"].includes(module);
    setBusy(true);
    setError(null);
    setFieldErrors({});
    void (async () => {
      try {
        const init: RequestInit = { method: patch ? "PATCH" : config.method, body: jsonBody(payload) };
        if (config.idempotent && !patch) init.headers = { "Idempotency-Key": crypto.randomUUID() };
        await apiFetch(config.endpoint(homeId, entityId), init);
        setDirty(false);
        if (entityId) sessionStorage.removeItem(`shared-home-form:${module}:${entityId}`);
        router.push(originRef.current ?? config.listHref(homeId));
      } catch (cause) {
        if (cause instanceof ApiError && Object.keys(cause.fields).length) {
          const next: Record<string, string> = {};
          for (const [name, message] of Object.entries(cause.fields)) {
            const fieldName = name === "amount_minor" ? "amount" : name;
            const field = config.fields.find((item) => item.name === fieldName);
            next[fieldName] = friendlyFieldError(field?.label ?? "This field", message);
          }
          setFieldErrors(next);
          setError("Check the highlighted fields.");
          requestAnimationFrame(() => document.getElementById(`field-${Object.keys(next)[0]}`)?.focus());
        } else {
          setError(cause instanceof ApiError ? cause.message : "Could not save. Check the fields and try again.");
        }
      } finally {
        setBusy(false);
      }
    })();
  };

  const renderField = (field: FormField) => {
    if (field.minor) {
      return (
        <Field key={field.name} label={field.label} hint={field.hint} error={fieldErrors[field.name]} errorId={`field-error-${field.name}`}>
          <div className="relative mt-2">
            <input
              {...inputProps(field.name)}
              className="ui-hero-amount pr-20"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              placeholder="0.00"
              required={field.required}
              value={String(values[field.name] ?? "")}
              onChange={(event) => update(field.name, event.target.value)}
            />
            {currency ? <span className="ui-muted absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold">{currency}</span> : null}
          </div>
        </Field>
      );
    }
    const control = field.type === "textarea" ? (
      <textarea {...inputProps(field.name)} className="ui-input mt-2" rows={3} value={String(values[field.name] ?? "")} onChange={(event) => update(field.name, event.target.value)} />
    ) : field.type === "member" ? (
      <select {...inputProps(field.name)} className="ui-input mt-2" value={String(values[field.name] ?? "")} onChange={(event) => update(field.name, event.target.value)}>
        <option value="">Choose a member</option>
        {members.map((member) => <option key={member.user_id} value={member.user_id}>{member.display_name}</option>)}
      </select>
    ) : (
      <>
        <input
          {...inputProps(field.name)}
          className="ui-input mt-2"
          type={field.type}
          inputMode={field.type === "number" ? "numeric" : undefined}
          list={field.choices ? `choices-${field.name}` : undefined}
          placeholder={field.placeholder}
          required={field.required}
          value={String(values[field.name] ?? "")}
          onChange={(event) => update(field.name, event.target.value)}
        />
        {field.choices ? (
          <datalist id={`choices-${field.name}`}>
            {field.choices.map((choice) => <option key={choice} value={choice} />)}
          </datalist>
        ) : null}
      </>
    );
    return <Field key={field.name} label={field.label} hint={field.hint} error={fieldErrors[field.name]} errorId={`field-error-${field.name}`}>{control}</Field>;
  };

  return (
    <FormLayout
      title={entityId ? config.title.replace("New", "Edit") : config.title}
      subtitle={config.subtitle}
      homeHref={`/homes/${homeId}`}
      cancelHref={config.listHref(homeId)}
      onSubmit={submit}
      busy={busy}
      submitLabel={entityId ? "Save changes" : "Create"}
      error={error}
      dirty={dirty}
    >
      {primaryFields.length ? (
        <div className="ui-form-grid mb-4">
          {primaryFields.map((field) => <div key={field.name} className={field.type === "textarea" || field.minor ? "ui-span-2" : undefined}>{renderField(field)}</div>)}
        </div>
      ) : null}

      {detailFields.length ? (
        <div className="mb-4">
          <GroupedList title="More details">
            <div className="ui-form-grid p-4">
              {detailFields.map((field) => <div key={field.name} className={field.type === "textarea" ? "ui-span-2" : undefined}>{renderField(field)}</div>)}
            </div>
          </GroupedList>
        </div>
      ) : null}

      {memberFields.length ? memberFields.map((field) => (
        <div key={field.name} className="mb-4">
          <GroupedList title={field.label}>
            <div className="p-1">
              {members.map((member) => (
                <ListRow
                  key={member.user_id}
                  title={member.display_name}
                  trailing={<input type="checkbox" aria-label={`Include ${member.display_name}`} checked={selectedMembers.includes(member.user_id)} onChange={(event) => {
                    setSelectedMembers((current) => event.target.checked ? [...current, member.user_id] : current.filter((id) => id !== member.user_id));
                    setDirty(true);
                  }} className="h-5 w-5 accent-[var(--accent)]" />}
                />
              ))}
            </div>
          </GroupedList>
        </div>
      )) : null}
    </FormLayout>
  );
}
