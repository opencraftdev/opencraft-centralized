import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { CORS, json, originOf } from "@/lib/mcp/oauth";
import { authenticate } from "@/lib/mcp/connection";
import { register } from "@/lib/mcp/tools/util";
import { generalTools } from "@/lib/mcp/tools/general";
import { taskTools } from "@/lib/mcp/tools/tasks";
import { financeTools } from "@/lib/mcp/tools/finance";
import { driveTools } from "@/lib/mcp/tools/drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// /api/mcp — the OpenCraft MCP server (Streamable HTTP, stateless), docs/CONNECT.md.
// Every request carries our OAuth access token; tools run as that person.

const INSTRUCTIONS = `OpenCraft internal dashboard (Task Management, Finance, Document/Drive). You act as the connected team member.
- Start with whoami to learn who you are acting as, today's date (WIB) and the team names (for assignee / PIC).
- Answer the person in Indonesian unless they write in another language. Keep it short; show results as small tables and include the link.
- Ask before guessing amounts, income vs expense, or who paid. Ask for confirmation before deleting anything.
- A photo of a receipt: read the amount and description from the image yourself, then call finance_add.`;

function unauthorized(origin: string, error: string) {
  return json({ error: "invalid_token", error_description: error }, 401, {
    "www-authenticate": `Bearer realm="OpenCraft", error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`,
  });
}

async function handle(req: Request): Promise<Response> {
  const origin = originOf(req);
  const auth = await authenticate(req, origin);
  if (auth.error === "forbidden") return json({ error: "forbidden", error_description: "Akun tidak diizinkan" }, 403);
  if (auth.error) return unauthorized(origin, auth.error === "missing" ? "Login dulu lewat OAuth" : "Token tidak valid atau sudah dicabut");

  const server = new McpServer({ name: "opencraft", title: "OpenCraft", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  register(server, auth.ctx, [...generalTools, ...taskTools, ...financeTools, ...driveTools]);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
