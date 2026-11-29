"""Create shopping items and household tasks

Revision ID: 0004_shopping_tasks
Revises: 0003_expenses_settlements
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_shopping_tasks"
down_revision: str | None = "0003_expenses_settlements"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "shopping_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Text(), nullable=True),
        sa.Column("purchased_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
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
        sa.CheckConstraint("length(btrim(name)) > 0", name="ck_shopping_items_name_not_blank"),
    )
    op.create_index("ix_shopping_items_home_id", "shopping_items", ["home_id"])

    op.create_table(
        "tasks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "home_id",
            sa.Uuid(),
            sa.ForeignKey("homes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("assignee_id", sa.Uuid(), nullable=True),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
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
        sa.CheckConstraint("length(btrim(title)) > 0", name="ck_tasks_title_not_blank"),
    )
    op.create_index("ix_tasks_home_id", "tasks", ["home_id"])
    op.create_index("ix_tasks_home_due_date", "tasks", ["home_id", "due_date"])


def downgrade() -> None:
    op.drop_index("ix_tasks_home_due_date", table_name="tasks")
    op.drop_index("ix_tasks_home_id", table_name="tasks")
    op.drop_table("tasks")
    op.drop_index("ix_shopping_items_home_id", table_name="shopping_items")
    op.drop_table("shopping_items")
