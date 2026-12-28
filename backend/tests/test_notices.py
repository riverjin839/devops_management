"""공지사항 — 작성·목록 정렬(고정 먼저)·필터·수정·삭제 (실제 Postgres)."""
import os
import uuid

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from fastapi import HTTPException  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.notice import Notice  # noqa: E402
from app.routers.notices import create_notice, delete_notice, get_notice, list_notices, update_notice  # noqa: E402
from app.schemas.notice import NoticeCreate, NoticeUpdate  # noqa: E402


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
        self.username = f"notice-{uuid.uuid4().hex[:10]}"
        self.display_name = "운영팀"
        self.role = "operator"


@pytest.fixture
def actor(db):
    u = _User()
    yield u
    db.query(Notice).filter(Notice.created_by == u.username).delete()
    db.commit()


def _mine(rows, actor):
    return [r for r in rows if r.created_by == actor.username]


def test_create_list_pinned_first(db, actor):
    tag = uuid.uuid4().hex[:6]
    create_notice(NoticeCreate(title=f"{tag} 일반"), db=db, actor=actor)
    create_notice(NoticeCreate(title=f"{tag} 고정", kind="점검", pinned=True, target="K8S"), db=db, actor=actor)

    rows = _mine(list_notices(kind=None, q=tag, limit=200, db=db), actor)
    assert [r.title for r in rows] == [f"{tag} 고정", f"{tag} 일반"]
    assert rows[0].author == "운영팀" and rows[0].target == "K8S"

    only = _mine(list_notices(kind="점검", q=tag, limit=200, db=db), actor)
    assert [r.title for r in only] == [f"{tag} 고정"]


def test_update_and_delete(db, actor):
    row = create_notice(NoticeCreate(title="수정 전"), db=db, actor=actor)
    updated = update_notice(row.id, NoticeUpdate(title="수정 후", pinned=True), db=db, actor=actor)
    assert updated.title == "수정 후" and updated.pinned and updated.kind == "안내"

    delete_notice(row.id, db=db, actor=actor)
    with pytest.raises(HTTPException) as e:
        get_notice(row.id, db=db)
    assert e.value.status_code == 404


def test_kind_is_validated():
    with pytest.raises(ValidationError):
        NoticeCreate(title="x", kind="기타")
