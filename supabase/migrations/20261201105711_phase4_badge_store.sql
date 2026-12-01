create type public.badge_type as enum (
  'first_steps',
  'first_improvement',
  'on_a_roll',
  'well_rounded',
  'clean_sweep',
  'reached_developing',
  'reached_satisfactory',
  'reached_excellent',
  'steady_hand',
  'master_penman'
);

create table public.student_badge (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student(id) on delete cascade,
  badge_type public.badge_type not null,
  earned_at timestamptz not null default now(),
  triggered_by_submission_id uuid references public.submission(id) on delete set null,
  unique (student_id, badge_type)
);
create index student_badge_triggering_submission on public.student_badge(triggered_by_submission_id)
  where triggered_by_submission_id is not null;

alter table public.student_badge enable row level security;
revoke all on public.student_badge from public, anon, authenticated, service_role;
grant select on public.student_badge to authenticated;
grant select, insert on public.student_badge to service_role;
create policy student_badge_scoped_read on public.student_badge
  for select to authenticated
  using (public.is_teacher_of_student(student_id) or public.is_parent_of_student(student_id));

alter table public.notification
  add column badge_type public.badge_type,
  drop constraint notification_submission_kind,
  add constraint notification_submission_kind check (
    (type in ('submission_returned','submission_rejected','resubmitted_after_return','comment_posted')
      and submission_id is not null)
    or type='score_released'
    or (type in ('activity_assigned','due_soon','activity_missing','badge_earned') and submission_id is null)
  ),
  add constraint notification_badge_type_kind check (
    (type='badge_earned') = (badge_type is not null)
  );

create function writewise_internal.put_notification(
  recipient uuid, event_type public.notification_type,
  work_activity uuid, work_student uuid, target_submission uuid, event_key text,
  earned_badge public.badge_type
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  notice_id uuid;
  event_due_at timestamptz;
  expected_key text;
  email_enabled boolean;
begin
  if target_submission is not null and not exists (
    select 1 from public.submission s where s.id = target_submission
      and s.activity_id = work_activity and s.student_id = work_student
  ) then
    raise exception using errcode = '23514', message = 'Notification work mismatch';
  end if;
  insert into writewise_internal.notification_delivery(dedupe_key, recipient_id, activity_id, student_id)
  values (event_key, recipient, work_activity, work_student)
  on conflict (dedupe_key) do nothing;
  if not found then return null; end if;
  insert into public.notification(
    recipient_id, type, activity_id, student_id, submission_id, dedupe_key, badge_type
  )
  values (recipient, event_type, work_activity, work_student, target_submission, event_key, earned_badge)
  returning id into notice_id;

  if event_type in ('due_soon','submission_returned') then
    select p.email_notifications into email_enabled from public.parent p where p.id = recipient;
    if not found then
      raise exception using errcode = '23514', message = 'Email recipient profile unavailable';
    end if;
    if event_type = 'due_soon' then
      -- The sweep holds the activity lock; work mutations use that same lock first.
      select coalesce(w.due_at_override, a.due_at) into event_due_at
      from public.activity a left join public.student_work w
        on w.activity_id = a.id and w.student_id = work_student
      where a.id = work_activity;
      expected_key := 'due_soon:' || work_activity::text || ':' || work_student::text
        || ':' || recipient::text || ':'
        || writewise_internal.notification_epoch_us(event_due_at);
      if event_due_at is null or event_key is distinct from expected_key then
        raise exception using errcode = '23514', message = 'Email event deadline mismatch';
      end if;
    end if;
    insert into public.email_outbox(notification_id, status, due_at, last_error)
    values (
      notice_id, case when email_enabled then 'pending' else 'skipped' end,
      event_due_at, case when email_enabled then null else 'preference_off' end
    );
  end if;
  return notice_id;
end;
$$;
revoke all on function writewise_internal.put_notification(
  uuid,public.notification_type,uuid,uuid,uuid,text,public.badge_type
) from public,anon,authenticated;
grant execute on function writewise_internal.put_notification(
  uuid,public.notification_type,uuid,uuid,uuid,text,public.badge_type
) to service_role;

create or replace function writewise_internal.put_notification(
  recipient uuid, event_type public.notification_type,
  work_activity uuid, work_student uuid, target_submission uuid, event_key text
) returns uuid language sql security invoker set search_path = '' as $$
  select writewise_internal.put_notification(
    recipient, event_type, work_activity, work_student, target_submission, event_key,
    null::public.badge_type
  );
$$;
