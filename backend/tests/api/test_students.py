import uuid

import pytest

from app.core.supabase import supabase_client
from tests.conftest import TEST_TEACHER_ID


@pytest.fixture
def cleanup_sections():
    section_ids = []
    yield section_ids
    for section_id in section_ids:
        supabase_client.table("section").delete().eq("id", section_id).execute()


# To clean up students created during the test
@pytest.fixture
def cleanup_students(cleanup_sections):
    student_ids = []
    yield student_ids
    for sid in student_ids:
        # Delete student, which cascades to teacher_student
        supabase_client.table("student").delete().eq("id", sid).execute()


@pytest.fixture
def confirmed_parent():
    """Create a temporary confirmed parent user in auth for testing existing parent links."""
    test_email = f"confirmed_parent_{uuid.uuid4().hex[:8]}@example.com"
    user_res = supabase_client.auth.admin.create_user(
        {
            "email": test_email,
            "email_confirm": True,
            "user_metadata": {
                "role": "parent",
                "full_name": "Confirmed Test Parent",
            },
        }
    )
    user_id = str(user_res.user.id)
    # Ensure profile row exists in public.parent
    supabase_client.table("parent").upsert(
        {"id": user_id, "full_name": "Confirmed Test Parent", "email": test_email}
    ).execute()

    yield {"id": user_id, "email": test_email}

    # Cleanup
    supabase_client.table("student_parent").delete().eq("parent_id", user_id).execute()
    supabase_client.table("parent").delete().eq("id", user_id).execute()
    try:
        supabase_client.auth.admin.delete_user(user_id)
    except Exception:
        pass


