"""문서 허브 색인 — 종류별 어댑터가 원래 목록 API 와 같은 가시 범위를 따르고, 문제 행이 먼저 오는지.

실제 DB 로 검증한다.
"""
import os
import uuid
from datetime import date, datetime, timedelta

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.cluster import Cluster  # noqa: E402
from app.models.lake_service import LakeService  # noqa: E402
from app.models.llm_ops import LlmOpsReport  # noqa: E402
from app.models.ops_note import OpsNote  # noqa: E402
from app.models.service_arch_doc import ServiceArchDoc  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.models.work_guide import WorkGuide  # noqa: E402
from app.services import doc_index  # noqa: E402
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


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:8]
    tenant = Tenant(name=f"docidx-{tag}")
    clusters = [Cluster(name=f"docidx-{tag}-{i}", api_endpoint="https://x") for i in range(2)]
    db.add_all([tenant, *clusters])
    db.flush()
    old = datetime.utcnow() - timedelta(days=3)
    db.add_all([
        WorkGuide(title=f"공유 {tag}", status="active", updated_at=datetime.utcnow()),
        WorkGuide(title=f"재게시 {tag}", status="active", confluence_page_id="1",
                  confluence_sync_status="modified", updated_at=old),
        WorkGuide(title=f"비공개 {tag}", status="active", tenant_id=tenant.id, content="<p>비밀 절차</p>"),
        OpsNote(title=f"노트 {tag}", service="k8s", tenant_id=tenant.id),
    ])
    for i, c in enumerate(clusters):
        svc = LakeService(cluster_id=c.id, service_type="custom", name=f"svc {tag} {i}", endpoint_url="http://x")
        db.add(svc)
        db.flush()
        db.add(ServiceArchDoc(lake_service_id=svc.id, cluster_id=c.id, namespace="ns",
                              last_sync_status="failed" if i == 0 else "ok", sync_error="연결 거부"))
        db.add(LlmOpsReport(scope_key=str(c.id), cluster_id=c.id, report_date=date.today(), degraded=False))
    db.commit()
    yield {"tag": tag, "tenant": tenant, "clusters": clusters}
    db.rollback()
    db.query(WorkGuide).filter(WorkGuide.title.like(f"%{tag}%")).delete(synchronize_session=False)
    db.query(OpsNote).filter(OpsNote.title.like(f"%{tag}%")).delete(synchronize_session=False)
    for c in clusters:
        db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.query(Tenant).filter(Tenant.id == tenant.id).delete(synchronize_session=False)
    db.commit()


def _titles(rows):
    return [r["title"] for r in rows]


def test_tenant_scoped_kinds_hide_other_tenants(db, world):
    tag = world["tag"]
    outsider = TenantScope(is_admin=False, tenant_ids=frozenset())
    member = TenantScope(is_admin=False, tenant_ids=frozenset({world["tenant"].id}))
    open_cs = ClusterScope(frozenset())

    rows = doc_index.collect(db, outsider, open_cs, kinds=("guide", "ops_note"), q=tag)
    assert sorted(_titles(rows)) == sorted([f"공유 {tag}", f"재게시 {tag}"])

    rows = doc_index.collect(db, member, open_cs, kinds=("guide", "ops_note"), q=tag)
    assert {f"비공개 {tag}", f"노트 {tag}"} <= set(_titles(rows))


def test_problem_rows_come_first_with_reason(db, world):
    tag = world["tag"]
    rows = doc_index.collect(db, TenantScope(is_admin=True, tenant_ids=frozenset()), ClusterScope(frozenset()),
                             kinds=("guide",), q=tag)
    assert rows[0]["title"] == f"재게시 {tag}"
    assert rows[0]["problem"] == "재게시 필요"
    assert rows[0]["source"] == "confluence"
    assert rows[0]["open_url"] == f"/documents/guide/{rows[0]['id']}"
    assert rows[0]["origin_url"] == f"/work-guides/{rows[0]['id']}"


