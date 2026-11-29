import Image from "next/image";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getClient } from "@/lib/mcp/oauth";
import { decide } from "./actions";

export const dynamic = "force-dynamic";

// GET /oauth/authorize — consent screen of the Connect OAuth server (docs/CONNECT.md). Needs the dashboard login
// (the middleware sends people to /login?next=… and back).

type SP = Record<string, string | undefined>;

const CAN = [
  ["Task Management", "melihat, membuat, dan mengubah task, serta menulis komentar"],
  ["Finance", "membaca dan mencatat pemasukan & pengeluaran"],
  ["Document", "mencari, membaca, dan menyimpan file"],
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <Card sx={{ width: "100%", maxWidth: 440 }}>
      <CardContent sx={{ p: { xs: 3, sm: 4 } }}>{children}</CardContent>
    </Card>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <Shell>
      <Typography sx={{ fontSize: "1.375rem", mb: 1 }}>Tidak bisa menghubungkan</Typography>
      <Typography sx={{ fontSize: "0.875rem", color: "#444746" }}>{text}</Typography>
      <Button href="/connect" variant="text" sx={{ mt: 2, borderRadius: "9999px", ml: -1 }}>
        Buka halaman Connect
      </Button>
    </Shell>
  );
}

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const client = await getClient(createAdminClient(), sp.client_id);
  if (!client) return <Problem text="Aplikasi ini belum terdaftar. Hapus connector-nya di Claude lalu tambahkan lagi." />;
  if (!sp.redirect_uri || !client.redirect_uris.includes(sp.redirect_uri))
    return <Problem text="Alamat kembali (redirect_uri) tidak cocok dengan pendaftaran aplikasi." />;

  // Protocol errors go back to the client.
  const back = (error: string, desc: string) => {
    const u = new URL(sp.redirect_uri!);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", desc);
    if (sp.state) u.searchParams.set("state", sp.state);
    redirect(u.toString());
  };
  if (sp.response_type !== "code") back("unsupported_response_type", "response_type must be code");
  if (!sp.code_challenge || (sp.code_challenge_method ?? "plain") !== "S256") back("invalid_request", "PKCE S256 is required");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: member } = await supabase.from("task_members").select("name").eq("email", (user.email ?? "").toLowerCase()).maybeSingle();

  const h = await headers();
  const issuer = `${h.get("x-forwarded-proto")?.split(",")[0] ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const hidden = { client_id: client.id, redirect_uri: sp.redirect_uri, state: sp.state ?? "", code_challenge: sp.code_challenge!, issuer };

  return (
    <Shell>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1.5, mb: 3 }}>
        <Image src="/logo.svg" alt="OpenCraft" width={44} height={37} />
        <Box sx={{ display: "flex", gap: 0.5 }}>
          {[0, 1, 2].map((i) => (
            <Box key={i} sx={{ width: 5, height: 5, borderRadius: "50%", bgcolor: "#C4C7C5" }} />
          ))}
        </Box>
        <Box sx={{ width: 40, height: 40, borderRadius: "12px", bgcolor: "#F0F4F9", display: "grid", placeItems: "center", fontWeight: 600, color: "#0B57D0" }}>
          {client.name.trim().charAt(0).toUpperCase() || "C"}
        </Box>
      </Box>

      <Typography component="h1" sx={{ fontSize: "1.375rem", textAlign: "center", color: "#1F1F1F" }}>
        Hubungkan {client.name}
      </Typography>
      <Typography sx={{ fontSize: "0.875rem", color: "#5F6368", textAlign: "center", mt: 0.5 }}>
        ke OpenCraft sebagai <b>{member?.name ?? user.email}</b>
      </Typography>

      <Box sx={{ mt: 3, borderTop: "1px solid #EEF1F4" }}>
        {CAN.map(([title, text]) => (
          <Box key={title} sx={{ py: 1.25, borderBottom: "1px solid #EEF1F4" }}>
            <Typography sx={{ fontSize: "0.875rem", color: "#1F1F1F", fontWeight: 500 }}>{title}</Typography>
            <Typography sx={{ fontSize: "0.8125rem", color: "#5F6368" }}>{text}</Typography>
          </Box>
        ))}
      </Box>
      <Typography sx={{ fontSize: "0.75rem", color: "#5F6368", mt: 1.5 }}>
        Semua perubahan tercatat atas nama kamu. Kamu bisa memutus koneksi kapan saja di menu Connect.
      </Typography>

      <Box component="form" action={decide} sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 3 }}>
        {Object.entries(hidden).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <Button type="submit" name="decision" value="deny" sx={{ borderRadius: "9999px", px: 2.5 }}>
          Tolak
        </Button>
        <Button type="submit" name="decision" value="allow" variant="contained" disableElevation sx={{ borderRadius: "9999px", px: 3 }}>
          Izinkan
        </Button>
      </Box>
    </Shell>
  );
}
