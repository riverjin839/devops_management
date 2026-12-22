"""노드 인스펙터 — 판정(순수 함수)·노드 파싱·문장·실행/재판정/확인 API(실제 DB) 테스트."""
import json
import uuid
from types import SimpleNamespace as NS

import pytest

from app.services.node_inspector import collect as COL
from app.services.node_inspector import cross
from app.services.node_inspector import evaluate as E
from app.services.node_inspector import messages as MSG
from app.services.node_inspector import seed as SEED
from app.services.node_inspector import settings as S

CTX = {"compare_by": "role", "min_group_size": 3, "agent_ok_states": ["reporting", "late"]}


def check(check_id, **kw):
    spec = next((s for s in SEED.DEFAULT_CHECKS if s["check_id"] == check_id), None)
    base = dict(SEED._row_kwargs(spec, 10)) if spec else {
        "check_id": check_id, "origin": "custom", "group": "os", "scope": "local", "fact": "api.kernel", "op": "eq",
        "expected": None, "params": {}, "severity": "warn", "node_glob": None, "title": check_id,
        "msg_pass": "통과 {value}", "msg_fail": "위반 {count}대: {nodes}", "remediation": {}}
    base.update(kw)
    return base


def api(group="worker", roles=None, **kw):
    out = {"roles": roles or [group], "group": group, "kubelet": "v1.30.2", "runtime": "containerd://1.7.18",
           "kernel": "5.14.0-427.el9", "os_image": "AlmaLinux 9.4", "kube_proxy": None}
    out.update(kw)
    return out


def agent(state="reporting", version="0.4.1", params=None):
    return {"state": state, "version": version, "age_sec": 30, "params": params or {}}


def world(n_workers=4):
    facts = {"cp-01": {"api": api("control-plane"), "agent": agent(), "errors": {}}}
    for i in range(1, n_workers + 1):
        facts[f"wk-0{i}"] = {"api": api(), "agent": agent(), "errors": {}}
    return facts


def ctx_for(facts, **kw):
    c = dict(CTX)
    c["groups"] = {n: (f.get("api") or {}).get("group", "worker") for n, f in facts.items()}
    c["targets"] = sorted(facts)
    c.update(kw)
    return c


def one(findings, check_id):
    return next(f for f in findings if f["check_id"] == check_id)


# ── 순수 판정 ────────────────────────────────────────────────────────────────

def test_majority_flags_deviating_worker_only_within_group():
    facts = world()
    facts["wk-03"]["api"]["kubelet"] = "v1.29.4"
    facts["cp-01"]["api"]["kubelet"] = "v1.30.2"
    f = one(E.evaluate(facts, [check("ver.kubelet")], ctx_for(facts)), "ver.kubelet")
    assert f["status"] == "warn" and f["nodes"] == ["wk-03"]
    assert "v1.30.2" in f["message"]
    ev = {e["node"]: e for e in f["evidence"]}
    assert ev["wk-03"]["value"] == "v1.29.4" and ev["wk-03"]["tone"] == "warn"
    assert any(e["node"].startswith("그 외 worker") and e["tone"] == "ok" for e in f["evidence"])


def test_kubelet_skew_over_limit_is_fail_regardless_of_severity():
    facts = world()
    facts["wk-02"]["api"]["kubelet"] = "v1.26.1"  # cp 1.30 대비 4 minor
    f = one(E.evaluate(facts, [check("ver.kubelet", params={"skew_minor": 3})], ctx_for(facts)), "ver.kubelet")
    assert f["status"] == "fail" and "wk-02" in f["nodes"]
    assert any("skew 4" in e["verdict"] for e in f["evidence"] if e["node"] == "wk-02")


def test_small_group_is_not_majority_judged():
    facts = world(n_workers=2)
    facts["wk-02"]["api"]["kernel"] = "6.1.0"
    f = one(E.evaluate(facts, [check("os.kernel_consistent")], ctx_for(facts)), "os.kernel_consistent")
    assert f["status"] == "skip" and f["nodes"] == []
    assert "부족" in f["message"]


def test_agent_missing_is_flagged_not_error_for_ver_agent():
    facts = world()
    facts["wk-04"].pop("agent")
    facts["wk-04"]["errors"]["agent"] = "에이전트 보고 없음"
    f = one(E.evaluate(facts, [check("ver.agent")], ctx_for(facts)), "ver.agent")
    assert f["status"] == "warn" and f["nodes"] == ["wk-04"]
    assert any(e["node"] == "wk-04" and e["verdict"] == "보고 없음" for e in f["evidence"])


def test_sysctl_uses_watch_rule_verdict_when_rule_has_operator():
    p_ok = {"net.ipv4.ip_forward": {"runtime": "1", "ok": True, "operator": "eq", "expected": "1", "reported": True}}
    p_bad = {"net.ipv4.ip_forward": {"runtime": "0", "ok": False, "operator": "eq", "expected": "1",
                                     "reason": "기대값 1, 현재 0", "reported": True}}
    facts = world()
    for n in facts:
        facts[n]["agent"]["params"] = p_ok
    facts["wk-01"]["agent"]["params"] = p_bad
    f = one(E.evaluate(facts, [check("os.ip_forward")], ctx_for(facts)), "os.ip_forward")
    assert f["status"] == "fail" and f["nodes"] == ["wk-01"]
    assert f["rule"].startswith("OS 파라미터 감시 규칙")


def test_sysctl_any_rule_falls_back_to_check_threshold():
    def p(v):
        return {"vm.swappiness": {"runtime": v, "ok": True, "operator": "any", "expected": None, "reported": True}}
    facts = world()
    for n in facts:
        facts[n]["agent"]["params"] = p("1")
    facts["wk-02"]["agent"]["params"] = p("60")
    f = one(E.evaluate(facts, [check("os.swappiness")], ctx_for(facts)), "os.swappiness")
    assert f["status"] == "warn" and f["nodes"] == ["wk-02"]
    assert f["message"].startswith("vm.swappiness 가 상한(10)")
    assert f["rule"] == "≤ 10"


def test_stale_agent_is_error_not_fail_and_left_out_of_denominator():
    facts = world()
    params = {"vm.swappiness": {"runtime": "1", "ok": True, "operator": "any", "reported": True}}
    for n in facts:
        facts[n]["agent"]["params"] = params
    facts["wk-03"]["agent"]["state"] = "offline"
    f = one(E.evaluate(facts, [check("os.swappiness")], ctx_for(facts)), "os.swappiness")
    assert f["status"] == "pass" and f["error_nodes"] == ["wk-03"] and f["evaluated"] == 4
    assert any(e["node"] == "wk-03" and e["tone"] == "err" for e in f["evidence"])


def test_all_nodes_unreadable_is_error():
    facts = world()
    for n in facts:
        facts[n].pop("api")
        facts[n]["errors"]["api"] = "K8S 노드 조회 실패: timeout"
    f = one(E.evaluate(facts, [check("ver.runtime")], ctx_for(facts)), "ver.runtime")
    assert f["status"] == "error" and "timeout" in f["message"]
    ran = one(E.evaluate(facts, [], ctx_for(facts)), "inspector.ran")
    assert ran["status"] == "pass"  # 에이전트 사실은 읽었다


def test_empty_denylist_is_skip_and_kube_proxy_empty_skip():
    facts = world()
    fs = E.evaluate(facts, [check("os.kernel_bad"), check("ver.kube_proxy")], ctx_for(facts))
    assert one(fs, "os.kernel_bad")["status"] == "skip"
    kp = one(fs, "ver.kube_proxy")
    assert kp["status"] == "skip" and "kube-proxy" in kp["message"]


def test_denylist_glob_hits():
    facts = world()
    facts["wk-01"]["api"]["kernel"] = "4.18.0-80.el8"
    f = one(E.evaluate(facts, [check("os.kernel_bad", expected="4.18.0-80*, 3.10*")], ctx_for(facts)), "os.kernel_bad")
    assert f["status"] == "warn" and f["nodes"] == ["wk-01"]


