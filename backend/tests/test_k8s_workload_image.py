"""이미지 변경 창과 사용자 열 — 변경 본문·진행 판정·라벨/어노테이션 값."""
import json
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from kubernetes import client as k8s_client

from app.routers import k8s_resources as kr
from app.services import k8s_workload_image as wi
from app.services.swr_cache import SWRCache


def _workload(**over):
    obj = {
        "metadata": {"name": "checkout", "namespace": "app", "generation": 2},
        "spec": {
            "replicas": 3, "selector": {"matchLabels": {"app": "checkout"}},
            "template": {"spec": {
                "containers": [{"name": "web", "image": "shop/checkout:2.4.1"}, {"name": "proxy", "image": "envoy:1.30"}],
                "initContainers": [{"name": "migrate", "image": "shop/migrate:2.4.1"}],
            }},
        },
        "status": {"observedGeneration": 2, "replicas": 3, "updatedReplicas": 3, "availableReplicas": 3},
    }
    for key, value in over.items():
        obj[key] = {**obj[key], **value}
    return obj


def _change(container="web", current="shop/checkout:2.4.1", image="shop/checkout:2.5.0"):
    return {"container": container, "current": current, "image": image}


# ── 변경 본문 ────────────────────────────────────────────────────────────────

def test_patch_holds_only_changed_containers():
    body, applied = wi.build_patch(_workload(), [
        _change(), _change("proxy", "envoy:1.30", "envoy:1.30"), _change("migrate", "shop/migrate:2.4.1", " shop/migrate:2.5.0 "),
    ])
    assert body["spec"]["template"]["spec"] == {
        "containers": [{"name": "web", "image": "shop/checkout:2.5.0"}],
        "initContainers": [{"name": "migrate", "image": "shop/migrate:2.5.0"}],
    }
    assert [a["container"] for a in applied] == ["web", "migrate"]


def test_patch_refuses_to_overwrite_someone_elses_change():
    with pytest.raises(wi.ImageConflict, match="shop/checkout:2.4.1"):
        wi.build_patch(_workload(), [_change(current="shop/checkout:2.4.0")])


@pytest.mark.parametrize("change", [
    _change(image="shop/checkout:2.4.1"), _change("nope"), _change(image=""), _change(image="a b"), _change(image="shop/checkout:"),
])
def test_patch_rejects_bad_input(change):
    with pytest.raises(wi.ImageChangeError):
        wi.build_patch(_workload(), [change])


@pytest.mark.parametrize("image", [
    "nginx", "nginx:1.27", "registry.local:5000/team/app:v1", "ghcr.io/org/my-app__x:1.0_rc-2",
    "nginx@sha256:" + "a" * 64, "harbor.example.com/a/b/c:1@sha256:" + "0" * 64,
])
def test_patch_accepts_image_forms(image):
    assert wi.build_patch(_workload(), [_change(image=image)])[1][0]["to"] == image


@pytest.mark.parametrize("meta, expected", [
    ({"annotations": {"argocd.argoproj.io/tracking-id": "x"}}, "Argo CD"),
    ({"labels": {"kustomize.toolkit.fluxcd.io/name": "x"}}, "Flux"),
    ({"labels": {"app.kubernetes.io/managed-by": "Helm"}}, "Helm"),
    ({"ownerReferences": [{"kind": "Prometheus", "name": "k8s"}]}, "Prometheus/k8s"),
    ({}, None),
])
def test_managed_by(meta, expected):
    assert wi.managed_by(_workload(metadata=meta)) == expected


# ── 롤아웃 진행 ──────────────────────────────────────────────────────────────

