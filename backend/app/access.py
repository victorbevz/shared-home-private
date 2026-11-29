from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select

from app.db import DbDep
from app.models import Membership
from app.profiles import CurrentProfileDep


def get_membership(
    db: DbDep,
    profile: CurrentProfileDep,
    home_id: UUID,
    for_update: bool = False,
) -> Membership | None:
    query = select(Membership).where(
        Membership.home_id == home_id, Membership.user_id == profile.id
    )
    if for_update:
        query = query.with_for_update()
    return db.execute(query).scalar_one_or_none()


def require_membership(
    db: DbDep, profile: CurrentProfileDep, home_id: UUID
) -> Membership:
    membership = get_membership(db, profile, home_id)
    if membership is None or not membership.is_active:
        raise HTTPException(status_code=404, detail="Home not found.")
    return membership


def require_owner(db: DbDep, profile: CurrentProfileDep, home_id: UUID) -> Membership:
    membership = require_membership(db, profile, home_id)
    if membership.role != "owner":
        raise HTTPException(status_code=403, detail="Owner permission required.")
    return membership
