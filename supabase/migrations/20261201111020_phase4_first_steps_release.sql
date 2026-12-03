alter table public.submission add column first_rubric_released_at timestamptz;

update public.submission
set first_rubric_released_at = released_at
where released_at is not null;

create function writewise_internal.growth_recorded_rubric(target_submission_id uuid)
returns table (
  source text, composite numeric,
  letter_formation_score numeric, size_consistency_score numeric, spacing_score numeric,
  slant_score numeric, baseline_alignment_score numeric
)
language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select 1 as priority, 'calibrated'::text as source, m.composite_score,
      m.letter_formation_score, m.size_consistency_score, m.spacing_score,
      m.slant_score, m.baseline_alignment_score
    from public.measurement m
    where m.submission_id = target_submission_id and m.letter_formation_score is not null
      and m.size_consistency_score is not null and m.baseline_alignment_score is not null
    union all
    select 2, 'manual', null::numeric,
      ms.letter_formation_score, ms.size_consistency_score, ms.spacing_score,
      ms.slant_score, ms.baseline_alignment_score
    from public.manual_score ms
    where ms.submission_id = target_submission_id and ms.letter_formation_score is not null
      and ms.size_consistency_score is not null and ms.slant_score is not null
      and ms.baseline_alignment_score is not null
  )
  select c.source,
    coalesce(c.composite_score, (
      select avg(criteria.score)
      from (values (c.letter_formation_score), (c.size_consistency_score), (c.spacing_score),
        (c.slant_score), (c.baseline_alignment_score)) as criteria(score)
    )),
    c.letter_formation_score, c.size_consistency_score, c.spacing_score,
    c.slant_score, c.baseline_alignment_score
  from candidates c
  order by c.priority
  limit 1;
$$;

