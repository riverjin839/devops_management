import uuid
from unittest.mock import MagicMock

import httpx
import pytest
from fastapi import HTTPException

from app.models import Addon, Cluster
from app.routers import clusters as clusters_router
from app.services.inspector import schedule as inspector_schedule
from app.models.inspector import InspectorSchedule
from app.schemas import ClusterCreate


def _fake_request():
    """create_cluster 가 require 하는 fastapi.Request mock — audit_logger 가 client.host / user-agent 만 읽음."""
    req = MagicMock()
    req.client = MagicMock(host="127.0.0.1")
    req.headers = {"user-agent": "pytest"}
    return req


def _fake_actor():
    """require_operator 의존성 mock — User 객체 대용. audit_logger 는 .id / .username 만 읽음."""
    actor = MagicMock()
    actor.id = "actor-uuid"
    actor.username = "tester"
    actor.role = "operator"
    return actor


def test_verify_cluster_connectivity_fails_when_kubeconfig_path_missing(monkeypatch):
    monkeypatch.setattr(clusters_router.os.path, "exists", lambda _: False)

    with pytest.raises(HTTPException) as exc_info:
        clusters_router._verify_cluster_connectivity(
            api_endpoint="https://example.com",
            kubeconfig_path="/not/found/config",
        )

    assert exc_info.value.status_code == 422
    assert "kubeconfig 파일을 찾을 수 없습니다" in exc_info.value.detail


def test_verify_cluster_connectivity_fails_on_connect_error(monkeypatch):
    monkeypatch.setattr(clusters_router.os.path, "exists", lambda _: True)

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def get(self, _url):
            raise httpx.ConnectError("connection failed")

    monkeypatch.setattr(clusters_router.httpx, "Client", FakeClient)

    with pytest.raises(HTTPException) as exc_info:
        clusters_router._verify_cluster_connectivity(
            api_endpoint="https://unreachable.cluster",
            kubeconfig_path=None,
        )

    assert exc_info.value.status_code == 422
    assert "클러스터 API 서버에 연결할 수 없습니다" in exc_info.value.detail


def test_verify_cluster_connectivity_fails_when_kubeconfig_server_mismatch(monkeypatch):
    monkeypatch.setattr(clusters_router.os.path, "exists", lambda _: True)

    class FakeHttpClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def get(self, _url):
            response = MagicMock()
            response.status_code = 200
            return response

    class FakeApiClient:
        class configuration:
            host = "https://another.cluster"

    monkeypatch.setattr(clusters_router.httpx, "Client", FakeHttpClient)
    monkeypatch.setattr(clusters_router.k8s_config, "new_client_from_config", lambda **_kwargs: FakeApiClient())

    with pytest.raises(HTTPException) as exc_info:
        clusters_router._verify_cluster_connectivity(
            api_endpoint="https://target.cluster",
            kubeconfig_path="/tmp/config.yaml",
        )

    assert exc_info.value.status_code == 422
    assert "API Endpoint가 일치하지 않습니다" in exc_info.value.detail


def test_verify_cluster_connectivity_fails_when_kubeconfig_auth_invalid(monkeypatch):
    monkeypatch.setattr(clusters_router.os.path, "exists", lambda _: True)

    class FakeHttpClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def get(self, _url):
            response = MagicMock()
            response.status_code = 200
            return response

    class FakeApiClient:
        class configuration:
            host = "https://target.cluster"

    class FakeCoreV1Api:
        def __init__(self, _api_client):
            pass

        def list_namespace(self, **_kwargs):
            raise clusters_router.ApiException(status=401, reason="Unauthorized")

    monkeypatch.setattr(clusters_router.httpx, "Client", FakeHttpClient)
    monkeypatch.setattr(clusters_router.k8s_config, "new_client_from_config", lambda **_kwargs: FakeApiClient())
    monkeypatch.setattr(clusters_router.k8s_client, "CoreV1Api", FakeCoreV1Api)

    with pytest.raises(HTTPException) as exc_info:
        clusters_router._verify_cluster_connectivity(
            api_endpoint="https://target.cluster",
            kubeconfig_path="/tmp/config.yaml",
        )

    assert exc_info.value.status_code == 422
    assert "kubeconfig 인증에 실패했습니다" in exc_info.value.detail


