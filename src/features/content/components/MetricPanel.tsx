"use client";

import { useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import { Area, AreaChart, Brush, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { SPRING } from "@/components/ui/motion";
import type { Ga4Snapshot, GscSnapshot } from "../types";
import { METRICS, RANGES, change, fmtMetric, series, type MetricKey, type Point, type RangeDays } from "../metrics";

// Header of /content, in the style of the Task Management deadline tabs (FocusPanel): metric tabs as plain text
// with a duotone icon and a value pill, coloured underline when active. The active metric is charted below,
// one metric and one y-axis at a time, with a crosshair tooltip and (90 days) a brush to zoom.

const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "long", year: "numeric" });

function MetricIcon({ kind, color }: { kind: MetricKey; color: string }) {
  const b = { fill: color, opacity: 0.35 };
  const a = { fill: color };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      {kind === "clicks" && (
        <>
          <circle cx="10" cy="10" r="8" style={b} />
          <path d="M10.3 9.2a.9.9 0 0 1 1.2-.95l9.2 3.5a.9.9 0 0 1 .03 1.68l-3.6 1.5 3.3 3.3a1.1 1.1 0 0 1-1.56 1.56l-3.3-3.3-1.5 3.6a.9.9 0 0 1-1.68-.03z" style={a} />
        </>
      )}
      {kind === "impressions" && (
        <>
          <path d="M12 4.5c5.2 0 8.9 4.4 10 6.5-1.1 2.1-4.8 6.5-10 6.5S3.1 13.1 2 11c1.1-2.1 4.8-6.5 10-6.5z" style={b} />
          <circle cx="12" cy="11" r="3.6" style={a} />
        </>
      )}
      {kind === "position" && (
        <>
          <rect x="2.5" y="11" width="5.5" height="10.5" rx="1.6" style={b} />
          <rect x="16" y="14" width="5.5" height="7.5" rx="1.6" style={b} />
          <rect x="9.25" y="5" width="5.5" height="16.5" rx="1.6" style={a} />
          <path d="M12 1.2l.9 1.8 2 .3-1.45 1.4.34 2-1.79-.94-1.79.94.34-2L9.1 3.3l2-.3z" style={a} />
        </>
      )}
      {kind === "sessions" && (
        <>
          <circle cx="8" cy="7.5" r="4" style={b} />
          <path d="M1.5 19.5c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" style={b} />
          <circle cx="16" cy="8.5" r="3.4" style={a} />
          <path d="M11.4 19.8c.2-3.1 2.2-5.4 4.6-5.4 3 0 5.6 2.2 5.6 5.4a.9.9 0 0 1-.9.9H12.3a.9.9 0 0 1-.9-.9z" style={a} />
        </>
      )}
    </svg>
  );
}

