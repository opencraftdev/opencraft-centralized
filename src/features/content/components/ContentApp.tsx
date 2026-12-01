"use client";

import { useMemo, useState } from "react";
import { motion } from "motion/react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import { LineChart } from "@mui/x-charts/LineChart";
import { EASE_OUT, SPRING } from "@/components/ui/motion";
import {
  SOURCE_META,
  STATUS_META,
  fmtDate,
  fmtDateTime,
  fmtNum,
  fmtPct,
  fmtPos,
  nextRun,
  type ContentData,
  type ContentPost,
  type GscRow,
  type PlanItem,
} from "../types";

// Content & SEO (docs/CONTENT.md), in the style of Finance: one white sheet, plain numbers, no boxes.
// Read-only: everything here is pushed by the blog bot on opencraft-vps.

type View = "overview" | "plan" | "posts" | "search";
const VIEWS: { value: View; label: string }[] = [
  { value: "overview", label: "Ringkasan" },
  { value: "plan", label: "Rencana konten" },
  { value: "posts", label: "Artikel" },
  { value: "search", label: "Pencarian" },
];

const num = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;
const LINE = "1px solid #EEF1F4";
const headSx = { fontSize: "0.75rem", color: "#5F6368", py: 1, borderBottom: LINE } as const;
const SITE = "https://ocraft.id";

export function ContentApp({ data }: { data: ContentData }) {
  const [view, setView] = useState<View>("overview");
  const { snapshot, posts, plan, runs, agent } = data;
  const gsc = snapshot?.gsc ?? {};
  const ga4 = snapshot?.ga4 ?? {};
  const upcoming = plan.filter((p) => p.status === "planned" || p.status === "writing");
  const lastRun = runs[0];

  return (
    <Box sx={{ minHeight: "100%", bgcolor: "#F0F4F9", px: { xs: 1, md: 2 }, pt: 1, pb: { xs: 1, md: 2 } }}>
      <Box sx={{ bgcolor: "#fff", borderRadius: "16px", overflow: "hidden", minHeight: "calc(100dvh - 64px - 24px)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <Box sx={{ display: "flex", alignItems: { xs: "flex-start", sm: "center" }, gap: 2, px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1.5, flexWrap: "wrap" }}>
          <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
            <Typography component="h1" sx={{ fontSize: "1.5rem", color: "#1F1F1F" }}>
              Content
            </Typography>
            <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mt: 0.25 }}>
              Rencana konten blog ocraft.id dan hasilnya di Google Search &amp; Analytics.
            </Typography>
          </Box>
          <Button
            component="a"
            href={`${SITE}/blog/`}
            target="_blank"
            rel="noopener"
            variant="outlined"
            endIcon={<OpenInNewRounded sx={{ fontSize: "18px !important" }} />}
            sx={{ borderRadius: "9999px", flexShrink: 0, borderColor: "#C4C7C5", color: "#0B57D0" }}
          >
            Buka blog
          </Button>
        </Box>

        {/* Summary: plain numbers (Search Console + GA4, last 28 days vs the 28 before) */}
        <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: { xs: 3, sm: 5 }, rowGap: 1.5, px: { xs: 2, sm: 3 }, pt: 1, pb: 2.5 }}>
          <Stat label="Klik Google" value={fmtNum(gsc.totals?.clicks)} delta={delta(gsc.totals?.clicks, gsc.previous?.clicks)} />
          <Stat label="Tayangan" value={fmtNum(gsc.totals?.impressions)} delta={delta(gsc.totals?.impressions, gsc.previous?.impressions)} />
          <Stat label="Posisi rata-rata" value={fmtPos(gsc.totals?.position)} delta={delta(gsc.totals?.position, gsc.previous?.position, true)} />
          <Stat label="Pengunjung" value={fmtNum(ga4.totals?.users)} delta={delta(ga4.totals?.users, ga4.previous?.users)} />
          <Stat label="Artikel terbit" value={fmtNum(posts.length)} />
          <Stat label="Terbit berikutnya" value={fmtDate(nextRun().toISOString())} hint={upcoming[0]?.title} />
        </Box>

        {/* Toolbar */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: { xs: 2, sm: 3 }, py: 1.25, borderTop: "1px solid #E0E3E7", borderBottom: "1px solid #E0E3E7", flexWrap: "wrap" }}>
          <Box role="tablist" sx={{ display: "inline-flex", p: 0.5, bgcolor: "#F0F4F9", borderRadius: "9999px", gap: 0.5, maxWidth: "100%", overflowX: "auto" }}>
            {VIEWS.map((v) => {
              const on = v.value === view;
              return (
                <Box
                  key={v.value}
                  component="button"
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setView(v.value)}
                  sx={{
                    height: 32,
                    px: 1.75,
                    border: "none",
                    borderRadius: "9999px",
                    cursor: "pointer",
                    fontFamily: "inherit",
                    fontSize: "0.8125rem",
                    fontWeight: on ? 600 : 500,
                    bgcolor: "transparent",
                    color: on ? "#0B57D0" : "#444746",
                    position: "relative",
                    whiteSpace: "nowrap",
                    transition: "color 200ms",
                  }}
                >
                  {on && (
                    <motion.span
                      layoutId="content-view-pill"
                      transition={SPRING}
                      style={{ position: "absolute", inset: 0, borderRadius: 9999, background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.12)" }}
                    />
                  )}
                  <Box component="span" sx={{ position: "relative" }}>
                    {v.label}
                  </Box>
                </Box>
              );
            })}
          </Box>
          <Box sx={{ flex: 1 }} />
          <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>
            {snapshot ? `Data Google per ${fmtDate(snapshot.captured_on, true)}` : "Belum ada data dari bot"}
            {lastRun && ` · Bot terakhir jalan ${fmtDateTime(lastRun.started_at)}`}
          </Typography>
        </Box>

        {/* Content */}
        <motion.div key={view} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE_OUT }} style={{ flex: 1, minHeight: 0 }}>
          <Box sx={{ px: { xs: 2, sm: 3 }, py: 1.5, maxWidth: 1080 }}>
            {view === "overview" && <Overview data={data} />}
            {view === "plan" && <Plan plan={plan} />}
            {view === "posts" && <Posts posts={posts} data={data} />}
            {view === "search" && <Search gsc={gsc} />}
          </Box>
        </motion.div>

        {!agent && (
          <Typography sx={{ px: 3, pb: 2, fontSize: "0.75rem", color: "#9AA0A6" }}>Agen blogpost-automation belum terdaftar.</Typography>
        )}
      </Box>
    </Box>
  );
}

