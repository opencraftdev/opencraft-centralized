"use client";

import { useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import EventRounded from "@mui/icons-material/EventRounded";
import TrendingUpRounded from "@mui/icons-material/TrendingUpRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import InventoryRounded from "@mui/icons-material/InventoryRounded";
import EditNoteRounded from "@mui/icons-material/EditNoteRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import ErrorRounded from "@mui/icons-material/ErrorRounded";
import SyncRounded from "@mui/icons-material/SyncRounded";
import { EASE_OUT, SPRING } from "@/components/ui/motion";
import { METRICS } from "../metrics";
import { fmtDate, fmtDateTime, fmtNum, fmtPos, type BotRun, type ContentPost, type GscRow, type PlanItem, type PlanSource, type PlanStatus } from "../types";

// The views under the /content toolbar, in the Task Management idiom: Board columns (#F8FAFD, 14px) holding white
// cards (12px, hover blue border), plain rows elsewhere. Read-only: the blog bot writes all of it.

const COL_SX = { bgcolor: "#F8FAFD", border: "1px solid #EEF1F4", borderRadius: "14px", p: 1 } as const;
const CARD_SX = {
  textAlign: "left",
  fontFamily: "inherit",
  width: "100%",
  bgcolor: "#fff",
  border: "1px solid #E0E3E7",
  borderRadius: "12px",
  p: 0,
  overflow: "hidden",
  cursor: "pointer",
  display: "flex",
  flexDirection: "column",
  color: "inherit",
  textDecoration: "none",
  transition: "border-color 150ms, box-shadow 150ms",
  "&:hover": { borderColor: "#A8C7FA", boxShadow: "0 1px 3px rgba(60,64,67,.15)" },
  "&:focus-visible": { outline: "2px solid #0B57D0", outlineOffset: 1 },
} as const;
const num = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;
const color = (k: (typeof METRICS)[number]["key"]) => METRICS.find((m) => m.key === k)!.color;

function ColumnHead({ dot, label, count, note }: { dot: string; label: string; count: number; note?: string }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 0.75, pt: 0.5, pb: 1 }}>
      <Box sx={{ width: 10, height: 10, borderRadius: "50%", bgcolor: dot, flexShrink: 0 }} />
      <Typography sx={{ fontSize: "0.875rem", fontWeight: 600, color: "#1F1F1F" }}>{label}</Typography>
      <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368" }}>{count}</Typography>
      {note && <Typography sx={{ fontSize: "0.75rem", color: "#80868B", ml: "auto", whiteSpace: "nowrap" }}>{note}</Typography>}
    </Box>
  );
}

function EmptyCol({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "0.8125rem", color: "#80868B", px: 1, py: 1.5 }}>{children}</Typography>;
}

// ---------- Rencana: board ----------

const PLAN_COLS: { value: PlanStatus; label: string; dot: string; empty: string }[] = [
  { value: "planned", label: "Direncanakan", dot: "#BDC1C6", empty: "Belum ada rencana." },
  { value: "writing", label: "Sedang ditulis", dot: "#FDD663", empty: "Tidak ada yang sedang ditulis." },
  { value: "published", label: "Terbit", dot: "#81C995", empty: "Belum ada yang terbit." },
];

const SOURCE: Record<PlanSource, { label: string; color: string; icon: React.ReactNode; help: string }> = {
  opportunity: { label: "Peluang", color: "#0B57D0", icon: <TrendingUpRounded sx={{ fontSize: 14 }} />, help: "Kata kunci yang sudah memunculkan ocraft.id di Google tapi rankingnya masih rendah" },
  query: { label: "Kata kunci", color: "#146C2E", icon: <SearchRounded sx={{ fontSize: 14 }} />, help: "Dari kata kunci yang orang cari sebelum masuk ke ocraft.id" },
  backlog: { label: "Backlog", color: "#80868B", icon: <InventoryRounded sx={{ fontSize: 14 }} />, help: "Dari daftar topik cadangan sesuai layanan OpenCraft" },
  manual: { label: "Manual", color: "#B06000", icon: <EditNoteRounded sx={{ fontSize: 14 }} />, help: "Ditambahkan manual oleh tim" },
};

function SourceTag({ source }: { source: PlanSource }) {
  const m = SOURCE[source];
  return (
    <Tooltip describeChild title={m.help}>
      <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.25, fontSize: "0.6875rem", fontWeight: 600, color: m.color, whiteSpace: "nowrap", flexShrink: 0 }}>
        {m.icon}
        {m.label}
      </Box>
    </Tooltip>
  );
}

