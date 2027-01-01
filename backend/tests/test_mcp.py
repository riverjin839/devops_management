"""MCP 엔드포인트 — 프로토콜·토큰·실행 도구 권한·운영 도구(PostgreSQL)."""
import json
import uuid

import pytest


@pytest.fixture
def mcp_env():
    from fastapi.testclient import TestClient

    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension, app
    from app.models.app_setting import AppSetting
    from app.models.mcp_token import McpToken
    from app.models.user import User
    from app.services.mcp import settings as S
    from app.services.mcp import tokens as T
    from app.services.mcp.tools import TOOL_DEFAULTS

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    prev = db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).first()
    prev_value = prev.value if prev else None
    user = User(username=f"mcp-{uuid.uuid4().hex[:8]}", role="admin", is_active=True)
    db.add(user)
    db.commit()
    _, raw = T.issue(db, user, "t", 1)
    S.set_settings(db, {"enabled": True, "tools": {"upgrade_impact": False}}, TOOL_DEFAULTS)
    try:
        yield db, TestClient(app), raw
    finally:
        db.rollback()
        db.query(McpToken).filter(McpToken.user_id == user.id).delete()
        db.query(User).filter(User.id == user.id).delete()
        row = db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).first()
        if prev_value is None and row:
            db.delete(row)
        elif row:
            row.value = prev_value
        db.commit()
        db.close()


def _call(client, raw, method, params=None, id_=1):
    body = {"jsonrpc": "2.0", "method": method, "params": params or {}}
    if id_ is not None:
        body["id"] = id_
    return client.post("/api/v1/mcp", json=body, headers={"Authorization": f"Bearer {raw}"})


def test_mcp_rejects_bad_token(mcp_env):
    _db, client, _raw = mcp_env
    r = _call(client, "pep_mcp_nope", "ping")
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"


def test_mcp_protocol_and_tools(mcp_env):
    _db, client, raw = mcp_env
    init = _call(client, raw, "initialize", {"protocolVersion": "2025-03-26"}).json()["result"]
    assert init["protocolVersion"] == "2025-03-26" and init["serverInfo"]["name"] == "pep"
    assert _call(client, raw, "notifications/initialized", id_=None).status_code == 202
    names = [t["name"] for t in _call(client, raw, "tools/list").json()["result"]["tools"]]
    assert "list_clusters" in names and "upgrade_impact" not in names
    res = _call(client, raw, "tools/call", {"name": "list_clusters", "arguments": {}}).json()["result"]
    assert res["isError"] is False and isinstance(json.loads(res["content"][0]["text"]), list)
    bad = _call(client, raw, "tools/call", {"name": "get_resource", "arguments": {"cluster": "no-such", "kind": "pods",
                                                                                 "namespace": "a", "name": "b"}}).json()
    assert bad["result"]["isError"] is True and "no-such" in bad["result"]["content"][0]["text"]
    assert _call(client, raw, "tools/call", {"name": "upgrade_impact", "arguments": {}}).json()["error"]["code"] == -32602
    assert _call(client, raw, "resources/list").json()["error"]["code"] == -32601


def test_mcp_disabled_returns_403(mcp_env):
    from app.services.mcp import settings as S
    from app.services.mcp.tools import TOOL_DEFAULTS

    db, client, raw = mcp_env
    S.set_settings(db, {"enabled": False}, TOOL_DEFAULTS)
    assert _call(client, raw, "ping").status_code == 403


# ── 실행 도구 권한 ────────────────────────────────────────────────────

def _tool(client, raw, name, /, **args):
    return _call(client, raw, "tools/call", {"name": name, "arguments": args}).json()


def _ok(client, raw, name, /, **args):
    res = _tool(client, raw, name, **args)["result"]
    assert res["isError"] is False, res["content"][0]["text"]
    return json.loads(res["content"][0]["text"])


