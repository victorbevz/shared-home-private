import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import ShoppingManager from "./shopping-manager";

export const dynamic = "force-dynamic";

export default async function ShoppingPage({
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
  const { error } = await supabase.auth.getClaims();
  if (error) redirect("/login");

  const { id } = await params;
  return <ShoppingManager homeId={id} />;
}
