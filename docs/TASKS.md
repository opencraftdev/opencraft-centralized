# Task Management (`/tasks`)

The team's task board, replacing the "Timeline IoT" PDF plan (timeline + "Tugas per orang" checklist).
Sidebar item **Task Management** (section Operational). Migration `supabase/migrations/026_tasks.sql` (run it in the
Supabase SQL editor; until it is, `/tasks` shows a "database belum siap" note). It is safe to run more than once: it
only creates what is missing and seeds the plan from 22 November 2026 only while `task_members` is empty.

## Data (RLS: `is_allowed_user()` — every allow-listed account reads and edits everything)

- `task_members` — people tasks are assigned to, added by typing a name ("Tim & project", or "Tambah orang baru…"
  in the PIC picker): `name`, `initials`, `role`, `color`, `goal` ("Hasil: …" on the person card), `active`.
  `email` links a member to a login (migration 029, [ACCOUNTS.md](ACCOUNTS.md)): it is that login's profile, the
  person filter defaults to it, and comments show its name. Set as "Email login" in the member form.
- `task_projects` (shown as "Project"; also created from "Tambah project baru…" in the task dialog) — `name`, `label` (e.g. "V1", "Supporting"), `color`, `status` `active|parked|done` (parked =
  hidden from pickers and the project filter).
- `tasks` — `title`, `description`, `status` `todo|in_progress|review|done`, `priority` `low|medium|high|urgent`,
  `assignee_id` (PIC), `helper_ids` ("dibantu"), `start_date`, `due_date` (deadline), `is_milestone` (one-day event),
  `is_optional` ("kalau perlu"), `project_id`, `parent_id` (set = checklist item of another task), `sort`,
  `completed_at` (trigger: set when status becomes `done`), `updated_at` (trigger).
