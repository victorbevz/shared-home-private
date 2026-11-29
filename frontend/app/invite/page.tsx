import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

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

  const supabase = await createClient();
  const { error } = await supabase.auth.getClaims();
  const { token } = await searchParams;
  if (error) {
    const next = token
      ? `/invite?token=${encodeURIComponent(token)}`
      : "/invite";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  return <InviteContent initialToken={token ?? ""} />;
}
