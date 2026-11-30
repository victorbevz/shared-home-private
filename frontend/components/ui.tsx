"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

export type IconName =
  | "home" | "wallet" | "cart" | "check" | "more" | "calendar" | "box"
  | "repeat" | "users" | "settings" | "person" | "plus" | "chevron"
  | "trash" | "archive" | "undo" | "edit" | "close" | "arrow-left" | "clock"
  | "monitor" | "sun" | "moon" | "download" | "logout";

const paths: Record<IconName, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5M5.5 9v10h5v-6h3v6h5V9" />,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18M16 14h2" /></>,
  cart: <><path d="M3 4h2l2.2 10h11L20 7H6" /><circle cx="9" cy="19" r="1" /><circle cx="17" cy="19" r="1" /></>,
  check: <path d="m4 12 5 5L20 6" />,
  more: <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  box: <><path d="m12 3 9 5v8l-9 5-9-5V8z" /><path d="m3 8 9 5 9-5M12 13v8" /></>,
  repeat: <><path d="M4 8h13l-3-3M20 16H7l3 3" /></>,
  users: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5" /><path d="M16 6a3 3 0 0 1 0 6M17 15c2.5.4 4 2 4 5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" /></>,
  archive: <><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8M10 12h4" /></>,
  undo: <path d="M4 10h10a5 5 0 0 1 0 10H8M4 10l4-4M4 10l4 4" />,
  edit: <path d="M4 20h4L20 8l-4-4L4 16zM14 6l4 4" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  "arrow-left": <path d="M20 12H4M4 12l6-6M4 12l6 6" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l4 2" /></>,
  monitor: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5" />,
  download: <><path d="M12 3v12M8 11l4 4 4-4M4 19h16" /></>,
  logout: <><path d="M10 4H5v16h5M14 8l4 4-4 4M9 12h9" /></>,
};

export function Icon({ name, size = 20, style }: { name: IconName; size?: number; style?: React.CSSProperties }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, ...style }}
    >
      {paths[name]}
    </svg>
  );
}

