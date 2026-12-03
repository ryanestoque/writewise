"""Growth badge storage, browser role boundaries, and notification payloads."""

import os
from uuid import uuid4

import pytest
from postgrest.exceptions import APIError
from supabase import create_client

from app.core.supabase import supabase_client as admin
from tests.rls.gradebook_support import stored_attempt
from tests.rls.notification_support import db_value


@pytest.fixture
def award(family):
    student_id = family["students"][0]
    row = (
        admin.table("student_badge")
        .insert({"student_id": student_id, "badge_type": "first_steps"})
        .execute()
        .data[0]
    )
    try:
        yield row
    finally:
        db_value(
            "with deleted as (delete from public.student_badge where id=$1 returning 1) "
            "select count(*) from deleted",
            row["id"],
        )


@pytest.mark.parametrize(
    ("identity", "visible"),
    [
        ("teacher_client", True),
        ("parent_client", True),
        ("other_teacher_client", False),
        ("other_parent_client", False),
    ],
)
def test_badge_reads_follow_current_student_relationships(family, award, identity, visible):
    data = family[identity].table("student_badge").select("id").eq("id", award["id"]).execute().data
    assert data == ([{"id": award["id"]}] if visible else [])


def test_anonymous_cannot_read_badges(award):
    anon = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_ANON_KEY"])
    with pytest.raises(APIError) as error:
        anon.table("student_badge").select("id").eq("id", award["id"]).execute()
    assert error.value.code == "42501"


@pytest.mark.parametrize("identity", ["teacher_client", "parent_client"])
@pytest.mark.parametrize("operation", ["insert", "update", "delete"])
def test_browser_roles_cannot_write_badges(family, award, identity, operation):
    table = family[identity].table("student_badge")
    with pytest.raises(APIError) as error:
        if operation == "insert":
            table.insert({"student_id": award["student_id"], "badge_type": "on_a_roll"}).execute()
        elif operation == "update":
            table.update({"badge_type": "on_a_roll"}).eq("id", award["id"]).execute()
        else:
            table.delete().eq("id", award["id"]).execute()
    assert error.value.code == "42501"


def test_student_can_only_earn_a_badge_once(award):
    with pytest.raises(APIError) as error:
        admin.table("student_badge").insert(
            {"student_id": award["student_id"], "badge_type": award["badge_type"]}
        ).execute()
    assert error.value.code == "23505"


def test_deleting_triggering_submission_preserves_award(family, assigned_activity, award):
    source = stored_attempt(family, assigned_activity["id"], measured=False)
    db_value(
        "update public.student_badge set triggered_by_submission_id=$2 where id=$1 returning id",
        award["id"],
        source["id"],
    )
    admin.table("submission").delete().eq("id", source["id"]).execute()
    row = (
        admin.table("student_badge")
        .select("badge_type,triggered_by_submission_id")
        .eq("id", award["id"])
        .single()
        .execute()
        .data
    )
    assert row == {"badge_type": "first_steps", "triggered_by_submission_id": None}


def notice_payload(family, activity_id, event_type, **fields):
    return {
        "recipient_id": family["parent"],
        "activity_id": activity_id,
        "student_id": family["students"][0],
        "type": event_type,
        "dedupe_key": f"badge-contract:{uuid4()}",
        **fields,
    }


@pytest.mark.parametrize(
    ("event_type", "needs_submission", "badge_type", "valid"),
    [
        ("badge_earned", False, "first_steps", True),
        ("badge_earned", False, None, False),
        ("badge_earned", True, "first_steps", False),
        ("activity_assigned", False, "first_steps", False),
        ("comment_posted", True, None, True),
        ("comment_posted", False, None, False),
        ("score_released", True, None, True),
        ("score_released", False, None, True),
    ],
)
def test_notification_requires_badge_payload_only_for_badge_events(
    family, assigned_activity, comment_submission, event_type, needs_submission, badge_type, valid
):
    payload = notice_payload(
        family,
        assigned_activity["id"],
        event_type,
        badge_type=badge_type,
        submission_id=comment_submission["id"] if needs_submission else None,
        comment_version=1 if event_type == "comment_posted" else None,
    )
    if not valid:
        with pytest.raises(APIError) as error:
            admin.table("notification").insert(payload).execute()
        assert error.value.code == "23514"
        return
    row = admin.table("notification").insert(payload).execute().data[0]
    assert row["badge_type"] == badge_type
    assert row["submission_id"] == payload["submission_id"]


def test_badge_notification_helper_dedupes_and_keeps_delivery_in_app(family, assigned_activity):
    event_key = f"badge-helper:{uuid4()}"
    query = """
        select writewise_internal.put_notification(
          $1, 'badge_earned', $2, $3, null, $4, 'first_steps'
        )
    """
    params = (family["parent"], assigned_activity["id"], family["students"][0], event_key)
    notice_id = db_value(query, *params)
    assert notice_id is not None
    assert db_value(query, *params) is None

    rows = (
        family["parent_client"]
        .table("notification")
        .select("type,badge_type,submission_id")
        .eq("id", str(notice_id))
        .execute()
        .data
    )
    assert rows == [{"type": "badge_earned", "badge_type": "first_steps", "submission_id": None}]
    assert (
        db_value("select count(*) from public.email_outbox where notification_id=$1", notice_id)
        == 0
    )


@pytest.mark.parametrize(
    "signature",
    [
        "uuid,public.notification_type,uuid,uuid,uuid,text",
        "uuid,public.notification_type,uuid,uuid,uuid,text,public.badge_type",
    ],
)
def test_notification_helper_signatures_remain_service_role_only(signature):
    helper = f"writewise_internal.put_notification({signature})"
    for role in ("anon", "authenticated", "service_role"):
        has_execute = db_value(
            "select has_function_privilege($1::name, $2::text, 'EXECUTE')", role, helper
        )
        assert has_execute is (role == "service_role")
