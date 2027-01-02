"""K8S 인스펙터 — 통과 조건·실행기 검사·카탈로그(순수) + 항목·그룹 편집·실행 SSE·DAY 전환(API)."""
from __future__ import annotations

import json
import uuid
from types import SimpleNamespace as NS

import pytest

from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX

# ── 통과 조건 ────────────────────────────────────────────────────────────────


def test_parse_kinds():
    assert EV.parse("0\n", "first_number") == ["0"]
    assert EV.parse("always madvise [never]", "bracket") == ["never"]
    assert EV.parse("a\n\nb\n", "line_count") == ["2"]
    assert EV.parse("1 2 3.5", "sum_numbers") == ["6.5"]
    assert EV.parse("X=1\nnofile = 65536", "key_value", "nofile") == ["65536"]
    assert EV.parse("ver v1.30.2 ok", "regex", r"v(\d+\.\d+)") == ["1.30"]
    assert EV.parse("", "exit_code", rc=3) == ["3"]
    with pytest.raises(EV.EvalError):
        EV.parse("no digits", "first_number")


def test_json_path_subset():
    nodes = {"items": [
        {"metadata": {"name": "a"}, "status": {"conditions": [{"type": "Ready", "status": "True"}]}},
        {"metadata": {"name": "b"}, "status": {"conditions": [{"type": "Disk", "status": "False"},
                                                               {"type": "Ready", "status": "False"}]}},
    ]}
    assert EV.parse(nodes, "json_path", "items[*].status.conditions[?(@.type=='Ready')].status") == ["True", "False"]
    assert EV.parse(nodes, "json_path", "$.items[1].metadata.name") == ["b"]
    assert EV.parse(nodes, "count", "items") == ["2"]
    assert EV.parse(json.dumps({"status": {"readyReplicas": 2}}), "json_path", "status.readyReplicas") == ["2"]
    with pytest.raises(EV.EvalError):
        EV.parse("not json", "json_path", "a")


def test_judge_statuses_and_names():
    obs = [{"name": "n1", "raw": "0"}, {"name": "n2", "raw": "1"}, {"name": "n3", "error": "인증 실패"}]
    r = EV.judge(obs, parse_kind="first_number", parse_arg=None, op="eq", expected="0", severity="fail")
    assert r["status"] == "fail" and {n["name"] for n in r["nodes"]} == {"n2", "n3"}
    r = EV.judge(obs[:1], parse_kind="first_number", parse_arg=None, op="le", expected="10", severity="fail")
    assert r["status"] == "pass"
    r = EV.judge([obs[0], obs[2]], parse_kind="first_number", parse_arg=None, op="eq", expected="0", severity="fail")
    assert r["status"] == "warn"  # 일부 수집 실패는 통과로 덮지 않는다
    assert EV.judge([obs[2]], parse_kind="text", parse_arg=None, op="eq", expected="", severity="fail")["status"] == "error"
    assert EV.judge([], parse_kind="text", parse_arg=None, op="eq", expected="", severity="fail")["status"] == "na"
    same = EV.judge([{"name": "x", "raw": "5.14"}, {"name": "y", "raw": "5.14"}, {"name": "z", "raw": "6.1"}],
                    parse_kind="first_line", parse_arg=None, op="same", expected=None, severity="warn")
    assert same["status"] == "warn" and [n["name"] for n in same["nodes"]] == ["z"]
    named = EV.judge([{"name": "c", "raw": {"items": [{"n": "a", "p": "Running"}, {"n": "b", "p": "Failed"}]}, "name_path": "items[*].n"}],
                     parse_kind="json_path", parse_arg="items[*].p", op="in", expected="Running,Succeeded",
                     severity="fail")
    assert named["status"] == "fail" and named["nodes"][0]["name"] == "b"
    assert EV.condition_text("first_number", None, "le", "85") == "첫 숫자 ≤ 85"


def _nodes(*ready):
    """(이름, Ready 값 또는 None=조건 없음)"""
    return {"items": [{"metadata": {"name": n}, "status": {"conditions": [{"type": "Ready", "status": r}] if r else []}} for n, r in ready]}


