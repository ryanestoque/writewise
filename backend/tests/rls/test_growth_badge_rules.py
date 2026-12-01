"""Growth badges evaluate the current counted history ending at publication."""

from time import perf_counter
from uuid import uuid4

import pytest

from app.core.supabase import supabase_client as admin
from app.scoring.gradebook import CRITERIA
from tests.rls.notification_support import db_value
from tests.rls.test_growth_badge_release import awards, badge_notices
from tests.rls.test_growth_badge_release import teacher_api as class_release_api  # noqa: F401
from tests.rls.test_submission_lifecycle import mutate

HISTORICAL_RELEASE = "2026-11-24T12:00:00Z"
IMPROVEMENT = {"first_improvement", "well_rounded", "clean_sweep"}


def uniform(score):
    return (score,) * len(CRITERIA)


@pytest.fixture
def history_activity(family, assigned_activity):
    activities = [assigned_activity["id"]]
    student = family["students"][0]

    def create_activity():
        activity = (
            admin.rpc(
                "create_assigned_activity",
                {
                    "actor_id": family["teacher"],
                    "payload": {
                        "title": "Synthetic growth history",
                        "target_text": "one two three four five six",
                        "assignments": [{"student_id": student}],
                    },
                },
            )
            .execute()
            .data["id"]
        )
        activities.append(activity)
        return activity

    try:
        yield create_activity
    finally:
        db_value(
            "with removed as (delete from public.student_badge where student_id=$1 returning 1) "
            "select count(*) from removed",
            student,
        )
        admin.table("submission").delete().in_("activity_id", activities).execute()
        if len(activities) > 1:
            admin.table("activity").delete().in_("id", activities[1:]).execute()


def worksheet(family, activity, day, scores, *, released=False, submission_id=None):
    student = family["students"][0]
    submission_id = submission_id or str(uuid4())
    admin.table("submission").insert(
        {
            "id": submission_id,
            "student_id": student,
            "activity_id": activity,
            "status": "completed",
            "uploader_id": family["teacher"],
            "uploader_role": "teacher",
            "created_at": f"2026-11-{day:02}T08:00:00Z",
            "released_at": HISTORICAL_RELEASE if released else None,
            "first_rubric_released_at": HISTORICAL_RELEASE if released else None,
            "image_path": f"{student}/{submission_id}.jpg",
        }
    ).execute()
    admin.table("measurement").insert(
        {
            "submission_id": submission_id,
            "raw_output": {},
            **{
                f"{criterion}_score": value
                for criterion, value in zip(CRITERIA, scores, strict=True)
            },
        }
    ).execute()
    return submission_id


def release_and_check(family, activity, submission, expected_extra):
    expected = {"first_steps", *expected_extra}
    mutate(family, activity, "release", {"submission_id": submission})
    student = family["students"][0]
    earned = awards(family, student)
    assert {row["badge_type"] for row in earned} == expected
    assert len(earned) == len(expected)
    assert {row["triggered_by_submission_id"] for row in earned} == {submission}
    notices = badge_notices(activity)
    assert len(notices) == len(expected)
    assert {row["badge_type"] for row in notices} == expected
    assert {row["recipient_id"] for row in notices} == {family["parent"]}
    assert {row["submission_id"] for row in notices} == {None}


