"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAllowed } from "@/lib/auth/allowed";
import { CODE_TTL_S, SCOPE, getClient, sha256, token } from "@/lib/mcp/oauth";

// Consent buttons of /oauth/authorize (docs/CONNECT.md). The params were validated by the page; check again here.
export async function decide(form: FormData) {
  const p = (k: string) => String(form.get(k) ?? "");
  const allow = p("decision") === "allow";
  const clientId = p("client_id");
  const redirectUri = p("redirect_uri");
  const state = p("state");

  const db = createAdminClient();
  const client = await getClient(db, clientId);
  if (!client || !client.redirect_uris.includes(redirectUri)) redirect("/connect");

  const back = new URL(redirectUri);
  if (state) back.searchParams.set("state", state);

  if (!allow) {
    back.searchParams.set("error", "access_denied");
    back.searchParams.set("error_description", "Ditolak oleh pengguna");
    redirect(back.toString());
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email || !(await isAllowed(supabase).catch(() => false))) redirect("/login?error=not_allowed");

  const code = token("occode");
  const { error } = await db.from("mcp_auth_codes").insert({
    code_hash: sha256(code),
    client_id: client.id,
    user_id: user.id,
    email: user.email.toLowerCase(),
    redirect_uri: redirectUri,
    code_challenge: p("code_challenge"),
    scope: SCOPE,
    expires_at: new Date(Date.now() + CODE_TTL_S * 1000).toISOString(),
  });
  if (error) {
    back.searchParams.set("error", "server_error");
  } else {
    back.searchParams.set("code", code);
  }
  back.searchParams.set("iss", p("issuer"));
  redirect(back.toString());
}
