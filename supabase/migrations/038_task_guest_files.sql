-- Tamu task: guests can attach files in the Diskusi (docs/TASKS.md → "Tamu task"). Run after 037.
-- Safe to run more than once.
--
-- Files are uploaded through /api/guest/upload (which checks is_task_guest and only registers a brand-new file in
-- the "Task Management" folder) as drive_files rows tagged {task_id, draft: true}. Sending the message keeps the
-- [[file:id]] blocks of files that belong to THIS task and links those files to the message; any other file block
-- is dropped, so a guest can never show or reach another task's file.

create or replace function public.guest_add_comment(p_task uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_body text;
  v_ids uuid[];
  m text[];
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

  -- mention tokens become plain "@Name" (no tags, no team-chat pings); no mention cards
  v_body := regexp_replace(p_body, '@\[([^\]]+)\]\((member|task|project):[0-9a-f-]+\)', '@\1', 'g');
  v_body := regexp_replace(v_body, '\[\[mention:[0-9a-f-]+\]\]', '', 'g');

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

-- The discussion shows sent files only (drafts stay hidden until their message is sent).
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
                                                          'metadata', f.metadata - 'guest', 'created_at', f.created_at) order by f.created_at)
                         from public.drive_files f
                        where f.metadata ->> 'task_id' = p_task::text and f.trashed_at is null
                          and coalesce(f.metadata ->> 'draft', '') <> 'true'), '[]'::jsonb)
  );
end $$;
revoke all on function public.guest_task(uuid) from public, anon;
grant execute on function public.guest_task(uuid) to authenticated;
