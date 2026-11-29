import { createAdminClient } from "@/lib/supabase/admin";
import {
  CORS,
  getClient,
  issueTokens,
  json,
  mintSession,
  oauthError,
  pkceS256,
  safeEqual,
  sha256,
  type McpClientRow,
} from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/oauth/token — authorization_code (PKCE S256) and refresh_token grants (docs/CONNECT.md).

async function readParams(req: Request): Promise<URLSearchParams> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v ?? "")]));
  }
  return new URLSearchParams(await req.text());
}

/** client_id + optional secret from the form or HTTP Basic. */
function clientCreds(req: Request, p: URLSearchParams): { id: string | null; secret: string | null } {
  const basic = req.headers.get("authorization");
  if (basic?.toLowerCase().startsWith("basic ")) {
    const [id, secret] = Buffer.from(basic.slice(6), "base64").toString().split(":");
    return { id: decodeURIComponent(id ?? ""), secret: decodeURIComponent(secret ?? "") };
  }
  return { id: p.get("client_id"), secret: p.get("client_secret") };
}

function clientOk(client: McpClientRow, secret: string | null) {
  if (!client.secret_hash) return true; // public client, PKCE protects the code
  return !!secret && safeEqual(sha256(secret), client.secret_hash);
}

export async function POST(req: Request) {
  const p = await readParams(req);
  const db = createAdminClient();
  const creds = clientCreds(req, p);
  const grant = p.get("grant_type");

  if (grant === "authorization_code") {
    const code = p.get("code") ?? "";
    const verifier = p.get("code_verifier") ?? "";
    const { data: row } = await db.from("mcp_auth_codes").select("*").eq("code_hash", sha256(code)).maybeSingle();
    if (!row) return oauthError("invalid_grant", "Unknown or used code");
    await db.from("mcp_auth_codes").delete().eq("code_hash", row.code_hash); // single use
    if (new Date(row.expires_at).getTime() < Date.now()) return oauthError("invalid_grant", "Code expired");
    const client = await getClient(db, creds.id ?? row.client_id);
    if (!client || client.id !== row.client_id || !clientOk(client, creds.secret)) return oauthError("invalid_client", "Client authentication failed", 401);
    if ((p.get("redirect_uri") ?? row.redirect_uri) !== row.redirect_uri) return oauthError("invalid_grant", "redirect_uri mismatch");
    if (!verifier || pkceS256(verifier) !== row.code_challenge) return oauthError("invalid_grant", "PKCE verification failed");

    let session;
    try {
      session = await mintSession(row.email);
    } catch (e) {
      return oauthError("server_error", (e as Error).message, 500);
    }
    const { data: conn, error } = await db
      .from("mcp_connections")
      .insert({
        user_id: row.user_id,
        email: row.email,
        client_id: client.id,
        client_name: client.name,
        sb_access_token: session.access_token,
        sb_refresh_token: session.refresh_token,
        sb_expires_at: session.expires_at,
      })
      .select("id")
      .single();
    if (error || !conn) return oauthError("server_error", error?.message ?? "connection", 500);
    return json(await issueTokens(db, conn.id));
  }

  if (grant === "refresh_token") {
    const refresh = p.get("refresh_token") ?? "";
    const { data: conn } = await db
      .from("mcp_connections")
      .select("id, client_id, refresh_expires_at, revoked_at")
      .eq("refresh_hash", sha256(refresh))
      .maybeSingle();
    if (!conn || conn.revoked_at || new Date(conn.refresh_expires_at).getTime() < Date.now())
      return oauthError("invalid_grant", "Refresh token is invalid, expired or revoked");
    const client = await getClient(db, conn.client_id);
    if (client && (creds.id ?? client.id) !== client.id) return oauthError("invalid_client", "Client mismatch", 401);
    if (client && !clientOk(client, creds.secret)) return oauthError("invalid_client", "Client authentication failed", 401);
    return json(await issueTokens(db, conn.id));
  }

  return oauthError("unsupported_grant_type", `grant_type ${grant ?? "(none)"} is not supported`);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
