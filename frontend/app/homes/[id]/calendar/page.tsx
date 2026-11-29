import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import CalendarManager from "./calendar-manager";

export const dynamic = "force-dynamic";

export default async function CalendarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  if (!configured) redirect("/login");

  const supabase = await createClient();
  const { error } = await supabase.auth.getUser();
  if (error) redirect("/login");

  const { id } = await params;
  return <CalendarManager homeId={id} />;
}