@pytest.fixture
def write_env(mcp_env):
    """실행 도구를 모두 켜고 실행 허용 토큰·시험 클러스터를 더한다."""
    from app.models.cluster import Cluster
    from app.models.inspector import InspectorRun, InspectorSchedule
    from app.models.llm_ops import LlmWikiPage
    from app.models.mcp_token import McpToken
    from app.models.user import User
    from app.models.work_item import WorkItem
    from app.services.inspector.catalog import ensure_seeded
    from app.services.mcp import settings as S
    from app.services.mcp import tokens as T
    from app.services.mcp.tools import TOOL_DEFAULTS

    db, client, read_raw = mcp_env
    owner = db.get(McpToken, db.query(McpToken.id).filter(McpToken.token_hash == T._hash(read_raw)).scalar()).user_id
    user = db.get(User, owner)
    _, raw = T.issue(db, user, "w", 1, can_write=True)
    S.set_settings(db, {"tools": {n: True for n in TOOL_DEFAULTS}}, TOOL_DEFAULTS)
    ensure_seeded(db)
    cluster = Cluster(name=f"mcp-{uuid.uuid4().hex[:8]}", api_endpoint="https://127.0.0.1:1")
    db.add(cluster)
    db.commit()
    cid, username = cluster.id, user.username
    try:
        yield db, client, raw, read_raw, user, cluster
    finally:
        db.rollback()
        db.query(WorkItem).filter(WorkItem.created_by == username).delete()
        db.query(LlmWikiPage).filter(LlmWikiPage.slug.like("mcp-test-%")).delete()
        db.query(InspectorRun).filter(InspectorRun.cluster_id == cid).delete()
        db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cid).delete()
        db.query(Cluster).filter(Cluster.id == cid).delete()
        db.commit()


def test_write_tools_are_off_by_default():
    from app.services.mcp.settings import normalize
    from app.services.mcp.tools import TOOL_DEFAULTS, TOOLS

    tools = normalize({"enabled": True}, TOOL_DEFAULTS)["tools"]
    assert [n for n, on in tools.items() if not on] == [n for n, t in TOOLS.items() if t.write]


def test_write_tools_need_write_token_and_operator_role(write_env):
    db, client, raw, read_raw, user, _cluster = write_env
    names = lambda token: {t["name"] for t in _call(client, token, "tools/list").json()["result"]["tools"]}  # noqa: E731
    assert "create_work_item" in names(raw) and "create_work_item" not in names(read_raw)
    assert _tool(client, read_raw, "create_work_item", title="t", content="c")["error"]["code"] == -32602
    user.role = "viewer"
    db.commit()
    assert "create_work_item" not in names(raw)
    assert "운영자" in _tool(client, raw, "query_metrics", cluster="x", promql="up")["result"]["content"][0]["text"]


def test_viewer_cannot_issue_write_token(write_env):
    from fastapi import HTTPException

    from app.routers.mcp import TokenIn, create_token

    db, _client, _raw, _read, user, _cluster = write_env
    user.role = "viewer"
    db.commit()
    with pytest.raises(HTTPException) as err:
        create_token(TokenIn(name="x", days=1, can_write=True), db, user)
    assert err.value.status_code == 403


# ── 운영 도구 ─────────────────────────────────────────────────────────

