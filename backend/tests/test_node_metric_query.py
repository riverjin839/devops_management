"""노드 메트릭 조회식 — 해석·간격 평균·잇기·묶기, 차트메이커 API(실제 DB)."""
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest

os.environ["DATABASE_URL"] = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.services.node_metrics import query as Q  # noqa: E402

T0 = datetime.utcnow().replace(second=0, microsecond=0) - timedelta(hours=1)
START = T0.replace(tzinfo=timezone.utc).timestamp()


@pytest.mark.parametrize("expr,agg,by", [
    ('node_metric{metric="cpu_percent"}', None, ()),
    (' avg ( node_metric { metric = "cpu_percent" , node=~"w1|w2.*", } ) ', "avg", ()),
    ('max by (node, instance) (node_metric{metric="cpu_percent",instance!="sr0"})', "max", ("node", "instance")),
])
def test_parse(expr, agg, by):
    q = Q.parse(expr)
    assert (q.metric, q.agg, q.by) == ("cpu_percent", agg, by)


@pytest.mark.parametrize("expr,reason", [
    ("up", "모양"), ('rate(node_metric{metric="a"})', "모양"), ('avg(node_metric{metric="a"}', "모양"), ('node_metric{metric="a"}) + 1', "모양"),
    ("node_metric{}", "고르세요"), ('node_metric{metric=~"a"}', "하나만"), ('node_metric{metric="a",pod="b"}', "pod"),
    ('node_metric{metric="a" node="b"}', "읽지 못했습니다"), ('node_metric{metric="a",node=~"(a+)+"}', "=~"), ('node_metric{metric="a",node=~"w*"}', "=~"),
    ('sum by (pod) (node_metric{metric="a"})', "pod"),
])
def test_parse_rejects(expr, reason):
    with pytest.raises(Q.QueryError, match=reason):
        Q.parse(expr)


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.models.node_metric import NodeMetricDef, NodeMetricSource
    from app.services.node_metrics.service import seed

    try:
        engine.connect().close()
    except Exception:  # noqa: BLE001
        pytest.skip("PostgreSQL 이 필요합니다")
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    seed(s)
    yield s
    s.rollback()
    s.query(NodeMetricDef).delete()
    s.query(NodeMetricSource).delete()
    s.commit()
    s.close()


@pytest.fixture
def cluster(db):
    from app.models.cluster import Cluster
    from app.models.node_metric import NodeMetricSample

    c = Cluster(name=f"nq-{uuid.uuid4().hex[:8]}", api_endpoint="https://x:6443")
    db.add(c)
    db.flush()

    def put(node, seconds, **values):
        db.add(NodeMetricSample(cluster_id=c.id, node=node, at=T0 + timedelta(seconds=seconds), values=values))

    for m in range(10):
        put("w1", m * 60 + 5, cpu_percent={"": 10 * m}, utilization={"sda": 1, "sdb": 3})
        if m < 3:  # 3분 뒤 보고가 끊긴다
            put("w2", m * 60 + 30, cpu_percent={"": 50})
    db.commit()
    yield c
    db.rollback()
    db.delete(c)
    db.commit()


def ranged(db, cluster, expr, end=600, step=60):
    out = Q.query_range(db, cluster.id, expr, START, START + end, step)["result"]
    return {tuple(s["metric"].values()): {int(t - START): float(v) for t, v in s["values"]} for s in out}


def test_range_average_hold_and_gap(db, cluster):
    got = ranged(db, cluster, 'node_metric{metric="cpu_percent"}')
    assert got["cpu_percent", "w1", ""][120] == 20 and got["cpu_percent", "w1", ""][540] == 90
    # 기본 주기 60초 × 3 — 마지막 보고(120초 칸)부터 세 칸까지만 잇고 그 뒤는 비운다
    assert list(got["cpu_percent", "w2", ""]) == [0, 60, 120, 180, 240]
    # 간격이 보고보다 길면 평균, 짧으면 이어서 채운다
    assert ranged(db, cluster, 'node_metric{metric="cpu_percent",node="w1"}', step=300)["cpu_percent", "w1", ""] == {0: 20, 300: 70}
    assert ranged(db, cluster, 'node_metric{metric="cpu_percent",node="w1"}', end=59, step=15)["cpu_percent", "w1", ""] == {0: 0, 15: 0, 30: 0, 45: 0}


