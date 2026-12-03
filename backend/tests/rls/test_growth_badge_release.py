"""The public release endpoints award First Steps from recorded worksheet scores."""

import asyncio
import json
import os
from datetime import datetime, timezone
from decimal import Decimal

import asyncpg
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.supabase import supabase_client as admin
from app.main import app
from app.scoring.gradebook import CRITERIA, resolve_recorded_score
from tests.rls.gradebook_support import configure_points, read_grade, set_work, stored_attempt
from tests.rls.notification_support import db_value, wait_for_database_lock


@pytest.fixture
def release_case(family, assigned_activity):
    activity_id = assigned_activity["id"]
    student_id = family["students"][0]
    try:
        yield activity_id, student_id
    finally:
        db_value(
            "with deleted as (delete from public.student_badge where student_id=$1 returning 1) "
            "select count(*) from deleted",
            student_id,
        )
        admin.table("submission").delete().eq("activity_id", activity_id).execute()


@pytest.fixture
def teacher_api(family):
    session = family["teacher_client"].auth.get_session()
    with TestClient(app, headers={"Authorization": f"Bearer {session.access_token}"}) as client:
        yield client


def awards(family, student_id):
    return (
        family["parent_client"]
        .table("student_badge")
        .select("id,badge_type,earned_at,triggered_by_submission_id")
        .eq("student_id", student_id)
        .execute()
        .data
    )


def badge_notices(activity_id):
    return (
        admin.table("notification")
        .select("recipient_id,badge_type,student_id,submission_id")
        .eq("activity_id", activity_id)
        .eq("type", "badge_earned")
        .execute()
        .data
    )


def publication(submission_id):
    return (
        admin.table("submission")
        .select("released_at,first_rubric_released_at")
        .eq("id", submission_id)
        .single()
        .execute()
        .data
    )


def manual_rubric(family, submission_id, *, band="satisfactory"):
    return (
        admin.table("manual_score")
        .insert(
            {
                "submission_id": submission_id,
                "graded_by": family["teacher"],
                **{f"{name}_band": band for name in CRITERIA if name != "spacing"},
            }
        )
        .execute()
        .data[0]
    )


@pytest.mark.parametrize("endpoint", ["submission", "activity", "grade"])
def test_first_worksheet_release_awards_once_for_each_entry_point(
    family, release_case, teacher_api, endpoint
):
    activity_id, student_id = release_case
    if endpoint == "grade":
        configure_points(family, activity_id, "20")
    source = stored_attempt(family, activity_id, measured=endpoint != "activity")
    if endpoint == "activity":
        manual_rubric(family, source["id"])
        path = f"/api/activities/{activity_id}/release"
    elif endpoint == "grade":
        admin.table("submission").update({"status": "processing"}).eq("id", source["id"]).execute()
        admin.rpc(
            "complete_student_submission",
            {"actor_id": family["teacher"], "target_submission_id": source["id"]},
        ).execute()
        path = f"/api/activities/{activity_id}/students/{student_id}/release-grade"
    else:
        admin.table("measurement").update({"spacing_score": None, "slant_score": None}).eq(
            "submission_id", source["id"]
        ).execute()
        path = f"/api/submissions/{source['id']}/release"

    request = {}
    if endpoint == "grade":
        revision = read_grade(family["teacher_client"], activity_id, student_id)[0]["revision"]
        request["json"] = {"expected_revision": revision}
    released = teacher_api.post(path, **request)
    assert released.status_code == 200, released.json()

    earned = awards(family, student_id)
    assert [(row["badge_type"], row["triggered_by_submission_id"]) for row in earned] == [
        ("first_steps", source["id"])
    ]
    state = publication(source["id"])
    assert state["first_rubric_released_at"] == state["released_at"]
    assert state["released_at"] is not None
    assert badge_notices(activity_id) == [
        {
            "recipient_id": family["parent"],
            "badge_type": "first_steps",
            "student_id": student_id,
            "submission_id": None,
        }
    ]

    assert teacher_api.post(path, **request).status_code == 200
    assert awards(family, student_id) == earned
    assert publication(source["id"]) == state
    assert len(badge_notices(activity_id)) == 1


