import { createAdminClient } from "@/lib/supabase/admin";
import { CORS, sha256 } from "@/lib/mcp/oauth";
import { revokeConnection } from "@/lib/mcp/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/oauth/revoke — RFC 7009. Either token of a connection ends the whole connection.
export async function POST(req: Request) {
  const p = new URLSearchParams(await req.text());
  const t = p.get("token") ?? "";
  if (t) {
    const db = createAdminClient();
    const h = sha256(t);
    const { data } = await db.from("mcp_connections").select("id").or(`access_hash.eq.${h},refresh_hash.eq.${h}`).maybeSingle();
    if (data) await revokeConnection(data.id);
  }
  return new Response(null, { status: 200, headers: CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
