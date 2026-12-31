"""K8S 인젝터 — 입력 검사·명령 채우기·대상 계산(순수) + 작업·실행·정기 실행(API)."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest

from app.services.injector import catalog as CAT
from app.services.injector import executors as EX
from app.services.injector import nodes as N
from app.services.injector import settings as ST
from app.services.inspector import catalog as ICAT

NODES = [{"name": n, "role": r, "ip": ip, "ready": True, "labels": {}} for n, r, ip in
         (("cp-01", "control-plane", "10.0.0.1"), ("wk-01", "worker", "10.0.1.1"), ("wk-02", "worker", "10.0.1.2"))]


def test_templates_are_valid():
    keys = {i["key"]: i["executor"] for i in ICAT.all_default_items()}
    for t in CAT.TEMPLATES:
        body = {**t, "target_nodes": []}
        assert CAT.validate(body, keys) == [], t["key"]


def test_render_quotes_values_and_keeps_shell_syntax():
    out = CAT.render("cp {src} ${HOME} | awk '{print}'",
                     [{"name": "src", "value": "a b; rm -rf /"}, {"name": "HOME", "value": "x"}])
    assert out == "cp 'a b; rm -rf /' ${HOME} | awk '{print}'"


def test_validate_rejects_bad_input():
    base = {**CAT.TEMPLATES[0], "target_nodes": [], "pre_checks": [], "post_checks": []}
    assert CAT.validate({**base, "target_mode": "pick"}, {})
    assert CAT.validate({**base, "params": [{"name": "db_password", "value": "x"}]}, {})
    assert CAT.validate({**base, "pre_checks": ["nope"]}, {})
    assert CAT.validate({**base, "executor": "ansible", "spec": {"tasks": "- a: ["}}, {})


def test_non_node_jobs_cannot_use_ssh_checks():
    job = {**CAT.TEMPLATES[4], "target_nodes": [], "post_checks": ["os.swap_off"]}
    assert any("SSH 점검" in e for e in CAT.validate(job, {"os.swap_off": "bash"}))


def test_time_limit_kills_the_command_even_while_it_prints():
    import subprocess

    script = EX.script_of("while true; do echo tick; sleep 0.2; done", 1)
    done = subprocess.run(["bash", "-s"], input=script, capture_output=True, text=True, timeout=30)
    assert done.returncode == 124


def test_select_targets_and_report_missing():
    job = NS(target_mode="pick", target_nodes=["wk-02", "gone"], target_role=None)
    picked, missing = N.select(job, NODES)
    assert [n["name"] for n in picked] == ["wk-02"] and missing == ["gone"]
    assert len(N.select(NS(target_mode="role", target_role="worker"), NODES)[0]) == 2
    assert len(N.select(NS(target_mode="all"), NODES)[0]) == 3


def test_script_stops_on_failure_and_does_not_eat_stdin():
    import subprocess

    script = EX.script_of("cat\nfalse\necho after", 30)
    done = subprocess.run(["bash", "-s"], input=script, capture_output=True, text=True, timeout=30)
    assert done.returncode != 0 and "after" not in done.stdout and "pep_job" not in done.stdout


def test_risky_executors_start_disabled():
    cfg = ST.normalize(None)
    assert cfg["bash"]["enabled"] and not cfg["pod_exec"]["enabled"] and not cfg["k8s_api"]["enabled"]
    assert ST.normalize({"bash": {"connect_timeout": 999}})["bash"]["connect_timeout"] == 8


# ── API ─────────────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension
    from app.models.app_setting import AppSetting

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    s.query(AppSetting).filter(AppSetting.key == ST.SETTINGS_KEY).delete()
    s.commit()
    yield s
    s.close()


@pytest.fixture
def cluster(db):
    from app.models.cluster import Cluster
    from app.models.injector import InjectorJob, InjectorRun

    c = Cluster(id=uuid.uuid4(), name=f"inj-{uuid.uuid4().hex[:8]}", api_endpoint="https://k8s.invalid:6443")
    db.add(c)
    db.commit()
    yield c
    db.rollback()
    for m in (InjectorRun, InjectorJob):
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


@pytest.fixture
def ssh(monkeypatch):
    """노드 목록·SSH 를 가짜로. ``fail`` 에 넣은 노드는 종료 코드 1."""
    monkeypatch.setattr(N, "list_nodes", lambda cluster: [dict(n) for n in NODES])
    state = NS(calls=[], fail=set())

    def fake(node, host, creds, script_text, **kw):
        state.calls.append((node, script_text))
        rc = 1 if node in state.fail else 0
        return {"node": node, "ok": True, "output": "active\n", "stderr": "boom\n" if rc else "", "rc": rc}

    monkeypatch.setattr(EX, "collect_node", fake)
    return state


def _job(admin, cluster, **over):
    body = {"name": "restart", "executor": "bash", "spec": {"command": "systemctl restart kubelet"}, **over}
    r = admin.post(f"/api/v1/injector/clusters/{cluster.id}/jobs", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def _run(client, cluster, job, **over):
    body = {"confirm": cluster.name, "ssh": {"username": "ops", "password": "s3cret"}, **over}
    return client.post(f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}/runs", json=body)


def _final(resp):
    assert resp.status_code == 200, resp.text
    events = [json.loads(line[6:]) for line in resp.text.splitlines() if line.startswith("data: ")]
    assert events[-1]["type"] == "result", events[-1]
    return events[-1]["result"]


def test_permissions_and_confirm(db, cluster, client_for, ssh):
    body = {"name": "x", "executor": "bash", "spec": {"command": "id"}}
    assert client_for("operator").post(f"/api/v1/injector/clusters/{cluster.id}/jobs", json=body).status_code == 403
    job = _job(client_for("admin"), cluster)
    assert _run(client_for("viewer"), cluster, job).status_code == 403
    assert _run(client_for("operator"), cluster, job, confirm="wrong").status_code == 422
    assert client_for("viewer").get(f"/api/v1/injector/clusters/{cluster.id}/jobs").json()["jobs"][0]["spec"] == {}
    assert ssh.calls == []


def test_rolling_run_stops_after_failure(db, cluster, client_for, ssh):
    job = _job(client_for("admin"), cluster)
    ssh.fail.add("wk-01")
    run = _final(_run(client_for("operator"), cluster, job))
    assert run["status"] == "failed" and run["target_count"] == 3
    got = {r["target"]: r["status"] for r in run["results"] if r["phase"] == "run"}
    assert got == {"cp-01": "pass", "wk-01": "fail", "wk-02": "skip"}
    assert [c[0] for c in ssh.calls] == ["cp-01", "wk-01"]
    assert "s3cret" not in json.dumps(run)


def test_failed_pre_check_blocks_the_job(db, cluster, client_for, ssh, monkeypatch):
    from app.services.inspector import executors as IEX

    monkeypatch.setitem(IEX.RUNNERS, "bash",
                        lambda ctx, items: {items[0].key: [{"name": "cp-01", "raw": "99%", "rc": 0}]})
    job = _job(client_for("admin"), cluster, pre_checks=["os.disk_varlib"],
               target_mode="pick", target_nodes=["cp-01"])
    run = _final(_run(client_for("operator"), cluster, job))
    assert run["status"] == "failed" and "사전 점검" in run["error"]
    assert ssh.calls == []


def test_missing_picked_node_blocks_and_plan_shows_command(db, cluster, client_for, ssh):
    job = _job(client_for("admin"), cluster, target_mode="pick", target_nodes=["wk-01", "gone"],
               spec={"command": "echo {word}"}, params=[{"name": "word", "value": "hi there"}])
    plan = client_for("operator").get(f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}/plan").json()
    assert plan["command"] == "echo 'hi there'" and plan["missing"] == ["gone"] and plan["blocked"]
    run = _final(_run(client_for("operator"), cluster, job))
    assert run["status"] == "failed" and "gone" in run["error"] and ssh.calls == []


def test_executor_settings_and_keys_survive_client_case_conversion(db, cluster, client_for, ssh):
    admin = client_for("admin")
    saved = admin.put("/api/v1/injector/executors/pod_exec", json={"enabled": True, "namespaces": "database"})
    assert saved.status_code == 200 and saved.json()["enabled"]
    assert client_for("operator").put("/api/v1/injector/executors/bash", json={"enabled": False}).status_code == 403
    nodes = client_for("viewer").get(f"/api/v1/injector/clusters/{cluster.id}/nodes").json()["nodes"]
    assert nodes[0]["labels"] == []


def test_params_keep_order_and_reach_the_node(db, cluster, client_for, ssh):
    params = [{"name": "zz_dir", "value": "/a b"}, {"name": "a", "value": "2"}]
    job = _job(client_for("admin"), cluster, spec={"command": "ls {zz_dir} {a}"}, params=params,
               target_mode="pick", target_nodes=["cp-01"])
    assert job["params"] == params
    assert _final(_run(client_for("operator"), cluster, job))["status"] == "done"
    assert "ls '/a b' 2" in ssh.calls[0][1]


def test_disabled_executor_blocks(db, cluster, client_for, ssh):
    admin = client_for("admin")
    job = _job(admin, cluster, executor="k8s_api",
               spec={"kind": "daemonset", "namespace": "kube-system", "name": "cilium"})
    plan = admin.get(f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}/plan").json()
    assert "꺼져" in plan["blocked"][0]


def test_schedule_only_for_low_risk_and_dispatch(db, cluster, client_for, ssh, monkeypatch):
    from app.celery_app import run_injector_job
    from app.models.injector import InjectorJob, InjectorRun
    from app.services import notifier
    from app.services.injector import schedule as SCH

    admin = client_for("admin")
    risky = _job(admin, cluster)
    url = f"/api/v1/injector/clusters/{cluster.id}/jobs"
    sched = {"cron": "0 2 * * *", "enabled": True, "ssh": {"username": "ops", "password": "s3cret"}}
    assert admin.put(f"{url}/{risky['id']}/schedule", json=sched).status_code == 422

    job = _job(admin, cluster, name="backup", risk="low")
    assert admin.put(f"{url}/{job['id']}/schedule", json={**sched, "ssh": None}).status_code == 422
    saved = admin.put(f"{url}/{job['id']}/schedule", json=sched).json()
    assert saved["has_ssh"] and saved["next_run_at"] and "s3cret" not in json.dumps(saved)

    queued, alerted = [], []
    monkeypatch.setattr(run_injector_job, "delay", queued.append)
    monkeypatch.setattr(notifier, "notify_for_injector_run", lambda _db, run: alerted.append(run.id))
    row = db.get(InjectorJob, uuid.UUID(job["id"]))
    row.last_run_at = datetime.utcnow() - timedelta(days=2)
    db.commit()
    assert SCH.dispatch(db) == queued and len(queued) == 1
    ssh.fail.add("cp-01")
    run = SCH.execute(db, uuid.UUID(queued[0]))
    assert run.status == "failed" and run.trigger == "schedule" and alerted == [run.id]
    assert SCH.execute(db, run.id) is None
    assert db.query(InjectorRun).filter(InjectorRun.cluster_id == cluster.id).count() == 1


def test_schedule_rejects_session_placeholder_and_viewer_gets_no_output(db, cluster, client_for, ssh):
    from app.services.ssh_session import SENTINEL

    admin = client_for("admin")
    job = _job(admin, cluster, risk="low", target_mode="pick", target_nodes=["cp-01"])
    url = f"/api/v1/injector/clusters/{cluster.id}"
    sched = {"cron": "0 2 * * *", "enabled": True, "ssh": {"username": "ops", "password": SENTINEL}}
    assert admin.put(f"{url}/jobs/{job['id']}/schedule", json=sched).status_code == 422
    run = _final(_run(client_for("operator"), cluster, job))
    assert client_for("operator").get(f"{url}/runs/{run['id']}").json()["results"]
    assert "results" not in client_for("viewer").get(f"{url}/runs/{run['id']}").json()


def test_abandoned_queue_is_closed_and_running_job_is_locked(db, cluster, client_for, ssh):
    from app.models.injector import InjectorRun

    admin = client_for("admin")
    job = _job(admin, cluster)
    stuck = InjectorRun(cluster_id=cluster.id, job_id=uuid.UUID(job["id"]), job_name="restart", status="queued", seq=1)
    db.add(stuck)
    db.commit()
    url = f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}"
    assert admin.delete(url).status_code == 409
    stuck.started_at = datetime.utcnow() - timedelta(hours=2)
    db.commit()
    assert _final(_run(client_for("operator"), cluster, job))["status"] == "done"
    db.refresh(stuck)
    assert stuck.status == "failed"


def test_one_run_per_cluster(db, cluster, client_for, ssh):
    from app.models.injector import InjectorRun

    job = _job(client_for("admin"), cluster)
    db.add(InjectorRun(cluster_id=cluster.id, job_name="other", status="running", seq=1,
                       heartbeat_at=datetime.utcnow()))
    db.commit()
    assert _run(client_for("operator"), cluster, job).status_code == 409


@pytest.fixture
def maintain(db, cluster):
    """``maintain("wk-01")`` — 그 노드(없으면 클러스터 전체)에 유지보수를 건다."""
    from app.models.maintenance_window import MaintenanceWindow
    from app.services import maintenance

    def start(target=None, **over):
        maintenance.create_window(db, cluster.id, scope="node" if target else "cluster", target=target, reason="메모리 교체",
                                  starts_at=None, ends_at=datetime.utcnow() + timedelta(hours=1), **over)
        db.commit()

    yield start
    db.rollback()
    db.query(MaintenanceWindow).filter(MaintenanceWindow.cluster_id == cluster.id).delete(synchronize_session=False)
    db.commit()


@pytest.mark.parametrize("over", [{}, {"target_mode": "pick", "target_nodes": ["cp-01", "wk-01", "wk-02"]}])
def test_nodes_under_maintenance_are_left_out_unless_included(db, cluster, client_for, ssh, maintain, over):
    job = _job(client_for("admin"), cluster, **over)
    maintain("wk-01")
    operator = client_for("operator")
    plan = operator.get(f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}/plan").json()
    assert plan["targets"] == ["cp-01", "wk-02"] and not plan["blocked"]
    assert [(x["name"], x["reason"]) for x in plan["excluded"]] == [("wk-01", "메모리 교체")]

    run = _final(_run(operator, cluster, job))
    assert run["status"] == "done" and run["target_count"] == 2
    assert [(r["target"], r["status"]) for r in run["results"] if r["phase"] == "target"] == [("wk-01", "skip")]
    assert [c[0] for c in ssh.calls] == ["cp-01", "wk-02"]

    assert _final(_run(operator, cluster, job, include_maintenance=["wk-01"]))["target_count"] == 3


def test_window_without_bulk_exclusion_keeps_the_node(db, cluster, client_for, ssh, maintain):
    job = _job(client_for("admin"), cluster)
    maintain("wk-01", exclude_bulk=False)
    assert _final(_run(client_for("operator"), cluster, job))["target_count"] == 3


def test_schedule_skips_quietly_when_every_target_is_under_maintenance(db, cluster, client_for, ssh, maintain, monkeypatch):
    from app.models.injector import InjectorRun
    from app.services import notifier
    from app.services.injector import schedule as SCH

    admin = client_for("admin")
    job = _job(admin, cluster, risk="low")
    sched = {"cron": "0 2 * * *", "enabled": True, "ssh": {"username": "ops", "password": "s3cret"}}
    assert admin.put(f"/api/v1/injector/clusters/{cluster.id}/jobs/{job['id']}/schedule", json=sched).status_code == 200
    maintain()
    alerted = []
    monkeypatch.setattr(notifier, "notify_for_injector_run", lambda _db, run: alerted.append(run.id))
    queued = InjectorRun(cluster_id=cluster.id, job_id=uuid.UUID(job["id"]), job_name="restart", status="queued",
                         trigger="schedule", seq=1)
    db.add(queued)
    db.commit()
    run = SCH.execute(db, queued.id)
    assert run.status == "cancelled" and "유지보수" in run.error
    assert ssh.calls == [] and alerted == []

    assert _final(_run(client_for("operator"), cluster, job))["status"] == "failed"
