"""initial_schema

Revision ID: 54ec312ff20f
Revises:
Create Date: 2026-06-09 08:28:10.280558
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "54ec312ff20f"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("title", sa.Text(), nullable=False, server_default="Untitled"),
        sa.Column("source_type", sa.Text(), nullable=False, server_default="midi"),
        sa.Column("data", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("idx_projects_updated", "projects", ["updated_at"], postgresql_using="btree")

    op.create_table(
        "audio_jobs",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column("file_name", sa.Text(), nullable=False),
        sa.Column("file_path", sa.Text(), nullable=False),
        sa.Column("job_path", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("backend", sa.Text(), nullable=True),
        sa.Column("task_id", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("idx_audio_jobs_task", "audio_jobs", ["task_id"], postgresql_using="btree")
    op.create_index("idx_audio_jobs_created", "audio_jobs", ["created_at"], postgresql_using="btree")


def downgrade() -> None:
    op.drop_table("audio_jobs")
    op.drop_table("projects")
