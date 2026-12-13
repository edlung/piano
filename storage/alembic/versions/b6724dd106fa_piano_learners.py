"""Independent, optional learner preferences and course marks."""

from alembic import op

revision = "b6724dd106fa"
down_revision = "c4d8e1a2b7f3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE TABLE IF NOT EXISTS piano_learners (owner TEXT PRIMARY KEY, profile TEXT NOT NULL)")


def downgrade() -> None:
    op.drop_table("piano_learners")
