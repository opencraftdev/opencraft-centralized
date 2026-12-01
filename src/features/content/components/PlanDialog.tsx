"use client";

import { useEffect, useMemo } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import CloseRounded from "@mui/icons-material/CloseRounded";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import CircleRounded from "@mui/icons-material/CircleRounded";
import EventRounded from "@mui/icons-material/EventRounded";
import CategoryRounded from "@mui/icons-material/CategoryRounded";
import ExploreRounded from "@mui/icons-material/ExploreRounded";
import KeyRounded from "@mui/icons-material/KeyRounded";
import InsightsRounded from "@mui/icons-material/InsightsRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import { SoftTransition } from "@/components/ui/SoftTransition";
import { METRICS } from "../metrics";
import { fmtDate, fmtNum, fmtPos, type ContentPost, type GscRow, type PlanItem } from "../types";
import { PLAN_COLS, SOURCE } from "./ContentViews";

// Detail of one planned (or published) blog topic, in the shape of the Task dialog (TaskDialog): title, property
// rows with pills on the left, a soft panel on the right. Read-only: the blog bot owns the plan (docs/SEO.md).

const SEQ_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SEQ_SX = {
  "& .oc-seq > *": { animation: `oc-seq-in 420ms ${SEQ_EASE} both` },
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`& .oc-seq > *:nth-of-type(${i + 1})`, { animationDelay: `${40 + i * 35}ms` }])),
  "& .oc-seq-panel": { animation: `oc-seq-in 460ms ${SEQ_EASE} 110ms both` },
} as const;

const STOP = new Set(["cara", "untuk", "dan", "yang", "di", "ke", "dari", "dengan", "tanpa", "apa", "saja", "bisnis", "kecil", "umkm"]);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
const color = (k: (typeof METRICS)[number]["key"]) => METRICS.find((m) => m.key === k)!.color;

