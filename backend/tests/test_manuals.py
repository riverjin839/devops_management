"""사용 매뉴얼 편집본 — 저장·목록·충돌·되돌리기 (실제 Postgres)."""
import os
import uuid

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from fastapi import HTTPException  # noqa: E402

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension  # noqa: E402
from app.routers.manuals import ManualIn, list_manuals, reset_manual, save_manual  # noqa: E402


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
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
    username = "manual-test"
    display_name = "운영팀"
    role = "operator"


def _payload(title: str, base: str | None = None) -> ManualIn:
    return ManualIn(title=title, sections=[{"id": "a", "title": "절차", "html": "<p>x</p>"}], base_updated_at=base)


def test_save_conflict_reset(db):
    key = f"t-{uuid.uuid4().hex[:8]}"
    first = save_manual(_payload("처음"), key=key, db=db, actor=_User())
    assert list_manuals(db=db)[key]["updated_by"] == "운영팀"

    with pytest.raises(HTTPException) as exc:
        save_manual(_payload("덮어쓰기"), key=key, db=db, actor=_User())
    assert exc.value.status_code == 409

    save_manual(_payload("둘째", first["updated_at"]), key=key, db=db, actor=_User())
    assert list_manuals(db=db)[key]["title"] == "둘째"

    reset_manual(key=key, db=db, actor=_User())
    assert key not in list_manuals(db=db)
