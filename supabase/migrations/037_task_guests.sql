-- Tamu task (docs/TASKS.md → "Tamu task"): people outside the team, invited by an admin to specific tasks.
-- Safe to run more than once.
--
-- Security model
-- • A guest is NOT in app_allowed_emails, so every existing policy (public.is_allowed_user()) keeps
--   blocking them from every table, storage object and API route, exactly as before.
-- • Guests get NO table policies. They only reach data through the security-definer functions below,
--   and each one first checks the caller's login email against task_guests for that exact task.
-- • Only admins (app_admin_emails) can add or remove guests.

-- ── Admins ──
create table if not exists public.app_admin_emails (email text primary key check (email = lower(email)));
alter table public.app_admin_emails enable row level security;
revoke all on public.app_admin_emails from anon, authenticated;
insert into public.app_admin_emails (email) values
  ('bagasma.work@gmail.com'),
  ('mrayandika.work@gmail.com'),
  ('rafireyhanwork@gmail.com'),
  ('deprasny@gmail.com'),
  ('opencraft.dev@gmail.com')
on conflict do nothing;

create or replace function public.is_app_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_allowed_user() and exists (select 1 from public.app_admin_emails where email = public.my_email());
$$;
revoke all on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_admin() to authenticated;

-- ── Guests per task ──
create table if not exists public.task_guests (
  task_id uuid not null references public.tasks(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_by text default public.my_email(),
  created_at timestamptz not null default now(),
  primary key (task_id, email)
);
create index if not exists task_guests_email_idx on public.task_guests (email);
alter table public.task_guests enable row level security;
revoke all on public.task_guests from anon;
drop policy if exists task_guests_team_read on public.task_guests;
create policy task_guests_team_read on public.task_guests for select to authenticated using (public.is_allowed_user());
drop policy if exists task_guests_admin_insert on public.task_guests;
create policy task_guests_admin_insert on public.task_guests for insert to authenticated with check (public.is_app_admin());
drop policy if exists task_guests_admin_delete on public.task_guests;
create policy task_guests_admin_delete on public.task_guests for delete to authenticated using (public.is_app_admin());

-- Only a whole task can be shared (a checklist item belongs to its task).
create or replace function public.task_guests_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.tasks where id = new.task_id and parent_id is not null) then
    raise exception 'Hanya task utama yang bisa dibagikan ke tamu' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists task_guests_check on public.task_guests;
create trigger task_guests_check before insert on public.task_guests for each row execute function public.task_guests_check();

-- ── Guest checks ──
create or replace function public.is_task_guest(p_task uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_task is not null and public.my_email() <> ''
     and exists (select 1 from public.task_guests g join public.tasks t on t.id = g.task_id
                  where g.task_id = p_task and g.email = public.my_email() and t.parent_id is null);
$$;
create or replace function public.is_any_guest() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_email() <> '' and exists (select 1 from public.task_guests where email = public.my_email());
$$;
revoke all on function public.is_task_guest(uuid) from public, anon;
revoke all on function public.is_any_guest() from public, anon;
grant execute on function public.is_task_guest(uuid) to authenticated;
grant execute on function public.is_any_guest() to authenticated;

-- Sign-up hook: allow-listed team emails, plus anyone currently invited to a task.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(coalesce(event -> 'user' ->> 'email', ''));
begin
  if exists (select 1 from public.app_allowed_emails where email = v_email)
     or exists (select 1 from public.task_guests where email = v_email) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Akun ini tidak diizinkan masuk ke OpenCraft Internal.'));
end $$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant select on public.task_guests to supabase_auth_admin;

-- ── What a guest can read and do ──

-- The tasks shared with me.
create or replace function public.guest_tasks() returns table (id uuid, title text, status text, due_date date)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.status, t.due_date
    from public.task_guests g join public.tasks t on t.id = g.task_id
   where g.email = public.my_email() and public.my_email() <> '' and t.parent_id is null
   order by g.created_at;
$$;

-- One shared task: the task, its checklist, its project(s), the team's names/photos (no emails),
-- its discussion and its files. Raises when the caller is not a guest of this task.
create or replace function public.guest_task(p_task uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_task jsonb;
  v_pids uuid[];
begin
  if not public.is_task_guest(p_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select to_jsonb(t) - 'created_by' into v_task from public.tasks t where t.id = p_task;
  v_pids := array(select distinct x from unnest(
    coalesce(array(select jsonb_array_elements_text(coalesce(v_task -> 'project_ids', '[]'::jsonb))::uuid), '{}')
    || case when v_task ->> 'project_id' is not null then array[(v_task ->> 'project_id')::uuid] else '{}'::uuid[] end
  ) x);
  return jsonb_build_object(
    'task', v_task,
    'checklist', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'status', c.status) order by c.sort, c.created_at)
                             from public.tasks c where c.parent_id = p_task), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color, 'label', p.label))
                            from public.task_projects p where p.id = any(v_pids)), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'initials', m.initials, 'role', m.role,
                                                             'color', m.color, 'photo_file_id', to_jsonb(m) -> 'photo_file_id') order by m.sort)
                           from public.task_members m where m.active), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(jsonb_build_object(
                             'id', c.id, 'body', c.body, 'created_at', c.created_at,
                             'mine', c.author_email = public.my_email(),
                             'member_id', m.id,
                             'author', coalesce(m.name, split_part(coalesce(c.author_email, ''), '@', 1)))
                           order by c.created_at)
                            from public.task_comments c
                            left join public.task_members m on m.email is not null and m.email = c.author_email
                           where c.task_id = p_task), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime_type', f.mime_type, 'size_bytes', f.size_bytes,
                                                          'metadata', f.metadata, 'created_at', f.created_at) order by f.created_at)
                         from public.drive_files f
                        where f.metadata ->> 'task_id' = p_task::text and f.trashed_at is null), '[]'::jsonb)
  );