function daysUntil(date: string) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
  return Math.round((new Date(`${date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 864e5);
}
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export function PlanDialog({
  item,
  plan,
  posts,
  searchRows,
  pageRows,
  onOpen,
  onClose,
}: {
  item: PlanItem | null;
  plan: PlanItem[];
  posts: ContentPost[];
  /** Search Console rows (opportunities + top queries), to find what people already search around this topic. */
  searchRows: GscRow[];
  /** Search Console pages (28 days), for a published article's own numbers. */
  pageRows: GscRow[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const mobile = useMediaQuery("(max-width:700px)");
  const idx = item ? plan.findIndex((p) => p.id === item.id) : -1;
  const prev = idx > 0 ? plan[idx - 1] : null;
  const next = idx >= 0 && idx < plan.length - 1 ? plan[idx + 1] : null;

  // ← / → step through the plan, like flipping cards.
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowLeft" && prev) onOpen(prev.id);
      if (e.key === "ArrowRight" && next) onOpen(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, prev, next, onOpen]);

  const post = item?.status === "published" ? posts.find((p) => `post-${p.slug}` === item.id) : undefined;
  const slug = post?.slug ?? item?.id ?? "";
  const page = post ? pageRows.find((r) => r.key.replace(/\/$/, "") === post.url.replace(/\/$/, "")) : undefined;

  const related = useMemo(() => {
    if (!item) return [];
    const ws = words(`${item.primary_keyword} ${item.title}`);
    const seen = new Set<string>();
    return searchRows
      .filter((r) => {
        if (seen.has(r.key)) return false;
        seen.add(r.key);
        return ws.some((w) => r.key.toLowerCase().includes(w));
      })
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, 8);
  }, [item, searchRows]);

  const relatedPosts = useMemo(() => {
    if (!item) return [];
    const ws = new Set(words(`${item.primary_keyword} ${item.title}`));
    return posts
      .filter((p) => `post-${p.slug}` !== item.id)
      .map((p) => ({ p, score: (p.category === item.category ? 2 : 0) + words(`${p.title} ${p.keywords.join(" ")}`).filter((w) => ws.has(w)).length }))
      .filter((x) => x.score >= 2) // same category, or at least two shared keywords
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.p);
  }, [item, posts]);

  const upcoming = plan.filter((p) => p.status === "planned" || p.status === "writing");

  return (
    <Dialog
      open={item != null}
      onClose={onClose}
      fullScreen={mobile}
      maxWidth="md"
      fullWidth
      slots={{ transition: SoftTransition }}
      slotProps={{ paper: { sx: { borderRadius: mobile ? 0 : "20px", height: mobile ? "100%" : "min(700px, 92vh)", display: "flex", flexDirection: "column", ...SEQ_SX } } }}
    >
      {item && (
        <>
          {/* Top bar */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, px: 2, pt: 1.5, pb: 0.5, flexShrink: 0 }}>
            <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", pl: 1 }}>{item.status === "published" ? "Artikel terbit" : "Detail rencana"}</Typography>
            {idx >= 0 && (
              <Typography sx={{ fontSize: "0.8125rem", color: "#9AA0A6", fontVariantNumeric: "tabular-nums" }}>
                · {idx + 1} dari {plan.length}
              </Typography>
            )}
            <Box sx={{ flex: 1 }} />
            <Tooltip describeChild title="Sebelumnya (←)">
              <span>
                <IconButton size="small" disabled={!prev} onClick={() => prev && onOpen(prev.id)} aria-label="Rencana sebelumnya">
                  <ChevronLeftRounded />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip describeChild title="Berikutnya (→)">
              <span>
                <IconButton size="small" disabled={!next} onClick={() => next && onOpen(next.id)} aria-label="Rencana berikutnya">
                  <ChevronRightRounded />
                </IconButton>
              </span>
            </Tooltip>
            <IconButton onClick={onClose} aria-label="Tutup">
              <CloseRounded />
            </IconButton>
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1.4fr) minmax(280px, 1fr)" }, overflowY: { xs: "auto", md: "hidden" } }}>
            {/* ── Left: title, properties, why, related searches ── */}
            <Box sx={{ overflowY: { md: "auto" }, minHeight: 0 }}>
              <Box key={item.id} className="oc-seq" sx={{ px: 3, pt: 0.5, pb: 3 }}>
                <Typography component="h2" sx={{ fontSize: "1.375rem", fontWeight: 500, color: "#1F1F1F", lineHeight: 1.3, mb: 1.5 }}>
                  {item.title}
                </Typography>

                <Box sx={{ display: "flex", flexDirection: "column", mb: 2.5 }}>
                  <PropRow icon={<CircleRounded />} label="Status">
                    <StatusPill status={item.status} />
                  </PropRow>
                  <PropRow icon={<EventRounded />} label={item.status === "published" ? "Terbit" : "Target terbit"}>
                    {item.target_date ? (
                      <Pill>
                        {longDate(item.target_date)}
                        {item.status !== "published" && <Box component="span" sx={{ color: "#5F6368", fontWeight: 400 }}>· 09.00 WIB · {dueText(item.target_date)}</Box>}
                      </Pill>
                    ) : (
                      <Muted>Belum dijadwalkan</Muted>
                    )}
                  </PropRow>
                  <PropRow icon={<CategoryRounded />} label="Kategori">
                    {item.category ? <Pill>{item.category}</Pill> : <Muted>Tanpa kategori</Muted>}
                  </PropRow>
                  <PropRow icon={<ExploreRounded />} label="Sumber topik">
                    <Tooltip describeChild title={SOURCE[item.source].help}>
                      <Box component="span" sx={{ ...pill, color: SOURCE[item.source].color, display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                        {SOURCE[item.source].icon}
                        {SOURCE[item.source].label}
                      </Box>
                    </Tooltip>
                  </PropRow>
                  <PropRow icon={<KeyRounded />} label="Kata kunci">
                    {item.primary_keyword ? <Pill>“{item.primary_keyword}”</Pill> : <Muted>–</Muted>}
                  </PropRow>
                  <PropRow icon={<InsightsRounded />} label="Data Google">
                    {post ? (
                      page ? (
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                          <Num dot={color("clicks")} value={fmtNum(page.clicks)} label="klik" />
                          <Num dot={color("impressions")} value={fmtNum(page.impressions)} label="tayangan" />
                          <Num dot={color("position")} value={`#${fmtPos(page.position)}`} label="posisi" />
                        </Box>
                      ) : (
                        <Muted>Belum muncul di Google. Artikel baru butuh beberapa hari sampai minggu untuk terindeks.</Muted>
                      )
                    ) : item.impressions ? (
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                        <Num dot={color("impressions")} value={fmtNum(item.impressions)} label="tayangan" />
                        {item.avg_position != null && <Num dot={color("position")} value={`#${fmtPos(item.avg_position)}`} label="posisi rata-rata" />}
                      </Box>
                    ) : (
                      <Muted>Belum ada data, topik dari backlog layanan</Muted>
                    )}
                  </PropRow>
                </Box>

                <SectionLabel>{item.status === "published" ? "Ringkasan" : "Kenapa topik ini"}</SectionLabel>
                <Typography sx={{ fontSize: "0.9375rem", color: "#1F1F1F", lineHeight: 1.6, mb: 3, whiteSpace: "pre-wrap" }}>
                  {post?.description || item.rationale || "Bot belum menuliskan alasannya."}
                </Typography>

                <SectionLabel>Pencarian terkait di Google</SectionLabel>
                {related.length === 0 ? (
                  <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", mb: 3 }}>
                    {post
                      ? "Belum ada kata kunci mirip yang memunculkan ocraft.id. Akan terisi setelah artikel ini terindeks Google."
                      : "Belum ada kata kunci mirip yang memunculkan ocraft.id. Artikel ini akan membuka kata kunci baru."}
                  </Typography>
                ) : (
                  <Box sx={{ border: "1px solid #E0E3E7", borderRadius: "12px", overflow: "hidden", mb: 3 }}>
                    {related.map((r, i) => (
                      <Box key={r.key} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 1.5, py: 1, borderTop: i ? "1px solid #F1F3F4" : "none" }}>
                        <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.8125rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.key}</Typography>
                        <Num dot={color("impressions")} value={fmtNum(r.impressions)} label="tayangan" />
                        <Num dot={color("position")} value={`#${fmtPos(r.position)}`} />
                      </Box>
                    ))}
                  </Box>
                )}

                {relatedPosts.length > 0 && (
                  <>
                    <SectionLabel>Artikel terkait yang sudah terbit</SectionLabel>
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                      {relatedPosts.map((p) => (
                        <Box key={p.slug} component="a" href={p.url} target="_blank" rel="noopener" sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.75, color: "#0B57D0", fontSize: "0.875rem", textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
                          <OpenInNewRounded sx={{ fontSize: 16 }} />
                          {p.title}
                        </Box>
                      ))}
                    </Box>
                  </>
                )}
              </Box>
            </Box>

            {/* ── Right: how it will look on Google + where it sits in the schedule ── */}
            <Box className="oc-seq-panel" sx={{ bgcolor: "#F8FAFD", borderLeft: { md: "1px solid #EEF1F4" }, borderTop: { xs: "1px solid #EEF1F4", md: "none" }, overflowY: { md: "auto" }, minHeight: 0, px: 2.25, py: 2 }}>
              <SectionLabel>{post ? "Di hasil Google" : "Perkiraan tampilan di Google"}</SectionLabel>
              <Box sx={{ bgcolor: "#fff", border: "1px solid #E0E3E7", borderRadius: "12px", p: 1.75, mb: 2.5 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.75 }}>
                  <Box component="img" src="https://ocraft.id/assets/favicon.svg" alt="" sx={{ width: 26, height: 26, borderRadius: "50%", border: "1px solid #E0E3E7", p: "3px", bgcolor: "#fff" }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.8125rem", color: "#1F1F1F", lineHeight: 1.2 }}>OpenCraft</Typography>
                    <Typography sx={{ fontSize: "0.75rem", color: "#4D5156", lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>https://ocraft.id › blog › {slug}</Typography>
                  </Box>
                </Box>
                <Typography sx={{ fontSize: "1.125rem", color: "#1A0DAB", lineHeight: 1.3, mb: 0.5, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                  {item.title} | OpenCraft
                </Typography>
                <Typography sx={{ fontSize: "0.8125rem", color: post ? "#4D5156" : "#9AA0A6", lineHeight: 1.5, fontStyle: post ? "normal" : "italic" }}>
                  {post ? post.description : "Deskripsi ditulis bot saat artikel dibuat (120–155 karakter, memuat kata kunci utama)."}
                </Typography>
              </Box>

              {post && (
                <Button component="a" href={post.url} target="_blank" rel="noopener" variant="contained" disableElevation fullWidth startIcon={<OpenInNewRounded />} sx={{ borderRadius: "9999px", mb: 2.5 }}>
                  Buka artikel
                </Button>
              )}

              <SectionLabel>Jadwal terbit</SectionLabel>
              {upcoming.length === 0 && <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368" }}>Tidak ada rencana berikutnya.</Typography>}
              <Box sx={{ display: "flex", flexDirection: "column" }}>
                {upcoming.map((p) => {
                  const on = p.id === item.id;
                  return (
                    <Box
                      key={p.id}
                      component="button"
                      type="button"
                      onClick={() => onOpen(p.id)}
                      aria-current={on || undefined}
                      sx={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 1.25,
                        textAlign: "left",
                        fontFamily: "inherit",
                        border: "none",
                        borderLeft: "2px solid",
                        borderColor: on ? "#0B57D0" : "#E0E3E7",
                        bgcolor: on ? "#E8F0FE" : "transparent",
                        borderRadius: "0 8px 8px 0",
                        px: 1.25,
                        py: 0.875,
                        cursor: "pointer",
                        transition: "background-color 150ms",
                        "&:hover": { bgcolor: on ? "#E8F0FE" : "#EEF1F4" },
                        "&:focus-visible": { outline: "2px solid #0B57D0", outlineOffset: 1 },
                      }}
                    >
                      <Typography sx={{ width: 52, flexShrink: 0, fontSize: "0.75rem", fontWeight: 500, color: on ? "#0B57D0" : "#5F6368", fontVariantNumeric: "tabular-nums", pt: "1px" }}>{fmtDate(p.target_date)}</Typography>
                      <Typography sx={{ fontSize: "0.8125rem", color: on ? "#0B57D0" : "#1F1F1F", fontWeight: on ? 500 : 400, lineHeight: 1.4 }}>{p.title}</Typography>
                    </Box>
                  );
                })}
              </Box>
              <Typography sx={{ fontSize: "0.75rem", color: "#80868B", mt: 2, lineHeight: 1.5 }}>
                Rencana disusun otomatis oleh bot dari data Google dan bisa berubah setiap kali bot menulis (Selasa &amp; Jumat).
              </Typography>
            </Box>
          </Box>
        </>
      )}
    </Dialog>
  );
}

function dueText(date: string) {
  const d = daysUntil(date);
  return d < 0 ? `lewat ${-d} hari` : d === 0 ? "hari ini" : d === 1 ? "besok" : `${d} hari lagi`;
}

function PropRow({ icon, label, children }: { icon: React.ReactElement<{ sx?: object }>; label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "130px minmax(0, 1fr)", alignItems: "center", minHeight: 40 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, color: "#5F6368", fontSize: "0.8125rem", "& svg": { fontSize: 18, color: "#80868B" } }}>
        {icon}
        {label}
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap", minWidth: 0 }}>{children}</Box>
    </Box>
  );
}