def test_order_ran_row_and_maintenance_skipped_in_message():
    facts = world()
    facts["wk-02"]["api"]["runtime"] = "containerd://1.6.0"
    c = ctx_for(facts, skipped={"cp-02": "유지보수 중"})
    fs = E.evaluate(facts, [check("ver.runtime", severity="fail"), check("os.release_consistent")], c)
    assert [f["status"] for f in fs] == ["fail", "pass", "pass"]
    ran = one(fs, "inspector.ran")
    assert "cp-02 제외" in ran["message"] and "5대 모두" in ran["message"]


def test_node_glob_without_targets_is_skip():
    facts = world()
    f = one(E.evaluate(facts, [check("ver.runtime", node_glob="gpu-*")], ctx_for(facts)), "ver.runtime")
    assert f["status"] == "skip"


def test_broken_check_does_not_break_run():
    facts = world()
    fs = E.evaluate(facts, [check("bad", fact="nope.x"), check("ver.runtime")], ctx_for(facts))
    assert one(fs, "bad")["status"] == "error" and one(fs, "ver.runtime")["status"] == "pass"


def test_diff_previous_marks_new_nodes():
    prev = [{"check_id": "a", "status": "warn", "nodes": ["n1"]}, {"check_id": "b", "status": "fail", "nodes": ["n2"]}]
    now = [{"check_id": "a", "status": "warn", "nodes": ["n1", "n3"]}, {"check_id": "b", "status": "pass", "nodes": []}]
    d = E.diff_previous(now, prev)
    assert d == {"new": 1, "resolved": 1} and now[0]["new_nodes"] == ["n3"]
    assert E.diff_previous(now, None) == {"new": 0, "resolved": 0}


def test_messages_fill_is_safe():
    assert MSG.fill("{count}대 {unknown}", {"count": 2}) == "2대 {unknown}"
    assert MSG.fill("{", {}) == "{"
    assert MSG.nodes_text([f"n{i}" for i in range(7)]) == "n0, n1, n2, n3, n4 외 2대"


def test_cross_helpers():
    assert cross.group_of(["control-plane", "gpu"]) == "control-plane"
    assert cross.group_of(["gpu", "worker"]) == "gpu"
    assert cross.group_of([]) == "worker" and cross.group_of(["gpu"], "all") == "all"
    assert cross.parse_minor("v1.30.2") == (1, 30) and cross.parse_minor("x") is None
    assert cross.majority({"a": 1, "b": 1, "c": 2}) == (1, False)
    assert cross.majority({"a": 1, "b": 2}) == (None, True)
    m = cross.version_matrix(world(n_workers=1))
    assert m["kubelet"] == {"v1.30.2": ["cp-01", "wk-01"]}


def test_parse_nodes_from_k8s_json():
    items = [{"metadata": {"name": "gpu-01", "labels": {"node-role.kubernetes.io/gpu": ""}},
              "status": {"nodeInfo": {"kubeletVersion": "v1.30.2", "containerRuntimeVersion": "containerd://1.7.18",
                                      "kernelVersion": "5.14", "osImage": "Alma", "kubeProxyVersion": ""},
                         "conditions": [{"type": "Ready", "status": "True"}],
                         "addresses": [{"type": "InternalIP", "address": "10.0.0.5"}]}},
             {"metadata": {"name": "cp-01", "labels": {"node-role.kubernetes.io/control-plane": ""}}, "status": {}},
             {"metadata": {}}]
    out = COL.parse_nodes(items)
    assert sorted(out) == ["cp-01", "gpu-01"]
    assert out["gpu-01"]["group"] == "gpu" and out["gpu-01"]["internal_ip"] == "10.0.0.5"
    assert out["gpu-01"]["kube_proxy"] is None and out["gpu-01"]["ready"] is True
    assert out["cp-01"]["group"] == "control-plane"


def test_merge_facts_records_missing_sources():
    m = COL.merge_facts({"a": {"x": 1}}, None, {"b": {"state": "reporting"}}, None)
    assert m["a"]["errors"]["agent"] == "에이전트 보고 없음" and "api" in m["a"]
    assert m["b"]["errors"]["api"] == "K8S API 에 없는 노드"


def test_settings_normalize_is_fail_safe():
    bad = S.normalize({"compare_by": "x", "min_group_size": 1, "agent_ok_states": ["nope"], "history_limit": "a"})
    assert bad == S.DEFAULTS


def test_seed_specs_are_complete_and_unique():
    ids = [s["check_id"] for s in SEED.DEFAULT_CHECKS]
    assert len(ids) == len(set(ids))
    for s in SEED.DEFAULT_CHECKS:
        assert s["title"] and s["msg_pass"] and s["msg_fail"] and s["severity"] in ("warn", "fail")
        assert s["fact"].split(".")[0].split(":")[0] in ("api", "agent", "sysctl", "ssh")
        if "ssh" in s.get("sources", []):
            assert s["fact"] == f"ssh.{s['check_id']}"
            assert s.get("command") or s.get("extract") == "clock_offset"


# ── 실행·API(실제 DB) ─────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    SEED.seed_default_checks(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cluster(db):
    from app.models import Cluster
    from app.models.maintenance_window import MaintenanceWindow
    from app.models.node_inspector import NodeInspectRun

    c = Cluster(id=uuid.uuid4(), name=f"ni-{uuid.uuid4().hex[:6]}", api_endpoint="https://x")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == c.id).delete(synchronize_session=False)
    db.query(MaintenanceWindow).filter(MaintenanceWindow.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


def _client(role):
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: NS(id=uuid.uuid4(), username=f"{role}-user", role=role,
                                                             display_name=role)
    return TestClient(app)


@pytest.fixture
def client_for():
    yield _client
    from app.auth.deps import get_current_user
    from app.main import app

    app.dependency_overrides.pop(get_current_user, None)


def _sse(resp):
    return [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]


@pytest.fixture
def fake_sources(monkeypatch):
    facts = world()
    facts["wk-02"]["api"]["runtime"] = "containerd://1.6.0"
    params = {"vm.swappiness": {"runtime": "1", "ok": True, "operator": "any", "reported": True},
              "net.ipv4.ip_forward": {"runtime": "1", "ok": True, "operator": "eq", "expected": "1", "reported": True}}
    for n in facts:
        facts[n]["agent"]["params"] = params
    state = {"facts": facts}

    def fake_api(cluster, compare_by="role"):
        from app.services import command_trace
        command_trace.record("k8s-api", cluster.name, "GET /api/v1/nodes?resourceVersion=0")
        return {n: f["api"] for n, f in state["facts"].items() if "api" in f}, None

    def fake_agent(db, cluster):
        return {n: f["agent"] for n, f in state["facts"].items() if "agent" in f}, None

    monkeypatch.setattr(COL, "fetch_api_nodes", fake_api)
    monkeypatch.setattr(COL, "agent_facts", fake_agent)
    return state


def test_run_stream_end_to_end(db, cluster, client_for, fake_sources, monkeypatch):
    from app.services import command_trace

    # 스트림의 cmd 줄 노출은 JWT 미들웨어가 정한 "보는 사람" 기준 — 테스트에선 관리자로 둔다.
    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
    admin = client_for("admin")
    r = admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={"mode": "regular"})
    assert r.status_code == 200
    evts = _sse(r)
    assert evts[-1]["type"] == "result"
    run = evts[-1]["result"]["run"]
    assert run["status"] == "done" and run["seq"] == 1 and run["node_count"] == 5
    steps = [(e["name"], e["status"]) for e in evts if e["type"] == "step"]
    assert ("target", "done") in steps and ("judge", "done") in steps and ("result", "done") in steps
    assert any(e["type"] == "log" and e["level"] == "cmd" for e in evts)  # 관리자는 실제 명령 줄을 본다
    rt = one(run["findings"], "ver.runtime")
    assert rt["status"] == "warn" and rt["nodes"] == ["wk-02"]
    assert run["findings"][0]["status"] == "warn"  # 문제 행이 먼저
    assert run["summary"]["warn"] >= 1 and run["version_matrix"]["containerd"]["containerd://1.6.0"] == ["wk-02"]
    assert any(row["node"] == "wk-02" and row["warn"] == 1 for row in run["nodes"])

    # 운영자: cmd 줄은 스트림·저장 로그 모두에서 빠진다 + 직전 대비
    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: False)
    op = client_for("operator")
    fake_sources["facts"]["wk-03"]["api"]["kernel"] = "6.1.0"  # 새 문제 1건(2:2 동률이 되지 않게 다른 항목)
    evts2 = _sse(op.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))
    assert not any(e["type"] == "log" and e.get("level") == "cmd" for e in evts2)
    run2 = evts2[-1]["result"]["run"]
    assert run2["seq"] == 2 and run2["summary"]["new"] == 1 and run2["summary"]["previous_seq"] == 1
    assert one(run2["findings"], "os.kernel_consistent")["new_nodes"] == ["wk-03"]
    assert one(run2["findings"], "ver.runtime")["new_nodes"] == []
    got = op.get(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{run['id']}").json()["run"]
    assert not any(line[1] == "cmd" for line in got["log_lines"])
    got_admin = client_for("admin").get(  # override 는 앱 전역 — 다시 관리자로
        f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{run['id']}").json()["run"]
    assert any(line[1] == "cmd" for line in got_admin["log_lines"])
    lst = op.get(f"/api/v1/node-inspector/clusters/{cluster.id}/runs").json()["items"]
    assert [x["seq"] for x in lst] == [2, 1] and "findings" not in lst[0]


def test_viewer_cannot_run_and_checks_listed(db, cluster, client_for, fake_sources):
    viewer = client_for("viewer")
    r = viewer.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={})
    assert r.status_code == 403
    items = viewer.get(f"/api/v1/node-inspector/clusters/{cluster.id}/checks").json()["items"]
    assert {"ver.kubelet", "os.swappiness"} <= {c["check_id"] for c in items}


def test_maintenance_nodes_are_skipped(db, cluster, client_for, fake_sources):
    from app.services import maintenance as M

    from datetime import datetime, timedelta

    M.create_window(db, cluster.id, scope="node", target="wk-04", reason="커널 패치", starts_at=None,
                    ends_at=datetime.utcnow() + timedelta(hours=1), actor="t")
    db.commit()
    run = _sse(client_for("operator").post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))[-1]["result"]["run"]
    assert run["node_count"] == 4 and run["skipped_nodes"] == {"wk-04": "유지보수 중"}
    assert "wk-04 제외" in one(run["findings"], "inspector.ran")["message"]


