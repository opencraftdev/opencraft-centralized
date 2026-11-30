"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import AttachFileRounded from "@mui/icons-material/AttachFileRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import InsertDriveFileOutlined from "@mui/icons-material/InsertDriveFileOutlined";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import RadioButtonUncheckedRounded from "@mui/icons-material/RadioButtonUncheckedRounded";
import SendRounded from "@mui/icons-material/SendRounded";
import { createClient } from "@/lib/supabase/client";
import { driveContentUrl } from "@/lib/drive/links";
import type { DriveFile } from "@/lib/drive/types";
import { formatRelative } from "@/features/drive/format";
import { ConfirmDialog } from "@/features/drive/components/DriveDialogs";
import { toastError } from "@/components/ui/Toast";
import { CommentBody, MentionInput, type MentionInputHandle } from "@/features/tasks/components/Mentions";
import { FileRow } from "@/features/tasks/components/InlineFiles";
import { DueText, MemberAvatar, ProjectMark, StatusPill } from "@/features/tasks/components/bits";
import type { TasksCtx } from "@/features/tasks/components/TasksApp";
import { picsOf, type Member, type Project, type Task, type TaskStatus } from "@/features/tasks/types";

// One shared task, as a guest sees it (docs/TASKS.md → "Tamu task"): read the task, its checklist and files,
// and take part in its Diskusi (text only; delete your own messages). Everything comes from guest_task(),
// which refuses unless this login is invited to this task.

type GuestComment = { id: string; body: string; created_at: string; mine: boolean; member_id: string | null; author: string };
type Bundle = {
  task: Task;
  checklist: { id: string; title: string; status: TaskStatus }[];
  projects: Project[];
  members: Member[];
  comments: GuestComment[];
  files: DriveFile[];
};

const REPLY_RE = /^\[\[reply:([0-9a-f-]+)\]\]\s*/;
const MAX_MB = 500;

type Pending = { key: string; name: string; pct: number; file?: DriveFile };

