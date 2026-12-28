"""K8S 리소스 변경 기록 — 정규화·diff(순수) · 기준점/생성/변경/삭제 판정(DB) · 관계 계산(순수)."""
from __future__ import annotations

import uuid
from datetime import datetime

import pytest

from app.services.k8s_changes import normalize as N
from app.services.k8s_changes import relations as R


def _deploy(image: str = "app:1", db_host: str = "orders-db", rv: str = "1") -> dict:
    return {
        "apiVersion": "apps/v1", "kind": "Deployment",
        "metadata": {
            "name": "checkout", "namespace": "shop", "resourceVersion": rv, "uid": "u1", "generation": int(rv),
            "labels": {"app": "checkout"},
            "annotations": {"deployment.kubernetes.io/revision": rv, "team": "pay"},
            "managedFields": [
                {"manager": "kubectl", "operation": "Update", "time": "2026-12-01T00:00:00Z"},
                {"manager": "helm", "operation": "Update", "time": "2026-12-15T00:00:00Z"},
                {"manager": "kube-controller-manager", "operation": "Update", "subresource": "status",
                 "time": "2026-12-16T00:00:00Z"},
            ],
        },
        "spec": {
            "replicas": 3,
            "selector": {"matchLabels": {"app": "checkout"}},
            "template": {
                "metadata": {"labels": {"app": "checkout"}, "creationTimestamp": None},
                "spec": {"containers": [{"name": "checkout", "image": image,
                                         "env": [{"name": "DB_HOST", "value": db_host}],
                                         "envFrom": [{"configMapRef": {"name": "checkout-config"}}]}],
                         "volumes": [{"name": "tls", "secret": {"secretName": "checkout-tls"}}]},
            },
        },
        "status": {"readyReplicas": 2},
    }


# ── 정규화 · diff ────────────────────────────────────────────────────────────

def test_normalize_drops_noise_and_status():
    body = N.normalize("deployments", _deploy())
    assert set(body["metadata"]) == {"name", "namespace", "labels", "annotations"}
    assert body["metadata"]["annotations"] == {"team": "pay"}
    assert "status" not in body and "apiVersion" not in body
    assert "creationTimestamp" not in body["spec"]["template"]["metadata"]


def test_resource_version_only_change_is_same_hash():
    a = N.body_hash(N.normalize("deployments", _deploy(rv="1")))
    b = N.body_hash(N.normalize("deployments", _deploy(rv="7")))
    assert a == b


def test_secret_values_are_hashed_not_stored():
    sec = {"metadata": {"name": "s", "namespace": "ns"}, "data": {"password": "c2VjcmV0"}, "type": "Opaque"}
    body = N.normalize("secrets", sec)
    assert body["data"]["password"].startswith("sha256:")
    assert "c2VjcmV0" not in str(body)
    changed = N.normalize("secrets", {**sec, "data": {"password": "b3RoZXI="}})
    assert N.diff(body, changed)[0]["path"] == "data.password"


def test_diff_pairs_named_lists_by_name():
    old = N.normalize("deployments", _deploy())
    new = N.normalize("deployments", _deploy(image="app:2", db_host="orders-db-legacy"))
    paths = {d["path"]: (d["old"], d["new"]) for d in N.diff(old, new)}
    assert paths == {
        "spec.template.spec.containers[checkout].image": ("app:1", "app:2"),
        "spec.template.spec.containers[checkout].env[DB_HOST].value": ("orders-db", "orders-db-legacy"),
    }
    summary = N.summarize(N.diff(old, new))
    assert set(summary.split(" · ")) == {"containers[checkout].image", "env[DB_HOST].value"}


def test_diff_keys_with_dots_are_bracketed():
    old = {"metadata": {"labels": {"app.kubernetes.io/name": "a"}}}
    new = {"metadata": {"labels": {"app.kubernetes.io/name": "b"}}}
    assert N.diff(old, new) == [{"path": "metadata.labels[app.kubernetes.io/name]", "old": "a", "new": "b"}]
    assert N.summarize(N.diff(old, new)) == "labels[app.kubernetes.io/name]"


def test_last_manager_ignores_status_writes():
    assert N.last_manager(_deploy()) == "helm"
    assert N.last_manager({"metadata": {}}) is None


def test_settings_normalize_clamps_and_filters_kinds():
    from app.services.k8s_changes.collect import normalize_settings

    s = normalize_settings({"interval_min": 0, "kinds": ["deployments", "bogus"], "retention_days": 9999})
    assert s["interval_min"] == 1 and s["kinds"] == ["deployments"] and s["retention_days"] == 400


