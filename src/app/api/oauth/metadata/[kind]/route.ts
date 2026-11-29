import { CORS, authServerMetadata, json, originOf, protectedResourceMetadata } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

// Served at /.well-known/oauth-authorization-server, /.well-known/openid-configuration and
// /.well-known/oauth-protected-resource (rewrites in next.config.ts), docs/CONNECT.md.
export async function GET(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const origin = originOf(req);
  if (kind === "server") return json(authServerMetadata(origin));
  if (kind === "resource") return json(protectedResourceMetadata(origin));
  return json({ error: "not_found" }, 404);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