def test_cluster_scoped_kinds_hide_hidden_clusters(db, world):
    tag = world["tag"]
    hidden, shown = world["clusters"]
    ts = TenantScope(is_admin=False, tenant_ids=frozenset())
    cs = ClusterScope(frozenset({hidden.id}))

    arch = doc_index.collect(db, ts, cs, kinds=("arch_doc",), q=f"svc {tag}")
    assert _titles(arch) == [f"svc {tag} 1"]

    reports = [r for r in doc_index.collect(db, ts, cs, kinds=("ops_report",), q=None)
               if r["category"] in (hidden.name, shown.name)]
    assert [r["category"] for r in reports] == [shown.name]

    arch_all = doc_index.collect(db, ts, ClusterScope(frozenset()), kinds=("arch_doc",), q=f"svc {tag}")
    assert arch_all[0]["problem"] == "현행화 실패 — 연결 거부"


def test_api_filters_and_rejects_unknown_kind(db, world):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    user = User(username=f"docidx-{world['tag']}", hashed_password="x", role="admin")
    db.add(user)
    db.commit()
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        client = TestClient(app)
        res = client.get("/api/v1/docs/index", params={"q": world["tag"], "kind": "guide", "state": "problem"})
        assert res.status_code == 200
        body = res.json()
        assert body["problems"] == 1
        assert _titles(body["items"]) == [f"재게시 {world['tag']}"]

        assert client.get("/api/v1/docs/index", params={"kind": "nope"}).status_code == 422

        summary = client.get("/api/v1/docs/index/summary").json()
        kinds = {k["kind"]: k for k in summary["kinds"]}
        assert set(kinds) == set(doc_index.ALL_KINDS)
        assert kinds["guide"]["problems"] >= 1
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        db.query(User).filter(User.id == user.id).delete(synchronize_session=False)
        db.commit()


def test_detail_respects_scope_and_returns_body(db, world):
    tag = world["tag"]
    secret = db.query(WorkGuide).filter(WorkGuide.title == f"비공개 {tag}").one()
    outsider = TenantScope(is_admin=False, tenant_ids=frozenset())
    member = TenantScope(is_admin=False, tenant_ids=frozenset({world["tenant"].id}))
    open_cs = ClusterScope(frozenset())

    assert doc_index.detail(db, outsider, open_cs, "guide", str(secret.id)) is None
    assert doc_index.related(db, outsider, open_cs, "guide", str(secret.id)) == []
    assert doc_index.detail(db, member, open_cs, "guide", "not-a-uuid") is None
    assert doc_index.detail(db, member, open_cs, "sheet", str(secret.id)) is None  # 열람 화면 없는 종류

    doc = doc_index.detail(db, member, open_cs, "guide", str(secret.id))
    assert doc["body_format"] == "html" and doc["body"] == "<p>비밀 절차</p>"

    hidden = world["clusters"][0]
    arch = db.query(ServiceArchDoc).filter(ServiceArchDoc.cluster_id == hidden.id).one()
    assert doc_index.detail(db, outsider, ClusterScope(frozenset({hidden.id})), "arch_doc", str(arch.id)) is None


def test_related_falls_back_to_title_words_without_embedding(db, world):
    tag = world["tag"]
    admin = TenantScope(is_admin=True, tenant_ids=frozenset())
    me = db.query(WorkGuide).filter(WorkGuide.title == f"공유 {tag}").one()
    rel = doc_index.related(db, admin, ClusterScope(frozenset()), "guide", str(me.id))
    titles = _titles(rel)
    assert f"공유 {tag}" not in titles
    assert f"재게시 {tag}" in titles


def test_related_uses_stored_embeddings_within_scope(db, world):
    from app.config import settings

    tag = world["tag"]
    dim = settings.embedding_dim
    base = [1.0] + [0.0] * (dim - 1)
    near = [0.9, 0.1] + [0.0] * (dim - 2)
    me = db.query(WorkGuide).filter(WorkGuide.title == f"공유 {tag}").one()
    other = db.query(WorkGuide).filter(WorkGuide.title == f"재게시 {tag}").one()
    secret = db.query(WorkGuide).filter(WorkGuide.title == f"비공개 {tag}").one()
    me.embedding, other.embedding, secret.embedding = base, near, base
    db.commit()

    outsider = TenantScope(is_admin=False, tenant_ids=frozenset())
    rel = doc_index.related(db, outsider, ClusterScope(frozenset()), "guide", str(me.id))
    titles = _titles(rel)
    assert f"재게시 {tag}" in titles and f"비공개 {tag}" not in titles and f"공유 {tag}" not in titles
    assert next(r for r in rel if r["title"] == f"재게시 {tag}")["similarity"] > 0.9
