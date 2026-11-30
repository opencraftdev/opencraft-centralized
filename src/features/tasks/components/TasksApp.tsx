"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import InputBase from "@mui/material/InputBase";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Typography from "@mui/material/Typography";
import SearchRounded from "@mui/icons-material/SearchRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import FolderRounded from "@mui/icons-material/FolderRounded";
import ViewKanbanRounded from "@mui/icons-material/ViewKanbanRounded";
import ViewTimelineRounded from "@mui/icons-material/ViewTimelineRounded";
import PeopleAltRounded from "@mui/icons-material/PeopleAltRounded";
import { toastError } from "@/components/ui/Toast";
import { EASE_OUT, SPRING } from "@/components/ui/motion";
import { createClient } from "@/lib/supabase/client";
import { createTask, loadTaskData, subscribeTasks, updateTask, type TaskData } from "../api";
import type { Member, Project, Task, TaskInput, TaskStatus } from "../types";
import { picsOf, projectsOf } from "../types";
import { addDays, startOfWeek, todayISO, diffDays } from "../dates";
import { BoardView } from "./BoardView";
import { TimelineView } from "./TimelineView";
import { PeopleView } from "./PeopleView";
import { TaskDialog } from "./TaskDialog";
import { TeamDialog } from "./TeamDialog";
import { FocusPanel } from "./FocusPanel";
import { MemberAvatar, ProjectMark } from "./bits";

// /tasks (docs/TASKS.md): the team's task board. Three views over the same tasks: Board (status columns),
// Timeline (weeks, like the "Timeline IoT" PDF) and Per orang (checklist per person).

export type View = "board" | "timeline" | "people";

export interface TasksCtx {
  members: Member[];
  memberById: Map<string, Member>;
  projects: Project[];
  projectById: Map<string, Project>;
  /** All tasks (unfiltered). */
  all: Task[];
  /** Subtasks per parent id (unfiltered, sorted). */
  childrenOf: Map<string, Task[]>;
  /** Does this task pass the toolbar filters (top-level: also when one of its subtasks passes)? */
  visible: (t: Task) => boolean;
  open: (t: Task) => void;
  create: (defaults: Partial<TaskInput>) => void;
  patch: (t: Task, p: Partial<TaskInput>) => void;
  openTeam: (tab?: "members" | "projects") => void;
  /** Number of comments on a task itself (0 when none). */
  commentCount: (id: string) => number;
  /** Comments on a task plus all of its subtasks (for cards that stand for the whole task). */
  commentTotal: (id: string) => number;
  /** Guests invited to a task (docs/TASKS.md → "Tamu task"), shown with the people on its card. */
  guestsOf?: (id: string) => { id: string; label: string }[];
}

const VIEWS: { value: View; label: string; icon: React.ReactNode }[] = [
  { value: "board", label: "Board", icon: <ViewKanbanRounded sx={{ fontSize: 18 }} /> },
  { value: "timeline", label: "Timeline", icon: <ViewTimelineRounded sx={{ fontSize: 18 }} /> },
  { value: "people", label: "Per orang", icon: <PeopleAltRounded sx={{ fontSize: 18 }} /> },
];

const LS_VIEW = "tasks.view";
const LS_MEMBER = "tasks.member";

function lsGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function lsSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

// Filter options: icon/photo + name, also shown in the closed select.
const optSx = { display: "flex", alignItems: "center", gap: 1.25, fontSize: "0.875rem" } as const;

