"""클러스터 상태·점검 요약 — 상태 반영을 켠 정기 실행 그룹의 최신 인스펙터 결과가 원천."""
from __future__ import annotations

import uuid
from datetime import datetime

import pytest

from app.models import Cluster, StatusEnum
from app.models.inspector import InspectorItem, InspectorResult, InspectorSchedule
from app.services import cluster_status_service as svc
from app.services.inspector import catalog as CAT
from app.services.inspector import health


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    CAT.seed_defaults(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def world(db):
    """클러스터 1개와 자기 그룹(상태 반영)에 든 항목 — K8S API 2개·Python 1개."""
    tag = uuid.uuid4().hex[:8]
    c = Cluster(name=f"status-{tag}", api_endpoint="https://127.0.0.1:65535", status=StatusEnum.healthy)
    db.add(c)
    db.flush()
    group = f"g-{tag}"
    for name, executor in (("api1", "k8s_api"), ("api2", "k8s_api"), ("py", "python")):
        db.add(InspectorItem(key=f"{tag}.{name}", title=name, area="k8s", executor=executor, target="cluster",
                             parse="text", op="not_empty", spec={"builtin": f"t.{name}"}, severity="fail", groups=[group],
                             enabled=True, cluster_ids=[], origin="user"))
    db.add(InspectorSchedule(cluster_id=c.id, group_key=group, cron="0 9 * * *"))
    db.commit()

    def put(**statuses):
        db.query(InspectorResult).filter(InspectorResult.cluster_id == c.id).delete()
        for name, st in statuses.items():
            db.add(InspectorResult(cluster_id=c.id, item_key=f"{tag}.{name}", status=st, value=f"{name} {st}",
                                   nodes=[], checked_at=datetime.utcnow()))
        db.commit()
        return svc.recompute(db, c.id)

    yield c, group, tag, put
    db.rollback()
    db.query(InspectorResult).filter(InspectorResult.cluster_id == c.id).delete()
    db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == c.id).delete()
    db.query(InspectorItem).filter(InspectorItem.key.like(f"{tag}.%")).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete()
    db.commit()


@pytest.mark.parametrize("statuses,expected", [
    ({"api1": "pass", "api2": "na", "py": "pass"}, "healthy"),
    ({"api1": "pass", "py": "warn"}, "warning"),
    ({"api1": "warn", "py": "fail"}, "critical"),
    ({"api1": "error", "api2": "pass", "py": "pass"}, "healthy"),   # 일부 수집 실패는 상태를 내리지 않는다
    ({"api1": "error", "api2": "error", "py": "fail"}, "pending"),  # API 에 못 붙으면 다른 결과와 무관하게 미연결
])
def test_worst_result_wins(db, world, statuses, expected):
    c, _, _, put = world
    assert put(**statuses)["status"] == expected
    db.refresh(c)
    assert c.status.value == expected


def test_no_results_keep_current_status(db, world):
    c, _, _, put = world
    c.status = StatusEnum.warning
    db.commit()
    out = put()
    assert out["status"] == "warning" and out["contributors"] == []


def test_only_status_groups_count(db, world):
    c, group, _, put = world
    put(py="fail")
    db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == c.id).update({"affects_status": False})
    db.commit()
    # 반영할 정기 실행이 없으면 「정기 점검」 그룹을 본다 — 이 항목은 거기 없다.
    assert all(it.groups != [group] for it, _ in health.monitored(db, c.id))


def test_item_limited_to_other_cluster_is_ignored(db, world):
    c, _, tag, put = world
    db.query(InspectorItem).filter(InspectorItem.key == f"{tag}.py").update({"cluster_ids": [str(uuid.uuid4())]})
    db.commit()
    assert put(api1="pass", py="fail")["status"] == "healthy"


def test_check_summary_lists_problems_first(db, world):
    c, _, tag, put = world
    put(api1="warn", api2="error", py="fail")
    out = health.check_summary(db, c.id)
    assert out["status"] == "critical" and out["total"] == 3
    assert out["counts"] == {"healthy": 0, "warning": 1, "critical": 1, "none": 1}
    assert [p["name"] for p in out["problems"]] == ["py", "api1"]
    assert health.check_summary(db, c.id, skip_builtin="t.py")["status"] == "warning"