READY = "items[*].status.conditions[?(@.type=='Ready')].status"
NAMES = "items[*].metadata.name"


def _ready(raw, **kw):
    return EV.judge([{"name": "c", "raw": raw, "name_path": NAMES}],
                    **{"parse_kind": "json_path", "parse_arg": READY, "op": "eq", "expected": "True", "severity": "fail", **kw})


def test_missing_value_belongs_to_its_own_item():
    r = _ready(_nodes(("a", None), ("b", "True"), ("c", "False")))
    assert r["status"] == "fail" and [(n["name"], n["value"]) for n in r["nodes"]] == [("a", "(빈 값)"), ("c", "False")]
    assert _ready(_nodes(("a", None)))["status"] == "error"        # 아무도 값이 없으면 경로가 틀린 것이다
    assert _ready({"items": []})["status"] == "error"


def test_names_follow_a_filtered_value_path():
    raw = {"items": [{"k": "x", "metadata": {"name": "a"}, "v": 1}, {"k": "y", "metadata": {"name": "b"}, "v": 9}]}
    r = _ready(raw, parse_arg="items[?(@.k=='y')].v", op="le", expected="5")
    assert [n["name"] for n in r["nodes"]] == ["b"]


def test_one_unreadable_value_does_not_hide_other_failures():
    obs = [{"name": "a", "raw": "N/A"}, {"name": "b", "raw": "97%"}, {"name": "c", "raw": "10%"}]
    kw = {"parse_kind": "first_line", "parse_arg": None, "op": "le", "expected": "85", "severity": "fail"}
    r = EV.judge(obs, **kw)
    assert r["status"] == "fail" and {(n["name"], n["status"]) for n in r["nodes"]} == {("a", "error"), ("b", "fail")}
    assert EV.judge([obs[0], obs[2]], **kw)["status"] == "warn"
    assert EV.judge(obs[:1], **kw)["status"] == "error"
    assert EV.judge(obs, **{**kw, "expected": "없음"})["status"] == "error"


# ── 실행기 검사 ──────────────────────────────────────────────────────────────

def test_validate_ansible():
    ok, errs = EX.validate_ansible("- name: k\n  ansible.builtin.command: uname -r\n  changed_when: false\n")
    assert errs == [] and len(ok) == 1
    assert EX.validate_ansible("- ansible.builtin.copy: {src: a, dest: b}")[1]
    assert EX.validate_ansible("- ansible.builtin.shell: rm -rf /tmp/x")[1]
    assert EX.validate_ansible("- name: x\n  ansible.builtin.command: id\n  delegate_to: localhost")[1]
    assert "YAML 오류" in EX.validate_ansible("- a: [")[1][0]
    play = "- hosts: all\n  tasks:\n    - ansible.builtin.setup: {}\n"
    assert EX.validate_ansible(play)[1] == []


def test_validate_python_and_k8s_path():
    assert EX.validate_python("import json\n\ndef check(ctx):\n    return len(ctx['nodes'])\n") == []
    errs = EX.validate_python("import os\n\ndef check(ctx):\n    return open('/etc/passwd').read()\n")
    assert any("os" in e for e in errs) and any("open" in e for e in errs)
    assert EX.validate_python("x = 1") == ["check(ctx) 함수가 없음"]
    assert EX.validate_k8s_path("/api/v1/nodes") == []
    assert EX.validate_k8s_path("/api/v1/namespaces/a/secrets")
    assert EX.validate_k8s_path("api/v1/nodes")


def test_default_items_are_valid():
    from app.services.lifecycle.probes import PROBES

    items = CAT.all_default_items()
    keys = [i["key"] for i in items]
    assert len(keys) == len(set(keys))
    groups = {g["key"] for g in CAT.DEFAULT_GROUPS}
    for i in items:
        assert i["area"] in CAT.AREAS and i["executor"] in CAT.EXECUTOR_LABEL, i["key"]
        assert set(i["groups"]) <= groups, i["key"]
        assert EX.validate_spec(i["executor"], i["spec"]) == [], i["key"]
        if i["executor"] == "python":
            assert i["spec"]["builtin"] in PROBES
        else:
            assert i["parse"] in EV.PARSES and i["op"] in EV.OPS, i["key"]
    for stage in CAT.STAGE_GROUPS:
        assert any(stage in i["groups"] for i in items), stage