export function PageHeader({
  title,
  subtitle,
  homeHref,
  showHome = false,
  actions,
}: {
  title: string;
  subtitle?: string;
  homeHref: string;
  showHome?: boolean;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="ui-title truncate">{title}</h1>
          {subtitle ? <p className="ui-muted mt-1 text-[15px]">{subtitle}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {showHome ? <Link href={homeHref} className="ui-button ui-button-secondary text-sm"><Icon name="home" size={17} /> Home</Link> : null}
        </div>
      </div>
    </header>
  );
}

export function GroupedList({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="mb-5">
      {title || action ? (
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <h2 className="ui-group-title">{title}</h2>
          {action}
        </div>
      ) : null}
      <div className="ui-group">{children}</div>
    </section>
  );
}

export function ListRow({
  title,
  detail,
  icon,
  href,
  trailing,
  onClick,
  danger,
  iconColor,
}: {
  title: ReactNode;
  detail?: ReactNode;
  icon?: IconName;
  href?: string;
  trailing?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  iconColor?: string;
}) {
  const content = (
    <>
      {icon ? <span style={{ color: danger ? "var(--destructive)" : iconColor ?? "var(--accent)" }}><Icon name={icon} /></span> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium">{title}</span>
        {detail ? <span className="ui-muted mt-0.5 block text-[13px]">{detail}</span> : null}
      </span>
      {trailing ?? (href ? <span style={{ color: "var(--text-secondary)" }}><Icon name="chevron" size={18} /></span> : null)}
    </>
  );
  const className = "ui-row w-full text-left no-underline";
  if (href) return <Link href={href} className={className}>{content}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={className}>{content}</button>;
  return <div className={className}>{content}</div>;
}

export function SummaryCard({ label, value, detail, tone, icon }: { label: string; value: ReactNode; detail?: ReactNode; tone?: "positive" | "negative"; icon?: IconName }) {
  return (
    <div className="ui-group flex-1 p-4">
      <p className="ui-group-title flex items-center gap-2">{icon ? <Icon name={icon} size={16} /> : null}{label}</p>
      <p className={`ui-metric mt-2 ${tone === "positive" ? "ui-positive" : tone === "negative" ? "ui-negative" : ""}`}>{value}</p>
      {detail ? <p className="ui-muted mt-2 text-sm">{detail}</p> : null}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  className = "mb-4",
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={`ui-segmented ${className}`} role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function OverflowMenu({ items, label = "More actions" }: {
  items: Array<{ label: string; icon?: IconName; onClick: () => void; danger?: boolean }>;
  label?: string;
}) {
  return (
    <details className="relative">
      <summary className="ui-button ui-button-secondary min-w-11 cursor-pointer px-3" aria-label={label}>
        <Icon name="more" size={18} />
      </summary>
      <div className="absolute right-0 z-20 mt-1 min-w-48 overflow-hidden rounded-xl border" style={{ background: "var(--surface)", borderColor: "var(--separator)" }}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              item.onClick();
            }}
            className={`flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm ${item.danger ? "ui-negative" : ""}`}
          >
            {item.icon ? <Icon name={item.icon} size={17} /> : null}{item.label}
          </button>
        ))}
      </div>
    </details>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  destructive = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center" style={{ background: "rgba(0,0,0,0.4)" }} onMouseDown={onCancel}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl p-5" style={{ background: "var(--surface)" }} onMouseDown={(event) => event.stopPropagation()}>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="ui-muted mt-2 text-sm">{message}</p>
        {children}
        <div className="mt-5 flex flex-col gap-2">
          <button ref={confirmRef} type="button" className={`ui-button ${destructive ? "ui-button-danger" : "ui-button-primary"}`} onClick={onConfirm}>{confirmLabel}</button>
          <button type="button" className="ui-button ui-button-secondary" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export function FormLayout({ title, subtitle, homeHref, cancelHref, children, onSubmit, busy, submitLabel = "Save", error, dirty }: {
  title: string;
  subtitle?: string;
  homeHref: string;
  cancelHref: string;
  children: ReactNode;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  submitLabel?: string;
  error: string | null;
  dirty: boolean;
}) {
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [pendingPop, setPendingPop] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const router = useRouter();
  const currentUrlRef = useRef(typeof window === "undefined" ? "" : window.location.href);

  useEffect(() => {
    if (dirty) currentUrlRef.current = window.location.href;
    else setAcknowledged(false);
  }, [dirty]);

  useEffect(() => {
    if (!dirty || acknowledged || pendingHref) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      const href = anchor?.getAttribute("href");
      if (!anchor || !href || href.startsWith("#") || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, acknowledged, pendingHref]);

  useEffect(() => {
    if (!dirty || acknowledged) return;
    const onPop = () => {
      if (!currentUrlRef.current) return;
      window.history.pushState(null, "", currentUrlRef.current);
      setPendingPop(true);
      setPendingHref(currentUrlRef.current);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [dirty, acknowledged]);

  useUnsavedChanges(dirty && !acknowledged && !pendingHref);

  const discard = () => {
    setAcknowledged(true);
    if (pendingPop) {
      setPendingPop(false);
      setPendingHref(null);
      window.history.go(-1);
      return;
    }
    if (pendingHref) router.push(pendingHref);
  };

  return (
    <main className="ui-page ui-page-narrow">
      <PageHeader title={title} subtitle={subtitle} homeHref={homeHref} showHome />
      <form onSubmit={onSubmit} noValidate>
        {error ? <p role="alert" className="ui-group mb-4 p-4 text-sm ui-negative">{error}</p> : null}
        {children}
        <div className="sticky bottom-0 z-10 mt-5 flex gap-2 border-t py-3 ui-safe-bottom" style={{ background: "var(--bg)", borderColor: "var(--separator)" }}>
          <button type="submit" disabled={busy} className="ui-button ui-button-primary flex-1">{busy ? "Saving…" : submitLabel}</button>
          <Link href={cancelHref} className="ui-button ui-button-secondary">Cancel</Link>
        </div>
      </form>
      <ConfirmDialog
        open={Boolean(pendingHref) && !acknowledged}
        title="Discard unsaved changes?"
        message="Your edits have not been saved. Leave this form anyway?"
        confirmLabel="Discard"
        destructive
        onConfirm={discard}
        onCancel={() => { setPendingHref(null); setPendingPop(false); }}
      />
    </main>
  );
}

export function Field({ label, children, hint, error, errorId }: { label: string; children: ReactNode; hint?: string; error?: string; errorId?: string }) {
  return (
    <label className="block">
      <span className="ui-label">{label}</span>
      {children}
      {error ? <span id={errorId} role="alert" className="mt-1 block text-[13px]" style={{ color: "var(--destructive)" }}>{error}</span> : hint ? <span className="ui-muted mt-1 block text-xs">{hint}</span> : null}
    </label>
  );
}

export function EmptyState({ title, message, icon, action, actionHref, actionLabel }: { title: string; message: string; icon?: IconName; action?: ReactNode; actionHref?: string; actionLabel?: string }) {
  return (
    <div className="px-4 py-8 text-center">
      {icon ? <span className="mx-auto mb-2 inline-flex" style={{ color: "var(--text-secondary)" }}><Icon name={icon} size={28} /></span> : null}
      <p className="font-semibold">{title}</p>
      <p className="ui-muted mx-auto mt-1 max-w-sm text-sm">{message}</p>
      {actionHref && actionLabel ? <div className="mt-3 flex justify-center"><Link href={actionHref} className="ui-button ui-button-primary">{actionLabel}</Link></div> : action ? <div className="mt-3 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return <p role="alert" className="ui-group mb-4 p-4 text-sm ui-negative">{message}</p>;
}

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return <div role="status" className="pointer-events-none fixed inset-x-4 top-4 z-[70] mx-auto max-w-sm rounded-xl px-4 py-3 text-center text-sm" style={{ background: "var(--text)", color: "var(--bg)" }}>{message}</div>;
}

export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

export function money(minor: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(minor / 100);
}

export function formatDate(value: string) {
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

export function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message || fallback : fallback;
}