def test_grade_only_release_does_not_award_first_steps(family, release_case, teacher_api):
    activity_id, student_id = release_case
    configure_points(family, activity_id, "20")
    revision = set_work(family, activity_id, {"points_override": "0"})["grade"]["revision"]
    response = teacher_api.post(
        f"/api/activities/{activity_id}/students/{student_id}/release-grade",
        json={"expected_revision": revision},
    )
    assert response.status_code == 200, response.json()
    assert response.json()["grade_released"] is True
    assert response.json()["rubric_released"] is False
    assert awards(family, student_id) == []
    assert badge_notices(activity_id) == []


def test_return_preserves_award_and_first_publication(family, release_case, teacher_api):
    activity_id, student_id = release_case
    source = stored_attempt(family, activity_id)
    url = f"/api/submissions/{source['id']}"
    assert teacher_api.post(f"{url}/release").status_code == 200
    first_at = publication(source["id"])["first_rubric_released_at"]
    earned = awards(family, student_id)
    returned = teacher_api.post(f"{url}/return", json={"reason": "incomplete"})
    assert returned.status_code == 200, returned.json()
    assert first_at is not None
    assert publication(source["id"])["first_rubric_released_at"] == first_at
    assert awards(family, student_id) == earned
    assert len(badge_notices(activity_id)) == 1


def test_worksheet_award_read_requires_a_released_result_and_roster_access(
    family, release_case, teacher_api
):
    activity_id, student_id = release_case
    source = stored_attempt(family, activity_id)
    admin.table("submission").update(
        {"uploader_id": family["parent"], "uploader_role": "parent"}
    ).eq("id", source["id"]).execute()

    def worksheet_awards(caller):
        return (
            caller.table("student_badge")
            .select(
                "id,badge_type,student_id,"
                "student:student!student_badge_student_id_fkey("
                "avatar_id,awards:student_badge!student_badge_student_id_fkey(badge_type)),"
                "published:submission!student_badge_triggered_by_submission_id_fkey!inner("
                "released_at)"
            )
            .eq("triggered_by_submission_id", source["id"])
            .not_.is_("published.released_at", "null")
            .eq("published.status", "completed")
            .execute()
            .data
        )

    parent = family["parent_client"]
    teacher = family["teacher_client"]
    path = f"/api/submissions/{source['id']}"
    assert worksheet_awards(parent) == []
    assert teacher_api.post(f"{path}/release").status_code == 200
    expected = worksheet_awards(parent)
    assert len(expected) == 1
    assert expected[0]["student_id"] == student_id
    assert expected[0]["badge_type"] == "first_steps"
    assert expected[0]["student"]["avatar_id"] == "auto"
    assert expected[0]["student"]["awards"] == [{"badge_type": "first_steps"}]
    assert worksheet_awards(teacher) == expected
    assert worksheet_awards(family["other_parent_client"]) == []
    assert worksheet_awards(family["other_teacher_client"]) == []
    assert badge_notices(activity_id) == []

    assert teacher_api.post(f"{path}/return", json={"reason": "incomplete"}).status_code == 200
    assert worksheet_awards(parent) == worksheet_awards(teacher) == []
    assert len(awards(family, student_id)) == 1


def test_inactive_and_unreleased_worksheets_do_not_award(family, release_case, teacher_api):
    activity_id, student_id = release_case
    older = stored_attempt(family, activity_id, created_at="2026-11-20T00:00:00Z")
    newer = stored_attempt(family, activity_id, created_at="2026-11-21T00:00:00Z")
    response = teacher_api.post(f"/api/submissions/{older['id']}/release")
    assert response.status_code == 409, response.json()
    assert publication(older["id"])["first_rubric_released_at"] is None
    assert publication(newer["id"])["first_rubric_released_at"] is None
    assert awards(family, student_id) == []