def _default(key):
    return next(i for i in CAT.DEFAULT_ITEMS if i["key"] == key)


def _judge_default(key, observation):
    it = _default(key)
    return EV.judge([observation], parse_kind=it["parse"], parse_arg=it["parse_arg"], op=it["op"], expected=it["expected"],
                    severity=it["severity"])


def test_crashloop_pod_fails_kube_system_item():
    def pod(name, ready):
        return {"metadata": {"name": name}, "status": {"phase": "Running", "conditions": [
            {"type": "PodScheduled", "status": "True"}, {"type": "Ready", "status": ready}]}}

    spec = _default("core.kube_system")["spec"]
    r = _judge_default("core.kube_system", {"name": "c", "raw": {"items": [pod("dns", "True"), pod("proxy", "False")]},
                                            "name_path": spec["name_path"]})
    assert r["status"] == "fail" and [n["name"] for n in r["nodes"]] == ["proxy"]


@pytest.mark.parametrize("dmesg,expected", [
    ("echo 'sda: I/O error'; echo 'ok 5'", "warn"),
    ("echo 'ok 5'", "pass"),
    ("echo 'dmesg: read kernel buffer failed 1' >&2; return 1", "error"),
])
def test_unreadable_kernel_log_is_not_a_pass(dmesg, expected):
    import subprocess

    cmd = _default("hw.disk_io_error")["spec"]["command"]
    out = subprocess.run(["bash", "-c", f"dmesg() {{ {dmesg}; }}; {cmd}"], capture_output=True, text=True, timeout=10)
    assert _judge_default("hw.disk_io_error", {"name": "n", "raw": out.stdout + out.stderr, "rc": out.returncode})["status"] == expected


def test_k8s_get_reads_body_from_real_client(monkeypatch):
    """실제 kubernetes client 의 call_api 를 거친다 — 반환이 (data, status, headers) 튜플이면 모든 항목이 수집 실패가 된다."""
    from kubernetes import client as k8s

    api = k8s.ApiClient(k8s.Configuration(host="http://k8s.invalid"))
    bodies = {"/readyz": b"ok", "/api/v1/nodes": b'{"items": [{"metadata": {"name": "cp-01"}}]}'}
    sent = []

    def fake_request(method, url, query_params=None, **kw):
        sent.append((method, query_params))
        return NS(data=bodies[url.removeprefix("http://k8s.invalid")], status=200, getheaders=dict)

    monkeypatch.setattr(api, "request", fake_request)
    assert EX._k8s_get(api, "c1", "/readyz", 5) == {"name": "c1", "raw": "ok", "rc": 0}
    got = EX._k8s_get(api, "c1", "/api/v1/nodes?limit=1", 5)
    assert got["raw"]["items"][0]["metadata"]["name"] == "cp-01"
    assert sent[1] == ("GET", [("limit", "1")])


# ── 실제 DB ──────────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    CAT.seed_defaults(s)
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cluster(db):
    from app.models import Cluster
    from app.models.inspector import InspectorResult, InspectorRun
    from app.models.lifecycle import LifecycleClusterState

    c = Cluster(id=uuid.uuid4(), name=f"insp-{uuid.uuid4().hex[:6]}", api_endpoint="https://x")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (InspectorRun, InspectorResult, LifecycleClusterState):
        db.query(m).filter(m.cluster_id == c.id).delete(synchronize_session=False)
    db.query(Cluster).filter(Cluster.id == c.id).delete(synchronize_session=False)
    db.commit()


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


def _sse(resp):
    return [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]


