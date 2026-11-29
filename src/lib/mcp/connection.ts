// Bearer token → connection → Supabase client acting as that person (docs/CONNECT.md). Server only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { mintSession, refreshSession, sha256, userClient } from "./oauth";

export interface McpContext {
  connectionId: string;
  userId: string;
  email: string;
  clientName: string;
  /** Acts as the person: RLS, created_by = my_email(), notification actor. */
  db: SupabaseClient;
  /** Service role: only for things RLS does not cover (Google Drive bytes, activity log). */
  admin: SupabaseClient;
  origin: string;
}

export type AuthResult = { ctx: McpContext; error?: undefined } | { ctx?: undefined; error: "missing" | "invalid" | "forbidden" };

export async function authenticate(req: Request, origin: string): Promise<AuthResult> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) return { error: "missing" };
  const admin = createAdminClient();
  const { data: c } = await admin
    .from("mcp_connections")
    .select("id, user_id, email, client_name, access_expires_at, revoked_at, sb_access_token, sb_refresh_token, sb_expires_at, last_used_at")
    .eq("access_hash", sha256(m[1].trim()))
    .maybeSingle();
  if (!c || c.revoked_at || !c.access_expires_at || new Date(c.access_expires_at).getTime() < Date.now()) return { error: "invalid" };

  // Keep the person's Supabase session fresh (refresh, or mint a new one if the refresh token is gone).
  let access = c.sb_access_token as string | null;
  const patch: Record<string, unknown> = {};
  if (!access || !c.sb_expires_at || new Date(c.sb_expires_at).getTime() < Date.now() + 120_000) {
    const s = (c.sb_refresh_token && (await refreshSession(c.sb_refresh_token))) || (await mintSession(c.email).catch(() => null));
    if (!s) return { error: "invalid" };
    access = s.access_token;
    Object.assign(patch, { sb_access_token: s.access_token, sb_refresh_token: s.refresh_token, sb_expires_at: s.expires_at });
  }
  const db = userClient(access!);

  // Still on the allowlist? (Removed people lose access at once.)
  const { data: allowed } = await db.rpc("is_allowed_user");
  if (allowed !== true) return { error: "forbidden" };

  if (!c.last_used_at || Date.now() - new Date(c.last_used_at).getTime() > 60_000) patch.last_used_at = new Date().toISOString();
  if (Object.keys(patch).length) await admin.from("mcp_connections").update(patch).eq("id", c.id);

  return {
    ctx: { connectionId: c.id, userId: c.user_id, email: c.email, clientName: c.client_name, db, admin, origin },
  };
}

/** Ends a connection: tokens unusable, the kept Supabase session signed out. */
export async function revokeConnection(id: string): Promise<void> {
  const admin = createAdminClient();
  const { data: c } = await admin.from("mcp_connections").select("sb_access_token").eq("id", id).maybeSingle();
  if (c?.sb_access_token) await admin.auth.admin.signOut(c.sb_access_token, "local").catch(() => {});
  await admin
    .from("mcp_connections")
    .update({ revoked_at: new Date().toISOString(), access_hash: null, refresh_hash: null, sb_access_token: null, sb_refresh_token: null })
    .eq("id", id);
}

export async function logActivity(ctx: McpContext, tool: string, summary: string, error?: string) {
  await ctx.admin
    .from("mcp_activity")
    .insert({ connection_id: ctx.connectionId, user_id: ctx.userId, tool, summary: summary.slice(0, 300), ok: !error, error: error?.slice(0, 500) ?? null })
    .then(
      () => {},
      () => {},
    );
}