def test_repeat_legacy_publication_does_not_award(family, release_case, teacher_api):
    activity_id, student_id = release_case
    source = stored_attempt(family, activity_id)
    prior = datetime(2026, 11, 20, tzinfo=timezone.utc).isoformat()
    admin.table("submission").update({"released_at": prior, "first_rubric_released_at": prior}).eq(
        "id", source["id"]
    ).execute()
    response = teacher_api.post(f"/api/submissions/{source['id']}/release")
    assert response.status_code == 200, response.json()
    assert awards(family, student_id) == []
    assert badge_notices(activity_id) == []


def test_releasing_corrected_rubric_keeps_original_award(family, release_case, teacher_api):
    activity_id, student_id = release_case
    source = stored_attempt(family, activity_id, measured=False)
    manual_rubric(family, source["id"])
    path = f"/api/submissions/{source['id']}/release"
    assert teacher_api.post(path).status_code == 200
    first_at = publication(source["id"])["first_rubric_released_at"]
    earned = awards(family, student_id)
    admin.rpc(
        "save_manual_submission_score",
        {
            "actor_id": family["teacher"],
            "target_submission_id": source["id"],
            "payload": {f"{name}_band": "excellent" for name in CRITERIA},
        },
    ).execute()
    assert publication(source["id"])["released_at"] is None
    assert teacher_api.post(path).status_code == 200
    assert first_at is not None
    assert publication(source["id"])["first_rubric_released_at"] == first_at
    assert awards(family, student_id) == earned
    assert len(badge_notices(activity_id)) == 1


@pytest.mark.parametrize("parent_uploaded", [False, True])
def test_badge_notification_excludes_worksheet_uploader(
    family, release_case, teacher_api, second_parent, parent_uploaded
):
    activity_id, _ = release_case
    source = stored_attempt(family, activity_id)
    if parent_uploaded:
        admin.table("submission").update(
            {"uploader_id": family["parent"], "uploader_role": "parent"}
        ).eq("id", source["id"]).execute()
    assert teacher_api.post(f"/api/submissions/{source['id']}/release").status_code == 200
    expected = {second_parent["id"]}
    if not parent_uploaded:
        expected.add(family["parent"])
    assert sorted(row["recipient_id"] for row in badge_notices(activity_id)) == sorted(expected)


def test_concurrent_releases_award_once_for_the_same_student(family, release_case, second_parent):
    activity_id, student_id = release_case
    other_activity = (
        admin.rpc(
            "create_assigned_activity",
            {
                "actor_id": family["teacher"],
                "payload": {
                    "title": "Synthetic badge race",
                    "target_text": "one two three four five six",
                    "assignments": [{"student_id": student_id}],
                },
            },
        )
        .execute()
        .data["id"]
    )
    try:
        sources = [
            stored_attempt(family, activity_id)["id"],
            stored_attempt(family, other_activity)["id"],
        ]

        async def race_releases():
            release_sql = "select public.mutate_student_work($1,$2,$3,'release',$4)"
            async with asyncpg.create_pool(
                os.environ["SUPABASE_DB_URL"], min_size=3, max_size=3
            ) as pool:
                async with (
                    pool.acquire() as holder,
                    pool.acquire() as left,
                    pool.acquire() as right,
                ):
                    tasks = []
                    try:
                        async with holder.transaction():
                            await holder.execute(
                                "select pg_advisory_xact_lock("
                                "hashtextextended('writewise:growth-badges:' || $1::text, 0))",
                                student_id,
                            )
                            for connection, activity, submission in zip(
                                (left, right), (activity_id, other_activity), sources, strict=True
                            ):
                                await connection.execute("set role service_role")
                                tasks.append(
                                    asyncio.create_task(
                                        connection.fetchval(
                                            release_sql,
                                            family["teacher"],
                                            activity,
                                            student_id,
                                            json.dumps({"submission_id": submission}),
                                        )
                                    )
                                )
                            for connection in (left, right):
                                await wait_for_database_lock(holder, connection.get_server_pid())
                        return await asyncio.wait_for(asyncio.gather(*tasks), timeout=10)
                    finally:
                        for task in tasks:
                            if not task.done():
                                task.cancel()
                        await asyncio.gather(*tasks, return_exceptions=True)

        results = [json.loads(row) for row in asyncio.run(race_releases())]
        assert [row["submission_id"] for row in results] == sources
        for submission_id in sources:
            stamps = publication(submission_id)
            assert stamps["first_rubric_released_at"] == stamps["released_at"]
            assert stamps["released_at"] is not None
        earned = awards(family, student_id)
        assert len(earned) == 1
        assert earned[0]["triggered_by_submission_id"] in sources
        notices = badge_notices(activity_id) + badge_notices(other_activity)
        assert sorted(row["recipient_id"] for row in notices) == sorted(
            [family["parent"], second_parent["id"]]
        )
    finally:
        admin.table("submission").delete().eq("activity_id", other_activity).execute()
        admin.table("activity").delete().eq("id", other_activity).execute()