@pytest.fixture
def fakes(monkeypatch):
    """K8S 노드 목록·API GET·SSH 수집을 가짜로."""
    from app.routers import k8s_resources as KR
    from app.services import command_trace
    from app.services.node_inspector import collect as COL
    from app.services.node_inspector import ssh_collect as SSH

    nodes = {"cp-01": {"internal_ip": "10.0.0.1"}, "wk-01": {"internal_ip": "10.0.1.1"}}
    monkeypatch.setattr(COL, "fetch_api_nodes", lambda cluster, compare_by="role": (dict(nodes), None))
    monkeypatch.setattr(KR, "_api_client", lambda cluster: object())
    bodies = {
        "/readyz": "ok",
        "/api/v1/nodes": {"items": [
            {"metadata": {"name": "cp-01"}, "status": {"conditions": [{"type": "Ready", "status": "True"}]}},
            {"metadata": {"name": "wk-01"}, "status": {"conditions": [{"type": "Ready", "status": "False"}]}},
        ]},
    }

    def fake_get(api, name, path, timeout):
        command_trace.record("k8s-api", name, f"GET {path}")
        if path not in bodies:
            return {"name": name, "error": f"GET {path} 실패 404"}
        return {"name": name, "raw": bodies[path], "rc": 0}

    monkeypatch.setattr(EX, "_k8s_get", fake_get)
    swaps = {"cp-01": "0", "wk-01": "1"}

    def fake_collect(node, host, creds, script_text, **kw):
        token = script_text.split("echo '@@", 1)[1].split(" ", 1)[0]
        sections = [ln.split(" SECTION ", 1)[1].rstrip("@'") for ln in script_text.splitlines() if " SECTION " in ln]
        out = "".join(f"@@{token} SECTION {s}@@\n{swaps[node]}\n@@{token} RC 0@@\n" for s in sections)
        return {"node": node, "ok": True, "output": out, "stderr": "", "rc": 0}

    monkeypatch.setattr(SSH, "collect_node", fake_collect)
    monkeypatch.setattr(command_trace, "viewer_is_admin", lambda: True)
    return nodes


def test_run_stream_all_executors_and_gate(db, cluster, client_for, fakes):
    admin = client_for("admin")
    r = admin.post(f"/api/v1/inspector/clusters/{cluster.id}/runs", json={
        "item_keys": ["k8s.readyz", "k8s.nodes_ready", "os.swap_off", "pep.rbac"],
        "ssh": {"username": "ops", "password": "pw"},
    })
    assert r.status_code == 200
    evts = _sse(r)
    assert evts[-1]["type"] == "result", evts[-1]
    run = evts[-1]["result"]["run"]
    res = {x["key"]: x for x in run["results"]}
    assert run["status"] == "done" and run["item_count"] == 4
    assert res["k8s.readyz"]["status"] == "pass"
    assert res["k8s.nodes_ready"]["status"] == "fail" and res["k8s.nodes_ready"]["nodes"][0]["name"] == "wk-01"
    assert res["os.swap_off"]["status"] == "fail" and [n["name"] for n in res["os.swap_off"]["nodes"]] == ["wk-01"]
    assert res["pep.rbac"]["status"] == "fail"  # 내장 판정기 — 테넌트 바인딩·권한 지정 없음
    assert [s["name"] for s in run["steps"]] == ["k8s_api", "python", "bash"]
    assert all(s["status"] in ("done", "failed") for s in run["steps"])
    assert any(e["type"] == "item" and e["status"] == "running" for e in evts)
    assert any(e["type"] == "log" and e["level"] == "cmd" for e in evts)
    assert "pw" not in json.dumps(run)  # 자격증명은 기록에 남지 않는다

    # 운영자 — 저장 로그에서 cmd 줄이 빠진다
    op = client_for("operator")
    got = op.get(f"/api/v1/inspector/clusters/{cluster.id}/runs/{run['id']}").json()["run"]
    assert not any(line[1] == "cmd" for line in got["log_lines"])
    detail = op.get(f"/api/v1/inspector/clusters/{cluster.id}").json()
    assert detail["state"]["stage"] == "day2" and detail["next_stage"] == "day3"
    day2 = next(g for g in detail["groups"] if g["key"] == "day2")
    assert day2["blockers"] and day2["total"] > 0
    r = op.post(f"/api/v1/inspector/clusters/{cluster.id}/advance", json={})
    assert r.status_code == 409 and "실패 항목" in r.json()["detail"]