@pytest.mark.parametrize("over, state", [
    ({}, "done"),
    ({"status": {"observedGeneration": 1}}, "progressing"),
    ({"status": {"updatedReplicas": 1}}, "progressing"),
    ({"status": {"replicas": 4}}, "progressing"),
    ({"status": {"updatedReplicas": 1}, "spec": {"paused": True}}, "paused"),
    ({"status": {"updatedReplicas": 1, "conditions": [
        {"type": "Progressing", "status": "False", "reason": "ProgressDeadlineExceeded", "message": "timed out"}]}}, "failed"),
    ({"spec": {"replicas": 0}, "status": {"replicas": 0, "updatedReplicas": 0, "availableReplicas": 0}}, "done"),
])
def test_deployment_rollout(over, state):
    assert wi.rollout_of("deployments", _workload(**over))["state"] == state


def test_statefulset_rollout_counts_partition():
    obj = _workload(spec={"updateStrategy": {"type": "RollingUpdate", "rollingUpdate": {"partition": 2}}},
                    status={"updatedReplicas": 1, "readyReplicas": 3, "updateRevision": "b", "currentRevision": "a"})
    out = wi.rollout_of("statefulsets", obj)
    assert (out["state"], out["target"], out["updated"]) == ("done", 1, 1)


def test_settled_statefulset_without_updated_replicas_is_done():
    st = {"observedGeneration": 2, "replicas": 3, "readyReplicas": 3, "currentReplicas": 3, "updateRevision": "a", "currentRevision": "a"}
    assert wi.rollout_of("statefulsets", {**_workload(), "status": st})["state"] == "done"


def test_on_delete_needs_manual_restart():
    obj = _workload(spec={"updateStrategy": {"type": "OnDelete"}},
                    status={"desiredNumberScheduled": 3, "updatedNumberScheduled": 0, "numberAvailable": 3})
    assert wi.rollout_of("daemonsets", obj)["state"] == "manual"


def test_waiting_reasons_only_for_new_image():
    def pod(name, image, reason):
        return {"metadata": {"name": name}, "spec": {"containers": [{"name": "web", "image": image}]},
                "status": {"containerStatuses": [{"name": "web", "state": {"waiting": {"reason": reason, "message": "m"}}}]}}

    pods = [pod("old", "a:1", "CrashLoopBackOff"), pod("n1", "a:2", "ImagePullBackOff"),
            pod("n2", "a:2", "ImagePullBackOff"), pod("n3", "a:2", "ContainerCreating")]
    out = wi.waiting_reasons(pods, {"a:2"})
    assert [(w["pod"], w["reason"]) for w in out] == [("n1", "ImagePullBackOff")]


# ── 엔드포인트 ───────────────────────────────────────────────────────────────

class _Resp:
    def __init__(self, body):
        self.data = json.dumps(body).encode()

    def release_conn(self):
        pass


@pytest.fixture
def api(monkeypatch):
    """실제 kubernetes 클라이언트 + 가짜 전송 — 보내는 본문·Content-Type 을 그대로 본다."""
    state = SimpleNamespace(calls=[], objects=[_workload()], audits=[])
    client = k8s_client.ApiClient(k8s_client.Configuration(host="https://k8s.test"))

    def request(method, url, query_params=None, headers=None, body=None, **_kw):
        state.calls.append((method, url, dict(query_params or []), body))
        if url.endswith("/pods"):
            payload = {"items": []}
        elif url.endswith("/checkout"):
            payload = state.objects[0]
        else:
            payload = {"metadata": {}, "items": state.objects}
        return SimpleNamespace(status=200, reason="OK", data=json.dumps(payload), getheaders=lambda: {}, release_conn=lambda: None)

    monkeypatch.setattr(client, "request", request)
    monkeypatch.setattr(kr, "_api_client", lambda _c: client)
    monkeypatch.setattr(kr, "_require_cluster", lambda _i, _d: SimpleNamespace(id="c", name="prod-a"))
    monkeypatch.setattr(kr, "_list_cache", SWRCache(fresh=60, stale=60))
    monkeypatch.setattr(kr.audit_logger, "record", lambda _db, **kw: state.audits.append(kw))
    return state