@pytest.mark.parametrize(
    ("history", "trigger", "expected"),
    [
        pytest.param([], uniform(90), set(), id="initial-excellent"),
        pytest.param([uniform(41)], uniform(43), IMPROVEMENT, id="one-improvement"),
        pytest.param(
            [uniform(36), uniform(38), uniform(40)],
            uniform(42),
            IMPROVEMENT | {"on_a_roll"},
            id="three-increases",
        ),
        pytest.param(
            [uniform(36), uniform(38), uniform(38)],
            uniform(42),
            IMPROVEMENT,
            id="tie-breaks-streak",
        ),
        pytest.param(
            [uniform(40)],
            (42, 42, 40, 40, 42),
            {"first_improvement", "well_rounded"},
            id="three-criteria",
        ),
        pytest.param(
            [(40, 40, None, None, 40)],
            (42, 42, 90, 90, 42),
            {"first_improvement", "well_rounded", "reached_satisfactory"},
            id="missing-optional-criteria-are-not-increases",
        ),
        pytest.param(
            [uniform(24)],
            uniform(25),
            IMPROVEMENT | {"reached_developing"},
            id="developing-boundary",
        ),
        pytest.param(
            [uniform(49)],
            uniform(50),
            IMPROVEMENT | {"reached_satisfactory"},
            id="satisfactory-boundary",
        ),
        pytest.param(
            [uniform(74)], uniform(75), IMPROVEMENT | {"reached_excellent"}, id="excellent-boundary"
        ),
        pytest.param(
            [uniform(40)],
            uniform(80),
            IMPROVEMENT | {"reached_excellent"},
            id="jump-awards-destination-only",
        ),
        pytest.param([uniform(80)], uniform(60), set(), id="falling-band"),
        pytest.param([uniform(61), uniform(57)], uniform(50), {"steady_hand"}, id="steady-hand"),
        pytest.param(
            [uniform(80), uniform(78)],
            uniform(75),
            {"steady_hand", "master_penman"},
            id="master-penman",
        ),
        pytest.param(
            [uniform(72), uniform(65), uniform(52)],
            uniform(46),
            set(),
            id="consistency-window-must-end-here",
        ),
        pytest.param(
            [uniform(34), uniform(36), uniform(38), uniform(40)],
            uniform(37),
            set(),
            id="improvement-window-must-end-here",
        ),
    ],
)
def test_release_awards_only_matches_at_current_worksheet(
    family, assigned_activity, history_activity, history, trigger, expected
):
    for offset, scores in enumerate(history):
        worksheet(family, history_activity(), 10 + offset, scores, released=True)
    activity = assigned_activity["id"]
    submission = worksheet(family, activity, 20, trigger)
    release_and_check(family, activity, submission, expected)


@pytest.mark.parametrize("pin_previous", [False, True])
def test_only_current_counted_attempt_supplies_history(
    family, assigned_activity, history_activity, pin_previous
):
    baseline = history_activity()
    previous = worksheet(family, baseline, 10, uniform(40), released=True)
    worksheet(family, baseline, 11, uniform(48), released=True)
    if pin_previous:
        mutate(family, baseline, "update", {"pinned_submission_id": previous})
    activity = assigned_activity["id"]
    submission = worksheet(family, activity, 20, uniform(45))
    release_and_check(family, activity, submission, IMPROVEMENT if pin_previous else set())


def test_equal_created_at_uses_submission_id_tie_breaker(
    family, assigned_activity, history_activity
):
    older, trigger, newer = sorted(str(uuid4()) for _ in range(3))
    worksheet(family, history_activity(), 20, uniform(40), released=True, submission_id=older)
    worksheet(family, history_activity(), 20, uniform(48), released=True, submission_id=newer)
    activity = assigned_activity["id"]
    worksheet(family, activity, 20, uniform(45), submission_id=trigger)
    release_and_check(family, activity, trigger, IMPROVEMENT)


def test_older_upload_released_later_uses_only_earlier_history(
    family, assigned_activity, history_activity
):
    worksheet(family, history_activity(), 10, uniform(40), released=True)
    worksheet(family, history_activity(), 21, uniform(48), released=True)
    activity = assigned_activity["id"]
    submission = worksheet(family, activity, 20, uniform(45))
    release_and_check(family, activity, submission, IMPROVEMENT)


def test_unreleased_and_unusable_results_do_not_supply_history(
    family, assigned_activity, history_activity
):
    worksheet(family, history_activity(), 10, uniform(40), released=True)
    worksheet(family, history_activity(), 11, uniform(90))
    worksheet(family, history_activity(), 12, (None, 90, 90, 90, 90), released=True)
    activity = assigned_activity["id"]
    submission = worksheet(family, activity, 20, uniform(45))
    release_and_check(family, activity, submission, IMPROVEMENT)


