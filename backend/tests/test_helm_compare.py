"""Helm 릴리스 읽기·리비전 비교, 클러스터 간 리소스 비교 — 순수 함수."""
import base64
import gzip
import json

from app.services import helm_releases as H
from app.services.k8s_changes import compare as X
from app.services.k8s_changes.normalize import normalize


def _release(version, status="deployed", config=None, manifest="", chart_version="1.0.0"):
    return {
        "name": "web", "namespace": "apps", "version": version, "config": config or {}, "manifest": manifest,
        "info": {"status": status, "last_deployed": f"2026-12-0{version}T00:00:00Z", "description": "Upgrade complete"},
        "chart": {"metadata": {"name": "web", "version": chart_version, "appVersion": "2.0"}},
    }


def test_decode_secret_and_configmap_payloads():
    rel = _release(3)
    helm_b64 = base64.b64encode(gzip.compress(json.dumps(rel).encode())).decode()
    assert H._decode(base64.b64encode(helm_b64.encode()).decode(), k8s_wrapped=True)["version"] == 3
    assert H._decode(helm_b64, k8s_wrapped=False)["version"] == 3


def test_list_releases_takes_latest_revision(monkeypatch):
    monkeypatch.setattr(H, "_list", lambda *_: [_release(2), _release(4, status="failed"), _release(3)])
    [row] = H.list_releases(object())
    assert (row["revision"], row["status"], row["chart"], row["appVersion"]) == (4, "failed", "web-1.0.0", "2.0")


def test_diff_revisions_values_manifests_and_secret_masking():
    m1 = ("---\n# Source: web/templates/deploy.yaml\napiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n"
          "spec:\n  replicas: 1\n---\n# Source: web/templates/secret.yaml\napiVersion: v1\nkind: Secret\n"
          "metadata:\n  name: web\ndata:\n  password: c2VjcmV0MQ==\n")
    m2 = m1.replace("replicas: 1", "replicas: 3").replace("c2VjcmV0MQ==", "c2VjcmV0Mg==") + (
        "---\n# Source: web/templates/svc.yaml\napiVersion: v1\nkind: Service\nmetadata:\n  name: web\n")
    out = H.diff_revisions(_release(1, config={"replicas": 1}, manifest=m1), _release(2, config={"replicas": 3}, manifest=m2))
    assert out["values"] == [{"path": "replicas", "old": 1, "new": 3}]
    by_key = {m["key"]: m for m in out["manifests"]}
    assert by_key["Deployment/web"]["action"] == "updated" and "+  replicas: 3" in by_key["Deployment/web"]["diff"]
    assert by_key["Service/web"]["action"] == "created"
    secret = by_key["Secret/web"]["diff"]
    assert "sha256:" in secret and "c2VjcmV0" not in secret


def test_compare_ignores_cluster_assigned_fields():
    def svc(ip, node_port, selector):
        return normalize("services", {"metadata": {"name": "web", "namespace": "apps"}, "spec": {
            "clusterIP": ip, "clusterIPs": [ip], "ipFamilies": ["IPv4"],
            "ports": [{"name": "http", "port": 80, "nodePort": node_port}], "selector": selector}})

    base = svc("10.0.0.1", 30001, {"app": "web"})
    assert X.compare_one(base, svc("10.9.9.9", 30555, {"app": "web"})) == {"state": "same", "diff": []}
    diff = X.compare_one(base, svc("10.9.9.9", 30555, {"app": "web2"}))
    assert diff["state"] == "different" and [d["path"] for d in diff["diff"]] == ["spec.selector.app"]
    assert X.compare_one(base, None)["state"] == "missing"


def test_compare_isolates_per_cluster_errors():
    def boom():
        raise RuntimeError("connection refused")

    base = {"spec": {"a": 1}}
    out = X.compare(base, {"ok": lambda: {"spec": {"a": 1}}, "bad": boom})
    assert out["ok"]["state"] == "same"
    assert out["bad"]["state"] == "error" and "connection refused" in out["bad"]["error"]
