# Connect: OpenCraft as an MCP server

Each team member connects **their own Claude** (Claude.ai web/mobile, Claude Desktop, Claude Code) to the
dashboard. Tools run **as that person**: RLS applies, `created_by` = their email, and notifications say
"Rafi menambah…" instead of "AI". The page `/connect` (sidebar → Tools → Connect) has the URL, the setup
steps, the person's live connections (with "Putuskan") and their recent activity.

```
Claude ──OAuth──► /oauth/authorize (Google login + "Izinkan") ──► /api/oauth/token
Claude ──Bearer──► /api/mcp ──► Supabase as that person (RLS) ──► tasks · finance_entries · drive_files · …
```

## Endpoints

| Path | What |
|---|---|
| `/api/mcp` | MCP server, Streamable HTTP, stateless (`src/app/api/mcp/route.ts`). 401 + `WWW-Authenticate: Bearer resource_metadata=…` without a token. |
| `/.well-known/oauth-protected-resource[/api/mcp]` | RFC 9728 metadata (rewrite → `/api/oauth/metadata/resource`) |
| `/.well-known/oauth-authorization-server`, `/.well-known/openid-configuration` | RFC 8414 metadata (rewrite → `/api/oauth/metadata/server`) |
| `/api/oauth/register` | Dynamic client registration (RFC 7591). `none` (PKCE only), `client_secret_post`, `client_secret_basic`. Redirect URIs: https, http on loopback, or a native app scheme. |
| `/oauth/authorize` | Consent page (needs the dashboard login; middleware → `/login?next=…` → back). PKCE S256 required. Code valid 5 min, single use. |
| `/api/oauth/token` | `authorization_code` and `refresh_token`. Access token 24 h, refresh token 180 days, both rotated on every refresh. |
| `/api/oauth/revoke` | RFC 7009; either token ends the whole connection. |
| `DELETE /api/connect/connections/:id` | "Putuskan" on `/connect` (own connections only). |

`/api/mcp`, `/api/oauth/*` and `/.well-known/*` are public in the middleware; they authenticate themselves.

## Acting as the person

When a code is exchanged, the server creates a Supabase session for that account (admin `generateLink` magic
link, verified server-side; no email is sent) and keeps it on the connection row. Each MCP request refreshes it
when it is about to expire (or mints a new one), then uses the anon key + that JWT (`src/lib/mcp/connection.ts`).
`is_allowed_user()` is checked on every request, so someone removed from the allowlist loses access at once.
"Putuskan" / revoke signs that Supabase session out.

## Tables (`supabase/migrations/036_mcp_connect.sql`)

- `mcp_clients` — registered apps (secret as sha256).
- `mcp_auth_codes` — pending codes (hash, PKCE challenge, who approved).
- `mcp_connections` — one per approved app per person: token hashes + expiry, the person's Supabase session,
  `last_used_at`, `revoked_at`. Logged-in people can read only `id, client_name, created_at, last_used_at,
  revoked_at` of their own rows (column grants + RLS).
- `mcp_activity` — every write tool call (tool, one-line summary, ok / error). Own rows readable.

## Tools (`src/lib/mcp/tools/*`)

| Area | Tools |
|---|---|
| General | `whoami` (who am I, today WIB, team names), `notifications_recent` |
| Tasks | `tasks_list`, `task_get`, `task_create`, `task_update`, `task_delete`, `task_comment`, `projects_list` |
| Finance | `finance_list`, `finance_recap`, `finance_add`, `finance_update`, `finance_delete` (same rules as `worker/chat-tools/finance.ts`) |
| Document | `drive_search`, `drive_list`, `drive_read` (Docs → text, Sheets → CSV, text files, images as images: Claude can read a receipt), `drive_upload` (≤ 8 MB text or base64; result `file_id` can be a finance proof) |

People are given by name (unique prefix) or `"me"` (the `task_members` row whose `email` is the login).
Delete tools carry `destructiveHint`, so Claude asks before running them. Add a tool: write it with
`defineTool` in the right file and add it to the list in `src/app/api/mcp/route.ts`.

## Setup for a person

- **Claude.ai / Desktop**: Settings → Connectors → Add custom connector → name `OpenCraft`, URL
  `https://internal.ocraft.id/api/mcp` → Connect → Google login → Izinkan. (Team/Enterprise: an owner adds it
  once under Admin settings → Connectors.) It then also shows up in Claude mobile.
- **Claude Code**: `claude mcp add --transport http opencraft https://internal.ocraft.id/api/mcp` (add
  `--scope user` for every folder), then `/mcp` → opencraft → Authenticate.