def test_progress_is_sent_per_item_and_per_node(db, cluster, client_for, fakes):
    evts = _sse(client_for("operator").post(f"/api/v1/inspector/clusters/{cluster.id}/runs", json={
        "item_keys": ["k8s.readyz", "k8s.nodes_ready", "os.swap_off", "os.ip_forward"], "ssh": {"username": "ops", "password": "pw"}}))
    api = [(e["key"], e["status"]) for e in evts if e["type"] == "item" and e["key"].startswith("k8s.")]
    assert [st for _, st in api[:2]] == ["running", "pass"] and [st for _, st in api[2:]] == ["running", "fail"]
    assert api[0][0] == api[1][0] and api[2][0] == api[3][0]
    nodes = [e for e in evts if e["type"] == "node"]
    assert {(e["name"], e["status"]) for e in nodes} == {(n, st) for n in fakes for st in ("running", "done")}
    assert all(e["total"] == 2 and e["commands"] == 2 for e in nodes)
    last = evts[-1]["result"]["run"]["steps"][-1]
    assert (last["name"], last["done"], last["total"]) == ("bash", 2, 2) and last["ms"] >= 0


def test_bash_without_ssh_is_error_not_crash(db, cluster, client_for, fakes):
    op = client_for("operator")
    evts = _sse(op.post(f"/api/v1/inspector/clusters/{cluster.id}/runs", json={"item_keys": ["os.swap_off"]}))
    res = evts[-1]["result"]["run"]["results"][0]
    assert res["status"] == "error" and "SSH 접속 정보" in res["value"]


def test_items_crud_import_and_python_guard(db, client_for):
    from app.models.inspector import InspectorItem

    op = client_for("operator")
    body = {"title": "커널 버전", "area": "linux", "executor": "bash", "spec": {"command": "uname -r"},
            "target": "node", "parse": "first_line", "op": "same", "groups": ["day1"]}
    try:
        r = op.post("/api/v1/inspector/items", json=body)
        assert r.status_code == 200, r.text
        key = r.json()["item"]["key"]
        assert key.startswith("custom.") and r.json()["item"]["condition"] == "첫 줄 노드 간 같음"
        bad = {**body, "spec": {"command": "rm -rf /"}}
        r = op.put(f"/api/v1/inspector/items/{key}", json=bad)
        assert r.status_code == 422 and "조회 전용" in r.json()["detail"]
        v = op.post("/api/v1/inspector/items/validate", json={"items": [body, {**body, "op": "le"}]}).json()["items"]
        assert v[0]["errors"] == [] and v[1]["errors"] == ["기준값이 비어 있음"]
        imp = {"items": [{**body, "key": "custom.imp-a"}, {**body, "key": "custom.imp-b", "groups": ["nope"]}]}
        r = op.post("/api/v1/inspector/items/import", json=imp)
        assert r.status_code == 422 and "nope" in r.json()["detail"]
        assert db.query(InspectorItem).filter(InspectorItem.key == "custom.imp-a").first() is None  # 전부 아니면 전무
        py = {**body, "executor": "python", "target": "cluster",
              "spec": {"source": "def check(ctx):\n    return 1\n"}, "op": "eq", "expected": "1"}
        assert op.post("/api/v1/inspector/items", json=py).status_code == 403
        admin = client_for("admin")
        r = admin.post("/api/v1/inspector/items", json=py)
        assert r.status_code == 200, r.text
        op = client_for("operator")  # 의존성 재정의는 앱 전역 — 마지막으로 만든 역할이 이긴다
        assert op.delete(f"/api/v1/inspector/items/{r.json()['item']['key']}").status_code == 403
    finally:
        db.query(InspectorItem).filter(InspectorItem.origin == "custom").delete(synchronize_session=False)
        db.commit()