def test_reevaluate_uses_current_definitions_and_ack_blocks_on_fail(db, cluster, client_for, fake_sources):
    from app.models.node_inspector import NodeInspectCheck

    op = client_for("operator")
    run = _sse(op.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))[-1]["result"]["run"]
    assert one(run["findings"], "ver.runtime")["status"] == "warn"
    base = f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{run['id']}"
    ok = op.post(f"{base}/ack", json={"note": "롤링 예정"})
    assert ok.status_code == 200 and ok.json()["run"]["ack"]["by"] == "operator-user"

    # 이 클러스터만 ver.runtime 을 실패로 재정의 → 재판정하면 실패, 확인 불가
    common = db.query(NodeInspectCheck).filter(NodeInspectCheck.check_id == "ver.runtime",
                                               NodeInspectCheck.cluster_id.is_(None)).one()
    override = NodeInspectCheck(**{**SEED._row_kwargs(SEED.default_spec("ver.runtime"), 20),
                                   "cluster_id": cluster.id, "severity": "fail"})
    db.add(override)
    db.commit()
    try:
        re = op.post(f"{base}/re-evaluate").json()["run"]
        assert one(re["findings"], "ver.runtime")["status"] == "fail"
        assert op.post(f"{base}/ack", json={}).status_code == 409
        items = op.get(f"/api/v1/node-inspector/clusters/{cluster.id}/checks").json()["items"]
        rt = [c for c in items if c["check_id"] == "ver.runtime"]
        assert len(rt) == 1 and rt[0]["overrides_common"] and rt[0]["severity"] == "fail"
        assert common.severity == "warn"
    finally:
        db.delete(override)
        db.commit()


def test_no_targets_marks_run_failed(db, cluster, client_for, fake_sources):
    fake_sources["facts"].clear()
    run = _sse(client_for("operator").post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))[-1]["result"]["run"]
    assert run["status"] == "failed" and "대상 노드" in run["error"]


def test_settings_admin_only(db, client_for):
    from app.models.app_setting import AppSetting

    assert client_for("operator").put("/api/v1/node-inspector/settings", json={"min_group_size": 4}).status_code == 403
    try:
        r = client_for("admin").put("/api/v1/node-inspector/settings", json={"min_group_size": 4, "compare_by": "all"})
        assert r.status_code == 200 and r.json()["min_group_size"] == 4 and r.json()["compare_by"] == "all"
        assert client_for("admin").put("/api/v1/node-inspector/settings", json={"compare_by": "x"}).status_code == 422
    finally:
        db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).delete()
        db.commit()


def test_seed_does_not_resurrect_deleted_checks(db):
    from app.models.node_inspector import NodeInspectCheck

    row = db.query(NodeInspectCheck).filter(NodeInspectCheck.check_id == "os.kernel_bad",
                                            NodeInspectCheck.cluster_id.is_(None)).one()
    snapshot = {c.name: getattr(row, c.name) for c in NodeInspectCheck.__table__.columns}
    db.delete(row)
    db.commit()
    try:
        assert SEED.seed_default_checks(db) == 0
        assert db.query(NodeInspectCheck).filter(NodeInspectCheck.check_id == "os.kernel_bad").count() == 0
    finally:
        db.add(NodeInspectCheck(**snapshot))
        db.commit()


