import { redirect } from "next/navigation";

import AppShell from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";

export default async function HomeLayout({
  children,
  params,
}: {
  children: React.ReactNode;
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
  return <AppShell homeId={id}>{children}</AppShell>;
}
