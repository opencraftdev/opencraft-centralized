import type { SupabaseClient } from "@supabase/supabase-js";
import type { BotAgent, BotRun, ContentData, ContentPost, ContentSnapshot, PlanItem } from "./types";

const AGENT_SLUG = "blogpost-automation";

/** Everything the Content page shows, read with the viewer's session (RLS: allow-listed users). */
export async function getContentData(supabase: SupabaseClient): Promise<ContentData> {
  const { data: agent } = await supabase
    .from("agents")
    .select("id,name,last_heartbeat_at,repo_url")
    .eq("slug", AGENT_SLUG)
    .maybeSingle();

  const [snap, posts, plan, runs] = await Promise.all([
    supabase.from("content_snapshots").select("captured_on,created_at,gsc,ga4").order("captured_on", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("content_posts").select("slug,title,description,category,keywords,source_queries,url,cover_url,word_count,published_on").order("published_on", { ascending: false }),
    supabase.from("content_plan").select("id,position,title,primary_keyword,category,source,rationale,impressions,avg_position,target_date,status,updated_at").order("position"),
    agent
      ? supabase
          .from("agent_runs")
          .select("id,external_id,status,items_processed,duration_ms,error_msg,started_at,finished_at")
          .eq("agent_id", (agent as BotAgent).id)
          .order("started_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null }),
  ]);

  for (const r of [snap, posts, plan, runs]) if (r.error) throw r.error;

  return {
    agent: (agent as BotAgent | null) ?? null,
    snapshot: (snap.data as ContentSnapshot | null) ?? null,
    posts: (posts.data ?? []) as ContentPost[],
    plan: (plan.data ?? []).map((p) => ({ ...p, avg_position: p.avg_position == null ? null : Number(p.avg_position) })) as PlanItem[],
    runs: (runs.data ?? []) as BotRun[],
  };
}
