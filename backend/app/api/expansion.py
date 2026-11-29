from datetime import date, datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from app.access import require_membership, require_owner
from app.db import DbDep
from app.money import (
    IdempotencyKeyDep,
    begin_idempotency,
    equal_split,
    lock_home,
    request_digest,
    store_idempotency,
)
from app.models import (
    Bill,
    CalendarEvent,
    Expense,
    ExpenseShare,
    Home,
    InventoryItem,
    Membership,
    RotationDuty,
    RotationEntry,
    ShoppingItem,
)
from app.profiles import CurrentProfileDep

router = APIRouter(prefix="/api/v1", tags=["expansion"])


def _not_blank(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("must not be blank")
    return cleaned


class BillCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    amount_minor: int = Field(gt=0)
    cadence_days: int = Field(gt=0)
    next_due_date: date

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return _not_blank(value)


class BillChargePayload(BaseModel):
    bill_id: UUID


class BillResponse(BaseModel):
    id: UUID
    home_id: UUID
    title: str
    amount_minor: int
    currency: str
    cadence_days: int
    next_due_date: date
    created_by: UUID


class BillChargeResponse(BaseModel):
    id: UUID
    expense_id: UUID
    bill_id: UUID
    next_due_date: date


class BillListResponse(BaseModel):
    items: list[BillResponse]
    next_cursor: str | None = None


class CalendarCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    starts_at: datetime
    ends_at: datetime

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return _not_blank(value)


class CalendarUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    archived: bool | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        return None if value is None else _not_blank(value)


class CalendarResponse(BaseModel):
    id: UUID
    home_id: UUID
    title: str
    description: str | None
    starts_at: datetime
    ends_at: datetime
    archived: bool
    created_by: UUID


class CalendarListResponse(BaseModel):
    items: list[CalendarResponse]
    next_cursor: str | None = None


class InventoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    quantity: str | None = None

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _not_blank(value)


class InventoryResponse(BaseModel):
    id: UUID
    home_id: UUID
    name: str
    quantity: str | None
    added_to_shopping_at: datetime | None
    created_by: UUID


class InventoryListResponse(BaseModel):
    items: list[InventoryResponse]
    next_cursor: str | None = None


class RotationCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    member_ids: list[UUID] = Field(min_length=1)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        return _not_blank(value)

    @field_validator("member_ids")
    @classmethod
    def unique_members(cls, value: list[UUID]) -> list[UUID]:
        if len(set(value)) != len(value):
            raise ValueError("member_ids must be unique")
        return value


class RotationEntryResponse(BaseModel):
    id: UUID
    sequence: int
    user_id: UUID
    assigned_at: datetime


class RotationResponse(BaseModel):
    id: UUID
    home_id: UUID
    title: str
    member_ids: list[UUID]
    current_user_id: UUID
    entries: list[RotationEntryResponse]


class RotationListResponse(BaseModel):
    items: list[RotationResponse]
    next_cursor: str | None = None


def _bill_response(bill: Bill) -> BillResponse:
    return BillResponse(
        id=bill.id,
        home_id=bill.home_id,
        title=bill.title,
        amount_minor=bill.amount_minor,
        currency=bill.currency,
        cadence_days=bill.cadence_days,
        next_due_date=bill.next_due_date,
        created_by=bill.created_by,
    )


def _calendar_response(event: CalendarEvent) -> CalendarResponse:
    return CalendarResponse(
        id=event.id,
        home_id=event.home_id,
        title=event.title,
        description=event.description,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        archived=event.archived_at is not None,
        created_by=event.created_by,
    )


def _inventory_response(item: InventoryItem) -> InventoryResponse:
    return InventoryResponse(
        id=item.id,
        home_id=item.home_id,
        name=item.name,
        quantity=item.quantity,
        added_to_shopping_at=item.added_to_shopping_at,
        created_by=item.created_by,
    )


def _get_bill(db: DbDep, home_id: UUID, bill_id: UUID) -> Bill:
    bill = db.execute(
        select(Bill).where(Bill.id == bill_id, Bill.home_id == home_id)
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bill not found.")
    return bill


def _get_event(db: DbDep, home_id: UUID, event_id: UUID) -> CalendarEvent:
    event = db.execute(
        select(CalendarEvent).where(
            CalendarEvent.id == event_id, CalendarEvent.home_id == home_id
        )
    ).scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found.")
    return event


def _get_inventory_item(db: DbDep, home_id: UUID, item_id: UUID) -> InventoryItem:
    item = db.execute(
        select(InventoryItem).where(
            InventoryItem.id == item_id, InventoryItem.home_id == home_id
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found.")
    return item


def _get_duty(db: DbDep, home_id: UUID, duty_id: UUID) -> RotationDuty:
    duty = db.execute(
        select(RotationDuty).where(
            RotationDuty.id == duty_id, RotationDuty.home_id == home_id
        )
    ).scalar_one_or_none()
    if duty is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Duty not found.")
    return duty


def _entries_response(db: DbDep, duty: RotationDuty) -> list[RotationEntryResponse]:
    entries = db.execute(
        select(RotationEntry)
        .where(RotationEntry.duty_id == duty.id)
        .order_by(RotationEntry.sequence)
    ).scalars().all()
    return [
        RotationEntryResponse(
            id=entry.id,
            sequence=entry.sequence,
            user_id=entry.user_id,
            assigned_at=entry.assigned_at,
        )
        for entry in entries
    ]


@router.post("/homes/{home_id}/bills", response_model=BillResponse, status_code=201)
def create_bill(
    home_id: UUID, payload: BillCreate, db: DbDep, profile: CurrentProfileDep
) -> BillResponse:
    require_membership(db, profile, home_id)
    home = db.execute(select(Home).where(Home.id == home_id)).scalar_one()
    bill = Bill(
        id=uuid4(),
        home_id=home_id,
        title=payload.title,
        amount_minor=payload.amount_minor,
        currency=home.currency,
        cadence_days=payload.cadence_days,
        next_due_date=payload.next_due_date,
        created_by=profile.id,
    )
    db.add(bill)
    db.commit()
    db.refresh(bill)
    return _bill_response(bill)


@router.get("/homes/{home_id}/bills", response_model=BillListResponse)
def list_bills(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> BillListResponse:
    require_membership(db, profile, home_id)
    query = select(Bill).where(Bill.home_id == home_id)
    if cursor is not None:
        query = query.where(Bill.id < cursor)
    bills = db.execute(query.order_by(Bill.id.desc()).limit(limit + 1)).scalars().all()
    next_cursor = str(bills[limit - 1].id) if len(bills) > limit else None
    return BillListResponse(
        items=[_bill_response(bill) for bill in bills[:limit]], next_cursor=next_cursor
    )


@router.post(
    "/homes/{home_id}/bills/{bill_id}/charge",
    response_model=BillChargeResponse,
    status_code=201,
)
def charge_bill(
    home_id: UUID,
    bill_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    idempotency_key: IdempotencyKeyDep,
) -> BillChargeResponse:
    require_membership(db, profile, home_id)
    lock_home(db, home_id)
    bill = _get_bill(db, home_id, bill_id)
    digest = request_digest(BillChargePayload(bill_id=bill_id))
    cached = begin_idempotency(
        db, profile.id, home_id, "bill_charge", idempotency_key, digest
    )
    if cached is not None:
        return BillChargeResponse(**cached)

    charged_on = bill.next_due_date
    member_ids = [
        row[0]
        for row in db.execute(
            select(Membership.user_id).where(
                Membership.home_id == home_id, Membership.is_active.is_(True)
            )
        ).all()
    ]
    expense = Expense(
        id=uuid4(),
        home_id=home_id,
        title=bill.title,
        amount_minor=bill.amount_minor,
        currency=bill.currency,
        spent_on=charged_on,
        payer_id=profile.id,
        created_by=profile.id,
        bill_id=bill.id,
    )
    db.add(expense)
    db.flush()
    shares = equal_split(bill.amount_minor, member_ids)
    for user_id, amount in shares.items():
        db.add(
            ExpenseShare(
                id=uuid4(),
                expense_id=expense.id,
                home_id=home_id,
                user_id=user_id,
                amount_minor=amount,
            )
        )
    bill.next_due_date += timedelta(days=bill.cadence_days)
    response = BillChargeResponse(
        id=expense.id,
        expense_id=expense.id,
        bill_id=bill.id,
        next_due_date=charged_on,
    )
    store_idempotency(
        db,
        profile.id,
        home_id,
        "bill_charge",
        idempotency_key,
        digest,
        response.model_dump(mode="json"),
    )
    db.commit()
    return response


@router.post("/homes/{home_id}/calendar", response_model=CalendarResponse, status_code=201)
def create_event(
    home_id: UUID, payload: CalendarCreate, db: DbDep, profile: CurrentProfileDep
) -> CalendarResponse:
    require_membership(db, profile, home_id)
    if payload.ends_at <= payload.starts_at:
        raise HTTPException(status_code=422, detail="ends_at must be after starts_at.")
    event = CalendarEvent(
        id=uuid4(),
        home_id=home_id,
        title=payload.title,
        description=payload.description,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        created_by=profile.id,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return _calendar_response(event)


@router.get("/homes/{home_id}/calendar", response_model=CalendarListResponse)
def list_events(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    include_archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> CalendarListResponse:
    require_membership(db, profile, home_id)
    query = select(CalendarEvent).where(CalendarEvent.home_id == home_id)
    if not include_archived:
        query = query.where(CalendarEvent.archived_at.is_(None))
    if cursor is not None:
        query = query.where(CalendarEvent.id < cursor)
    events = db.execute(query.order_by(CalendarEvent.id.desc()).limit(limit + 1)).scalars().all()
    next_cursor = str(events[limit - 1].id) if len(events) > limit else None
    return CalendarListResponse(
        items=[_calendar_response(event) for event in events[:limit]], next_cursor=next_cursor
    )


@router.patch("/homes/{home_id}/calendar/{event_id}", response_model=CalendarResponse)
def update_event(
    home_id: UUID,
    event_id: UUID,
    payload: CalendarUpdate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> CalendarResponse:
    require_owner(db, profile, home_id)
    event = _get_event(db, home_id, event_id)
    if payload.title is not None:
        event.title = payload.title
    if payload.description is not None:
        event.description = payload.description
    if payload.starts_at is not None:
        event.starts_at = payload.starts_at
    if payload.ends_at is not None:
        event.ends_at = payload.ends_at
    if payload.archived is not None:
        event.archived_at = datetime.now(timezone.utc) if payload.archived else None
    if event.ends_at <= event.starts_at:
        raise HTTPException(status_code=422, detail="ends_at must be after starts_at.")
    db.commit()
    db.refresh(event)
    return _calendar_response(event)


@router.post("/homes/{home_id}/inventory", response_model=InventoryResponse, status_code=201)
def create_inventory_item(
    home_id: UUID, payload: InventoryCreate, db: DbDep, profile: CurrentProfileDep
) -> InventoryResponse:
    require_membership(db, profile, home_id)
    item = InventoryItem(
        id=uuid4(),
        home_id=home_id,
        name=payload.name,
        quantity=payload.quantity,
        created_by=profile.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _inventory_response(item)


@router.get("/homes/{home_id}/inventory", response_model=InventoryListResponse)
def list_inventory(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> InventoryListResponse:
    require_membership(db, profile, home_id)
    query = select(InventoryItem).where(InventoryItem.home_id == home_id)
    if cursor is not None:
        query = query.where(InventoryItem.id < cursor)
    items = db.execute(query.order_by(InventoryItem.id.desc()).limit(limit + 1)).scalars().all()
    next_cursor = str(items[limit - 1].id) if len(items) > limit else None
    return InventoryListResponse(
        items=[_inventory_response(item) for item in items[:limit]], next_cursor=next_cursor
    )


@router.post(
    "/homes/{home_id}/inventory/{item_id}/add-to-shopping",
    response_model=InventoryResponse,
    status_code=200,
)
def add_inventory_to_shopping(
    home_id: UUID, item_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> InventoryResponse:
    require_membership(db, profile, home_id)
    item = _get_inventory_item(db, home_id, item_id)
    db.add(
        ShoppingItem(
            id=uuid4(),
            home_id=home_id,
            name=item.name,
            quantity=item.quantity,
            created_by=profile.id,
        )
    )
    item.added_to_shopping_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(item)
    return _inventory_response(item)


@router.post("/homes/{home_id}/rotations", response_model=RotationResponse, status_code=201)
def create_rotation(
    home_id: UUID, payload: RotationCreate, db: DbDep, profile: CurrentProfileDep
) -> RotationResponse:
    require_membership(db, profile, home_id)
    active = {
        row[0]
        for row in db.execute(
            select(Membership.user_id).where(
                Membership.home_id == home_id,
                Membership.is_active.is_(True),
                Membership.user_id.in_(payload.member_ids),
            )
        ).all()
    }
    if active != set(payload.member_ids):
        raise HTTPException(status_code=422, detail="All assigned members must be active.")
    duty = RotationDuty(
        id=uuid4(),
        home_id=home_id,
        title=payload.title,
        member_ids=[str(member_id) for member_id in payload.member_ids],
        current_index=0,
        created_by=profile.id,
    )
    db.add(duty)
    db.flush()
    db.add(
        RotationEntry(
            id=uuid4(),
            home_id=home_id,
            duty_id=duty.id,
            sequence=0,
            user_id=payload.member_ids[0],
        )
    )
    db.commit()
    db.refresh(duty)
    return RotationResponse(
        id=duty.id,
        home_id=duty.home_id,
        title=duty.title,
        member_ids=[UUID(value) for value in duty.member_ids],
        current_user_id=payload.member_ids[0],
        entries=_entries_response(db, duty),
    )


@router.get("/homes/{home_id}/rotations", response_model=RotationListResponse)
def list_rotations(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> RotationListResponse:
    require_membership(db, profile, home_id)
    query = select(RotationDuty).where(RotationDuty.home_id == home_id)
    if cursor is not None:
        query = query.where(RotationDuty.id < cursor)
    duties = db.execute(query.order_by(RotationDuty.id.desc()).limit(limit + 1)).scalars().all()
    items = []
    for duty in duties[:limit]:
        members = [UUID(value) for value in duty.member_ids]
        items.append(
            RotationResponse(
                id=duty.id,
                home_id=duty.home_id,
                title=duty.title,
                member_ids=members,
                current_user_id=members[duty.current_index],
                entries=_entries_response(db, duty),
            )
        )
    next_cursor = str(duties[limit - 1].id) if len(duties) > limit else None
    return RotationListResponse(items=items, next_cursor=next_cursor)


@router.post(
    "/homes/{home_id}/rotations/{duty_id}/advance", response_model=RotationResponse
)
def advance_rotation(
    home_id: UUID, duty_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> RotationResponse:
    require_membership(db, profile, home_id)
    lock_home(db, home_id)
    duty = _get_duty(db, home_id, duty_id)
    members = [UUID(value) for value in duty.member_ids]
    duty.current_index = (duty.current_index + 1) % len(members)
    db.add(
        RotationEntry(
            id=uuid4(),
            home_id=home_id,
            duty_id=duty.id,
            sequence=len(_entries_response(db, duty)),
            user_id=members[duty.current_index],
        )
    )
    db.commit()
    db.refresh(duty)
    return RotationResponse(
        id=duty.id,
        home_id=duty.home_id,
        title=duty.title,
        member_ids=members,
        current_user_id=members[duty.current_index],
        entries=_entries_response(db, duty),
    )