/** Relative change in %, or null when there's nothing to compare. `lowerIsBetter` for ranking position. */
function delta(now?: number, before?: number, lowerIsBetter = false): { text: string; good: boolean } | null {
  if (now == null || before == null || before === 0) return null;
  const pct = ((now - before) / before) * 100;
  if (!Number.isFinite(pct) || Math.abs(pct) < 0.5) return { text: "stabil", good: true };
  const up = pct > 0;
  return { text: `${up ? "▲" : "▼"} ${Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 0 })}%`, good: lowerIsBetter ? !up : up };
}

function Stat({ label, value, delta: d, hint }: { label: string; value: string; delta?: { text: string; good: boolean } | null; hint?: string }) {
  return (
    <Box sx={{ minWidth: 0, maxWidth: 220 }}>
      <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368" }}>{label}</Typography>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 0.75 }}>
        <Typography sx={{ fontSize: "1.375rem", color: "#1F1F1F", ...num }}>{value}</Typography>
        {d && <Typography sx={{ fontSize: "0.75rem", fontWeight: 500, color: d.good ? "#146C2E" : "#B3261E", ...num }}>{d.text}</Typography>}
      </Box>
      {hint && (
        <Tooltip title={hint}>
          <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{hint}</Typography>
        </Tooltip>
      )}
    </Box>
  );
}

function Chip({ meta }: { meta: { label: string; color: string; bg: string } }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", height: 22, px: 1, borderRadius: "9999px", fontSize: "0.6875rem", fontWeight: 500, color: meta.color, bgcolor: meta.bg, whiteSpace: "nowrap" }}>
      {meta.label}
    </Box>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Box sx={{ mt: 1.5, mb: 3.5 }}>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, flexWrap: "wrap", mb: 0.5 }}>
        <Typography component="h2" sx={{ fontSize: "1rem", fontWeight: 500, color: "#1F1F1F" }}>
          {title}
        </Typography>
        {note && <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>{note}</Typography>}
      </Box>
      {children}
    </Box>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", py: 1.5, borderBottom: LINE }}>{children}</Typography>;
}

