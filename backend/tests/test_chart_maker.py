"""차트메이커 — 원본 조회(읽기 전용)·권한·저장 충돌·버전 회귀 테스트.

- K8S 목록은 차트가 읽는 필드만 남긴다(Pod 본문·라벨·컨테이너 스펙은 보내지 않음).
- Prometheus 오류는 사용자가 고칠 수 있는 사유(쿼리 문법 = 400)로 돌려준다.
- 데이터 조회·저장은 클러스터 읽기 권한을 따른다. 목록에서 권한 없는 클러스터의 차트는 안 보인다.
- 저장은 base_version 낙관적 잠금 — 어긋나면 409, 저장마다 버전이 남는다.
실제 DB 로 검증한다.
"""
import json
import os
import uuid

import httpx
import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.chart_maker import ChartMakerChart  # noqa: E402
from app.models.cluster import Cluster  # noqa: E402
from app.models.tenant import ClusterBinding, Tenant, TenantMember  # noqa: E402
from app.models.user import User  # noqa: E402
from app.models.work_guide import WorkGuide  # noqa: E402
from app.services import chart_maker as svc  # noqa: E402


# ── 서비스(순수) ─────────────────────────────────────────────────────────────
def test_projections_keep_only_fields_charts_read():
    pod = {
        "metadata": {"name": "api-7d9f-x", "namespace": "shop", "labels": {"app": "api"}, "annotations": {"a": "b"},
                     "ownerReferences": [{"kind": "ReplicaSet", "name": "api-7d9f", "controller": True, "uid": "u"}]},
        "spec": {"nodeName": "w1", "containers": [{"name": "c", "env": [{"name": "SECRET", "value": "s"}]}]},
        "status": {"phase": "Running", "podIP": "10.0.0.1"},
    }
    assert svc.project_pod(pod) == {
        "metadata": {"name": "api-7d9f-x", "namespace": "shop",
                     "ownerReferences": [{"kind": "ReplicaSet", "name": "api-7d9f", "controller": True}]},
        "spec": {"nodeName": "w1"},
        "status": {"phase": "Running"},
    }
    job = {"metadata": {"name": "backup-1", "namespace": "ops", "uid": "j1", "ownerReferences": [{"kind": "CronJob", "name": "backup"}]},
           "status": {"startTime": "2026-12-01T00:00:00Z", "completionTime": "2026-12-01T00:05:00Z",
                      "conditions": [{"type": "Complete", "status": "True", "lastTransitionTime": "t", "message": "m"}]}}
    assert svc.project_job(job)["status"]["conditions"] == [{"type": "Complete", "status": "True", "lastTransitionTime": "t"}]
    assert svc.project_job(job)["metadata"]["uid"] == "j1"
    vpa = {"metadata": {"name": "api", "namespace": "shop"}, "spec": {"targetRef": {"kind": "Deployment", "name": "api"}},
           "status": {"recommendation": {"containerRecommendations": [{"containerName": "c", "target": {"cpu": "250m"},
                                                                       "upperBound": {"cpu": "1"}}]}}}
    assert svc.project_vpa(vpa)["status"]["recommendation"]["containerRecommendations"] == [{"containerName": "c", "target": {"cpu": "250m"}}]
    np_ = {"metadata": {"namespace": "shop"}, "spec": {"policyTypes": ["Ingress"], "ingress": [{"from": [{"podSelector": {}}]}]}}
    assert svc.project_netpol(np_) == {"metadata": {"namespace": "shop"}, "spec": {"policyTypes": ["Ingress"], "ingress": [{}]}}


class _Resp:
    def __init__(self, body: dict):
        self.data = json.dumps(body).encode()
        self.released = False

    def release_conn(self):
        self.released = True


def test_list_raw_follows_continue_and_caps(monkeypatch):
    calls = []

    def list_fn(**kw):
        calls.append(kw)
        if not kw.get("_continue"):
            return _Resp({"items": [{"i": 1}, {"i": 2}], "metadata": {"continue": "next"}})
        return _Resp({"items": [{"i": 3}], "metadata": {}})

    items, cut = svc._list_raw(list_fn)
    assert [i["i"] for i in items] == [1, 2, 3] and cut is False
    assert calls[0]["_preload_content"] is False and calls[1]["_continue"] == "next"

    monkeypatch.setattr(svc, "MAX_ITEMS", 2)
    items, cut = svc._list_raw(list_fn)
    assert len(items) == 2 and cut is True


