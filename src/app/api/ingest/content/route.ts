import { NextResponse } from "next/server";
import { withIngest } from "@/lib/ingest/handler";
import { contentSchema } from "@/lib/ingest/schemas";

export const runtime = "nodejs";

// POST /api/ingest/content (docs/CONTENT.md)
// The blogpost-automation agent reports, in one call, any of:
//   run       open/close a row in agent_runs (keyed by external_id)
//   posts     upsert published posts (content_posts)
//   plan      replace the upcoming-topics plan (content_plan)
//   snapshot  upsert the day's Search Console + GA4 summary (content_snapshots)
// Every call also counts as a heartbeat.
export async function POST(req: Request) {
  return withIngest(req, contentSchema, async ({ data, agent, admin }) => {
    const now = new Date().toISOString();
    const result: Record<string, unknown> = {};
    const fail = (where: string, message: string) => NextResponse.json({ error: `${where}: ${message}` }, { status: 500 });

    if (data.run) {
      const r = data.run;
      const { data: existing } = await admin
        .from("agent_runs")
        .select("id")
        .eq("agent_id", agent.id)
        .eq("external_id", r.external_id)
        .maybeSingle();
      // Only send what the agent reported, so column defaults (e.g. items_processed = 0) apply.
      const row = {
        agent_id: agent.id,
        external_id: r.external_id,
        status: r.status,
        ...(r.items_processed != null ? { items_processed: r.items_processed } : {}),
        ...(r.duration_ms != null ? { duration_ms: r.duration_ms } : {}),
        ...(r.error_msg != null ? { error_msg: r.error_msg } : {}),
        ...(r.started_at ? { started_at: r.started_at } : {}),
        ...(r.status !== "running" ? { finished_at: r.finished_at ?? now } : {}),
      };
      const { data: saved, error } = existing
        ? await admin.from("agent_runs").update(row).eq("id", existing.id).select("id").single()
        : await admin.from("agent_runs").insert({ started_at: now, ...row }).select("id").single();
      if (error) return fail("run", error.message);
      result.run_id = saved.id;
    }

    if (data.posts?.length) {
      const rows = data.posts.map((p) => ({ ...p, cover_url: p.cover_url ?? null, word_count: p.word_count ?? null, agent_id: agent.id, updated_at: now }));
      const { error } = await admin.from("content_posts").upsert(rows, { onConflict: "slug" });
      if (error) return fail("posts", error.message);
      result.posts = rows.length;
    }

    if (data.plan) {
      const rows = data.plan.map((p, i) => ({
        ...p,
        impressions: p.impressions ?? null,
        avg_position: p.avg_position ?? null,
        target_date: p.target_date ?? null,
        position: i,
        agent_id: agent.id,
        updated_at: now,
      }));
      if (rows.length) {
        const { error } = await admin.from("content_plan").upsert(rows, { onConflict: "id" });
        if (error) return fail("plan", error.message);
      }
      const keep = rows.map((r) => r.id);
      const del = admin.from("content_plan").delete().eq("agent_id", agent.id);
      const { error } = keep.length ? await del.not("id", "in", `(${keep.map((id) => `"${id.replace(/"/g, "")}"`).join(",")})`) : await del;
      if (error) return fail("plan cleanup", error.message);
      result.plan = rows.length;
    }

    if (data.snapshot) {
      const { error } = await admin
        .from("content_snapshots")
        .upsert({ ...data.snapshot, agent_id: agent.id }, { onConflict: "captured_on" });
      if (error) return fail("snapshot", error.message);
      result.snapshot = data.snapshot.captured_on;
    }

    await admin.from("agents").update({ last_heartbeat_at: now }).eq("id", agent.id);
    return NextResponse.json(result, { status: 200 });
  });
}
