import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createResumableUpload, deleteFile, ensureFolder, getUploadInfo } from "@/lib/google/drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/guest/upload — a task guest attaches a file in the task's Diskusi (docs/TASKS.md → "Tamu task").
//   {op:"start",  taskId, name, mimeType, size}  → { uploadUrl }   (Google resumable session in "Task Management")
//   {op:"finish", taskId, googleFileId}           → { file }        (drive_files row tagged {task_id, draft:true})
// The browser PUTs the bytes straight to Google between the two calls. Every call checks is_task_guest(taskId)
// with the caller's own session. "finish" only accepts a file that was just created in the attachments folder and
// is not in the dashboard yet, so a guest cannot attach (and then read) an existing file by guessing its Google id.

const FOLDER_NAME = "Task Management";
const MAX_BYTES = 500 * 1024 * 1024;
const FRESH_MS = 6 * 60 * 60 * 1000;
const UUID = /^[0-9a-f-]{36}$/;

const err = (error: string, status: number) => NextResponse.json({ error }, { status });

async function attachmentsFolderId(db: ReturnType<typeof createAdminClient>): Promise<string> {
  const { data, error } = await db.from("drive_folders").select("id").eq("name", FOLDER_NAME).is("parent_id", null).is("trashed_at", null).limit(1);
  if (error) throw new Error(error.message);
  if (data?.[0]) return data[0].id as string;
  const ins = await db.from("drive_folders").insert({ name: FOLDER_NAME, parent_id: null }).select("id").single();
  if (ins.error) throw new Error(ins.error.message);
  return ins.data.id as string;
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return err("Not authenticated", 401);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const taskId = typeof body?.taskId === "string" && UUID.test(body.taskId) ? body.taskId : null;
  if (!taskId) return err("taskId is required", 400);
  const { data: isGuest, error: gErr } = await supabase.rpc("is_task_guest", { p_task: taskId });
  if (gErr || isGuest !== true) return err("Akun tidak diizinkan", 403);

  const db = createAdminClient();
  try {
    const folderId = await attachmentsFolderId(db);
    const parentId = await ensureFolder(folderId, db);

    if (body?.op === "start") {
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 240) : "";
      const mimeType = typeof body.mimeType === "string" && body.mimeType ? body.mimeType : "application/octet-stream";
      const size = typeof body.size === "number" && body.size >= 0 ? body.size : undefined;
      if (!name) return err("name is required", 400);
      if (size != null && size > MAX_BYTES) return err("File maksimal 500 MB", 413);
      const origin = req.headers.get("origin") ?? new URL(req.url).origin;
      const uploadUrl = await createResumableUpload({ name, mimeType, parentId, origin, size });
      return NextResponse.json({ uploadUrl });
    }

    if (body?.op === "finish") {
      const googleFileId = typeof body.googleFileId === "string" && /^[\w-]{10,200}$/.test(body.googleFileId) ? body.googleFileId : null;
      if (!googleFileId) return err("googleFileId is required", 400);
      const info = await getUploadInfo(googleFileId, db);
      const fresh = Date.now() - new Date(info.createdTime).getTime() < FRESH_MS;
      if (info.trashed || !fresh || !info.parents.includes(parentId)) return err("File tidak valid", 400);

      const row = {
        folder_id: folderId,
        name: info.name,
        mime_type: info.mimeType,
        size_bytes: info.size != null ? Number(info.size) : null,
        google_file_id: googleFileId,
        google_modified_at: info.modifiedTime,
        source: "upload",
        status: "ready",
        metadata: { task_id: taskId, draft: true, guest: (user.email ?? "").toLowerCase() },
      };
      const { data: existing } = await db.from("drive_files").select("id, source, metadata").eq("google_file_id", googleFileId).maybeSingle();
      let saved;
      if (existing) {
        // only the Drive sync's own copy of this brand-new file may be taken over
        const meta = (existing.metadata ?? {}) as Record<string, unknown>;
        if (existing.source !== "google" || Object.keys(meta).length > 0) return err("File tidak valid", 400);
        saved = await db.from("drive_files").update(row).eq("id", existing.id).select("id, name, mime_type, size_bytes, metadata, created_at").single();
      } else {
        saved = await db.from("drive_files").insert(row).select("id, name, mime_type, size_bytes, metadata, created_at").single();
      }
      if (saved.error) {
        if (!existing) await deleteFile(googleFileId, db).catch(() => {});
        return err(saved.error.message, 500);
      }
      return NextResponse.json({ file: saved.data });
    }

    return err("Unknown op", 400);
  } catch (e) {
    return err((e as Error).message, 502);
  }
}
