// Task Management tools (docs/TASKS.md, docs/CONNECT.md). Run as the connected person.
import { z } from "zod";
import type { McpContext } from "../connection";
import { DATE, UUID, check, defineTool, fail, memberId, memberIds, members, me, today, type Row } from "./util";

const STATUS = ["todo", "in_progress", "review", "done"] as const;
const PRIORITY = ["low", "medium", "high", "urgent"] as const;
const STATUS_LABEL: Record<string, string> = { todo: "To do", in_progress: "Progress", review: "Review", done: "Done" };

const date = z.string().regex(DATE, "YYYY-MM-DD");
const id = z.string().regex(UUID, "full task id (uuid)");

async function projects(ctx: McpContext): Promise<Row[]> {
  return check(await ctx.db.from("task_projects").select("id, name, label, status").order("sort").order("name")) as Row[];
}

async function projectId(ctx: McpContext, raw: string | null | undefined): Promise<string | null> {
  if (raw === null || raw === "" || raw === undefined) return null;
  const n = raw.trim().toLowerCase();
  const all = await projects(ctx);
  const exact = all.filter((p) => p.id === n || p.name.toLowerCase() === n || (p.label ?? "").toLowerCase() === n);
  const hit = exact.length === 1 ? exact : all.filter((p) => p.name.toLowerCase().includes(n));
  if (hit.length !== 1)
    fail(hit.length > 1 ? `Project "${raw}" ambigu: ${hit.map((p) => p.name).join(", ")}` : `Project "${raw}" tidak ada. Project: ${all.map((p) => p.name).join(", ")}`);
  return hit[0].id;
}

async function shape(ctx: McpContext, t: Row, projs?: Row[]) {
  const ms = await members(ctx);
  const ps = projs ?? (await projects(ctx));
  const nm = (i: string | null) => (i ? (ms.find((m) => m.id === i)?.name ?? "?") : null);
  return {
    id: t.id,
    judul: t.title,
    status: STATUS_LABEL[t.status] ?? t.status,
    status_value: t.status,
    prioritas: t.priority,
    projects: projectsOfRow(t).map((i) => ps.find((p) => p.id === i)?.name ?? "?"),
    pic: picsOfRow(t).map(nm),
    helpers: (t.helper_ids ?? []).map(nm),
    mulai: t.start_date,
    deadline: t.due_date,
    overdue: !!t.due_date && t.status !== "done" && t.due_date < today(),
    parent_id: t.parent_id,
    milestone: t.is_milestone || undefined,
    deskripsi: t.description || undefined,
    link: `${ctx.origin}/tasks?task=${t.id}`,
  };
}

// A task can have several PICs / projects (migration 034): pic_ids / project_ids (first = main), with
// assignee_id / project_id kept equal to the first one.
const picsOfRow = (t: Row): string[] => (t.pic_ids?.length ? t.pic_ids : t.assignee_id ? [t.assignee_id] : []);
const projectsOfRow = (t: Row): string[] => (t.project_ids?.length ? t.project_ids : t.project_id ? [t.project_id] : []);

const fields = {
  description: z.string().optional().describe("Deskripsi / detail (Markdown boleh)"),
  projects: z.array(z.string()).optional().describe("Nama project (lihat projects_list), boleh lebih dari satu; yang pertama = utama. [] = tanpa project"),
  status: z.enum(STATUS).optional().describe("todo · in_progress · review · done"),
  priority: z.enum(PRIORITY).optional(),
  pic: z.array(z.string()).optional().describe('PIC: nama anggota tim (atau "me"), boleh lebih dari satu; yang pertama = utama. [] = kosongkan'),
  helpers: z.array(z.string()).optional().describe("Nama anggota tim yang membantu"),
  start_date: date.nullable().optional(),
  due_date: date.nullable().optional().describe("Deadline YYYY-MM-DD"),
  parent_id: id.nullable().optional().describe("Buat sebagai subtask dari task ini"),
  is_milestone: z.boolean().optional(),
};