/** One file: Google upload session from our server (checks the guest), PUT to Google, then register it. */
async function guestUpload(taskId: string, file: File, onPct: (pct: number) => void): Promise<DriveFile> {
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
    xhr.upload.onprogress = (e) => onPct(Math.min(99, Math.round((e.loaded / (file.size || 1)) * 100)));
    xhr.onload = () => {
      const id = (() => {
        try {
          return (JSON.parse(xhr.responseText || "{}") as { id?: string }).id;
        } catch {
          return undefined;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300 && id) resolve(id);
      else reject(new Error(`Upload ke Google Drive gagal (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Koneksi terputus saat mengunggah"));
    xhr.send(file);
  });
  const { file: row } = await post({ op: "finish", taskId, googleFileId: googleId });
  onPct(100);
  return row!;
}
const POLL_MS = 15_000;

export function GuestTask({ id }: { id: string }) {
  const sb = useMemo(() => createClient(), []);
  const [data, setData] = useState<Bundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [toDelete, setToDelete] = useState<GuestComment | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const composer = useRef<MentionInputHandle>(null);
  const uploading = pending.some((p) => !p.file);
  const feed = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const { data: d, error } = await sb.rpc("guest_task", { p_task: id });
    if (error) {
      setFailed(true);
      return;
    }
    setData(d as Bundle);
  }, [sb, id]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  // keep the newest message in view when the discussion grows
  const count = data?.comments.length ?? 0;
  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const ctx = useMemo<TasksCtx | null>(() => {
    if (!data) return null;
    const members = data.members.map((m) => ({ ...m, email: null, goal: "", sort: 0, active: true }) as Member);
    const all = [data.task];
    const none = () => {};
    return {
      members,
      memberById: new Map(members.map((m) => [m.id, m])),
      projects: data.projects,
      projectById: new Map(data.projects.map((p) => [p.id, p])),
      all,
      childrenOf: new Map(),
      visible: () => true,
      open: none,
      create: none,
      patch: none,
      openTeam: none,
      commentCount: () => 0,
      commentTotal: () => 0,
    };
  }, [data]);

  const files = useMemo(() => new Map((data?.files ?? []).map((f) => [f.id, f])), [data]);
  const openFile = (f: DriveFile) => window.open(driveContentUrl(f.id), "_blank", "noopener");

  const pick = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (picker.current) picker.current.value = "";
    for (const f of chosen) {
      if (f.size > MAX_MB * 1024 * 1024) {
        toastError(`${f.name} lebih dari ${MAX_MB} MB`);
        continue;
      }
      const key = Math.random().toString(36).slice(2);
      setPending((l) => [...l, { key, name: f.name, pct: 0 }]);
      try {
        const row = await guestUpload(id, f, (pct) => setPending((l) => l.map((p) => (p.key === key ? { ...p, pct } : p))));
        setPending((l) => l.map((p) => (p.key === key ? { ...p, pct: 100, file: row } : p)));
      } catch (e) {
        setPending((l) => l.filter((p) => p.key !== key));
        toastError(`${f.name}: ${(e as Error).message}`);
      }
    }
  };

  const send = async () => {
    const ready = pending.filter((p) => p.file);
    const blocks = ready.map((p) => `[[file:${p.file!.id}]]`).join("\n");
    const typed = (composer.current?.serialize() ?? text).trim();
    const body = [typed, blocks].filter(Boolean).join("\n");
    if (!body || sending || uploading) return;
    setSending(true);
    const { error } = await sb.rpc("guest_add_comment", { p_task: id, p_body: body });
    setSending(false);
    if (error) {
      toastError("Pesan belum terkirim. Coba lagi.");
      return;
    }
    setText("");
    composer.current?.reset();
    setPending([]);
    await load();
  };

  const remove = async (c: GuestComment) => {
    const { error } = await sb.rpc("guest_delete_comment", { p_comment: c.id });
    if (error) {
      toastError("Pesan tidak bisa dihapus.");
      return;
    }
    setToDelete(null);
    await load();
  };

  if (failed) {
    return (
      <Box sx={{ bgcolor: "#fff", borderRadius: "24px", p: 3.5, mt: 1, textAlign: "center" }}>
        <Typography sx={{ fontSize: "1.125rem", mb: 0.75 }}>Task ini tidak bisa dibuka</Typography>
        <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mb: 2.5 }}>Task ini tidak dibagikan ke akun kamu, atau aksesnya sudah dicabut.</Typography>
        <Button component={Link} href="/guest" variant="contained" disableElevation sx={{ borderRadius: "9999px", textTransform: "none" }}>
          Lihat task kamu
        </Button>
      </Box>
    );
  }
  if (!data || !ctx) {
    return (
      <Box sx={{ display: "grid", placeItems: "center", py: 10 }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  const t = data.task;
  const pics = picsOf(t).map((pid) => ctx.memberById.get(pid)).filter((m): m is Member => !!m);
  const doneCount = data.checklist.filter((c) => c.status === "done").length;
  const byId = new Map(data.comments.map((c) => [c.id, c]));
  const noop = () => {};

  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) 360px" }, gap: 1.5, alignItems: "start", mt: 1, maxWidth: 1000, mx: "auto" }}>
      {/* the task */}
      <Box sx={{ bgcolor: "#fff", borderRadius: "24px", p: { xs: 2.5, sm: 3.5 }, minWidth: 0 }}>
        <Box component={Link} href="/guest" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, color: "#5F6368", fontSize: "0.75rem", textDecoration: "none", mb: 1.5, "&:hover": { color: "#0B57D0" } }}>
          <ArrowBackRounded sx={{ fontSize: 15 }} /> Task kamu
        </Box>
        {data.projects.length > 0 && (
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 1 }}>
            {data.projects.map((p) => (
              <Box key={p.id} component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.75rem", fontWeight: 500, color: p.color }}>
                <ProjectMark project={p} size={14} /> {p.name}
              </Box>
            ))}
          </Box>
        )}
        <Typography component="h1" sx={{ fontSize: "1.5rem", fontWeight: 400, lineHeight: 1.3, mb: 1.5, overflowWrap: "anywhere" }}>
          {t.title}
        </Typography>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.5, mb: 3 }}>
          <StatusPill status={t.status} />
          <DueText due={t.due_date} done={t.status === "done"} />
          {pics.length > 0 && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Typography component="span" sx={{ fontSize: "0.75rem", color: "#5F6368" }}>PIC</Typography>
              {pics.map((m) => (
                <Box key={m.id} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, fontSize: "0.75rem", fontWeight: 500 }}>
                  <MemberAvatar member={m} size={20} /> {m.name}
                </Box>
              ))}
            </Box>
          )}
        </Box>

        <SectionTitle>Brief</SectionTitle>
        <Box sx={{ bgcolor: "#F8FAFD", border: "1px solid #E6E9EE", borderRadius: "16px", px: 2, py: 1.5, fontSize: "0.8125rem", lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere", mb: 3 }}>
          {t.description?.trim() ? (
            <CommentBody text={t.description} ctx={ctx} onOpenTask={noop} files={files} onOpenFile={openFile} />
          ) : (
            <Box component="span" sx={{ color: "#80868B" }}>Belum ada brief.</Box>
          )}
        </Box>

        {data.checklist.length > 0 && (
          <>
            <SectionTitle extra={`${doneCount}/${data.checklist.length} selesai`}>Checklist</SectionTitle>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, mb: 3 }}>
              {data.checklist.map((c) => {
                const done = c.status === "done";
                return (
                  <Box key={c.id} sx={{ display: "flex", alignItems: "flex-start", gap: 1, py: 0.5 }}>
                    {done ? <CheckCircleRounded sx={{ fontSize: 18, color: "#188038", mt: "1px" }} /> : <RadioButtonUncheckedRounded sx={{ fontSize: 18, color: "#BDC1C6", mt: "1px" }} />}
                    <Typography sx={{ fontSize: "0.8125rem", color: done ? "#80868B" : "#1F1F1F", textDecoration: done ? "line-through" : "none" }}>{c.title}</Typography>
                  </Box>
                );
              })}
            </Box>
          </>
        )}

        {data.files.length > 0 && (
          <>
            <SectionTitle>File</SectionTitle>
            <FileRow ids={data.files.map((f) => f.id)} files={files} onOpen={openFile} />
          </>
        )}
      </Box>

      {/* the discussion */}
      <Box sx={{ bgcolor: "#fff", borderRadius: "24px", display: "flex", flexDirection: "column", height: { xs: 520, md: "calc(100vh - 84px)" }, position: { md: "sticky" }, top: { md: 72 }, minWidth: 0 }}>
        <Box sx={{ px: 2.25, pt: 2, pb: 1.25, borderBottom: "1px solid #EEF0F3" }}>
          <Typography sx={{ fontSize: "0.9375rem", fontWeight: 500 }}>
            Diskusi{" "}
            <Box component="span" sx={{ color: "#80868B", fontWeight: 400 }}>
              {data.comments.length || ""}
            </Box>
          </Typography>
        </Box>
        <Box ref={feed} sx={{ flex: 1, minHeight: 0, overflowY: "auto", px: 2, py: 1.75, display: "flex", flexDirection: "column", gap: 1.25 }}>
          {data.comments.length === 0 && <Typography sx={{ fontSize: "0.75rem", color: "#80868B", textAlign: "center", my: "auto" }}>Belum ada diskusi. Mulai di bawah.</Typography>}
          {data.comments.map((c) => {
            const reply = REPLY_RE.exec(c.body);
            const quoted = reply ? byId.get(reply[1]) : undefined;
            const body = reply ? c.body.slice(reply[0].length) : c.body;
            const m = c.member_id ? ctx.memberById.get(c.member_id) : undefined;
            return (
              <Box key={c.id} sx={{ display: "flex", flexDirection: c.mine ? "row-reverse" : "row", gap: 1, alignItems: "flex-start", "&:hover .g-del": { opacity: 1 } }}>
                {!c.mine && <MemberAvatar member={m ?? ({ id: "", name: c.author, initials: c.author.slice(0, 1), color: "#E3E3E3" } as Member)} size={24} />}
                <Box sx={{ minWidth: 0, maxWidth: "85%", display: "flex", flexDirection: "column", alignItems: c.mine ? "flex-end" : "flex-start" }}>
                  <Typography sx={{ fontSize: "0.6875rem", color: "#80868B", mb: 0.25 }}>
                    <Box component="span" sx={{ fontWeight: 600, color: "#444746" }}>{c.mine ? "Kamu" : c.author}</Box> · {formatRelative(c.created_at)}
                  </Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexDirection: c.mine ? "row-reverse" : "row", maxWidth: "100%" }}>
                    <Box
                      sx={{
                        minWidth: 0,
                        bgcolor: c.mine ? "#EAEFF5" : "#F4F6F9",
                        border: "1px solid #E1E6EC",
                        borderRadius: c.mine ? "14px 4px 14px 14px" : "4px 14px 14px 14px",
                        px: 1.25,
                        py: 0.75,
                        fontSize: "0.75rem",
                        lineHeight: 1.45,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                        "& a": { color: "#0B57D0 !important" },
                      }}
                    >
                      {quoted && (
                        <Box sx={{ borderLeft: "3px solid #C2D3EC", pl: 1, mb: 0.5, color: "#5F6368", fontSize: "0.6875rem", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                          <b>{quoted.mine ? "Kamu" : quoted.author}</b>: {quoted.body.replace(REPLY_RE, "").replace(/\[\[file:[0-9a-f-]+\]\]/g, "📎").replace(/@\[([^\]]+)\]\([a-z]+:[0-9a-f-]+\)/g, "@$1").replace(/\[\/?(?:b|i|u|c(?:=#[0-9a-fA-F]{6})?)\]/g, "")}
                        </Box>
                      )}
                      <CommentBody text={body} ctx={ctx} onOpenTask={noop} files={files} onOpenFile={openFile} />
                    </Box>
                    {c.mine && (
                      <Tooltip title="Hapus pesan">
                        <IconButton className="g-del" size="small" onClick={() => setToDelete(c)} sx={{ opacity: { xs: 1, md: 0 }, transition: "opacity .15s", color: "#5F6368", p: 0.5 }}>
                          <DeleteOutlineRounded sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ p: 1.5, pt: 1 }}>
          <Box sx={{ border: "1px solid #DADCE0", borderRadius: "18px", px: 1.5, pt: 1, pb: 0.75, "&:focus-within": { borderColor: "#0B57D0" } }}>
            {pending.length > 0 && (
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mb: 0.75 }}>
                {pending.map((p) => (
                  <Box key={p.key} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, maxWidth: "100%", bgcolor: "#F0F4F9", border: "1px solid #E0E3E7", borderRadius: "10px", pl: 0.75, pr: 0.25, height: 28, fontSize: "0.6875rem" }}>
                    {p.file ? <InsertDriveFileOutlined sx={{ fontSize: 14, color: "#5F6368" }} /> : <CircularProgress size={12} variant={p.pct ? "determinate" : "indeterminate"} value={p.pct} />}
                    <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 160 }}>{p.name}</Box>
                    {p.file && (
                      <IconButton size="small" aria-label="Lepas file" onClick={() => setPending((l) => l.filter((x) => x.key !== p.key))} sx={{ p: 0.25 }}>
                        <CloseRounded sx={{ fontSize: 13 }} />
                      </IconButton>
                    )}
                  </Box>
                ))}
              </Box>
            )}
            <MentionInput
              ref={composer}
              value={text}
              onChange={setText}
              onSubmit={() => void send()}
              ctx={ctx}
              currentTaskId={t.id}
              kinds={["member"]}
              maxRows={8}
              placeholder="Tulis di diskusi… ketik @ untuk tag orang"
              inputSx={{ fontSize: "0.75rem", lineHeight: 1.45, minHeight: "2.8em" }}
            />
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <input ref={picker} type="file" multiple hidden onChange={(e) => void pick(e.target.files)} />
              <Tooltip title="Lampirkan file">
                <IconButton size="small" onClick={() => picker.current?.click()} sx={{ p: "5px", ml: -0.75, color: "#444746" }}>
                  <AttachFileRounded sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
              <Box sx={{ flex: 1 }} />
              <Button
                variant="contained"
                disableElevation
                size="small"
                endIcon={<SendRounded sx={{ fontSize: "13px !important" }} />}
                onClick={() => void send()}
                disabled={(!text.trim() && !pending.some((p) => p.file)) || sending || uploading}
                sx={{ borderRadius: "9999px", height: 24, minWidth: 0, px: 1.25, fontSize: "0.75rem", textTransform: "none", "& .MuiButton-endIcon": { ml: 0.5 } }}
              >
                Kirim
              </Button>
            </Box>
          </Box>
        </Box>
      </Box>

      <ConfirmDialog
        open={!!toDelete}
        title="Hapus pesan?"
        body="Pesan ini akan dihapus dari diskusi dan tidak bisa dikembalikan."
        confirmLabel="Hapus"
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (toDelete) await remove(toDelete);
        }}
      />
    </Box>
  );
}

function SectionTitle({ children, extra }: { children: React.ReactNode; extra?: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, mb: 1 }}>
      <Typography sx={{ fontSize: "0.8125rem", fontWeight: 600, color: "#444746" }}>{children}</Typography>
      {extra && <Typography sx={{ fontSize: "0.75rem", color: "#80868B" }}>{extra}</Typography>}
    </Box>
  );
}
