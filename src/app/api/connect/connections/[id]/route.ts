import { NextResponse } from "next/server";
import { requireAllowedUser } from "@/lib/auth/allowed";
import { createAdminClient } from "@/lib/supabase/admin";
import { revokeConnection } from "@/lib/mcp/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/connect/connections/:id — "Putuskan" on /connect (docs/CONNECT.md). Own connections only.
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAllowedUser();
  if (auth.error) return auth.error;
  const { id } = await ctx.params;
  const { data } = await createAdminClient().from("mcp_connections").select("user_id").eq("id", id).maybeSingle();
  if (!data || data.user_id !== auth.user.id) return NextResponse.json({ error: "Koneksi tidak ditemukan" }, { status: 404 });
  await revokeConnection(id);
  return NextResponse.json({ ok: true });
}
