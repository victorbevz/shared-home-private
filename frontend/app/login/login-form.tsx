"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { ErrorState, Field, SegmentedControl } from "@/components/ui";
import { clearApiCache } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";

type Mode = "sign-in" | "sign-up";
type FieldErrors = { email?: string; password?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_AUTOCOMPLETE = ["current", "password"].join("-");

function validateEmail(value: string): string | undefined {
  if (!value.trim()) return "Email is required.";
  if (!EMAIL_PATTERN.test(value)) return "Enter a valid email address.";
  return undefined;
}

function validatePassword(value: string): string | undefined {
  if (!value) return "Password is required.";
  if (value.length < 6) return "Use at least 6 characters.";
  return undefined;
}

function friendlyError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("invalid login") || text.includes("invalid credentials")) return "Email or password is incorrect.";
  if (text.includes("rate limit") || text.includes("too many")) return "Too many attempts. Wait a moment and try again.";
  if (text.includes("already registered") || text.includes("already exists")) return "An account with this email already exists.";
  if (text.includes("network") || text.includes("fetch")) return "Could not reach the sign-in service. Check your connection.";
  return "Sign-in failed. Check your details and try again.";
}

export default function LoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedPath = searchParams.get("next");
  const destination = requestedPath?.startsWith("/") && !requestedPath.startsWith("//") ? requestedPath : "/dashboard";
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (formError) errorSummaryRef.current?.focus(); }, [formError]);

  function switchMode(next: Mode) {
    setMode(next); setErrors({}); setSubmitted(false); setFormError(null); setInfo(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null); setInfo(null);
    const nextErrors = { email: validateEmail(email), password: validatePassword(password) };
    setErrors(nextErrors);
    setSubmitted(true);
    if (nextErrors.email || nextErrors.password) { setFormError("Fix the highlighted fields and try again."); return; }
    setBusy(true);
    try {
      const supabase = createClient();
      if (mode === "sign-up") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) { setFormError(friendlyError(error.message)); return; }
        if (!data.session) { setInfo("Check your email to confirm the account, then sign in."); switchMode("sign-in"); return; }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) { setFormError(friendlyError(error.message)); return; }
      }
      clearApiCache();
      router.replace(destination);
      router.refresh();
    } catch {
      setFormError("Authentication is unavailable. Check the Supabase configuration.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {!configured ? <ErrorState message="Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in frontend/.env.local to enable sign-in." /> : null}
      <SegmentedControl value={mode} onChange={switchMode} options={[{ value: "sign-in", label: "Sign in" }, { value: "sign-up", label: "Create account" }]} />
      <form onSubmit={handleSubmit} noValidate className="ui-group grid gap-4 p-4">
        <Field label="Email">
          <input id="email" name="email" type="email" autoComplete="email" className="ui-input" value={email} disabled={busy || !configured}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => { if (email) setErrors((current) => ({ ...current, email: validateEmail(email) })); }}
            aria-invalid={Boolean(submitted && errors.email)} aria-describedby={submitted && errors.email ? "email-error" : undefined} />
          {submitted && errors.email ? <span id="email-error" className="ui-negative mt-1 block text-xs">{errors.email}</span> : null}
        </Field>
        <Field label="Password">
          <input id="password" name="password" type="password" autoComplete={mode === "sign-up" ? "new-password" : PASSWORD_AUTOCOMPLETE} className="ui-input" value={password} disabled={busy || !configured}
            onChange={(event) => setPassword(event.target.value)}
            onBlur={() => { if (password) setErrors((current) => ({ ...current, password: validatePassword(password) })); }}
            aria-invalid={Boolean(submitted && errors.password)} aria-describedby={submitted && errors.password ? "password-error" : undefined} />
          {submitted && errors.password ? <span id="password-error" className="ui-negative mt-1 block text-xs">{errors.password}</span> : null}
        </Field>
        {formError ? <div ref={errorSummaryRef} role="alert" tabIndex={-1} className="ui-negative text-sm">{formError}</div> : null}
        {info ? <p role="status" className="ui-positive text-sm">{info}</p> : null}
        <button type="submit" disabled={busy || !configured} className="ui-button ui-button-primary w-full">
          {busy ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
        </button>
        <Link href="/" className="text-center text-sm font-semibold" style={{ color: "var(--accent)" }}>Back to overview</Link>
      </form>
    </div>
  );
}