def test_day3_hint_updated_only_when_untouched(db):
    from app.models.inspector import InspectorGroup

    g = db.query(InspectorGroup).filter(InspectorGroup.key == "day3").one()
    new = next(x["hint"] for x in CAT.DEFAULT_GROUPS if x["key"] == "day3")
    try:
        for before, after in ((CAT._OLD_HINTS["day3"], new), ("우리 팀 문구", "우리 팀 문구")):
            g.hint = before
            db.commit()
            CAT.seed_defaults(db)
            db.refresh(g)
            assert g.hint == after
    finally:
        g.hint = new
        db.commit()


def test_wrong_old_defaults_are_replaced_once(db):
    from app.models.app_setting import AppSetting
    from app.models.inspector import InspectorItem

    CAT.seed_defaults(db)
    keys = list(CAT._REPLACED)
    rows = {k: db.query(InspectorItem).filter(InspectorItem.key == k).one() for k in keys}

    def forget():
        row = db.query(AppSetting).filter(AppSetting.key == CAT.SEEDED_KEY).one()
        row.value = [v for v in row.value if not v.startswith("replaced:")]

    def back_to_old():
        for k, old in CAT._REPLACED.items():
            for f, v in old.items():
                setattr(rows[k], f, v)
        db.commit()

    try:
        forget()
        back_to_old()
        CAT.seed_defaults(db)
        for k in keys:
            assert (rows[k].spec, rows[k].parse_arg, rows[k].hint) == tuple(_default(k)[f] for f in ("spec", "parse_arg", "hint"))
        back_to_old()                                       # 일부러 되돌린 값은 다시 바꾸지 않는다
        CAT.seed_defaults(db)
        assert rows["core.kube_system"].op == "in"
        forget()
        rows["core.kube_system"].expected = "Running"       # 운영자가 고친 항목
        db.commit()
        CAT.seed_defaults(db)
        assert (rows["core.kube_system"].op, rows["core.kube_system"].expected) == ("in", "Running")
    finally:
        forget()
        back_to_old()
        CAT.seed_defaults(db)


def test_groups_and_executors(db, client_for):
    from app.models.inspector import InspectorGroup, InspectorItem

    op = client_for("operator")
    r = op.post("/api/v1/inspector/groups", json={"name": "GPU 노드", "item_keys": ["hw.cpu", "hw.mem"]})
    assert r.status_code == 200
    g = r.json()["group"]
    try:
        assert g["key"] == "gpu" and sorted(g["item_keys"]) == ["hw.cpu", "hw.mem"]
        assert op.delete("/api/v1/inspector/groups/day0").status_code == 409
        r = op.put(f"/api/v1/inspector/groups/{g['key']}", json={"name": "GPU", "item_keys": ["hw.cpu"]})
        assert r.json()["group"]["item_keys"] == ["hw.cpu"]
        assert op.delete(f"/api/v1/inspector/groups/{g['key']}").status_code == 200
        assert "gpu" not in (db.query(InspectorItem).filter(InspectorItem.key == "hw.cpu").one().groups or [])
        ex = op.get("/api/v1/inspector/executors").json()["executors"]
        assert [e["key"] for e in ex] == ["bash", "ansible", "python", "k8s_api"]
        assert op.put("/api/v1/inspector/executors", json={"bash": {"parallel": 5}}).status_code == 403
        admin = client_for("admin")
        r = admin.put("/api/v1/inspector/executors", json={"bash": {"parallel": 999, "exec_timeout": 60}})
        bash = r.json()["executors"][0]["settings"]
        assert bash["parallel"] == 10 and bash["exec_timeout"] == 60  # 범위 밖은 기본값
    finally:
        db.query(InspectorGroup).filter(InspectorGroup.builtin.is_(False)).delete(synchronize_session=False)
        from app.models.app_setting import AppSetting
        db.query(AppSetting).filter(AppSetting.key == "inspector.executors").delete(synchronize_session=False)
        db.commit()


# ── 중지·동시 실행·재시작 ────────────────────────────────────────────────────

def _run_row(db, cluster, **over):
    from app.models.inspector import InspectorRun

    row = InspectorRun(**{"cluster_id": cluster.id, "seq": 1, "item_keys": ["os.swap_off"], "status": "running", **over})
    db.add(row)
    db.commit()
    return row


