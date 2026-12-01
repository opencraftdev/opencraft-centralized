"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import InputBase from "@mui/material/InputBase";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import SearchRounded from "@mui/icons-material/SearchRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import ViewKanbanRounded from "@mui/icons-material/ViewKanbanRounded";
import ArticleRounded from "@mui/icons-material/ArticleRounded";
import TravelExploreRounded from "@mui/icons-material/TravelExploreRounded";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import CategoryRounded from "@mui/icons-material/CategoryRounded";
import { EASE_OUT, SPRING } from "@/components/ui/motion";
import { fmtDate, fmtDateTime, nextRun, type ContentData } from "../types";
import { MetricPanel } from "./MetricPanel";
import { PlanBoard, PostsGrid, RunsList, SearchColumns } from "./ContentViews";
import { PlanDialog } from "./PlanDialog";

// /seo (docs/SEO.md), in the style of Task Management: one white sheet; metric tabs + chart on top (like
// the deadline tabs); a toolbar with icon views, filters and search; Board columns of cards below. Read-only.

type View = "plan" | "posts" | "search" | "runs";
const VIEWS: { value: View; label: string; icon: React.ReactNode }[] = [
  { value: "plan", label: "Rencana", icon: <ViewKanbanRounded sx={{ fontSize: 18 }} /> },
  { value: "posts", label: "Artikel", icon: <ArticleRounded sx={{ fontSize: 18 }} /> },
  { value: "search", label: "Pencarian", icon: <TravelExploreRounded sx={{ fontSize: 18 }} /> },
  { value: "runs", label: "Riwayat bot", icon: <HistoryRounded sx={{ fontSize: 18 }} /> },
];
const LS_VIEW = "content.view";