def test_reports_text_and_json(db, cluster, client_for, fake_sources):
    op = client_for("operator")
    run = _sse(op.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))[-1]["result"]["run"]
    base = f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{run['id']}"
    viewer = client_for("viewer")
    txt = viewer.get(f"{base}/report.txt")
    assert txt.status_code == 200 and "attachment" in txt.headers["content-disposition"]
    body = txt.text
    assert f"{cluster.name} #1" in body and "[경고]" in body and "해당 노드: wk-02" in body
    assert "containerd://1.6.0  1대 — wk-02" in body and "$ [" not in body  # 실행 명령 줄은 보고서에 없음
    js = viewer.get(f"{base}/report.json")
    assert js.status_code == 200 and js.headers["content-disposition"].endswith('.json"')
    data = js.json()
    assert data["run"] == 1 and "log_lines" not in data and "facts" not in data
    assert one(data["findings"], "ver.runtime")["nodes"] == ["wk-02"]
    assert viewer.get(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{uuid.uuid4()}/report.txt").status_code == 404


# ── SSH 묶음 수집(PR 3) ──────────────────────────────────────────────────────

from app.services.node_inspector import script as SCRIPT  # noqa: E402
from app.services.node_inspector import ssh_collect as SSHC  # noqa: E402
from app.services.node_inspector import ssh_parse as P  # noqa: E402


@pytest.mark.parametrize("cmd", [
    "rm -rf /var/lib/kubelet", "echo 1 > /proc/sys/vm/swappiness", "cat a >> /etc/hosts", "systemctl restart kubelet",
    "systemctl --no-pager stop containerd", "sysctl -w vm.swappiness=1", "sysctl vm.swappiness=1", "sysctl -p",
    "kubeadm reset -f", "sed -i 's/a/b/' /etc/fstab", "echo x | tee /etc/motd", "swapoff -a", "reboot",
    "iptables -F", "ip route add 10.0.0.0/8 via 1.1.1.1", "dnf install -y socat", "rpm -e socat", "pkill kubelet",
    "f=$(hostname); rm -f /tmp/x", "chmod 777 /etc/shadow", "curl -o /tmp/x http://h", "eval \"$X\"",
])
def test_validate_command_rejects_writes(cmd):
    assert SCRIPT.validate_command(cmd), cmd


@pytest.mark.parametrize("cmd", [
    "getent hosts x 2>/dev/null", "ls /x >/dev/null 2>&1", "cmd &>/dev/null", "systemctl show containerd -p LimitNOFILE",
    "systemctl is-active chronyd", "sysctl -n vm.swappiness", "swapon --show", "ip -o addr show",
    "iptables -S", "rpm -q socat", "awk '$1 !~ /^#/ {print $1}' /etc/hosts", "echo \"a -> b\"",
    "cat /var/lib/form/remote", "timedatectl show -p Timezone --value",
])
def test_validate_command_allows_reads(cmd):
    assert SCRIPT.validate_command(cmd) == [], cmd


def test_seed_ssh_commands_are_read_only():
    for s in SEED.DEFAULT_CHECKS:
        if s.get("command"):
            assert SCRIPT.validate_command(s["command"]) == [], s["check_id"]


def test_build_quotes_placeholders_blocks_writes_and_splits_output():
    checks = [check("name.peer_resolve"), check("disk.free"), check("x.bad", sources=["ssh"], command="rm -f /x"),
              check("time.offset")]
    text, sections, blocked = SCRIPT.build(checks, ["wk-01", "evil; rm -rf /"], token="PEPtest")
    assert [s["check_id"] for s in sections] == ["name.peer_resolve", "disk.free"]
    assert "x.bad" in blocked and "rm" in blocked["x.bad"]
    assert "'evil; rm -rf /'" in sections[0]["command"]  # 값은 셸 인용
    assert " /var/lib/etcd;" in sections[1]["command"] and "{paths}" not in text
    assert "awk -v p=\"$p\" 'NR==2 {print p, $5, $6}'" in sections[1]["command"]  # 다른 중괄호는 그대로
    out = ("noise\n@@PEPtest SECTION name.peer_resolve@@\nwk-01 10.0.0.1 3\n@@PEPtest RC 0@@\n"
           "@@PEPtest SECTION disk.free@@\n/ 50% /\n")
    parts = SCRIPT.split_output(out, "PEPtest")
    assert parts["name.peer_resolve"] == {"out": "wk-01 10.0.0.1 3", "rc": 0}
    assert parts["disk.free"]["rc"] is None  # 끝 표식 없음 = 잘림


def test_parsers():
    assert P.self_fqdn("wk-01.corp 10.0.0.1", {}) == {"value": "10.0.0.1", "display": "wk-01.corp → 10.0.0.1"}
    assert P.self_fqdn("wk-01.corp", {})["value"] == ""
    assert P.reverse("wk-01.corp 10.0.0.1 wk-01.corp.", {})["value"] == "yes"
    assert P.reverse("wk-01.corp 10.0.0.1 other.corp", {})["value"] == "no"
    assert P.reverse("wk-01.corp - -", {})["value"] == "no"
    hosts = "names wk-01 wk-01.corp\nips 10.0.0.1 127.0.0.1\n"
    assert P.etc_hosts(hosts, {})["value"] == "ok"
    assert P.etc_hosts(hosts + "entry 127.0.1.1\n", {})["value"] == "bad"
    assert P.etc_hosts(hosts + "entry 10.9.9.9\n", {})["display"].endswith("(노드 IP 아님)")
    assert P.etc_hosts(hosts + "entry 10.0.0.1\n", {})["value"] == "ok"
    pr = P.peer_resolve("a 10.0.0.1 3\nb - 5\nc 10.0.0.3 2500\n", {"slow_ms": 2000})
    assert pr["value"] == "bad" and "못 풂 1: b" in pr["display"] and "c(2500ms)" in pr["display"]
    assert P.peer_resolve("a 10.0.0.1 3\n", {})["value"] == "ok"
    assert P.nofile("containerd infinity", {})["value"] == str(P.INFINITY)
    assert P.nofile("shell 1024", {}) == {"value": "1024", "display": "ulimit -Hn = 1024"}
    df = P.df_free("/ 40% /\n/var/lib/containerd 92% /var\n/var/lib/kubelet 90% /var\n", {})
    assert df == {"value": "8", "display": "/var/lib/containerd (/var) 8% 남음"}
    assert P.bracket("always [madvise] never", {}) == "madvise"
    assert P.words("/dev/dm-1\n/swapfile\n", {}) == "/dev/dm-1 /swapfile"
    with pytest.raises(P.ParseError):
        P.nofile("containerd lots", {})


def test_clock_offset_median_and_uncertainty():
    s = P.clock_sample("1700000000500000000", 1700000000.0, 1700000000.002)  # 노드가 499ms 앞섬, 왕복 2ms
    assert s == {"offset_ms": 499.0, "rtt_ms": 2.0}
    samples = {"a": {"offset_ms": 10, "rtt_ms": 2}, "b": {"offset_ms": 12, "rtt_ms": 2},
               "c": {"offset_ms": 900, "rtt_ms": 2}, "d": {"offset_ms": 0, "rtt_ms": 5000}}
    vals, errs = P.clock_facts(samples, {"reference": "median", "max_uncertainty_ms": 1000})
    assert vals["c"]["value"] == "888" and vals["a"]["value"] == "2" and "노드 중앙값" in vals["a"]["display"]
    assert "d" in errs and "불확실" in errs["d"]
    vals2, _ = P.clock_facts({"a": {"offset_ms": -30, "rtt_ms": 2}}, {"reference": "median"})
    assert vals2["a"]["value"] == "30" and "PEP 서버" in vals2["a"]["display"]  # 3대 미만이면 서버 기준


def _ssh_world():
    facts = world()
    for n in facts:
        facts[n]["ssh"], facts[n]["ssh_errors"] = {}, {}
    return facts


def test_ssh_facts_display_fail_tier_and_errors():
    facts = _ssh_world()
    frees = {"cp-01": "40", "wk-01": "12", "wk-02": "3", "wk-03": "50", "wk-04": "60"}
    for n, v in frees.items():
        facts[n]["ssh"]["disk.free"] = {"value": v, "display": f"/var {v}% 남음"}
    facts["wk-04"]["ssh_errors"]["disk.free"] = "구간 시간 초과"
    del facts["wk-04"]["ssh"]["disk.free"]
    f = one(E.evaluate(facts, [check("disk.free")], ctx_for(facts, ssh=True)), "disk.free")
    assert f["status"] == "fail" and f["nodes"] == ["wk-01", "wk-02"] and f["error_nodes"] == ["wk-04"]
    ev = {e["node"]: e for e in f["evidence"]}
    assert ev["wk-02"]["tone"] == "bad" and ev["wk-01"]["tone"] == "warn" and ev["wk-01"]["value"] == "/var 12% 남음"
    assert "이면 실패" in f["rule"]
    # 실패 기준에 걸린 노드가 없으면 경고
    facts["wk-02"]["ssh"]["disk.free"]["value"] = "14"
    assert one(E.evaluate(facts, [check("disk.free")], ctx_for(facts, ssh=True)), "disk.free")["status"] == "warn"


def test_ssh_checks_skip_without_ssh_and_node_level_error():
    facts = world()
    f = one(E.evaluate(facts, [check("os.swap_off")], ctx_for(facts)), "os.swap_off")
    assert f["status"] == "skip" and "SSH" in f["message"]
    facts["wk-01"]["errors"]["ssh"] = "인증 실패: bad"
    for n in facts:
        if n != "wk-01":
            facts[n]["ssh"], facts[n]["ssh_errors"] = {"os.swap_off": ""}, {}
    facts["wk-03"]["ssh"]["os.swap_off"] = "/dev/dm-1"
    f = one(E.evaluate(facts, [check("os.swap_off")], ctx_for(facts, ssh=True)), "os.swap_off")
    assert f["status"] == "fail" and f["nodes"] == ["wk-03"] and f["error_nodes"] == ["wk-01"]
    tz = check("time.timezone")
    for n in facts:
        if n != "wk-01":
            facts[n]["ssh"]["time.timezone"] = "Asia/Seoul"
    facts["wk-02"]["ssh"]["time.timezone"] = "UTC"
    f = one(E.evaluate(facts, [tz], ctx_for(facts, ssh=True)), "time.timezone")
    assert f["status"] == "warn" and f["nodes"] == ["wk-02"]


def test_ssh_creds_repr_hides_secrets():
    c = SSHC.SshCreds(username="ops", password="S3cr3t!", private_key="KEYDATA")
    assert "S3cr3t" not in repr(c) and "KEYDATA" not in repr(c)
    assert SSHC.wrapper(c) == "sudo -n bash -s"
    assert SSHC.wrapper(SSHC.SshCreds(username="root", password="x")) == "bash -s"
    assert "S3cr3t" not in SSHC.sudo_password_command("echo hi")


SECRET = "Sup3r-S3cret-pw!"


@pytest.fixture
def fake_ssh(monkeypatch, fake_sources):
    """노드 SSH 대신 — 받은 스크립트의 구간 표식으로 가짜 출력을 만든다(실제 스크립트·파싱 경로를 탄다)."""
    import re

    for i, n in enumerate(sorted(fake_sources["facts"])):
        fake_sources["facts"][n]["api"]["internal_ip"] = f"10.0.0.{i + 1}"
    outputs = {
        "name.self_fqdn": lambda n: f"{n}.corp 10.0.0.1",
        "name.reverse": lambda n: f"{n}.corp 10.0.0.1 {n}.corp",
        "name.localhost": lambda n: "127.0.0.1",
        "name.etc_hosts": lambda n: f"names {n} {n}.corp\nips 10.0.0.1",
        "name.peer_resolve": lambda n: "cp-01 10.0.0.1 2\nwk-01 10.0.0.2 3",
        "time.sync_service": lambda n: "no" if n == "wk-02" else "yes",
        "time.timezone": lambda n: "Asia/Seoul",
        "os.swap_off": lambda n: "",
        "os.thp": lambda n: "always madvise [never]",
        "os.ulimit_nofile": lambda n: "containerd infinity",
        "disk.free": lambda n: "/ 97% /" if n == "wk-03" else "/ 40% /",
        "disk.inode": lambda n: "/ 10% /",
        "pkg.required": lambda n: "",
        "residue.prejoin": lambda n: "/etc/kubernetes/kubelet.conf" if n == "new-02" else "",
    }
    seen = {"scripts": [], "creds": []}

    def fake_node(node, host, creds, script_text, *, connect_timeout, exec_timeout, want_clock, watch=None):
        from app.services import command_trace

        seen["scripts"].append(script_text)
        seen["creds"].append(creds)
        where = f"{creds.username}@{host}:{creds.port}"
        if node == "wk-04":
            return {"node": node, "ok": False, "error": "인증 실패: Authentication failed."}
        command_trace.record("ssh", where, "date +%s%N")
        command_trace.record("ssh", where, f"{SSHC.wrapper(creds)} <<'PEP_INSPECT'")
        token = re.search(r"@@(PEP\w+) SECTION", script_text).group(1)
        body = ""
        for cid in re.findall(r"@@PEP\w+ SECTION (\S+)@@", script_text):
            body += f"@@{token} SECTION {cid}@@\n{outputs[cid](node)}\n@@{token} RC 0@@\n"
        import time as _t
        now = _t.time()
        return {"node": node, "host": host, "ok": True, "error": None, "output": body, "stderr": "", "rc": 0,
                "sudo": True, "clock": {"offset_ms": 900.0 if node == "wk-01" else 5.0, "rtt_ms": 2.0}, "_t": now}

    monkeypatch.setattr(SSHC, "collect_node", fake_node)
    return seen


def test_run_with_ssh_collects_judges_and_never_stores_credentials(db, cluster, client_for, fake_ssh, monkeypatch):
    from app.models.audit_log import AuditLog
    from app.models.node_inspector import NodeInspectRun
    from app.services import command_trace

    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
    admin = client_for("admin")
    body = {"mode": "regular", "ssh": {"username": "ops", "port": 2222, "password": SECRET, "use_sudo": True}}
    r = admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json=body)
    assert r.status_code == 200
    assert SECRET not in r.text
    evts = _sse(r)
    run = evts[-1]["result"]["run"]
    assert run["status"] == "done", run.get("error")
    assert ("ssh", "done") in [(e["name"], e["status"]) for e in evts if e["type"] == "step"]
    assert run["ssh"] == {"used": True, "port": 2222, "sudo": True, "auth": "password", "ok": 4, "total": 5}
    cmds = [e["message"] for e in evts if e["type"] == "log" and e["level"] == "cmd"]
    assert any("ops@10.0.0.1:2222" in c and "date +%s%N" in c for c in cmds)
    assert any("name.peer_resolve" in c and "getent ahosts" in c for c in cmds)  # 구간 명령은 실행마다 한 번
    # 판정
    assert one(run["findings"], "time.sync_service")["nodes"] == ["wk-02"]
    assert one(run["findings"], "time.offset")["nodes"] == ["wk-01"]
    assert one(run["findings"], "disk.free")["status"] == "fail"
    assert one(run["findings"], "os.thp")["status"] == "pass"
    assert one(run["findings"], "os.ulimit_nofile")["status"] == "pass"
    assert "wk-04" in one(run["findings"], "os.swap_off")["error_nodes"]
    assert not any(f["check_id"] == "residue.prejoin" for f in run["findings"])  # 노드 추가 전 전용
    assert all(c.password == SECRET for c in fake_ssh["creds"])  # 실행 함수에는 전달됨
    # 저장된 어디에도 비밀번호·계정이 없다
    row = db.query(NodeInspectRun).filter(NodeInspectRun.id == uuid.UUID(run["id"])).first()
    db.refresh(row)
    dumped = json.dumps([row.options, row.log_lines, row.facts, row.steps, row.findings, row.summary, row.error],
                        ensure_ascii=False, default=str)
    assert SECRET not in dumped
    assert not {"password", "private_key", "username"} & set(row.options["_ssh"]) and "ops" not in json.dumps(row.options)
    audit = db.query(AuditLog).filter(AuditLog.action == "node_inspector.run",
                                      AuditLog.target_id == str(cluster.id)).all()
    assert audit and all(SECRET not in json.dumps(a.details, default=str) for a in audit)
    # 재판정도 SSH 사실을 그대로 쓴다
    re_run = admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/{run['id']}/re-evaluate").json()["run"]
    assert one(re_run["findings"], "time.sync_service")["nodes"] == ["wk-02"]


