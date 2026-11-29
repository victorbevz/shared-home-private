from typing import Annotated

from fastapi import Depends
from sqlalchemy.dialects.postgresql import insert

from app.auth import CurrentUserDep
from app.db import DbDep
from app.models import Profile


def ensure_profile(db: DbDep, current_user: CurrentUserDep) -> Profile:
    profile = db.get(Profile, current_user.id)
    if profile is None:
        display_name = (
            current_user.email.split("@", 1)[0] if current_user.email else str(current_user.id)
        )
        if not display_name.strip():
            display_name = str(current_user.id)
        db.execute(
            insert(Profile)
            .values(id=current_user.id, display_name=display_name)
            .on_conflict_do_nothing(index_elements=["id"])
        )
        db.commit()
        profile = db.get(Profile, current_user.id)
        if profile is None:
            raise RuntimeError("Profile creation did not produce a row.")
    return profile


CurrentProfileDep = Annotated[Profile, Depends(ensure_profile)]