const rowSx = (i: number) =>
  ({
    display: "flex",
    alignItems: "center",
    gap: 2,
    width: "100%",
    py: 1.1,
    borderBottom: LINE,
    color: "inherit",
    textDecoration: "none",
    animation: `oc-rise 320ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(i, 10) * 30}ms both`,
    "& .row-title": { transition: "color 150ms" },
    "&:hover .row-title": { color: "#0B57D0" },
    "&:focus-visible": { outline: "2px solid #0B57D0", outlineOffset: 2, borderRadius: "6px" },
  }) as const;

const chartSx = {
  "& .MuiChartsAxis-line, & .MuiChartsAxis-tick": { stroke: "#E0E3E7 !important" },
  "& .MuiChartsAxis-tickLabel": { fill: "#5F6368 !important", fontSize: "11px !important" },
  "& .MuiChartsGrid-line": { stroke: "#EEF1F4" },
  "& .MuiChartsLegend-label": { fontSize: "0.75rem !important", color: "#444746" },
};
const shortDate = (d: string) => new Date(`${d}T12:00:00+07:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });

// ---------- Ringkasan ----------
function Overview({ data }: { data: ContentData }) {
  const gsc = data.snapshot?.gsc ?? {};
  const ga4 = data.snapshot?.ga4 ?? {};
  const gscDaily = gsc.daily ?? [];
  const gaDaily = ga4.daily ?? [];

  return (
    <Box>
      <Section title="Performa di Google Search" note="Klik dan tayangan per hari, 90 hari terakhir · Search Console">
        {gscDaily.length ? (
          <Box sx={chartSx}>
            <LineChart
              height={260}
              margin={{ left: 8, right: 8, top: 16, bottom: 8 }}
              grid={{ horizontal: true }}
              xAxis={[{ scaleType: "point", data: gscDaily.map((d) => shortDate(d.date)), tickInterval: (_v, i) => i % Math.ceil(gscDaily.length / 8) === 0 }]}
              yAxis={[
                { id: "clicks", width: 36 },
                { id: "impr", position: "right", width: 44 },
              ]}
              series={[
                { data: gscDaily.map((d) => d.clicks), label: "Klik", yAxisId: "clicks", color: "#1A73E8", showMark: false, curve: "monotoneX" },
                { data: gscDaily.map((d) => d.impressions), label: "Tayangan", yAxisId: "impr", color: "#8E63CE", showMark: false, curve: "monotoneX" },
              ]}
            />
          </Box>
        ) : (
          <Empty>Belum ada data Search Console.</Empty>
        )}
      </Section>

      <Section title="Pengunjung website" note="Per hari, 28 hari terakhir · Google Analytics">
        {gaDaily.length ? (
          <Box sx={chartSx}>
            <LineChart
              height={220}
              margin={{ left: 8, right: 8, top: 16, bottom: 8 }}
              grid={{ horizontal: true }}
              xAxis={[{ scaleType: "point", data: gaDaily.map((d) => shortDate(d.date)), tickInterval: (_v, i) => i % Math.ceil(gaDaily.length / 7) === 0 }]}
              yAxis={[{ width: 36 }]}
              series={[
                { data: gaDaily.map((d) => d.users), label: "Pengunjung", color: "#1A73E8", showMark: false, area: true, curve: "monotoneX" },
                { data: gaDaily.map((d) => d.views), label: "Tampilan halaman", color: "#34A853", showMark: false, curve: "monotoneX" },
              ]}
              sx={{ "& .MuiAreaElement-root": { fillOpacity: 0.08 } }}
            />
          </Box>
        ) : (
          <Empty>Google Analytics belum mengirim data. Tag GA4 baru terpasang 1 Des 2026, data muncul setelah ada pengunjung.</Empty>
        )}
      </Section>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 5 }}>
        <Section title="Akan terbit" note="Dari rencana bot">
          {data.plan.filter((p) => p.status === "planned" || p.status === "writing").slice(0, 4).map((p, i) => (
            <Box key={p.id} sx={rowSx(i)}>
              <Typography sx={{ width: 64, flexShrink: 0, fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtDate(p.target_date)}</Typography>
              <Typography className="row-title" sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {p.title}
              </Typography>
            </Box>
          ))}
          {!data.plan.length && <Empty>Belum ada rencana.</Empty>}
        </Section>

        <Section title="Riwayat bot" note="Setiap Selasa & Jumat 09.00 WIB">
          {data.runs.slice(0, 4).map((r, i) => (
            <Box key={r.id} sx={rowSx(i)}>
              <Typography sx={{ width: 110, flexShrink: 0, fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtDateTime(r.started_at)}</Typography>
              <Tooltip title={r.error_msg ?? ""}>
                <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.error_msg ?? (r.status === "succeeded" ? `${r.items_processed ?? 0} artikel terbit` : "—")}
                </Typography>
              </Tooltip>
              <Chip meta={STATUS_META[r.status]} />
            </Box>
          ))}
          {!data.runs.length && <Empty>Bot belum melaporkan run.</Empty>}
        </Section>
      </Box>
    </Box>
  );
}

// ---------- Rencana konten ----------
function Plan({ plan }: { plan: PlanItem[] }) {
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Box sx={{ minWidth: 640 }}>
        <Box sx={{ display: "flex", gap: 2, ...headSx }}>
          <Box sx={{ width: 64, flexShrink: 0 }}>Target</Box>
          <Box sx={{ flex: 1 }}>Topik</Box>
          <Box sx={{ width: 120, flexShrink: 0 }}>Sumber</Box>
          <Box sx={{ width: 96, flexShrink: 0, textAlign: "right" }}>Tayangan</Box>
          <Box sx={{ width: 110, flexShrink: 0, textAlign: "right" }}>Status</Box>
        </Box>
        {!plan.length && <Empty>Bot belum mengirim rencana konten.</Empty>}
        {plan.map((p, i) => (
          <Box key={p.id} sx={rowSx(i)}>
            <Typography sx={{ width: 64, flexShrink: 0, fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtDate(p.target_date)}</Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Tooltip title={p.rationale} placement="bottom-start">
                <Typography className="row-title" sx={{ fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.title}
                </Typography>
              </Tooltip>
              <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {[p.primary_keyword && `“${p.primary_keyword}”`, p.category].filter(Boolean).join(" · ")}
              </Typography>
            </Box>
            <Box sx={{ width: 120, flexShrink: 0 }}>
              <Chip meta={SOURCE_META[p.source]} />
            </Box>
            <Tooltip title={p.avg_position != null ? `Posisi rata-rata ${fmtPos(p.avg_position)}` : ""}>
              <Typography sx={{ width: 96, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", color: p.impressions ? "#1F1F1F" : "#9AA0A6", ...num }}>{fmtNum(p.impressions)}</Typography>
            </Tooltip>
            <Box sx={{ width: 110, flexShrink: 0, display: "flex", justifyContent: "flex-end" }}>
              <Chip meta={STATUS_META[p.status]} />
            </Box>
          </Box>
        ))}
        <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", py: 1.25 }}>
          Bot memperbarui rencana ini setiap kali menulis. Arahkan kursor ke topik untuk melihat alasannya.
        </Typography>
      </Box>
    </Box>
  );
}

// ---------- Artikel ----------
function Posts({ posts, data }: { posts: ContentPost[]; data: ContentData }) {
  const gscByUrl = useMemo(() => new Map((data.snapshot?.gsc.pages ?? []).map((p) => [p.key.replace(/\/$/, ""), p])), [data.snapshot]);
  const gaByPath = useMemo(() => new Map((data.snapshot?.ga4.pages ?? []).map((p) => [p.path.replace(/\/$/, ""), p])), [data.snapshot]);

  return (
    <Box sx={{ overflowX: "auto" }}>
      <Box sx={{ minWidth: 640 }}>
        <Box sx={{ display: "flex", gap: 2, ...headSx }}>
          <Box sx={{ width: 64, flexShrink: 0 }}>Terbit</Box>
          <Box sx={{ flex: 1 }}>Artikel</Box>
          <Box sx={{ width: 80, flexShrink: 0, textAlign: "right" }}>Dilihat</Box>
          <Box sx={{ width: 80, flexShrink: 0, textAlign: "right" }}>Klik</Box>
          <Box sx={{ width: 90, flexShrink: 0, textAlign: "right" }}>Tayangan</Box>
        </Box>
        {!posts.length && <Empty>Belum ada artikel yang terbit.</Empty>}
        {posts.map((p, i) => {
          const g = gscByUrl.get(p.url.replace(/\/$/, ""));
          const a = gaByPath.get(new URL(p.url).pathname.replace(/\/$/, ""));
          return (
            <Box key={p.slug} component="a" href={p.url} target="_blank" rel="noopener" sx={rowSx(i)}>
              <Typography sx={{ width: 64, flexShrink: 0, fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtDate(p.published_on)}</Typography>
              {p.cover_url && (
                <Box component="img" src={p.cover_url} alt="" loading="lazy" sx={{ width: 64, height: 34, objectFit: "cover", borderRadius: "6px", flexShrink: 0, display: { xs: "none", sm: "block" }, border: LINE }} />
              )}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography className="row-title" sx={{ fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.title}
                </Typography>
                <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {[p.category, p.word_count ? `${fmtNum(p.word_count)} kata` : null, p.keywords.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
                </Typography>
              </Box>
              <Typography sx={{ width: 80, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", ...num, color: a ? "#1F1F1F" : "#9AA0A6" }}>{fmtNum(a?.views ?? null)}</Typography>
              <Typography sx={{ width: 80, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", ...num, color: g ? "#1F1F1F" : "#9AA0A6" }}>{fmtNum(g?.clicks ?? null)}</Typography>
              <Typography sx={{ width: 90, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", ...num, color: g ? "#1F1F1F" : "#9AA0A6" }}>{fmtNum(g?.impressions ?? null)}</Typography>
            </Box>
          );
        })}
        <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", py: 1.25 }}>
          Dilihat dari Google Analytics, klik &amp; tayangan dari Search Console (28 hari). Artikel baru butuh beberapa hari sampai muncul di Google.
        </Typography>
      </Box>
    </Box>
  );
}

// ---------- Pencarian ----------
function Search({ gsc }: { gsc: NonNullable<ContentData["snapshot"]>["gsc"] }) {
  return (
    <Box>
      <Section title="Peluang" note="Kata kunci yang sudah memunculkan ocraft.id tapi rankingnya masih di bawah, bahan topik berikutnya">
        <QueryTable rows={gsc.opportunities ?? []} empty="Belum ada peluang. Datanya akan bertambah seiring artikel terindeks." />
      </Section>
      <Section title="Kata kunci teratas" note="28 hari terakhir">
        <QueryTable rows={(gsc.queries ?? []).slice(0, 25)} empty="Belum ada data kata kunci." />
      </Section>
      <Section title="Halaman teratas" note="28 hari terakhir">
        <QueryTable rows={(gsc.pages ?? []).slice(0, 15)} empty="Belum ada data halaman." isPage />
      </Section>
    </Box>
  );
}

function QueryTable({ rows, empty, isPage }: { rows: GscRow[]; empty: string; isPage?: boolean }) {
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Box sx={{ minWidth: 560 }}>
        <Box sx={{ display: "flex", gap: 2, ...headSx }}>
          <Box sx={{ flex: 1 }}>{isPage ? "Halaman" : "Kata kunci"}</Box>
          <Box sx={{ width: 64, flexShrink: 0, textAlign: "right" }}>Klik</Box>
          <Box sx={{ width: 84, flexShrink: 0, textAlign: "right" }}>Tayangan</Box>
          <Box sx={{ width: 64, flexShrink: 0, textAlign: "right" }}>CTR</Box>
          <Box sx={{ width: 64, flexShrink: 0, textAlign: "right" }}>Posisi</Box>
        </Box>
        {!rows.length && <Empty>{empty}</Empty>}
        {rows.map((r, i) => (
          <Box key={r.key} sx={rowSx(i)}>
            <Typography className="row-title" sx={{ flex: 1, minWidth: 0, fontSize: "0.875rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {isPage ? r.key.replace(/^https?:\/\/(www\.)?ocraft\.id/, "") || "/" : r.key}
            </Typography>
            <Typography sx={{ width: 64, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", color: "#1F1F1F", ...num }}>{fmtNum(r.clicks)}</Typography>
            <Typography sx={{ width: 84, flexShrink: 0, textAlign: "right", fontSize: "0.875rem", color: "#1F1F1F", ...num }}>{fmtNum(r.impressions)}</Typography>
            <Typography sx={{ width: 64, flexShrink: 0, textAlign: "right", fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtPct(r.ctr)}</Typography>
            <Typography sx={{ width: 64, flexShrink: 0, textAlign: "right", fontSize: "0.8125rem", color: "#5F6368", ...num }}>{fmtPos(r.position)}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}
