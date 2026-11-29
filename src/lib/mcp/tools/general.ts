// Who am I, the team, and what's new (docs/CONNECT.md).
import { z } from "zod";
import { check, defineTool, me, members, today, type Row } from "./util";

export const generalTools = [
  defineTool({
    name: "whoami",
    title: "Siapa saya & tim",
    description:
      "Mulai di sini: orang yang terhubung (nama di tim), tanggal hari ini (WIB), anggota tim, dan link aplikasi. Pakai nama dari sini untuk assignee / PIC.",
    input: {},
    annotations: { readOnlyHint: true },
    run: async (_a, ctx) => {
      const m = await me(ctx);
      const team = (await members(ctx)).filter((x) => x.active).map((x) => ({ name: x.name, role: x.role, saya: x.id === m?.id || undefined }));
      return {
        saya: { email: ctx.email, nama: m?.name ?? null, role: m?.role ?? null },
        hari_ini: today(),
        zona_waktu: "Asia/Jakarta (WIB)",
        tim: team,
        aplikasi: {
          tasks: `${ctx.origin}/tasks`,
          finance: `${ctx.origin}/finance`,
          documents: `${ctx.origin}/documents`,
          connect: `${ctx.origin}/connect`,
        },
      };
    },
  }),
  defineTool({
    name: "notifications_recent",
    title: "Kabar terbaru",
    description: "Aktivitas terbaru di dashboard (task, finance, dokumen, scrapers): siapa melakukan apa.",
    input: { limit: z.number().int().min(1).max(100).optional(), area: z.enum(["tasks", "finance", "documents", "scrapers"]).optional() },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      let q = ctx.db.from("app_notifications").select("area, kind, title, body, link, actor, count, updated_at").order("updated_at", { ascending: false });
      if (a.area) q = q.eq("area", a.area);
      const rows = check(await q.limit(a.limit ?? 30)) as Row[];
      const ms = await members(ctx);
      return {
        items: rows.map((r) => ({
          area: r.area,
          judul: r.title,
          isi: r.body || undefined,
          oleh: r.actor ? (ms.find((m) => m.email?.toLowerCase() === r.actor)?.name ?? r.actor) : "AI / sistem",
          waktu: r.updated_at,
          link: r.link ? `${ctx.origin}${r.link}` : undefined,
        })),
      };
    },
  }),
];