const pill = { px: 1.25, py: "4px", borderRadius: "9999px", border: "1px solid #E0E3E7", bgcolor: "#fff", fontSize: "0.8125rem", fontWeight: 500, lineHeight: "20px", color: "#1F1F1F", maxWidth: "100%" } as const;

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <Box component="span" sx={{ ...pill, display: "inline-flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
      {children}
    </Box>
  );
}

function StatusPill({ status }: { status: PlanItem["status"] }) {
  const col = PLAN_COLS.find((c) => c.value === status);
  const meta = col ?? { label: "Dilewati", dot: "#DADCE0" };
  const tone: Record<string, { bg: string; color: string }> = {
    planned: { bg: "#F1F3F4", color: "#5F6368" },
    writing: { bg: "#FEF7E0", color: "#8A5A00" },
    published: { bg: "#E6F4EA", color: "#146C2E" },
    skipped: { bg: "#F1F3F4", color: "#80868B" },
  };
  return (
    <Box component="span" sx={{ ...pill, border: "1px solid transparent", bgcolor: tone[status].bg, color: tone[status].color, display: "inline-flex", alignItems: "center", gap: 0.75 }}>
      <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: meta.dot }} />
      {meta.label}
    </Box>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "0.8125rem", color: "#80868B" }}>{children}</Typography>;
}

function Num({ dot, value, label }: { dot: string; value: string; label?: string }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.625, fontSize: "0.8125rem", whiteSpace: "nowrap" }}>
      <Box component="span" sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: dot }} />
      <Box component="span" sx={{ color: "#1F1F1F", fontVariantNumeric: "tabular-nums" }}>{value}</Box>
      {label && <Box component="span" sx={{ color: "#5F6368", fontSize: "0.75rem" }}>{label}</Box>}
    </Box>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#5F6368", mb: 1 }}>{children}</Typography>;
}
