import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select

from app.access import get_membership, require_membership, require_owner
from app.db import DbDep
from app.models import Home, Invite, Membership, Profile
from app.money import net_for
from app.profiles import CurrentProfileDep

router = APIRouter(prefix="/api/v1", tags=["homes"])

INVITE_TTL = timedelta(days=7)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _not_blank(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("must not be blank")
    return value


class HomeCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    currency: str | None = Field(default=None, max_length=8)
    time_zone: str | None = Field(default=None, max_length=64)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        return _not_blank(value)


class HomeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    currency: str | None = Field(default=None, max_length=8)
    time_zone: str | None = Field(default=None, max_length=64)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str | None) -> str | None:
        return value if value is None else _not_blank(value)


class HomeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    currency: str
    time_zone: str


class HomeListResponse(BaseModel):
    items: list[HomeResponse]
    next_cursor: str | None = None


class MemberResponse(BaseModel):
    id: UUID
    user_id: UUID
    display_name: str
    role: str
    is_active: bool


class MemberListResponse(BaseModel):
    items: list[MemberResponse]
    next_cursor: str | None = None


class InviteCreate(BaseModel):
    ttl_hours: int | None = Field(default=None, ge=1, le=720)


class InviteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    home_id: UUID
    token: str | None = None
    expires_at: datetime
    revoked_at: datetime | None = None
    redeemed_at: datetime | None = None
    created_at: datetime


class InviteListResponse(BaseModel):
    items: list[InviteResponse]
    next_cursor: str | None = None


class InviteAccept(BaseModel):
    token: str = Field(min_length=1)


@router.get("/homes")
def list_homes(
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: str | None = None,
) -> HomeListResponse:
    query = (
        select(Home)
        .join(Membership, Membership.home_id == Home.id)
        .where(Membership.user_id == profile.id, Membership.is_active.is_(True))
        .order_by(Home.id)
    )
    if cursor:
        query = query.where(Home.id > UUID(cursor))
    homes = db.execute(query.limit(limit + 1)).scalars().all()
    return HomeListResponse(
        items=[HomeResponse.model_validate(home) for home in homes[:limit]],
        next_cursor=str(homes[limit - 1].id) if len(homes) > limit else None,
    )


@router.post("/homes", status_code=201)
def create_home(payload: HomeCreate, db: DbDep, profile: CurrentProfileDep) -> HomeResponse:
    home = Home(
        id=uuid4(),
        name=payload.name,
        currency=payload.currency or "PLN",
        time_zone=payload.time_zone or "Europe/Warsaw",
    )
    db.add(home)
    db.add(
        Membership(
            id=uuid4(),
            home_id=home.id,
            user_id=profile.id,
            role="owner",
            is_active=True,
        )
    )
    db.commit()
    return HomeResponse.model_validate(home)


