"""K8S LLM OPS · LLM 위키 — 실제 Postgres 통합 테스트. LLM·임베딩은 monkeypatch.

- AI 진단: LLM 정상 JSON / 깨진 JSON / offline 세 경우 모두 이슈가 남고(규칙 폴백), 재실행은 같은 fingerprint 를 갱신.
- 리포트: LLM offline 이면 집계만 있는 degraded 리포트.
- 위키: .md 업로드 동기화 → 청크 저장, 같은 내용 재동기화는 변경 0.
- 해결 이슈 환류: 관련 페이지가 있으면 변경 제안 1건.
"""
import asyncio
import uuid

import pytest

from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension, _run_migrations
from app.config import settings
from app.models.cluster import Cluster
from app.models.llm_ops import (LlmOpsFinding, LlmOpsReport, LlmWikiChunk, LlmWikiPage, LlmWikiProposal,
                                LlmWikiSource)
from app.services.llm.base import LLMResult
from app.services.llm import llm_service
from app.services.llm_ops import analyzer as A
from app.services.llm_ops import collector as C
from app.services.llm_ops import report as R
from app.services.llm_ops.runlog import RunLog, create_run
from app.services.llm_wiki import compiler, sync


@pytest.fixture(scope="module", autouse=True)
def _schema():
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


@pytest.fixture
def cluster(db):
    c = Cluster(name=f"llmops-{uuid.uuid4().hex[:8]}", api_endpoint="https://127.0.0.1:6443")
    db.add(c)
    db.commit()
    yield c
    db.query(LlmOpsReport).filter(LlmOpsReport.cluster_id == c.id).delete()
    db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == c.id).delete()
    db.commit()


def _signals():
    return [
        {"source": "inspector", "group": "inspector:check.etcd_defrag", "severity": "critical", "title": "etcd DB 크기",
         "message": "db 95%", "ref": "1", "at": None, "evidence": "", "checks": [
             {"description": "상태 확인", "command": "etcdctl endpoint status -w table"}]},
        {"source": "node", "group": "node:disk_usage", "severity": "warning", "title": "DiskPressure",
         "message": "node-7", "ref": "2", "at": None, "evidence": "", "checks": []},
    ]


def test_collect_reads_both_inspectors(db, cluster):
    from datetime import datetime

    from app.models.inspector import InspectorResult
    from app.models.node_inspector import NodeInspectRun
    from app.services.inspector.catalog import ensure_seeded

    ensure_seeded(db)
    db.add(NodeInspectRun(cluster_id=cluster.id, status="done", started_at=datetime.utcnow(), findings=[
        {"check_id": "os.thp", "status": "warn", "title": "THP", "message": "always", "nodes": [{"name": "w1"}]},
        {"check_id": "os.swap", "status": "pass", "title": "swap"}]))
    for key, status in (("core.kube_system", "fail"), ("os.swap_off", "error"), ("k8s.readyz", "pass")):
        db.add(InspectorResult(cluster_id=cluster.id, item_key=key, status=status, value=f"{key} 결과",
                               nodes=[{"name": "x", "value": "False", "status": status}]))
    db.commit()
    snap = C.collect(db, cluster, sources=["node", "inspector"])
    got = {s["group"]: s for s in snap.signals}
    assert {g: s["severity"] for g, s in got.items()} == {
        "node:os.thp": "warning", "inspector:core.kube_system": "critical", "inspector:os.swap_off": "warning"}
    assert snap.counts == {"node": 2, "inspector": 3}
    step = A.rule_findings([got["inspector:core.kube_system"]], cluster.id)[0]["steps"][0]
    assert step["kind"] == "check" and step["command"].startswith("kubectl get --raw ")
    assert "K8S 인스펙터" in C.prompt_block(snap.signals)


def _patch_collect(monkeypatch, sigs):
    def fake(db, cluster, **kw):
        snap = C.Snapshot(cluster_id=cluster.id, cluster_name=cluster.name, window_hours=24)
        snap.signals = list(sigs)
        return snap
    monkeypatch.setattr(C, "collect", fake)