create function writewise_internal.award_growth_badges(target_submission_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  work public.submission;
  award_id uuid;
  earned_badge public.badge_type;
begin
  select s.* into work
  from public.submission s
  join public.active_submission active on active.id = s.id
  where s.id = target_submission_id and s.released_at is not null
    and s.first_rubric_released_at is not null
    and exists (select 1 from writewise_internal.growth_recorded_rubric(s.id));
  if not found then return; end if;

  insert into public.student_badge (student_id, badge_type, triggered_by_submission_id)
  values (work.student_id, 'first_steps', target_submission_id)
  on conflict (student_id, badge_type) do nothing
  returning id, badge_type into award_id, earned_badge;
  if not found then return; end if;

  perform writewise_internal.put_notification(
    sp.parent_id, 'badge_earned', work.activity_id, work.student_id, null,
    'badge_earned:' || award_id::text || ':' || sp.parent_id::text, earned_badge
  )
  from public.student_parent sp
  where sp.student_id = work.student_id and sp.parent_id is distinct from work.uploader_id
  order by sp.parent_id;
end;
$$;

revoke all on function writewise_internal.growth_recorded_rubric(uuid)
  from public, anon, authenticated;
revoke all on function writewise_internal.award_growth_badges(uuid)
  from public, anon, authenticated;
grant execute on function writewise_internal.growth_recorded_rubric(uuid) to service_role;
grant execute on function writewise_internal.award_growth_badges(uuid) to service_role;

-- Keep the existing activity/work locks and serialize each student's first publications.
create or replace function public.mutate_student_work(
  actor_id uuid, target_activity_id uuid, target_student_id uuid, operation text, payload jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  a public.activity;
  w public.student_work;
  s public.submission;
  selected uuid;
  new_release boolean;
  first_publication boolean;
  chosen_override numeric; g public.student_work_grade;
begin
  a := writewise_internal.authorize_work(actor_id, target_activity_id, target_student_id);
  w := writewise_internal.lock_work(target_activity_id, target_student_id);
  if jsonb_typeof(payload) is distinct from 'object' then
    raise exception using errcode = 'WW422', message = 'Invalid work request';
  end if;
  if operation = 'update' then
    if payload = '{}'::jsonb or exists (
      select 1 from jsonb_object_keys(payload) as key
      where key not in ('due_at_override', 'pinned_submission_id','points_override','excused')
    ) then raise exception using errcode = 'WW422', message = 'Invalid work request'; end if;
    if payload ? 'excused' and jsonb_typeof(payload->'excused') is distinct from 'boolean' then
      raise exception using errcode='WW434',message='Invalid excused state';
    end if;
    if payload ? 'points_override' then
      begin
        if jsonb_typeof(payload->'points_override') not in ('null','number','string') then
          raise exception using errcode='WW434',message='Invalid override';
        end if;
        chosen_override := (payload->>'points_override')::numeric;
      exception when invalid_text_representation or numeric_value_out_of_range then
        raise exception using errcode='WW434',message='Invalid override';
      end;
      if a.points_possible is null or (chosen_override is not null and (
        chosen_override::text in ('NaN','Infinity','-Infinity') or chosen_override<0
        or chosen_override>a.points_possible or scale(chosen_override)>2)) then
        raise exception using errcode='WW434',message='Invalid override';
      end if;
      if chosen_override is not null then
        insert into public.student_work_grade(activity_id,student_id,source_signature)
          values(target_activity_id,target_student_id,'') on conflict(activity_id,student_id) do nothing;
      end if;
      update public.student_work_grade set points_override=chosen_override
        where activity_id=target_activity_id and student_id=target_student_id;
    end if;
    update public.student_work set
      excused=case when payload ? 'excused' then (payload->>'excused')::boolean else excused end,
      due_at_override = case when payload ? 'due_at_override'
        then (payload->>'due_at_override')::timestamptz else due_at_override end,
      pinned_submission_id = case when payload ? 'pinned_submission_id'
        then (payload->>'pinned_submission_id')::uuid else pinned_submission_id end
      where activity_id = target_activity_id and student_id = target_student_id returning * into w;
    g := writewise_internal.sync_work_grade(target_activity_id,target_student_id);
    return to_jsonb(w) || jsonb_build_object('effective_due_at',coalesce(w.due_at_override,a.due_at),
      'grade',case when g.id is null then null else to_jsonb(g)-'source_signature' end);
  end if;

  select * into s from public.submission where id = (payload->>'submission_id')::uuid
    and activity_id = target_activity_id and student_id = target_student_id for update;
  if not found then raise exception using errcode = 'WW404', message = 'Work not found'; end if;
  if operation = 'return' then
    if s.status <> 'completed' then
      raise exception using errcode = 'WW409', message = 'Attempt cannot be returned';
    end if;
    if payload->>'reason' is null or payload->>'reason' not in
      ('wrong_worksheet', 'blurry_or_cropped', 'wrong_target_text', 'incomplete', 'other') then
      raise exception using errcode = 'WW422', message = 'Invalid return reason';
    end if;
    update public.student_work set
      pinned_submission_id = case when pinned_submission_id = s.id then null
        else pinned_submission_id end,
      due_at_override = case when payload ? 'resubmit_due_at'
        then (payload->>'resubmit_due_at')::timestamptz else due_at_override end
      where activity_id = target_activity_id and student_id = target_student_id returning * into w;
    update public.submission set status = 'returned', returned_at = now(), returned_by = actor_id,
      return_reason = (payload->>'reason')::public.return_reason,
      return_note = nullif(btrim(payload->>'note'), '') where id = s.id returning * into s;
    perform writewise_internal.sync_work_grade(target_activity_id,target_student_id);
    perform writewise_internal.notify_work_parents('submission_returned', s.activity_id,
      s.student_id, s.id, s.id::text);
    return jsonb_build_object(
      'submission_id', s.id, 'status', s.status, 'returned_at', s.returned_at,
      'returned_by', s.returned_by, 'return_reason', s.return_reason, 'return_note', s.return_note,
      'released_at', s.released_at, 'effective_due_at', coalesce(w.due_at_override, a.due_at)
    );
  elsif operation = 'release' then
    select id into selected from public.active_submission
      where activity_id = target_activity_id and student_id = target_student_id;
    if s.status <> 'completed' or selected is distinct from s.id
      or not writewise_internal.is_graded(s.id) then
      raise exception using errcode = 'WW410', message = 'Attempt cannot be released';
    end if;
    if a.points_possible is not null then
      g := writewise_internal.sync_work_grade(target_activity_id,target_student_id);
      perform writewise_internal.publish_work_grade(actor_id,target_activity_id,target_student_id,g.revision);
      select source.* into s from public.submission source where source.id=(payload->>'submission_id')::uuid;
      return jsonb_build_object('submission_id',s.id,'released_at',s.released_at);
    end if;
    if w.excused then raise exception using errcode='WW430',message='Excused work cannot be released'; end if;
    new_release := s.released_at is null;
    first_publication := new_release and s.first_rubric_released_at is null;
    if first_publication then
      perform pg_advisory_xact_lock(hashtextextended('writewise:growth-badges:' || s.student_id::text, 0));
    end if;
    update public.submission
      set released_at = coalesce(released_at, now()),
        first_rubric_released_at = coalesce(first_rubric_released_at, released_at, now())
      where id = s.id returning * into s;
    if first_publication then
      perform writewise_internal.award_growth_badges(s.id);
    end if;
    if new_release then
      perform writewise_internal.notify_work_parents('score_released', s.activity_id,
        s.student_id, s.id, s.id::text || ':' || writewise_internal.notification_epoch_us(s.released_at));
    end if;
    return jsonb_build_object('submission_id', s.id, 'released_at', s.released_at);
  end if;
  raise exception using errcode = 'WW422', message = 'Invalid work operation';
end;
$$;

create or replace function writewise_internal.publish_work_grade(
  actor_id uuid,work_activity uuid,work_student uuid,expected_revision bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare a public.activity; w public.student_work; g public.student_work_grade;
  previous_revision bigint;
  selected public.submission; grade_changed boolean; rubric_changed boolean := false;
  first_publication boolean;
begin
  a := writewise_internal.authorize_work(actor_id,work_activity,work_student);
  w := writewise_internal.lock_work(work_activity,work_student);
  select revision into previous_revision from public.student_work_grade
    where activity_id=work_activity and student_id=work_student for update;
  g := writewise_internal.sync_work_grade(work_activity,work_student);
  if a.points_possible is null or w.excused or g.id is null then
    raise exception using errcode='WW430',message='Grade cannot be released';
  end if;
  if expected_revision is null or expected_revision<=0 then
    raise exception using errcode='WW434',message='Invalid grade revision';
  end if;
  -- Commit reconciliation, then let FastAPI return 409 outside the RPC transaction.
  -- Raising here would roll it back and trap refresh/release in the old revision.
  if previous_revision is distinct from g.revision then
    return jsonb_build_object('error_code','WW431');
  end if;
  if expected_revision<>g.revision then
    raise exception using errcode='WW431',message='Grade changed';
  end if;
  select s.* into selected from public.submission s join public.active_submission active on active.id=s.id
    where active.activity_id=work_activity and active.student_id=work_student for update of s;
  if (g.points_override is null and (selected.id is null or not writewise_internal.is_graded(selected.id)))
    or g.points_override>a.points_possible then
    raise exception using errcode='WW430',message='Grade cannot be released';
  end if;
  if selected.id is not null and writewise_internal.is_graded(selected.id) and selected.released_at is null then
    first_publication := selected.first_rubric_released_at is null;
    if first_publication then
      perform pg_advisory_xact_lock(hashtextextended('writewise:growth-badges:' || work_student::text, 0));
    end if;
    update public.submission
      set released_at = now(),
        first_rubric_released_at = coalesce(first_rubric_released_at, now())
      where id=selected.id returning * into selected;
    if first_publication then
      perform writewise_internal.award_growth_badges(selected.id);
    end if;
    rubric_changed := true;
  end if;
  grade_changed := g.released_at is null or g.released_revision is distinct from g.revision;
  if grade_changed then
    update public.student_work_grade set released_revision=revision,released_at=now()
      where id=g.id returning * into g;
    perform writewise_internal.notify_work_parents('score_released',work_activity,work_student,
      case when rubric_changed then selected.id else null end,
      'grade:' || g.id::text || ':' || g.revision::text);
  end if;
  return jsonb_build_object('activity_id',work_activity,'student_id',work_student,'revision',g.revision,
    'released_at',g.released_at,'submission_id',selected.id,'rubric_released',rubric_changed,
    'grade_released',grade_changed);
end;
$$;
