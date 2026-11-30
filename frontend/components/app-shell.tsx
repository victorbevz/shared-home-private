"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { apiFetch, ApiError, clearApiCache } from "@/lib/api";
import type { Home, ListResponse, Profile } from "@/lib/types";

import { Icon, type IconName } from "./ui";

const tabs: Array<{ key: string; label: string; icon: IconName; href: (id: string) => string }> = [
  { key: "home", label: "Home", icon: "home", href: () => "/dashboard" },
  { key: "money", label: "Money", icon: "wallet", href: (id) => `/homes/${id}/expenses` },
  { key: "shopping", label: "Shopping", icon: "cart", href: (id) => `/homes/${id}/shopping` },
  { key: "tasks", label: "Tasks", icon: "check", href: (id) => `/homes/${id}/tasks` },
  { key: "more", label: "More", icon: "more", href: (id) => `/homes/${id}/more` },
];

function selectedTab(pathname: string) {
  if (pathname.includes("/expenses") || pathname.includes("/settlements") || pathname.includes("/bills")) return "money";
  if (pathname.includes("/shopping")) return "shopping";
  if (pathname.includes("/tasks")) return "tasks";
  if (pathname.includes("/more") || pathname.includes("/settings") || pathname.includes("/calendar") || pathname.includes("/inventory") || pathname.includes("/rotations")) return "more";
  return "home";
}

function safeInternalPath(path: string | null): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  if (path.startsWith("/login") || path.startsWith("/profile")) return null;
  return path;
}