export function TasksApp({ initial, userEmail }: { initial: TaskData; userEmail: string }) {
  const [data, setData] = useState<TaskData>(initial);
  const [view, setView] = useState<View>("board");
  const [q, setQ] = useState("");
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [dialog, setDialog] = useState<{ task: Task | null; defaults?: Partial<TaskInput> } | null>(null);
  const [teamOpen, setTeamOpen] = useState<false | "members" | "projects">(false);

  // Restore view + person filter; default person = the member whose email is the login.
  useEffect(() => {
    const v = lsGet(LS_VIEW);
    if (v === "board" || v === "timeline" || v === "people") setView(v);
    const m = lsGet(LS_MEMBER);
    if (m && (m === "all" || initial.members.some((x) => x.id === m))) setMemberFilter(m);
    else {
      const me = initial.members.find((x) => x.email && x.email === userEmail.toLowerCase());
      if (me) setMemberFilter(me.id);
    }
  }, [initial.members, userEmail]);

  // Deep link from a notification: /tasks?task=<id> opens that task.
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const linked = params.get("task");
  useEffect(() => {
    if (!linked) return;
    const t = data.tasks.find((x) => x.id === linked);
    if (t) setDialog({ task: t });
    router.replace(pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  const refresh = useCallback(async () => {
    try {
      setData(await loadTaskData());
    } catch (e) {
      toastError((e as Error).message);
    }
  }, []);

  // Live: other people's edits (Supabase realtime), debounced; plus a refresh when the tab regains focus.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const unsub = subscribeTasks(() => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void refresh(), 400);
    });
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      unsub();
      window.removeEventListener("focus", onFocus);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh]);

  const memberById = useMemo(() => new Map(data.members.map((m) => [m.id, m])), [data.members]);
  const projectById = useMemo(() => new Map(data.projects.map((p) => [p.id, p])), [data.projects]);
  const childrenOf = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of data.tasks) {
      if (!t.parent_id) continue;
      const list = map.get(t.parent_id) ?? [];
      list.push(t);
      map.set(t.parent_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.sort - b.sort || a.created_at.localeCompare(b.created_at));
    return map;
  }, [data.tasks]);

  const visible = useCallback(
    (t: Task): boolean => {
      const self = (x: Task) => {
        if (projectFilter !== "all" && !projectsOf(x).includes(projectFilter)) return false;
        if (memberFilter !== "all" && !picsOf(x).includes(memberFilter) && !x.helper_ids.includes(memberFilter)) return false;
        if (q.trim()) {
          const s = q.trim().toLowerCase();
          if (!x.title.toLowerCase().includes(s) && !x.description.toLowerCase().includes(s)) return false;
        }
        return true;
      };
      if (self(t)) return true;
      if (t.parent_id) return false;
      return (childrenOf.get(t.id) ?? []).some(self);
    },
    [projectFilter, memberFilter, q, childrenOf],
  );

  // invited guests per task, for the cards (needs SQL 041 for task_guests.id; empty before)
  const [guestMap, setGuestMap] = useState<Map<string, { id: string; label: string }[]>>(new Map());
  useEffect(() => {
    let off = false;
    void Promise.resolve(createClient().from("task_guests").select("id, email, task_id").order("created_at")).then(({ data: rows, error }) => {
      if (off || error) return;
      const m = new Map<string, { id: string; label: string }[]>();
      for (const r of (rows ?? []) as { id: string; email: string; task_id: string }[]) m.set(r.task_id, [...(m.get(r.task_id) ?? []), { id: r.id, label: r.email.split("@")[0] }]);
      setGuestMap(m);
    });
    return () => {
      off = true;
    };
  }, [data.tasks]);

  const patch = useCallback(
    (t: Task, p: Partial<TaskInput>) => {
      setData((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, ...p } : x)) }));
      updateTask(t.id, p).catch((e) => {
        toastError((e as Error).message);
        void refresh();
      });
    },
    [refresh],
  );

  const ctx: TasksCtx = {
    members: data.members,
    memberById,
    projects: data.projects,
    projectById,
    all: data.tasks,
    childrenOf,
    visible,
    open: (t) => setDialog({ task: t }),
    // a new task starts with the person / project currently filtered on
    create: (defaults) =>
      setDialog({
        task: null,
        defaults: {
          project_id: projectFilter !== "all" ? projectFilter : null,
          assignee_id: memberFilter !== "all" ? memberFilter : null,
          ...defaults,
        },
      }),
    patch,
    openTeam: (tab = "members") => setTeamOpen(tab),
    commentCount: (id) => data.commentCounts?.[id] ?? 0,
    guestsOf: (id) => guestMap.get(id) ?? [],
    commentTotal: function total(id: string, seen = new Set<string>()): number {
      if (seen.has(id)) return 0;
      seen.add(id);
      let n = data.commentCounts?.[id] ?? 0;
      for (const c of childrenOf.get(id) ?? []) n += total(c.id, seen);
      return n;
    },
  };

  // Summary numbers (top-level and subtasks alike, respecting the person/project filter but not "hide done").
  const stats = useMemo(() => {
    const today = todayISO();
    const weekStart = startOfWeek(today);
    const byId = new Map(data.tasks.map((t) => [t.id, t]));
    const leaves = data.tasks.filter((t) => !(childrenOf.get(t.id)?.length));
    const mine = leaves.filter(
      (t) =>
        (memberFilter === "all" || picsOf(t).includes(memberFilter) || t.helper_ids.includes(memberFilter)) &&
        (projectFilter === "all" || projectsOf(t).includes(projectFilter)),
    );
    const open = mine.filter((t) => t.status !== "done");
    const byDue = (a: Task, b: Task) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.sort - b.sort;
    const weekEnd = addDays(weekStart, 6);
    const lists = {
      late: open.filter((t) => t.due_date && t.due_date < today).sort(byDue),
      today: open.filter((t) => t.due_date === today).sort(byDue),
      week: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= weekEnd).sort(byDue),
      next: open.filter((t) => t.due_date && t.due_date > weekEnd && t.due_date <= addDays(weekEnd, 7)).sort(byDue),
    };
    return {
      lists,
      open: open.length,
      // A checklist item counts as "being worked on" when it, or the task it belongs to, is in progress / review.
      doing: open.filter((t) => {
        const active = (x: Task | undefined) => !!x && (x.status === "in_progress" || x.status === "review");
        return active(t) || (t.parent_id ? active(byId.get(t.parent_id)) : false);
      }).length,
      overdue: open.filter((t) => t.due_date && diffDays(today, t.due_date) < 0).length,
      dueWeek: open.filter((t) => t.due_date && t.due_date >= today && t.due_date <= addDays(weekStart, 6)).length,
      doneWeek: mine.filter((t) => t.status === "done" && t.completed_at && t.completed_at.slice(0, 10) >= weekStart).length,
    };
  }, [data.tasks, childrenOf, memberFilter, projectFilter]);

  const changeView = (v: View) => {
    setView(v);
    lsSet(LS_VIEW, v);
  };
  const changeMember = (m: string) => {
    setMemberFilter(m);
    lsSet(LS_MEMBER, m);
  };


  const activeProjects = data.projects.filter((p) => p.status !== "parked");

  return (
    <Box sx={{ minHeight: "100%", bgcolor: "#F0F4F9", px: { xs: 1, md: 2 }, pt: 1, pb: { xs: 1, md: 2 } }}>
      <Box sx={{ bgcolor: "#fff", borderRadius: "16px", overflow: "hidden", minHeight: "calc(100dvh - 64px - 24px)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: { xs: "flex-start", sm: "center" }, gap: 2, px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1.5, flexWrap: "wrap" }}>
          <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
            <Typography component="h1" sx={{ fontSize: "1.5rem", color: "#1F1F1F" }}>
              Task Management
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mt: 0.25 }}>
              Rencana kerja tim: siapa mengerjakan apa, dan kapan deadline-nya.
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>
            <Button variant="contained" disableElevation startIcon={<GroupsRounded />} onClick={() => setTeamOpen("members")} sx={{ borderRadius: "9999px" }}>
              Tim & project
            </Button>
          </Box>
        </Box>

        {/* Summary: deadline tabs + numbers */}
        <FocusPanel data={stats} ctx={ctx} />

        {/* Toolbar */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: { xs: 2, sm: 3 }, py: 1.25, borderBottom: "1px solid #E0E3E7", flexWrap: "wrap" }}>
          <Box role="tablist" sx={{ display: "inline-flex", gap: 0.25, ml: -0.75 }}>
            {VIEWS.map((v) => {
              const on = v.value === view;
              return (
                <Box
                  key={v.value}
                  component="button"
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => changeView(v.value)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 0.75,
                    height: 32,
                    px: 1.5,
                    border: "none",
                    borderRadius: "9999px",
                    cursor: "pointer",
                    fontFamily: "inherit",
                    fontSize: "0.8125rem",
                    fontWeight: on ? 600 : 500,
                    bgcolor: "transparent",
                    color: on ? "#0B57D0" : "#444746",
                    position: "relative",
                    transition: "color 200ms, background-color 150ms",
                    "&:hover": { bgcolor: on ? "transparent" : "#F1F3F4", color: on ? "#0B57D0" : "#1F1F1F" },
                    "&:focus-visible": { outline: "2px solid #0B57D0", outlineOffset: 1 },
                  }}
                >
                  {on && (
                    <motion.span
                      layoutId="tasks-view-pill"
                      transition={SPRING}
                      style={{ position: "absolute", inset: 0, borderRadius: 9999, background: "#E8F0FE" }}
                    />
                  )}
                  <Box component="span" sx={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 0.75 }}>
                    {v.icon}
                    {v.label}
                  </Box>
                </Box>
              );
            })}
          </Box>

          <Box sx={{ flex: 1 }} />

          <Select size="small" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} sx={selectSx} aria-label="Filter project">
            <MenuItem value="all" sx={optSx}>
              <FolderRounded sx={{ fontSize: 18, color: "#5F6368" }} />
              Semua project
            </MenuItem>
            {activeProjects.map((p) => (
              <MenuItem key={p.id} value={p.id} sx={optSx}>
                <Box sx={{ width: 20, display: "inline-flex", justifyContent: "center" }}>
                  <ProjectMark project={p} size={16} />
                </Box>
                {p.name}
              </MenuItem>
            ))}
          </Select>
          <Select size="small" value={memberFilter} onChange={(e) => changeMember(e.target.value)} sx={selectSx} aria-label="Filter orang">
            <MenuItem value="all" sx={optSx}>
              <GroupsRounded sx={{ fontSize: 20, color: "#5F6368" }} />
              Semua orang
            </MenuItem>
            {data.members.filter((m) => m.active).map((m) => (
              <MenuItem key={m.id} value={m.id} sx={optSx}>
                <MemberAvatar member={m} size={20} />
                {m.name}
              </MenuItem>
            ))}
          </Select>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, height: 36, px: 1.5, bgcolor: "#F0F4F9", borderRadius: "9999px", width: { xs: "100%", sm: 220 }, order: { xs: 5, sm: 0 } }}>
            <SearchRounded sx={{ fontSize: 18, color: "#5F6368" }} />
            <InputBase value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari task…" sx={{ flex: 1, fontSize: "0.875rem" }} inputProps={{ "aria-label": "Cari task" }} />
          </Box>
        </Box>

        {/* View */}
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE_OUT }}
          style={{ flex: 1, minHeight: 0 }}
        >
          {view === "board" && <BoardView ctx={ctx} />}
          {view === "timeline" && <TimelineView ctx={ctx} />}
          {view === "people" && <PeopleView ctx={ctx} memberFilter={memberFilter} />}
        </motion.div>
      </Box>

      <TaskDialog
        open={dialog != null}
        task={dialog?.task ?? null}
        defaults={dialog?.defaults}
        ctx={ctx}
        onOpenTask={(t) => setDialog({ task: t })}
        onClose={() => setDialog(null)}
        onChanged={() => void refresh()}
      />
      <TeamDialog open={teamOpen !== false} initialTab={teamOpen || "members"} members={data.members} projects={data.projects} onClose={() => setTeamOpen(false)} onChanged={() => void refresh()} />
    </Box>
  );
}

const selectSx = {
  height: 36,
  borderRadius: "9999px",
  fontSize: "0.8125rem",
  minWidth: 140,
  bgcolor: "#fff",
  "& .MuiSelect-select": { display: "flex", alignItems: "center", gap: 1, fontSize: "0.8125rem" },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "#C4C7C5" },
} as const;