def test_badge_notice_failure_rolls_back_release_and_allows_retry(
    family, release_case, teacher_api
):
    activity_id, student_id = release_case
    source = stored_attempt(family, activity_id)
    path = f"/api/submissions/{source['id']}/release"
    db_value("""
        create function writewise_internal.fail_badge_notice_for_test()
        returns trigger language plpgsql set search_path='' as $$
        begin
          if new.type = 'badge_earned' then
            raise exception using errcode='23514', message='Synthetic badge delivery failure';
          end if;
          return new;
        end;
        $$
    """)
    try:
        db_value("""
            create trigger fail_badge_notice_for_test before insert on public.notification
            for each row execute function writewise_internal.fail_badge_notice_for_test()
        """)
        try:
            failure = teacher_api.post(path)
            assert failure.status_code == 500, failure.json()
            assert publication(source["id"]) == {
                "released_at": None,
                "first_rubric_released_at": None,
            }
            assert awards(family, student_id) == []
            assert badge_notices(activity_id) == []
        finally:
            db_value("drop trigger fail_badge_notice_for_test on public.notification")
    finally:
        db_value("drop function writewise_internal.fail_badge_notice_for_test()")

    assert teacher_api.post(path).status_code == 200
    assert len(awards(family, student_id)) == len(badge_notices(activity_id)) == 1


@pytest.mark.parametrize("engine", ["manual", "calibrated"])
@pytest.mark.parametrize("source_kind", ["calibrated", "manual_fallback", "unusable"])
def test_growth_recorded_rubric_matches_gradebook(
    family, release_case, monkeypatch, engine, source_kind
):
    monkeypatch.setattr(settings, "SCORING_ENGINE", engine)
    activity_id, _ = release_case
    source = stored_attempt(family, activity_id)
    measurement = (
        admin.table("measurement")
        .update(
            {
                "spacing_score": None,
                "slant_score": None,
                "letter_formation_score": 73 if source_kind == "calibrated" else None,
            }
        )
        .eq("submission_id", source["id"])
        .execute()
        .data[0]
    )
    manual = manual_rubric(family, source["id"]) if source_kind == "manual_fallback" else None
    expected = resolve_recorded_score(measurement, manual)
    recorded = db_value(
        "select row_to_json(r) from writewise_internal.growth_recorded_rubric($1) r",
        source["id"],
    )
    if expected is None:
        assert recorded is None
        return
    row = json.loads(recorded, parse_float=Decimal)
    assert row["source"] == expected.source
    assert row["composite"] == pytest.approx(expected.composite, abs=Decimal("0.000001"))
    scores = measurement if expected.source == "calibrated" else manual
    for criterion in CRITERIA:
        assert row[f"{criterion}_score"] == scores[f"{criterion}_score"]