export function MetricPanel({ gsc, ga4 }: { gsc: GscSnapshot; ga4: Ga4Snapshot }) {
  const [metric, setMetric] = useState<MetricKey>("clicks");
  const [days, setDays] = useState<RangeDays>(28);
  const all = useMemo(() => Object.fromEntries(METRICS.map((m) => [m.key, series(m.key, days, gsc, ga4)])) as Record<MetricKey, ReturnType<typeof series>>, [days, gsc, ga4]);
  const meta = METRICS.find((m) => m.key === metric)!;
  const s = all[metric];
  const delta = change(s.total, s.previous, meta.lowerIsBetter);

  return (
    <Box sx={{ px: { xs: 2, sm: 3 }, pt: 1.5, pb: 2 }}>
      {/* Metric tabs + range, one row */}
      <Box sx={{ display: "flex", alignItems: "flex-end", flexWrap: "wrap", columnGap: 2, rowGap: 1, borderBottom: "1px solid #EEF1F4" }}>
        <Box role="tablist" aria-label="Metrik" sx={{ display: "flex", flexWrap: "wrap", columnGap: { xs: 2, sm: 3 }, rowGap: 0.5, flex: 1, minWidth: 0 }}>
          {METRICS.map((m) => {
            const on = m.key === metric;
            const v = all[m.key];
            return (
              <Tooltip describeChild key={m.key} title={`${m.help} · ${m.source}`} enterDelay={500}>
                <Box
                  component="button"
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setMetric(m.key)}
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 0.875,
                    border: "none",
                    bgcolor: "transparent",
                    px: 0.25,
                    pt: 0.5,
                    pb: 1.1,
                    mb: "-1px",
                    borderBottom: "2px solid",
                    borderColor: on ? m.color : "transparent",
                    cursor: "pointer",
                    fontFamily: "inherit",
                    fontSize: "0.875rem",
                    fontWeight: on ? 500 : 400,
                    whiteSpace: "nowrap",
                    color: on ? "#1F1F1F" : "#444746",
                    transition: "color 200ms, border-color 200ms",
                    "&:hover": { color: "#1F1F1F" },
                    "&:focus-visible": { outline: "2px solid #0B57D0", outlineOffset: 2, borderRadius: "4px" },
                  }}
                >
                  <MetricIcon kind={m.key} color={m.color} />
                  {m.label}
                  <Box
                    component="span"
                    sx={{
                      minWidth: 22,
                      height: 20,
                      px: 0.875,
                      borderRadius: "9999px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "0.7188rem",
                      fontWeight: 500,
                      fontVariantNumeric: "tabular-nums",
                      bgcolor: on ? m.soft : "#F1F3F4",
                      color: on ? "#1F1F1F" : "#5F6368",
                      transition: "background-color 200ms",
                    }}
                  >
                    {v.hasData ? fmtMetric(m.key, v.total) : "–"}
                  </Box>
                </Box>
              </Tooltip>
            );
          })}
        </Box>

        <Box role="radiogroup" aria-label="Rentang waktu" sx={{ display: "inline-flex", p: 0.5, mb: 1, bgcolor: "#F0F4F9", borderRadius: "9999px", gap: 0.25 }}>
          {RANGES.map((r) => {
            const on = r === days;
            return (
              <Box
                key={r}
                component="button"
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setDays(r)}
                sx={{ position: "relative", height: 28, px: 1.5, border: "none", borderRadius: "9999px", bgcolor: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: "0.75rem", fontWeight: on ? 600 : 500, color: on ? "#0B57D0" : "#444746", whiteSpace: "nowrap" }}
              >
                {on && <motion.span layoutId="content-range-pill" transition={SPRING} style={{ position: "absolute", inset: 0, borderRadius: 9999, background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.12)" }} />}
                <Box component="span" sx={{ position: "relative" }}>
                  {r} hari
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* Headline number for the active metric */}
      <Box sx={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 1.25, rowGap: 0.25, pt: 2 }}>
        <Typography sx={{ fontSize: "2rem", lineHeight: 1.1, color: "#1F1F1F", fontVariantNumeric: "tabular-nums" }}>{s.hasData ? fmtMetric(metric, s.total) : "–"}</Typography>
        {delta && (
          <Box
            component="span"
            sx={{ display: "inline-flex", alignItems: "center", gap: 0.25, height: 22, px: 0.875, borderRadius: "9999px", fontSize: "0.75rem", fontWeight: 500, bgcolor: delta.flat ? "#F1F3F4" : delta.good ? "#E6F4EA" : "#FCE8E6", color: delta.flat ? "#5F6368" : delta.good ? "#137333" : "#B3261E" }}
          >
            {!delta.flat && (
              <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ transform: (meta.lowerIsBetter ? !delta.good : delta.good) ? "none" : "rotate(180deg)" }}>
                <path d="M12 4l8 9h-5v7H9v-7H4z" fill="currentColor" />
              </svg>
            )}
            {delta.text}
          </Box>
        )}
        <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368" }}>
          {meta.label} · {days} hari terakhir{s.end ? ` s.d. ${shortDate(s.end)}` : ""}
          {delta ? ` · dibanding ${days} hari sebelumnya` : ""}
        </Typography>
      </Box>

      <MetricChart key={`${metric}-${days}`} points={s.points} metric={metric} color={meta.color} label={meta.label} hasData={s.hasData} source={meta.source} showBrush={days === 90} />
    </Box>
  );
}

