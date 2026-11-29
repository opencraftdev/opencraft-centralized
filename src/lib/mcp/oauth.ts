// OAuth 2.1 authorization server for the OpenCraft MCP server (docs/CONNECT.md).
// Clients (Claude.ai, Claude Desktop, Claude Code…) register themselves (RFC 7591), send the person to
// /oauth/authorize (they log in with Google like on the dashboard and press "Izinkan"), then trade the code
// for our own opaque tokens at /api/oauth/token. Each connection keeps a Supabase session of that person,
// so every MCP tool runs as them (RLS, "Rafi menambah…" in notifications). Server only.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export const ACCESS_TTL_S = 24 * 3600; // access token: 1 day
export const REFRESH_TTL_S = 180 * 24 * 3600; // refresh token: 180 days (rotated on every use)
export const CODE_TTL_S = 5 * 60;
export const SCOPE = "opencraft";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Public origin of this request (custom domain behind Vercel). */
export function originOf(req: Request): string {
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? new URL(req.url).host;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto.split(",")[0]}://${host.split(",")[0]}`;
}

export const resourceUrl = (origin: string) => `${origin}/api/mcp`;

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE],
    service_documentation: `${origin}/connect`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: [SCOPE],
    resource_name: "OpenCraft",
    resource_documentation: `${origin}/connect`,
  };
}

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id, last-event-id",
  "access-control-expose-headers": "www-authenticate, mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400",
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...extra },
  });
}

export const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

/** redirect_uri rules: https anywhere, or http on loopback (Claude Code / Desktop local callbacks). */
export function validRedirectUri(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    // Native-app custom schemes (e.g. claude://), never javascript:/data:
    return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !["javascript:", "data:", "file:", "vbscript:"].includes(url.protocol);
  } catch {
    return false;
  }
}

export function pkceS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export interface McpClientRow {
  id: string;
  secret_hash: string | null;
  name: string;
  redirect_uris: string[];
}

export async function getClient(db: SupabaseClient, id: string | null | undefined): Promise<McpClientRow | null> {
  if (!id) return null;
  const { data } = await db.from("mcp_clients").select("id, secret_hash, name, redirect_uris").eq("id", id).maybeSingle();
  return (data as McpClientRow | null) ?? null;
}

// ── Supabase session of the person (lets the tools run as them) ──

const anon = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

export interface SbSession {
  access_token: string;
  refresh_token: string;
  expires_at: string; // ISO
}

/** New Supabase session for an existing account (admin magic link, verified server-side; no email is sent). */
export async function mintSession(email: string): Promise<SbSession> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) throw new Error(`session: ${error?.message ?? "no link"}`);
  const v = await anon().auth.verifyOtp({ type: "email", token_hash: data.properties.hashed_token });
  const s = v.data.session;
  if (v.error || !s) throw new Error(`session: ${v.error?.message ?? "no session"}`);
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: new Date((s.expires_at ?? 0) * 1000).toISOString() };
}

export async function refreshSession(refreshToken: string): Promise<SbSession | null> {
  const r = await anon().auth.refreshSession({ refresh_token: refreshToken });
  const s = r.data.session;
  if (r.error || !s) return null;
  return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: new Date((s.expires_at ?? 0) * 1000).toISOString() };
}

/** Supabase client that acts as the person (anon key + their JWT → RLS, my_email(), notification actor). */
export function userClient(accessToken: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Issues a fresh access + refresh token pair for a connection row. */
export async function issueTokens(db: SupabaseClient, connectionId: string) {
  const access = token("oca");
  const refresh = token("ocr");
  const now = Date.now();
  const { error } = await db
    .from("mcp_connections")
    .update({
      access_hash: sha256(access),
      access_expires_at: new Date(now + ACCESS_TTL_S * 1000).toISOString(),
      refresh_hash: sha256(refresh),
      refresh_expires_at: new Date(now + REFRESH_TTL_S * 1000).toISOString(),
    })
    .eq("id", connectionId);
  if (error) throw new Error(error.message);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: SCOPE };
}
