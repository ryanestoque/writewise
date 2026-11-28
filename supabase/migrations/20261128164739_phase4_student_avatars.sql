alter table public.student
  add column avatar_id text not null default 'auto';

create function public.update_linked_student_avatar(
  target_student_id uuid,
  actor_id uuid,
  selected_avatar text
)
returns table (id uuid, avatar_id text)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Keep the student lock ahead of the relationship lock.
  perform 1 from public.student s where s.id = target_student_id for no key update;
  if not found then
    return;
  end if;

  perform 1 from public.student_parent sp
    where sp.student_id = target_student_id and sp.parent_id = actor_id
    for key share;
  if not found then
    return;
  end if;

  return query
    update public.student s set avatar_id = selected_avatar
      where s.id = target_student_id
      returning s.id, s.avatar_id;
end;
$$;

revoke execute on function public.update_linked_student_avatar(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.update_linked_student_avatar(uuid, uuid, text)
  to service_role;
