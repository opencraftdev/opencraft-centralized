"use client";

import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import CloseRounded from "@mui/icons-material/CloseRounded";
import LinkRounded from "@mui/icons-material/LinkRounded";
import PersonRemoveRounded from "@mui/icons-material/PersonRemoveRounded";
import { createClient } from "@/lib/supabase/client";
import { ConfirmDialog } from "@/features/drive/components/DriveDialogs";
import { toastError, toastSuccess } from "@/components/ui/Toast";
import { formatRelative } from "@/features/drive/format";

// "Undang tamu" (docs/TASKS.md → "Tamu task"): an admin gives someone outside the team access to this one
// task. The database enforces it: only admins can add/remove (task_guests policies), and a guest only reaches
// the task through the guest_* functions.

type Guest = { email: string; invited_by: string | null; created_at: string };

let adminPromise: Promise<boolean> | null = null;
/** Is the signed-in user an admin? Asked once per page load. */
export function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    adminPromise ??= Promise.resolve(createClient().rpc("is_app_admin")).then(
      ({ data, error }) => !error && data === true,
      () => false,
    );
    let alive = true;
    void adminPromise.then((v) => alive && setAdmin(v));
    return () => {
      alive = false;
    };
  }, []);
  return admin;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function GuestsDialog({ open, taskId, taskTitle, link, onClose, onChanged }: { open: boolean; taskId: string; taskTitle: string; link: string; onClose: () => void; onChanged?: () => void }) {
  const [guests, setGuests] = useState<Guest[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [toRemove, setToRemove] = useState<Guest | null>(null);

  const load = async () => {
    const { data, error } = await createClient().from("task_guests").select("email, invited_by, created_at").eq("task_id", taskId).order("created_at");
    if (error) {
      setGuests([]);
      toastError(/task_guests/.test(error.message) ? "Jalankan SQL 037 dulu di Supabase." : error.message);
      return;
    }
    setGuests((data ?? []) as Guest[]);
  };

  useEffect(() => {
    if (!open) return;
    setEmail("");
    setGuests(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId]);

  const value = email.trim().toLowerCase();
  const valid = EMAIL_RE.test(value);

  const invite = async () => {
    if (!valid || busy) return;
    if (guests?.some((g) => g.email === value)) {
      toastError("Email ini sudah diundang.");
      return;
    }
    setBusy(true);
    const { error } = await createClient().from("task_guests").insert({ task_id: taskId, email: value });
    setBusy(false);
    if (error) {
      toastError(/row-level security|permission/i.test(error.message) ? "Hanya admin yang bisa mengundang tamu." : error.message);
      return;
    }
    setEmail("");
    toastSuccess(`${value} bisa membuka task ini`);
    await load();
    onChanged?.();
  };

  const remove = async (g: Guest) => {
    const { error } = await createClient().from("task_guests").delete().eq("task_id", taskId).eq("email", g.email);
    if (error) {
      toastError(error.message);
      return;
    }
    setToRemove(null);
    toastSuccess("Akses tamu dicabut");
    await load();
    onChanged?.();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toastSuccess("Link task disalin");
    } catch {
      toastError("Tidak bisa menyalin. Salin manual: " + link);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: "24px", p: 0.5 } } }}>
        <Box sx={{ px: 2.5, pt: 2.25, pb: 2.5 }}>
          <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: "1.125rem" }}>Undang tamu</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", mt: 0.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{taskTitle}</Typography>
            </Box>
            <IconButton size="small" onClick={onClose} sx={{ mt: -0.5, mr: -0.75 }}>
              <CloseRounded sx={{ fontSize: 20 }} />
            </IconButton>
          </Box>

          <Typography sx={{ fontSize: "0.75rem", color: "#444746", mt: 1.5, mb: 1.25, lineHeight: 1.5 }}>
            Tamu masuk dengan akun Google-nya dan hanya bisa melihat task ini: brief, checklist, file, dan ikut Diskusi. Menu dan data lain tidak bisa dibuka.
          </Typography>

          <Box sx={{ display: "flex", gap: 0.75 }}>
            <InputBase
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void invite();
              }}
              placeholder="email.google@gmail.com"
              inputProps={{ inputMode: "email", autoCapitalize: "none", spellCheck: false }}
              sx={{ flex: 1, border: "1px solid #DADCE0", borderRadius: "9999px", px: 1.5, height: 36, fontSize: "0.8125rem", "&.Mui-focused": { borderColor: "#0B57D0" } }}
            />
            <Button variant="contained" disableElevation onClick={() => void invite()} disabled={!valid || busy} sx={{ borderRadius: "9999px", height: 36, px: 2, fontSize: "0.8125rem", textTransform: "none", minWidth: 0 }}>
              {busy ? <CircularProgress size={16} color="inherit" /> : "Undang"}
            </Button>
          </Box>

          <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: "#444746", mt: 2.25, mb: 0.75 }}>Tamu di task ini</Typography>
          {guests === null ? (
            <CircularProgress size={18} />
          ) : guests.length === 0 ? (
            <Typography sx={{ fontSize: "0.75rem", color: "#80868B" }}>Belum ada tamu.</Typography>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
              {guests.map((g) => (
                <Box key={g.email} sx={{ display: "flex", alignItems: "center", gap: 1, bgcolor: "#F4F6F9", borderRadius: "12px", pl: 1.25, pr: 0.5, py: 0.5 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.8125rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.email}</Typography>
                    <Typography sx={{ fontSize: "0.6875rem", color: "#80868B" }}>
                      Diundang {formatRelative(g.created_at)}
                      {g.invited_by ? ` oleh ${g.invited_by.split("@")[0]}` : ""}
                    </Typography>
                  </Box>
                  <Tooltip title="Cabut akses">
                    <IconButton size="small" onClick={() => setToRemove(g)} sx={{ color: "#5F6368" }}>
                      <PersonRemoveRounded sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              ))}
            </Box>
          )}

          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 2.25, pt: 1.75, borderTop: "1px solid #EEF0F3" }}>
            <Typography sx={{ flex: 1, fontSize: "0.75rem", color: "#5F6368" }}>Kirim link task ini ke tamu.</Typography>
            <Button size="small" startIcon={<LinkRounded sx={{ fontSize: "16px !important" }} />} onClick={() => void copy()} sx={{ borderRadius: "9999px", textTransform: "none", fontSize: "0.75rem", px: 1.25 }}>
              Salin link
            </Button>
          </Box>
        </Box>
      </Dialog>
      <ConfirmDialog
        open={!!toRemove}
        title="Cabut akses tamu?"
        body={
          <>
            <b>{toRemove?.email}</b> tidak bisa membuka task ini lagi. Pesannya di Diskusi tetap ada.
          </>
        }
        confirmLabel="Cabut akses"
        onClose={() => setToRemove(null)}
        onConfirm={async () => {
          if (toRemove) await remove(toRemove);
        }}
      />
    </>
  );
}
