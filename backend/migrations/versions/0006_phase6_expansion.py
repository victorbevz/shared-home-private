"""Add expense reversals and expansion modules

Revision ID: 0006_phase6_expansion
Revises: 0004_shopping_tasks
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0006_phase6_expansion"
down_revision: str | None = "0004_shopping_tasks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "bills",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("cadence_days", sa.Integer(), nullable=False),
        sa.Column("next_due_date", sa.Date(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("length(btrim(title)) > 0", name="ck_bills_title_not_blank"),
        sa.CheckConstraint("amount_minor > 0", name="ck_bills_amount_positive"),
        sa.CheckConstraint("cadence_days > 0", name="ck_bills_cadence_positive"),
    )
    op.create_index("ix_bills_home_id", "bills", ["home_id"])

    op.add_column(
        "expenses",
        sa.Column(
            "bill_id",
            sa.Uuid(),
            sa.ForeignKey("bills.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_expenses_bill_id", "expenses", ["bill_id"])

    op.create_table(
        "expense_reversals",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "expense_id",
            sa.Uuid(),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint("expense_id", name="uq_expense_reversals_expense"),
    )
    op.create_index("ix_expense_reversals_home_id", "expense_reversals", ["home_id"])

    op.create_table(
        "calendar_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("length(btrim(title)) > 0", name="ck_calendar_events_title_not_blank"),
        sa.CheckConstraint("ends_at > starts_at", name="ck_calendar_events_order"),
    )
    op.create_index("ix_calendar_events_home_id", "calendar_events", ["home_id"])

    op.create_table(
        "inventory_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Text(), nullable=True),
        sa.Column("added_to_shopping_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("length(btrim(name)) > 0", name="ck_inventory_items_name_not_blank"),
    )
    op.create_index("ix_inventory_items_home_id", "inventory_items", ["home_id"])

    op.create_table(
        "rotation_duties",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("member_ids", JSONB(), nullable=False),
        sa.Column("current_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("length(btrim(title)) > 0", name="ck_rotation_duties_title_not_blank"),
    )
    op.create_index("ix_rotation_duties_home_id", "rotation_duties", ["home_id"])

    op.create_table(
        "rotation_entries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "duty_id",
            sa.Uuid(),
            sa.ForeignKey("rotation_duties.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "assigned_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint("duty_id", "sequence", name="uq_rotation_entries_duty_sequence"),
    )
    op.create_index("ix_rotation_entries_home_id", "rotation_entries", ["home_id"])


def downgrade() -> None:
    op.drop_index("ix_rotation_entries_home_id", table_name="rotation_entries")
    op.drop_table("rotation_entries")
    op.drop_index("ix_rotation_duties_home_id", table_name="rotation_duties")
    op.drop_table("rotation_duties")
    op.drop_index("ix_inventory_items_home_id", table_name="inventory_items")
    op.drop_table("inventory_items")
    op.drop_index("ix_calendar_events_home_id", table_name="calendar_events")
    op.drop_table("calendar_events")
    op.drop_index("ix_expense_reversals_home_id", table_name="expense_reversals")
    op.drop_table("expense_reversals")
    op.drop_index("ix_expenses_bill_id", table_name="expenses")
    op.drop_column("expenses", "bill_id")
    op.drop_index("ix_bills_home_id", table_name="bills")
    op.drop_table("bills")