def test_create_cluster_registers_default_addons_and_saves_kubeconfig(monkeypatch):
    monkeypatch.setattr(clusters_router, "_verify_cluster_connectivity", lambda *_args, **_kwargs: None)
    monkeypatch.setattr(clusters_router, "_save_kubeconfig_content", lambda _cid, _content: "/tmp/saved.yaml")

    queued = []
    monkeypatch.setattr(inspector_schedule, "seed", lambda _db: 0)
    monkeypatch.setattr(inspector_schedule, "enqueue", lambda _db, _sch, **kw: queued.append(kw["trigger"]))

    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None
    schedules = MagicMock()
    default_query = db.query.return_value
    db.query.side_effect = lambda m: schedules if m is InspectorSchedule else default_query

    def _flush_assign_id():
        for call in db.add.call_args_list:
            obj = call.args[0]
            if isinstance(obj, Cluster) and obj.id is None:
                obj.id = uuid.uuid4()

    db.flush.side_effect = _flush_assign_id

    payload = ClusterCreate(
        name="dev-cluster",
        api_endpoint="https://cluster.local",
        kubeconfig_path=None,
        kubeconfig_content="apiVersion: v1\nclusters: []",
    )

    cluster = clusters_router.create_cluster(payload, request=_fake_request(), db=db, actor=_fake_actor())

    assert cluster.name == "dev-cluster"
    assert cluster.kubeconfig_path == "/tmp/saved.yaml"
    assert db.commit.called

    added_objects = [call.args[0] for call in db.add.call_args_list]
    addon_objects = [obj for obj in added_objects if isinstance(obj, Addon)]
    assert len(addon_objects) == len(clusters_router.DEFAULT_ADDONS)
    assert queued == ["job"]


def test_create_cluster_rejects_duplicate_name():
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = Cluster(
        name="already-exists",
        api_endpoint="https://cluster.local",
    )

    payload = ClusterCreate(
        name="already-exists",
        api_endpoint="https://cluster.local",
        kubeconfig_path=None,
        kubeconfig_content=None,
    )

    with pytest.raises(HTTPException) as exc_info:
        clusters_router.create_cluster(payload, request=_fake_request(), db=db, actor=_fake_actor())

    assert exc_info.value.status_code == 400
    assert "already exists" in exc_info.value.detail


# ── kubeconfig 저장 검증 / 수정 API 보호 / 감사 로그 ─────────────────────────

_VALID_KUBECONFIG = """
apiVersion: v1
kind: Config
current-context: c1
clusters:
- name: k1
  cluster: {server: "https://10.0.0.1:6443/"}
contexts:
- name: c1
  context: {cluster: k1, user: u1}
users:
- name: u1
  user: {token: t}
"""


def test_validate_kubeconfig_accepts_matching_server():
    server = clusters_router._validate_kubeconfig_for_cluster(
        _VALID_KUBECONFIG, "https://10.0.0.1:6443"
    )
    assert server == "https://10.0.0.1:6443"


@pytest.mark.parametrize("text", ["", "::: not yaml [", "just a string", "a: 1", "clusters: []"])
def test_validate_kubeconfig_rejects_malformed(text):
    with pytest.raises(HTTPException) as exc_info:
        clusters_router._validate_kubeconfig_for_cluster(text, "https://10.0.0.1:6443")
    assert exc_info.value.status_code == 422


