"""Private practice events independent of projects."""

from alembic import op

revision = "d82d4b0eda11"
down_revision = "b6724dd106fa"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE TABLE IF NOT EXISTS piano_diary (owner TEXT PRIMARY KEY, ledger TEXT NOT NULL)")


def downgrade() -> None:
    op.drop_table("piano_diary")
