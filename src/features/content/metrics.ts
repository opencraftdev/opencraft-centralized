// The metric tabs on /content: one metric at a time, one y-axis (docs/CONTENT.md).
// Totals are computed from the daily series for the selected range, so the numbers and the chart always agree.
import type { Ga4Snapshot, GscSnapshot } from "./types";

export type MetricKey = "clicks" | "impressions" | "position" | "sessions";
export type RangeDays = 7 | 28 | 90;
export const RANGES: RangeDays[] = [7, 28, 90];

// Validated with the dataviz palette checker (light surface): lightness, chroma, CVD and normal-vision separation all pass.
export const METRICS: { key: MetricKey; label: string; source: string; color: string; soft: string; lowerIsBetter?: boolean; help: string }[] = [
  { key: "clicks", label: "Klik", source: "Search Console", color: "#1A73E8", soft: "#E8F0FE", help: "Berapa kali orang mengklik ocraft.id dari hasil Google." },
  { key: "impressions", label: "Tayangan", source: "Search Console", color: "#B0279C", soft: "#F9E8F6", help: "Berapa kali ocraft.id muncul di hasil pencarian Google." },
  { key: "position", label: "Posisi", source: "Search Console", color: "#E8710A", soft: "#FEEFE3", lowerIsBetter: true, help: "Rata-rata ranking ocraft.id di Google. Makin kecil makin bagus." },
  { key: "sessions", label: "Kunjungan", source: "Google Analytics", color: "#00897B", soft: "#E0F2EF", help: "Jumlah kunjungan (sesi) ke website, dari semua sumber." },
];

export type Point = { date: string; value: number | null };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, n: number) => iso(new Date(new Date(`${date}T00:00:00Z`).getTime() + n * 864e5));

/** Fill every day between start and end (missing days in Search Console mean "no impressions"). */
function fillDays<T extends { date: string }>(rows: T[], end: string, days: number, empty: (date: string) => T): T[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const out: T[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(end, -i);
    out.push(byDate.get(d) ?? empty(d));
  }
  return out;
}

export type Series = { points: Point[]; total: number | null; previous: number | null; hasData: boolean; end: string | null };

/** The selected metric over `days`, plus the same total for the `days` before (null when not enough history). */
export function series(metric: MetricKey, days: RangeDays, gsc: GscSnapshot, ga4: Ga4Snapshot): Series {
  if (metric === "sessions") {
    const raw = ga4.daily ?? [];
    // The window always ends at the snapshot's "yesterday", so days without tracking show as 0, not a shifted range.
    const end = ga4.range?.end ?? (raw.length ? raw[raw.length - 1].date : null);
    if (!end || !raw.length) return { points: [], total: null, previous: null, hasData: false, end: null };
    const all = fillDays(raw, end, days * 2, (date) => ({ date, users: 0, sessions: 0, views: 0 }));
    const firstData = raw[0].date;
    const cur = all.slice(days);
    const prev = all.slice(0, days);
    return {
      points: cur.map((d) => ({ date: d.date, value: d.sessions })),
      total: cur.reduce((s, d) => s + d.sessions, 0),
      previous: prev[0].date >= firstData ? prev.reduce((s, d) => s + d.sessions, 0) : null,
      hasData: raw.some((d) => d.sessions > 0),
      end,
    };
  }

  const raw = gsc.daily ?? [];
  const end = gsc.range?.end ?? (raw.length ? raw[raw.length - 1].date : null);
  if (!end) return { points: [], total: null, previous: null, hasData: false, end: null };
  const all = fillDays(raw, end, days * 2, (date) => ({ date, clicks: 0, impressions: 0, ctr: 0, position: 0 }));
  const covered = raw.length ? raw[0].date <= all[0].date : false; // history reaches back far enough to compare
  const cur = all.slice(days);
  const prev = all.slice(0, days);
  const agg = (rows: typeof all) => {
    if (metric === "position") {
      const impr = rows.reduce((s, d) => s + d.impressions, 0);
      return impr ? rows.reduce((s, d) => s + d.position * d.impressions, 0) / impr : null;
    }
    return rows.reduce((s, d) => s + d[metric], 0);
  };
  return {
    points: cur.map((d) => ({ date: d.date, value: metric === "position" ? (d.impressions ? d.position : null) : d[metric] })),
    total: agg(cur),
    previous: covered ? agg(prev) : null,
    hasData: raw.length > 0,
    end,
  };
}

/** Change vs the previous period. `good` flips for ranking position (lower is better). */
export function change(now: number | null, before: number | null, lowerIsBetter = false): { text: string; good: boolean; flat: boolean } | null {
  if (now == null || before == null || before === 0) return null;
  const pct = ((now - before) / before) * 100;
  if (!Number.isFinite(pct)) return null;
  if (Math.abs(pct) < 0.5) return { text: "stabil", good: true, flat: true };
  const up = pct > 0;
  return { text: `${Math.abs(pct).toLocaleString("id-ID", { maximumFractionDigits: 0 })}%`, good: lowerIsBetter ? !up : up, flat: false };
}

export const fmtMetric = (metric: MetricKey, v: number | null) =>
  v == null
    ? "–"
    : metric === "position"
      ? v.toLocaleString("id-ID", { maximumFractionDigits: 1, minimumFractionDigits: 1 })
      : Math.round(v).toLocaleString("id-ID");