def _patch_llm(monkeypatch, result):
    async def fake(purpose, prompt, **kw):
        return result
    monkeypatch.setattr(llm_service, "chat_for_purpose", fake)


def _analyze(db, cluster):
    run = create_run(db, "analysis", cluster_id=cluster.id)
    return asyncio.run(A.execute_analysis(db, cluster.id, run.id, opts={"use_wiki": False}))


GOOD = ('{"findings": [{"key": "inspector:check.etcd_defrag", "severity": "critical", "title": "etcd 조각 모음 필요",'
        ' "summary": "db 가 quota 95%", "root_cause": "compaction 후 defrag 안 함", "confidence": 0.8,'
        ' "steps": [{"text": "조각 모음", "command": "etcdctl defrag --cluster"},'
        ' {"text": "확인", "command": "etcdctl endpoint status"}]}]}')


def test_analysis_llm_ok_plus_rule_fallback_for_uncovered(db, cluster, monkeypatch):
    _patch_collect(monkeypatch, _signals())
    _patch_llm(monkeypatch, LLMResult(status="ok", text=GOOD, model="m", profile="p"))
    run = _analyze(db, cluster)
    assert run.status == "succeeded"
    rows = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).all()
    assert len(rows) == 2
    etcd = next(r for r in rows if "etcd" in r.title)
    assert etcd.degraded is False
    assert [s["kind"] for s in etcd.guide_steps] == ["check", "change"]
    disk = next(r for r in rows if r is not etcd)
    assert disk.degraded is True

    # 재실행 — 같은 fingerprint 는 갱신(occurrences +1), 새 행 없음.
    _analyze(db, cluster)
    db.expire_all()
    rows = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).all()
    assert len(rows) == 2
    assert all(r.occurrences == 2 for r in rows)


def test_analysis_broken_json_falls_back_to_rules(db, cluster, monkeypatch):
    _patch_collect(monkeypatch, _signals())
    _patch_llm(monkeypatch, LLMResult(status="ok", text="죄송합니다, 분석할 수 없습니다", model="m"))
    run = _analyze(db, cluster)
    assert run.status == "partial"
    rows = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).all()
    assert len(rows) == 2 and all(r.degraded for r in rows)
    assert any("JSON" in str(ln) for ln in run.log_lines)


def test_analysis_llm_offline_keeps_llm_body_and_reopens_resolved(db, cluster, monkeypatch):
    _patch_collect(monkeypatch, _signals()[:1])
    _patch_llm(monkeypatch, LLMResult(status="ok", text=GOOD, model="m"))
    _analyze(db, cluster)
    row = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).one()
    row.state = "resolved"
    db.commit()

    _patch_llm(monkeypatch, LLMResult(status="offline", error="connection refused"))
    run = _analyze(db, cluster)
    assert run.status == "partial"
    db.expire_all()
    row = db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cluster.id).one()
    assert row.state == "open"                 # 재발 → 다시 열림
    assert row.degraded is False               # 규칙 초안이 LLM 본문을 덮지 않는다
    assert row.root_cause


def test_analysis_without_signals_makes_nothing(db, cluster, monkeypatch):
    _patch_collect(monkeypatch, [])
    called = []

    async def fake(*a, **k):
        called.append(1)
    monkeypatch.setattr(llm_service, "chat_for_purpose", fake)
    run = _analyze(db, cluster)
    assert run.status == "succeeded" and not called


def test_report_offline_is_degraded_with_deterministic_stats(db, cluster, monkeypatch):
    _patch_collect(monkeypatch, _signals())
    _patch_llm(monkeypatch, LLMResult(status="ok", text=GOOD, model="m"))
    _analyze(db, cluster)
    _patch_llm(monkeypatch, LLMResult(status="offline", error="down"))
    run = create_run(db, "report", cluster_id=cluster.id)
    rl = RunLog(db, run)
    out = asyncio.run(R.generate(db, rl, cluster_ids=[cluster.id], analyze_first=False))
    assert len(out["reports"]) == 1 and out["degraded"] is True
    rep = db.query(LlmOpsReport).filter(LlmOpsReport.cluster_id == cluster.id).one()
    assert rep.degraded is True
    assert rep.overall_status == "critical"
    assert rep.stats["issues"]["open"] == 2 and rep.stats["issues"]["critical"] == 1
    assert cluster.name in rep.markdown


