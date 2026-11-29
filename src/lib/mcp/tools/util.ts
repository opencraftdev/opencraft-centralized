// Shared bits for the MCP tools (docs/CONNECT.md → "Tools").
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { logActivity, type McpContext } from "../connection";

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const TZ = "Asia/Jakarta";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ToolError extends Error {}
export const fail = (msg: string): never => {
  throw new ToolError(msg);
};

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
export const rupiah = (n: number) => (n < 0 ? "-Rp" : "Rp") + Math.abs(Math.round(n)).toLocaleString("id-ID");

export function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) fail(`database: ${res.error.message}`);
  return res.data;
}

// ── team members (task_members) ──
export interface MemberRow {
  id: string;
  name: string;
  role: string;
  email: string | null;
  active: boolean;
}

const memberCache = new WeakMap<McpContext, Promise<MemberRow[]>>();
export function members(ctx: McpContext): Promise<MemberRow[]> {
  let p = memberCache.get(ctx);
  if (!p) {
    p = (async () =>
      check(await ctx.db.from("task_members").select("id, name, role, email, active").order("sort").order("name")) as MemberRow[])();
    memberCache.set(ctx, p);
  }
  return p;
}

const ME = ["me", "saya", "aku", "gue", "gw"];

/** The task_members row of the connected person (matched by login email), if any. */
export async function me(ctx: McpContext): Promise<MemberRow | null> {
  return (await members(ctx)).find((m) => m.email?.toLowerCase() === ctx.email.toLowerCase()) ?? null;
}

/** Name (or "me") → member id. Unique prefix match; errors list the team. */
export async function memberId(ctx: McpContext, raw: string): Promise<string> {
  const n = raw.trim().toLowerCase();
  if (ME.includes(n)) {
    const m = await me(ctx);
    if (!m) fail(`Akun ${ctx.email} belum terhubung ke anggota tim mana pun (task_members.email). Sebutkan namanya.`);
    return m!.id;
  }
  const all = (await members(ctx)).filter((m) => m.active);
  const exact = all.filter((m) => m.id === n || m.name.toLowerCase() === n);
  const hit = exact.length === 1 ? exact : all.filter((m) => m.name.toLowerCase().startsWith(n) || m.name.toLowerCase().split(" ").some((w) => w.startsWith(n)));
  if (hit.length !== 1)
    fail(hit.length > 1 ? `"${raw}" ambigu: ${hit.map((m) => m.name).join(", ")}` : `"${raw}" tidak ada di tim. Tim: ${all.map((m) => m.name).join(", ")}`);
  return hit[0].id;
}

export async function memberIds(ctx: McpContext, list: string[] | undefined | null): Promise<string[]> {
  const out: string[] = [];
  for (const n of list ?? []) {
    if (!n.trim()) continue;
    const id = await memberId(ctx, n);
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export async function memberName(ctx: McpContext, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  return (await members(ctx)).find((m) => m.id === id)?.name ?? "?";
}

// ── registration ──
type Shape = z.ZodRawShape;
export interface ToolDef<S extends Shape> {
  name: string;
  title: string;
  description: string;
  input: S;
  annotations?: ToolAnnotations;
  /** Return JSON-able data (sent as text), or a full CallToolResult (e.g. with an image). */
  run: (args: z.objectOutputType<S, z.ZodTypeAny>, ctx: McpContext) => Promise<unknown>;
  /** One line for the activity log. Default: tool name. */
  summary?: (args: z.objectOutputType<S, z.ZodTypeAny>, out: unknown) => string;
}

export const defineTool = <S extends Shape>(d: ToolDef<S>) => d;

const isResult = (v: unknown): v is CallToolResult => !!v && typeof v === "object" && Array.isArray((v as CallToolResult).content);

export function register(server: McpServer, ctx: McpContext, defs: ToolDef<any>[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const d of defs) {
    const readOnly = d.annotations?.readOnlyHint === true;
    server.registerTool(
      d.name,
      { title: d.title, description: d.description, inputSchema: d.input, annotations: { title: d.title, openWorldHint: false, ...d.annotations } },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (async (args: any) => {
        try {
          const out = await d.run(args ?? {}, ctx);
          if (!readOnly) await logActivity(ctx, d.name, d.summary ? d.summary(args ?? {}, out) : d.name);
          if (isResult(out)) return out;
          return { content: [{ type: "text", text: JSON.stringify(out, null, 1) }] };
        } catch (e) {
          const msg = e instanceof ToolError ? e.message : `Gagal: ${(e as Error)?.message ?? String(e)}`;
          if (!readOnly) await logActivity(ctx, d.name, d.summary ? safe(() => d.summary!(args ?? {}, null)) : d.name, msg);
          return { isError: true, content: [{ type: "text", text: msg }] };
        }
      }) as never,
    );
  }
}

function safe(f: () => string): string {
  try {
    return f();
  } catch {
    return "";
  }
}
