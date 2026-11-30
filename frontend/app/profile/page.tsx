import { redirect } from "next/navigation";

import AppShell from "@/components/app-shell";
import { requireSession } from "@/lib/supabase/server";

import ProfileManager from "./profile-manager";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  if (!configured) redirect("/login");
  await requireSession();
  return <AppShell profilePage><ProfileManager /></AppShell>;
}
