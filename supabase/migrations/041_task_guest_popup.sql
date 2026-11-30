-- Tamu task: guests use the same task popup as the team (docs/TASKS.md → "Tamu task"). Run after 040.
-- Safe to run more than once.
-- • guest_clean_body: the one place that cleans a guest's message (tags, file blocks); used by add and edit.
-- • guest_update_comment: edit your own message. guest_delete_comment also removes that message's files.
-- • guest_trash_draft: remove a file you attached to the message box but didn't send.
-- • guest_task: files carry status and google_file_id so the file preview works, plus the task's guests.
-- • Tagging guests: @[name](guest:<task_guests.id>). A guest tag only stays in a message of the task that guest is
--   invited to (trigger on task_comments, for team and guests alike); anywhere else it becomes plain "@name".

-- Guests get an id, so a tag can point at one.
alter table public.task_guests add column if not exists id uuid not null default gen_random_uuid();
create unique index if not exists task_guests_id_idx on public.task_guests (id);

-- Guest tags only in the task the guest is invited to.
create or replace function public.task_comments_guest_tags() returns trigger
language plpgsql security definer set search_path = public as $$
declare m text[];
begin
  for m in select regexp_matches(new.body, '@\[([^\]]+)\]\(guest:([0-9a-f-]{36})\)', 'g') loop
    if not exists (select 1 from public.task_guests g where g.id = m[2]::uuid and g.task_id = new.task_id) then
      new.body := replace(new.body, '@[' || m[1] || '](guest:' || m[2] || ')', '@' || m[1]);
    end if;
  end loop;
  new.body := regexp_replace(new.body, '@\[([^\]]+)\]\(guest:(?![0-9a-f-]{36}\))[^)]*\)', '@\1', 'g');
  return new;
end $$;
revoke all on function public.task_comments_guest_tags() from public, anon, authenticated;
drop trigger if exists task_comments_guest_tags on public.task_comments;
create trigger task_comments_guest_tags before insert or update of body on public.task_comments
  for each row execute function public.task_comments_guest_tags();

-- Notification text and Chat Tim previews show guest tags as "@name" too.
create or replace function public.app_notify_task_comments() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_title text;
begin
  select title into v_title from public.tasks where id = new.task_id;
  perform public.app_notify('tasks', 'task_comment', 'Komentar baru di "' || coalesce(v_title, 'tugas') || '"',
    left(regexp_replace(new.body, '@\[([^\]]+)\]\((member|task|project|guest):[0-9a-f-]+\)', '@\1', 'g'), 160),
    '/tasks?task=' || new.task_id, new.task_id);
  return null;
end $$;

create or replace function public.guest_clean_body(p_task uuid, p_body text, p_comment uuid default null, out body text, out files uuid[])
language plpgsql stable security definer set search_path = public as $$
declare
  m text[];
  v_name text;
begin
  if p_body is null or btrim(p_body) = '' then
    raise exception 'Pesan kosong' using errcode = '22023';
  end if;
  if length(p_body) > 5000 then
    raise exception 'Pesan terlalu panjang' using errcode = '22023';
  end if;
  -- tags: a teammate (active task member) stays a tag, with the member's real name; anything else
  -- (tasks, projects, unknown ids) becomes plain "@Label"; no mention cards
  body := regexp_replace(p_body, '\[\[mention:[0-9a-f-]+\]\]', '', 'g');
  body := regexp_replace(body, '@\[([^\]]+)\]\((task|project):[0-9a-f-]+\)', '@\1', 'g');
  for m in select regexp_matches(body, '@\[([^\]]+)\]\(member:([0-9a-f-]{36})\)', 'g') loop
    select name into v_name from public.task_members where id = m[2]::uuid and active;
    if v_name is not null then
      body := replace(body, '@[' || m[1] || '](member:' || m[2] || ')', '@[' || replace(replace(v_name, '[', '('), ']', ')') || '](member:' || m[2] || ')');
    else
      body := replace(body, '@[' || m[1] || '](member:' || m[2] || ')', '@' || m[1]);
    end if;
  end loop;
  -- malformed ids (not 36 chars) become plain text too
  body := regexp_replace(body, '@\[([^\]]+)\]\(member:(?![0-9a-f-]{36}\))[^)]*\)', '@\1', 'g');

  -- file blocks: keep only this task's files that wait for a message (or already belong to this message)
  files := '{}';
  for m in select regexp_matches(body, '\[\[file:([0-9a-f-]{36})\]\]', 'g') loop
    if exists (select 1 from public.drive_files f
                where f.id = m[1]::uuid and f.trashed_at is null
                  and f.metadata ->> 'task_id' = p_task::text
                  and ((f.metadata ->> 'draft') = 'true' or (p_comment is not null and f.metadata ->> 'comment_id' = p_comment::text))) then
      files := files || m[1]::uuid;
    else
      body := replace(body, '[[file:' || m[1] || ']]', '');
    end if;
  end loop;
  if btrim(body) = '' then
    raise exception 'Pesan kosong' using errcode = '22023';
  end if;