def test_create_student(client, cleanup_students):
    payload = {"full_name": "Test Student Python", "section": "Section - Test"}
    response = client.post("/api/students", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert "id" in data
    assert data["full_name"] == payload["full_name"]
    assert data["section"] == payload["section"]
    assert data["parent_email"] is None
    assert data["parent_invited"] is False

    # Store ID for cleanup
    student_id = data["id"]
    cleanup_students.append(student_id)
    assert data["avatar_id"] == "auto"

    # Verify the link exists
    res = (
        supabase_client.table("teacher_student")
        .select("*")
        .eq("student_id", student_id)
        .eq("teacher_id", TEST_TEACHER_ID)
        .execute()
    )
    assert len(res.data) == 1


def test_create_student_with_selected_avatar(client, cleanup_students):
    response = client.post(
        "/api/students",
        json={
            "full_name": "Student With Avatar",
            "section": "Section - Test",
            "avatar_id": "pencil-pal",
        },
    )
    assert response.status_code == 200
    student_id = response.json()["id"]
    cleanup_students.append(student_id)
    assert response.json()["avatar_id"] == "pencil-pal"
    student = (
        supabase_client.table("student")
        .select("avatar_id")
        .eq("id", student_id)
        .single()
        .execute()
    )
    assert student.data["avatar_id"] == "pencil-pal"


def test_update_student_avatar_only(client, cleanup_students, confirmed_parent):
    response = client.post(
        "/api/students",
        json={
            "full_name": "Linked Student With Avatar",
            "section": "Section - Test",
            "parent_email": confirmed_parent["email"],
        },
    )
    assert response.status_code == 200
    before = response.json()
    student_id = before["id"]
    cleanup_students.append(student_id)

    response = client.patch(f"/api/students/{student_id}", json={"avatar_id": "pencil-pal"})
    assert response.status_code == 200
    after = response.json()
    assert after["avatar_id"] == "pencil-pal"
    assert after["parent_invited"] is False
    for field in ("full_name", "section", "parent_email", "parent_status"):
        assert after[field] == before[field]


@pytest.mark.parametrize(
    ("avatar_id", "status", "code"),
    [("unknown", 400, "INVALID_AVATAR"), (None, 422, "VALIDATION_ERROR")],
)
def test_invalid_avatar_preserves_student_section_and_parent_link(
    client, cleanup_students, cleanup_sections, confirmed_parent, avatar_id, status, code
):
    response = client.post(
        "/api/students",
        json={
            "full_name": "Linked Student",
            "section": "Section - Test",
            "parent_email": confirmed_parent["email"],
        },
    )
    assert response.status_code == 200
    student_id = response.json()["id"]
    cleanup_students.append(student_id)

    students = supabase_client.table("student")
    fields = "section, section_id, parent_email, parent_status"
    before = students.select(fields).eq("id", student_id).single().execute().data
    unused_section = f"Unused Section {uuid.uuid4().hex[:8]}"
    response = client.patch(
        f"/api/students/{student_id}",
        json={"avatar_id": avatar_id, "section": unused_section, "parent_email": None},
    )
    new_section = (
        supabase_client.table("section")
        .select("id")
        .eq("teacher_id", TEST_TEACHER_ID)
        .eq("name", unused_section)
        .execute()
    ).data
    cleanup_sections.extend(section["id"] for section in new_section)

    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert students.select(fields).eq("id", student_id).single().execute().data == before
    assert not new_section
    parents = (
        supabase_client.table("student_parent")
        .select("parent_id")
        .eq("student_id", student_id)
        .execute()
    )
    assert parents.data == [{"parent_id": confirmed_parent["id"]}]


def test_create_student_with_parent_email(client, cleanup_students):
    payload = {
        "full_name": "Test Student With Parent",
        "section": "Section - Parent",
        "parent_email": "parent_test_student@example.com",
    }
    response = client.post("/api/students", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert "id" in data
    assert data["full_name"] == payload["full_name"]
    assert data["section"] == payload["section"]
    assert data["parent_email"] == "parent_test_student@example.com"

    student_id = data["id"]
    cleanup_students.append(student_id)

    # Verify directly in DB
    res = supabase_client.table("student").select("parent_email").eq("id", student_id).execute()
    assert len(res.data) == 1
    assert res.data[0]["parent_email"] == "parent_test_student@example.com"


def test_update_student(client, cleanup_students):
    # 1. Create a student to update
    payload = {"full_name": "To Be Updated", "section": "Section - A"}
    create_res = client.post("/api/students", json=payload)
    student_id = create_res.json()["id"]
    cleanup_students.append(student_id)

    # 2. Update it
    update_payload = {"full_name": "Updated Name", "section": "Section - B"}
    response = client.patch(f"/api/students/{student_id}", json=update_payload)
    assert response.status_code == 200
    data = response.json()
    assert data["full_name"] == "Updated Name"
    assert data["section"] == "Section - B"
    assert data["parent_email"] is None


def test_update_student_parent_email(client, cleanup_students):
    # 1. Create a student
    payload = {"full_name": "Student Parent Edit", "section": "Section - C"}
    create_res = client.post("/api/students", json=payload)
    student_id = create_res.json()["id"]
    cleanup_students.append(student_id)

    # 2. Add parent email
    update_payload = {"parent_email": "updated_parent@example.com"}
    response = client.patch(f"/api/students/{student_id}", json=update_payload)
    assert response.status_code == 200
    data = response.json()
    assert data["parent_email"] == "updated_parent@example.com"

    # 3. Clear parent email by passing empty string
    clear_payload = {"parent_email": ""}
    response2 = client.patch(f"/api/students/{student_id}", json=clear_payload)
    assert response2.status_code == 200
    data2 = response2.json()
    assert data2["parent_email"] is None

    # Verify directly in DB
    res = supabase_client.table("student").select("parent_email").eq("id", student_id).execute()
    assert len(res.data) == 1
    assert res.data[0]["parent_email"] is None

    # 4. Re-add email, then test clearing parent email with null (as sent by frontend)
    client.patch(f"/api/students/{student_id}", json={"parent_email": "another_parent@example.com"})
    res_readd = (
        supabase_client.table("student").select("parent_email").eq("id", student_id).execute()
    )
    assert res_readd.data[0]["parent_email"] == "another_parent@example.com"

    null_clear_response = client.patch(f"/api/students/{student_id}", json={"parent_email": None})
    assert null_clear_response.status_code == 200
    null_data = null_clear_response.json()
    assert null_data["parent_email"] is None
    assert null_data["parent_status"] is None

    res_null = (
        supabase_client.table("student")
        .select("parent_email, parent_status")
        .eq("id", student_id)
        .execute()
    )
    assert res_null.data[0]["parent_email"] is None
    assert res_null.data[0]["parent_status"] is None



def test_update_student_not_found(client):
    # Try updating a non-existent student or one not on the roster
    fake_id = "00000000-0000-0000-0000-000000000000"
    response = client.patch(f"/api/students/{fake_id}", json={"full_name": "Should Fail"})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_remove_student_link(client, cleanup_students):
    # 1. Create a student
    create_res = client.post(
        "/api/students", json={"full_name": "To Be Removed", "section": "Section - C"}
    )
    student_id = create_res.json()["id"]
    cleanup_students.append(student_id)

    # 2. Delete the link
    response = client.delete(f"/api/students/{student_id}/teacher-link")
    assert response.status_code == 200

    # 3. Verify link is gone
    res = (
        supabase_client.table("teacher_student")
        .select("*")
        .eq("student_id", student_id)
        .eq("teacher_id", TEST_TEACHER_ID)
        .execute()
    )
    assert len(res.data) == 0

    # 4. Try deleting it again -> should be 404
    response2 = client.delete(f"/api/students/{student_id}/teacher-link")
    assert response2.status_code == 404


def test_create_student_with_existing_parent_email(client, cleanup_students, confirmed_parent):
    payload = {
        "full_name": "Sibling of Stephen",
        "section": "Section - Sibling",
        "parent_email": confirmed_parent["email"],
    }
    response = client.post("/api/students", json=payload)
    assert response.status_code == 200
    data = response.json()
    student_id = data["id"]
    cleanup_students.append(student_id)

    assert data["parent_invited"] is True
    assert data["parent_invite_error"] is None
    assert data["parent_status"] == "active"

    # Verify student_parent link in DB
    sp_res = (
        supabase_client.table("student_parent").select("*").eq("student_id", student_id).execute()
    )
    assert len(sp_res.data) == 1
    assert sp_res.data[0]["parent_id"] == confirmed_parent["id"]


def test_update_student_clear_parent_email_unlinks_parent(
    client, cleanup_students, confirmed_parent
):
    # 1. Create student linked to parent
    payload = {
        "full_name": "Linked Student",
        "section": "Section - Linked",
        "parent_email": confirmed_parent["email"],
    }
    create_res = client.post("/api/students", json=payload)
    student_id = create_res.json()["id"]
    cleanup_students.append(student_id)

    # Verify student_parent link exists
    sp_before = (
        supabase_client.table("student_parent").select("*").eq("student_id", student_id).execute()
    )
    assert len(sp_before.data) == 1

    # 2. Clear parent email via PATCH with null
    patch_res = client.patch(f"/api/students/{student_id}", json={"parent_email": None})
    assert patch_res.status_code == 200
    data = patch_res.json()
    assert data["parent_email"] is None
    assert data["parent_status"] is None

    # Verify student_parent link was deleted
    sp_after = (
        supabase_client.table("student_parent").select("*").eq("student_id", student_id).execute()
    )
    assert len(sp_after.data) == 0



def test_resend_parent_invite(client, cleanup_students, confirmed_parent):
    # 1. Create student with parent email
    payload = {
        "full_name": "Resend Test Student",
        "section": "Section - Resend",
        "parent_email": confirmed_parent["email"],
    }
    create_res = client.post("/api/students", json=payload)
    student_id = create_res.json()["id"]
    cleanup_students.append(student_id)

    # 2. Resend invite
    resend_res = client.post(f"/api/students/{student_id}/resend-invite")
    assert resend_res.status_code == 200
    resend_data = resend_res.json()
    assert resend_data["success"] is True
    assert resend_data["student_id"] == student_id
    assert resend_data["parent_status"] == "active"

    # 3. Resend for student without parent email -> 400
    no_email_payload = {"full_name": "No Email Student", "section": "Section - X"}
    no_email_res = client.post("/api/students", json=no_email_payload)
    no_email_id = no_email_res.json()["id"]
    cleanup_students.append(no_email_id)

    resend_fail_res = client.post(f"/api/students/{no_email_id}/resend-invite")
    assert resend_fail_res.status_code == 400
    assert resend_fail_res.json()["error"]["code"] == "BAD_REQUEST"

    # 4. Resend for non-existent student -> 404
    fake_id = "00000000-0000-0000-0000-000000000000"
    resend_404_res = client.post(f"/api/students/{fake_id}/resend-invite")
    assert resend_404_res.status_code == 404
    assert resend_404_res.json()["error"]["code"] == "NOT_FOUND"