def test_inspection_job_register_run_and_read(write_env, monkeypatch):
    from app import celery_app

    db, client, raw, _read, _user, cluster = write_env
    queued = []
    monkeypatch.setattr(celery_app.run_inspector_job, "delay", lambda *a: queued.append(a))
    groups = {g["key"]: g for g in _ok(client, raw, "inspection_groups", cluster=cluster.name)}
    assert groups["regular"]["not_run"] == groups["regular"]["total"] > 0

    missing = _tool(client, raw, "run_inspection", cluster=cluster.name, group="regular")["result"]
    assert missing["isError"] and "정기 실행" in missing["content"][0]["text"]
    bad = _tool(client, raw, "save_inspection_job", cluster=cluster.name, group="regular", cron="* * *")["result"]
    assert bad["isError"] and "cron" in bad["content"][0]["text"]

    job = _ok(client, raw, "save_inspection_job", cluster=cluster.name, group="정기 점검", cron="0 9 * * *")
    assert job["cron"] == "0 9 * * *" and job["enabled"] is True
    off = _ok(client, raw, "save_inspection_job", cluster=cluster.name, group="regular", cron="0 9 * * *", enabled=False)
    moved = _ok(client, raw, "save_inspection_job", cluster=cluster.name, group="regular", cron="0 8 * * *")
    assert off["enabled"] is moved["enabled"] is False and moved["cron"] == "0 8 * * *"
    run = _ok(client, raw, "run_inspection", cluster=cluster.name, group="regular")
    assert run["status"] == "queued" and len(queued) == 1
    assert _ok(client, raw, "inspection_jobs", cluster=cluster.name)["jobs"][0]["recent"][0]["seq"] == run["seq"]
    assert _ok(client, raw, "inspection_run", cluster=cluster.name, seq=run["seq"])["trigger"] == "job"


def test_inspection_results_use_cluster_values(write_env):
    from app.models.cluster_definition import ClusterDefinitionOverride

    db, client, raw, _read, _user, cluster = write_env
    db.add(ClusterDefinitionOverride(cluster_id=cluster.id, kind="item", key="os.swappiness", mode="patch", patch={"expected": "3"}))
    db.add(ClusterDefinitionOverride(cluster_id=cluster.id, kind="item", key="os.swap_off", mode="patch",
                                     patch={"spec": {"command": "mysql -phunter22 -e 'select 1'"}}))
    db.commit()
    rows = {r["key"]: r for r in _ok(client, raw, "inspection_results", cluster=cluster.name, all=True)}
    assert rows["os.swappiness"]["condition"] == "첫 숫자 ≤ 3"
    assert rows["os.swap_off"]["command"] == "mysql -p**** -e 'select 1'"


def test_gitlab_changes_and_mr(write_env, monkeypatch):
    from app.models.app_setting import AppSetting
    from app.models.cluster_definition import ClusterDefinitionOverride
    from app.services import secret_box
    from app.services.gitlab_sync import settings as ST
    from app.services.gitlab_sync.client import Gitlab

    from .fake_gitlab import FakeGitlab

    db, client, raw, read_raw, user, cluster = write_env
    off = _tool(client, raw, "gitlab_changes", cluster=cluster.name)["result"]
    assert off["isError"] and off["content"][0]["text"]

    fake = FakeGitlab()
    monkeypatch.setattr("app.routers.gitlab_sync.connect", lambda cfg: Gitlab(cfg, fake.transport()))
    db.add(AppSetting(key=ST.SETTINGS_KEY, value={**ST.DEFAULTS, "url": "https://gitlab.test", "project": "platform/pep-config",
                                                  "token_encrypted": secret_box.encrypt("glpat-good")}))
    db.commit()
    try:
        from app.routers.gitlab_sync import create_branch

        create_branch(cluster.id, None, db, user)
        db.add(ClusterDefinitionOverride(cluster_id=cluster.id, kind="item", key="os.swappiness", mode="patch", patch={"expected": "3"}))
        db.commit()
        seen = _ok(client, read_raw, "gitlab_changes", cluster=cluster.name)
        assert [(c["path"], c["dir"]) for c in seen["changes"]] == [("inspector/items/os.swappiness.yaml", "out")]
        args = {"cluster": cluster.name, "paths": [seen["changes"][0]["path"]], "head": seen["head"], "title": "기준 강화"}
        assert _tool(client, read_raw, "create_gitlab_mr", **args)["error"]["code"] == -32602
        made = _ok(client, raw, "create_gitlab_mr", **args)
        assert _ok(client, raw, "gitlab_changes", cluster=cluster.name)["merge_requests"][0]["iid"] == made["iid"] and fake.mrs[0]["state"] == "opened"
    finally:
        db.query(AppSetting).filter(AppSetting.key == ST.SETTINGS_KEY).delete()
        db.commit()