async function toColumns(ctx: McpContext, a: Row): Promise<Row> {
  const row: Row = {};
  if (a.title !== undefined) {
    if (!String(a.title).trim()) fail("title tidak boleh kosong");
    row.title = String(a.title).trim();
  }
  if (a.description !== undefined) row.description = a.description;
  if (a.projects !== undefined) {
    const ids: string[] = [];
    for (const n of a.projects as string[]) {
      const pid = await projectId(ctx, n);
      if (pid && !ids.includes(pid)) ids.push(pid);
    }
    row.project_ids = ids;
    row.project_id = ids[0] ?? null;
  }
  if (a.status !== undefined) row.status = a.status;
  if (a.priority !== undefined) row.priority = a.priority;
  if (a.pic !== undefined) {
    row.pic_ids = await memberIds(ctx, a.pic);
    row.assignee_id = row.pic_ids[0] ?? null;
  }
  if (a.helpers !== undefined) row.helper_ids = await memberIds(ctx, a.helpers);
  if (a.start_date !== undefined) row.start_date = a.start_date;
  if (a.due_date !== undefined) row.due_date = a.due_date;
  if (a.parent_id !== undefined) row.parent_id = a.parent_id;
  if (a.is_milestone !== undefined) row.is_milestone = a.is_milestone;
  return row;
}

async function getTask(ctx: McpContext, taskId: string): Promise<Row> {
  const t = check(await ctx.db.from("tasks").select("*").eq("id", taskId).maybeSingle()) as Row | null;
  if (!t) fail(`Task ${taskId} tidak ditemukan`);
  return t!;
}