def test_range_ignores_samples_after_end(db, cluster):
    # 300초 칸의 보고는 305초에 왔다 — 기간 밖이라 쓰지 않고 직전 칸을 잇는다
    assert ranged(db, cluster, 'node_metric{metric="cpu_percent",node="w1"}', end=300)["cpu_percent", "w1", ""] == {0: 0, 60: 10, 120: 20, 180: 30, 240: 40, 300: 40}


def test_aggregate_and_matchers(db, cluster):
    assert ranged(db, cluster, 'avg(node_metric{metric="cpu_percent"})')[()][60] == 30
    assert ranged(db, cluster, 'max by (node) (node_metric{metric="utilization"})') == {("w1",): {t: 3 for t in range(0, 601, 60)}}
    assert set(ranged(db, cluster, 'node_metric{metric="utilization",instance!~"sda|x.*"}')) == {("utilization", "w1", "sdb")}
    assert ranged(db, cluster, 'node_metric{metric="cpu_percent",node=~"z.*"}') == {}


def test_instant(db, cluster):
    def at(sec, expr='node_metric{metric="cpu_percent"}'):
        return {s["metric"].get("node"): float(s["value"][1]) for s in Q.query_instant(db, cluster.id, expr, START + sec)["result"]}

    assert at(200) == {"w1": 30, "w2": 50} and at(600) == {"w1": 90}
    assert at(200, 'sum(node_metric{metric="cpu_percent"})') == {None: 80}


def test_limits_and_unknown_metric(db, cluster, monkeypatch):
    with pytest.raises(Q.QueryError, match="없는 메트릭"):
        ranged(db, cluster, 'node_metric{metric="nope"}')
    # 노드마다 대상이 여럿이어도 묶은 결과가 한도 안이면 그린다
    monkeypatch.setattr(Q, "MAX_RESULT", 12)
    assert len(ranged(db, cluster, 'avg(node_metric{metric="utilization"})')[()]) == 11
    with pytest.raises(Q.QueryError, match="너무 많습니다"):
        ranged(db, cluster, 'node_metric{metric="utilization"}')
    monkeypatch.setattr(Q, "MAX_READ", 12)
    with pytest.raises(Q.QueryError, match="너무 많습니다"):
        ranged(db, cluster, 'avg(node_metric{metric="utilization"})')


def test_api_follows_cluster_access(db, cluster):
    from fastapi import HTTPException
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.models.user import User
    from app.routers import chart_maker as router

    app.dependency_overrides[get_current_user] = lambda: User(id=str(uuid.uuid4()), username="nq", role="admin", is_active=True)
    base = f"/api/v1/chart-maker/clusters/{cluster.id}/node-metrics"
    body = {"expr": 'node_metric{metric="cpu_percent"}', "start": START, "end": START + 600, "step": 60}
    real = router.require_cluster_access
    try:
        client = TestClient(app)
        flags = {c["id"]: c["node_metrics"] for c in client.get("/api/v1/chart-maker/meta").json()["clusters"]}
        assert flags[str(cluster.id)] is False
        r = client.post(f"{base}/query_range", json=body).json()
        assert r["resultType"] == "matrix" and len(r["result"]) == 2
        assert len(client.post(f"{base}/query", json={"expr": body["expr"], "time": START + 200}).json()["result"]) == 2
        bad = client.post(f"{base}/query", json={"expr": "node_metric{}"})
        assert bad.status_code == 422 and "메트릭을 고르세요" in bad.json()["detail"]
        assert client.post(f"{base}/query_range", json={**body, "step": 0.01}).status_code == 422

        def deny(*_a):
            raise HTTPException(status_code=403, detail="권한 없음")
        router.require_cluster_access = deny
        assert client.post(f"{base}/query_range", json=body).status_code == 403
        assert client.post(f"{base}/query", json={"expr": body["expr"]}).status_code == 403
    finally:
        router.require_cluster_access = real
        app.dependency_overrides.pop(get_current_user, None)