def test_report_llm_ok_has_narrative(db, cluster, monkeypatch):
    _patch_llm(monkeypatch, LLMResult(status="ok", text='{"summary": "오늘은 조용함", "recommendations": ["유지"]}'))
    run = create_run(db, "report", cluster_id=cluster.id)
    out = asyncio.run(R.generate(db, RunLog(db, run), cluster_ids=[cluster.id], analyze_first=False))
    assert out["degraded"] is False
    rep = db.query(LlmOpsReport).filter(LlmOpsReport.cluster_id == cluster.id).one()
    assert rep.narrative["summary"] == "오늘은 조용함"
    assert rep.overall_status == "healthy"


@pytest.fixture
def wiki_source(db):
    src = LlmWikiSource(name=f"up-{uuid.uuid4().hex[:6]}", kind="upload", config={}, include_globs=["**/*.md"],
                        exclude_globs=[])
    db.add(src)
    db.commit()
    yield src
    db.query(LlmWikiSource).filter(LlmWikiSource.id == src.id).delete()
    db.commit()


def test_wiki_upload_sync_and_resync_noop(db, wiki_source, monkeypatch):
    async def fake_embed(text, db=None):
        return [0.1] * settings.embedding_dim
    monkeypatch.setattr(llm_service, "embed", fake_embed)
    md = "# etcd 운영\n\n## 조각 모음\n\netcdctl defrag\n\n## 백업\n\netcdctl snapshot save\n".encode()

    run = create_run(db, "wiki_sync", source_id=wiki_source.id)
    out = asyncio.run(sync.execute_sync(db, wiki_source.id, run.id, upload=("etcd.md", md), compile_after=False))
    assert out.status == "succeeded", out.error
    chunks = db.query(LlmWikiChunk).filter(LlmWikiChunk.source_id == wiki_source.id).all()
    assert len(chunks) >= 2 and all(c.embedding is not None for c in chunks)

    run2 = create_run(db, "wiki_sync", source_id=wiki_source.id)
    out2 = asyncio.run(sync.execute_sync(db, wiki_source.id, run2.id, upload=("etcd.md", md), compile_after=False))
    assert out2.summary["added"] == 0 and out2.summary["changed"] == 0


def test_wiki_sync_embedding_offline_is_partial(db, wiki_source, monkeypatch):
    async def none_embed(text, db=None):
        return None
    monkeypatch.setattr(llm_service, "embed", none_embed)
    run = create_run(db, "wiki_sync", source_id=wiki_source.id)
    out = asyncio.run(sync.execute_sync(db, wiki_source.id, run.id, upload=("a.md", b"# A\n\nbody\n"),
                                        compile_after=False))
    assert out.status in ("partial", "succeeded")
    assert wiki_source.last_sync_status == "partial"


def test_feedback_proposal_on_resolved_finding(db, cluster):
    page = LlmWikiPage(slug=f"etcd-{uuid.uuid4().hex[:6]}", title="etcd 운영", topic="etcd 조각 모음",
                       body_md="# etcd 운영\n", version=1)
    db.add(page)
    f = LlmOpsFinding(cluster_id=cluster.id, fingerprint=uuid.uuid4().hex, severity="critical",
                      title="etcd DB 크기 경고", summary="95%", root_cause="defrag 안 함", state="resolved",
                      guide_steps=[{"kind": "change", "text": "조각 모음", "command": "etcdctl defrag"}], occurrences=3)
    db.add(f)
    db.commit()
    try:
        prop = compiler.feedback_proposal(db, f, cluster.name)
        assert prop is not None and prop.page_id == page.id
        assert "운영 사례" in prop.body_md and "etcdctl defrag" in prop.body_md
        assert compiler.feedback_proposal(db, f, cluster.name) is None   # 열린 제안이 있으면 또 만들지 않는다
    finally:
        db.query(LlmWikiProposal).filter(LlmWikiProposal.page_id == page.id).delete()
        db.query(LlmWikiPage).filter(LlmWikiPage.id == page.id).delete()
        db.commit()
