"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import { createClient } from "@/lib/supabase/client";
import { toastError, toastSuccess } from "@/components/ui/Toast";
import { EASE_OUT, SPRING } from "@/components/ui/motion";
import { ConfirmDialog } from "@/features/drive/components/DriveDialogs";

// Connect (docs/CONNECT.md): hook your own Claude up to OpenCraft through our MCP server.
// Same look as Task Management / Finance: one white sheet, plain rows, a pill switch.

type App = "claude" | "code";
const APPS: { value: App; label: string }[] = [
  { value: "claude", label: "Claude.ai & Desktop" },
  { value: "code", label: "Claude Code" },
];

interface Connection {
  id: string;
  client_name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
interface Activity {
  id: string;
  tool: string;
  summary: string;
  ok: boolean;
  error: string | null;
  created_at: string;
}

const LINE = "1px solid #EEF1F4";
const EXAMPLES: { area: string; prompts: string[] }[] = [
  { area: "Task Management", prompts: ["Task aku minggu ini apa aja?", "Buat task \"Revisi deck klien\" buat Bagas, deadline Jumat", "Tandai task desain PCB jadi Done"] },
  { area: "Finance", prompts: ["Catat pengeluaran bensin 50rb, aku yang bayar", "(kirim foto struk) catat ini ya", "Rekap keuangan bulan ini"] },
  { area: "Document", prompts: ["Cari file MoU terbaru", "Ringkas isi dokumen SPH PT X", "Simpan catatan meeting ini ke Document"] },
];

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export function ConnectApp() {
  const [url, setUrl] = useState("");
  const [app, setApp] = useState<App>("claude");
  const [conns, setConns] = useState<Connection[] | null>(null);
  const [acts, setActs] = useState<Activity[]>([]);
  const [revoking, setRevoking] = useState<Connection | null>(null);

  useEffect(() => setUrl(`${window.location.origin}/api/mcp`), []);

  const load = useCallback(async () => {
    const sb = createClient();
    const [c, a] = await Promise.all([
      sb.from("mcp_connections").select("id, client_name, created_at, last_used_at, revoked_at").is("revoked_at", null).order("created_at", { ascending: false }),
      sb.from("mcp_activity").select("id, tool, summary, ok, error, created_at").order("created_at", { ascending: false }).limit(15),
    ]);
    if (c.error) toastError(c.error.message);
    setConns((c.data as Connection[] | null) ?? []);
    setActs((a.data as Activity[] | null) ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const revoke = async () => {
    if (!revoking) return;
    const res = await fetch(`/api/connect/connections/${revoking.id}`, { method: "DELETE" });
    if (!res.ok) {
      toastError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Gagal memutus koneksi");
      return;
    }
    toastSuccess(`${revoking.client_name} diputus`);
    setRevoking(null);
    load();
  };

  const command = `claude mcp add --transport http opencraft ${url}`;

  return (
    <Box sx={{ minHeight: "100%", bgcolor: "#F0F4F9", px: { xs: 1, md: 2 }, pt: 1, pb: { xs: 1, md: 2 } }}>
      <Box sx={{ bgcolor: "#fff", borderRadius: "16px", overflow: "hidden", minHeight: "calc(100dvh - 64px - 24px)", display: "flex", flexDirection: "column" }}>
        {/* Header */}
        <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 2 }}>
          <Typography component="h1" sx={{ fontSize: "1.5rem", color: "#1F1F1F" }}>
            Connect
          </Typography>
          <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mt: 0.25, maxWidth: 640 }}>
            Hubungkan Claude milikmu ke OpenCraft. Setelah terhubung, Claude bisa mengurus task, mencatat keuangan, dan membaca dokumen atas nama kamu.
          </Typography>
        </Box>

        {/* Server URL */}
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2.5 }}>
          <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", mb: 0.75 }}>URL server MCP</Typography>
          <CopyField value={url} label="Salin URL" />
        </Box>

        {/* Toolbar: which app */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: { xs: 2, sm: 3 }, py: 1.25, borderTop: "1px solid #E0E3E7", borderBottom: "1px solid #E0E3E7", flexWrap: "wrap" }}>
          <Box role="tablist" sx={{ display: "inline-flex", p: 0.5, bgcolor: "#F0F4F9", borderRadius: "9999px", gap: 0.5 }}>
            {APPS.map((v) => {
              const on = v.value === app;
              return (
                <Box
                  key={v.value}
                  component="button"
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setApp(v.value)}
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
                    transition: "color 200ms",
                  }}
                >
                  {on && (
                    <motion.span
                      layoutId="connect-app-pill"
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
        </Box>

        <Box sx={{ px: { xs: 2, sm: 3 }, py: 2, maxWidth: 980 }}>
          {/* Steps */}
          <motion.div key={app} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
            {app === "claude" ? (
              <Steps
                items={[
                  <>Buka <b>claude.ai</b> atau aplikasi Claude Desktop → <b>Settings</b> → <b>Connectors</b>.</>,
                  <>Klik <b>Add custom connector</b>. Nama: <b>OpenCraft</b>, URL: tempel URL di atas, lalu <b>Add</b>.</>,
                  <>Klik <b>Connect</b>, masuk dengan Google seperti biasa, lalu tekan <b>Izinkan</b>.</>,
                  <>Selesai. Di chat baru, nyalakan OpenCraft di menu tools (ikon slider). Connector juga otomatis muncul di Claude mobile.</>,
                ]}
                note="Pakai paket Team / Enterprise? Owner organisasi menambahkan connector-nya sekali di Admin settings → Connectors, lalu tiap orang cukup klik Connect."
              />
            ) : (
              <Steps
                items={[
                  <>
                    Jalankan di terminal:
                    <Box sx={{ mt: 1 }}>
                      <CopyField value={command} label="Salin perintah" />
                    </Box>
                  </>,
                  <>Buka Claude Code, ketik <b>/mcp</b>, pilih <b>opencraft</b> → <b>Authenticate</b>.</>,
                  <>Browser terbuka: masuk dengan Google, lalu tekan <b>Izinkan</b>.</>,
                ]}
                note="Tambahkan --scope user supaya OpenCraft tersedia di semua folder."
              />
            )}
          </motion.div>

          {/* What it can do */}
          <SectionTitle>Coba minta</SectionTitle>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" }, columnGap: 4, rowGap: 2 }}>
            {EXAMPLES.map((g) => (
              <Box key={g.area}>
                <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", mb: 0.75 }}>{g.area}</Typography>
                {g.prompts.map((p) => (
                  <Typography key={p} sx={{ fontSize: "0.875rem", color: "#1F1F1F", py: 0.75, borderBottom: LINE }}>
                    “{p}”
                  </Typography>
                ))}
              </Box>
            ))}
          </Box>

          {/* Connections */}
          <SectionTitle>Koneksi kamu</SectionTitle>
          {conns === null ? (
            <Box sx={{ py: 3, display: "flex", justifyContent: "center" }}>
              <CircularProgress size={22} />
            </Box>
          ) : conns.length === 0 ? (
            <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", py: 1.5 }}>Belum ada. Ikuti langkah di atas untuk menghubungkan Claude.</Typography>
          ) : (
            <Box component="table" sx={{ width: "100%", borderCollapse: "collapse" }}>
              <Box component="thead">
                <Box component="tr">
                  {["Aplikasi", "Terhubung", "Terakhir dipakai", ""].map((h, i) => (
                    <Box key={i} component="th" sx={{ ...headSx, textAlign: "left", display: i === 1 ? { xs: "none", sm: "table-cell" } : undefined }}>
                      {h}
                    </Box>
                  ))}
                </Box>
              </Box>
              <Box component="tbody">
                {conns.map((c) => (
                  <Box key={c.id} component="tr">
                    <Box component="td" sx={{ ...cellSx, color: "#1F1F1F" }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: "#81C995", flexShrink: 0 }} />
                        {c.client_name}
                      </Box>
                    </Box>
                    <Box component="td" sx={{ ...cellSx, display: { xs: "none", sm: "table-cell" } }}>
                      {fmt(c.created_at)}
                    </Box>
                    <Box component="td" sx={cellSx}>
                      {c.last_used_at ? fmt(c.last_used_at) : "Belum"}
                    </Box>
                    <Box component="td" sx={{ ...cellSx, textAlign: "right", width: 1 }}>
                      <Button size="small" color="error" onClick={() => setRevoking(c)} sx={{ borderRadius: "9999px", whiteSpace: "nowrap" }}>
                        Putuskan
                      </Button>
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>
          )}

          {/* Activity */}
          {acts.length > 0 && (
            <>
              <SectionTitle>Aktivitas terakhir</SectionTitle>
              {acts.map((a) => (
                <Box key={a.id} sx={{ display: "flex", gap: 2, py: 1, borderBottom: LINE, alignItems: "baseline" }}>
                  <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", width: { xs: 96, sm: 150 }, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{fmt(a.created_at)}</Typography>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.875rem", color: "#1F1F1F" }}>{a.summary || a.tool}</Typography>
                    {!a.ok && <Typography sx={{ fontSize: "0.8125rem", color: "#B3261E" }}>{a.error}</Typography>}
                  </Box>
                </Box>
              ))}
            </>
          )}
        </Box>
      </Box>

      <ConfirmDialog
        open={!!revoking}
        title="Putuskan koneksi?"
        body={`${revoking?.client_name ?? ""} tidak bisa lagi mengakses OpenCraft. Kamu bisa menghubungkannya lagi kapan saja.`}
        confirmLabel="Putuskan"
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
      />
    </Box>
  );
}

const headSx = { fontSize: "0.75rem", color: "#5F6368", fontWeight: 400, py: 1, borderBottom: LINE } as const;
const cellSx = { fontSize: "0.875rem", color: "#444746", py: 1.25, pr: 2, borderBottom: LINE } as const;

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Typography sx={{ fontSize: "1rem", color: "#1F1F1F", fontWeight: 500, mt: 4, mb: 1 }}>{children}</Typography>;
}

