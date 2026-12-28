"""서비스 구성 — 자동 기준 버전(V1), 날짜별 수집 이력·diff·원복(실제 DB)."""
import os
import uuid
from datetime import datetime, timedelta

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    yield session
    session.close()


@pytest.fixture
def cluster(db):
    from app.models import ClusterConfigSnapshot
    from app.models.cluster import Cluster
    from app.models.service_config import ServiceConfigVersion
    from app.services.service_config.catalog_seed import seed_catalog

    seed_catalog(db)
    c = Cluster(name=f"svch-{uuid.uuid4().hex[:8]}", api_endpoint="https://svc:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.query(ServiceConfigVersion).filter(ServiceConfigVersion.cluster_id == c.id).delete(synchronize_session=False)
    db.query(ClusterConfigSnapshot).filter(ClusterConfigSnapshot.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


def _snap(db, cluster, component, runtime, at):
    from app.models import ClusterConfigSnapshot

    db.add(ClusterConfigSnapshot(cluster_id=cluster.id, component=component, category="os", data={"runtime": runtime},
                                 content_hash=uuid.uuid4().hex, collected_at=at))
    db.commit()


def test_as_of_picks_last_before_cut():
    from types import SimpleNamespace as NS

    from app.services.service_config import history as H

    t0 = datetime(2026, 11, 20, 10)
    snaps = [NS(component="a", collected_at=t0), NS(component="a", collected_at=t0 + timedelta(days=2)),
             NS(component="b", collected_at=t0 + timedelta(days=1))]
    got = {s.component: s.collected_at for s in H.as_of(snaps, t0 + timedelta(days=1, hours=1))}
    assert got == {"a": t0, "b": t0 + timedelta(days=1)}
    assert {s.collected_at for s in H.as_of(snaps, None)} == {t0 + timedelta(days=2), t0 + timedelta(days=1)}


def test_auto_baseline_history_diff_and_restore(db, cluster):
    from app.services.service_config import history as H
    from app.services.service_config import view as V

    # 수집 값이 없으면 자동 V1 을 만들지 않는다
    assert H.ensure_baseline(db, cluster, "linux") is False

    now = datetime.utcnow()
    d3 = now - timedelta(days=3)
    _snap(db, cluster, "node_params:w1", {"vm.swappiness": "60", "net.core.somaxconn": "128"}, d3)
    _snap(db, cluster, "node_params:w2", {"vm.swappiness": "60", "net.core.somaxconn": "128"}, d3)

    # 첫 화면 조회 때 자동 V1(가져옴) — 두 번 불러도 하나만
    assert H.ensure_baseline(db, cluster, "linux") is True
    assert H.ensure_baseline(db, cluster, "linux") is False
    vs = V.list_versions(db, cluster.id, "linux")
    assert [v.version_no for v in vs] == [1] and vs[0].status == "imported"

    # 오늘 w1 만 값이 바뀜
    _snap(db, cluster, "node_params:w1", {"vm.swappiness": "1", "net.core.somaxconn": "4096"}, now - timedelta(minutes=5))

    hist = H.history_days(db, cluster, "linux")
    days = [d["day"] for d in hist["days"]]
    assert len(days) == 2 and days[0] > days[1]  # 최신 날짜 먼저
    assert hist["days"][0]["changed_keys"] == 0      # 오늘 끝 = 지금
    assert hist["days"][1]["changed_keys"] == 2      # 3일 전 값은 지금과 두 키가 다름
    assert hist["days"][1]["sources"] == ["노드 에이전트"]

    old_day = datetime.fromisoformat(hist["days"][1]["day"]).date()
    diff = H.history_diff(db, cluster, "linux", old_day)
    rows = {r["key"]: r for r in diff["rows"]}
    assert rows["vm.swappiness"]["then"] == "60" and rows["vm.swappiness"]["now"] == "1"
    assert rows["vm.swappiness"]["nodes"] == ["w1"] and rows["vm.swappiness"]["change"] == "changed"
    assert all(u["key"] != "vm.swappiness" for u in diff["unchanged"])

    # 원복 = 그날 값으로 새 버전(저장됨·미적용). V1 이 이미 60 이면 바뀐 것이 없어 422
    with pytest.raises(V.ServiceConfigError) as e:
        H.restore_day(db, cluster, "linux", old_day, None, "tester")
    assert e.value.status == 422

    # V1 과 다른 V2 를 저장한 뒤 원복하면 V3 가 그날 값으로
    V.save_version(db, cluster, "linux", None, 1, {**(vs[0].values or {}), "vm.swappiness": "10"}, "test", "tester")
    out = H.restore_day(db, cluster, "linux", old_day, None, "tester")
    assert out["version"]["version_no"] == 3 and out["version"]["status"] == "saved"
    v3 = V.list_versions(db, cluster.id, "linux")[0]
    assert v3.values["vm.swappiness"] == "60" and v3.values["net.core.somaxconn"] == "128"

    # 최신 버전이 이미 그날 값이면 새 버전 없이 '다시 적용' 안내(422)
    with pytest.raises(V.ServiceConfigError) as e:
        H.restore_day(db, cluster, "linux", old_day, None, "tester")
    assert e.value.status == 422 and "다시 적용" in str(e.value.detail)

    # 오늘 값으로 원복하려 하면 되돌릴 것이 없다
    today = datetime.fromisoformat(hist["days"][0]["day"]).date()
    with pytest.raises(V.ServiceConfigError) as e:
        H.restore_day(db, cluster, "linux", today, None, "tester")
    assert e.value.status == 422
