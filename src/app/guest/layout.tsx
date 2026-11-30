import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { GuestShell } from "@/features/guest/GuestShell";

export const dynamic = "force-dynamic";

export const metadata = { title: "Task · OpenCraft" };

// Guest pages (docs/TASKS.md → "Tamu task"). Data only comes through the guest_* database functions,
// which check the caller's email against task_guests for each task.
export default async function GuestLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <GuestShell email={(user.email ?? "").toLowerCase()}>{children}</GuestShell>;
}
