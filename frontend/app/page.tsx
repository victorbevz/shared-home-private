import Link from "next/link";

import { GroupedList, Icon, ListRow } from "@/components/ui";

export default function Home() {
  return (
    <main className="ui-safe-bottom mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
      <header className="mb-6">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--accent)" }}><Icon name="home" size={18} /> Shared Home</p>
        <h1 className="text-[40px] font-bold leading-tight tracking-tight">Everything your home shares.</h1>
        <p className="ui-muted mt-3 max-w-xl text-base leading-7">Expenses, shopping, tasks, bills and household plans in one calm place for everyone at home.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/login" className="ui-button ui-button-primary px-5">Sign in</Link>
          <Link href="/dashboard" className="ui-button ui-button-secondary px-5">Open dashboard</Link>
        </div>
      </header>
      <GroupedList title="Getting started">
        <ListRow title="Create or join a household" detail="Invite the people you live with." icon="users" href="/login" />
        <ListRow title="Install on your phone" detail="On iPhone, use Share → Add to Home Screen in Safari." icon="home" href="/profile" />
        <ListRow title="Appearance and profile" detail="Choose light, dark or system appearance." icon="settings" href="/profile" />
      </GroupedList>
      <p className="ui-muted mt-4 text-xs">Private household data always requires a connection. Offline access shows a fallback screen only.</p>
    </main>
  );
}
