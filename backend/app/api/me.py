from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field, field_validator

from app.auth import CurrentUserDep
from app.db import DbDep
from app.profiles import CurrentProfileDep

router = APIRouter(prefix="/api/v1", tags=["auth"])


class MeResponse(BaseModel):
    id: UUID
    email: str | None = None


@router.get("/me")
def me(current_user: CurrentUserDep, response: Response) -> MeResponse:
    response.headers["Cache-Control"] = "no-store"
    return MeResponse(id=current_user.id, email=current_user.email)


class ProfileResponse(BaseModel):
    id: UUID
    display_name: str


class ProfileUpdate(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)

    @field_validator("display_name")
    @classmethod
    def display_name_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be blank")
        return value


@router.get("/profile")
def get_profile(profile: CurrentProfileDep) -> ProfileResponse:
    return ProfileResponse(id=profile.id, display_name=profile.display_name)


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdate, db: DbDep, profile: CurrentProfileDep
) -> ProfileResponse:
    profile.display_name = payload.display_name
    db.commit()
    return ProfileResponse(id=profile.id, display_name=profile.display_name)
