"""상세 서랍 「조사」 — 근거 → 발견 규칙과 분석기 입력 조립."""
from app.services.k8s_audit import investigate as I

LABELS = {"app": "web"}


def _deploy(replicas: int = 2, ready: int = 1) -> dict:
    return {"metadata": {"name": "web", "namespace": "shop"},
            "spec": {"replicas": replicas, "selector": {"matchLabels": LABELS}},
            "status": {"readyReplicas": ready}}


def _pod(name: str, *, crash: bool = False, labels: dict | None = None) -> dict:
    cs = {"name": "app", "ready": not crash, "restartCount": 7 if crash else 0,
          "state": {"waiting": {"reason": "CrashLoopBackOff", "message": "back-off"}} if crash else {"running": {}},
          "lastState": {"terminated": {"exitCode": 1, "reason": "Error"}} if crash else {}}
    return {"metadata": {"name": name, "labels": labels if labels is not None else LABELS,
                         "ownerReferences": [{"kind": "ReplicaSet", "name": "web-6d4f8b7c9"}]},
            "status": {"phase": "Running", "containerStatuses": [cs]}}


def _material(**kw) -> dict:
    return {"pods": [], "events": [], "logs": [], "paths": [], "changes": [], "errors": [], **kw}


def test_target_pods_filters_by_selector():
    pods = [_pod("web-1"), _pod("other", labels={"app": "db"})]
    assert [p["metadata"]["name"] for p in I.target_pods("deployments", _deploy(), pods)] == ["web-1"]
    assert I.target_pods("pods", pods[1], pods) == [pods[1]]


def test_owner_of_strips_replicaset_hash():
    assert I.owner_of(_pod("web-1")) == ("deployments", "web")
    assert I.owner_of({"metadata": {"name": "solo"}}) == ("pods", "solo")


def test_findings_order_and_sources():
    material = _material(
        pods=[_pod("web-1", crash=True), _pod("web-2")],
        events=[{"type": "Warning", "reason": "BackOff", "message": "Back-off restarting", "count": 12},
                {"type": "Normal", "reason": "Pulled", "message": "ok"}],
        logs=[{"pod": "web-1", "container": "app", "previous": True,
               "text": "starting\nERROR connection refused to db:5432\n"}],
        paths=[{"service": "web", "hops": [{"step": "Service → Endpoint", "result": "fail", "check": "준비 0 / 1",
                                            "reason": "준비된 엔드포인트가 없습니다"},
                                           {"step": "Service 포트", "result": "pass", "check": "", "reason": ""}]}],
        changes=[{"kind": "deployments", "name": "web", "action": "updated", "summary": "image 1.2 → 1.3",
                  "detected_at": "2026-12-20T01:02:03Z"}],
    )
    findings = I.build_findings("deployments", _deploy(), material)
    levels = [f["level"] for f in findings]
    assert levels == sorted(levels, key={"crit": 0, "warn": 1, "info": 2}.get)
    by_source = {f["source"] for f in findings}
    assert by_source == {"relations", "path", "events", "logs", "changes"}
    crash = next(f for f in findings if "CrashLoopBackOff" in f["title"])
    assert crash["level"] == "crit" and "exit 1" in crash["evidence"]
    assert any(f["title"] == "준비 1 / 2" for f in findings)
    assert any("connection refused" in f["evidence"] for f in findings if f["source"] == "logs")
    assert not any("Pulled" in f["title"] for f in findings)


def test_healthy_resource_has_no_findings():
    material = _material(pods=[_pod("web-1"), _pod("web-2")])
    assert I.build_findings("deployments", _deploy(ready=2), material) == []


def test_context_carries_findings_and_warning_events():
    material = _material(events=[{"type": "Warning", "reason": "FailedMount", "message": "secret not found", "count": 3},
                                 {"type": "Normal", "reason": "Scheduled", "message": "ok"}],
                         logs=[{"pod": "web-1", "container": "app", "previous": False, "text": "boom"}])
    findings = I.build_findings("pods", _pod("web-1"), material)
    ctx = I.build_context("pods", "shop", "web-1", material, findings)
    assert ctx.pod_name == "pods/web-1" and ctx.namespace == "shop"
    assert [e.reason for e in ctx.events] == ["FailedMount"]
    assert "FailedMount" in ctx.describe_output and "web-1/app" in ctx.current_logs


# ── 엔드포인트 — 분석기가 죽어도 근거·발견은 돌려준다 ──────────────────────────

import uuid  # noqa: E402
from types import SimpleNamespace as NS  # noqa: E402

import pytest  # noqa: E402


@pytest.fixture
def api(monkeypatch):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension, app
    from app.models import Cluster
    from app.routers import k8s_audit as R

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    cluster = Cluster(id=uuid.uuid4(), name=f"inv-{uuid.uuid4().hex[:6]}", api_endpoint="https://x")
    db.add(cluster)
    db.commit()
    finding = {"title": "web-1 CrashLoopBackOff", "evidence": "app · restarts 7", "source": "relations", "level": "crit"}
    monkeypatch.setattr(R.A, "investigate", lambda *_a: {
        "material": {"errors": ["이벤트: forbidden"]}, "findings": [finding],
        "context": I.build_context("pods", "shop", "web-1", _material(), [finding])})
    app.dependency_overrides[get_current_user] = lambda: NS(id=str(uuid.uuid4()), username="tester", role="admin",
                                                             display_name="tester")
    try:
        yield TestClient(app), cluster.id, R, monkeypatch
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        db.delete(cluster)
        db.commit()
        db.close()


def _analyzer(result=None, exc=None):
    async def analyze(_ctx):
        if exc:
            raise exc
        return result
    return lambda _db=None: NS(analyze=analyze)


def test_investigate_endpoint_returns_conclusion(api):
    client, cid, R, mp = api
    mp.setattr(R, "get_analyzer", _analyzer(NS(root_cause="db 연결 거부로 재시작 반복", severity="critical", confidence=0.8,
                                               analyzed_by="rule_based", degraded=False, degraded_reason=None,
                                               suggested_actions=["kubectl -n shop logs web-1 --previous"],
                                               citations=[])))
    r = client.get(f"/api/v1/k8s/{cid}/resources/pods/shop/web-1/investigate")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["conclusion"].startswith("db") and body["severity"] == "critical" and not body["degraded"]
    assert body["findings"][0]["source"] == "relations" and body["errors"] == ["이벤트: forbidden"]
    assert body["actions"] == ["kubectl -n shop logs web-1 --previous"]


def test_investigate_endpoint_keeps_findings_when_analyzer_fails(api):
    client, cid, R, mp = api
    mp.setattr(R, "get_analyzer", _analyzer(exc=RuntimeError("llm down")))
    body = client.get(f"/api/v1/k8s/{cid}/resources/pods/shop/web-1/investigate").json()
    assert body["degraded"] and "llm down" in body["degraded_reason"]
    assert body["conclusion"] == "" and len(body["findings"]) == 1