def test_validate_kubeconfig_rejects_server_mismatch():
    with pytest.raises(HTTPException) as exc_info:
        clusters_router._validate_kubeconfig_for_cluster(_VALID_KUBECONFIG, "https://other:6443")
    assert exc_info.value.status_code == 422
    assert "일치하지 않습니다" in exc_info.value.detail


def test_validate_kubeconfig_path_rejects_non_kubeconfig(tmp_path):
    bad = tmp_path / "passwd"
    bad.write_text("root:x:0:0:root:/root:/bin/bash\n")
    with pytest.raises(HTTPException) as exc_info:
        clusters_router._validate_kubeconfig_path(str(bad))
    assert exc_info.value.status_code == 422

    good = tmp_path / "kc.yaml"
    good.write_text(_VALID_KUBECONFIG)
    clusters_router._validate_kubeconfig_path(str(good))  # 예외 없음

    with pytest.raises(HTTPException):
        clusters_router._validate_kubeconfig_path(str(tmp_path / "missing"))


def test_cluster_update_schema_ignores_status():
    from app.schemas import ClusterUpdate

    data = ClusterUpdate(status="healthy", region="kr").model_dump(exclude_unset=True)
    assert "status" not in data
    assert data == {"region": "kr"}


def _fake_db_with_cluster(cluster):
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = cluster
    return db


def test_update_kubeconfig_audits_and_rejects_invalid(monkeypatch, tmp_path):
    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://10.0.0.1:6443")
    db = _fake_db_with_cluster(cluster)
    records = []
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *a, **k: records.append(k))
    monkeypatch.setattr(clusters_router.settings, "kubeconfig_store_dir", str(tmp_path))

    with pytest.raises(HTTPException) as exc_info:
        clusters_router.update_kubeconfig(
            cluster.id, clusters_router.KubeconfigUpdateRequest(content="garbage"),
            _fake_request(), db, _fake_actor(),
        )
    assert exc_info.value.status_code == 422
    assert records == []  # 검증 실패 시 저장·감사 없음

    clusters_router.update_kubeconfig(
        cluster.id, clusters_router.KubeconfigUpdateRequest(content=_VALID_KUBECONFIG),
        _fake_request(), db, _fake_actor(),
    )
    assert [r["action"] for r in records] == ["cluster.kubeconfig.update"]
    assert cluster.kubeconfig_content.startswith("apiVersion")
    assert "apiVersion" not in str(records[0]["details"])  # 원문은 감사 로그에 남기지 않는다


def test_update_cluster_audits_changed_fields(monkeypatch):
    from app.schemas import ClusterUpdate

    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x")
    db = _fake_db_with_cluster(cluster)
    records = []
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *a, **k: records.append(k))

    clusters_router.update_cluster(
        cluster.id, ClusterUpdate(region="kr"), _fake_request(), db, _fake_actor()
    )
    assert records[0]["action"] == "cluster.update"
    assert records[0]["details"]["fields"] == ["region"]


# ── verify 감사 로그 ─────────────────────────────────────────────────────────

class _FakeHttpxClient:
    """verify 의 API server 단계를 성공시키는 httpx.Client 대역."""

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def get(self, _url):
        resp = MagicMock()
        resp.status_code = 200
        resp.text = "ok"
        return resp


def _run_verify(monkeypatch, cluster):
    db = _fake_db_with_cluster(cluster)
    records = []
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *a, **k: records.append(k))
    monkeypatch.setattr(clusters_router.httpx, "Client", _FakeHttpxClient)
    monkeypatch.setattr(clusters_router, "_resolve_kubeconfig", lambda _c: (None, "kubeconfig 미등록"))
    result = clusters_router.verify_cluster(cluster.id, _fake_request(), db, _fake_actor())
    return result, records