def test_work_item_create_update_and_member_summary(write_env):
    _db, client, raw, _read, user, cluster = write_env
    made = _ok(client, raw, "create_work_item", title="nexus 디스크 증설", content="PVC 확장", type="issue",
               cluster=cluster.name, assignee=user.username)
    _ok(client, raw, "update_work_item", id=made["id"], status="done", resolution="500Gi 로 확장", comment="확인 완료")
    row = next(r for r in _ok(client, raw, "work_items", cluster=cluster.name) if r["id"] == made["id"])
    assert row["status"] == "done" and row["closed_at"] and row["resolution"] == "500Gi 로 확장"
    assert made["id"] in {r["id"] for r in _ok(client, raw, "incidents", cluster=cluster.name)["records"]}
    mine = next(m for m in _ok(client, raw, "member_work") if m["member"] == user.username)
    assert mine["done"] == 1 and "확인 완료" in mine["items"][0]["notes"][0]
    empty = _tool(client, raw, "update_work_item", id=made["id"])["result"]
    assert empty["isError"]


def test_propose_wiki_page_waits_for_approval(write_env):
    from app.models.llm_ops import LlmWikiPage

    db, client, raw, _read, user, _cluster = write_env
    title = f"mcp test {uuid.uuid4().hex[:6]}"
    out = _ok(client, raw, "propose_wiki_page", title=title, body_md="# 이번 주\n- 점검")
    page = db.query(LlmWikiPage).filter(LlmWikiPage.title == title).one()
    assert out["state"] == "open" and page.body_md == "" and page.version == 0
    user.role = "operator"
    db.commit()
    assert _ok(client, raw, "propose_wiki_page", title=title, body_md="둘째 안")["state"] == "open"
    other = _tool(client, raw, "propose_wiki_page", title=title + " 새", body_md="x")["result"]
    assert other["isError"] and "관리자" in other["content"][0]["text"]


def test_metrics_and_gitops_fail_soft(write_env, monkeypatch):
    from app.services import prometheus_service as P

    async def offline(self, _q):
        return self._offline("Prometheus is not reachable.")

    db, client, raw, _read, _user, cluster = write_env
    cluster.prometheus_enabled = True
    db.commit()
    monkeypatch.setattr(P.PrometheusService, "query", offline)
    assert _ok(client, raw, "query_metrics", cluster=cluster.name, promql="up")["status"] == "offline"
    assert all(c["status"] == "offline" for c in _ok(client, raw, "priority_metrics"))
    assert _ok(client, raw, "node_health", cluster=cluster.name)["nodes"] == []
    assert isinstance(_ok(client, raw, "service_status"), list)
    assert _tool(client, raw, "gitops_apps", cluster=cluster.name)["result"]["isError"] is True


def test_gitops_apps_reads_sync_and_health(write_env, monkeypatch):
    import kubernetes.client

    from app.services.mcp import ops

    app = {"metadata": {"name": "nexus"},
           "spec": {"project": "platform", "destination": {"namespace": "nexus"},
                    "source": {"repoURL": "https://git/x.git", "path": "nexus", "targetRevision": "main"}},
           "status": {"sync": {"status": "OutOfSync", "revision": "abc"}, "health": {"status": "Healthy"}}}
    monkeypatch.setattr(ops, "get_api_client", lambda _c: None)
    monkeypatch.setattr(kubernetes.client.CustomObjectsApi, "list_cluster_custom_object", lambda *_a, **_k: {"items": [app]})
    _db, client, raw, _read, _user, cluster = write_env
    row = _ok(client, raw, "gitops_apps", cluster=cluster.name)[0]
    assert (row["name"], row["sync"], row["health"], row["path"]) == ("nexus", "OutOfSync", "Healthy", "nexus")


# ── K8S 조회 도구 ─────────────────────────────────────────────────────

