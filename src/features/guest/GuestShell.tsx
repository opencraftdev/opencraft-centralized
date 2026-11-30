"use client";

import { useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import LogoutRounded from "@mui/icons-material/LogoutRounded";
import { createClient } from "@/lib/supabase/client";

// The frame of the guest pages (docs/TASKS.md → "Tamu task"): no sidebar, no search, no app menus —
// just the brand, who is signed in, and a way out.
export function GuestShell({ email, children }: { email: string; children: React.ReactNode }) {
  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    setLeaving(true);
    await createClient().auth.signOut();
    window.location.href = "/login";
  };
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#F0F4F9" }}>
      <Box component="header" sx={{ display: "flex", alignItems: "center", gap: 1.25, px: { xs: 2, sm: 3 }, height: 60 }}>
        <Box component={Link} href="/guest" sx={{ display: "flex", alignItems: "center", gap: 1, textDecoration: "none", color: "#1F1F1F" }}>
          <Box component="img" src="/logo.svg" alt="" sx={{ width: 28, display: "block" }} />
          <Typography sx={{ fontSize: "1.0625rem", fontWeight: 500 }}>
            <Box component="span" sx={{ color: "#0B57D0" }}>Open</Box>Craft
          </Typography>
        </Box>
        <Box component="span" sx={{ fontSize: "0.6875rem", fontWeight: 600, color: "#5F6368", bgcolor: "#E3E8EF", borderRadius: "9999px", px: 1, py: 0.25 }}>Tamu</Box>
        <Box sx={{ flex: 1 }} />
        <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", display: { xs: "none", sm: "block" } }}>{email}</Typography>
        <Button size="small" onClick={() => void signOut()} disabled={leaving} startIcon={<LogoutRounded sx={{ fontSize: "16px !important" }} />} sx={{ borderRadius: "9999px", color: "#444746", fontSize: "0.75rem", px: 1.25 }}>
          Keluar
        </Button>
      </Box>
      <Box component="main" sx={{ maxWidth: 1240, mx: "auto", px: { xs: 1.5, sm: 3 }, pb: 6 }}>
        {children}
      </Box>
    </Box>
  );
}
