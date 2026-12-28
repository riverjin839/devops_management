"""역할별 클러스터 권한 지정(ClusterRoleGrant) 회귀 테스트.

규칙 (services/cluster_access.py):
- 판정 순서: admin → 사용자 직접 지정 → 역할 지정 → 테넌트·기본 규칙.
- 역할 'none' = 그 역할 사용자에게 숨김, 'read'/'operate' = 그 access 로 고정(제한된 클러스터여도 연다).
- 역할 지정은 클러스터를 제한된 클러스터로 만들지 않는다 — 다른 역할에는 영향이 없다.
"""
import json
import os
import uuid

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)
os.environ["REDIS_URL"] = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension
from app.models.audit_log import AuditLog
from app.models.cluster import Cluster
from app.models.tenant import ClusterBinding, ClusterRoleGrant, ClusterUserGrant, Tenant, TenantMember
from app.models.user import User
from app.services.cluster_access import (
    cluster_access_with_source,
    hidden_cluster_ids,
    restricted_cluster_ids,
)


@pytest.fixture
def db():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    yield session
    session.close()


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:8]
    c1 = Cluster(name=f"r1-{tag}", api_endpoint="https://r1:6443", node_ips=json.dumps(["10.9.0.1"]))
    c2 = Cluster(name=f"r2-{tag}", api_endpoint="https://r2:6443", node_ips=json.dumps(["10.9.1.1"]))
    users = {
        k: User(username=f"{k}-{tag}", hashed_password="x", role=role)
        for k, role in (("admin", "admin"), ("alice", "operator"), ("vic", "viewer"), ("val", "viewer"))
    }
    tenant = Tenant(name=f"rteam-{tag}")
    db.add_all([c1, c2, tenant, *users.values()])
    db.commit()
    w = {"c1": c1, "c2": c2, "tenant": tenant, **users}
    yield w
    uids = [u.id for u in users.values()]
    cids = [c1.id, c2.id]
    db.query(AuditLog).filter(AuditLog.actor_user_id.in_(uids)).delete(synchronize_session=False)
    db.query(ClusterRoleGrant).filter(ClusterRoleGrant.cluster_id.in_(cids)).delete(synchronize_session=False)
    db.query(ClusterUserGrant).filter(ClusterUserGrant.cluster_id.in_(cids)).delete(synchronize_session=False)
    db.query(ClusterBinding).filter(ClusterBinding.cluster_id.in_(cids)).delete(synchronize_session=False)
    db.query(TenantMember).filter(TenantMember.user_id.in_(uids)).delete(synchronize_session=False)
    db.query(Tenant).filter(Tenant.id == tenant.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id.in_(cids)).delete(synchronize_session=False)
    db.query(User).filter(User.id.in_(uids)).delete(synchronize_session=False)
    db.commit()


def _role(db, role, cluster, access):
    db.add(ClusterRoleGrant(role=role, cluster_id=cluster.id, access=access))
    db.commit()


# ── 판정 ────────────────────────────────────────────────────────────────────

def test_role_none_hides_for_that_role_only(db, world):
    _role(db, "viewer", world["c1"], "none")
    assert cluster_access_with_source(db, world["vic"], world["c1"].id) == (None, "role:viewer")
    assert cluster_access_with_source(db, world["alice"], world["c1"].id) == ("operate", "open")
    assert world["c1"].id not in restricted_cluster_ids(db)
    assert world["c1"].id in hidden_cluster_ids(db, world["vic"])
    assert world["c1"].id not in hidden_cluster_ids(db, world["alice"])
    assert hidden_cluster_ids(db, world["admin"]) == frozenset()
    assert world["c2"].id not in hidden_cluster_ids(db, world["vic"])


def test_role_read_caps_operator(db, world):
    _role(db, "operator", world["c1"], "read")
    assert cluster_access_with_source(db, world["alice"], world["c1"].id) == ("read", "role:operator")
    assert cluster_access_with_source(db, world["admin"], world["c1"].id) == ("operate", "admin")


def test_role_grant_opens_restricted_cluster(db, world):
    db.add(ClusterBinding(tenant_id=world["tenant"].id, cluster_id=world["c1"].id, access="operate"))
    db.commit()
    assert cluster_access_with_source(db, world["vic"], world["c1"].id) == (None, "restricted")
    _role(db, "viewer", world["c1"], "read")
    assert cluster_access_with_source(db, world["vic"], world["c1"].id) == ("read", "role:viewer")
    assert world["c1"].id not in hidden_cluster_ids(db, world["vic"])
    # operator 는 여전히 제한
    assert world["c1"].id in hidden_cluster_ids(db, world["alice"])


def test_user_grant_beats_role_grant(db, world):
    _role(db, "viewer", world["c1"], "none")
    db.add(ClusterUserGrant(user_id=world["val"].id, cluster_id=world["c1"].id, access="read"))
    db.commit()
    assert cluster_access_with_source(db, world["val"], world["c1"].id) == ("read", "grant")
    assert cluster_access_with_source(db, world["vic"], world["c1"].id) == (None, "role:viewer")
    assert world["c1"].id not in hidden_cluster_ids(db, world["val"])
    assert world["c1"].id in hidden_cluster_ids(db, world["vic"])