def test_k8s_errors_are_explained():
    class E(Exception):
        status = 403
    assert svc._k8s_error(E()).status == 403
    assert "권한" in svc._k8s_error(E()).message


def _prom_client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_prom_call_returns_raw_result_and_explains_errors():
    def ok(req):
        assert req.url.path == "/api/v1/query"
        return httpx.Response(200, json={"status": "success", "data": {"resultType": "vector", "result": [
            {"metric": {"source_workload_namespace": "a"}, "value": [1, "2"]}]}})
    out = svc.prom_call("http://p", "api/v1/query", {"query": "up"}, client=_prom_client(ok))
    # 라벨 키는 그대로 (snake_case 를 바꾸면 화면의 sourceLabel 이 맞지 않는다)
    assert out == {"resultType": "vector", "result": [{"metric": {"source_workload_namespace": "a"}, "value": [1, "2"]}]}

    def bad(req):
        return httpx.Response(400, json={"status": "error", "error": "parse error at char 3"})
    with pytest.raises(svc.ChartSourceError) as e:
        svc.prom_call("http://p", "api/v1/query", {"query": "su("}, client=_prom_client(bad))
    assert e.value.status == 400 and "parse error" in e.value.message

    def down(req):
        raise httpx.ConnectError("refused")
    with pytest.raises(svc.ChartSourceError) as e:
        svc.prom_call("http://p", "api/v1/query", {"query": "up"}, client=_prom_client(down))
    assert e.value.status == 502


def test_guides_to_docs_links_and_text():
    a, b, c = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()

    class G:
        def __init__(self, id, title, content, category=None):
            self.id, self.title, self.content, self.category = id, title, content, category

    docs = svc.guides_to_docs([
        G(a, "배포 절차", f'<p>먼저 <a href="/work-guides/{b}">롤백</a> 과 <a href="/work-guides/{b}#x">롤백 2</a> 확인</p>'
                        f'<a href="https://example.com/work-guides/{uuid.uuid4()}">외부</a><pre>/work-guides/{c}</pre>', "배포"),
        G(b, "롤백", f"[배포](/work-guides/{a}) 참고"),
        G(c, "고립 문서", "<b>내용</b>"),
    ])
    by = {d["id"]: d for d in docs}
    assert by[str(a)]["links"] == [str(b), str(b)]      # 반복 = 참조 횟수, 없는 문서·자기 자신은 빼고
    assert by[str(b)]["links"] == [str(a)]               # Markdown 링크도
    assert by[str(c)]["links"] == [] and by[str(c)]["category"] == "기타"
    assert "<" not in by[str(a)]["text"] and by[str(a)]["url"] == f"/documents/guide/{a}"


