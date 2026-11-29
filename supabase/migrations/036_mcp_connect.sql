-- Connect: our own MCP server + OAuth 2.1 server for it (docs/CONNECT.md).
-- Everything here is written by the server with the service role. Tokens are stored as sha256 hashes,
-- except the Supabase session the server keeps per connection to act as that person (RLS applies).
-- The dashboard reads a person's own connections and activity through the column grants below.

create table if not exists public.mcp_clients (
  id text primary key,                           -- client_id (dynamic client registration)
  secret_hash text,                              -- null = public client (PKCE only)
  name text not null default 'MCP client',
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mcp_auth_codes (
  code_hash text primary key,
  client_id text not null references public.mcp_clients(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  redirect_uri text not null,
  code_challenge text not null,                  -- S256
  scope text not null default '',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  client_id text references public.mcp_clients(id) on delete set null,
  client_name text not null,
  access_hash text unique,
  access_expires_at timestamptz,
  refresh_hash text unique,
  refresh_expires_at timestamptz,
  sb_access_token text,                          -- Supabase session of the person (server only)
  sb_refresh_token text,
  sb_expires_at timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists mcp_connections_user_idx on public.mcp_connections (user_id, created_at desc);

create table if not exists public.mcp_activity (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.mcp_connections(id) on delete cascade,
  user_id uuid not null,
  tool text not null,
  summary text not null default '',
  ok boolean not null default true,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists mcp_activity_user_idx on public.mcp_activity (user_id, created_at desc);

alter table public.mcp_clients enable row level security;
alter table public.mcp_auth_codes enable row level security;
alter table public.mcp_connections enable row level security;
alter table public.mcp_activity enable row level security;

-- Own rows only, and never the token columns.
revoke all on public.mcp_clients, public.mcp_auth_codes, public.mcp_connections, public.mcp_activity from anon, authenticated;
grant select (id, client_name, created_at, last_used_at, revoked_at) on public.mcp_connections to authenticated;
grant select (id, connection_id, tool, summary, ok, error, created_at) on public.mcp_activity to authenticated;

drop policy if exists mcp_connections_own on public.mcp_connections;
create policy mcp_connections_own on public.mcp_connections for select to authenticated
  using (user_id = auth.uid() and public.is_allowed_user());
drop policy if exists mcp_activity_own on public.mcp_activity;
create policy mcp_activity_own on public.mcp_activity for select to authenticated
  using (user_id = auth.uid() and public.is_allowed_user());