def test_verify_cluster_audits_partial_failure(monkeypatch):
    from app.models.cluster import StatusEnum

    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    result, records = _run_verify(monkeypatch, cluster)

    assert result["ok"] is False
    assert len(records) == 1
    rec = records[0]
    assert rec["action"] == "cluster.verify"
    assert rec["status"] == "failure"
    assert rec["details"]["checks"] == {
        "api_server": "ok", "kubeconfig_auth": "skip", "kubectl_nodes": "skip",
    }
    assert rec["details"]["status_from"] == "healthy"
    assert rec["details"]["status_to"] == "warning"
    # 단계별 상세 문구(에러 원문 등)는 감사 로그에 남기지 않는다
    assert "kubeconfig 미등록" not in str(rec["details"])


def test_verify_cluster_missing_cluster_is_not_audited(monkeypatch):
    db = _fake_db_with_cluster(None)
    records = []
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *a, **k: records.append(k))
    with pytest.raises(HTTPException) as exc_info:
        clusters_router.verify_cluster(uuid.uuid4(), _fake_request(), db, _fake_actor())
    assert exc_info.value.status_code == 404
    assert records == []


# ── 생성 시 kubeconfig_path 검증 ─────────────────────────────────────────────

@pytest.mark.parametrize("skip", [False, True])
def test_create_cluster_rejects_non_kubeconfig_path(tmp_path, skip):
    """경로로만 지정한 kubeconfig 가 kubeconfig 가 아니면 (연결 검증 생략 여부와 무관하게) 422."""
    bad = tmp_path / "passwd"
    bad.write_text("root:x:0:0:root:/root:/bin/bash\n")
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None

    payload = ClusterCreate(
        name="c",
        api_endpoint="https://cluster.local",
        kubeconfig_path=str(bad),
        skip_connectivity_check=skip,
    )
    with pytest.raises(HTTPException) as exc_info:
        clusters_router.create_cluster(payload, request=_fake_request(), db=db, actor=_fake_actor())

    assert exc_info.value.status_code == 422
    assert not db.add.called  # 검증 실패 시 아무것도 저장하지 않는다


def test_create_cluster_rejects_missing_kubeconfig_path_even_when_skipping_check(tmp_path):
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None

    payload = ClusterCreate(
        name="c",
        api_endpoint="https://cluster.local",
        kubeconfig_path=str(tmp_path / "missing.yaml"),
        skip_connectivity_check=True,
    )
    with pytest.raises(HTTPException) as exc_info:
        clusters_router.create_cluster(payload, request=_fake_request(), db=db, actor=_fake_actor())

    assert exc_info.value.status_code == 422
    assert "찾을 수 없습니다" in exc_info.value.detail


def test_create_cluster_accepts_valid_kubeconfig_path(monkeypatch, tmp_path):
    good = tmp_path / "kc.yaml"
    good.write_text(_VALID_KUBECONFIG)
    monkeypatch.setattr(clusters_router, "_verify_cluster_connectivity", lambda *_a, **_k: None)
    monkeypatch.setattr(clusters_router, "_collect_node_basics", lambda *_a, **_k: None)
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *_a, **_k: None)
    monkeypatch.setattr(inspector_schedule, "seed", lambda _db: 0)
    monkeypatch.setattr(inspector_schedule, "enqueue", lambda *_a, **_k: None)
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None
    db.flush.side_effect = lambda: [
        setattr(c.args[0], "id", uuid.uuid4())
        for c in db.add.call_args_list
        if isinstance(c.args[0], Cluster) and c.args[0].id is None
    ]

    payload = ClusterCreate(name="c", api_endpoint="https://10.0.0.1:6443", kubeconfig_path=str(good))
    cluster = clusters_router.create_cluster(payload, request=_fake_request(), db=db, actor=_fake_actor())

    assert cluster.kubeconfig_path == str(good)


# ── verify SSE 스트림 ────────────────────────────────────────────────────────

def _parse_sse(chunks):
    import json as _json

    return [_json.loads(c[len("data: "):].strip()) for c in chunks]