# ── API ─────────────────────────────────────────────────────────────────────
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
    c_open = Cluster(name=f"cm-open-{tag}", api_endpoint="https://open:6443", prometheus_enabled=True,
                     prometheus_url="http://prom-open:9090")
    c_bound = Cluster(name=f"cm-bound-{tag}", api_endpoint="https://bound:6443", prometheus_enabled=True)
    c_noprom = Cluster(name=f"cm-noprom-{tag}", api_endpoint="https://np:6443", prometheus_enabled=False)
    users = {k: User(username=f"cm-{k}-{tag}", hashed_password="x", role=r)
             for k, r in (("op", "operator"), ("outsider", "operator"), ("viewer", "viewer"))}
    tenant = Tenant(name=f"cm-team-{tag}")
    db.add_all([c_open, c_bound, c_noprom, tenant, *users.values()])
    db.commit()
    db.add_all([TenantMember(tenant_id=tenant.id, user_id=users["op"].id),
                ClusterBinding(tenant_id=tenant.id, cluster_id=c_bound.id, access="read")])
    db.commit()
    yield {"tag": tag, "open": c_open, "bound": c_bound, "noprom": c_noprom, **users}
    db.rollback()
    uids = [u.id for u in users.values()]
    db.query(ChartMakerChart).filter(ChartMakerChart.title.like(f"%{tag}%")).delete(synchronize_session=False)
    db.query(WorkGuide).filter(WorkGuide.title.like(f"%{tag}%")).delete(synchronize_session=False)
    db.query(AuditLog).filter(AuditLog.actor_user_id.in_(uids)).delete(synchronize_session=False)
    db.query(ClusterBinding).filter(ClusterBinding.tenant_id == tenant.id).delete(synchronize_session=False)
    db.query(TenantMember).filter(TenantMember.tenant_id == tenant.id).delete(synchronize_session=False)
    db.query(Tenant).filter(Tenant.id == tenant.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id.in_([c_open.id, c_bound.id, c_noprom.id])).delete(synchronize_session=False)
    db.query(User).filter(User.id.in_(uids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture
def client_as():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(user):
        app.dependency_overrides[get_current_user] = lambda: user
        return TestClient(app)
    yield make
    app.dependency_overrides.pop(get_current_user, None)


def _spec(cluster: str, title: str, chart: str = "candlestick") -> dict:
    return {"chart": chart, "title": title, "cluster": cluster, "namespaces": [], "range": {"last": "24h"},
            "query": {"expr": "sum(rate(container_cpu_usage_seconds_total[5m]))", "sampleStepSec": 60, "bucketSec": 3600, "unit": "cores"},
            "referenceLines": [], "options": {"maxCandles": 60}}


def test_save_conflict_versions_and_raw_keys(client_as, world):
    cl = client_as(world["op"])
    spec = _spec(world["open"].name, f"CPU {world['tag']}")
    r = cl.post("/api/v1/chart-maker/charts", json={"spec": spec, "message": "처음"})
    assert r.status_code == 201, r.text
    body = r.json()
    cid = body["id"]
    assert body["version"] == 1 and body["cluster_id"] == str(world["open"].id)
    # 스펙 키는 camelCase 그대로 저장·응답 (zod 스키마와 같아야 한다)
    assert body["spec"]["query"]["sampleStepSec"] == 60 and body["spec"]["referenceLines"] == []

    spec2 = {**spec, "title": f"CPU 2 {world['tag']}"}
    r = cl.put(f"/api/v1/chart-maker/charts/{cid}", json={"spec": spec2, "base_version": 1, "message": "제목"})
    assert r.status_code == 200, r.text
    assert r.json()["version"] == 2 and [v["version"] for v in r.json()["versions"]] == [2, 1]

    r = cl.put(f"/api/v1/chart-maker/charts/{cid}", json={"spec": spec, "base_version": 1})
    assert r.status_code == 409 and "v2" in r.json()["detail"]

    r = cl.get(f"/api/v1/chart-maker/charts/{cid}/versions/1")
    assert r.status_code == 200 and r.json()["spec"]["title"] == spec["title"] and r.json()["message"] == "처음"
    assert cl.get(f"/api/v1/chart-maker/charts/{cid}/versions/9").status_code == 404


def test_spec_checks(client_as, world):
    cl = client_as(world["op"])
    r = cl.post("/api/v1/chart-maker/charts", json={"spec": _spec("없는-클러스터", f"x {world['tag']}")})
    assert r.status_code == 422 and "등록되지 않은 클러스터" in r.json()["detail"]
    r = cl.post("/api/v1/chart-maker/charts", json={"spec": {**_spec(world["open"].name, f"x {world['tag']}"), "chart": "pie"}})
    assert r.status_code == 422
    # 문서 차트는 클러스터 없이
    arc = {"chart": "arc", "title": f"문서 {world['tag']}", "cluster": "아무거나", "namespaces": [], "range": {"last": "24h"},
           "docs": {"source": "pep"}, "options": {}}
    r = cl.post("/api/v1/chart-maker/charts", json={"spec": arc})
    assert r.status_code == 201 and r.json()["cluster_id"] is None


def test_cluster_access_scopes_data_and_list(client_as, world, monkeypatch):
    member, outsider = client_as(world["op"]), None
    r = member.post("/api/v1/chart-maker/charts", json={"spec": _spec(world["bound"].name, f"묶인 {world['tag']}")})
    assert r.status_code == 201, r.text
    cid = r.json()["id"]

    outsider = client_as(world["outsider"])
    titles = [c["title"] for c in outsider.get("/api/v1/chart-maker/charts").json()]
    assert f"묶인 {world['tag']}" not in titles
    assert outsider.get(f"/api/v1/chart-maker/charts/{cid}").status_code == 404
    names = [c["name"] for c in outsider.get("/api/v1/chart-maker/meta").json()["clusters"]]
    assert world["bound"].name not in names and world["open"].name in names
    r = outsider.post(f"/api/v1/chart-maker/clusters/{world['bound'].id}/prom/query", json={"expr": "up"})
    assert r.status_code == 403
    r = outsider.get(f"/api/v1/chart-maker/clusters/{world['bound'].id}/k8s/pods")
    assert r.status_code == 403
    r = outsider.post("/api/v1/chart-maker/charts", json={"spec": _spec(world["bound"].name, f"남의 {world['tag']}")})
    assert r.status_code == 403

    # 읽기 바인딩이어도 조회는 된다 (POST 지만 읽기)
    seen = {}

    def fake_prom(url, path, params, client=None):
        seen.update(url=url, path=path, params=params)
        return {"resultType": "vector", "result": [{"metric": {"pod_name": "a"}, "value": [1, "3"]}]}
    import app.routers.chart_maker as router_mod
    monkeypatch.setattr(router_mod, "prom_call", fake_prom)
    member = client_as(world["op"])
    r = member.post(f"/api/v1/chart-maker/clusters/{world['bound'].id}/prom/query", json={"expr": "up", "time": 1700000000})
    assert r.status_code == 200 and r.json()["result"][0]["metric"] == {"pod_name": "a"}
    assert seen["path"] == "api/v1/query" and seen["params"] == {"query": "up", "time": "1700000000.0"}

    r = member.post(f"/api/v1/chart-maker/clusters/{world['open'].id}/prom/query_range",
                    json={"expr": "up", "start": 0, "end": 86400 * 30, "step": 15})
    assert r.status_code == 422 and "11,000" in r.json()["detail"]
    r = member.post(f"/api/v1/chart-maker/clusters/{world['open'].id}/prom/query_range",
                    json={"expr": "up", "start": 0, "end": 3600, "step": 60})
    assert r.status_code == 200 and seen["url"] == "http://prom-open:9090" and seen["path"] == "api/v1/query_range"


def test_prometheus_off_and_kubeconfig_missing_are_explained(client_as, world):
    cl = client_as(world["op"])
    r = cl.post(f"/api/v1/chart-maker/clusters/{world['noprom'].id}/prom/query", json={"expr": "up"})
    assert r.status_code == 409 and "Prometheus 연동이 꺼져" in r.json()["detail"]
    r = cl.get(f"/api/v1/chart-maker/clusters/{world['open'].id}/k8s/pods")
    assert r.status_code == 409 and "kubeconfig" in r.json()["detail"]
    assert cl.get(f"/api/v1/chart-maker/clusters/{world['open'].id}/k8s/secrets").status_code == 404


def test_docs_from_knowledge_hub(client_as, world, db):
    a = WorkGuide(title=f"배포 {world['tag']}", content="", category=f"cat-{world['tag']}", status="active")
    b = WorkGuide(title=f"보관 {world['tag']}", content="", category=f"cat-{world['tag']}", status="archived")
    db.add_all([a, b])
    db.commit()
    a.content = f'<a href="/work-guides/{a.id}">자기</a>'
    db.commit()
    cl = client_as(world["viewer"])
    r = cl.get("/api/v1/chart-maker/docs", params={"scope": f"cat-{world['tag']}"})
    assert r.status_code == 200, r.text
    docs = r.json()["docs"]
    assert [d["title"] for d in docs] == [f"배포 {world['tag']}"]   # 보관 문서는 빼고
    assert docs[0]["links"] == []                                    # 자기 참조는 세지 않음
    assert cl.get("/api/v1/chart-maker/docs", params={"source": "git"}).status_code == 400


def test_delete_needs_operator(client_as, world):
    op = client_as(world["op"])
    cid = op.post("/api/v1/chart-maker/charts", json={"spec": _spec(world["open"].name, f"지울 {world['tag']}")}).json()["id"]
    viewer = client_as(world["viewer"])
    assert viewer.delete(f"/api/v1/chart-maker/charts/{cid}").status_code == 403
    op = client_as(world["op"])
    assert op.delete(f"/api/v1/chart-maker/charts/{cid}").status_code == 204
    assert op.get(f"/api/v1/chart-maker/charts/{cid}").status_code == 404


def test_feature_access_covers_chart_maker_api():
    from app.auth.feature_access import feature_for_path

    assert feature_for_path("/api/v1/chart-maker/charts") == "/chart-maker"
    assert feature_for_path("/api/v1/chart-maker/clusters/x/prom/query") == "/chart-maker"
