// Content & SEO monitoring (docs/CONTENT.md). Shapes of what the blogpost-automation agent pushes.

export type GscTotals = { clicks: number; impressions: number; ctr: number; position: number };
export type GscRow = GscTotals & { key: string };
export type GscDay = GscTotals & { date: string };

export type GscSnapshot = {
  range?: { start: string; end: string };
  totals?: GscTotals;
  previous?: GscTotals;
  daily?: GscDay[];
  queries?: GscRow[];
  pages?: GscRow[];
  opportunities?: GscRow[];
};

export type Ga4Totals = { users: number; sessions: number; views: number; engagementRate: number; avgEngagementSec: number };
export type Ga4Day = { date: string; users: number; sessions: number; views: number };
export type Ga4Page = { path: string; views: number; users: number; avgEngagementSec: number };

export type Ga4Snapshot = {
  range?: { start: string; end: string };
  totals?: Ga4Totals;
  previous?: Ga4Totals;
  daily?: Ga4Day[];
  pages?: Ga4Page[];
  channels?: { channel: string; sessions: number; engagedSessions: number }[];
};

export type ContentSnapshot = { captured_on: string; created_at: string; gsc: GscSnapshot; ga4: Ga4Snapshot };

export type ContentPost = {
  slug: string;
  title: string;
  description: string;
  category: string;
  keywords: string[];
  source_queries: string[];
  url: string;
  cover_url: string | null;
  word_count: number | null;
  published_on: string;
};

export type PlanStatus = "planned" | "writing" | "published" | "skipped";
export type PlanSource = "opportunity" | "query" | "backlog" | "manual";

export type PlanItem = {
  id: string;
  position: number;
  title: string;
  primary_keyword: string;
  category: string;
  source: PlanSource;
  rationale: string;
  impressions: number | null;
  avg_position: number | null;
  target_date: string | null;
  status: PlanStatus;
  updated_at: string;
};

export type BotRun = {
  id: number;
  external_id: string | null;
  status: "running" | "succeeded" | "failed";
  items_processed: number | null;
  duration_ms: number | null;
  error_msg: string | null;
  started_at: string;
  finished_at: string | null;
};

export type BotAgent = { id: number; name: string; last_heartbeat_at: string | null; repo_url: string | null };

export type ContentData = {
  agent: BotAgent | null;
  snapshot: ContentSnapshot | null;
  posts: ContentPost[];
  plan: PlanItem[];
  runs: BotRun[];
};

export const SOURCE_META: Record<PlanSource, { label: string; color: string; bg: string }> = {
  opportunity: { label: "Peluang Google", color: "#0B57D0", bg: "#D3E3FD" },
  query: { label: "Kata kunci", color: "#146C2E", bg: "#C4EED0" },
  backlog: { label: "Backlog", color: "#444746", bg: "#E9EEF6" },
  manual: { label: "Manual", color: "#7D5700", bg: "#FFE8B5" },
};

export const STATUS_META: Record<PlanStatus | BotRun["status"], { label: string; color: string; bg: string }> = {
  planned: { label: "Direncanakan", color: "#444746", bg: "#E9EEF6" },
  writing: { label: "Sedang ditulis", color: "#0B57D0", bg: "#D3E3FD" },
  published: { label: "Terbit", color: "#146C2E", bg: "#C4EED0" },
  skipped: { label: "Dilewati", color: "#5F6368", bg: "#F1F3F4" },
  running: { label: "Berjalan", color: "#0B57D0", bg: "#D3E3FD" },
  succeeded: { label: "Berhasil", color: "#146C2E", bg: "#C4EED0" },
  failed: { label: "Gagal", color: "#B3261E", bg: "#F9DEDC" },
};

const nf = new Intl.NumberFormat("id-ID");
export const fmtNum = (n: number | null | undefined) => (n == null ? "–" : nf.format(Math.round(n)));
export const fmtPct = (n: number | null | undefined) => (n == null ? "–" : `${n.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%`);
export const fmtPos = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("id-ID", { maximumFractionDigits: 1 }));
export const fmtDate = (d: string | null | undefined, withYear = false) =>
  d
    ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "Asia/Jakarta" }).format(
        new Date(d.length === 10 ? `${d}T12:00:00+07:00` : d),
      )
    : "–";
export const fmtDateTime = (d: string | null | undefined) =>
  d
    ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(d))
    : "–";

/** Next scheduled bot run: Tuesday or Friday 09:00 WIB (systemd timer opencraft-blog.timer). */
export function nextRun(from = new Date()): Date {
  for (let i = 0; i < 8; i++) {
    const d = new Date(from.getTime() + i * 864e5);
    const wib = new Date(d.toLocaleString("en-US", { timeZone: "Asia/Jakarta" }));
    const dow = wib.getDay();
    if (dow !== 2 && dow !== 5) continue;
    const ymd = `${wib.getFullYear()}-${String(wib.getMonth() + 1).padStart(2, "0")}-${String(wib.getDate()).padStart(2, "0")}`;
    const at = new Date(`${ymd}T09:00:00+07:00`);
    if (at > from) return at;
  }
  return from;
}
