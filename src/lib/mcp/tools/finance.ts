// Finance tools (docs/FINANCE.md, docs/CONNECT.md): same rules as the chat CLI worker/chat-tools/finance.ts,
// but run as the connected person (created_by, notification actor).
import { z } from "zod";
import { CATEGORIES } from "@/features/finance/types";
import type { McpContext } from "../connection";
import { DATE, UUID, check, defineTool, fail, memberId, memberIds, members, rupiah, today, type Row } from "./util";

const KIND = ["income", "expense"] as const;
const KIND_LABEL: Record<string, string> = { income: "Pemasukan", expense: "Pengeluaran" };
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

async function shape(ctx: McpContext, r: Row) {
  const ms = await members(ctx);
  return {
    id: r.id,
    jenis: KIND_LABEL[r.kind],
    kind: r.kind,
    tanggal: r.entry_date,
    keterangan: r.description,
    kategori: r.category,
    jumlah: Number(r.amount),
    jumlah_text: rupiah(Number(r.amount)),
    pic: (r.pic_ids ?? []).map((i: string) => ms.find((m) => m.id === i)?.name ?? "?"),
    catatan: r.note || undefined,
    bukti: Boolean(r.proof_file_id),
    link: `${ctx.origin}/finance?m=${String(r.entry_date).slice(0, 7)}`,
  };
}

function category(kind: string, raw: string | null | undefined): string {
  const list = (CATEGORIES as Record<string, readonly string[]>)[kind];
  if (!raw) return "Lain-lain";
  const hit = list.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  if (!hit) fail(`Kategori "${raw}" tidak valid untuk ${KIND_LABEL[kind]}. Pilih: ${list.join(", ")}`);
  return hit!;
}

async function proof(ctx: McpContext, v: string | null | undefined): Promise<string | null | undefined> {
  if (v === undefined) return undefined;
  if (!v) return null;
  const f = check(await ctx.db.from("drive_files").select("id, mime_type").eq("id", v).maybeSingle()) as Row | null;
  if (!f) fail(`File bukti ${v} tidak ditemukan`);
  if (!String(f!.mime_type).startsWith("image/")) fail(`Bukti harus gambar (file ini ${f!.mime_type})`);
  return v;
}

const amount = z.number().int().positive().describe('Rupiah bulat: "50rb" = 50000, "1,5jt" = 1500000');
const fields = {
  description: z.string().min(1).describe("Keterangan, mis. 'Bensin ke vendor PCB'"),
  amount,
  date: z.string().regex(DATE).optional().describe("YYYY-MM-DD (WIB). Kosong = hari ini"),
  category: z.string().optional().describe(`Pengeluaran: ${CATEGORIES.expense.join(", ")} · Pemasukan: ${CATEGORIES.income.join(", ")}`),
  pic: z.array(z.string()).optional().describe('Siapa yang bayar (pengeluaran) / terima (pemasukan). Nama tim atau "me". Bisa lebih dari satu'),
  note: z.string().optional().describe("Catatan tambahan"),
  proof_file_id: z.string().regex(UUID).nullable().optional().describe("Bukti: id gambar di Drive (drive_search). null = hapus bukti"),
};

async function entry(ctx: McpContext, entryId: string): Promise<Row> {
  const r = check(await ctx.db.from("finance_entries").select("*").eq("id", entryId).maybeSingle()) as Row | null;
  if (!r) fail(`Catatan ${entryId} tidak ditemukan`);
  return r!;
}

