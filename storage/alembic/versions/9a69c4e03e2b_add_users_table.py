"""add_users_table

Revision ID: 9a69c4e03e2b
Revises: 54ec312ff20f
Create Date: 2026-06-09 08:44:53.178217
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "9a69c4e03e2b"
down_revision: Union[str, Sequence[str], None] = "54ec312ff20f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("username", sa.Text(), unique=True, nullable=False),
        sa.Column("email", sa.Text(), nullable=False, server_default=""),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("idx_users_username", "users", ["username"], unique=True)

    # Add user_id to projects for ownership
    op.add_column("projects", sa.Column("user_id", sa.Text(), nullable=True))
    op.create_index("idx_projects_user", "projects", ["user_id"])


def downgrade() -> None:
    op.drop_index("idx_projects_user")
    op.drop_column("projects", "user_id")
    op.drop_table("users")
