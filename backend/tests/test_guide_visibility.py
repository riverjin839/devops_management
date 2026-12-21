"""문서 공개 범위(D-287)·축(D-286) 회귀 테스트 — 실제 DB.

- private 문서는 소유자(created_by)·admin 만 본다: 목록·트리·단건·문서 색인·RAG 키워드 모두.
- show_author=False 면 남에게 작성자를 가린다.
- 공개 범위는 소유자·admin 만 바꾼다(403).
"""
import os
import uuid

import pytest
from fastapi import HTTPException

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.work_guide import WorkGuide  # noqa: E402
from app.routers import work_guide as router  # noqa: E402
from app.schemas.work_guide import WorkGuideCreate, WorkGuideUpdate  # noqa: E402
from app.services import doc_index, rag_service  # noqa: E402
from app.services.cluster_access import ClusterScope  # noqa: E402
from app.services.tenant_scope import TenantScope  # noqa: E402


@pytest.fixture(scope="module")
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db(_schema):
    session = SessionLocal()
    yield session
    session.close()


def _scope(name, admin=False):
    return TenantScope(is_admin=admin, tenant_ids=frozenset(), username=name)


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:8]
    owner, other, admin = _scope(f"owner-{tag}"), _scope(f"other-{tag}"), _scope(f"adm-{tag}", True)
    private = router.create_guide(WorkGuideCreate(title=f"비공개 {tag}", content=f"secret {tag}",
                                                  visibility="private", doc_type="sop", service_key="k8s"), db, owner)
    anon = router.create_guide(WorkGuideCreate(title=f"익명 {tag}", author="홍길동", show_author=False,
                                               doc_type="incident", service_key="keycloak"), db, owner)
    yield {"tag": tag, "owner": owner, "other": other, "admin": admin, "private": private, "anon": anon}
    db.query(WorkGuide).filter(WorkGuide.title.like(f"% {tag}")).delete(synchronize_session=False)
    db.commit()


def _ids(rows):
    return {str(r.id) for r in rows}


def test_private_hidden_from_others(db, world):
    pid = str(world["private"].id)
    assert pid in _ids(router.list_guides(db=db, scope=world["owner"]).data)
    assert pid in _ids(router.list_guides(db=db, scope=world["admin"]).data)
    assert pid not in _ids(router.list_guides(db=db, scope=world["other"]).data)
    assert pid not in _ids(router.guide_tree(db=db, scope=world["other"]).data)
    with pytest.raises(HTTPException) as e:
        router.get_guide(world["private"].id, db, world["other"])
    assert e.value.status_code == 404
    cs = ClusterScope(frozenset())
    assert doc_index.detail_row(db, world["other"], cs, "guide", pid) is None
    assert doc_index.detail_row(db, world["owner"], cs, "guide", pid)["doc_type"] == "sop"


def test_private_not_in_rag_keyword(db, world):
    hits = rag_service._kw_work_guides(db, [f"secret {world['tag']}"], 5, world["other"])
    assert all(h["ref_id"] != str(world["private"].id) for h in hits)
    assert rag_service._kw_work_guides(db, [world["tag"]], 5, rag_service._shared_only_scope()) is not None


def test_author_hidden_for_others(db, world):
    gid = world["anon"].id
    seen = router.get_guide(gid, db, world["other"])
    assert seen.author is None and seen.author_hidden is True
    assert router.get_guide(gid, db, world["owner"]).author == "홍길동"
    row = doc_index.detail_row(db, world["other"], ClusterScope(frozenset()), "guide", str(gid))
    assert row["author"] is None and row["service_key"] == "keycloak"


def test_only_owner_changes_visibility(db, world):
    gid = world["anon"].id
    with pytest.raises(HTTPException) as e:
        router.update_guide(gid, WorkGuideUpdate(visibility="private"), db, world["other"])
    assert e.value.status_code == 403
    # 남도 본문은 고칠 수 있다(공유 문서)
    assert router.update_guide(gid, WorkGuideUpdate(content="edit"), db, world["other"]).content == "edit"
    assert router.update_guide(gid, WorkGuideUpdate(visibility="private"), db, world["admin"]).visibility == "private"
