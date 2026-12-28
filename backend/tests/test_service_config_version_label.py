"""서비스 구성 설정 버전의 날짜 이름(YYYYMMDD-HH:MM) — 순수 함수 + 적용 설정 시간대."""
import os
from datetime import datetime

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

import uuid  # noqa: E402

import pytest  # noqa: E402

from app.services.service_config import version_label as VL  # noqa: E402


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension, _run_migrations

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    session = SessionLocal()
    yield session
    session.close()


def test_make_label_default_seoul_and_same_minute_suffix():
    utc = datetime(2026, 12, 9, 5, 32, 10)  # naive = UTC → 서울 14:32
    assert VL.make_label(utc, None) == "20261209-14:32"
    assert VL.make_label(utc, "Asia/Seoul", ["20261209-14:32"]) == "20261209-14:32.2"
    assert VL.make_label(utc, "Asia/Seoul", ["20261209-14:32", "20261209-14:32.2", None]) == "20261209-14:32.3"
    assert VL.make_label(utc, "UTC") == "20261209-05:32"


def test_make_label_date_boundary_and_bad_tz_falls_back():
    utc = datetime(2026, 12, 9, 15, 5)  # 서울 기준 다음 날 00:05
    assert VL.make_label(utc, "Asia/Seoul") == "20261210-00:05"
    assert VL.make_label(utc, "Not/AZone") == "20261210-00:05"
    assert not VL.valid_tz("Not/AZone") and VL.valid_tz("UTC")


def test_label_of_and_plan_name_fallback_to_sequence():
    class Row:
        version_no = 7
        version_label = None

    assert VL.label_of(Row()) == "V7" and VL.label_of(None) is None
    assert VL.display(None, None) == "기준 없음"
    plan = {"version_no": 8, "version_label": "20261209-14:32", "baseline_version_no": 7,
            "baseline_version_label": "20261201-09:10"}
    name = VL.plan_name(plan)
    assert name.startswith("20261209-14:32") and "기준 20261201-09:10" in name and ".pep-bak-v7" in name
    assert VL.plan_name({"version_no": 1, "version_label": "20261209-14:32"}) == "20261209-14:32"


def test_settings_version_tz_validated(db):
    from app.services.service_config import apply as A

    assert A.get_settings(db)["version_tz"] == "Asia/Seoul"
    assert A.set_settings(db, {"version_tz": "UTC"})["version_tz"] == "UTC"
    try:
        A.set_settings(db, {"version_tz": "Mars/Base"})
        raise AssertionError("잘못된 시간대가 저장됨")
    except A.ApplyError as exc:
        assert exc.status == 422
    A.set_settings(db, {"version_tz": "Asia/Seoul"})


def test_migration_backfills_labels_for_old_rows(db):
    """마이그레이션 전 행(이름 없음) — created_at 을 서울 시각으로, 같은 분이면 순번 순서로 .2 를 붙이고 실행 이력도 채운다."""
    from app.main import _run_migrations
    from app.models.cluster import Cluster
    from app.models.service_config import ServiceConfigApplyRun, ServiceConfigVersion

    c = Cluster(name=f"vl-{uuid.uuid4().hex[:8]}", api_endpoint="https://x:6443")
    db.add(c)
    db.commit()
    at = datetime(2026, 12, 9, 5, 32, 0)
    for no in (1, 2):
        db.add(ServiceConfigVersion(cluster_id=c.id, service="linux", group_id=None, version_no=no, values={},
                                    status="imported" if no == 1 else "saved", created_at=at))
    db.add(ServiceConfigVersion(cluster_id=c.id, service="linux", group_id=None, version_no=3, values={},
                                status="saved", created_at=datetime(2026, 12, 9, 16, 0)))
    db.add(ServiceConfigApplyRun(cluster_id=c.id, service="linux", group_id=None, version_no=2, status="succeeded"))
    db.commit()
    _run_migrations()
    db.expire_all()
    got = {v.version_no: v.version_label for v in db.query(ServiceConfigVersion).filter_by(cluster_id=c.id)}
    assert got == {1: "20261209-14:32", 2: "20261209-14:32.2", 3: "20261210-01:00"}
    run = db.query(ServiceConfigApplyRun).filter_by(cluster_id=c.id).one()
    assert run.version_label == "20261209-14:32.2"
    db.delete(c)
    db.commit()


def test_find_version_accepts_label_or_old_sequence():
    from types import SimpleNamespace

    from app.services.service_config import view as V

    vs = [SimpleNamespace(version_no=2, version_label="20261209-14:32"),
          SimpleNamespace(version_no=1, version_label=None)]
    assert V.find_version(vs, "20261209-14:32").version_no == 2
    assert V.find_version(vs, "1").version_no == 1 and V.find_version(vs, 2).version_no == 2
    assert V.find_version(vs, "20261209-99:99") is None and V.find_version(vs, None) is None