def test_notify_follows_role_grants(db, world):
    from app.services.user_notify import restrict_to_cluster_viewers

    uids = [world[k].id for k in ("admin", "alice", "vic", "val")]

    def viewers():
        q = restrict_to_cluster_viewers(db, db.query(User).filter(User.id.in_(uids)), world["c1"].id)
        return {u.username.split("-")[0] for u in q.all()}

    assert viewers() == {"admin", "alice", "vic", "val"}
    _role(db, "viewer", world["c1"], "none")
    assert viewers() == {"admin", "alice"}
    db.add(ClusterUserGrant(user_id=world["val"].id, cluster_id=world["c1"].id, access="read"))
    db.commit()
    # 사용자 읽기 지정 → 제한된 클러스터: alice(operator, 지정 없음)는 빠지고 val 은 직접 지정으로 보인다.
    assert viewers() == {"admin", "val"}
    db.query(ClusterRoleGrant).filter(ClusterRoleGrant.cluster_id == world["c1"].id).delete()
    db.commit()
    _role(db, "operator", world["c1"], "read")
    assert viewers() == {"admin", "alice", "val"}


# ── 라우터 ──────────────────────────────────────────────────────────────────

@pytest.fixture
def client_as():
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    def _as(user):
        app.dependency_overrides[get_current_user] = lambda: user
        return TestClient(app)

    try:
        yield _as
    finally:
        app.dependency_overrides.clear()


def test_role_bulk_api_admin_only(world, client_as):
    body = {"changes": [{"role": "viewer", "cluster_id": str(world["c1"].id), "access": "read"}]}
    assert client_as(world["alice"]).put("/api/v1/cluster-access/role-grants/bulk", json=body).status_code == 403
    assert client_as(world["alice"]).get("/api/v1/cluster-access/roles").status_code == 403


def test_role_bulk_api_roundtrip(db, world, client_as):
    c = client_as(world["admin"])
    cid = str(world["c1"].id)
    body = {"changes": [
        {"role": "viewer", "cluster_id": cid, "access": "none"},
        {"role": "operator", "cluster_id": cid, "access": "read"},
    ]}
    r = c.put("/api/v1/cluster-access/role-grants/bulk", json=body)
    assert r.status_code == 200, r.text
    assert r.json() == {"created": 2, "updated": 0, "removed": 0}

    r = c.get("/api/v1/cluster-access/roles")
    assert r.status_code == 200
    data = r.json()
    assert [x["role"] for x in data["roles"]] == ["operator", "viewer"]
    row = next(x for x in data["clusters"] if x["cluster_id"] == cid)
    assert row["grants"] == {"viewer": "none", "operator": "read"} and row["restricted"] is False

    r = c.get(f"/api/v1/cluster-access/users/{world['vic'].id}")
    row = next(x for x in r.json()["clusters"] if x["cluster_id"] == cid)
    assert row["grant"] is None and row["role_grant"] == "none"
    assert row["effective"] is None and row["source"] == "role:viewer"

    r = c.put("/api/v1/cluster-access/role-grants/bulk", json={"changes": [
        {"role": "viewer", "cluster_id": cid, "access": None},
        {"role": "operator", "cluster_id": cid, "access": "operate"},
        {"role": "viewer", "cluster_id": str(world["c2"].id), "access": None},
    ]})
    assert r.json() == {"created": 0, "updated": 1, "removed": 1}
    db.expire_all()
    assert db.query(AuditLog).filter(
        AuditLog.action == "cluster_access.role_grant", AuditLog.actor_user_id == world["admin"].id
    ).count() == 4


def test_role_bulk_api_validation(world, client_as):
    c = client_as(world["admin"])
    cid = str(world["c1"].id)
    assert c.put("/api/v1/cluster-access/role-grants/bulk", json={"changes": [
        {"role": "admin", "cluster_id": cid, "access": "read"}]}).status_code == 422
    assert c.put("/api/v1/cluster-access/role-grants/bulk", json={"changes": [
        {"role": "viewer", "cluster_id": cid, "access": "write"}]}).status_code == 422
    assert c.put("/api/v1/cluster-access/role-grants/bulk", json={"changes": [
        {"role": "viewer", "cluster_id": str(uuid.uuid4()), "access": "read"}]}).status_code == 404


def test_my_cluster_access_reports_role_grants(world, client_as, db):
    _role(db, "viewer", world["c1"], "none")
    _role(db, "viewer", world["c2"], "read")
    got = client_as(world["vic"]).get("/api/v1/tenants/my-cluster-access").json()["clusters"]
    assert got[str(world["c1"].id)] is None
    assert got[str(world["c2"].id)] == "read"
    ids = {c["id"] for c in client_as(world["vic"]).get("/api/v1/clusters").json()["data"]}
    assert str(world["c1"].id) not in ids and str(world["c2"].id) in ids