def test_relations_checks_kind_and_cluster_access(write_env, monkeypatch):
    from app.models.tenant import ClusterUserGrant
    from app.routers import k8s_changes

    groups = [{"key": "pods", "label": "파드", "items": [{"kind": "pods", "name": "api-1", "status": "CrashLoopBackOff"}]}]
    monkeypatch.setattr(k8s_changes, "get_api_client", lambda _c: None)
    monkeypatch.setattr(k8s_changes.R, "load", lambda _api, *_a: groups)
    db, client, _raw, raw, user, cluster = write_env
    args = {"cluster": cluster.name, "kind": "deployments", "namespace": "shop", "name": "api"}
    assert _ok(client, raw, "relations", **args) == groups
    assert "kind" in _tool(client, raw, "relations", **{**args, "kind": "nodes"})["result"]["content"][0]["text"]
    user.role = "viewer"
    db.add(ClusterUserGrant(user_id=user.id, cluster_id=cluster.id, access="none"))
    db.commit()
    for name in ("relations", "investigate", "effective_access"):
        res = _tool(client, raw, name, **args)["result"]
        assert res["isError"] and "볼 권한이 없습니다" in res["content"][0]["text"]


def test_investigate_masks_log_evidence(write_env, monkeypatch):
    from app.services.k8s_audit import service as A

    material = {"pods": [], "events": [], "paths": [], "changes": [], "errors": ["로그 api-2: timeout"],
                "logs": [{"pod": "api-1", "container": "app", "text": "fatal: login refused password=hunter22"}]}
    monkeypatch.setattr(A, "_client", lambda _c: None)
    monkeypatch.setattr(A.I, "load", lambda *_a: ({}, material))
    _db, client, _raw, raw, _user, cluster = write_env
    out = _ok(client, raw, "investigate", cluster=cluster.name, kind="pods", namespace="shop", name="api-1")
    assert out["findings"][0]["source"] == "logs" and "hunter22" not in json.dumps(out)
    assert "login refused" in out["findings"][0]["evidence"] and out["errors"] == material["errors"]


def test_effective_access_lists_risky_then_details(write_env, monkeypatch):
    from app.services import k8s_rbac_effective as E

    def rule(resources, verbs):
        return {"api_groups": [""], "resources": resources, "verbs": verbs, "resource_names": [], "non_resource_urls": []}

    def bind(name, role, ns, account):
        return {"kind": "RoleBinding", "name": name, "namespace": ns, "role_kind": "ClusterRole", "role_name": role,
                "subjects": [{"kind": "ServiceAccount", "name": account, "namespace": ns}]}

    data = E.build([("shop", "api"), ("shop", "web")],
                   {(None, "reader"): [rule(["secrets"], ["get"])], (None, "pods"): [rule(["pods"], ["get"])]},
                   [bind("b1", "reader", "shop", "api"), bind("b2", "pods", "shop", "web")], {("shop", "api"): ["api-1"]})
    monkeypatch.setattr(E, "effective", lambda _svc: {**data, "errors": []})
    _db, client, _raw, raw, _user, cluster = write_env
    out = _ok(client, raw, "effective_access", cluster=cluster.name)
    assert [(a["name"], a["risks"]) for a in out["accounts"]] == [
        ("api", [{"risk": "Secret 조회", "level": "warning", "scope": ["shop"]}])]
    assert (out["risky_count"], out["total"]) == (1, 2)
    one = _ok(client, raw, "effective_access", cluster=cluster.name, namespace="shop", name="api")
    assert one["pods"] == ["api-1"]
    assert one["grants"][0]["rules"] == [{"api_groups": [""], "resources": ["secrets"], "verbs": ["get"]}]
    assert _tool(client, raw, "effective_access", cluster=cluster.name, name="api")["result"]["isError"]
    assert _tool(client, raw, "effective_access", cluster=cluster.name, namespace="shop", name="nope")["result"]["isError"]
