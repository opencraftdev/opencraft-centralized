# SEO: blog planning & search monitoring

The **SEO** page (`/seo`, sidebar → Operational; `/content` redirects here) shows the blog bot's content plan and how ocraft.id performs on Google. Like the rest of the dashboard it is **read-only**: the `blogpost-automation` agent pushes everything; the page only reads it.

## Where the data comes from

```
opencraft-vps  ~/blog-agent
  run.sh          Tue + Fri 09:00 WIB (systemd opencraft-blog.timer): writes + publishes one post to ocraft.id/blog
  report-daily.sh 06:00 WIB (opencraft-blog-report.timer): pulls Search Console + GA4, pushes a snapshot
  report.ts       POST /api/ingest/content  (Bearer key in ~/.config/opencraft-blog/monitor.env)
        │
        ▼
Supabase (central-apps)  content_posts · content_plan · content_snapshots · agent_runs
        │  RLS: allow-listed users read
        ▼
/seo      Ringkasan · Rencana konten · Artikel · Pencarian
```

- **Search Console**: property `https://ocraft.id/`, via service account `blog-bot@opencraft-blog-bot.iam.gserviceaccount.com` (Full user). Data lags ~3 days. Totals are the last 28 days vs the 28 before; the daily chart covers 90 days.
- **GA4**: property "Opencraft" (`540636585`, tag `G-ELTZSNWNV8`), same service account (Viewer). Live on ocraft.id since 2026-12-01.
- **Plan**: the writer re-plans the next 6 posts every run (`~/blog-agent/data/plan.json`): topic, primary keyword, why (data), target date. The last published posts are appended with status *Terbit*.
- **Runs**: each bot run opens/closes a row in `agent_runs` (failures carry the error and the log path on the VPS).

## Ingest contract: `POST /api/ingest/content`

Same auth as every `/api/ingest/*` route (`Authorization: Bearer <agent key>`, `slug` in the body). Any part may be omitted:

```jsonc
{
  "slug": "blogpost-automation",
  "run":      { "external_id": "blog-20261204-090712", "status": "running|succeeded|failed", "items_processed": 1, "duration_ms": 91000, "error_msg": "…" },
  "posts":    [{ "slug": "…", "title": "…", "description": "…", "category": "…", "keywords": [], "source_queries": [], "url": "https://ocraft.id/blog/…/", "cover_url": "…", "word_count": 1100, "published_on": "2026-12-01" }],
  "plan":     [{ "id": "…", "title": "…", "primary_keyword": "…", "category": "…", "source": "opportunity|query|backlog|manual", "rationale": "…", "impressions": 12, "avg_position": 14.2, "target_date": "2026-12-04", "status": "planned|writing|published|skipped" }],
  "snapshot": { "captured_on": "2026-12-01", "gsc": { "totals": {}, "previous": {}, "daily": [], "queries": [], "pages": [], "opportunities": [] }, "ga4": { "totals": {}, "previous": {}, "daily": [], "pages": [], "channels": [] } }
}
```

`plan` replaces the whole plan for the agent; `posts` upserts by slug; `snapshot` upserts by day. Every call also updates the agent's heartbeat. Shapes: `src/lib/ingest/schemas.ts` (`contentSchema`) and `src/features/content/types.ts`. Schema: `supabase/migrations/042_content_monitoring.sql`.
