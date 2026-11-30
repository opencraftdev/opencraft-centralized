-- Tamu task: the guest's home is a board of the tasks shared with them (docs/TASKS.md → "Tamu task").
-- Run after 037. Safe to run more than once.
-- Returns only tasks the caller is a guest of, with what a board card shows: project, priority, title,
-- checklist progress, PIC avatars, deadline and the number of messages. Team emails are not included.

create or replace function public.guest_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me text := public.my_email();
  v_ids uuid[];
begin
  if v_me = '' then
    return jsonb_build_object('tasks', '[]'::jsonb, 'members', '[]'::jsonb, 'projects', '[]'::jsonb);
  end if;
  v_ids := array(select g.task_id from public.task_guests g join public.tasks t on t.id = g.task_id
                  where g.email = v_me and t.parent_id is null);
  return jsonb_build_object(
    'tasks', coalesce((select jsonb_agg((to_jsonb(t) - 'created_by' - 'description') || jsonb_build_object(
                         'checklist_total', (select count(*) from public.tasks c where c.parent_id = t.id),
                         'checklist_done', (select count(*) from public.tasks c where c.parent_id = t.id and c.status = 'done'),
                         'comment_count', (select count(*) from public.task_comments k where k.task_id = t.id))
                       order by t.sort, t.due_date nulls last, t.created_at)
                         from public.tasks t where t.id = any(v_ids)), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'initials', m.initials, 'role', m.role,
                                                             'color', m.color, 'photo_file_id', to_jsonb(m) -> 'photo_file_id') order by m.sort)
                           from public.task_members m where m.active), '[]'::jsonb),
    'projects', coalesce((select jsonb_agg(to_jsonb(p)) from public.task_projects p
                           where p.id in (select t.project_id from public.tasks t where t.id = any(v_ids)
                                          union
                                          select x::uuid from public.tasks t,
                                                 jsonb_array_elements_text(coalesce(to_jsonb(t) -> 'project_ids', '[]'::jsonb)) x
                                           where t.id = any(v_ids))), '[]'::jsonb)
  );
end $$;
revoke all on function public.guest_board() from public, anon;
grant execute on function public.guest_board() to authenticated;

-- Same as 038, with each project's icon (emoji / logo) for the project marks.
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
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime_type', f.mime_type, 'size_bytes', f.size_bytes,
                                                          'metadata', f.metadata - 'guest', 'created_at', f.created_at) order by f.created_at)
                         from public.drive_files f
                        where f.metadata ->> 'task_id' = p_task::text and f.trashed_at is null
                          and coalesce(f.metadata ->> 'draft', '') <> 'true'), '[]'::jsonb)
  );
end $$;
revoke all on function public.guest_task(uuid) from public, anon;
grant execute on function public.guest_task(uuid) to authenticated;

-- Files a guest may open: their tasks' files, team profile photos, and the logos of their tasks' projects.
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
  ) or exists (
    select 1 from public.task_guests g
      join public.tasks t on t.id = g.task_id
      join public.task_projects p on p.id = t.project_id
                                  or p.id::text in (select jsonb_array_elements_text(coalesce(to_jsonb(t) -> 'project_ids', '[]'::jsonb)))
     where g.email = public.my_email() and public.my_email() <> '' and to_jsonb(p) ->> 'logo_file_id' = p_file::text
  );
$$;
revoke all on function public.guest_can_view_file(uuid) from public, anon;
grant execute on function public.guest_can_view_file(uuid) to authenticated;
