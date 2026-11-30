"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { createClient } from "@/lib/supabase/client";
import { toastError } from "@/components/ui/Toast";
import { AccountContext } from "@/features/accounts/account";
import { Card } from "@/features/tasks/components/BoardView";
import { TaskDialog } from "@/features/tasks/components/TaskDialog";
import type { TasksCtx } from "@/features/tasks/components/TasksApp";
import { STATUSES, type Member, type Project, type Task } from "@/features/tasks/types";
import { fetchBundle, guestTaskApi, memberKey, type GuestBundle } from "./guestApi";

// The guest's home (docs/TASKS.md → "Tamu task"): the tasks shared with them as a board. A card opens the same task
// popup the team uses, read-only except the Diskusi. Data from guest_board() / guest_task(), which only return the
// caller's shared tasks.

type BoardTask = Task & { checklist_total: number; checklist_done: number; comment_count: number };
type Board = { tasks: BoardTask[]; members: Member[]; projects: Project[] };

export function GuestBoard({ openId }: { openId?: string }) {
  const [data, setData] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [detail, setDetail] = useState<GuestBundle | null>(null); // the open task
  const [open, setOpen] = useState(false);
  const [guestMap, setGuestMap] = useState<Map<string, { id: string; label: string }[]>>(new Map()); // guests per card

  const load = useCallback(async () => {
    const sb = createClient();
    const { data: d, error } = await sb.rpc("guest_board");
    if (!error) {
      const board = d as Board;
      setData(board);
      // the guests of each card (a handful of tasks: one guest_task() call each)
      void Promise.all(board.tasks.map((t) => fetchBundle(t.id).then((b) => [t.id, (b.guests ?? []).map((g) => ({ id: g.id, label: g.label }))] as const).catch(() => [t.id, []] as const))).then((pairs) =>
        setGuestMap(new Map(pairs.map(([k, v]) => [k, [...v]]))),
      );
      return;
    }
    // SQL 040 not run yet: the plain list from 037 still shows the cards (without people, project and counts)
    console.warn("guest_board:", error.message);
    const { data: rows, error: e2 } = await sb.rpc("guest_tasks");
    if (e2) {
      console.warn("guest_tasks:", e2.message);
      return setFailed(true);
    }
    const tasks = ((rows ?? []) as { id: string; title: string; status: Task["status"]; due_date: string | null }[]).map(
      (r) => ({ ...r, priority: "medium", project_id: null, project_ids: [], assignee_id: null, pic_ids: [], helper_ids: [], checklist_total: 0, checklist_done: 0, comment_count: 0 }) as unknown as BoardTask,
    );
    setData({ tasks, members: [], projects: [] });
  }, []);

  const openTask = useCallback(async (id: string) => {
    try {
      const b = await fetchBundle(id);
      setDetail(b);
      setOpen(true);
      window.history.replaceState(null, "", `/guest/${id}`);
    } catch {
      toastError("Task ini tidak dibagikan ke akun kamu, atau aksesnya sudah dicabut.");
      window.history.replaceState(null, "", "/guest");
    }
  }, []);

  useEffect(() => {
    void load();
    void createClient()
      .auth.getUser()
      .then(({ data: u }) => setEmail((u.user?.email ?? "").toLowerCase()));
    if (openId) void openTask(openId);
  }, [load, openId, openTask]);

  const api = useMemo(() => guestTaskApi(email), [email]);

  const ctx = useMemo<TasksCtx | null>(() => {
    if (!data) return null;
    const people = detail?.members ?? data.members;
    const members = people.map((m) => ({ ...m, email: memberKey(m.id), goal: "", sort: 0, active: true }) as Member);
    const projects = [...data.projects, ...(detail?.projects ?? []).filter((p) => !data.projects.some((x) => x.id === p.id))];
    let tasks: Task[] = data.tasks.map((t) => ({ ...t, helper_ids: t.helper_ids ?? [] }));
    // the open task: its full row and its real checklist
    const checklist = detail
      ? detail.checklist.map((c, i) => ({ ...c, parent_id: detail.task.id, sort: i, helper_ids: [], pic_ids: [], project_ids: [], assignee_id: null }) as unknown as Task)
      : [];
    if (detail) tasks = [...tasks.filter((t) => t.id !== detail.task.id), { ...detail.task, helper_ids: detail.task.helper_ids ?? [] }];
    const childrenOf = new Map<string, Task[]>(
      data.tasks.map((t) => [t.id, Array.from({ length: t.checklist_total }, (_, i) => ({ status: i < t.checklist_done ? "done" : "todo" }) as Task)]),
    );
    if (detail) childrenOf.set(detail.task.id, checklist);
    const comments = new Map(data.tasks.map((t) => [t.id, t.comment_count]));
    const none = () => {};
    return {
      members,
      memberById: new Map(members.map((m) => [m.id, m])),
      projects,
      projectById: new Map(projects.map((p) => [p.id, p])),
      all: tasks,
      childrenOf,
      visible: () => true,
      open: (t) => void openTask(t.id),
      create: none,
      patch: none,
      openTeam: none,
      commentCount: () => 0, // checklist items: a guest doesn't see their discussions
      commentTotal: (id) => comments.get(id) ?? 0,
      guestsOf: (id) => guestMap.get(id) ?? [],
    };
  }, [data, detail, openTask, guestMap]);

  const boardTasks = ctx ? ctx.all.filter((t) => !t.parent_id) : [];
  const openRow = detail && ctx ? ctx.all.find((t) => t.id === detail.task.id) ?? null : null;

  return (
    <AccountContext.Provider value={{ email, me: null }}>
      <Box sx={{ bgcolor: "#fff", borderRadius: "24px", mt: 1, overflow: "hidden" }}>
        <Box sx={{ px: { xs: 2.5, sm: 3 }, pt: 3, pb: 2.5, borderBottom: "1px solid #EEF0F3" }}>
          <Typography component="h1" sx={{ fontSize: "1.5rem", fontWeight: 400 }}>
            Task kamu
          </Typography>
          <Typography sx={{ fontSize: "0.875rem", color: "#444746", mt: 0.25 }}>Task yang dibagikan ke kamu oleh tim OpenCraft.</Typography>
        </Box>
        {failed ? (
          <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", p: 3 }}>Task kamu belum bisa dimuat. Muat ulang halaman ini.</Typography>
        ) : !data || !ctx ? (
          <Box sx={{ display: "grid", placeItems: "center", py: 8 }}>
            <CircularProgress size={26} />
          </Box>
        ) : boardTasks.length === 0 ? (
          <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", p: 3 }}>
            Belum ada task yang dibagikan ke akun ini. Minta admin OpenCraft mengundang email kamu ke task-nya.
          </Typography>
        ) : (
          <Box sx={{ display: "flex", gap: 1.5, overflowX: "auto", p: 2, alignItems: "flex-start" }}>
            {STATUSES.map((s) => {
              const list = boardTasks.filter((t) => t.status === s.value);
              return (
                <Box key={s.value} sx={{ flex: "1 0 240px", maxWidth: 300, bgcolor: "#F4F6F9", border: "1px solid #E6E9EE", borderRadius: "16px", p: 1 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, px: 0.75, pt: 0.5, pb: 1 }}>
                    <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: s.dot }} />
                    <Typography sx={{ fontSize: "0.875rem", fontWeight: 600 }}>{s.label}</Typography>
                    <Typography sx={{ fontSize: "0.875rem", color: "#5F6368" }}>{list.length}</Typography>
                  </Box>
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    {list.map((t) => (
                      <Card key={t.id} task={t} ctx={ctx} />
                    ))}
                    {list.length === 0 && <Typography sx={{ fontSize: "0.75rem", color: "#80868B", px: 0.75, pb: 0.5 }}>Belum ada</Typography>}
                  </Box>
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
      {ctx && email && (
        <TaskDialog
          open={open && !!openRow}
          task={openRow}
          ctx={ctx}
          guest={api}
          onOpenTask={(t) => void openTask(t.id)}
          onChanged={() => {
            void load();
            if (detail) void fetchBundle(detail.task.id).then(setDetail).catch(() => {});
          }}
          onClose={() => {
            setOpen(false);
            window.history.replaceState(null, "", "/guest");
            void load();
          }}
        />
      )}
    </AccountContext.Provider>
  );
}
