import hashlib
import json
from collections import defaultdict
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select, text

from app.db import DbDep
from app.models import (
    Expense,
    ExpenseReversal,
    ExpenseShare,
    IdempotencyRecord,
    Membership,
    Profile,
    Settlement,
)


def require_idempotency_key(
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
) -> str:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(status_code=422, detail="Idempotency-Key header is required.")
    return idempotency_key.strip()


IdempotencyKeyDep = Annotated[str, Depends(require_idempotency_key)]


def lock_home(db: DbDep, home_id: UUID) -> None:
    db.execute(text("select id from homes where id = :home_id for update"), {"home_id": home_id})


def equal_split(total: int, user_ids: list[UUID]) -> dict[UUID, int]:
    if not user_ids:
        raise ValueError("At least one participant is required.")
    ordered = sorted(user_ids)
    base, remainder = divmod(total, len(ordered))
    return {
        user_id: base + (1 if index < remainder else 0)
        for index, user_id in enumerate(ordered)
    }


def request_digest(payload: BaseModel) -> str:
    encoded = json.dumps(payload.model_dump(mode="json"), sort_keys=True)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def begin_idempotency(
    db: DbDep,
    user_id: UUID,
    home_id: UUID,
    operation: str,
    key: str,
    digest: str,
) -> dict[str, Any] | None:
    lock_key = f"{user_id}:{home_id}:{operation}:{key}"
    db.execute(
        text("select pg_advisory_xact_lock(hashtext(:lock_key))"),
        {"lock_key": lock_key},
    )
    record = db.execute(
        select(IdempotencyRecord).where(
            IdempotencyRecord.user_id == user_id,
            IdempotencyRecord.home_id == home_id,
            IdempotencyRecord.operation == operation,
            IdempotencyRecord.key == key,
        )
    ).scalar_one_or_none()
    if record is None:
        return None
    if record.request_hash != digest:
        raise HTTPException(status_code=409, detail="Idempotency key already used for a different request.")
    return record.response


def store_idempotency(
    db: DbDep,
    user_id: UUID,
    home_id: UUID,
    operation: str,
    key: str,
    digest: str,
    response: dict[str, Any],
) -> None:
    db.add(
        IdempotencyRecord(
            id=uuid4(),
            user_id=user_id,
            home_id=home_id,
            operation=operation,
            key=key,
            request_hash=digest,
            response=response,
        )
    )


def _sums(
    db: DbDep,
    model: Any,
    column: Any,
    home_id: UUID,
    excluded_column: Any | None = None,
    excluded_ids: set[UUID] | None = None,
) -> dict[UUID, int]:
    query = (
        select(column.label("user_id"), func.sum(model.amount_minor).label("total"))
        .where(model.home_id == home_id)
        .group_by(column)
    )
    if excluded_column is not None and excluded_ids:
        query = query.where(excluded_column.not_in(excluded_ids))
    rows = db.execute(query).all()
    return {row[0]: int(row[1] or 0) for row in rows}


def calculate_balances(db: DbDep, home_id: UUID) -> dict[str, Any]:
    reversed_ids = set(
        db.execute(
            select(ExpenseReversal.expense_id).where(ExpenseReversal.home_id == home_id)
        ).scalars().all()
    )
    paid = _sums(
        db,
        Expense,
        Expense.payer_id,
        home_id,
        Expense.id,
        reversed_ids,
    )
    owed = _sums(
        db,
        ExpenseShare,
        ExpenseShare.user_id,
        home_id,
        ExpenseShare.expense_id,
        reversed_ids,
    )
    sent = _sums(db, Settlement, Settlement.sender_id, home_id)
    received = _sums(db, Settlement, Settlement.recipient_id, home_id)

    participants: set[UUID] = set()
    for values in (paid, owed, sent, received):
        participants.update(values)
    active = set(
        db.execute(
            select(Membership.user_id).where(
                Membership.home_id == home_id, Membership.is_active.is_(True)
            )
        ).scalars().all()
    )
    participants.update(active)

    names: dict[UUID, str] = {}
    if participants:
        names = {
            row.id: row.display_name
            for row in db.execute(select(Profile).where(Profile.id.in_(list(participants)))).scalars()
        }

    items = []
    for user_id in sorted(participants):
        net = (
            paid.get(user_id, 0)
            - owed.get(user_id, 0)
            + sent.get(user_id, 0)
            - received.get(user_id, 0)
        )
        items.append(
            {
                "user_id": user_id,
                "display_name": names.get(user_id, "Former member"),
                "is_active": user_id in active,
                "paid_minor": paid.get(user_id, 0),
                "owed_minor": owed.get(user_id, 0),
                "sent_minor": sent.get(user_id, 0),
                "received_minor": received.get(user_id, 0),
                "net_minor": net,
            }
        )

    debtors = sorted(
        ({"user_id": item["user_id"], "remaining": item["net_minor"]} for item in items if item["net_minor"] < 0),
        key=lambda item: (item["remaining"], item["user_id"]),
    )
    creditors = sorted(
        ({"user_id": item["user_id"], "remaining": item["net_minor"]} for item in items if item["net_minor"] > 0),
        key=lambda item: (-item["remaining"], item["user_id"]),
    )
    suggestions: list[dict[str, Any]] = []
    debtor_index = creditor_index = 0
    while debtor_index < len(debtors) and creditor_index < len(creditors):
        debtor, creditor = debtors[debtor_index], creditors[creditor_index]
        amount = min(-debtor["remaining"], creditor["remaining"])
        suggestions.append(
            {
                "from_user_id": debtor["user_id"],
                "to_user_id": creditor["user_id"],
                "amount_minor": amount,
            }
        )
        debtor["remaining"] += amount
        creditor["remaining"] -= amount
        if debtor["remaining"] == 0:
            debtor_index += 1
        if creditor["remaining"] == 0:
            creditor_index += 1

    return {
        "items": items,
        "suggestions": suggestions,
        "total_expenses_minor": sum(paid.values()),
        "total_settlements_minor": sum(sent.values()),
        "member_count": len(active),
    }


def net_for(db: DbDep, home_id: UUID, user_id: UUID) -> int:
    for item in calculate_balances(db, home_id)["items"]:
        if item["user_id"] == user_id:
            return int(item["net_minor"])
    return 0