def test_run_without_ssh_marks_ssh_checks_skip_and_validates_creds(db, cluster, client_for, fake_sources):
    admin = client_for("admin")
    evts = _sse(admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={}))
    run = evts[-1]["result"]["run"]
    assert run["ssh"] == {"used": False}
    assert one(run["findings"], "os.swap_off")["status"] == "skip"
    assert next(s for s in run["steps"] if s["name"] == "ssh")["detail"] == "사용 안 함"
    bad = admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream",
                     json={"ssh": {"username": "ops"}})
    assert bad.status_code == 422
    bad2 = admin.post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream",
                      json={"ssh": {"username": "ops; rm", "password": SECRET}})
    assert bad2.status_code == 422 and SECRET not in bad2.text


# ── 검사 관리(PR 4) ──────────────────────────────────────────────────────────

from app.services.node_inspector import checks as CHK  # noqa: E402

BASE = "/api/v1/node-inspector"


def _custom(check_id="custom.thp_check", **kw):
    body = {"check_id": check_id, "group": "os", "scope": "local", "fact": f"ssh.{check_id}",
            "command": "cat /sys/kernel/mm/transparent_hugepage/defrag", "extract": "bracket", "op": "in",
            "expected": "never|madvise", "severity": "warn", "title": "THP defrag 가 never|madvise",
            "msg_pass": "THP defrag 정상", "msg_fail": "THP defrag 가 always 인 노드가 있습니다."}
    body.update(kw)
    return body


def test_all_seed_definitions_validate():
    for i, spec in enumerate(SEED.DEFAULT_CHECKS):
        assert CHK.validate(SEED._row_kwargs(spec, i)) == {}, spec["check_id"]