export default function AppShell({ homeId, children, profilePage = false }: { homeId?: string; children: ReactNode; profilePage?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [homes, setHomes] = useState<Home[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [storedHomeId, setStoredHomeId] = useState("");
  const [backHref, setBackHref] = useState("/dashboard");
  const active = selectedTab(pathname);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      apiFetch<ListResponse<Home>>("/homes").catch(() => ({ items: [] as Home[], next_cursor: null })),
      apiFetch<Profile>("/profile").catch((cause) => (cause instanceof ApiError ? null : null)),
    ]).then(([homeData, profileData]) => {
      if (!alive) return;
      setHomes(homeData.items);
      setProfile(profileData);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("shared-home-active-home");
    if (stored) setStoredHomeId(stored);
    const previous = safeInternalPath(sessionStorage.getItem("shared-home-return-to"));
    if (previous) setBackHref(previous);
  }, []);

  useEffect(() => {
    const current = safeInternalPath(pathname);
    if (current && current !== "/dashboard") sessionStorage.setItem("shared-home-return-to", current);
  }, [pathname]);

  const switchHome = (id: string) => {
    localStorage.setItem("shared-home-active-home", id);
    clearApiCache();
    router.push(`/homes/${id}`);
  };

  const effectiveHomeId = homeId || storedHomeId || homes[0]?.id || "";
  const moduleHref = (suffix: string) => effectiveHomeId ? `/homes/${effectiveHomeId}/${suffix}` : "/dashboard";
  const tabHref = (tab: (typeof tabs)[number]) => tab.key === "home" ? "/dashboard" : effectiveHomeId ? tab.href(effectiveHomeId) : "/dashboard";
  const current = homes.find((home) => home.id === effectiveHomeId)?.name ?? "Shared Home";

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden shrink-0 flex-col border-r p-5 lg:flex" style={{ width: "var(--sidebar-width)", background: "var(--surface)", borderColor: "var(--separator)" }}>
        <Link href="/dashboard" className="mb-6 flex items-center gap-3 px-2 text-xl font-bold"><Icon name="home" size={22} /> Shared Home</Link>
        <p className="ui-group-title">Household</p>
        <div className="ui-group mb-5">
          {homes.map((home) => (
            <button key={home.id} type="button" onClick={() => switchHome(home.id)} className="ui-row w-full text-left" aria-current={home.id === effectiveHomeId ? "page" : undefined}>
              <Icon name="home" size={18} />
              <span className="min-w-0 flex-1 truncate text-[15px]">{home.name}</span>
              {home.id === effectiveHomeId ? <Icon name="check" size={16} /> : null}
            </button>
          ))}
          {homes.length === 0 ? <p className="ui-muted p-3 text-sm">No households yet.</p> : null}
          <Link href="/homes/new" className="ui-row"><Icon name="plus" size={18} /> New household</Link>
        </div>
        <p className="ui-group-title">Everyday</p>
        <nav className="mb-5 flex flex-col gap-1">
          {tabs.slice(0, 4).map((tab) => (
            <Link key={tab.key} href={tabHref(tab)} aria-current={active === tab.key ? "page" : undefined} className={`ui-nav-link ${active === tab.key ? "ui-nav-active" : ""}`}>
              <Icon name={tab.icon} size={20} /><span className="flex-1 text-[15px] font-medium">{tab.label}</span>
            </Link>
          ))}
        </nav>
        <p className="ui-group-title">Household</p>
        <nav className="flex flex-col gap-1">
          <Link href={moduleHref("calendar")} aria-current={pathname.includes("/calendar") ? "page" : undefined} className={`ui-nav-link ${pathname.includes("/calendar") ? "ui-nav-active" : ""}`}><Icon name="calendar" size={20} /><span className="text-[15px] font-medium">Calendar</span></Link>
          <Link href={moduleHref("inventory")} aria-current={pathname.includes("/inventory") ? "page" : undefined} className={`ui-nav-link ${pathname.includes("/inventory") ? "ui-nav-active" : ""}`}><Icon name="box" size={20} /><span className="text-[15px] font-medium">Inventory</span></Link>
          <Link href={moduleHref("rotations")} aria-current={pathname.includes("/rotations") ? "page" : undefined} className={`ui-nav-link ${pathname.includes("/rotations") ? "ui-nav-active" : ""}`}><Icon name="repeat" size={20} /><span className="text-[15px] font-medium">Rotations</span></Link>
          <Link href={moduleHref("settings")} aria-current={pathname.includes("/settings") ? "page" : undefined} className={`ui-nav-link ${pathname.includes("/settings") ? "ui-nav-active" : ""}`}><Icon name="settings" size={20} /><span className="text-[15px] font-medium">Household settings</span></Link>
        </nav>
        <div className="mt-auto border-t pt-3" style={{ borderColor: "var(--separator)" }}>
          <Link href="/profile" aria-current={profilePage ? "page" : undefined} className={`ui-nav-link ${profilePage ? "ui-nav-active" : ""}`}><Icon name="person" size={20} /><span className="min-w-0 flex-1 truncate text-[15px] font-medium">{profile?.display_name ?? "Profile"}</span></Link>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2 backdrop-blur-lg lg:hidden" style={{ background: "color-mix(in srgb, var(--bg) 88%, transparent)", borderColor: "var(--separator)" }}>
          {profilePage ? (
            <>
              <button type="button" onClick={() => router.push(backHref)} aria-label="Back" className="flex min-h-11 min-w-11 items-center justify-center"><Icon name="arrow-left" /></button>
              <span className="min-w-0 flex-1 truncate text-center font-semibold">Profile</span>
              <Link href="/dashboard" aria-label="Home" className="flex min-h-11 min-w-11 items-center justify-center"><Icon name="home" /></Link>
            </>
          ) : (
            <>
              <Link href="/dashboard" className="min-w-0 truncate font-semibold">{current}</Link>
              <Link href="/profile" aria-label="Profile" className="flex min-h-11 min-w-11 items-center justify-center"><Icon name="person" /></Link>
            </>
          )}
        </header>
        <main className="ui-safe-bottom w-full">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t backdrop-blur-lg lg:hidden" style={{ height: "calc(var(--tab-height) + env(safe-area-inset-bottom))", background: "color-mix(in srgb, var(--bg) 88%, transparent)", borderColor: "var(--separator)" }} aria-label="Main navigation">
        {tabs.map((tab) => (
          <Link key={tab.key} href={tabHref(tab)} aria-current={active === tab.key ? "page" : undefined} className={`ui-tab ${active === tab.key ? "ui-tab-active" : ""}`}>
            <Icon name={tab.icon} size={23} /><span className="text-[11px] font-semibold">{tab.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
