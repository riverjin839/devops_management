"""지역(ZONE) 목록 설정 — `GET/PUT /ui-settings/cluster-regions`."""
from __future__ import annotations

import uuid
from types import SimpleNamespace as NS

import pytest

URL = "/api/v1/ui-settings/cluster-regions"


@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension
    from app.models.app_setting import AppSetting

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()

    def clear():
        s.query(AppSetting).filter(AppSetting.key == "cluster_regions").delete()
        s.commit()

    clear()
    yield s
    s.rollback()
    clear()
    s.close()


@pytest.fixture
def client_for():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def make(role):
        app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user",
                                                                 role=role, display_name=role)
        return TestClient(app)

    yield make
    app.dependency_overrides.pop(get_current_user, None)


def test_unsaved_list_comes_from_clusters(db, client_for):
    from app.models.cluster import Cluster

    name = f"zone-{uuid.uuid4().hex[:6]}"
    c = Cluster(id=uuid.uuid4(), name=name, api_endpoint="https://z", region=f" {name} ")
    db.add(c)
    db.commit()
    try:
        assert name in client_for("viewer").get(URL).json()["regions"]
    finally:
        db.delete(c)
        db.commit()


def test_admin_saves_trimmed_unique_in_order(db, client_for):
    r = client_for("admin").put(URL, json={"regions": [" 판교 ", "이천", "", "판교"]})
    assert r.status_code == 200 and r.json()["regions"] == ["판교", "이천"]
    assert client_for("viewer").get(URL).json()["regions"] == ["판교", "이천"]
    # 비워 저장한 목록은 클러스터 값으로 되돌아가지 않는다
    client_for("admin").put(URL, json={"regions": []})
    assert client_for("viewer").get(URL).json()["regions"] == []


def test_only_admin_can_save(db, client_for):
    assert client_for("operator").put(URL, json={"regions": ["x"]}).status_code == 403