def test_validate_rejects_bad_definitions():
    def errs(**kw):
        d = {"origin": "custom", "params": {}, "remediation": {}, "modes": ["regular"], **_custom(), **kw}
        d["sources"] = CHK.sources_of(d["fact"])
        return CHK.validate(d)

    assert errs() == {}
    assert "쓰기 명령 포함" in errs(command="echo never > /sys/kernel/mm/transparent_hugepage/defrag")["command"]
    assert "command" in errs(command="")
    assert "fact" in errs(fact="ssh.other.id")
    assert "fact" in errs(fact="api.secret", command=None, extract=None)
    assert "command" in errs(fact="api.kernel", extract=None)  # 명령은 SSH 검사에서만
    assert "op" in errs(scope="cross")  # 노드 간 = 다수결만
    assert "expected" in errs(op="gte", expected="abc")
    assert "expected" in errs(op="regex", expected="([")
    assert "params" in errs(params={"fail_op": "regex", "fail_expected": "1"})
    assert "check_id" in errs(check_id="Bad Id")
    assert "extract" in errs(extract="nope")


def test_common_check_crud_admin_only(db, cluster, client_for, fake_sources):
    op = client_for("operator")
    assert op.post(f"{BASE}/checks", json=_custom()).status_code == 403
    admin = client_for("admin")
    bad = admin.post(f"{BASE}/checks", json=_custom(command="rm -f /tmp/x; cat /x"))
    assert bad.status_code == 422 and "쓰기 명령 포함" in bad.json()["detail"]["message"]
    r = admin.post(f"{BASE}/checks", json=_custom())
    assert r.status_code == 201, r.text
    try:
        chk = r.json()["check"]
        assert chk["origin"] == "custom" and chk["sources"] == ["ssh"] and chk["locked_fields"] == []
        assert admin.post(f"{BASE}/checks", json=_custom()).status_code == 409
        up = admin.put(f"{BASE}/checks/custom.thp_check", json={"severity": "fail", "expected": "never"})
        assert up.status_code == 200 and up.json()["check"]["severity"] == "fail"
        listed = admin.get(f"{BASE}/clusters/{cluster.id}/checks").json()["items"]
        assert any(c["check_id"] == "custom.thp_check" and c["command"] for c in listed)
        # 운영자(관리자 아님)에게는 SSH 명령 원문을 보이지 않는다
        listed_op = client_for("operator").get(f"{BASE}/clusters/{cluster.id}/checks").json()["items"]
        row = next(c for c in listed_op if c["check_id"] == "custom.thp_check")
        assert row["command"] is None and row["has_command"] is True
    finally:
        assert client_for("admin").delete(f"{BASE}/checks/custom.thp_check").json()["deleted"] == 1
    from app.models.audit_log import AuditLog
    acts = {a.action for a in db.query(AuditLog).filter(AuditLog.target_id == "custom.thp_check").all()}
    assert {"node_inspector.check.create", "node_inspector.check.update", "node_inspector.check.delete"} <= acts


def test_builtin_is_locked_reset_and_not_deletable(db, client_for):
    admin = client_for("admin")
    assert admin.delete(f"{BASE}/checks/os.thp").status_code == 409
    locked = admin.put(f"{BASE}/checks/os.thp", json={"command": "cat /etc/hostname"})
    assert locked.status_code == 422 and "command" in locked.json()["detail"]["errors"]
    try:
        r = admin.put(f"{BASE}/checks/os.thp", json={"expected": "never", "enabled": False})
        assert r.status_code == 200 and r.json()["check"]["expected"] == "never"
        assert r.json()["check"]["locked_fields"]
    finally:
        back = admin.post(f"{BASE}/checks/os.thp/reset").json()["check"]
    assert back["expected"] == "never|madvise" and back["enabled"] is True


def test_cluster_override_by_operator(db, cluster, client_for, fake_sources):
    op = client_for("operator")
    assert op.put(f"{BASE}/checks/disk.free", json={"expected": "20"}).status_code == 403  # 공통은 admin
    r = op.put(f"{BASE}/clusters/{cluster.id}/checks/disk.free",
               json={"expected": "25", "params": {"paths": ["/", "/data"], "fail_op": "lte", "fail_expected": "3"}})
    assert r.status_code == 200, r.text
    assert r.json()["check"]["overrides_common"] is True and r.json()["check"]["cluster_id"] == str(cluster.id)
    listed = {c["check_id"]: c for c in op.get(f"{BASE}/clusters/{cluster.id}/checks").json()["items"]}
    assert listed["disk.free"]["expected"] == "25" and listed["disk.free"]["overrides_common"] is True
    # 공통 정의는 그대로
    assert next(c for c in CHK.load_checks(db, uuid.uuid4()) if c["check_id"] == "disk.free")["expected"] == "15"
    # 운영자는 SSH 명령을 바꿀 수 없다(클러스터 전용 검사도)
    assert op.post(f"{BASE}/clusters/{cluster.id}/checks", json=_custom("custom.op_ssh")).status_code == 403
    ok = op.post(f"{BASE}/clusters/{cluster.id}/checks", json={
        "check_id": "custom.kernel_pin", "group": "os", "scope": "local", "fact": "api.kernel", "op": "regex",
        "expected": "^5\\.14", "severity": "warn", "title": "커널 5.14 계열", "msg_pass": "커널 5.14", "msg_fail": "커널 다름"})
    assert ok.status_code == 201, ok.text
    d = op.delete(f"{BASE}/clusters/{cluster.id}/checks/disk.free").json()
    assert d == {"deleted": 1, "kind": "override"}
    listed = {c["check_id"]: c for c in op.get(f"{BASE}/clusters/{cluster.id}/checks").json()["items"]}
    assert listed["disk.free"]["expected"] == "15" and listed["custom.kernel_pin"]["origin"] == "custom"
    assert client_for("viewer").put(f"{BASE}/clusters/{cluster.id}/checks/disk.free", json={"expected": "1"}).status_code == 403


def test_check_test_run_streams_result_without_saving(db, cluster, client_for, fake_ssh, monkeypatch):
    from app.models.node_inspector import NodeInspectRun
    from app.services import command_trace

    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
    admin = client_for("admin")
    # 노드 간 검사 — 비교할 노드 전부
    evts = _sse(admin.post(f"{BASE}/clusters/{cluster.id}/checks/ver.runtime/test", json={}))
    res = evts[-1]["result"]
    assert res["finding"]["status"] == "warn" and res["finding"]["nodes"] == ["wk-02"] and len(res["nodes"]) == 5
    # SSH 검사 — 노드 1대, 원래 출력·명령 줄, 저장 안 함
    body = {"node": "wk-03", "ssh": {"username": "ops", "password": SECRET}}
    evts = _sse(admin.post(f"{BASE}/clusters/{cluster.id}/checks/disk.free/test", json=body))
    res = evts[-1]["result"]
    assert res["finding"]["status"] == "fail" and res["nodes"] == [{"node": "wk-03", "value": "/ 3% 남음", "error": None}]
    assert res["raw"] == [{"node": "wk-03", "out": "/ 97% /", "rc": 0, "stderr": ""}]
    assert any(e["type"] == "log" and e["level"] == "cmd" and "df -P" in e["message"] for e in evts)
    # 저장 전 편집 내용(draft)으로 시험 — 기준을 낮추면 통과
    evts = _sse(admin.post(f"{BASE}/clusters/{cluster.id}/checks/disk.free/test",
                           json={**body, "draft": {"expected": "2", "params": {"paths": ["/"]}}}))
    assert evts[-1]["result"]["finding"]["status"] == "pass"
    # 쓰기 명령 draft 는 시험도 거부
    bad = admin.post(f"{BASE}/clusters/{cluster.id}/checks/custom.x/test",
                     json={**body, "draft": _custom("custom.x", command="rm -rf /tmp/a")})
    assert bad.status_code == 422
    assert db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster.id).count() == 0
    # 운영자는 draft 로 SSH 명령을 바꿔 시험할 수 없다
    op = client_for("operator")
    deny = op.post(f"{BASE}/clusters/{cluster.id}/checks/custom.y/test", json={**body, "draft": _custom("custom.y")})
    assert deny.status_code == 403
    v = client_for("admin").post(f"{BASE}/checks/validate", json={"command": "systemctl restart kubelet"}).json()
    assert v["command_reasons"]