@router.get("/homes/{home_id}")
def get_home(home_id: UUID, db: DbDep, profile: CurrentProfileDep) -> HomeResponse:
    require_membership(db, profile, home_id)
    home = db.get(Home, home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")
    return HomeResponse.model_validate(home)


@router.patch("/homes/{home_id}")
def update_home(
    home_id: UUID, payload: HomeUpdate, db: DbDep, profile: CurrentProfileDep
) -> HomeResponse:
    require_owner(db, profile, home_id)
    home = db.get(Home, home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")
    for field in ("name", "currency", "time_zone"):
        value = getattr(payload, field)
        if value is not None:
            setattr(home, field, value)
    db.commit()
    return HomeResponse.model_validate(home)


@router.get("/homes/{home_id}/members")
def list_members(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: str | None = None,
) -> MemberListResponse:
    require_membership(db, profile, home_id)
    query = (
        select(Membership, Profile)
        .join(Profile, Profile.id == Membership.user_id)
        .where(Membership.home_id == home_id, Membership.is_active.is_(True))
        .order_by(Membership.id)
    )
    if cursor:
        query = query.where(Membership.id > UUID(cursor))
    rows = db.execute(query.limit(limit + 1)).all()
    items = [
        MemberResponse(
            id=membership.id,
            user_id=profile_row.id,
            display_name=profile_row.display_name,
            role=membership.role,
            is_active=membership.is_active,
        )
        for membership, profile_row in rows[:limit]
    ]
    return MemberListResponse(
        items=items,
        next_cursor=str(rows[limit - 1][0].id) if len(rows) > limit else None,
    )


@router.delete("/homes/{home_id}/members/{member_id}", status_code=204)
def remove_member(
    home_id: UUID, member_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> None:
    require_owner(db, profile, home_id)
    membership = get_membership_by_user(db, home_id, member_id)
    if membership is None:
        raise HTTPException(status_code=404, detail="Member not found.")
    if membership.role == "owner":
        raise HTTPException(status_code=409, detail="The owner cannot be removed.")
    membership.is_active = False
    db.commit()


@router.post("/homes/{home_id}/leave", status_code=204)
def leave_home(home_id: UUID, db: DbDep, profile: CurrentProfileDep) -> None:
    membership = require_membership(db, profile, home_id)
    if membership.role == "owner":
        raise HTTPException(status_code=409, detail="The owner cannot leave the home.")
    if net_for(db, home_id, profile.id) != 0:
        raise HTTPException(status_code=409, detail="Settle balances before leaving.")
    membership.is_active = False
    db.commit()


@router.get("/homes/{home_id}/invites")
def list_invites(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: str | None = None,
) -> InviteListResponse:
    require_owner(db, profile, home_id)
    query = select(Invite).where(Invite.home_id == home_id).order_by(Invite.id)
    if cursor:
        query = query.where(Invite.id > UUID(cursor))
    invites = db.execute(query.limit(limit + 1)).scalars().all()
    return InviteListResponse(
        items=[InviteResponse.model_validate(invite) for invite in invites[:limit]],
        next_cursor=str(invites[limit - 1].id) if len(invites) > limit else None,
    )


@router.post("/homes/{home_id}/invites", status_code=201)
def create_invite(
    home_id: UUID, payload: InviteCreate, db: DbDep, profile: CurrentProfileDep
) -> InviteResponse:
    require_owner(db, profile, home_id)
    token = secrets.token_urlsafe(32)
    invite = Invite(
        id=uuid4(),
        home_id=home_id,
        token_hash=_token_hash(token),
        created_by=profile.id,
        expires_at=datetime.now(timezone.utc)
        + (timedelta(hours=payload.ttl_hours) if payload.ttl_hours else INVITE_TTL),
    )
    db.add(invite)
    db.commit()
    return InviteResponse.model_validate(invite).model_copy(update={"token": token})


@router.delete("/homes/{home_id}/invites/{invite_id}", status_code=204)
def revoke_invite(
    home_id: UUID, invite_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> None:
    require_owner(db, profile, home_id)
    invite = db.execute(
        select(Invite).where(Invite.id == invite_id, Invite.home_id == home_id)
    ).scalar_one_or_none()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    invite.revoked_at = datetime.now(timezone.utc)
    db.commit()


@router.post("/invites/accept")
def accept_invite(
    payload: InviteAccept, db: DbDep, profile: CurrentProfileDep
) -> HomeResponse:
    invite = db.execute(
        select(Invite).where(Invite.token_hash == _token_hash(payload.token)).with_for_update()
    ).scalar_one_or_none()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    now = datetime.now(timezone.utc)
    if invite.revoked_at or invite.redeemed_at or invite.expires_at <= now:
        raise HTTPException(status_code=409, detail="Invitation is no longer valid.")

    membership = get_membership(db, profile, invite.home_id, for_update=True)
    if membership is None:
        db.add(
            Membership(
                id=uuid4(),
                home_id=invite.home_id,
                user_id=profile.id,
                role="member",
                is_active=True,
            )
        )
    else:
        membership.is_active = True
    invite.redeemed_at = now
    db.commit()

    home = db.get(Home, invite.home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")
    return HomeResponse.model_validate(home)


def get_membership_by_user(
    db: DbDep, home_id: UUID, user_id: UUID
) -> Membership | None:
    return db.execute(
        select(Membership).where(
            Membership.home_id == home_id, Membership.user_id == user_id
        )
    ).scalar_one_or_none()