export const financeTools = [
  defineTool({
    name: "finance_list",
    title: "Catatan keuangan",
    description: "Catatan pemasukan & pengeluaran (default: bulan ini) dengan totalnya. Filter bulan, tahun, jenis, PIC, kata kunci.",
    input: {
      month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("YYYY-MM"),
      year: z.string().regex(/^\d{4}$/).optional(),
      kind: z.enum(KIND).optional(),
      pic: z.string().optional(),
      search: z.string().optional(),
    },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const m = a.month ?? (a.year ? null : today().slice(0, 7));
      const range = m ? [`${m}-01`, lastDay(m)] : [`${a.year}-01-01`, `${a.year}-12-31`];
      let q = ctx.db.from("finance_entries").select("*").gte("entry_date", range[0]).lte("entry_date", range[1]).order("entry_date").order("created_at");
      if (a.kind) q = q.eq("kind", a.kind);
      if (a.pic) q = q.contains("pic_ids", [await memberId(ctx, a.pic)]);
      let out = await Promise.all((check(await q) as Row[]).map((r) => shape(ctx, r)));
      if (a.search) {
        const s = a.search.toLowerCase();
        out = out.filter((r) => [r.keterangan, r.kategori, r.catatan ?? "", ...r.pic].some((x: string) => x.toLowerCase().includes(s)));
      }
      const tot = (k: string) => out.filter((r) => r.kind === k).reduce((s, r) => s + r.jumlah, 0);
      return {
        dari: range[0],
        sampai: range[1],
        entries: out,
        total: { pemasukan: rupiah(tot("income")), pengeluaran: rupiah(tot("expense")), saldo: rupiah(tot("income") - tot("expense")) },
        kategori: CATEGORIES,
      };
    },
  }),
  defineTool({
    name: "finance_recap",
    title: "Rekap keuangan setahun",
    description: "Pemasukan, pengeluaran, dan saldo per bulan untuk satu tahun, plus total setahun.",
    input: { year: z.string().regex(/^\d{4}$/).optional() },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const y = a.year ?? today().slice(0, 4);
      const rows = check(await ctx.db.from("finance_entries").select("kind, amount, entry_date").gte("entry_date", `${y}-01-01`).lte("entry_date", `${y}-12-31`)) as Row[];
      let ti = 0;
      let te = 0;
      const months = MONTHS.map((bulan, i) => {
        const mine = rows.filter((r) => Number(String(r.entry_date).slice(5, 7)) === i + 1);
        const inc = mine.filter((r) => r.kind === "income").reduce((s, r) => s + Number(r.amount), 0);
        const exp = mine.filter((r) => r.kind === "expense").reduce((s, r) => s + Number(r.amount), 0);
        ti += inc;
        te += exp;
        return { bulan, pemasukan: rupiah(inc), pengeluaran: rupiah(exp), saldo: rupiah(inc - exp) };
      });
      return { tahun: y, bulan: months, total: { pemasukan: rupiah(ti), pengeluaran: rupiah(te), saldo: rupiah(ti - te) }, link: `${ctx.origin}/finance` };
    },
  }),
  defineTool({
    name: "finance_add",
    title: "Catat pemasukan / pengeluaran",
    description:
      "Catat satu transaksi. Tanya dulu kalau jumlah, jenis, atau PIC tidak jelas. Kalau user mengirim foto struk, baca jumlah & keterangannya dari gambar. Satu transaksi = satu panggilan.",
    input: { kind: z.enum(KIND).describe("expense = pengeluaran, income = pemasukan"), ...fields },
    summary: (a) => `${KIND_LABEL[a.kind]} ${a.description} ${rupiah(a.amount)}`,
    run: async (a, ctx) => {
      const row: Row = {
        kind: a.kind,
        description: a.description.trim(),
        amount: a.amount,
        entry_date: a.date ?? today(),
        category: category(a.kind, a.category),
        note: (a.note ?? "").trim(),
        pic_ids: await memberIds(ctx, a.pic),
      };
      const p = await proof(ctx, a.proof_file_id);
      if (p) row.proof_file_id = p;
      const r = check(await ctx.db.from("finance_entries").insert(row).select("*").single()) as Row;
      return { added: await shape(ctx, r) };
    },
  }),
  defineTool({
    name: "finance_update",
    title: "Ubah catatan keuangan",
    description: "Ubah sebagian field catatan keuangan (cari id-nya dulu dengan finance_list).",
    input: {
      id: z.string().regex(UUID),
      kind: z.enum(KIND).optional(),
      description: z.string().min(1).optional(),
      amount: amount.optional(),
      date: fields.date,
      category: fields.category,
      pic: fields.pic,
      note: fields.note,
      proof_file_id: fields.proof_file_id,
    },
    summary: (a, out) => {
      const d = (out as { updated?: { keterangan: string; jumlah_text: string } } | null)?.updated;
      return d ? `Ubah catatan ${d.keterangan} ${d.jumlah_text}` : `Ubah catatan keuangan ${a.id.slice(0, 8)}`;
    },
    run: async (a, ctx) => {
      const cur = await entry(ctx, a.id);
      const row: Row = {};
      if (a.kind) row.kind = a.kind;
      if (a.description) row.description = a.description.trim();
      if (a.amount) row.amount = a.amount;
      if (a.date) row.entry_date = a.date;
      if (a.note !== undefined) row.note = a.note.trim();
      if (a.pic) row.pic_ids = await memberIds(ctx, a.pic);
      const p = await proof(ctx, a.proof_file_id);
      if (p !== undefined) row.proof_file_id = p;
      const kind = row.kind ?? cur.kind;
      if (a.category) row.category = category(kind, a.category);
      else if (row.kind && !(CATEGORIES as Record<string, readonly string[]>)[kind].includes(cur.category)) row.category = "Lain-lain";
      if (!Object.keys(row).length) fail("Tidak ada yang diubah");
      const r = check(await ctx.db.from("finance_entries").update(row).eq("id", a.id).select("*").single()) as Row;
      return { updated: await shape(ctx, r) };
    },
  }),
  defineTool({
    name: "finance_delete",
    title: "Hapus catatan keuangan",
    description: "Hapus satu catatan keuangan. Hanya kalau user jelas meminta; sebut keterangan & jumlahnya dan minta konfirmasi dulu.",
    input: { id: z.string().regex(UUID) },
    annotations: { destructiveHint: true },
    summary: (a, out) => {
      const d = (out as { deleted?: { keterangan: string; jumlah_text: string } } | null)?.deleted;
      return d ? `Hapus catatan ${d.keterangan} ${d.jumlah_text}` : `Hapus catatan ${a.id.slice(0, 8)}`;
    },
    run: async (a, ctx) => {
      const cur = await entry(ctx, a.id);
      check(await ctx.db.from("finance_entries").delete().eq("id", a.id));
      return { deleted: await shape(ctx, cur) };
    },
  }),
];
