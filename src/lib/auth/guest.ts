// Task guests (docs/TASKS.md → "Tamu task"). Kept free of server-only imports: the middleware uses it.

/** Who is signed in: the team ("member"), a task guest ("guest"), or neither. */
export type Access = "member" | "guest" | "none";

/** Pages and API routes a task guest may open. Everything else sends them back to /guest (API: 403). */
export const isGuestPath = (p: string) =>
  p === "/guest" ||
  p.startsWith("/guest/") ||
  p.startsWith("/t/") ||
  p === "/auth/callback" ||
  p === "/api/guest/upload" || // checks is_task_guest() itself
  /^\/api\/drive\/files\/[0-9a-f-]{36}\/content$/.test(p); // checked per file by guest_can_view_file()
