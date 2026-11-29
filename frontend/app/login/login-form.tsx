"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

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

export default function LoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedPath = searchParams.get("next");
  const destination =
    requestedPath?.startsWith("/") && !requestedPath.startsWith("//")
      ? requestedPath
      : "/dashboard";
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (formError) errorSummaryRef.current?.focus();
  }, [formError]);

  function switchMode(next: Mode) {
    setMode(next);
    setErrors({});
    setSubmitted(false);
    setFormError(null);
    setInfo(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setInfo(null);

    const nextErrors = {
      email: validateEmail(email),
      password: validatePassword(password),
    };
    setErrors(nextErrors);
    setSubmitted(true);
    if (nextErrors.email || nextErrors.password) {
      setFormError("Fix the highlighted fields and try again.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      if (mode === "sign-up") {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) {
          setFormError(error.message);
          return;
        }
        if (!data.session) {
          setInfo("Check your email to confirm the account, then sign in.");
          switchMode("sign-in");
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          setFormError(error.message);
          return;
        }
      }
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
      {!configured ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
          Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in
          frontend/.env.local to enable sign-in.
        </p>
      ) : null}

      <div className="flex gap-2 rounded-lg bg-slate-100 p-1" role="tablist">
        {(["sign-in", "sign-up"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => switchMode(value)}
            className={`min-h-11 flex-1 rounded-md px-3 text-sm font-medium transition-colors ${
              mode === value
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {value === "sign-in" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="email" className="block text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            disabled={busy || !configured}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => {
              if (email) setErrors((current) => ({ ...current, email: validateEmail(email) }));
            }}
            aria-invalid={Boolean(submitted && errors.email)}
            aria-describedby={submitted && errors.email ? "email-error" : undefined}
            className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-60"
          />
          {submitted && errors.email ? (
            <p id="email-error" className="text-sm text-red-700">{errors.email}</p>
          ) : null}
        </div>

        <div className="space-y-1">
          <label htmlFor="password" className="block text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-up" ? "new-password" : PASSWORD_AUTOCOMPLETE}
            value={password}
            disabled={busy || !configured}
            onChange={(event) => setPassword(event.target.value)}
            onBlur={() => {
              if (password) setErrors((current) => ({ ...current, password: validatePassword(password) }));
            }}
            aria-invalid={Boolean(submitted && errors.password)}
            aria-describedby={submitted && errors.password ? "password-error" : undefined}
            className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-60"
          />
          {submitted && errors.password ? (
            <p id="password-error" className="text-sm text-red-700">{errors.password}</p>
          ) : null}
        </div>

        {formError ? (
          <div
            ref={errorSummaryRef}
            role="alert"
            tabIndex={-1}
            className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 outline-none"
          >
            {formError}
          </div>
        ) : null}
        {info ? (
          <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            {info}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy || !configured}
          className="min-h-11 w-full rounded-lg bg-emerald-700 px-4 text-base font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy
            ? "Please wait…"
            : mode === "sign-in"
              ? "Sign in"
              : "Create account"}
        </button>
      </form>
    </div>
  );
}
