"""/api/v1/health/* 접근 제어 — 로그인·operator·클러스터 바인딩을 모두 지키는지 실제 DB 로 확인한다."""
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.auth.deps import get_current_user
from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension, app
from app.models import Addon, Cluster
from app.models.tenant import ClusterBinding, Tenant
from app.models.user import User

API = "/api/v1/health"
client = TestClient(app)  # lifespan 을 돌리지 않는다 — 테이블은 world 가 만든다


@pytest.fixture
def world():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    tag = uuid.uuid4().hex[:8]
    clusters = {k: Cluster(name=f"{k}-{tag}", api_endpoint=f"https://{k}:6443", node_ips=json.dumps([]))
                for k in ("open", "bound")}
    tenant = Tenant(name=f"team-{tag}")
    users = {r: User(username=f"{r}-{tag}", hashed_password="x", role=r) for r in ("viewer", "operator")}
    db.add_all([*clusters.values(), tenant, *users.values()])
    db.commit()
    addons = {k: Addon(cluster_id=c.id, name=f"a-{tag}", type="etcd-leader") for k, c in clusters.items()}
    db.add_all([*addons.values(), ClusterBinding(tenant_id=tenant.id, cluster_id=clusters["bound"].id, access="operate")])
    db.commit()
    ids = {k: str(c.id) for k, c in clusters.items()}
    yield {"cluster": ids, "addon": {k: str(a.id) for k, a in addons.items()}, "users": users}
    app.dependency_overrides.pop(get_current_user, None)
    db.rollback()
    db.query(Addon).filter(Addon.cluster_id.in_(ids.values())).delete(synchronize_session=False)
    db.query(ClusterBinding).filter(ClusterBinding.tenant_id == tenant.id).delete(synchronize_session=False)
    for row in (tenant, *clusters.values(), *users.values()):
        db.delete(row)
    db.commit()
    db.close()


def login(world, role):
    app.dependency_overrides[get_current_user] = lambda: world["users"][role]


def writes(world, key):
    c, a = world["cluster"][key], world["addon"][key]
    return [
        ("POST", f"{API}/check/{c}", None),
        ("POST", f"{API}/check/{c}/addons/{a}", None),
        ("POST", f"{API}/addons", {"cluster_id": c, "name": "new", "type": "etcd-leader"}),
        ("PUT", f"{API}/addons/{a}", {"name": "renamed"}),
        ("DELETE", f"{API}/addons/{a}", None),
    ]


def test_every_health_route_needs_login():
    routes = [(m, r.path) for r in app.routes if r.path.startswith(f"{API}/") for m in r.methods]
    assert len(routes) == 9
    for method, path in routes:
        url = path.format(cluster_id=uuid.uuid4(), addon_id=uuid.uuid4())
        assert client.request(method, url).status_code == 401, (method, path)


def test_probes_stay_public():
    assert client.get("/health").status_code == 200
    assert client.get("/health/live").status_code == 200


def test_viewer_reads_but_cannot_change(world):
    login(world, "viewer")
    assert client.get(f"{API}/addons/{world['cluster']['open']}").status_code == 200
    assert client.get(f"{API}/status/{world['cluster']['open']}").status_code == 200
    for method, url, body in writes(world, "open"):
        assert client.request(method, url, json=body).status_code == 403, (method, url)


def test_operator_outside_tenant_is_blocked_from_bound_cluster(world):
    login(world, "operator")
    bound = world["cluster"]["bound"]
    for path in ("addons", "status"):
        assert client.get(f"{API}/{path}/{bound}").status_code == 403
    for method, url, body in writes(world, "bound"):
        assert client.request(method, url, json=body).status_code == 403, (method, url)
    report = client.get(f"{API}/report").text
    assert client.get(f"{API}/report", params={"cluster_id": bound}).text.count("bound-") == 0
    assert "open-" in report and "bound-" not in report


def test_operator_manages_addons_on_open_cluster(world):
    login(world, "operator")
    created = client.post(f"{API}/addons", json={"cluster_id": world["cluster"]["open"], "name": "new", "type": "etcd-leader"})
    assert created.status_code == 201, created.text
    url = f"{API}/addons/{created.json()['id']}"
    assert client.put(url, json={"name": "renamed"}).json()["name"] == "renamed"
    assert client.delete(url).status_code == 204