def _set(changes, kind="deployments"):
    return kr.set_workload_images(uuid.uuid4(), kind, "app", "checkout",
                                  kr.SetImagesRequest(changes=changes), request=None, db=None, actor=None)


def test_set_images_patches_and_audits(api):
    assert _set([_change()])["ok"]
    method, _url, _q, body = api.calls[-1]
    assert method == "PATCH"
    assert body == {"spec": {"template": {"spec": {"containers": [{"name": "web", "image": "shop/checkout:2.5.0"}]}}}}
    assert api.audits[0]["action"] == "k8s.set_image" and api.audits[0]["status"] == "success"
    assert api.audits[0]["details"]["changes"] == [{"container": "web", "from": "shop/checkout:2.4.1", "to": "shop/checkout:2.5.0"}]


@pytest.mark.parametrize("changes, kind, status", [
    ([_change(current="x:1")], "deployments", 409),
    ([_change(image="bad image")], "deployments", 422),
    ([], "deployments", 422),
    ([_change()], "jobs", 400),
])
def test_set_images_errors_send_nothing(api, changes, kind, status):
    with pytest.raises(HTTPException) as e:
        _set(changes, kind)
    assert e.value.status_code == status
    assert all(c[0] == "GET" for c in api.calls)


def test_get_images(api):
    api.objects[0] = _workload(status={"updatedReplicas": 1})
    out = kr.get_workload_images(uuid.uuid4(), "deployments", "app", "checkout", db=None)
    assert [(c["name"], c["init"]) for c in out["containers"]] == [("web", False), ("proxy", False), ("migrate", True)]
    assert out["rollout"]["state"] == "progressing"
    assert api.calls[-1][2]["labelSelector"] == "app=checkout"


# ── 사용자 열 ────────────────────────────────────────────────────────────────

_LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration"


def _list(meta, **kw):
    return kr.list_resources(uuid.UUID(int=1), "deployments", namespace=None, refresh=False, meta=meta, db=None, **kw)


def test_meta_columns_follow_request_order(api, monkeypatch):
    api.objects[:] = [
        _workload(metadata={"name": "a", "labels": {"team": "pay"}, "annotations": {"owner": "x" * 400}}),
        _workload(metadata={"name": "b"}),
    ]
    monkeypatch.setattr(kr, "raw_call", lambda fn, *a, **kw: kr_raw(fn, api))
    out = _list(["annotation:owner", "label:team", "label:team"])
    assert out.meta_columns == ["annotation:owner", "label:team"]
    assert out.items[0].meta == ["x" * 300, "pay"]
    assert out.items[1].meta == [None, None]
    assert out.items[0].cols["images"] == "shop/checkout:2.4.1, envoy:1.30"
    assert _list([]).items[0].meta == []  # 다른 열 구성의 캐시가 섞이지 않는다


def kr_raw(_fn, api):
    from app.services.k8s_raw import K8sObj
    return K8sObj({"metadata": {}, "items": api.objects})


@pytest.mark.parametrize("meta", [["team"], ["spec:x"], ["label:"], [f"annotation:{_LAST_APPLIED}"], [f"label:k{i}" for i in range(9)]])
def test_meta_columns_validation(meta):
    with pytest.raises(HTTPException) as e:
        kr._parse_meta(meta)
    assert e.value.status_code == 422


def test_meta_keys_most_used_first_without_last_applied(api, monkeypatch):
    api.objects[:] = [
        _workload(metadata={"labels": {"app": "a", "team": "x"}, "annotations": {_LAST_APPLIED: "{}", "owner": "o"}}),
        _workload(metadata={"labels": {"team": "y"}}),
    ]
    monkeypatch.setattr(kr, "raw_call", lambda fn, *a, **kw: kr_raw(fn, api))
    out = kr.list_meta_keys(uuid.UUID(int=1), "deployments", namespace=None, db=None)
    assert out == {"labels": ["team", "app"], "annotations": ["owner"], "sampled": 2, "truncated": False}
