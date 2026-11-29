import { redirect } from "next/navigation";

import { requireSession } from "@/lib/supabase/server";

import InviteContent from "./invite-content";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  if (!configured) redirect("/login");

  const { token } = await searchParams;
  await requireSession(token ? `/invite?token=${encodeURIComponent(token)}` : undefined);

  return <InviteContent initialToken={token ?? ""} />;
}
