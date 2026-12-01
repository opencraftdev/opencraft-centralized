-- Content & SEO monitoring (docs/CONTENT.md). Read-only for the team; written only by the
-- blogpost-automation agent through POST /api/ingest/content (service role). Safe to run more than once.
--   content_posts      one row per published blog post on ocraft.id/blog
--   content_plan       the agent's upcoming topics, replaced on every push
--   content_snapshots  one row per day: Search Console + GA4 summary as JSON
-- Agent runs reuse agent_runs (002).

create table if not exists public.content_posts (
  slug text primary key,
  agent_id bigint references public.agents(id) on delete set null,
  title text not null,
  description text not null default '',
  category text not null default '',
  keywords text[] not null default '{}',
  source_queries text[] not null default '{}',
  url text not null,
  cover_url text,
  word_count integer,
  published_on date not null,
  updated_at timestamptz not null default now()
);
create index if not exists content_posts_published_idx on public.content_posts (published_on desc);

create table if not exists public.content_plan (
  id text primary key,
  agent_id bigint references public.agents(id) on delete set null,
  position integer not null default 0,
  title text not null,
  primary_keyword text not null default '',
  category text not null default '',
  source text not null default 'backlog' check (source in ('opportunity', 'query', 'backlog', 'manual')),
  rationale text not null default '',
  impressions integer,
  avg_position numeric,
  target_date date,
  status text not null default 'planned' check (status in ('planned', 'writing', 'published', 'skipped')),
  updated_at timestamptz not null default now()
);
create index if not exists content_plan_position_idx on public.content_plan (position);

create table if not exists public.content_snapshots (
  id bigint generated always as identity primary key,
  agent_id bigint references public.agents(id) on delete set null,
  captured_on date not null unique,
  gsc jsonb not null default '{}'::jsonb,
  ga4 jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.content_posts enable row level security;
alter table public.content_plan enable row level security;
alter table public.content_snapshots enable row level security;
drop policy if exists allowed_read on public.content_posts;
drop policy if exists allowed_read on public.content_plan;
drop policy if exists allowed_read on public.content_snapshots;
create policy allowed_read on public.content_posts for select to authenticated using (public.is_allowed_user());
create policy allowed_read on public.content_plan for select to authenticated using (public.is_allowed_user());
create policy allowed_read on public.content_snapshots for select to authenticated using (public.is_allowed_user());

-- The blog bot now lives on opencraft-vps (~/blog-agent) and publishes to ocraft.id/blog.
update public.agents
   set repo_url = 'https://github.com/opencraftdev/landing-pages-v2',
       heartbeat_interval_s = 86400
 where slug = 'blogpost-automation';
