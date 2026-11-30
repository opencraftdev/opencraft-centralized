import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { GuestBoard } from "@/features/guest/GuestBoard";

export const dynamic = "force-dynamic";

// /guest — the tasks shared with this account, as a board (docs/TASKS.md → "Tamu task").
export default async function GuestHome() {
  const supabase = await createClient();
  const { data: member } = await supabase.rpc("is_allowed_user");
  if (member === true) redirect("/tasks");
  return <GuestBoard />;
}
