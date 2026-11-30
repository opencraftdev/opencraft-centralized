// Data for a task guest (docs/TASKS.md → "Tamu task"). Every call goes through a guest_* database function that
// checks the caller is invited to that task; the team's tables are never read directly.
import { createClient } from "@/lib/supabase/client";
import type { DriveFile } from "@/lib/drive/types";
import type { GuestTaskApi } from "@/features/tasks/components/TaskDialog";
import type { Member, Project, Task, TaskComment, TaskStatus } from "@/features/tasks/types";

export type GuestComment = { id: string; body: string; created_at: string; mine: boolean; member_id: string | null; author: string };
export type GuestBundle = {
  task: Task;
  checklist: { id: string; title: string; status: TaskStatus }[];
  projects: Project[];
  members: Member[];
  comments: GuestComment[];
  files: DriveFile[];
  guests?: { id: string; label: string; mine: boolean }[];
};

/** Team members carry no email for a guest; the dialog matches comment authors by this stand-in instead. */
export const memberKey = (id: string) => `member:${id}`;

export async function fetchBundle(taskId: string): Promise<GuestBundle> {
  const { data, error } = await createClient().rpc("guest_task", { p_task: taskId });
  if (error) throw new Error(error.message);
  return data as GuestBundle;
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await createClient().rpc(fn, args);
  if (error) throw new Error(/not allowed/.test(error.message) ? "Akses ditolak." : error.message);
  return data as unknown;
}

/** One file: Google upload session from our server (checks the guest), PUT to Google, then register it. */
async function upload(taskId: string, file: File, onPct?: (pct: number) => void): Promise<DriveFile> {
  const mime = file.type || "application/octet-stream";
  const post = async (payload: object) => {
    const res = await fetch("/api/guest/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const j = (await res.json().catch(() => ({}))) as { error?: string; uploadUrl?: string; file?: DriveFile };
    if (!res.ok) throw new Error(j.error || `Upload gagal (${res.status})`);
    return j;
  };
  const { uploadUrl } = await post({ op: "start", taskId, name: file.name, mimeType: mime, size: file.size });
  const googleId = await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl!);
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => onPct?.(Math.min(99, Math.round((e.loaded / (file.size || 1)) * 100)));
    xhr.onload = () => {
      let id: string | undefined;
      try {
        id = (JSON.parse(xhr.responseText || "{}") as { id?: string }).id;
      } catch {
        id = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300 && id) resolve(id);
      else reject(new Error(`Upload ke Google Drive gagal (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Koneksi terputus saat mengunggah"));
    xhr.send(file);
  });
  const { file: row } = await post({ op: "finish", taskId, googleFileId: googleId });
  onPct?.(100);
  return { ...row!, status: "ready", google_file_id: googleId } as DriveFile;
}

/** The calls the task dialog makes, for a guest whose login email is `myEmail`. */
export function guestTaskApi(myEmail: string): GuestTaskApi {
  return {
    listComments: async (taskId) =>
      (await fetchBundle(taskId)).comments.map(
        (c): TaskComment => ({
          id: c.id,
          task_id: taskId,
          body: c.body,
          created_at: c.created_at,
          author_email: c.mine ? myEmail : c.member_id ? memberKey(c.member_id) : `${c.author}@tamu`,
        }),
      ),
    listAttachments: async (taskId) => (await fetchBundle(taskId)).files,
    listGuests: async (taskId) =>
      ((await fetchBundle(taskId)).guests ?? []).map((g) => ({ id: g.id, label: g.label, sub: "Tamu", mine: g.mine, email: g.mine ? myEmail : `${g.label}@tamu` })),
    addComment: async (taskId, body) => (await rpc("guest_add_comment", { p_task: taskId, p_body: body })) as string,
    updateComment: async (id, body) => {
      await rpc("guest_update_comment", { p_comment: id, p_body: body });
    },
    deleteComment: async (id) => {
      await rpc("guest_delete_comment", { p_comment: id });
    },
    uploadOne: (file, metadata, onPct) => upload(String(metadata.task_id), file, onPct),
    removeDraft: async (fileId) => {
      await rpc("guest_trash_draft", { p_file: fileId });
    },
  };
}