export function ContentApp({ data }: { data: ContentData }) {
  const [view, setView] = useState<View>("plan");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(LS_VIEW) as View | null;
      if (v && VIEWS.some((x) => x.value === v)) setView(v);
    } catch {}
  }, []);
  const changeView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(LS_VIEW, v);
    } catch {}
  };

  const { snapshot, posts, plan, runs } = data;
  const gsc = snapshot?.gsc ?? {};
  const ga4 = snapshot?.ga4 ?? {};

  const categories = useMemo(() => Array.from(new Set([...plan.map((p) => p.category), ...posts.map((p) => p.category)].filter(Boolean))).sort(), [plan, posts]);
  const s = q.trim().toLowerCase();
  const match = (...xs: (string | null | undefined)[]) => !s || xs.some((x) => (x ?? "").toLowerCase().includes(s));
  const inCat = (c: string) => category === "all" || c === category;

  const shownPlan = plan.filter((p) => inCat(p.category) && match(p.title, p.primary_keyword, p.rationale));
  const shownPosts = posts.filter((p) => inCat(p.category) && match(p.title, p.description, ...p.keywords));
  const byKey = <T extends { key: string }>(rows: T[] = []) => rows.filter((r) => match(r.key));

  const next = plan.find((p) => p.status === "planned" || p.status === "writing");
  const lastRun = runs[0];
  const filtersApply = view === "plan" || view === "posts" || view === "search";

  return (
    <Box sx={{ minHeight: "100%", bgcolor: "#F0F4F9", px: { xs: 1, md: 2 }, pt: 1, pb: { xs: 1, md: 2 } }}>
      <Box sx={{ bgcolor: "#fff", borderRadius: "16px", overflow: "hidden", minHeight: "calc(100dvh - 64px - 24px)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: { xs: "flex-start", sm: "center" }, gap: 2, px: { xs: 2, sm: 3 }, pt: 2.5, pb: 0.5, flexWrap: "wrap" }}>
          <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
            <Typography component="h1" sx={{ fontSize: "1.5rem", color: "#1F1F1F" }}>
              SEO
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mt: 0.25 }}>
              Rencana artikel blog ocraft.id dan performanya di Google Search &amp; Analytics.
            </Typography>
          </Box>
          <Button component="a" href="https://ocraft.id/blog/" target="_blank" rel="noopener" variant="contained" disableElevation startIcon={<OpenInNewRounded />} sx={{ borderRadius: "9999px", flexShrink: 0 }}>
            Buka blog
          </Button>
        </Box>

        {/* Bot status line: next post + last run + data date */}
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1, rowGap: 0.25, px: { xs: 2, sm: 3 }, pb: 0.5, fontSize: "0.8125rem", color: "#5F6368" }}>
          <Tooltip describeChild title={lastRun ? `Run terakhir ${fmtDateTime(lastRun.started_at)}: ${lastRun.status === "failed" ? lastRun.error_msg ?? "gagal" : lastRun.status === "running" ? "sedang berjalan" : "berhasil"}` : "Bot belum melaporkan run"}>
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
              <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: !lastRun ? "#BDC1C6" : lastRun.status === "failed" ? "#D93025" : "#1E8E3E", boxShadow: lastRun?.status === "succeeded" ? "0 0 0 3px #E6F4EA" : "none" }} />
              {!lastRun ? "Bot belum jalan" : lastRun.status === "failed" ? "Run terakhir gagal" : "Bot aktif"}
            </Box>
          </Tooltip>
          <span aria-hidden>·</span>
          <span>
            Terbit berikutnya <b style={{ fontWeight: 500, color: "#1F1F1F" }}>{fmtDate(next?.target_date ?? nextRun().toISOString())}</b>
            {next && (
              <>
                {": "}
                <Box component="button" type="button" onClick={() => setOpenId(next.id)} sx={{ p: 0, border: "none", bgcolor: "transparent", fontFamily: "inherit", fontSize: "inherit", color: "#0B57D0", cursor: "pointer", textAlign: "left", "&:hover": { textDecoration: "underline" } }}>
                  {next.title}
                </Box>
              </>
            )}
          </span>
          {snapshot && (
            <>
              <span aria-hidden>·</span>
              <span>Data Google per {fmtDate(snapshot.captured_on, true)}</span>
            </>
          )}
        </Box>

        {/* Metric tabs + interactive chart */}
        <MetricPanel gsc={gsc} ga4={ga4} />

        {/* Toolbar */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: { xs: 2, sm: 3 }, py: 1.25, borderTop: "1px solid #E0E3E7", borderBottom: "1px solid #E0E3E7", flexWrap: "wrap" }}>
          <Box role="tablist" sx={{ display: "inline-flex", gap: 0.25, ml: -0.75, flexWrap: "wrap" }}>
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
                  {on && <motion.span layoutId="content-view-pill" transition={SPRING} style={{ position: "absolute", inset: 0, borderRadius: 9999, background: "#E8F0FE" }} />}
                  <Box component="span" sx={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 0.75 }}>
                    {v.icon}
                    {v.label}
                  </Box>
                </Box>
              );
            })}
          </Box>

          <Box sx={{ flex: 1 }} />

          {filtersApply && view !== "search" && (
            <Select size="small" value={category} onChange={(e) => setCategory(e.target.value)} sx={selectSx} aria-label="Filter kategori">
              <MenuItem value="all" sx={optSx}>
                <CategoryRounded sx={{ fontSize: 18, color: "#5F6368" }} />
                Semua kategori
              </MenuItem>
              {categories.map((c) => (
                <MenuItem key={c} value={c} sx={optSx}>
                  {c}
                </MenuItem>
              ))}
            </Select>
          )}
          {filtersApply && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, height: 36, px: 1.5, bgcolor: "#F0F4F9", borderRadius: "9999px", width: { xs: "100%", sm: 240 }, order: { xs: 5, sm: 0 } }}>
              <SearchRounded sx={{ fontSize: 18, color: "#5F6368" }} />
              <InputBase
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={view === "search" ? "Cari kata kunci…" : "Cari topik atau kata kunci…"}
                sx={{ flex: 1, fontSize: "0.875rem" }}
                inputProps={{ "aria-label": "Cari" }}
              />
            </Box>
          )}
        </Box>

        {/* View */}
        <motion.div key={view} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE_OUT }} style={{ flex: 1, minHeight: 0 }}>
          {view === "plan" && <PlanBoard plan={shownPlan} onOpen={setOpenId} />}
          {view === "posts" && <PostsGrid posts={shownPosts} gscPages={gsc.pages ?? []} gaPages={ga4.pages ?? []} />}
          {view === "search" && <SearchColumns opportunities={byKey(gsc.opportunities)} queries={byKey(gsc.queries)} pages={byKey(gsc.pages)} />}
          {view === "runs" && <RunsList runs={runs} />}
        </motion.div>
      </Box>

      <PlanDialog
        item={plan.find((p) => p.id === openId) ?? null}
        plan={plan}
        posts={posts}
        searchRows={[...(gsc.opportunities ?? []), ...(gsc.queries ?? [])]}
        pageRows={gsc.pages ?? []}
        onOpen={setOpenId}
        onClose={() => setOpenId(null)}
      />
    </Box>
  );
}

const selectSx = {
  height: 36,
  borderRadius: "9999px",
  fontSize: "0.8125rem",
  minWidth: 160,
  bgcolor: "#fff",
  "& .MuiSelect-select": { display: "flex", alignItems: "center", gap: 1, fontSize: "0.8125rem" },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: "#C4C7C5" },
} as const;
const optSx = { display: "flex", alignItems: "center", gap: 1, fontSize: "0.875rem" } as const;