def test_cancel_stops_server_side_run_and_keeps_old_results(db, cluster, client_for, fakes, monkeypatch):
    import threading
    import time

    from app.models.inspector import InspectorResult, InspectorRun
    from app.services.node_inspector import ssh_collect as SSH

    db.add(InspectorResult(cluster_id=cluster.id, item_key="os.swap_off", status="pass", value="직전"))
    db.commit()
    started, closed = threading.Event(), threading.Event()

    class Conn:
        close = staticmethod(closed.set)

    def hang(node, host, creds, script_text, watch=None, **kw):
        watch.attach(Conn)
        started.set()
        assert closed.wait(20), "중지해도 접속이 끊기지 않음"
        return {"node": node, "ok": False, "error": "연결 끊김"}

    monkeypatch.setattr(SSH, "collect_node", hang)
    op = client_for("operator")
    base = f"/api/v1/inspector/clusters/{cluster.id}"
    codes = []

    def stop():
        started.wait(20)
        run_id = db.query(InspectorRun.id).filter(InspectorRun.cluster_id == cluster.id).scalar()
        codes.append(op.post(f"{base}/runs", json={"item_keys": ["k8s.readyz"]}).status_code)
        codes.append(op.post(f"{base}/runs/{run_id}/cancel").status_code)

    t = threading.Thread(target=stop)
    t.start()
    t0 = time.monotonic()
    evts = _sse(op.post(f"{base}/runs", json={"item_keys": ["k8s.readyz", "os.swap_off"], "ssh": {"username": "ops", "password": "pw"}}))
    t.join()
    assert codes == [409, 200] and time.monotonic() - t0 < 10
    assert evts[0]["type"] == "run" and evts[0]["seq"] == 1
    run = evts[-1]["result"]["run"]
    assert evts[0]["id"] == run["id"] and run["status"] == "cancelled" and run["error"] is None
    assert [r["key"] for r in run["results"]] == ["k8s.readyz"]       # 끝난 실행기 결과만
    assert not [e for e in evts if e["type"] == "log" and e["level"] in ("warn", "error")]
    db.expire_all()
    assert db.query(InspectorResult).filter_by(cluster_id=cluster.id, item_key="os.swap_off").one().value == "직전"
    assert op.post(f"{base}/runs/{run['id']}/cancel").json() == {"status": "cancelled"}


def test_cancel_drops_items_already_shown_from_the_unfinished_executor(db, cluster, client_for, fakes, monkeypatch):
    from app.models.inspector import InspectorResult
    from app.services.run_control import RunCancelled, RunWatch

    calls = []

    def check(self):
        calls.append(1)
        if len(calls) > 2:   # 실행기 시작 · 첫 항목 다음 — 둘째 항목을 시작할 때 중지
            raise RunCancelled

    monkeypatch.setattr(RunWatch, "check", check)
    evts = _sse(client_for("operator").post(f"/api/v1/inspector/clusters/{cluster.id}/runs",
                                            json={"item_keys": ["k8s.readyz", "k8s.nodes_ready"]}))
    assert [e["status"] for e in evts if e["type"] == "item"] in (["running", "pass"], ["running", "fail"])
    assert [e for e in evts if e["type"] == "step"][-1] == {
        "type": "step", "name": "k8s_api", "label": "K8S API", "status": "pending", "done": 0, "total": 2}
    run = evts[-1]["result"]["run"]
    assert run["status"] == "cancelled" and run["results"] == []
    assert db.query(InspectorResult).filter_by(cluster_id=cluster.id).count() == 0


def test_concurrent_create_gives_one_run_per_cluster(db, cluster):
    from concurrent.futures import ThreadPoolExecutor

    from app.database import SessionLocal
    from app.models import Cluster
    from app.services.inspector import service as SVC

    cid = cluster.id

    def create(_):
        with SessionLocal() as s:
            try:
                return SVC.create_run(s, s.get(Cluster, cid), [], [], "t", {}).seq
            except SVC.InspectorError as e:
                return e.status

    with ThreadPoolExecutor(8) as pool:
        assert sorted(pool.map(create, range(8))) == [1] + [409] * 7