# ── PR 5: 점검 매트릭스 체커·점검 항목 카탈로그 연동 ──────────────────────────────

def test_checker_verdict_mapping():
    from app.models import StatusEnum
    from app.services.registered_checks.node_inspector_checker import verdict

    assert verdict({"fail": 1, "warn": 3}) == StatusEnum.critical
    assert verdict({"warn": 1, "error": 2}) == StatusEnum.warning
    assert verdict({"error": 1}) == StatusEnum.warning
    assert verdict({"error": 1}, "healthy") == StatusEnum.healthy
    assert verdict({"pass": 9, "skip": 2}) == StatusEnum.healthy


def test_checker_registered_with_runbook_steps_and_cell_value():
    from app.services.check_matrix_runbook import _deep_check_commands as build_runbook_commands
    from app.services.registered_checks import REGISTRY
    from app.services.registered_checks.registry import extract_cell_value, get_step_plan

    cls, spec = REGISTRY["node_inspector"]
    assert spec.category == "os" and spec.default_params["mode"] == "regular"
    assert all(f.help for f in spec.param_fields + spec.threshold_fields)
    assert get_step_plan("node_inspector")
    assert extract_cell_value("node_inspector", {"problem_count": 3}) == 3.0
    cmds = build_runbook_commands("node_inspector", {"node_glob": "wk-*"})
    assert any("wk-*" in c["description"] for c in cmds) and not any("ssh" in c["kind"] for c in cmds)


def test_checker_runs_engine_without_ssh_and_records_matrix_run(db, cluster, fake_sources):
    from app.models import StatusEnum
    from app.models.node_inspector import NodeInspectRun
    from app.services.registered_checks.base import DeepCheckContext
    from app.services.registered_checks.node_inspector_checker import NodeInspectorChecker

    out = NodeInspectorChecker().run(DeepCheckContext(cluster=cluster, params={"mode": "regular"},
                                                      thresholds={"error_status": "warning"}))
    assert out.status in (StatusEnum.warning, StatusEnum.critical)  # wk-02 런타임 버전이 다르다
    d = out.details
    assert d["problem_count"] >= 1 and d["view"] == "inspector?scope=node"
    assert any(p["check_id"] == "ver.runtime" for p in d["problems"])
    db.expire_all()
    run = db.get(NodeInspectRun, uuid.UUID(d["run_id"]))
    assert run.source == "matrix" and run.status == "done" and run.requested_by == "점검 매트릭스"
    # SSH 검사는 접속 정보가 없으므로 해당 없음
    ssh_rows = [f for f in run.findings if "ssh" in (next((c for c in run.checks_snapshot if c["check_id"] == f["check_id"]),
                                                           {}).get("sources") or [])]
    assert ssh_rows and all(f["status"] == "skip" for f in ssh_rows)

    # 대상 노드가 없으면 실패 실행 → critical + 사유
    fake_sources["facts"] = {}
    bad = NodeInspectorChecker().run(DeepCheckContext(cluster=cluster, params={}))
    assert bad.status == StatusEnum.critical and "실패" in bad.message


def test_ops_catalog_row_follows_latest_inspector_run(db, cluster, client_for, fake_sources):
    from app.models import DeepCheckDefinition
    from app.services.ops_check_service import OpsCheckService

    d = DeepCheckDefinition(name="노드 인스펙터 (테스트)", check_type="node_inspector", cluster_id=cluster.id,
                            enabled=True, thresholds={}, params={})
    db.add(d)
    db.commit()
    try:
        row = next(c for c in OpsCheckService(db).build_catalog(cluster.id) if c["item_ref_id"] == str(d.id))
        assert row["view"] == "inspector?scope=node" and row["last_status"] is None
        # 인스펙터 탭에서 직접 실행한 결과가 카탈로그·클러스터 상태에 반영된다
        r = client_for("operator").post(f"/api/v1/node-inspector/clusters/{cluster.id}/runs/stream", json={})
        assert r.status_code == 200
        row = next(c for c in OpsCheckService(db).build_catalog(cluster.id) if c["item_ref_id"] == str(d.id))
        assert row["last_status"] in ("warning", "critical") and row["last_run_at"]
        summary = OpsCheckService(db).summarize(cluster.id)
        assert summary["status"] in ("warning", "critical")
        assert any(p["item_ref_id"] == str(d.id) for p in summary["problems"])
    finally:
        db.rollback()
        db.query(DeepCheckDefinition).filter(DeepCheckDefinition.id == d.id).delete(synchronize_session=False)
        db.commit()


# ── PR 6: 노드 추가 전 마법사·게이트·쌍 검사 표본화 ─────────────────────────────

def test_expand_hosts_ranges_padding_and_errors():
    from app.services.node_inspector import prejoin as PJ

    assert PJ.expand_hosts("wk-[08-10].dc1.example.com, 10.0.0.[1-2]\nwk-09.dc1.example.com") == [
        "wk-08.dc1.example.com", "wk-09.dc1.example.com", "wk-10.dc1.example.com", "10.0.0.1", "10.0.0.2"]
    assert PJ.expand_hosts("r[1-2]n[1-2]") == ["r1n1", "r1n2", "r2n1", "r2n2"]
    for bad in ("", "wk-[5-1]", "wk-[1-500]", "bad;rm"):
        with pytest.raises(PJ.PatternError):
            PJ.expand_hosts(bad)


def test_pair_sample_full_mesh_then_deterministic_ring():
    names = [f"n{i:02d}" for i in range(10)]
    full = cross.pair_sample(names, full_max=20, k=2)
    assert full["n00"] == names[1:] and len(full["n05"]) == 9
    ring = cross.pair_sample(reversed(names), full_max=3, k=2)
    assert ring["n00"] == ["n01", "n02"] and ring["n09"] == ["n00", "n01"]
    assert ring == cross.pair_sample(names, full_max=3, k=2)  # 입력 순서와 무관 — 재실행해도 같은 쌍
    assert cross.pair_sample(["a"], full_max=0, k=3) == {"a": []}


def test_gate_rules():
    from datetime import datetime, timedelta

    from app.services.node_inspector import prejoin as PJ

    def run(summary, ack=None, status="done", age_h=1):
        return NS(id=uuid.uuid4(), seq=7, mode="preupgrade", status=status, summary=summary, ack=ack,
                  finished_at=datetime.utcnow() - timedelta(hours=age_h))

    assert PJ.gate(None)["state"] == "none"
    assert PJ.gate(run({"fail": 1, "warn": 2}, ack={"count": 9}))["state"] == "blocked"
    assert PJ.gate(run({"warn": 1, "error": 1}))["state"] == "needs_ack"
    assert PJ.gate(run({"warn": 1, "error": 1}, ack={"count": 1}))["state"] == "needs_ack"
    g = PJ.gate(run({"warn": 1, "error": 1}, ack={"count": 2, "by": "kim"}))
    assert g["ready"] and "kim" in g["reason"]
    assert PJ.gate(run({"pass": 3}))["ready"]
    assert PJ.gate(run({"pass": 3}, age_h=30), max_age_hours=24)["state"] == "stale"
    assert PJ.gate(run({}, status="failed"))["state"] == "blocked"
    unread = run({"error": 3}, ack={"count": 3})
    unread.mode, unread.inspected_count = "prejoin", 0
    assert PJ.gate(unread)["state"] == "blocked"  # 한 대도 못 읽으면 확인으로 넘길 수 없다