- `task_comments` — `task_id`, `body`, `author_email` (defaults to the login's email).
- All four tables are in the `supabase_realtime` publication: open boards refresh when someone else edits.

## UI

- Header: stats (belum selesai, sedang dikerjakan, deadline minggu ini, terlambat, selesai minggu ini) counted over
  "leaf" tasks (checklist items, and tasks without checklist), respecting the person/project filter.
- Toolbar: view switch (remembered), search, person filter (remembered), project filter, "Sembunyikan selesai".
- **Board** — columns per status, top-level tasks as cards (project, priority flag, milestone, checklist progress,
  PIC + helpers, deadline chip: "Terlambat N hari" red, ≤ 3 days amber). Drag a card to change status; "Tambah tugas"
  quick-adds into a column.
- **Timeline** — 6 weeks (starting last week; ‹ › to move, "Hari ini" to reset), rows grouped by project. Bar =
  start → deadline in the project color, striped = "kalau perlu", diamond = milestone, red outline = overdue,
  dashed line = today.
- **Per orang** — a card per active member: their leaf tasks grouped by period, checkbox to finish, overdue/soon
  chips, progress, and the member's `goal`.
- Task dialog — title, notes, checklist (add / tick / delete / open item), comments; status, PIC, helpers, project,
  start, deadline, priority, milestone, "kalau perlu". Delete asks to confirm (cascades to checklist items).
- "Tim & project" dialog — add/edit members and projects.

## Lampiran (attachments) & links

- A task and each comment can carry files (images, videos, PDFs, anything). They are uploaded straight to Google Drive
  through `/api/drive/upload`, into the dashboard folder **"Task Management"** (created on first use), as ordinary
  `drive_files` rows tagged in `metadata`: `{task_id}` for a file on the task, `{task_id, comment_id}` for a file on a
  comment (`src/features/tasks/attachments.ts`). No extra table or migration. They also show in `/documents`.
- Task dialog: "Lampiran" section (button or drag & drop), thumbnails for images/videos, click → the Drive preview
  dialog; the × moves the file to the Drive trash (restorable from Document → Sampah). Comment composer: paperclip or
  drop to queue files; they upload after the comment is posted (a files-only comment is stored with body "Lampiran").
- URLs in notes ("Catatan") and comments become links (`src/components/ui/Linkify.tsx`, new tab). Notes show as text
  with links; "Ubah" or a click switches to editing.

## Project icons, profile photos, mentions (migration 027)

- `task_projects.emoji` (Apple emoji, shown with the system emoji font) and `task_projects.logo_file_id` (custom logo,
  a drive_files image; logo wins over emoji). Colour: presets, native picker or hex. Managed in "Tim & project"
  (also reachable from the task dialog's Project menu → "Atur ikon, warna & logo…"). Upload warns when the image is
  not square or smaller than 500×500 px (logo) / 400×400 px (photo); max 5 MB.
- `task_members.photo_file_id`: profile photo shown in every avatar.
- Comments: "@" opens a picker of people, tasks and projects; stored as `@[Label](member|task|project:<uuid>)` and
  shown as chips (task chips open the task). No notifications yet.
- Board card: project pill (colour + icon) and deadline on top, progress bar, avatars and priority as coloured text.
- The "Milestone" and "Kalau perlu" switches were removed from the task dialog (existing values still render).

## Tamu task (migration 037)

People outside the team can be given access to **one or more specific tasks**, and nothing else.

- **Who invites:** admins only (`app_admin_emails`, checked by `is_app_admin()`). In the task dialog:
  Share Task → **Undang tamu** → email → Undang. The same dialog lists guests and revokes access (with a confirm).
  Only top-level tasks can be shared (a checklist item belongs to its task).
- **Data:** `task_guests (task_id, email, invited_by, created_at)`. Team members can read it; only admins insert/delete.
- **Sign-in:** the Before-User-Created hook also accepts emails in `task_guests`. After sign-in the middleware
  classifies the login as `member` / `guest` / `none` (`src/lib/auth/guest.ts`). A guest may only open `/guest`,
  `/guest/<taskId>`, `/t/<slug>` and `/api/drive/files/<id>/content`; any other page redirects to `/guest`,
  any other API answers 403.
- **What a guest sees:** `/guest` is a read-only board of their shared tasks (`guest_board()`, migration 040: same
  cards as the team board). A card opens the **same task dialog** as the team (`TaskDialog` with `guest` =
  `guestTaskApi`, migration 041): properties, brief and checklist are read-only, no Share/Hapus; the Diskusi works
  like the team's (send, reply, edit/delete own, attach, tag people and this task's guests). `/guest/<id>` opens it. `/guest/<taskId>`
  shows title, project, status, deadline, PIC, brief, checklist (read-only), the task's files, and the Diskusi.
  They can post messages with file attachments (migration 038), @-tag teammates (migration 039; the teammate
  gets the usual "menandai kamu" notification, no Chat Tim card since Chat Tim is team-only) and delete their own. Team names and photos are
  shown; team emails are not.
  `/t/<slug>` sends a guest of that task to `/guest/<taskId>`.
- **How it is enforced (database, not just UI):**
  - Guests are not in `app_allowed_emails`, so every `is_allowed_user()` policy still blocks them.
  - A **restrictive** `team_only` policy (`is_allowed_user()`) sits on every RLS table in `public` and on
    `storage.objects`, so older "any signed-in user" policies cannot leak to a guest either.
  - Guests have no table policies. They only use security-definer functions that check `is_task_guest(task)`
    first: `guest_tasks()`, `guest_task(id)`, `guest_add_comment(id, body)`, `guest_delete_comment(id)`,
    `guest_can_view_file(file)` (files whose `metadata.task_id` is a shared task, plus team profile photos).
  - Revoking (deleting the `task_guests` row) takes effect immediately in those functions.
- **Guest uploads** (`POST /api/guest/upload`, migration 038): `start` checks `is_task_guest` and opens a Google
  resumable session in "Task Management"; the browser PUTs the bytes to Google; `finish` registers the file as
  `{task_id, draft: true}` only if Google says it was just created in that folder and the dashboard doesn't have it
  yet (so an existing Google file can't be attached by id). `guest_add_comment` keeps `[[file:id]]` blocks only for
  this task's draft files and links them to the message (`comment_id`); other file blocks are dropped.
- **Where guests show:** a task's invited guests appear (purple initial avatar) in "Dibantu oleh" (display only, not
  in `helper_ids`), in the Diskusi header avatars and next to the people on its board card, for team and guests.
- **Tagging guests:** `@[name](guest:<task_guests.id>)`. In a shared task's Diskusi the "@" list has a "Tamu" group
  (team and guests). A trigger on `task_comments` turns a guest tag into plain "@name" in any task that guest isn't
  invited to. Guests get no notifications (no email/inbox for them yet); the tag shows in the Diskusi.
- Guests' messages fire the normal comment notifications for the team. Guests get no notifications and no
  realtime (the guest page polls every 15 s).
