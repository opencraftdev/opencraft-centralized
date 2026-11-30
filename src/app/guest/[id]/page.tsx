import { GuestBoard } from "@/features/guest/GuestBoard";

export const dynamic = "force-dynamic";

// /guest/<taskId> — the board with that task's popup open (a shared link /t/<slug> lands here).
export default async function GuestTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GuestBoard openId={id} />;
}