def test_prejoin_resolve_streams_rows_and_flags_existing(db, cluster, client_for, fake_sources, monkeypatch):
    from app.services import command_trace
    from app.services.node_inspector import prejoin as PJ

    fake_sources["facts"]["wk-01"]["api"]["internal_ip"] = "10.9.9.9"

    def fake_probe(host, port, timeout):
        command_trace.record("dns", host, f"getaddrinfo {host}")
        if host == "ghost":
            return {"host": host, "address": None, "resolved": False, "reverse": None, "port_open": False,
                    "latency_ms": None, "error": "이름 해석 실패: not known"}
        addr = "10.9.9.9" if host == "old" else f"10.1.0.{len(host)}"
        return {"host": host, "address": addr, "resolved": True, "reverse": None, "port_open": True,
                "latency_ms": 3, "error": None}

    monkeypatch.setattr(PJ, "probe_host", fake_probe)
    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
    url = f"/api/v1/node-inspector/clusters/{cluster.id}/prejoin/resolve"
    assert client_for("viewer").post(url, json={"hosts": "a"}).status_code == 403
    op = client_for("operator")  # 의존성 덮어쓰기는 전역 — 마지막에 만든 사용자로 요청된다
    assert op.post(url, json={"hosts": "wk-[3-1]"}).status_code == 422
    r = op.post(url, json={"hosts": "new-[01-02], ghost, old, wk-02"})
    evts = _sse(r)
    rows = {x["host"]: x for x in evts[-1]["result"]["rows"]}
    assert list(rows) == ["new-01", "new-02", "ghost", "old", "wk-02"]
    assert rows["new-01"]["ok"] and not rows["ghost"]["ok"]
    assert rows["old"]["existing"] and rows["wk-02"]["existing"] and not rows["old"]["ok"]
    assert any(e["type"] == "log" and e["level"] == "cmd" and "getaddrinfo new-01" in e["message"] for e in evts)


def test_prejoin_run_gate_ack_and_complete(db, cluster, client_for, fake_ssh, monkeypatch):
    from app.models.node_inspector import NodeInspectRun

    op = client_for("operator")
    base = f"/api/v1/node-inspector/clusters/{cluster.id}"
    hosts = [{"name": "new-01", "address": "10.1.0.1"}, {"name": "new-02", "address": "10.1.0.2"},
             {"name": "new-03", "address": "10.1.0.3"}]
    # 접속 정보 없으면 거부(본문 검증)
    assert op.post(f"{base}/prejoin/stream", json={"hosts": hosts}).status_code == 422
    body = {"hosts": hosts, "ssh": {"username": "ops", "password": SECRET}}
    r = op.post(f"{base}/prejoin/stream", json=body)
    assert SECRET not in r.text
    res = _sse(r)[-1]["result"]
    run = res["run"]
    assert run["status"] == "done", run.get("error")
    assert run["mode"] == "prejoin" and run["source"] == "prejoin" and run["node_count"] == 3
    assert run["prejoin"]["hosts"][0] == {"name": "new-01", "address": "10.1.0.1"}
    # K8S·에이전트 검사는 해당 없음, SSH 검사만 판정
    assert one(run["findings"], "ver.kubelet")["status"] == "skip"
    assert "노드 추가 전" in one(run["findings"], "os.ip_forward")["message"]
    assert one(run["findings"], "residue.prejoin")["nodes"] == ["new-02"]
    assert one(run["findings"], "inspector.ran")["status"] == "pass"
    # 새 호스트는 기존 노드 이름도 풀어 본다(쌍 검사 상대)
    assert any("wk-01" in s for s in fake_ssh["scripts"])
    assert res["gate"]["state"] in ("blocked", "needs_ack")
    row = db.query(NodeInspectRun).filter(NodeInspectRun.id == uuid.UUID(run["id"])).first()
    assert SECRET not in json.dumps([row.options, row.log_lines], default=str)

    gate = op.get(f"{base}/gate", params={"mode": "prejoin", "run_id": run["id"]}).json()
    complete = f"{base}/runs/{run['id']}/prejoin/complete"
    if gate["state"] == "blocked":
        assert op.post(complete, json={}).status_code == 409
        # 실패를 고쳤다고 치고(재판정 없이) 경고만 남긴다
        row.summary = {**row.summary, "fail": 0, "warn": 2, "error": 1}
        db.commit()
    assert op.get(f"{base}/gate", params={"mode": "prejoin", "run_id": run["id"]}).json()["state"] == "needs_ack"
    assert op.post(complete, json={}).status_code == 409
    assert op.post(f"{base}/runs/{run['id']}/ack", json={"note": "확인"}).status_code == 200
    g = op.get(f"{base}/gate", params={"mode": "prejoin"}).json()
    assert g["ready"] and g["run_id"] == run["id"]
    done = op.post(complete, json={"group_ids": ["g1"]}).json()
    assert done["run"]["prejoin"]["decision"]["by"] == "operator-user"
    assert done["gate"]["ready"]


def test_prejoin_groups_match_first_group_per_service(db, cluster, client_for):
    from app.models.service_config import ServiceConfigGroup

    db.add_all([
        ServiceConfigGroup(cluster_id=cluster.id, service="containerd", name="gpu", node_pattern="gpu-*", sort_order=1),
        ServiceConfigGroup(cluster_id=cluster.id, service="containerd", name="all-wk", node_pattern="*", sort_order=2),
    ])
    db.commit()
    try:
        items = client_for("viewer").get(f"/api/v1/node-inspector/clusters/{cluster.id}/prejoin/groups",
                                         params={"hosts": "gpu-01.corp,wk-09"}).json()["items"]
        by = {i["name"]: i["hosts"] for i in items}
        assert by == {"gpu": ["gpu-01.corp"], "all-wk": ["wk-09"]}
    finally:
        db.query(ServiceConfigGroup).filter(ServiceConfigGroup.cluster_id == cluster.id).delete()
        db.commit()


def test_preupgrade_gate_uses_latest_run_and_age(db, cluster, client_for, fake_sources):
    op = client_for("operator")
    base = f"/api/v1/node-inspector/clusters/{cluster.id}"
    assert op.get(f"{base}/gate", params={"mode": "preupgrade"}).json()["state"] == "none"
    op.post(f"{base}/runs/stream", json={"mode": "preupgrade"})
    g = op.get(f"{base}/gate", params={"mode": "preupgrade"}).json()
    assert g["state"] in ("blocked", "needs_ack") and g["seq"]


def test_cancel_node_inspection_and_close_dead_run(db, cluster, client_for, fake_ssh, monkeypatch):
    import threading
    from datetime import datetime, timedelta

    from app.models.node_inspector import NodeInspectRun
    from app.services.node_inspector import ssh_collect as SSHC

    db.add(NodeInspectRun(cluster_id=cluster.id, seq=1, status="running", started_at=datetime.utcnow() - timedelta(minutes=5)))
    db.commit()
    started, closed = threading.Event(), threading.Event()

    class Conn:
        close = staticmethod(closed.set)

    def hang(node, host, creds, script_text, watch=None, **kw):
        watch.attach(Conn)
        started.set()
        assert closed.wait(20), "중지해도 접속이 끊기지 않음"
        return {"node": node, "ok": False, "error": "연결 끊김"}

    monkeypatch.setattr(SSHC, "collect_node", hang)
    op = client_for("operator")
    base = f"/api/v1/node-inspector/clusters/{cluster.id}"
    codes = []

    def stop():
        started.wait(20)
        run_id = db.query(NodeInspectRun.id).filter_by(cluster_id=cluster.id, status="running").scalar()
        codes.append(op.post(f"{base}/runs/{run_id}/cancel").status_code)

    t = threading.Thread(target=stop)
    t.start()
    evts = _sse(op.post(f"{base}/runs/stream", json={"ssh": {"username": "ops", "password": "pw"}}))
    t.join()
    run = evts[-1]["result"]["run"]
    assert codes == [200] and run["status"] == "cancelled" and run["error"] is None and run["seq"] == 2
    assert not any(s["status"] in ("running", "failed") for s in run["steps"])
    db.expire_all()
    dead = db.query(NodeInspectRun).filter_by(cluster_id=cluster.id, seq=1).one()
    assert dead.status == "failed" and dead.error and dead.finished_at
