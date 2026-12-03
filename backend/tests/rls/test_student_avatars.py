import asyncio
import os

import asyncpg
import pytest
from postgrest.exceptions import APIError

from app.core.supabase import supabase_client as admin
from tests.rls.notification_support import db_value, wait_for_database_lock


@pytest.mark.parametrize(
    ("identity", "visible_students"),
    [
        ("teacher_client", (0, 1, 2)),
        ("parent_client", (0, 1)),
        ("other_teacher_client", ()),
        ("other_parent_client", (2,)),
    ],
)
def test_avatar_reads_are_scoped_to_roster_or_linked_children(family, identity, visible_students):
    student_ids = family["students"]
    result = (
        family[identity].table("student").select("id, avatar_id").in_("id", student_ids).execute()
    )
    assert {row["id"]: row["avatar_id"] for row in result.data} == {
        student_ids[index]: "auto" for index in visible_students
    }


@pytest.mark.parametrize("identity", ["parent_client", "teacher_client"])
def test_signed_in_browser_cannot_update_avatar_directly(family, identity):
    student_id = family["students"][0]
    try:
        result = (
            family[identity]
            .table("student")
            .update({"avatar_id": "pencil-pal"})
            .eq("id", student_id)
            .execute()
        )
    except APIError as exc:
        assert exc.code == "42501"
    else:
        assert result.data == []
    assert db_value("select avatar_id from public.student where id=$1", student_id) == "auto"


@pytest.mark.parametrize("role", ["anon", "authenticated", "service_role"])
def test_parent_avatar_rpc_is_service_role_only(role):
    assert db_value(
        "select has_function_privilege($1, 'public.update_linked_student_avatar(uuid,uuid,text)', "
        "'execute')",
        role,
    ) is (role == "service_role")


def test_service_role_rpc_requires_current_parent_link(family, second_parent):
    student_id = family["students"][0]
    parent_id = second_parent["id"]
    args = {"target_student_id": student_id, "actor_id": parent_id, "selected_avatar": "pencil-pal"}
    assert admin.rpc("update_linked_student_avatar", args).execute().data == [
        {"id": student_id, "avatar_id": "pencil-pal"}
    ]
    try:
        admin.table("student_parent").delete().match(
            {"student_id": student_id, "parent_id": parent_id}
        ).execute()
        assert admin.rpc(
            "update_linked_student_avatar", {**args, "selected_avatar": "auto"}
        ).execute().data == []
        assert (
            db_value("select avatar_id from public.student where id=$1", student_id)
            == "pencil-pal"
        )
    finally:
        admin.table("student").update({"avatar_id": "auto"}).eq("id", student_id).execute()


def test_avatar_update_waits_for_parent_link_revocation(family, second_parent):
    student_id = family["students"][0]
    parent_id = second_parent["id"]

    async def exercise():
        async with asyncpg.create_pool(
            os.environ["SUPABASE_DB_URL"], min_size=2, max_size=2
        ) as pool:
            async with pool.acquire() as owner, pool.acquire() as writer:
                async with writer.transaction():
                    await writer.execute("set local role service_role")
                    write = None
                    try:
                        async with owner.transaction():
                            await owner.execute(
                                "delete from public.student_parent "
                                "where student_id=$1 and parent_id=$2",
                                student_id,
                                parent_id,
                            )
                            write = asyncio.create_task(
                                writer.fetch(
                                    "select * from public.update_linked_student_avatar($1,$2,$3)",
                                    student_id,
                                    parent_id,
                                    "pencil-pal",
                                )
                            )
                            await wait_for_database_lock(owner, writer.get_server_pid())
                        assert await asyncio.wait_for(write, timeout=10) == []
                    finally:
                        if write is not None and not write.done():
                            write.cancel()
                            await asyncio.gather(write, return_exceptions=True)

    asyncio.run(exercise())
    assert db_value("select avatar_id from public.student where id=$1", student_id) == "auto"