def test_run_left_by_dead_process_is_closed(db, cluster, client_for):
    from datetime import datetime, timedelta

    now = datetime.utcnow()
    dead = _run_row(db, cluster, started_at=now - timedelta(minutes=5), heartbeat_at=now - timedelta(minutes=3))
    alive = _run_row(db, cluster, seq=2, started_at=now - timedelta(hours=2), heartbeat_at=now)
    items = client_for("operator").get(f"/api/v1/inspector/clusters/{cluster.id}/runs").json()["items"]
    got = {i["seq"]: (i["status"], bool(i["error"]), bool(i["finished_at"])) for i in items}
    assert got == {dead.seq: ("failed", True, True), alive.seq: ("running", False, False)}


def test_ansible_stops_with_its_children(tmp_path):
    import os
    import time

    from app.services.run_control import RunCancelled, RunWatch

    class WhenStarted(RunWatch):
        """자식 프로세스가 뜨면 중지 요청이 온 것으로 본다."""
        cancelled = property(lambda self: pid.exists() and bool(pid.read_text()), lambda self, v: None)

    pid = tmp_path / "pid"
    fake = tmp_path / "ansible-playbook"
    fake.write_text(f"#!/bin/bash\nsleep 60 &\necho $! > {pid}\nwait\n")
    fake.chmod(0o755)
    creds = NS(username="root", port=22, password=None, private_key="k", use_sudo=False)
    ctx = EX.RunCtx(None, NS(name="c"), {}, lambda *_: None, creds, WhenStarted(None, None))
    t0 = time.monotonic()
    with pytest.raises(RunCancelled):
        EX.ansible_once(ctx, {"forks": 1, "timeout": 50}, str(fake), NS(key="x"), [{"command": "true"}], {"n1": {}}, "T")
    assert time.monotonic() - t0 < 20
    stat = f"/proc/{int(pid.read_text())}/stat"
    assert not os.path.exists(stat) or open(stat).read().split(")")[1].split()[0] == "Z"


@pytest.mark.parametrize("status,verdict,value", [({}, "fail", "0"), ({"readyReplicas": 1}, "fail", "1"), ({"readyReplicas": 2}, "pass", "2")])
def test_zero_ready_replicas_is_a_failure(status, verdict, value):
    d = next(i for i in CAT.DEFAULT_ITEMS if i["key"] == "core.coredns")
    r = EV.judge([{"name": "c", "raw": {"status": status}, "rc": 0}], parse_kind=d["parse"], parse_arg=d["parse_arg"], op=d["op"],
                 expected=d["expected"], severity=d["severity"])
    assert r["status"] == verdict and value in r["value"]


def test_missing_path_is_still_a_collection_error():
    for raw, arg in (({"status": {}}, "status.phase"), ({"spec": {}}, "spec.replicas"), ({}, "status.readyReplicas")):
        assert EV.judge([{"name": "c", "raw": raw, "rc": 0}], parse_kind="json_path", parse_arg=arg, op="ge", expected="1",
                        severity="fail")["status"] == "error"
    listed = {"items": [{"metadata": {"name": "a"}, "status": {}}, {"metadata": {"name": "b"}, "status": {"readyReplicas": 3}}]}
    r = EV.judge([{"name": "c", "raw": listed, "rc": 0, "name_path": "items[*].metadata.name"}], parse_kind="json_path",
                 parse_arg="items[*].status.readyReplicas", op="ge", expected="1", severity="fail")
    assert [(n["name"], n["value"]) for n in r["nodes"]] == [("a", "0")]


def test_readings_skips_unreadable_and_caps():
    obs = [{"name": "n1", "raw": "42%", "rc": 0}, {"name": "n2", "error": "timeout"}, {"name": "n3", "raw": "", "rc": 0}]
    assert EV.readings(obs, "first_number", None) == [{"name": "n1", "value": "42"}]
    assert len(EV.readings([{"name": f"n{i}", "raw": "1", "rc": 0} for i in range(80)], "first_number", None)) == 50
