import { createAdminClient } from "@/lib/supabase/admin";
import { CORS, json, oauthError, sha256, token, validRedirectUri } from "@/lib/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/oauth/register — dynamic client registration (RFC 7591), docs/CONNECT.md.
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return oauthError("invalid_client_metadata", "Body must be JSON");
  }
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri))
    return oauthError("invalid_redirect_uri", "redirect_uris must be https (or http on localhost) URLs");
  const method = String(body.token_endpoint_auth_method ?? "none");
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method))
    return oauthError("invalid_client_metadata", `token_endpoint_auth_method ${method} is not supported`);
  const name = String(body.client_name ?? "MCP client").slice(0, 80) || "MCP client";

  const id = token("occ");
  const secret = method === "none" ? null : token("ocs");
  const { error } = await createAdminClient()
    .from("mcp_clients")
    .insert({ id, secret_hash: secret ? sha256(secret) : null, name, redirect_uris: uris });
  if (error) return oauthError("server_error", error.message, 500);

  return json(
    {
      client_id: id,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: method,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201,
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
