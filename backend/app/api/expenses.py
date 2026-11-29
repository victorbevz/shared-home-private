from datetime import date, datetime
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select

from app.access import require_membership
from app.db import DbDep
from app.money import (
    IdempotencyKeyDep,
    begin_idempotency,
    calculate_balances,
    equal_split,
    lock_home,
    request_digest,
    store_idempotency,
)
from app.models import Expense, ExpenseReversal, ExpenseShare, Home, Membership, Settlement
from app.profiles import CurrentProfileDep

router = APIRouter(prefix="/api/v1", tags=["money"])


def _not_blank(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("must not be blank")
    return value


def _active_member_ids(db: DbDep, home_id: UUID) -> list[UUID]:
    return list(
        db.execute(
            select(Membership.user_id).where(
                Membership.home_id == home_id, Membership.is_active.is_(True)
            )
        ).scalars().all()
    )


class ShareResponse(BaseModel):
    user_id: UUID
    amount_minor: int


class ExpenseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    home_id: UUID
    title: str
    description: str | None = None
    category: str | None = None
    amount_minor: int
    currency: str
    spent_on: date
    payer_id: UUID
    created_by: UUID
    created_at: datetime
    reversed: bool = False
    bill_id: UUID | None = None
    shares: list[ShareResponse]


class ExpenseListResponse(BaseModel):
    items: list[ExpenseResponse]
    next_cursor: str | None = None


class ExpenseCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    category: str | None = Field(default=None, max_length=50)
    amount_minor: int = Field(gt=0)
    payer_id: UUID | None = None
    spent_on: date

    @field_validator("title", "description", "category")
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("must not be blank")
        return cleaned


class ExpenseUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    category: str | None = Field(default=None, max_length=50)
    amount_minor: int | None = Field(default=None, gt=0)
    payer_id: UUID | None = None
    spent_on: date | None = None

    @field_validator("title", "description", "category")
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("must not be blank")
        return cleaned


class BalanceItemResponse(BaseModel):
    user_id: UUID
    display_name: str
    is_active: bool
    paid_minor: int
    owed_minor: int
    sent_minor: int
    received_minor: int
    net_minor: int


class SuggestionResponse(BaseModel):
    from_user_id: UUID
    to_user_id: UUID
    amount_minor: int


class BalanceResponse(BaseModel):
    items: list[BalanceItemResponse]
    suggestions: list[SuggestionResponse]
    total_expenses_minor: int
    total_settlements_minor: int
    member_count: int


class SettlementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    home_id: UUID
    sender_id: UUID
    recipient_id: UUID
    amount_minor: int
    currency: str
    created_by: UUID
    created_at: datetime


class SettlementListResponse(BaseModel):
    items: list[SettlementResponse]
    next_cursor: str | None = None


class SettlementCreate(BaseModel):
    recipient_id: UUID
    amount_minor: int = Field(gt=0)
    sender_id: UUID | None = None


class ExpenseReversalResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    expense_id: UUID
    reason: str | None = None
    created_by: UUID
    created_at: datetime


class ExpenseReversalCreate(BaseModel):
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("must not be blank")
        return cleaned


def _expense_response(db: DbDep, expense: Expense) -> ExpenseResponse:
    shares = db.execute(
        select(ExpenseShare)
        .where(ExpenseShare.expense_id == expense.id)
        .order_by(ExpenseShare.user_id)
    ).scalars().all()
    reversed_expense = db.execute(
        select(ExpenseReversal.id).where(ExpenseReversal.expense_id == expense.id)
    ).first() is not None
    return ExpenseResponse(
        id=expense.id,
        home_id=expense.home_id,
        title=expense.title,
        description=expense.description,
        category=expense.category,
        amount_minor=expense.amount_minor,
        currency=expense.currency,
        spent_on=expense.spent_on,
        payer_id=expense.payer_id,
        created_by=expense.created_by,
        created_at=expense.created_at,
        reversed=reversed_expense,
        bill_id=expense.bill_id,
        shares=[ShareResponse(user_id=share.user_id, amount_minor=share.amount_minor) for share in shares],
    )


def _get_expense(db: DbDep, home_id: UUID, expense_id: UUID) -> Expense:
    expense = db.execute(
        select(Expense).where(Expense.id == expense_id, Expense.home_id == home_id)
    ).scalar_one_or_none()
    if expense is None:
        raise HTTPException(status_code=404, detail="Expense not found.")
    return expense


@router.get("/homes/{home_id}/expenses")
def list_expenses(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> ExpenseListResponse:
    require_membership(db, profile, home_id)
    query = select(Expense).where(Expense.home_id == home_id).order_by(Expense.id.desc())
    if cursor is not None:
        query = query.where(Expense.id < cursor)
    expenses = db.execute(query.limit(limit + 1)).scalars().all()
    return ExpenseListResponse(
        items=[_expense_response(db, expense) for expense in expenses[:limit]],
        next_cursor=str(expenses[limit - 1].id) if len(expenses) > limit else None,
    )


@router.post("/homes/{home_id}/expenses", status_code=201)
def create_expense(
    home_id: UUID,
    payload: ExpenseCreate,
    db: DbDep,
    profile: CurrentProfileDep,
    idempotency_key: IdempotencyKeyDep,
) -> ExpenseResponse:
    require_membership(db, profile, home_id)
    home = db.get(Home, home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")

    lock_home(db, home_id)
    digest = request_digest(payload)
    cached = begin_idempotency(db, profile.id, home_id, "expense_create", idempotency_key, digest)
    if cached is not None:
        return ExpenseResponse.model_validate(cached)

    members = _active_member_ids(db, home_id)
    payer_id = payload.payer_id or profile.id
    if payer_id not in members:
        raise HTTPException(status_code=422, detail="Payer is not an active member.")

    amounts = equal_split(payload.amount_minor, members)
    expense = Expense(
        id=uuid4(),
        home_id=home_id,
        title=payload.title,
        description=payload.description,
        category=payload.category,
        amount_minor=payload.amount_minor,
        currency=home.currency,
        spent_on=payload.spent_on,
        payer_id=payer_id,
        created_by=profile.id,
    )
    db.add(expense)
    db.flush()
    for user_id, amount in amounts.items():
        db.add(
            ExpenseShare(
                id=uuid4(),
                expense_id=expense.id,
                home_id=home_id,
                user_id=user_id,
                amount_minor=amount,
            )
        )
    db.flush()

    response = _expense_response(db, expense).model_dump(mode="json")
    store_idempotency(db, profile.id, home_id, "expense_create", idempotency_key, digest, response)
    db.commit()
    return ExpenseResponse.model_validate(response)


@router.get("/homes/{home_id}/expenses/{expense_id}")
def get_expense(
    home_id: UUID, expense_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> ExpenseResponse:
    require_membership(db, profile, home_id)
    return _expense_response(db, _get_expense(db, home_id, expense_id))


@router.patch("/homes/{home_id}/expenses/{expense_id}")
def update_expense(
    home_id: UUID,
    expense_id: UUID,
    payload: ExpenseUpdate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> ExpenseResponse:
    membership = require_membership(db, profile, home_id)
    expense = _get_expense(db, home_id, expense_id)
    if expense.created_by != profile.id and membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the author or owner can edit this expense.")
    if db.execute(
        select(ExpenseReversal.id).where(ExpenseReversal.expense_id == expense.id)
    ).first() is not None:
        raise HTTPException(status_code=409, detail="Reversed expenses cannot be edited.")

    members = _active_member_ids(db, home_id)
    participant_ids = list(
        db.execute(
            select(ExpenseShare.user_id)
            .where(ExpenseShare.expense_id == expense.id)
            .order_by(ExpenseShare.user_id)
        ).scalars().all()
    )
    if payload.payer_id is not None and payload.payer_id not in members:
        raise HTTPException(status_code=422, detail="Payer is not an active member.")

    for field in ("title", "description", "category", "amount_minor", "spent_on"):
        value = getattr(payload, field)
        if value is not None:
            setattr(expense, field, value)
    if payload.payer_id is not None:
        expense.payer_id = payload.payer_id

    db.execute(delete(ExpenseShare).where(ExpenseShare.expense_id == expense.id))
    for user_id, amount in equal_split(expense.amount_minor, participant_ids).items():
        db.add(
            ExpenseShare(
                id=uuid4(),
                expense_id=expense.id,
                home_id=home_id,
                user_id=user_id,
                amount_minor=amount,
            )
        )
    db.commit()
    return _expense_response(db, expense)


@router.delete("/homes/{home_id}/expenses/{expense_id}", status_code=204)
def delete_expense(
    home_id: UUID, expense_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> None:
    membership = require_membership(db, profile, home_id)
    expense = _get_expense(db, home_id, expense_id)
    if expense.created_by != profile.id and membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the author or owner can delete this expense.")
    if db.execute(
        select(ExpenseReversal.id).where(ExpenseReversal.expense_id == expense.id)
    ).first() is not None:
        raise HTTPException(status_code=409, detail="Reversed expenses cannot be deleted.")
    db.delete(expense)
    db.commit()


@router.post("/homes/{home_id}/expenses/{expense_id}/reversal", status_code=201)
def reverse_expense(
    home_id: UUID,
    expense_id: UUID,
    payload: ExpenseReversalCreate,
    db: DbDep,
    profile: CurrentProfileDep,
    idempotency_key: IdempotencyKeyDep,
) -> ExpenseReversalResponse:
    membership = require_membership(db, profile, home_id)
    expense = _get_expense(db, home_id, expense_id)
    if expense.created_by != profile.id and membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the author or owner can reverse this expense.")

    lock_home(db, home_id)
    digest = request_digest(payload)
    cached = begin_idempotency(
        db, profile.id, home_id, "expense_reverse", idempotency_key, digest
    )
    if cached is not None:
        return ExpenseReversalResponse.model_validate(cached)

    existing = db.execute(
        select(ExpenseReversal).where(ExpenseReversal.expense_id == expense.id)
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="Expense already reversed.")

    reversal = ExpenseReversal(
        id=uuid4(),
        home_id=home_id,
        expense_id=expense.id,
        reason=payload.reason,
        created_by=profile.id,
    )
    db.add(reversal)
    db.flush()
    response = ExpenseReversalResponse.model_validate(reversal).model_dump(mode="json")
    store_idempotency(
        db, profile.id, home_id, "expense_reverse", idempotency_key, digest, response
    )
    db.commit()
    return ExpenseReversalResponse.model_validate(response)


@router.get("/homes/{home_id}/balances")
def get_balances(home_id: UUID, db: DbDep, profile: CurrentProfileDep) -> BalanceResponse:
    require_membership(db, profile, home_id)
    return BalanceResponse.model_validate(calculate_balances(db, home_id))


@router.get("/homes/{home_id}/settlements")
def list_settlements(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> SettlementListResponse:
    require_membership(db, profile, home_id)
    query = select(Settlement).where(Settlement.home_id == home_id).order_by(Settlement.id.desc())
    if cursor is not None:
        query = query.where(Settlement.id < cursor)
    rows = db.execute(query.limit(limit + 1)).scalars().all()
    return SettlementListResponse(
        items=[SettlementResponse.model_validate(row) for row in rows[:limit]],
        next_cursor=str(rows[limit - 1].id) if len(rows) > limit else None,
    )


@router.post("/homes/{home_id}/settlements", status_code=201)
def create_settlement(
    home_id: UUID,
    payload: SettlementCreate,
    db: DbDep,
    profile: CurrentProfileDep,
    idempotency_key: IdempotencyKeyDep,
) -> SettlementResponse:
    require_membership(db, profile, home_id)
    home = db.get(Home, home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")

    lock_home(db, home_id)
    digest = request_digest(payload)
    cached = begin_idempotency(db, profile.id, home_id, "settlement_create", idempotency_key, digest)
    if cached is not None:
        return SettlementResponse.model_validate(cached)

    balances = calculate_balances(db, home_id)
    net_by_user = {item["user_id"]: item["net_minor"] for item in balances["items"]}
    sender_net = net_by_user.get(profile.id, 0)
    recipient_net = net_by_user.get(payload.recipient_id)
    if (
        recipient_net is None
        or payload.recipient_id not in _active_member_ids(db, home_id)
        or payload.recipient_id == profile.id
        or sender_net >= 0
        or recipient_net <= 0
        or payload.amount_minor > -sender_net
        or payload.amount_minor > recipient_net
    ):
        raise HTTPException(status_code=422, detail="Invalid settlement.")

    settlement = Settlement(
        id=uuid4(),
        home_id=home_id,
        sender_id=profile.id,
        recipient_id=payload.recipient_id,
        amount_minor=payload.amount_minor,
        currency=home.currency,
        created_by=profile.id,
    )
    db.add(settlement)
    db.flush()
    response = SettlementResponse.model_validate(settlement).model_dump(mode="json")
    store_idempotency(db, profile.id, home_id, "settlement_create", idempotency_key, digest, response)
    db.commit()
    return SettlementResponse.model_validate(response)


@router.delete("/homes/{home_id}/settlements/{settlement_id}", status_code=204)
def delete_settlement(
    home_id: UUID,
    settlement_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
) -> None:
    membership = require_membership(db, profile, home_id)
    settlement = db.execute(
        select(Settlement).where(
            Settlement.id == settlement_id, Settlement.home_id == home_id
        )
    ).scalar_one_or_none()
    if settlement is None:
        raise HTTPException(status_code=404, detail="Settlement not found.")
    if settlement.created_by != profile.id and membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the author or owner can remove this settlement.")
    db.delete(settlement)
    db.commit()