export const taskTools = [
  defineTool({
    name: "tasks_list",
    title: "Daftar task",
    description:
      "Cari / daftar task di Task Management. Default: semua task yang belum Done. Pakai untuk 'task aku apa saja', 'apa yang overdue', 'task project X'.",
    input: {
      person: z.string().optional().describe('Nama anggota tim (PIC atau helper), atau "me" untuk task orang yang terhubung'),
      project: z.string().optional(),
      status: z.enum(STATUS).optional(),
      include_done: z.boolean().optional().describe("Ikutkan task Done (default false)"),
      search: z.string().optional().describe("Kata di judul / deskripsi"),
      due_before: date.optional().describe("Deadline sebelum / pada tanggal ini"),
      overdue: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      let q = ctx.db.from("tasks").select("*").order("due_date", { ascending: true, nullsFirst: false }).order("sort");
      if (a.status) q = q.eq("status", a.status);
      else if (!a.include_done) q = q.neq("status", "done");
      if (a.person) {
        const mid = await memberId(ctx, a.person);
        q = q.or(`assignee_id.eq.${mid},pic_ids.cs.{${mid}},helper_ids.cs.{${mid}}`);
      }
      if (a.project) {
        const pid = await projectId(ctx, a.project);
        q = q.or(`project_id.eq.${pid},project_ids.cs.{${pid}}`);
      }
      if (a.due_before) q = q.lte("due_date", a.due_before);
      if (a.overdue) q = q.lt("due_date", today()).neq("status", "done");
      let rows = check(await q.limit(500)) as Row[];
      if (a.search) {
        const s = a.search.toLowerCase();
        rows = rows.filter((t) => `${t.title} ${t.description ?? ""}`.toLowerCase().includes(s));
      }
      const total = rows.length;
      const projs = await projects(ctx);
      const out = await Promise.all(rows.slice(0, a.limit ?? 50).map((t) => shape(ctx, t, projs)));
      return { today: today(), total, tasks: out, link: `${ctx.origin}/tasks` };
    },
  }),
  defineTool({
    name: "task_get",
    title: "Detail task",
    description: "Detail satu task: deskripsi, subtask, dan komentar.",
    input: { id },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const t = await getTask(ctx, a.id);
      const [subs, comments] = await Promise.all([
        ctx.db.from("tasks").select("*").eq("parent_id", a.id).order("sort"),
        ctx.db.from("task_comments").select("body, author_email, created_at").eq("task_id", a.id).order("created_at"),
      ]);
      const projs = await projects(ctx);
      return {
        task: await shape(ctx, t, projs),
        subtasks: await Promise.all((check(subs) as Row[]).map((s) => shape(ctx, s, projs))),
        komentar: (check(comments) as Row[]).map((c) => ({ dari: c.author_email, isi: c.body, waktu: c.created_at })),
      };
    },
  }),
  defineTool({
    name: "task_create",
    title: "Buat task",
    description: "Buat task baru (atau subtask dengan parent_id). Tercatat atas nama orang yang terhubung.",
    input: { title: z.string().min(1), ...fields },
    summary: (a) => `Buat task "${a.title}"`,
    run: async (a, ctx) => {
      const row = await toColumns(ctx, a);
      if (a.pic === undefined) {
        const m = await me(ctx);
        if (m) Object.assign(row, { pic_ids: [m.id], assignee_id: m.id });
      }
      const t = check(await ctx.db.from("tasks").insert(row).select("*").single()) as Row;
      return { created: await shape(ctx, t) };
    },
  }),
  defineTool({
    name: "task_update",
    title: "Ubah task",
    description: "Ubah sebagian field task: status (mis. tandai Done), PIC, deadline, judul, deskripsi, project, prioritas. pic / projects / helpers mengganti seluruh daftar.",
    input: { id, title: z.string().optional(), ...fields },
    summary: (a, out) => `Ubah task "${(out as Row | null)?.updated?.judul ?? a.id.slice(0, 8)}"${a.status ? ` → ${STATUS_LABEL[a.status]}` : ""}`,
    run: async (a, ctx) => {
      await getTask(ctx, a.id);
      const { id: taskId, ...rest } = a;
      const row = await toColumns(ctx, rest);
      if (!Object.keys(row).length) fail("Tidak ada yang diubah");
      const t = check(await ctx.db.from("tasks").update(row).eq("id", taskId).select("*").single()) as Row;
      return { updated: await shape(ctx, t) };
    },
  }),
  defineTool({
    name: "task_delete",
    title: "Hapus task",
    description: "Hapus task beserta subtask-nya. Hanya kalau user jelas meminta; sebutkan judulnya dan minta konfirmasi dulu.",
    input: { id },
    annotations: { destructiveHint: true },
    summary: (a, out) => `Hapus task "${(out as Row | null)?.deleted ?? a.id.slice(0, 8)}"`,
    run: async (a, ctx) => {
      const t = await getTask(ctx, a.id);
      check(await ctx.db.from("tasks").delete().eq("id", a.id));
      return { deleted: t.title };
    },
  }),
  defineTool({
    name: "task_comment",
    title: "Tulis di Diskusi task",
    description: "Tulis pesan di Diskusi sebuah task (atas nama orang yang terhubung).",
    input: { task_id: id, body: z.string().min(1) },
    summary: (a, out) => `Diskusi di task "${(out as Row | null)?.task ?? a.task_id.slice(0, 8)}"`,
    run: async (a, ctx) => {
      const t = await getTask(ctx, a.task_id);
      check(await ctx.db.from("task_comments").insert({ task_id: a.task_id, body: a.body }));
      return { ok: true, task: t.title, link: `${ctx.origin}/tasks?task=${t.id}` };
    },
  }),
  defineTool({
    name: "projects_list",
    title: "Daftar project",
    description: "Project di Task Management, dengan jumlah task terbuka.",
    input: {},
    annotations: { readOnlyHint: true },
    run: async (_a, ctx) => {
      const [ps, open] = await Promise.all([projects(ctx), ctx.db.from("tasks").select("project_id, project_ids").neq("status", "done")]);
      const counts = new Map<string, number>();
      for (const r of (check(open) as Row[]) ?? []) for (const pid of projectsOfRow(r)) counts.set(pid, (counts.get(pid) ?? 0) + 1);
      return { projects: ps.map((p) => ({ name: p.name, label: p.label, status: p.status, task_terbuka: counts.get(p.id) ?? 0 })) };
    },
  }),
];