def _stream_setup(monkeypatch, cluster):
    db = _fake_db_with_cluster(cluster)
    records = []
    monkeypatch.setattr(clusters_router.audit_logger, "record", lambda *a, **k: records.append(k))
    monkeypatch.setattr(clusters_router.httpx, "Client", _FakeHttpxClient)
    monkeypatch.setattr(clusters_router, "_resolve_kubeconfig", lambda _c: (None, "kubeconfig 미등록"))
    return db, records


def test_verify_stream_emits_steps_in_order_then_done(monkeypatch):
    from app.models.cluster import StatusEnum

    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    db, records = _stream_setup(monkeypatch, cluster)

    events = _parse_sse(list(clusters_router.verify_event_stream(db, cluster, _fake_actor(), _fake_request())))

    # 단계마다 running → 결과 순서로 나오고, 마지막은 done
    assert [(e["type"], e.get("check"), e.get("status")) for e in events] == [
        ("step", "api_server", "running"),
        ("step", "api_server", "ok"),
        ("step", "kubeconfig_auth", "running"),
        ("step", "kubeconfig_auth", "skip"),
        ("step", "kubectl_nodes", "running"),
        ("step", "kubectl_nodes", "skip"),
        ("done", None, "warning"),
    ]
    done = events[-1]
    assert done["ok"] is False
    assert [r["check"] for r in done["results"]] == ["api_server", "kubeconfig_auth", "kubectl_nodes"]
    # 동기 /verify 와 같은 마무리 — 상태 반영 + 감사 1건
    assert cluster.status == StatusEnum.warning
    assert [r["action"] for r in records] == ["cluster.verify"]
    assert records[0]["status"] == "failure"


def test_verify_stream_matches_sync_verify(monkeypatch):
    from app.models.cluster import StatusEnum

    c1 = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    db1, _ = _stream_setup(monkeypatch, c1)
    sync = clusters_router.verify_cluster(c1.id, _fake_request(), db1, _fake_actor())

    c2 = Cluster(id=c1.id, name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    db2, _ = _stream_setup(monkeypatch, c2)
    done = _parse_sse(list(clusters_router.verify_event_stream(db2, c2, _fake_actor(), _fake_request())))[-1]

    assert {k: v for k, v in done.items() if k != "type"} == sync


def test_verify_stream_abort_keeps_status_and_audits_aborted(monkeypatch):
    from app.models.cluster import StatusEnum

    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    db, records = _stream_setup(monkeypatch, cluster)
    called = []
    monkeypatch.setattr(
        clusters_router, "_verify_step_kubectl_nodes", lambda *a, **k: called.append(1) or {}
    )

    gen = clusters_router.verify_event_stream(db, cluster, _fake_actor(), _fake_request())
    next(gen)  # api_server running
    next(gen)  # api_server ok
    gen.close()  # 클라이언트가 끊음(중지 버튼)

    assert called == []  # 남은 단계는 실행하지 않는다
    assert cluster.status == StatusEnum.healthy  # 부분 결과로 상태를 바꾸지 않는다
    assert not db.commit.called
    assert len(records) == 1
    assert records[0]["action"] == "cluster.verify"
    assert records[0]["status"] == "aborted"
    assert records[0]["details"]["checks"] == {"api_server": "ok"}


def test_verify_stream_endpoint_returns_sse(monkeypatch):
    from app.models.cluster import StatusEnum

    cluster = Cluster(id=uuid.uuid4(), name="c", api_endpoint="https://x", status=StatusEnum.healthy)
    db, _ = _stream_setup(monkeypatch, cluster)
    resp = clusters_router.verify_cluster_stream(cluster.id, _fake_request(), db, _fake_actor())
    assert resp.media_type == "text/event-stream"
    assert resp.headers["x-accel-buffering"] == "no"

    missing = _fake_db_with_cluster(None)
    with pytest.raises(HTTPException) as exc_info:
        clusters_router.verify_cluster_stream(uuid.uuid4(), _fake_request(), missing, _fake_actor())
    assert exc_info.value.status_code == 404
