from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.api.deps import get_current_user

router = APIRouter()


class AvatarOption(BaseModel):
    slug: str
    label: str
    path: str


class AvatarErrorDetail(BaseModel):
    code: str
    message: str
    details: dict[str, object]


class AvatarErrorResponse(BaseModel):
    error: AvatarErrorDetail


# Preserve this order for students whose avatar is selected automatically.
AVATAR_CATALOG = tuple(
    AvatarOption(slug=slug, label=label, path=f"/avatars/{slug}.svg")
    for slug, label in (
        ("pencil-pal", "Pencil Pal"),
        ("pen-buddy", "Pen Buddy"),
        ("ink-drop", "Ink Drop"),
        ("eraser-buddy", "Eraser Buddy"),
        ("notebook-pal", "Notebook Pal"),
        ("quill-friend", "Quill Friend"),
        ("marker-mate", "Marker Mate"),
        ("paperclip-pal", "Paperclip Pal"),
        ("ruler-buddy", "Ruler Buddy"),
        ("highlighter-pal", "Highlighter Pal"),
        ("sticky-note", "Sticky Note"),
        ("sharpening-buddy", "Sharpening Buddy"),
        ("crayon-pal", "Crayon Pal"),
        ("ink-bottle", "Ink Bottle"),
        ("worksheet-pal", "Worksheet Pal"),
        ("brush-pen", "Brush Pen"),
    )
)
AVATAR_IDS = frozenset(avatar.slug for avatar in AVATAR_CATALOG) | {"auto"}


def validate_avatar_id(avatar_id: str) -> None:
    if avatar_id not in AVATAR_IDS:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "INVALID_AVATAR",
                "message": "Choose an available avatar.",
                "details": {},
            },
        )


@router.get(
    "",
    dependencies=[Depends(get_current_user)],
    responses={401: {"model": AvatarErrorResponse}},
)
def list_avatars() -> tuple[AvatarOption, ...]:
    return AVATAR_CATALOG
