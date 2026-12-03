from pathlib import Path

import pytest

from app.api.deps import get_current_parent, get_current_user
from app.core.supabase import supabase_client
from app.main import app

AVATAR_DIR = Path(__file__).resolve().parents[3] / "frontend" / "public"


def test_avatar_catalog(client):
    response = client.get("/api/avatars")
    assert response.status_code == 200
    catalog = response.json()
    assert 15 <= len(catalog) <= 20
    assert len({entry["slug"] for entry in catalog}) == len(catalog)
    assert len({entry["label"] for entry in catalog}) == len(catalog)
    assert "pencil-pal" in {entry["slug"] for entry in catalog}
    for entry in catalog:
        assert set(entry) == {"slug", "label", "path"}
        assert entry["label"].strip()
        assert entry["path"] == f"/avatars/{entry['slug']}.svg"
        assert (AVATAR_DIR / entry["path"].lstrip("/")).is_file()
    assert client.get("/api/avatars").json() == catalog


@pytest.fixture
def parent_avatar_client(client, monkeypatch):
    parent_id = supabase_client.table("parent").select("id").limit(1).execute().data[0]["id"]

    def current_parent():
        return {"sub": parent_id, "role": "parent"}

    monkeypatch.setitem(app.dependency_overrides, get_current_user, current_parent)
    monkeypatch.setitem(app.dependency_overrides, get_current_parent, current_parent)
    return client, parent_id


@pytest.fixture
def avatar_student():
    student = (
        supabase_client.table("student")
        .insert({"full_name": "Test Avatar Student", "section": "Section - Test"})
        .execute()
        .data[0]
    )
    yield student["id"]
    supabase_client.table("student").delete().eq("id", student["id"]).execute()


@pytest.fixture
def linked_avatar_student(parent_avatar_client, avatar_student):
    _, parent_id = parent_avatar_client
    supabase_client.table("student_parent").insert(
        {"parent_id": parent_id, "student_id": avatar_student}
    ).execute()
    return avatar_student


def test_parent_updates_linked_child_avatar(parent_avatar_client, linked_avatar_student):
    client, _ = parent_avatar_client
    url = f"/api/students/{linked_avatar_student}/avatar"
    for avatar_id in ("pencil-pal", "auto"):
        response = client.patch(url, json={"avatar_id": avatar_id})
        assert response.status_code == 200
        assert response.json() == {"id": linked_avatar_student, "avatar_id": avatar_id}
        student = (
            supabase_client.table("student")
            .select("avatar_id")
            .eq("id", linked_avatar_student)
            .single()
            .execute()
        )
        assert student.data["avatar_id"] == avatar_id


def test_parent_cannot_update_unlinked_child_avatar(parent_avatar_client, avatar_student):
    client, _ = parent_avatar_client
    response = client.patch(
        f"/api/students/{avatar_student}/avatar", json={"avatar_id": "pencil-pal"}
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_parent_avatar_update_rejects_extra_fields(parent_avatar_client, linked_avatar_student):
    client, _ = parent_avatar_client
    response = client.patch(
        f"/api/students/{linked_avatar_student}/avatar",
        json={"avatar_id": "pencil-pal", "full_name": "Changed"},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