function Steps({ items, note }: { items: React.ReactNode[]; note?: string }) {
  return (
    <Box>
      {items.map((it, i) => (
        <Box key={i} sx={{ display: "flex", gap: 1.75, py: 1.25, borderBottom: LINE }}>
          <Box sx={{ width: 24, height: 24, borderRadius: "50%", bgcolor: "#D3E3FD", color: "#0B57D0", fontSize: "0.75rem", fontWeight: 600, display: "grid", placeItems: "center", flexShrink: 0 }}>
            {i + 1}
          </Box>
          <Box sx={{ fontSize: "0.875rem", color: "#1F1F1F", lineHeight: 1.7, minWidth: 0, flex: 1 }}>{it}</Box>
        </Box>
      ))}
      {note && <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368", mt: 1.25 }}>{note}</Typography>}
    </Box>
  );
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      toastError("Tidak bisa menyalin. Salin manual ya.");
    }
  };
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, height: 40, pl: 2, pr: 0.5, bgcolor: "#F0F4F9", borderRadius: "9999px", maxWidth: 640 }}>
      <Box
        component="code"
        sx={{ flex: 1, minWidth: 0, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.8125rem", color: "#1F1F1F", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {value || "…"}
      </Box>
      <Tooltip title={done ? "Tersalin" : label}>
        <IconButton size="small" onClick={copy} aria-label={label} sx={{ color: done ? "#188038" : "#444746" }}>
          {done ? <CheckRounded fontSize="small" /> : <ContentCopyRounded fontSize="small" />}
        </IconButton>
      </Tooltip>
    </Box>
  );
}