def test_deleting_trigger_preserves_earned_timestamps_and_never_reattributes(
    family, assigned_activity, history_activity
):
    baseline = history_activity()
    worksheet(family, baseline, 10, uniform(40), released=True)
    activity = assigned_activity["id"]
    submission = worksheet(family, activity, 20, uniform(45))
    release_and_check(family, activity, submission, IMPROVEMENT)
    student = family["students"][0]
    original = {row["badge_type"]: row for row in awards(family, student)}

    admin.table("submission").delete().eq("id", submission).execute()
    replacement = worksheet(family, activity, 21, uniform(46))
    mutate(family, activity, "release", {"submission_id": replacement})
    assert {row["badge_type"]: row for row in awards(family, student)} == {
        kind: {**row, "triggered_by_submission_id": None} for kind, row in original.items()
    }
    assert len(badge_notices(activity)) == len(original)


def test_batch_release_awards_a_class_with_populated_history(family, class_release_api):  # noqa: F811
    class_size = 32
    teacher = family["teacher"]
    students = []
    activities = []
    try:
        students = [
            row["id"]
            for row in admin.table("student")
            .insert([{"full_name": "Synthetic badge class", "section": "Synthetic"}] * class_size)
            .execute()
            .data
        ]
        admin.table("teacher_student").insert(
            [{"teacher_id": teacher, "student_id": student} for student in students]
        ).execute()
        for week in range(13):
            activity = (
                admin.rpc(
                    "create_assigned_activity",
                    {
                        "actor_id": teacher,
                        "payload": {
                            "title": "Synthetic class worksheet",
                            "target_text": "one two three four five six",
                            "assignments": [{"student_id": student} for student in students],
                        },
                    },
                )
                .execute()
                .data["id"]
            )
            activities.append(activity)
            created_at = f"2026-11-{week + 1:02}T08:00:00Z"
            released_at = HISTORICAL_RELEASE if week < 12 else None
            sources = [
                {
                    "id": str(uuid4()),
                    "student_id": student,
                    "activity_id": activity,
                    "status": "completed",
                    "uploader_id": teacher,
                    "uploader_role": "teacher",
                    "created_at": created_at,
                    "released_at": released_at,
                    "first_rubric_released_at": released_at,
                    "image_path": f"{student}/{activity}.jpg",
                }
                for student in students
            ]
            admin.table("submission").insert(sources).execute()
            admin.table("measurement").insert(
                [
                    {
                        "submission_id": source["id"],
                        "raw_output": {},
                        **{f"{criterion}_score": 35 + week for criterion in CRITERIA},
                    }
                    for source in sources
                ]
            ).execute()

        target = sources[0]
        plan = db_value(
            "explain (analyze, buffers, format json) "
            "select active.id, active.created_at, rubric.* "
            "from public.active_submission active "
            "cross join lateral writewise_internal.growth_recorded_rubric(active.id) rubric "
            "where active.student_id = $1 and active.released_at is not null "
            "and (active.created_at, active.id) <= ($2::text::timestamptz, $3::uuid) "
            "order by active.created_at desc, active.id desc limit 4",
            target["student_id"],
            target["created_at"],
            target["id"],
        )
        print(f"Growth badge history plan: {plan}")

        start = perf_counter()
        response = class_release_api.post(f"/api/activities/{activities[-1]}/release")
        print(f"Growth badge release for {class_size} students: {perf_counter() - start:.3f}s")
        assert response.status_code == 200, response.json()
        assert response.json()["released_count"] == class_size
        earned = (
            family["teacher_client"]
            .table("student_badge")
            .select("student_id,badge_type")
            .in_("student_id", students)
            .execute()
            .data
        )
        assert {(row["student_id"], row["badge_type"]) for row in earned} == {
            (student, kind)
            for student in students
            for kind in {"first_steps", "on_a_roll", *IMPROVEMENT}
        }
    finally:
        if activities:
            admin.table("activity").delete().in_("id", activities).execute()
        if students:
            admin.table("student").delete().in_("id", students).execute()
