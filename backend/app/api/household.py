from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from app.access import require_membership
from app.db import DbDep
from app.models import Expense, Home, Membership, Settlement, ShoppingItem, Task
from app.money import calculate_balances, net_for
from app.profiles import CurrentProfileDep

router = APIRouter(prefix="/api/v1", tags=["household"])


def _not_blank(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("must not be blank")
    return value


def _optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _active_member_ids(db: DbDep, home_id: UUID) -> set[UUID]:
    return set(
        db.execute(
            select(Membership.user_id).where(
                Membership.home_id == home_id, Membership.is_active.is_(True)
            )
        ).scalars().all()
    )


class ShoppingItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    home_id: UUID
    name: str
    quantity: str | None
    purchased: bool
    purchased_at: datetime | None
    archived: bool
    archived_at: datetime | None
    created_by: UUID
    created_at: datetime


class ShoppingListResponse(BaseModel):
    items: list[ShoppingItemResponse]
    next_cursor: str | None = None


class ShoppingCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    quantity: str | None = Field(default=None, max_length=100)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str) -> str:
        return _not_blank(value)

    @field_validator("quantity")
    @classmethod
    def clean_quantity(cls, value: str | None) -> str | None:
        return _optional_text(value)


class ShoppingUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    quantity: str | None = Field(default=None, max_length=100)
    purchased: bool | None = None
    archived: bool | None = None

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value: str | None) -> str | None:
        return value if value is None else _not_blank(value)

    @field_validator("quantity")
    @classmethod
    def clean_quantity(cls, value: str | None) -> str | None:
        return _optional_text(value)


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    home_id: UUID
    title: str
    description: str | None
    assignee_id: UUID | None
    due_date: date | None
    completed: bool
    completed_at: datetime | None
    archived: bool
    archived_at: datetime | None
    created_by: UUID
    created_at: datetime


class TaskListResponse(BaseModel):
    items: list[TaskResponse]
    next_cursor: str | None = None


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    assignee_id: UUID | None = None
    due_date: date | None = None

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, value: str) -> str:
        return _not_blank(value)

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        return _optional_text(value)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    assignee_id: UUID | None = None
    due_date: date | None = None
    completed: bool | None = None
    archived: bool | None = None

    @field_validator("title")
    @classmethod
    def title_not_blank(cls, value: str | None) -> str | None:
        return value if value is None else _not_blank(value)

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        return _optional_text(value)


class DashboardShoppingItem(BaseModel):
    id: UUID
    name: str
    quantity: str | None
    purchased: bool


class DashboardTask(BaseModel):
    id: UUID
    title: str
    due_date: date | None
    assignee_id: UUID | None
    completed: bool
    is_overdue: bool


class DashboardBalance(BaseModel):
    user_id: UUID
    display_name: str
    net_minor: int
    is_active: bool


class DashboardActivity(BaseModel):
    kind: Literal["expense", "settlement", "shopping", "task"]
    id: UUID
    title: str
    at: datetime


class DashboardResponse(BaseModel):
    home_id: UUID
    currency: str
    balance_minor: int
    open_shopping_count: int
    purchased_shopping_count: int
    open_task_count: int
    upcoming_task_count: int
    overdue_task_count: int
    task_total_count: int
    completed_task_count: int
    total_expenses_minor: int
    total_settlements_minor: int
    settlement_count: int
    last_settlement_at: datetime | None
    member_count: int
    shopping_items: list[DashboardShoppingItem]
    tasks: list[DashboardTask]
    balances: list[DashboardBalance]
    recent_activity: list[DashboardActivity]


def _shopping_response(item: ShoppingItem) -> ShoppingItemResponse:
    return ShoppingItemResponse(
        id=item.id,
        home_id=item.home_id,
        name=item.name,
        quantity=item.quantity,
        purchased=item.purchased_at is not None,
        purchased_at=item.purchased_at,
        archived=item.archived_at is not None,
        archived_at=item.archived_at,
        created_by=item.created_by,
        created_at=item.created_at,
    )


def _task_response(task: Task) -> TaskResponse:
    return TaskResponse(
        id=task.id,
        home_id=task.home_id,
        title=task.title,
        description=task.description,
        assignee_id=task.assignee_id,
        due_date=task.due_date,
        completed=task.completed_at is not None,
        completed_at=task.completed_at,
        archived=task.archived_at is not None,
        archived_at=task.archived_at,
        created_by=task.created_by,
        created_at=task.created_at,
    )