# ── 기록(DB) ─────────────────────────────────────────────────────────────────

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
    from app.models.cluster import Cluster
    from app.models.k8s_change import K8sResourceChange, K8sResourceState

    c = Cluster(name=f"chg-{uuid.uuid4().hex[:8]}", api_endpoint="https://chg:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (K8sResourceChange, K8sResourceState):
        db.query(m).filter(m.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


def test_record_kind_baseline_then_update_create_delete(db, cluster):
    from app.models.k8s_change import K8sResourceChange
    from app.services.k8s_changes.collect import record_kind

    now = datetime(2026, 12, 15, 10, 0)
    first = record_kind(db, cluster.id, "deployments", [_deploy()], complete=True, exclude_ns=set(), now=now)
    db.commit()
    assert first == {"created": 0, "updated": 0, "deleted": 0}  # 기준점만

    other = _deploy()
    other["metadata"] = {**other["metadata"], "name": "cart"}
    second = record_kind(db, cluster.id, "deployments", [_deploy(image="app:2", rv="2"), other],
                         complete=True, exclude_ns=set(), now=now)
    db.commit()
    assert second == {"created": 1, "updated": 1, "deleted": 0}

    third = record_kind(db, cluster.id, "deployments", [other], complete=False, exclude_ns=set(), now=now)
    db.commit()
    assert third["deleted"] == 0  # 잘린 목록은 삭제 판정 안 함
    fourth = record_kind(db, cluster.id, "deployments", [other], complete=True, exclude_ns=set(), now=now)
    db.commit()
    assert fourth["deleted"] == 1

    rows = db.query(K8sResourceChange).filter(K8sResourceChange.cluster_id == cluster.id).all()
    upd = next(r for r in rows if r.action == "updated")
    assert upd.manager == "helm" and upd.name == "checkout"
    assert upd.diff == [{"path": "spec.template.spec.containers[checkout].image", "old": "app:1", "new": "app:2"}]


def test_record_kind_skips_excluded_namespaces(db, cluster):
    from app.services.k8s_changes.collect import record_kind

    now = datetime(2026, 12, 15, 10, 0)
    record_kind(db, cluster.id, "deployments", [_deploy()], complete=True, exclude_ns={"shop"}, now=now)
    db.commit()
    out = record_kind(db, cluster.id, "deployments", [_deploy(image="x")], complete=True, exclude_ns={"shop"}, now=now)
    assert out == {"created": 0, "updated": 0, "deleted": 0}


# ── 관계(순수) ───────────────────────────────────────────────────────────────

def _pod(name: str, reason: str | None = None, ready: bool = True) -> dict:
    cs = {"name": "checkout", "ready": ready, "state": {"waiting": {"reason": reason}} if reason else {"running": {}}}
    return {"metadata": {"name": name, "namespace": "shop", "labels": {"app": "checkout"}},
            "spec": {"nodeName": "w1"}, "status": {"phase": "Running", "containerStatuses": [cs]}}


def test_relations_for_deployment():
    ctx = {
        "pods": [_pod("checkout-a"), _pod("checkout-b", "CrashLoopBackOff", ready=False)],
        "replicasets": [{"metadata": {"name": "checkout-7d9f", "ownerReferences": [{"kind": "Deployment", "name": "checkout"}],
                                      "annotations": {"deployment.kubernetes.io/revision": "14"}},
                         "spec": {"replicas": 2}, "status": {"readyReplicas": 1}}],
        "services": [{"metadata": {"name": "checkout"}, "spec": {"selector": {"app": "checkout"}}},
                     {"metadata": {"name": "other"}, "spec": {"selector": {"app": "other"}}}],
        "ingresses": [{"metadata": {"name": "web"}, "spec": {"rules": [{"host": "shop.local", "http": {"paths": [
            {"backend": {"service": {"name": "checkout"}}}]}}]}}],
        "horizontalpodautoscalers": [{"metadata": {"name": "checkout"},
                                      "spec": {"scaleTargetRef": {"kind": "Deployment", "name": "checkout"},
                                               "minReplicas": 3, "maxReplicas": 6}}],
        "missing": {"configmaps": {"checkout-config"}},
    }
    groups = {g["key"]: g["items"] for g in R.build("deployments", _deploy(), ctx)}
    assert [p["name"] for p in groups["pods"]] == ["checkout-b", "checkout-a"]  # 문제 먼저
    assert groups["pods"][0]["level"] == "crit" and groups["pods"][0]["status"] == "CrashLoopBackOff"
    assert groups["replicasets"][0]["status"] == "1/2" and groups["replicasets"][0]["note"] == "rev 14"
    assert [(i["kind"], i["name"]) for i in groups["exposure"]] == [("services", "checkout"), ("ingresses", "web")]
    cfg = {(i["kind"], i["name"]): i["level"] for i in groups["config"]}
    assert cfg[("configmaps", "checkout-config")] == "warn"
    assert cfg[("secrets", "checkout-tls")] == "ok"
    assert ("serviceaccounts", "default") in cfg
    assert groups["autoscale"][0]["status"] == "3–6"


def test_relations_service_without_pods_warns():
    svc = {"metadata": {"name": "orders-db-legacy", "namespace": "shop"}, "spec": {"selector": {"app": "gone"}}}
    groups = {g["key"]: g["items"] for g in R.build("services", svc, {"pods": [], "ingresses": []})}
    assert groups["pods"][0]["level"] == "warn" and groups["pods"][0]["status"] == "엔드포인트 0"


def test_relations_configmap_consumers_and_pod_owner_chain():
    cm = {"metadata": {"name": "checkout-config", "namespace": "shop"}}
    groups = {g["key"]: g["items"] for g in R.build("configmaps", cm, {"deployments": [_deploy()]})}
    assert groups["consumers"] == [R._item("deployments", "shop", "checkout")]

    pod = _pod("checkout-7d9f-x")
    pod["metadata"]["ownerReferences"] = [{"kind": "ReplicaSet", "name": "checkout-7d9f"}]
    ctx = {"replicasets": [{"metadata": {"name": "checkout-7d9f",
                                         "ownerReferences": [{"kind": "Deployment", "name": "checkout"}]}}]}
    owners = {g["key"]: g["items"] for g in R.build("pods", pod, ctx)}["owners"]
    assert [(o["kind"], o["name"]) for o in owners] == [("replicasets", "checkout-7d9f"), ("deployments", "checkout")]
