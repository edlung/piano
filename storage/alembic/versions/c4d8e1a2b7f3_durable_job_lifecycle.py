"""durable_job_lifecycle

Unifies both audio job contracts in ``audio_jobs``: kind, ownership/guest
capability, stage/progress/result, cancellation request, attempt/lease
fencing and lifecycle timestamps.  Rows that predate this revision are
marked ``kind='audio_job'`` (legacy contract) and legacy statuses are mapped
onto the canonical lifecycle (pending -> queued, complete -> completed).

Revision ID: c4d8e1a2b7f3
Revises: 9a69c4e03e2b
Create Date: 2026-10-11 12:00:00
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c4d8e1a2b7f3"
down_revision: Union[str, Sequence[str], None] = "9a69c4e03e2b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    from workers.api.db import (
        _JOB_COLUMN_DDL,
        _sqlite_ddl,
        pg_normalize_statements,
        pg_upgrade_statements,
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for statement in pg_upgrade_statements():
            op.execute(statement)
        for statement in pg_normalize_statements():
            op.execute(statement)
    else:
        existing = {column["name"] for column in sa.inspect(bind).get_columns("audio_jobs")}
        for column, (ddl, _) in _JOB_COLUMN_DDL.items():
            if column in existing:
                continue
            if column == "kind":
                op.execute("ALTER TABLE audio_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'audio_job'")
            else:
                op.execute(f"ALTER TABLE audio_jobs ADD COLUMN {column} {_sqlite_ddl(column, ddl, fresh=False)}")
        op.execute("UPDATE audio_jobs SET updated_at = created_at WHERE updated_at IS NULL OR updated_at = ''")
        for statement in pg_normalize_statements():
            op.execute(statement)
    op.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_status ON audio_jobs(status)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_kind_owner ON audio_jobs(kind, owner_user_id)")


def downgrade() -> None:
    # Additive lifecycle columns are kept: dropping them would destroy job
    # ownership and recovery state.  Downgrade is intentionally a no-op.
    pass