def _get_item(db: DbDep, home_id: UUID, item_id: UUID) -> ShoppingItem:
    item = db.execute(
        select(ShoppingItem).where(
            ShoppingItem.id == item_id, ShoppingItem.home_id == home_id
        )
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status_code=404, detail="Shopping item not found.")
    return item


def _get_task(db: DbDep, home_id: UUID, task_id: UUID) -> Task:
    task = db.execute(
        select(Task).where(Task.id == task_id, Task.home_id == home_id)
    ).scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found.")
    return task


def _require_author_or_owner(item_created_by: UUID, profile_id: UUID, role: str) -> None:
    if item_created_by != profile_id and role != "owner":
        raise HTTPException(status_code=403, detail="Only the author or owner can change this.")


@router.get("/homes/{home_id}/shopping")
def list_shopping_items(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    include_archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> ShoppingListResponse:
    require_membership(db, profile, home_id)
    query = select(ShoppingItem).where(ShoppingItem.home_id == home_id)
    if not include_archived:
        query = query.where(ShoppingItem.archived_at.is_(None))
    query = query.order_by(ShoppingItem.id.desc())
    if cursor is not None:
        query = query.where(ShoppingItem.id < cursor)
    rows = db.execute(query.limit(limit + 1)).scalars().all()
    return ShoppingListResponse(
        items=[_shopping_response(row) for row in rows[:limit]],
        next_cursor=str(rows[limit - 1].id) if len(rows) > limit else None,
    )


@router.post("/homes/{home_id}/shopping", status_code=201)
def create_shopping_item(
    home_id: UUID,
    payload: ShoppingCreate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> ShoppingItemResponse:
    require_membership(db, profile, home_id)
    item = ShoppingItem(
        id=uuid4(),
        home_id=home_id,
        name=payload.name,
        quantity=payload.quantity,
        created_by=profile.id,
    )
    db.add(item)
    db.commit()
    return _shopping_response(item)


@router.patch("/homes/{home_id}/shopping/{item_id}")
def update_shopping_item(
    home_id: UUID,
    item_id: UUID,
    payload: ShoppingUpdate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> ShoppingItemResponse:
    membership = require_membership(db, profile, home_id)
    item = _get_item(db, home_id, item_id)
    fields = payload.model_fields_set
    if fields & {"name", "quantity", "archived"}:
        _require_author_or_owner(item.created_by, profile.id, membership.role)

    for field in ("name", "quantity"):
        if field in fields:
            setattr(item, field, getattr(payload, field))
    if "purchased" in fields and payload.purchased is not None:
        item.purchased_at = _now() if payload.purchased else None
    if "archived" in fields and payload.archived is not None:
        item.archived_at = _now() if payload.archived else None
    item.updated_at = _now()
    db.commit()
    return _shopping_response(item)


@router.delete("/homes/{home_id}/shopping/{item_id}", status_code=204)
def delete_shopping_item(
    home_id: UUID, item_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> None:
    membership = require_membership(db, profile, home_id)
    item = _get_item(db, home_id, item_id)
    _require_author_or_owner(item.created_by, profile.id, membership.role)
    db.delete(item)
    db.commit()


@router.get("/homes/{home_id}/tasks")
def list_tasks(
    home_id: UUID,
    db: DbDep,
    profile: CurrentProfileDep,
    status: Literal["open", "completed", "all"] = "open",
    assignee_id: UUID | None = None,
    include_archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    cursor: UUID | None = None,
) -> TaskListResponse:
    require_membership(db, profile, home_id)
    query = select(Task).where(Task.home_id == home_id)
    if not include_archived:
        query = query.where(Task.archived_at.is_(None))
    if status == "open":
        query = query.where(Task.completed_at.is_(None))
    elif status == "completed":
        query = query.where(Task.completed_at.is_not(None))
    if assignee_id is not None:
        query = query.where(Task.assignee_id == assignee_id)
    query = query.order_by(Task.id.desc())
    if cursor is not None:
        query = query.where(Task.id < cursor)
    rows = db.execute(query.limit(limit + 1)).scalars().all()
    return TaskListResponse(
        items=[_task_response(row) for row in rows[:limit]],
        next_cursor=str(rows[limit - 1].id) if len(rows) > limit else None,
    )


@router.post("/homes/{home_id}/tasks", status_code=201)
def create_task(
    home_id: UUID,
    payload: TaskCreate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> TaskResponse:
    require_membership(db, profile, home_id)
    if payload.assignee_id is not None and payload.assignee_id not in _active_member_ids(db, home_id):
        raise HTTPException(status_code=422, detail="Assignee is not an active member.")
    task = Task(
        id=uuid4(),
        home_id=home_id,
        title=payload.title,
        description=payload.description,
        assignee_id=payload.assignee_id,
        due_date=payload.due_date,
        created_by=profile.id,
    )
    db.add(task)
    db.commit()
    return _task_response(task)


@router.patch("/homes/{home_id}/tasks/{task_id}")
def update_task(
    home_id: UUID,
    task_id: UUID,
    payload: TaskUpdate,
    db: DbDep,
    profile: CurrentProfileDep,
) -> TaskResponse:
    membership = require_membership(db, profile, home_id)
    task = _get_task(db, home_id, task_id)
    fields = payload.model_fields_set
    if fields & {"title", "description", "assignee_id", "due_date", "archived"}:
        _require_author_or_owner(task.created_by, profile.id, membership.role)
    if "completed" in fields and task.created_by != profile.id and task.assignee_id != profile.id and membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the author, assignee, or owner can change task status.")

    if payload.assignee_id is not None and payload.assignee_id not in _active_member_ids(db, home_id):
        raise HTTPException(status_code=422, detail="Assignee is not an active member.")
    for field in ("title", "description", "assignee_id", "due_date"):
        if field in fields:
            setattr(task, field, getattr(payload, field))
    if "completed" in fields and payload.completed is not None:
        if payload.completed and task.completed_at is None:
            task.completed_at = _now()
        elif not payload.completed:
            task.completed_at = None
    if "archived" in fields and payload.archived is not None:
        task.archived_at = _now() if payload.archived else None
    task.updated_at = _now()
    db.commit()
    return _task_response(task)


@router.delete("/homes/{home_id}/tasks/{task_id}", status_code=204)
def delete_task(
    home_id: UUID, task_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> None:
    membership = require_membership(db, profile, home_id)
    task = _get_task(db, home_id, task_id)
    _require_author_or_owner(task.created_by, profile.id, membership.role)
    db.delete(task)
    db.commit()


@router.get("/homes/{home_id}/dashboard")
def get_dashboard(
    home_id: UUID, db: DbDep, profile: CurrentProfileDep
) -> DashboardResponse:
    require_membership(db, profile, home_id)
    home = db.get(Home, home_id)
    if home is None:
        raise HTTPException(status_code=404, detail="Home not found.")
    try:
        today = datetime.now(ZoneInfo(home.time_zone)).date()
    except (ZoneInfoNotFoundError, ValueError):
        today = datetime.now(timezone.utc).date()

    open_items = db.execute(
        select(ShoppingItem)
        .where(
            ShoppingItem.home_id == home_id,
            ShoppingItem.archived_at.is_(None),
            ShoppingItem.purchased_at.is_(None),
        )
        .order_by(ShoppingItem.id.desc())
        .limit(5)
    ).scalars().all()
    open_count = db.execute(
        select(func.count(ShoppingItem.id)).where(
            ShoppingItem.home_id == home_id,
            ShoppingItem.archived_at.is_(None),
            ShoppingItem.purchased_at.is_(None),
        )
    ).scalar_one()

    open_tasks = db.execute(
        select(Task)
        .where(
            Task.home_id == home_id,
            Task.archived_at.is_(None),
            Task.completed_at.is_(None),
        )
        .order_by(Task.due_date.asc().nullslast(), Task.id.asc())
        .limit(5)
    ).scalars().all()
    task_count = db.execute(
        select(func.count(Task.id)).where(
            Task.home_id == home_id,
            Task.archived_at.is_(None),
            Task.completed_at.is_(None),
        )
    ).scalar_one()
    overdue_count = db.execute(
        select(func.count(Task.id)).where(
            Task.home_id == home_id,
            Task.archived_at.is_(None),
            Task.completed_at.is_(None),
            Task.due_date < today,
        )
    ).scalar_one()

    purchased_count = db.execute(
        select(func.count(ShoppingItem.id)).where(
            ShoppingItem.home_id == home_id,
            ShoppingItem.archived_at.is_(None),
            ShoppingItem.purchased_at.is_not(None),
        )
    ).scalar_one()
    task_total = db.execute(
        select(func.count(Task.id)).where(
            Task.home_id == home_id, Task.archived_at.is_(None)
        )
    ).scalar_one()
    completed_tasks = db.execute(
        select(func.count(Task.id)).where(
            Task.home_id == home_id,
            Task.archived_at.is_(None),
            Task.completed_at.is_not(None),
        )
    ).scalar_one()
    upcoming_count = db.execute(
        select(func.count(Task.id)).where(
            Task.home_id == home_id,
            Task.archived_at.is_(None),
            Task.completed_at.is_(None),
            Task.due_date >= today,
            Task.due_date <= today + timedelta(days=7),
        )
    ).scalar_one()
    settlement_count, last_settlement = db.execute(
        select(func.count(Settlement.id), func.max(Settlement.created_at)).where(
            Settlement.home_id == home_id
        )
    ).one()
    balances = calculate_balances(db, home_id)

    activity: list[DashboardActivity] = []
    for expense in db.execute(
        select(Expense)
        .where(Expense.home_id == home_id)
        .order_by(Expense.created_at.desc())
        .limit(6)
    ).scalars().all():
        activity.append(
            DashboardActivity(kind="expense", id=expense.id, title=expense.title, at=expense.created_at)
        )
    for settlement in db.execute(
        select(Settlement)
        .where(Settlement.home_id == home_id)
        .order_by(Settlement.created_at.desc())
        .limit(6)
    ).scalars().all():
        activity.append(
            DashboardActivity(kind="settlement", id=settlement.id, title="Settlement recorded", at=settlement.created_at)
        )
    for item in db.execute(
        select(ShoppingItem)
        .where(ShoppingItem.home_id == home_id)
        .order_by(func.coalesce(ShoppingItem.purchased_at, ShoppingItem.created_at).desc())
        .limit(6)
    ).scalars().all():
        activity.append(
            DashboardActivity(kind="shopping", id=item.id, title=item.name, at=item.purchased_at or item.created_at)
        )
    for task in db.execute(
        select(Task)
        .where(Task.home_id == home_id)
        .order_by(func.coalesce(Task.completed_at, Task.created_at).desc())
        .limit(6)
    ).scalars().all():
        activity.append(
            DashboardActivity(kind="task", id=task.id, title=task.title, at=task.completed_at or task.created_at)
        )
    activity.sort(key=lambda entry: entry.at, reverse=True)

    return DashboardResponse(
        home_id=home_id,
        currency=home.currency,
        balance_minor=net_for(db, home_id, profile.id),
        open_shopping_count=int(open_count),
        purchased_shopping_count=int(purchased_count),
        open_task_count=int(task_count),
        upcoming_task_count=int(upcoming_count),
        overdue_task_count=int(overdue_count),
        task_total_count=int(task_total),
        completed_task_count=int(completed_tasks),
        total_expenses_minor=balances["total_expenses_minor"],
        total_settlements_minor=balances["total_settlements_minor"],
        settlement_count=int(settlement_count),
        last_settlement_at=last_settlement,
        member_count=balances["member_count"],
        shopping_items=[
            DashboardShoppingItem(
                id=item.id,
                name=item.name,
                quantity=item.quantity,
                purchased=item.purchased_at is not None,
            )
            for item in open_items
        ],
        tasks=[
            DashboardTask(
                id=task.id,
                title=task.title,
                due_date=task.due_date,
                assignee_id=task.assignee_id,
                completed=task.completed_at is not None,
                is_overdue=task.due_date is not None and task.due_date < today,
            )
            for task in open_tasks
        ],
        balances=[
            DashboardBalance(
                user_id=item["user_id"],
                display_name=item["display_name"],
                net_minor=item["net_minor"],
                is_active=item["is_active"],
            )
            for item in balances["items"]
        ],
        recent_activity=activity[:6],
    )