function MetricChart({ points, metric, color, label, hasData, source, showBrush }: { points: Point[]; metric: MetricKey; color: string; label: string; hasData: boolean; source: string; showBrush: boolean }) {
  const gid = useId().replace(/:/g, "");
  if (!hasData) {
    return (
      <Box sx={{ height: 220, mt: 1.5, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "12px", bgcolor: "#F8FAFD", border: "1px dashed #DADCE0" }}>
        <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", textAlign: "center", px: 3 }}>
          {source === "Google Analytics" ? "Google Analytics belum mengirim data. Tag GA4 baru terpasang 1 Des 2026, grafik terisi setelah ada pengunjung." : `Belum ada data ${source}.`}
        </Typography>
      </Box>
    );
  }

  const isPos = metric === "position";
  // Ranking starts at 1 (top of the chart): explicit whole-number ticks 1, step, 2·step… so the axis never shows 0.
  const posTicks = (() => {
    if (!isPos) return undefined;
    const max = Math.max(2, ...points.map((p) => p.value ?? 0));
    const step = [1, 2, 5, 10, 20, 50].find((s) => max / s <= 5) ?? 100;
    const ticks = [1];
    for (let t = step; t < max + step; t += step) if (t > 1) ticks.push(t);
    return ticks;
  })();
  const common = {
    data: points,
    margin: { top: 12, right: 8, bottom: 0, left: 0 },
  };
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="#EEF1F4" />
      <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={{ stroke: "#E0E3E7" }} tick={{ fontSize: 11, fill: "#5F6368" }} minTickGap={28} tickMargin={8} />
      <YAxis
        reversed={isPos}
        width={44}
        tickLine={false}
        axisLine={false}
        tick={{ fontSize: 11, fill: "#5F6368" }}
        allowDecimals={false}
        domain={isPos ? [1, posTicks![posTicks!.length - 1]] : [0, "auto"]}
        ticks={posTicks}
        interval={0}
        tickFormatter={(v: number) => (isPos ? `#${v}` : fmtMetric(metric, v))}
      />
      <ChartTooltip
        cursor={{ stroke: "#9AA0A6", strokeWidth: 1, strokeDasharray: "3 3" }}
        content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0].payload as Point;
          return (
            <Box sx={{ bgcolor: "#fff", border: "1px solid #E0E3E7", borderRadius: "10px", boxShadow: "0 4px 16px rgba(60,64,67,.16)", px: 1.5, py: 1, minWidth: 150 }}>
              <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>{longDate(p.date)}</Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5 }}>
                <Box sx={{ width: 14, height: 2, borderRadius: 1, bgcolor: color }} />
                <Typography sx={{ fontSize: "1rem", fontWeight: 600, color: "#1F1F1F", fontVariantNumeric: "tabular-nums" }}>{p.value == null ? "Tidak muncul" : fmtMetric(metric, p.value)}</Typography>
                <Typography sx={{ fontSize: "0.75rem", color: "#5F6368" }}>{label}</Typography>
              </Box>
            </Box>
          );
        }}
      />
      {showBrush && <Brush dataKey="date" height={26} stroke="#A8C7FA" fill="#F8FAFD" travellerWidth={8} tickFormatter={shortDate} />}
    </>
  );
  const dot = { r: 5, fill: color, stroke: "#fff", strokeWidth: 2 };

  return (
    <Box sx={{ height: showBrush ? 286 : 250, mt: 1.5, "& .recharts-brush-texts text": { fontSize: 11, fill: "#5F6368" }, "& .recharts-surface:focus, & .recharts-wrapper:focus": { outline: "none" } }}>
      <ResponsiveContainer width="100%" height="100%">
        {isPos ? (
          <LineChart {...common}>
            {axes}
            <Line type="linear" dataKey="value" stroke={color} strokeWidth={2} dot={false} activeDot={dot} connectNulls={false} animationDuration={600} />
          </LineChart>
        ) : (
          <AreaChart {...common}>
            <defs>
              <linearGradient id={`g-${gid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.22} />
                <stop offset="100%" stopColor={color} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            {axes}
            <Area type="linear" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#g-${gid})`} activeDot={dot} animationDuration={600} />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </Box>
  );
}
