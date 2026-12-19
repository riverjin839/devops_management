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


def test_docs_search_cites_reader_targets_within_scope(db, world, monkeypatch):
    import asyncio
    from types import SimpleNamespace as NS

    from app.models.llm_ops import LlmWikiChunk, LlmWikiDocument, LlmWikiSource
    from app.services import cluster_access, rag_service, tenant_scope
    from app.services.assistant import executors, runner

    tag = world["tag"]
    hidden, _ = world["clusters"]
    src = LlmWikiSource(name=f"docidx-{tag}", kind="path")
    db.add(src)
    db.flush()
    doc = LlmWikiDocument(source_id=src.id, path="runbook/etcd.md", title="etcd 런북", sha="x")
    db.add(doc)
    db.flush()
    chunk = LlmWikiChunk(document_id=doc.id, source_id=src.id, heading_path="etcd 런북 › ## 조각 모음",
                         text="etcdctl defrag", line_from=12, line_to=30)
    db.add(chunk)
    db.commit()
    guide = db.query(WorkGuide).filter(WorkGuide.title == f"공유 {tag}").one()

    async def fake_retrieve(_db, _q, k=4, source_types=None, **_kw):
        assert set(source_types) == set(doc_index.RAG_KIND)
        return [
            {"source_type": "work_guide", "ref_id": str(guide.id), "title": guide.title, "snippet": "password=hunter2"},
            {"source_type": "wiki_chunk", "ref_id": str(chunk.id), "title": "x", "snippet": "etcdctl defrag"},
        ]

    monkeypatch.setattr(rag_service, "retrieve", fake_retrieve)
    monkeypatch.setattr(cluster_access, "hidden_cluster_ids", lambda _db, _u: frozenset({hidden.id}))
    monkeypatch.setattr(tenant_scope, "user_tenant_ids", lambda _db, _u: frozenset())
    ctx = executors.Ctx(db, NS(role="viewer"))
    try:
        out = asyncio.run(executors.run_tool(ctx, "docs_search", {"query": f"svc {tag}"}))
        assert out.status == "ok"
        by_kind = {d["kind"]: d for d in out.docs}
        assert by_kind["guide"]["id"] == str(guide.id)
        assert "hunter2" not in by_kind["guide"]["snippet"]
        wiki = by_kind["wiki_doc"]
        assert (wiki["id"], wiki["title"], wiki["heading"], wiki["line_range"]) == (
            str(doc.id), "etcd 런북", "etcd 런북 › ## 조각 모음", [12, 30])
        arch_titles = [d["title"] for d in out.docs if d["kind"] == "arch_doc"]
        assert arch_titles == [f"svc {tag} 1"]
        assert f"/documents/wiki_doc/{doc.id}" in out.text

        step = runner.Step(index=1, tool="docs_search", args={}, docs=out.docs)
        assert step.public(admin=False)["docs"] == out.docs
        assert "docs" not in runner.Step(index=2, tool="promql", args={}).public(admin=False)
    finally:
        db.query(LlmWikiSource).filter(LlmWikiSource.id == src.id).delete(synchronize_session=False)
        db.commit()


def _assistant_ctx(db, monkeypatch, *, hidden=frozenset(), tenants=frozenset()):
    from types import SimpleNamespace as NS

    from app.services import cluster_access, tenant_scope
    from app.services.assistant import executors

    monkeypatch.setattr(cluster_access, "hidden_cluster_ids", lambda _db, _u: frozenset(hidden))
    monkeypatch.setattr(tenant_scope, "user_tenant_ids", lambda _db, _u: frozenset(tenants))
    return executors.Ctx(db, NS(role="viewer"))


def test_docs_search_filters_kind_and_service(db, world, monkeypatch):
    import asyncio

    from app.services import rag_service
    from app.services.assistant import executors

    tag = world["tag"]
    calls = []

    async def fake_retrieve(_db, _q, k=4, source_types=None, **_kw):
        calls.append(sorted(source_types))
        guide = db.query(WorkGuide).filter(WorkGuide.title == f"공유 {tag}").one()
        note = db.query(OpsNote).filter(OpsNote.title == f"노트 {tag}").one()
        return [{"source_type": "work_guide", "ref_id": str(guide.id), "title": guide.title, "snippet": "a"},
                {"source_type": "ops_note", "ref_id": str(note.id), "title": note.title, "snippet": "b"}]

    monkeypatch.setattr(rag_service, "retrieve", fake_retrieve)
    ctx = _assistant_ctx(db, monkeypatch, tenants={world["tenant"].id})

    out = asyncio.run(executors.run_tool(ctx, "docs_search", {"query": f"svc {tag}", "kind": "arch_doc"}))
    assert calls == []  # 고른 종류에 RAG 대상이 없으면 retrieve 를 부르지 않는다
    assert {d["kind"] for d in out.docs} == {"arch_doc"}

    out = asyncio.run(executors.run_tool(ctx, "docs_search", {"query": "절차", "kind": "guide,ops_note", "service": "K8S"}))
    assert calls == [["ops_note", "work_guide"]]
    assert [d["title"] for d in out.docs] == [f"노트 {tag}"]
    assert "서비스 K8S" in out.target

    out = asyncio.run(executors.run_tool(ctx, "docs_search", {"query": "x", "kind": "trend"}))
    assert out.status == "error" and "알 수 없는 문서 종류: trend" in out.summary


def test_doc_get_reads_section_lines_and_respects_scope(db, world, monkeypatch):
    import asyncio

    from app.services.assistant import executors

    tag = world["tag"]
    guide = WorkGuide(title=f"런북 {tag}", status="active", tenant_id=world["tenant"].id,
                      content="<p>개요 문단</p><h2>복구 순서</h2><ol><li>멤버 중지</li><li>restore 실행</li></ol>"
                              "<h3>확인</h3><p>endpoint health</p><h2>참고</h2><p>password=hunter2</p>")
    db.add(guide)
    db.commit()
    member = _assistant_ctx(db, monkeypatch, tenants={world["tenant"].id})
    run = lambda ctx, args: asyncio.run(executors.run_tool(ctx, "doc_get", {"kind": "guide", "id": str(guide.id), **args}))  # noqa: E731

    out = run(member, {"heading": "문서 › ## 복구 순서"})
    assert out.status == "ok"
    assert "restore 실행" in out.text and "endpoint health" in out.text and "참고" not in out.text
    cite = out.docs[0]
    assert (cite["heading"], cite["line_range"]) == ("## 복구 순서", [2, 6])

    out = run(member, {"lines": "1-2"})
    assert out.text.endswith("개요 문단\n## 복구 순서") and out.docs[0]["line_range"] == [1, 2]

    whole = run(member, {})
    assert "hunter2" not in whole.text and whole.docs[0]["line_range"] is None

    missing = run(member, {"heading": "없는 절"})
    assert missing.status == "error" and "## 복구 순서" in missing.summary

    outsider = _assistant_ctx(db, monkeypatch)
    assert "찾을 수 없습니다" in run(outsider, {}).summary
