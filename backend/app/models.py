from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    text,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Profile(Base):
    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint("length(btrim(display_name)) > 0", name="ck_profiles_display_name_not_blank"),
    )

    # References the Supabase auth subject once authentication is implemented.
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    display_name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Home(Base):
    __tablename__ = "homes"
    __table_args__ = (
        CheckConstraint("length(btrim(name)) > 0", name="ck_homes_name_not_blank"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    currency: Mapped[str] = mapped_column(Text, server_default="PLN")
    time_zone: Mapped[str] = mapped_column(Text, server_default="Europe/Warsaw")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("home_id", "user_id", name="uq_memberships_home_user"),
        CheckConstraint("role in ('owner', 'member')", name="ck_memberships_role"),
        Index(
            "uq_memberships_one_active_owner",
            "home_id",
            unique=True,
            postgresql_where=text("role = 'owner' and is_active"),
        ),
        Index("ix_memberships_user_id", "user_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    user_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE")
    )
    role: Mapped[str] = mapped_column(Text, server_default="member")
    is_active: Mapped[bool] = mapped_column(Boolean, server_default="true")
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Invite(Base):
    __tablename__ = "invites"
    __table_args__ = (Index("ix_invites_home_id", "home_id"),)

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    created_by: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE")
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    redeemed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint("length(btrim(title)) > 0", name="ck_expenses_title_not_blank"),
        CheckConstraint("amount_minor > 0", name="ck_expenses_amount_positive"),
        Index("ix_expenses_home_id", "home_id"),
        Index("ix_expenses_bill_id", "bill_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(Text)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(Text)
    spent_on: Mapped[date] = mapped_column(Date)
    bill_id: Mapped[UUID | None] = mapped_column(
        Uuid, ForeignKey("bills.id", ondelete="SET NULL")
    )
    payer_id: Mapped[UUID] = mapped_column(Uuid)
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ExpenseShare(Base):
    __tablename__ = "expense_shares"
    __table_args__ = (
        UniqueConstraint("expense_id", "user_id", name="uq_expense_shares_expense_user"),
        CheckConstraint("amount_minor > 0", name="ck_expense_shares_amount_positive"),
        Index("ix_expense_shares_home_user", "home_id", "user_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    expense_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("expenses.id", ondelete="CASCADE")
    )
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    user_id: Mapped[UUID] = mapped_column(Uuid)
    amount_minor: Mapped[int] = mapped_column(BigInteger)


class Settlement(Base):
    __tablename__ = "settlements"
    __table_args__ = (
        CheckConstraint("amount_minor > 0", name="ck_settlements_amount_positive"),
        CheckConstraint("sender_id <> recipient_id", name="ck_settlements_distinct"),
        Index("ix_settlements_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    sender_id: Mapped[UUID] = mapped_column(Uuid)
    recipient_id: Mapped[UUID] = mapped_column(Uuid)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(Text)
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (
        UniqueConstraint("user_id", "home_id", "operation", "key", name="uq_idempotency_scope"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    user_id: Mapped[UUID] = mapped_column(Uuid)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    operation: Mapped[str] = mapped_column(Text)
    key: Mapped[str] = mapped_column(Text)
    request_hash: Mapped[str] = mapped_column(Text)
    response: Mapped[dict[str, object]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ShoppingItem(Base):
    __tablename__ = "shopping_items"
    __table_args__ = (
        CheckConstraint("length(btrim(name)) > 0", name="ck_shopping_items_name_not_blank"),
        Index("ix_shopping_items_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(Text)
    quantity: Mapped[str | None] = mapped_column(Text)
    purchased_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("length(btrim(title)) > 0", name="ck_tasks_title_not_blank"),
        Index("ix_tasks_home_id", "home_id"),
        Index("ix_tasks_home_due_date", "home_id", "due_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    assignee_id: Mapped[UUID | None] = mapped_column(Uuid)
    due_date: Mapped[date | None] = mapped_column(Date)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ExpenseReversal(Base):
    __tablename__ = "expense_reversals"
    __table_args__ = (
        UniqueConstraint("expense_id", name="uq_expense_reversals_expense"),
        Index("ix_expense_reversals_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    expense_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("expenses.id", ondelete="CASCADE")
    )
    reason: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Bill(Base):
    __tablename__ = "bills"
    __table_args__ = (
        CheckConstraint("length(btrim(title)) > 0", name="ck_bills_title_not_blank"),
        CheckConstraint("amount_minor > 0", name="ck_bills_amount_positive"),
        CheckConstraint("cadence_days > 0", name="ck_bills_cadence_positive"),
        Index("ix_bills_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(Text)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(Text)
    cadence_days: Mapped[int] = mapped_column(Integer)
    next_due_date: Mapped[date] = mapped_column(Date)
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class CalendarEvent(Base):
    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint("length(btrim(title)) > 0", name="ck_calendar_events_title_not_blank"),
        CheckConstraint("ends_at > starts_at", name="ck_calendar_events_order"),
        Index("ix_calendar_events_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class InventoryItem(Base):
    __tablename__ = "inventory_items"
    __table_args__ = (
        CheckConstraint("length(btrim(name)) > 0", name="ck_inventory_items_name_not_blank"),
        Index("ix_inventory_items_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(Text)
    quantity: Mapped[str | None] = mapped_column(Text)
    added_to_shopping_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class RotationDuty(Base):
    __tablename__ = "rotation_duties"
    __table_args__ = (
        CheckConstraint("length(btrim(title)) > 0", name="ck_rotation_duties_title_not_blank"),
        Index("ix_rotation_duties_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(Text)
    member_ids: Mapped[list[Any]] = mapped_column(JSONB)
    current_index: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[UUID] = mapped_column(Uuid)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class RotationEntry(Base):
    __tablename__ = "rotation_entries"
    __table_args__ = (
        UniqueConstraint("duty_id", "sequence", name="uq_rotation_entries_duty_sequence"),
        Index("ix_rotation_entries_home_id", "home_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    home_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("homes.id", ondelete="CASCADE")
    )
    duty_id: Mapped[UUID] = mapped_column(
        Uuid, ForeignKey("rotation_duties.id", ondelete="CASCADE")
    )
    sequence: Mapped[int] = mapped_column(Integer)
    user_id: Mapped[UUID] = mapped_column(Uuid)
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
