// Document (Drive) tools (docs/DRIVE.md, docs/CONNECT.md). Rows are read as the person (RLS); the file bytes
// come from Google Drive with the server's Drive token, like /api/drive/files/:id/content.
import { z } from "zod";
import { exportText, isGoogleNative, openContent, rootFolderId, ensureFolder, uploadBytes } from "@/lib/google/drive";
import type { McpContext } from "../connection";
import { UUID, check, defineTool, fail, type Row } from "./util";

const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_TEXT = 200_000;
const MAX_UPLOAD = 8 * 1024 * 1024;

const folderLink = (ctx: McpContext, folderId: string | null) =>
  `${ctx.origin}/documents?view=drive${folderId ? `&folder=${folderId}` : ""}`;

async function folderPaths(ctx: McpContext): Promise<Map<string, string>> {
  const rows = check(await ctx.db.from("drive_folders").select("id, name, parent_id").is("trashed_at", null)) as Row[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  const path = (id: string, depth = 0): string => {
    if (out.has(id)) return out.get(id)!;
    const r = byId.get(id);
    if (!r || depth > 32) return "?";
    const p = r.parent_id ? `${path(r.parent_id, depth + 1)}/${r.name}` : r.name;
    out.set(id, p);
    return p;
  };
  rows.forEach((r) => path(r.id));
  return out;
}

function fileShape(ctx: McpContext, f: Row, paths: Map<string, string>) {
  return {
    id: f.id,
    nama: f.name,
    tipe: f.mime_type,
    ukuran: f.size_bytes ?? undefined,
    folder: f.folder_id ? (paths.get(f.folder_id) ?? "?") : "(root)",
    status: f.status !== "ready" ? f.status : undefined,
    diubah: f.updated_at,
    buka: `${ctx.origin}/api/drive/files/${f.id}/content`,
    folder_link: folderLink(ctx, f.folder_id),
  };
}

export const driveTools = [
  defineTool({
    name: "drive_search",
    title: "Cari dokumen",
    description: "Cari file di Document (Drive tim) berdasarkan nama. Pakai drive_read untuk membaca isinya.",
    input: { query: z.string().min(1), limit: z.number().int().min(1).max(100).optional() },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const words = a.query.trim().split(/\s+/).slice(0, 5);
      let q = ctx.db.from("drive_files").select("*").is("trashed_at", null);
      for (const w of words) q = q.ilike("name", `%${w.replace(/[%_]/g, "")}%`);
      const rows = check(await q.order("updated_at", { ascending: false }).limit(a.limit ?? 25)) as Row[];
      const paths = await folderPaths(ctx);
      return { files: rows.map((f) => fileShape(ctx, f, paths)) };
    },
  }),
  defineTool({
    name: "drive_list",
    title: "Isi folder",
    description: "Isi satu folder di Document (tanpa folder_id = root): subfolder dan file.",
    input: { folder_id: z.string().regex(UUID).optional() },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const fid = a.folder_id ?? null;
      let fq = ctx.db.from("drive_folders").select("id, name, updated_at").is("trashed_at", null).order("name");
      let iq = ctx.db.from("drive_files").select("*").is("trashed_at", null).order("name").limit(300);
      fq = fid ? fq.eq("parent_id", fid) : fq.is("parent_id", null);
      iq = fid ? iq.eq("folder_id", fid) : iq.is("folder_id", null);
      const [folders, files] = await Promise.all([fq, iq]);
      const paths = await folderPaths(ctx);
      return {
        folder: fid ? (paths.get(fid) ?? "?") : "(root)",
        folders: (check(folders) as Row[]).map((f) => ({ id: f.id, nama: f.name })),
        files: (check(files) as Row[]).map((f) => fileShape(ctx, f, paths)),
        link: folderLink(ctx, fid),
      };
    },
  }),
  defineTool({
    name: "drive_read",
    title: "Baca dokumen",
    description:
      "Baca isi satu file: Google Docs/Slides jadi teks, Sheets jadi CSV, file teks apa adanya, gambar (mis. struk) dikirim sebagai gambar. PDF/Office lain: hanya link.",
    input: { file_id: z.string().regex(UUID) },
    annotations: { readOnlyHint: true },
    run: async (a, ctx) => {
      const f = check(await ctx.db.from("drive_files").select("id, name, mime_type, size_bytes, google_file_id").eq("id", a.file_id).maybeSingle()) as Row | null;
      if (!f) fail("File tidak ditemukan");
      if (!f!.google_file_id) fail("File belum tersedia di Google Drive");
      const mime = String(f!.mime_type ?? "application/octet-stream");
      const link = `${ctx.origin}/api/drive/files/${f!.id}/content`;
      if (isGoogleNative(mime)) {
        const text = await exportText(f!.google_file_id, mime, ctx.admin);
        return { content: [{ type: "text", text: `# ${f!.name}\n\n${text.slice(0, MAX_TEXT)}${text.length > MAX_TEXT ? "\n\n…(terpotong)" : ""}` }] };
      }
      const isImage = /^image\/(png|jpeg|gif|webp)$/.test(mime);
      const isText = mime.startsWith("text/") || /json|xml|csv|markdown|yaml/.test(mime);
      if (!isImage && !isText) return { nama: f!.name, tipe: mime, catatan: "Isi file jenis ini tidak bisa dibaca lewat Connect. Buka link-nya.", buka: link };
      if (isImage && Number(f!.size_bytes ?? 0) > MAX_IMAGE) return { nama: f!.name, catatan: "Gambar terlalu besar untuk dikirim (>4 MB).", buka: link };
      const { res } = await openContent(f!.google_file_id, { mimeType: mime }, ctx.admin);
      const buf = Buffer.from(await res.arrayBuffer());
      if (isImage) {
        if (buf.byteLength > MAX_IMAGE) return { nama: f!.name, catatan: "Gambar terlalu besar untuk dikirim (>4 MB).", buka: link };
        return { content: [{ type: "text", text: `${f!.name} (${link})` }, { type: "image", data: buf.toString("base64"), mimeType: mime }] };
      }
      const text = buf.toString("utf8");
      return { content: [{ type: "text", text: `# ${f!.name}\n\n${text.slice(0, MAX_TEXT)}${text.length > MAX_TEXT ? "\n\n…(terpotong)" : ""}` }] };
    },
  }),
  defineTool({
    name: "drive_upload",
    title: "Simpan file ke Document",
    description:
      "Simpan file kecil (≤8 MB) ke Document: teks/Markdown/CSV lewat `text`, atau file lain (mis. foto struk) lewat `base64`. Hasilnya file_id, bisa dipakai sebagai bukti di finance_add.",
    input: {
      name: z.string().min(1).describe("Nama file, dengan ekstensi"),
      folder_id: z.string().regex(UUID).optional().describe("Folder tujuan (default root)"),
      mime_type: z.string().optional().describe("Default dari ekstensi / text/plain"),
      text: z.string().optional(),
      base64: z.string().optional(),
    },
    summary: (a) => `Simpan file ${a.name}`,
    run: async (a, ctx) => {
      if ((a.text === undefined) === (a.base64 === undefined)) fail("Isi salah satu: text atau base64");
      const bytes = a.text !== undefined ? new TextEncoder().encode(a.text) : new Uint8Array(Buffer.from(a.base64!, "base64"));
      if (bytes.byteLength > MAX_UPLOAD) fail("File terlalu besar (maks 8 MB)");
      const mime = a.mime_type || guessMime(a.name, a.text !== undefined);
      if (a.folder_id) check(await ctx.db.from("drive_folders").select("id").eq("id", a.folder_id).single());
      const parent = a.folder_id ? await ensureFolder(a.folder_id, ctx.admin) : await rootFolderId(ctx.admin);
      const g = await uploadBytes({ name: a.name, mimeType: mime, parentId: parent, bytes, origin: ctx.origin });
      const row = {
        folder_id: a.folder_id ?? null,
        name: a.name,
        mime_type: mime,
        size_bytes: g.size != null ? Number(g.size) : bytes.byteLength,
        google_file_id: g.id,
        google_modified_at: g.modifiedTime ?? null,
        source: "upload",
        status: "ready",
        created_by: ctx.userId,
        metadata: { via: "connect" },
      };
      let res = await ctx.db.from("drive_files").insert(row).select("id").single();
      if (res.error?.code === "23505") res = await ctx.db.from("drive_files").update(row).eq("google_file_id", g.id).select("id").single();
      const saved = check(res) as Row;
      return { file_id: saved.id, nama: a.name, buka: `${ctx.origin}/api/drive/files/${saved.id}/content`, folder_link: folderLink(ctx, a.folder_id ?? null) };
    },
  }),
];

function guessMime(name: string, isText: boolean): string {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    md: "text/markdown",
    txt: "text/plain",
    csv: "text/csv",
    json: "application/json",
    html: "text/html",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    pdf: "application/pdf",
  };
  return map[ext] ?? (isText ? "text/plain" : "application/octet-stream");
}