function TargetDate({ date, published }: { date: string | null; published: boolean }) {
  if (!date) return null;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
  const days = Math.round((new Date(`${date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 864e5);
  const tone = published ? "#146C2E" : days <= 3 ? "#0B57D0" : "#5F6368";
  const label = published
    ? `Terbit ${fmtDate(date)}`
    : days === 0
      ? "Hari ini"
      : days === 1
        ? "Besok"
        : new Date(`${date}T12:00:00Z`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, color: tone, fontSize: "0.75rem", fontWeight: 500, whiteSpace: "nowrap", flexShrink: 0 }}>
      <EventRounded sx={{ fontSize: 14 }} />
      {label}
    </Box>
  );
}

export function PlanBoard({ plan, posts }: { plan: PlanItem[]; posts: ContentPost[] }) {
  const urlBySlug = new Map(posts.map((p) => [`post-${p.slug}`, p.url]));
  return (
    <LayoutGroup>
      <Box sx={{ display: "flex", gap: 1.5, p: { xs: 1.5, sm: 2 }, overflowX: "auto", alignItems: "flex-start" }}>
        {PLAN_COLS.map((c) => {
          const items = plan.filter((p) => p.status === c.value);
          return (
            <Box key={c.value} sx={{ ...COL_SX, flex: "1 0 280px", maxWidth: 400 }}>
              <ColumnHead dot={c.dot} label={c.label} count={items.length} />
              <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                <AnimatePresence initial={false}>
                  {items.map((p, i) => (
                    <motion.div
                      key={p.id}
                      layout
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15 } }}
                      transition={{ layout: SPRING, default: { duration: 0.28, ease: EASE_OUT, delay: Math.min(i, 8) * 0.03 } }}
                    >
                      <PlanCard item={p} url={urlBySlug.get(p.id)} />
                    </motion.div>
                  ))}
                </AnimatePresence>
                {items.length === 0 && <EmptyCol>{c.empty}</EmptyCol>}
              </Box>
            </Box>
          );
        })}
      </Box>
    </LayoutGroup>
  );
}

function PlanCard({ item: p, url }: { item: PlanItem; url?: string }) {
  const [open, setOpen] = useState(false);
  const published = p.status === "published";
  const rationale = published ? "" : p.rationale;
  return (
    <Box
      component={url ? "a" : "button"}
      {...(url ? { href: url, target: "_blank", rel: "noopener" } : { type: "button", onClick: () => setOpen((o) => !o), "aria-expanded": open })}
      sx={CARD_SX}
    >
      <Box sx={{ px: 1.5, pt: 1.25, pb: 1.25, display: "flex", flexDirection: "column", gap: 0.75, minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0, minHeight: 16 }}>
          <Box component="span" sx={{ fontSize: "0.75rem", fontWeight: 500, color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
            {p.category || "Tanpa kategori"}
          </Box>
          <Box sx={{ flex: 1 }} />
          <SourceTag source={p.source} />
        </Box>
        <Typography sx={{ overflowWrap: "anywhere", fontSize: "0.9375rem", fontWeight: 500, color: "#1F1F1F", lineHeight: 1.35 }}>{p.title}</Typography>
        {rationale && (
          <Typography
            sx={{
              fontSize: "0.8125rem",
              color: "#5F6368",
              lineHeight: 1.45,
              ...(open ? {} : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }),
            }}
          >
            {rationale}
          </Typography>
        )}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1.25, rowGap: 0.5, px: 1.5, py: 0.875, borderTop: "1px solid #F1F3F4", minWidth: 0 }}>
        <TargetDate date={p.target_date} published={published} />
        {p.primary_keyword && (
          <Tooltip describeChild title="Kata kunci utama">
            <Box component="span" sx={{ fontSize: "0.75rem", color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: "0 1 auto" }}>
              “{p.primary_keyword}”
            </Box>
          </Tooltip>
        )}
        <Box sx={{ flex: 1 }} />
        {p.impressions != null && p.impressions > 0 && (
          <Tooltip describeChild title={`${fmtNum(p.impressions)} tayangan di Google${p.avg_position != null ? ` · posisi rata-rata ${fmtPos(p.avg_position)}` : ""}`}>
            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.375, fontSize: "0.75rem", color: "#5F6368", ...num }}>
              <VisibilityRounded sx={{ fontSize: 14, color: color("impressions") }} />
              {fmtNum(p.impressions)}
            </Box>
          </Tooltip>
        )}
        {published && <OpenInNewRounded sx={{ fontSize: 14, color: "#80868B" }} />}
      </Box>
    </Box>
  );
}

// ---------- Artikel: cards ----------

export function PostsGrid({ posts, gscPages, gaPages }: { posts: ContentPost[]; gscPages: GscRow[]; gaPages: { path: string; views: number }[] }) {
  const gscByUrl = new Map(gscPages.map((p) => [p.key.replace(/\/$/, ""), p]));
  const gaByPath = new Map(gaPages.map((p) => [p.path.replace(/\/$/, ""), p]));
  if (!posts.length) return <EmptyCol>Belum ada artikel yang cocok.</EmptyCol>;
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 1.5, p: { xs: 1.5, sm: 2 } }}>
      {posts.map((p, i) => {
        const g = gscByUrl.get(p.url.replace(/\/$/, ""));
        const a = gaByPath.get(new URL(p.url).pathname.replace(/\/$/, ""));
        return (
          <Box key={p.slug} component="a" href={p.url} target="_blank" rel="noopener" sx={{ ...CARD_SX, animation: `oc-rise 320ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(i, 10) * 40}ms both` }}>
            {p.cover_url && <Box component="img" src={p.cover_url} alt="" loading="lazy" sx={{ width: "100%", aspectRatio: "1200 / 630", objectFit: "cover", display: "block", borderBottom: "1px solid #F1F3F4" }} />}
            <Box sx={{ px: 1.5, pt: 1.25, pb: 1.25, display: "flex", flexDirection: "column", gap: 0.75, minWidth: 0, flex: 1 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <Box component="span" sx={{ fontSize: "0.75rem", fontWeight: 500, color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.category}
                </Box>
                <Box sx={{ flex: 1 }} />
                <TargetDate date={p.published_on} published />
              </Box>
              <Typography sx={{ fontSize: "0.9375rem", fontWeight: 500, color: "#1F1F1F", lineHeight: 1.35 }}>{p.title}</Typography>
              <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {p.description}
              </Typography>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", columnGap: 2, rowGap: 0.5, flexWrap: "wrap", px: 1.5, py: 0.875, borderTop: "1px solid #F1F3F4" }}>
              <Stat label="Kunjungan" value={a ? fmtNum(a.views) : "–"} dot={color("sessions")} />
              <Stat label="Klik" value={g ? fmtNum(g.clicks) : "–"} dot={color("clicks")} />
              <Stat label="Tayangan" value={g ? fmtNum(g.impressions) : "–"} dot={color("impressions")} />
              <Stat label="Posisi" value={g ? fmtPos(g.position) : "–"} dot={color("position")} />
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

function Stat({ label, value, dot }: { label: string; value: string; dot: string }) {
  return (
    <Tooltip describeChild title={`${label} · 28 hari terakhir`}>
      <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.625 }}>
        <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: dot }} />
        <Typography sx={{ fontSize: "0.8125rem", color: value === "–" ? "#9AA0A6" : "#1F1F1F", ...num }}>{value}</Typography>
        <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>{label.toLowerCase()}</Typography>
      </Box>
    </Tooltip>
  );
}

// ---------- Pencarian: columns of ranked rows ----------

export function SearchColumns({ opportunities, queries, pages }: { opportunities: GscRow[]; queries: GscRow[]; pages: GscRow[] }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))", xl: "repeat(3, minmax(0, 1fr))" }, gap: 1.5, p: { xs: 1.5, sm: 2 }, alignItems: "start" }}>
      <RankCol dot={color("position")} label="Peluang" rows={opportunities} note="90 hari" help="Sudah muncul di Google tapi ranking 4–40: bahan topik berikutnya" empty="Belum ada peluang." />
      <RankCol dot={color("clicks")} label="Kata kunci teratas" rows={queries} note="28 hari" empty="Belum ada data kata kunci." />
      <RankCol dot={color("impressions")} label="Halaman teratas" rows={pages} note="28 hari" empty="Belum ada data halaman." isPage />
    </Box>
  );
}

function RankCol({ dot, label, rows, note, help, empty, isPage }: { dot: string; label: string; rows: GscRow[]; note: string; help?: string; empty: string; isPage?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 12);
  const max = Math.max(1, ...rows.map((r) => r.impressions));
  return (
    <Box sx={COL_SX}>
      <Tooltip describeChild title={help ?? ""} placement="top-start">
        <Box>
          <ColumnHead dot={dot} label={label} count={rows.length} note={note} />
        </Box>
      </Tooltip>
      <Box sx={{ bgcolor: "#fff", border: "1px solid #E0E3E7", borderRadius: "12px", overflow: "hidden" }}>
        {rows.length === 0 && <EmptyCol>{empty}</EmptyCol>}
        {shown.map((r, i) => (
          <Tooltip describeChild
            key={r.key}
            placement="left"
            title={`${fmtNum(r.clicks)} klik · ${fmtNum(r.impressions)} tayangan · CTR ${r.ctr.toLocaleString("id-ID", { maximumFractionDigits: 1 })}% · posisi ${fmtPos(r.position)}`}
          >
            <Box
              {...(isPage ? { component: "a", href: r.key, target: "_blank", rel: "noopener" } : {})}
              sx={{
                display: "block",
                px: 1.5,
                py: 1,
                borderTop: i ? "1px solid #F1F3F4" : "none",
                color: "inherit",
                textDecoration: "none",
                transition: "background-color 120ms",
                "&:hover": { bgcolor: "#F8FAFD" },
                "&:hover .rank-title": { color: "#0B57D0" },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "baseline", gap: 1, minWidth: 0 }}>
                <Typography className="rank-title" sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", transition: "color 150ms" }}>
                  {isPage ? r.key.replace(/^https?:\/\/(www\.)?ocraft\.id/, "") || "/" : r.key}
                </Typography>
                <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", ...num }}>
                  {fmtNum(r.clicks)} · #{fmtPos(r.position)}
                </Typography>
              </Box>
              {/* impressions as a thin data bar (track + fill), value on hover */}
              <Box sx={{ mt: 0.625, height: 4, borderRadius: 2, bgcolor: "#EEF1F4", overflow: "hidden" }}>
                <Box sx={{ height: "100%", width: `${Math.max(2, (r.impressions / max) * 100)}%`, bgcolor: color("impressions"), borderRadius: 2, transformOrigin: "left", animation: `oc-grow-x 500ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(i, 12) * 25}ms both` }} />
              </Box>
            </Box>
          </Tooltip>
        ))}
      </Box>
      {rows.length > 12 && (
        <Box component="button" type="button" onClick={() => setAll((v) => !v)} sx={{ mt: 0.5, border: "none", bgcolor: "transparent", color: "#5F6368", fontFamily: "inherit", fontSize: "0.8125rem", px: 1, py: 0.75, borderRadius: "8px", cursor: "pointer", "&:hover": { bgcolor: "#EEF1F4", color: "#1F1F1F" } }}>
          {all ? "Tampilkan lebih sedikit" : `Tampilkan semua (${rows.length})`}
        </Box>
      )}
      <Typography sx={{ fontSize: "0.6875rem", color: "#80868B", px: 1, pt: 0.75 }}>Angka: klik · #posisi. Batang: tayangan.</Typography>
    </Box>
  );
}

// ---------- Riwayat bot: plain rows ----------

const RUN_ICON: Record<BotRun["status"], React.ReactNode> = {
  succeeded: <CheckCircleRounded sx={{ fontSize: 20, color: "#188038" }} />,
  failed: <ErrorRounded sx={{ fontSize: 20, color: "#B3261E" }} />,
  running: <SyncRounded sx={{ fontSize: 20, color: "#0B57D0", animation: "spin 1.2s linear infinite", "@keyframes spin": { to: { transform: "rotate(360deg)" } } }} />,
};
const RUN_LABEL: Record<BotRun["status"], string> = { succeeded: "Berhasil", failed: "Gagal", running: "Berjalan" };

export function RunsList({ runs }: { runs: BotRun[] }) {
  return (
    <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, maxWidth: 980 }}>
      <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", pb: 1 }}>
        Bot menulis setiap Selasa &amp; Jumat 09.00 WIB, dan mengirim data Google ke sini setiap hari 06.00 WIB.
      </Typography>
      {!runs.length && <EmptyCol>Bot belum melaporkan run.</EmptyCol>}
      {runs.map((r, i) => (
        <Box
          key={r.id}
          sx={{ display: "flex", alignItems: "center", gap: 1.25, py: 1.1, borderTop: "1px solid #EEF1F4", animation: `oc-rise 320ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(i, 10) * 40}ms both` }}
        >
          <Tooltip describeChild title={RUN_LABEL[r.status]}>
            <Box sx={{ display: "inline-flex" }}>{RUN_ICON[r.status]}</Box>
          </Tooltip>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {r.status === "failed" ? r.error_msg ?? "Gagal" : r.status === "running" ? "Sedang menulis artikel…" : `${r.items_processed ?? 0} artikel terbit`}
            </Typography>
            <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>{r.external_id}</Typography>
          </Box>
          {r.duration_ms != null && <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", ...num }}>{Math.max(1, Math.round(r.duration_ms / 60000))} menit</Typography>}
          <Typography sx={{ width: 120, textAlign: "right", fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtDateTime(r.started_at)}</Typography>
        </Box>
      ))}
    </Box>
  );
}
