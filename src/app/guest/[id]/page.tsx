import { GuestTask } from "@/features/guest/GuestTask";

export const dynamic = "force-dynamic";

export default async function GuestTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GuestTask id={id} />;
}
