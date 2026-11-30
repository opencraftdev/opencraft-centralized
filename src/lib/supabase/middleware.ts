import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isGuestPath, type Access } from "@/lib/auth/guest";

// Public pages (no login): the privacy policy is linked from the Google OAuth consent screen; /login and
// /auth/callback are the Google sign-in flow (docs/DRIVE.md → "Login: Google only").
// /api/ingest/* is called by agents (no browser session) and authenticates itself with a per-agent Bearer key.
const isPublicPath = (p: string) =>
  p === "/privacy" ||
  p.startsWith("/t/") ||
  p === "/login" ||
  p.startsWith("/login/") ||
  p === "/auth/callback" ||
  p.startsWith("/api/ingest/") ||
  // Connect (docs/CONNECT.md): the MCP server + its OAuth endpoints authenticate with our own Bearer tokens.
  // /oauth/authorize is NOT public: it needs the dashboard login (and comes back here via ?next=).
  p === "/api/mcp" ||
  p.startsWith("/api/oauth/") ||
  p.startsWith("/.well-known/");

// Allowlist verdict per email, cached briefly per server instance so a page load does not cost an
// extra round trip per request. RLS (is_allowed_user()) is the real guard; this only signs blocked
// accounts out early with a clear message.
const ALLOW_TTL_MS = 60_000;
const allowCache = new Map<string, { access: Access; exp: number }>();

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");

  // Redirect (or 401/403 for API calls), carrying over any auth cookies set/cleared above.
  const reject = (error: string | null, status: number) => {
    let res: NextResponse;
    if (isApi) {
      res = NextResponse.json({ error: error === "not_allowed" ? "Akun tidak diizinkan" : "Not authenticated" }, { status });
    } else {
      const url = request.nextUrl.clone();
      // remember the page (e.g. a shared task link) so the login can bring the person back to it
      const back = path !== "/" && path !== "/login" ? `${path}${request.nextUrl.search}` : "";
      url.pathname = "/login";
      const q = new URLSearchParams();
      if (error) q.set("error", error);
      if (back && !error) q.set("next", back);
      url.search = q.toString() ? `?${q}` : "";
      res = NextResponse.redirect(url);
    }
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!user) {
    if (isPublicPath(path)) return supabaseResponse;
    return reject(null, 401);
  }

  if (path === "/auth/callback") return supabaseResponse;

  const email = (user.email ?? "").toLowerCase();
  const cached = allowCache.get(email);
  let access: Access | null = cached && cached.exp > Date.now() ? cached.access : null;
  if (access === null) {
    const { data, error } = await supabase.rpc("is_allowed_user");
    if (!error && data === true) access = "member";
    else if (!error) {
      // not on the team: maybe a task guest (docs/TASKS.md → "Tamu task")
      const g = await supabase.rpc("is_any_guest");
      access = !g.error && g.data === true ? "guest" : "none"; // fail closed (e.g. before SQL 037 is run)
    }
    if (access) allowCache.set(email, { access, exp: Date.now() + ALLOW_TTL_MS });
    // On an RPC error, let the request through uncached: RLS still blocks data access (team_only policies).
  }

  if (access === "none") {
    await supabase.auth.signOut();
    allowCache.delete(email);
    return reject("not_allowed", 403); // also on /login: the redirect carries the cleared session cookies
  }

  // A guest only sees the tasks shared with them: everything else goes back to /guest.
  if (access === "guest" && !isGuestPath(path)) {
    if (isApi) {
      const res = NextResponse.json({ error: "Akun tidak diizinkan" }, { status: 403 });
      supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
      return res;
    }
    const url = request.nextUrl.clone();
    url.pathname = "/guest";
    url.search = "";
    const res = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  }

  if (path === "/login") {
    const url = request.nextUrl.clone();
    const next = request.nextUrl.searchParams.get("next");
    url.pathname = next && next.startsWith("/") && !next.startsWith("//") ? next.split("?")[0] : "/documents";
    url.search = next && next.includes("?") && next.startsWith("/") && !next.startsWith("//") ? `?${next.split("?").slice(1).join("?")}` : "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