end $$;

-- Post in the task's discussion (text only).
create or replace function public.guest_add_comment(p_task uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_task_guest(p_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_body is null or btrim(p_body) = '' then
    raise exception 'Pesan kosong' using errcode = '22023';
  end if;
  if length(p_body) > 5000 then
    raise exception 'Pesan terlalu panjang' using errcode = '22023';
  end if;
  -- plain text only: mention tokens become "@Name" (no tags, no team-chat pings), no file blocks
  insert into public.task_comments (task_id, body, author_email)
  values (p_task,
          regexp_replace(regexp_replace(p_body, '@\[([^\]]+)\]\((member|task|project):[0-9a-f-]+\)', '@\1', 'g'), '\[\[(file|mention):[0-9a-f-]+\]\]', '', 'g'),
          public.my_email())
  returning id into v_id;
  return v_id;
end $$;

-- Delete one of my own messages in a task I'm a guest of.
create or replace function public.guest_delete_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.task_comments c
   where c.id = p_comment and c.author_email = public.my_email() and public.is_task_guest(c.task_id);
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;

-- May the caller open this file? Files of a task they're a guest of, and team profile photos.
create or replace function public.guest_can_view_file(p_file uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.drive_files f
     where f.id = p_file and f.trashed_at is null
       and coalesce(f.metadata ->> 'task_id', '') ~ '^[0-9a-f-]{36}$'
       and public.is_task_guest((f.metadata ->> 'task_id')::uuid)
  ) or (
    public.is_any_guest()
    and exists (select 1 from public.task_members m where m.active and to_jsonb(m) ->> 'photo_file_id' = p_file::text)
  );
$$;

revoke all on function public.guest_tasks() from public, anon;
revoke all on function public.guest_task(uuid) from public, anon;
revoke all on function public.guest_add_comment(uuid, text) from public, anon;
revoke all on function public.guest_delete_comment(uuid) from public, anon;
revoke all on function public.guest_can_view_file(uuid) from public, anon;
grant execute on function public.guest_tasks() to authenticated;
grant execute on function public.guest_task(uuid) to authenticated;
grant execute on function public.guest_add_comment(uuid, text) to authenticated;
grant execute on function public.guest_delete_comment(uuid) to authenticated;
grant execute on function public.guest_can_view_file(uuid) to authenticated;

-- ── Hardening: guests can now sign in, so "any signed-in user" must mean "the team" everywhere ──
-- Some older policies only check auth.uid() is not null (or `true`). A RESTRICTIVE policy is ANDed with
-- every other policy, so this puts is_allowed_user() in front of every table in public and of storage:
-- nothing changes for the team, and a guest gets nothing from any table directly.
do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    execute format('drop policy if exists team_only on public.%I', r.relname);
    execute format('create policy team_only on public.%I as restrictive for all to authenticated using (public.is_allowed_user()) with check (public.is_allowed_user())', r.relname);
  end loop;
end $$;
drop policy if exists team_only on storage.objects;
create policy team_only on storage.objects as restrictive for all to authenticated
  using (public.is_allowed_user()) with check (public.is_allowed_user());

-- A view without security_invoker reads as its owner (past RLS): make it read as the caller.
do $$
begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'brand_knowledge_graph') then
    execute 'alter view public.brand_knowledge_graph set (security_invoker = true)';
  end if;
end $$;

-- Server-only helpers must not be callable by signed-in users.
do $$
begin
  if to_regprocedure('public.set_integration_secret(text, text)') is not null then
    revoke all on function public.set_integration_secret(text, text) from public, anon, authenticated;
  end if;
  if to_regprocedure('public.get_integration_secret(text)') is not null then
    revoke all on function public.get_integration_secret(text) from public, anon, authenticated;
  end if;
end $$;
revoke all on function public.task_guests_check() from public, anon, authenticated;
