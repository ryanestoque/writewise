-- The active-attempt view can narrow its completed attempts by student before ranking.
create index submission_student_badge_history on public.submission
  (student_id, activity_id, created_at desc, id desc) where status = 'completed';

create or replace function writewise_internal.award_growth_badges(target_submission_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  work public.submission;
  award record;
begin
  select s.* into work
  from public.submission s
  where s.id = target_submission_id and s.released_at is not null
    and s.first_rubric_released_at is not null;
  if not found then return; end if;

  for award in
    with recent as (
      -- Filter the current counted attempts before comparing usable published rubrics.
      select active.id, active.created_at, rubric.*
      from public.active_submission active
      cross join lateral writewise_internal.growth_recorded_rubric(active.id) rubric
      where active.student_id = work.student_id and active.released_at is not null
        and (active.created_at, active.id) <= (work.created_at, work.id)
      order by active.created_at desc, active.id desc
      limit 4
    ), numbered as (
      select recent.*, row_number() over (order by created_at desc, id desc) as position,
        case when composite >= 75 then 4 when composite >= 50 then 3
          when composite >= 25 then 2 else 1 end as band
      from recent
    ), comparisons as (
      select current_work.composite as score, previous.composite as previous_score,
        third.composite as third_score, fourth.composite as fourth_score,
        current_work.band as band, previous.band as previous_band,
        (select count(*) from (values
          (current_work.letter_formation_score > previous.letter_formation_score),
          (current_work.size_consistency_score > previous.size_consistency_score),
          (current_work.spacing_score > previous.spacing_score),
          (current_work.slant_score > previous.slant_score),
          (current_work.baseline_alignment_score > previous.baseline_alignment_score)
        ) as criteria(improved) where improved is true) as skill_increases
      from numbered current_work
      left join numbered previous on previous.position = 2
      left join numbered third on third.position = 3
      left join numbered fourth on fourth.position = 4
      where current_work.position = 1 and current_work.id = target_submission_id
    )
    insert into public.student_badge (student_id, badge_type, triggered_by_submission_id)
    select work.student_id, rules.kind, target_submission_id
    from comparisons c
    cross join lateral (values
      ('first_steps'::public.badge_type, true),
      ('first_improvement', c.score > c.previous_score),
      ('on_a_roll', c.score > c.previous_score and c.previous_score > c.third_score
        and c.third_score > c.fourth_score),
      ('well_rounded', c.skill_increases >= 3),
      ('clean_sweep', c.skill_increases = 5),
      ('reached_developing', c.band = 2 and c.previous_band < 2),
      ('reached_satisfactory', c.band = 3 and c.previous_band < 3),
      ('reached_excellent', c.band = 4 and c.previous_band < 4),
      ('steady_hand', c.score >= 50 and c.previous_score >= 50 and c.third_score >= 50),
      ('master_penman', c.score >= 75 and c.previous_score >= 75 and c.third_score >= 75)
    ) as rules(kind, qualifies)
    where rules.qualifies
    order by rules.kind
    on conflict (student_id, badge_type) do nothing
    returning id, badge_type
  loop
    perform writewise_internal.put_notification(
      sp.parent_id, 'badge_earned', work.activity_id, work.student_id, null,
      'badge_earned:' || award.id::text || ':' || sp.parent_id::text, award.badge_type
    )
    from public.student_parent sp
    where sp.student_id = work.student_id and sp.parent_id is distinct from work.uploader_id
    order by sp.parent_id;
  end loop;
end;
$$;
