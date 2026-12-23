"""외부 업데이트가 사내 확장 지점을 깨뜨렸는지 확인한다 — 병합 직후 가장 먼저 돌린다."""
import uuid

import pytest
from fastapi.testclient import TestClient

from internal.asgi import PREFIX, app
from internal.celery_app import celery_app
from internal.core import Base, User, get_current_user

# 사내 코드·사내 화면이 부르는 코어 API. 부를 때마다 여기 더한다 — 외부가 없애거나 바꾸면 병합 시점에 드러난다.
CORE_APIS_IN_USE = [("GET", "/api/v1/clusters")]


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:  # with 로 열어야 lifespan(create_all) 이 돈다
        yield c


@pytest.fixture
def operator():
    app.dependency_overrides[get_current_user] = lambda: User(username="contract", role="operator")
    yield
    app.dependency_overrides.pop(get_current_user)


def test_no_route_collision():
    seen: dict[tuple[str, str], str] = {}
    for r in app.routes:
        for m in getattr(r, "methods", None) or ():
            if (m, r.path) in seen and PREFIX in r.path:
                pytest.fail(f"경로 충돌: {m} {r.path}")
            seen[(m, r.path)] = r.name


def test_core_apis_in_use_still_exist():
    routes = {(m, r.path.rstrip("/")) for r in app.routes for m in getattr(r, "methods", None) or ()}
    assert [a for a in CORE_APIS_IN_USE if a not in routes] == []


def test_internal_tables_are_prefixed():
    names = {m.class_.__tablename__ for m in Base.registry.mappers if m.class_.__module__.startswith("internal")}
    assert names and all(n.startswith("int_") for n in names)


def test_requires_login(client):
    assert client.get(f"{PREFIX}/asset-notes").status_code == 401


def test_crud(client, operator):
    title = f"contract-{uuid.uuid4()}"
    created = client.post(f"{PREFIX}/asset-notes", json={"title": title})
    assert created.status_code == 201, created.text
    note_id = created.json()["id"]
    assert title in [n["title"] for n in client.get(f"{PREFIX}/asset-notes").json()]
    assert client.delete(f"{PREFIX}/asset-notes/{note_id}").status_code == 204


def test_celery_registered():
    assert "internal.tasks.count_asset_notes" in celery_app.tasks
    assert "inspector-schedule-dispatcher" in celery_app.conf.beat_schedule  # 코어 스케줄이 그대로 남아 있다