end $$;
revoke all on function public.guest_clean_body(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.guest_add_comment(p_task uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  c record;
begin
  if not public.is_task_guest(p_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into c from public.guest_clean_body(p_task, p_body);
  insert into public.task_comments (task_id, body, author_email)
  values (p_task, c.body, public.my_email())
  returning id into v_id;
  update public.drive_files
     set metadata = (metadata - 'draft') || jsonb_build_object('comment_id', v_id)
   where id = any(c.files);
  return v_id;
end $$;
revoke all on function public.guest_add_comment(uuid, text) from public, anon;
grant execute on function public.guest_add_comment(uuid, text) to authenticated;

create or replace function public.guest_update_comment(p_comment uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_task uuid;
  c record;
begin
  select k.task_id into v_task from public.task_comments k
   where k.id = p_comment and k.author_email = public.my_email() and public.my_email() <> '';
  if v_task is null or not public.is_task_guest(v_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into c from public.guest_clean_body(v_task, p_body, p_comment);
  update public.task_comments set body = c.body where id = p_comment;
  update public.drive_files
     set metadata = (metadata - 'draft') || jsonb_build_object('comment_id', p_comment)
   where id = any(c.files);
end $$;
revoke all on function public.guest_update_comment(uuid, text) from public, anon;
grant execute on function public.guest_update_comment(uuid, text) to authenticated;

create or replace function public.guest_delete_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_task uuid;
begin
  select k.task_id into v_task from public.task_comments k
   where k.id = p_comment and k.author_email = public.my_email() and public.my_email() <> '';
  if v_task is null or not public.is_task_guest(v_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.drive_files set trashed_at = now()
   where trashed_at is null and metadata ->> 'task_id' = v_task::text and metadata ->> 'comment_id' = p_comment::text;
  delete from public.task_comments where id = p_comment;
end $$;
revoke all on function public.guest_delete_comment(uuid) from public, anon;
grant execute on function public.guest_delete_comment(uuid) to authenticated;

create or replace function public.guest_trash_draft(p_file uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.drive_files f set trashed_at = now()
   where f.id = p_file and f.trashed_at is null
     and (f.metadata ->> 'draft') = 'true' and f.metadata ->> 'guest' = public.my_email() and public.my_email() <> ''
     and coalesce(f.metadata ->> 'task_id', '') ~ '^[0-9a-f-]{36}$'
     and public.is_task_guest((f.metadata ->> 'task_id')::uuid);
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;
revoke all on function public.guest_trash_draft(uuid) from public, anon;
grant execute on function public.guest_trash_draft(uuid) to authenticated;

-- Same as 040, plus status and google_file_id on files (for the preview) and drafts of my own.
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
    'projects', coalesce((select jsonb_agg(to_jsonb(p)) from public.task_projects p where p.id = any(v_pids)), '[]'::jsonb),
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
    'guests', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'label', split_part(g.email, '@', 1), 'mine', g.email = public.my_email()) order by g.created_at)
                          from public.task_guests g where g.task_id = p_task), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime_type', f.mime_type, 'size_bytes', f.size_bytes,
                                                          'status', f.status, 'google_file_id', f.google_file_id,
                                                          'metadata', f.metadata - 'guest', 'created_at', f.created_at) order by f.created_at)
                         from public.drive_files f
                        where f.metadata ->> 'task_id' = p_task::text and f.trashed_at is null
                          and (coalesce(f.metadata ->> 'draft', '') <> 'true' or f.metadata ->> 'guest' = public.my_email())), '[]'::jsonb)
  );
end $$;
revoke all on function public.guest_task(uuid) from public, anon;
grant execute on function public.guest_task(uuid) to authenticated;


-- Chat Tim card snippet: guest tags as "@name".
create or replace function public.team_chat_on_mention() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_author text := lower(coalesce(new.author_email, ''));
  v_snip text;
  v_id uuid;
  v_email text;
begin
  if v_author = '' or not exists (select 1 from public.app_allowed_emails where email = v_author) then
    return null; -- guests (and unknown authors) don't get Chat Tim cards
  end if;
  v_snip := new.body;
  v_snip := regexp_replace(v_snip, '^\[\[reply:[0-9a-f-]+\]\]\s*', '');
  v_snip := regexp_replace(v_snip, '@\[([^\]]+)\]\((member|task|project|guest):[0-9a-f-]+\)', '@\1', 'g');
  v_snip := regexp_replace(v_snip, '\[\[file:[0-9a-f-]+\]\]', ' ', 'g');
  v_snip := regexp_replace(v_snip, '\[/?(b|i|u|c)(=#[0-9a-fA-F]{6})?\]', '', 'g');
  v_snip := left(btrim(regexp_replace(v_snip, '\s+', ' ', 'g')), 200);

  for v_id in
    select distinct (m[1])::uuid from regexp_matches(new.body, '@\[[^\]]+\]\(member:([0-9a-f-]{36})\)', 'g') as m
  loop
    select lower(email) into v_email from public.task_members where id = v_id;
    if v_email is not null and v_email <> '' and v_email <> v_author then
      insert into public.team_messages (thread, author_email, body)
      values (
        array_to_string(array(select unnest(array[v_author, v_email]) order by 1), '|'),
        v_author,
        '[[mention:' || new.task_id || ']]' || case when v_snip <> '' then E'\n' || v_snip else '' end
      );
    end if;
  end loop;
  return null;
end $$;
