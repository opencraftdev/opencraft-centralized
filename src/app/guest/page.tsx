import Link from "next/link";
import { redirect } from "next/navigation";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { createClient } from "@/lib/supabase/server";
import { StatusPill, DueText } from "@/features/tasks/components/bits";
import type { TaskStatus } from "@/features/tasks/types";

export const dynamic = "force-dynamic";

type Row = { id: string; title: string; status: TaskStatus; due_date: string | null };

// /guest — the tasks shared with this account. One task: straight to it.
export default async function GuestHome() {
  const supabase = await createClient();
  const { data: member } = await supabase.rpc("is_allowed_user");
  if (member === true) redirect("/tasks");
  const { data } = await supabase.rpc("guest_tasks");
  const rows = (data ?? []) as Row[];
  if (rows.length === 1) redirect(`/guest/${rows[0].id}`);

  return (
    <Box sx={{ bgcolor: "#fff", borderRadius: "24px", p: { xs: 2.5, sm: 3.5 }, mt: 1 }}>
      <Typography component="h1" sx={{ fontSize: "1.375rem", fontWeight: 400, mb: 0.5 }}>
        Task kamu
      </Typography>
      {rows.length === 0 ? (
        <Typography sx={{ fontSize: "0.875rem", color: "#5F6368" }}>
          Belum ada task yang dibagikan ke akun ini. Minta admin OpenCraft mengundang email kamu ke task-nya.
        </Typography>
      ) : (
        <>
          <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", mb: 2 }}>Task yang dibagikan ke kamu.</Typography>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
            {rows.map((t) => (
              <Box
                key={t.id}
                component={Link}
                href={`/guest/${t.id}`}
                sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 1.5, borderRadius: "16px", bgcolor: "#F4F6F9", color: "#1F1F1F", textDecoration: "none", "&:hover": { bgcolor: "#EAEFF5" } }}
              >
                <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.9375rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</Typography>
                <DueText due={t.due_date} done={t.status === "done"} />
                <StatusPill status={t.status} />
              </Box>
            ))}
          </Box>
        </>
      )}
    </Box>
  );
}
