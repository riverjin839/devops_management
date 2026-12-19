"""화면 사용량 — 방문 기록과 기간별 화면 집계 (실제 Postgres)."""
import os
import uuid
from datetime import datetime, timedelta

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from pydantic import ValidationError  # noqa: E402

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.screen_visit import ScreenVisit  # noqa: E402
from app.routers.usage import VisitIn, record_visit, screen_usage  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    yield


@pytest.fixture
def db():
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


class _User:
    def __init__(self):
        self.id = str(uuid.uuid4())


def test_counts_visits_and_distinct_users_within_window(db):
    screen = f"/t-{uuid.uuid4().hex[:8]}"
    a, b = _User(), _User()
    record_visit(VisitIn(screen=screen), db=db, user=a)
    record_visit(VisitIn(screen=screen), db=db, user=a)
    record_visit(VisitIn(screen=screen), db=db, user=b)
    db.add(ScreenVisit(user_id=b.id, screen=screen, visited_at=datetime.utcnow() - timedelta(days=30)))
    db.commit()

    report = screen_usage(days=14, db=db, _=None)
    assert report.since <= datetime.utcnow() - timedelta(days=30)
    row = next(r for r in report.screens if r.screen == screen)
    assert (row.visits, row.users) == (3, 2)
    row = next(r for r in screen_usage(days=60, db=db, _=None).screens if r.screen == screen)
    assert row.visits == 4

    db.query(ScreenVisit).filter(ScreenVisit.screen == screen).delete()
    db.commit()


@pytest.mark.parametrize("bad", ["", "manager", "/" + "x" * 300])
def test_rejects_non_path_screen(bad):
    with pytest.raises(ValidationError):
        VisitIn(screen=bad)
