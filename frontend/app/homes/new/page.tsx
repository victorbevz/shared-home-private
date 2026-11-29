import { redirect } from "next/navigation";

import { requireSession } from "@/lib/supabase/server";

import NewHomeForm from "./new-home-form";

export const dynamic = "force-dynamic";

export default async function NewHomePage() {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  if (!configured) redirect("/login");
  await requireSession();
  return <NewHomeForm />;
}
