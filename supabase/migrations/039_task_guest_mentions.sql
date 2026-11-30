-- Tamu task: guests can @-tag teammates in the Diskusi (docs/TASKS.md → "Tamu task"). Run after 038.
-- Safe to run more than once.
--
-- • guest_add_comment keeps @[Name](member:id) tags for active task members (tasks/projects stay plain text).
--   The tagged teammate gets the usual "menandai kamu di task" notification.
-- • No Chat Tim card for a guest's tag: Chat Tim is team-only, so a conversation with a guest there would be a
--   dead end (they can't see it). The card is still sent when a teammate tags a teammate.

create or replace function public.guest_add_comment(p_task uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_body text;
  v_ids uuid[];
  m text[];
  v_name text;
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

  -- tags: a teammate (active task member) stays a tag, with the member's real name; anything else
  -- (tasks, projects, unknown ids) becomes plain "@Label"; no mention cards
  v_body := regexp_replace(p_body, '\[\[mention:[0-9a-f-]+\]\]', '', 'g');
  v_body := regexp_replace(v_body, '@\[([^\]]+)\]\((task|project):[0-9a-f-]+\)', '@\1', 'g');
  for m in select regexp_matches(v_body, '@\[([^\]]+)\]\(member:([0-9a-f-]{36})\)', 'g') loop
    select name into v_name from public.task_members where id = m[2]::uuid and active;
    if v_name is not null then
      v_body := replace(v_body, '@[' || m[1] || '](member:' || m[2] || ')', '@[' || replace(replace(v_name, '[', '('), ']', ')') || '](member:' || m[2] || ')');
    else
      v_body := replace(v_body, '@[' || m[1] || '](member:' || m[2] || ')', '@' || m[1]);
    end if;
  end loop;
  -- malformed ids (not 36 chars) become plain text too
  v_body := regexp_replace(v_body, '@\[([^\]]+)\]\(member:(?![0-9a-f-]{36}\))[^)]*\)', '@\1', 'g');

  -- file blocks: keep only files of this task that are still waiting for a message
  v_ids := '{}';
  for m in select regexp_matches(v_body, '\[\[file:([0-9a-f-]{36})\]\]', 'g') loop
    if exists (select 1 from public.drive_files f
                where f.id = m[1]::uuid and f.trashed_at is null
                  and f.metadata ->> 'task_id' = p_task::text and (f.metadata ->> 'draft') = 'true') then
      v_ids := v_ids || m[1]::uuid;
    else
      v_body := replace(v_body, '[[file:' || m[1] || ']]', '');
    end if;
  end loop;
  if btrim(v_body) = '' then
    raise exception 'Pesan kosong' using errcode = '22023';
  end if;

  insert into public.task_comments (task_id, body, author_email)
  values (p_task, v_body, public.my_email())
  returning id into v_id;

  update public.drive_files
     set metadata = (metadata - 'draft') || jsonb_build_object('comment_id', v_id)
   where id = any(v_ids);
  return v_id;
end $$;
revoke all on function public.guest_add_comment(uuid, text) from public, anon;
grant execute on function public.guest_add_comment(uuid, text) to authenticated;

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
  v_snip := regexp_replace(v_snip, '@\[([^\]]+)\]\((member|task|project):[0-9a-f-]+\)', '@\1', 'g');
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
