"""K8S 부하 시험 — 출력 읽기(실제 도구 출력), 권한, 합격 기준 관리, 실행·중지·끊긴 실행 정리(가짜 K8S)."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from app.auth.deps import get_current_user
from app.database import Base, SessionLocal, engine
from app.main import app
from app.models.app_setting import AppSetting
from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild
from app.models.load_test import BenchCriterion, BenchRun
from app.services.load_test import catalog as CAT
from app.services.load_test import criteria as CR
from app.services.load_test import kube as K
from app.services.load_test import parsers as P
from app.services.load_test import plan as PLAN
from app.services.load_test import runner as R
from app.services.load_test import settings as ST

ETCD_PASS = "PASS: Throughput is 151 writes/s\nPASS: Slowest request took 0.025439s\nPASS: Stddev is 0.000679s\nPASS\n"
ETCD_FAIL = "FAIL: Throughput too low: 42 writes/s\nSlowest request took too long: 0.812345s\nStddev too high: 0.140000s\nFAIL\n"


def _fio(iops: float = 1000, p99_ns: int = 2_000_000) -> str:
    side = {"iops": iops, "bw_bytes": int(iops * 4096), "clat_ns": {"percentile": {"99.000000": p99_ns, "99.900000": p99_ns * 2}}}
    doc = {"jobs": [{"read": side, "write": side, "sync": {"lat_ns": {"mean": 1e5, "percentile": {"99.000000": p99_ns}}}}]}
    return f"randread: (g=0): rw=randread\nfio-3.13\n{json.dumps(doc)}\n\n  read: IOPS={iops}\n"


# ── 출력 읽기 ────────────────────────────────────────────────────────────────

def test_fio_json_is_split_from_readable_text():
    doc, rest = P.split_json(_fio())
    assert "{" not in rest and "read: IOPS=1000" in rest
    assert P.fio_storage(doc, "randread") == {"randread_iops": 1000, "randread_mbps": 4.1, "randread_p99_ms": 2.0}
    assert P.fio_fdatasync(doc) == {"fdatasync_p99_ms": 2.0, "fdatasync_iops": 1000}


def test_etcdctl_pass_and_fail_lines():
    assert P.etcd_perf(ETCD_PASS) == {"writes_per_s": 151, "slowest_s": 0.025439, "stddev_s": 0.000679, "tool_pass": 1}
    assert P.etcd_perf(ETCD_FAIL) == {"writes_per_s": 42, "slowest_s": 0.812345, "stddev_s": 0.14, "tool_pass": 0}
    with pytest.raises(ValueError):
        P.etcd_perf("Error: context deadline exceeded\n")


def test_custom_values_from_json_path_and_regex():
    doc, _ = P.split_json(_fio())
    assert P.custom("jobs/0/read/clat_ns/percentile/99.900000", doc, "") == 4_000_000
    assert P.custom("jobs/9/x", doc, "") is None
    assert P.custom(r"Stddev is ([\d.]+)s", None, ETCD_PASS) == 0.000679


def test_judge_uses_every_criterion_and_skips_empty():
    rows = [{"metric": "a", "value": 60}, {"metric": "b", "value": 1}, {"metric": "c", "value": None}]
    crit = [{"metric": "a", "op": ">=", "value": 50}, {"metric": "a", "op": ">=", "value": 500}, {"metric": "b", "op": ">=", "value": None}, {"metric": "c", "op": "==", "value": 1}]
    out, verdict = CR.judge(rows, crit)
    assert [r["verdict"] for r in out] == ["fail", None, None] and out[0]["limit"] == 500 and verdict == "fail"
    assert CR.judge(rows[1:2], crit)[1] == "none"


def test_templates_point_at_known_metrics_for_every_tool():
    assert {t["kind"] for t in CAT.TEMPLATES} == set(CAT.KINDS)
    assert all(t["metric"] in CAT.METRICS[t["kind"]] for t in CAT.TEMPLATES)
    assert len({t["template_key"] for t in CAT.TEMPLATES}) == len(CAT.TEMPLATES)


def test_params_are_checked():
    base = CAT.LEVEL_DEFAULTS["storage"]["light"]
    assert ST.coerce_params("storage", base, {"runtime_s": "5"})["runtime_s"] == 5
    for bad in ({"runtime_s": "x"}, {"runtime_s": "0"}, {"size_gb": "2"}, {"nope": "1"}):
        with pytest.raises(ValueError):
            ST.coerce_params("storage", base, bad)
    with pytest.raises(ValueError):
        ST.coerce_params("etcd_perf", {"load": "s"}, {"load": "s; rm -rf /"})


# ── API · 실행 ───────────────────────────────────────────────────────────────

class FakeK8s:
    """파드가 바로 끝나는 가짜 클러스터 — 명령에 맞는 출력을 준다."""

    def __init__(self) -> None:
        self.pods: dict[str, dict] = {}
        self.log, self.outputs, self.on_wait = [], {"fio": _fio(), "etcdctl": ETCD_PASS}, None

    def install(self, mp) -> None:
        core = NS(list_namespaced_pod=lambda *_a, **_k: NS(items=[]), create_namespaced_pod=self._create, create_namespace=lambda _b: None, create_namespaced_persistent_volume_claim=lambda _ns, b: self.log.append(("pvc", b)))
        mp.setattr(R, "get_api_client", lambda _c: NS())
        mp.setattr(R.K.k8s, "CoreV1Api", lambda _c=None: core)
        mp.setattr(R.K, "wait", self._wait)
        mp.setattr(R.K, "log", lambda _c, _ns, name: self.outputs[self.pods[name]["spec"]["containers"][0]["command"][0]])
        mp.setattr(R.K, "delete_pod", lambda _c, _ns, name: self.log.append(("delete", name)))
        mp.setattr(R.K, "clean", lambda _c, _ns, run: self.log.append(("clean", run)) or [])

    def _create(self, _ns, body):
        self.pods[body["metadata"]["name"]] = body
        self.log.append(("pod", body["metadata"]["name"]))

    def _wait(self, _c, _ns, _name, _until, _end, tick, _start):
        if self.on_wait:
            self.on_wait()
        tick()
        return NS(status=NS(phase="Succeeded", pod_ip="10.0.0.9"))


@pytest.fixture
def site(monkeypatch):
    Base.metadata.create_all(engine)
    fake = FakeK8s()
    fake.install(monkeypatch)
    import app.celery_app as celery
    monkeypatch.setattr(celery.run_load_test, "delay", lambda _id: None)
    monkeypatch.setattr("app.routers.load_test.audit_logger.record", lambda *_a, **_k: None)
    user = NS(id=uuid.uuid4(), username="kim", role="operator", is_active=True)
    app.dependency_overrides[get_current_user] = lambda: user
    with SessionLocal() as db:
        c = Cluster(name=f"lt-{uuid.uuid4().hex[:8]}", api_endpoint="https://10.0.0.1:6443", operation_level="dev")
        db.add(c)
        db.commit()
        db.add(ClusterBuild(cluster_id=c.id, branch="b", inventory_path="i", kubespray_version="v2.28.0", preparing=False))
        db.commit()
        cid, name = c.id, c.name
    client = TestClient(app)

    def call(method, path, body=None, status=200):
        r = client.request(method, f"/api/v1/load-test{path}", json=body)
        assert r.status_code == status, r.text
        return r.json() if r.content else None

    def edit(**values):
        with SessionLocal() as db:
            for target, patch in values.items():
                row = db.get(Cluster if target == "cluster" else ClusterBuild, cid)
                for k, v in patch.items():
                    setattr(row, k, v)
            db.commit()

    yield NS(call=call, cid=cid, name=name, user=user, fake=fake, edit=edit, path=f"/clusters/{cid}")
    app.dependency_overrides.pop(get_current_user, None)
    with SessionLocal() as db:
        db.query(BenchRun).filter(BenchRun.cluster_id == cid).delete()
        db.query(BenchCriterion).delete()
        db.query(AppSetting).filter(AppSetting.key.in_([CR.SEEDED_KEY, ST.SETTINGS_KEY])).delete()
        db.delete(db.get(ClusterBuild, cid))
        db.commit()
        db.delete(db.get(Cluster, cid))
        db.commit()


def _storage(site, **kw):
    return {"kind": "storage", "level": "light", "storage_class": "ceph", "confirm": site.name, **kw}


def _execute(site, run_id: str) -> dict:
    with SessionLocal() as db:
        R.execute(db, run_id)
    return site.call("GET", f"{site.path}/runs/{run_id}")


def test_storage_run_reports_judges_and_cleans(site):
    cid = next(c["id"] for c in site.call("GET", "/criteria")["items"] if c["metric"] == "randread_iops")
    site.call("PUT", f"/criteria/{cid}", {"kind": "storage", "metric": "randread_iops", "label": "랜덤 읽기", "op": ">=", "value": 5000})
    site.call("POST", "/criteria", {"kind": "storage", "metric": "p999_ns", "label": "p99.9", "op": "<=", "value": 9e6, "step": "randread",
                                    "extract": "jobs/0/read/clat_ns/percentile/99.900000"}, 201)
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    site.call("POST", f"{site.path}/runs", _storage(site), 409)              # 한 클러스터에 하나
    got = _execute(site, run["id"])
    assert (got["status"], got["verdict"]) == ("done", "fail") and [s["status"] for s in got["steps"]] == ["done"] * 4
    rows = {r["metric"]: r for r in got["results"]}
    assert rows["randread_iops"]["verdict"] == "fail" and rows["p999_ns"]["verdict"] == "pass" and rows["seqread_mbps"]["verdict"] is None
    text = site.call("GET", f"{site.path}/runs/{run['id']}/log?step=1")["text"]
    assert text.startswith("$ fio --name=randread") and "read: IOPS" in text and '"jobs"' not in text
    assert site.fake.log[-1] == ("clean", run["id"])
    # 다음 시험은 바로 앞 값과 비교한다
    again = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    assert {r["metric"]: r["previous"] for r in _execute(site, again["id"])["results"]}["randread_iops"] == 1000


def test_production_and_unset_level_need_admin(site):
    for level in ("production", None):
        site.edit(cluster={"operation_level": level})
        assert site.call("GET", site.path)["can_run"] is False
        site.call("POST", f"{site.path}/runs", _storage(site), 403)
    site.user.role = "admin"
    assert site.call("GET", site.path)["can_run"] is True
    site.call("POST", f"{site.path}/runs", _storage(site, confirm="other"), 422)
    site.call("POST", f"{site.path}/runs", _storage(site), 202)
    site.user.role = "viewer"
    site.call("POST", f"{site.path}/runs", _storage(site), 403)


def test_only_installed_build_clusters(site):
    site.edit(build={"preparing": True})
    site.call("GET", site.path, status=404)


def test_stop_ends_pod_before_removing_etcd_keys(site):
    run = site.call("POST", f"{site.path}/runs", {"kind": "etcd_perf", "level": "light", "nodes": ["m1"], "confirm": site.name}, 202)
    first = []

    def stop_once():
        if not first:
            first.append(1)
            site.call("POST", f"{site.path}/runs/{run['id']}/stop")
    site.fake.on_wait = stop_once
    got = _execute(site, run["id"])
    assert got["status"] == "cancelled" and got["steps"][0]["status"] == "stopped" and got["verdict"] is None
    name = f"bench-{run['id'][:8]}"
    log = site.fake.log
    assert log.index(("delete", f"{name}-1")) < log.index(("pod", f"{name}-purge")) < log.index(("clean", run["id"]))
    assert site.fake.pods[f"{name}-purge"]["spec"]["containers"][0]["command"][-3:] == ["del", PLAN.ETCD_PREFIX, "--prefix"]


def test_unreadable_output_keeps_log_and_reason(site):
    site.fake.outputs["fio"] = "fio: pid=0, err=22/file:filesetup.c: Invalid argument\n"
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    got = _execute(site, run["id"])
    assert got["status"] == "failed" and "결과를 읽을 수 없음" in got["error"] and got["steps"][1]["status"] == "wait"
    assert "Invalid argument" in site.call("GET", f"{site.path}/runs/{run['id']}/log?step=1")["text"]


def test_watchdog_closes_dead_runs(site):
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    with SessionLocal() as db:
        R.watch(db)
        row = db.get(BenchRun, run["id"])
        assert row.status == "queued"
        row.status, row.heartbeat_at = "running", datetime.utcnow() - timedelta(hours=1)
        db.commit()
        R.watch(db)
        db.refresh(row)
        assert row.status == "failed" and "워커" in row.error
    assert ("clean", run["id"]) in site.fake.log


def test_criteria_templates_delete_restore_and_validation(site):
    items = site.call("GET", "/criteria")["items"]
    assert len(items) == len(CAT.TEMPLATES)
    site.call("DELETE", f"/criteria/{items[0]['id']}", status=204)
    assert len(site.call("GET", "/criteria")["items"]) == len(items) - 1      # 지운 것은 저절로 돌아오지 않는다
    assert site.call("POST", "/criteria/restore")["added"] == 1
    ok = {"kind": "etcd_perf", "metric": "x", "label": "x", "op": "<=", "extract": r"x ([\d.]+)"}
    site.call("POST", "/criteria", ok, 201)
    for bad in ({"extract": "no group"}, {"extract": "("}, {"op": "<"}, {"metric": "slowest_s"}, {"extract": None}):
        site.call("POST", "/criteria", {**ok, **bad}, 422)


def test_network_plan_is_a_ring_and_limits_nodes(site):
    body = {"kind": "network", "level": "standard", "nodes": ["a", "b", "c"]}
    steps = site.call("POST", f"{site.path}/preview", body)["steps"]
    assert [s["title"] for s in steps] == ["a → b", "b → c", "c → a", "a → b · Service"]
    site.call("POST", f"{site.path}/preview", {**body, "level": "light", "nodes": list("abcd")}, 422)
    site.call("POST", f"{site.path}/preview", {**body, "nodes": ["a"]}, 422)


def test_settings_admin_only_and_safe_paths(site):
    cfg = site.call("GET", "/settings")
    site.call("PUT", "/settings", cfg, 403)
    site.user.role = "admin"
    cfg["levels"] = [{**v, "value": "7"} if (v["kind"], v["level"], v["key"]) == ("storage", "light", "runtime_s") else v for v in cfg["levels"]]
    saved = site.call("PUT", "/settings", cfg)
    assert next(v["value"] for v in saved["levels"] if (v["kind"], v["level"], v["key"]) == ("storage", "light", "runtime_s")) == "7"
    for bad in ({"etcd_disk_dir": "/etc"}, {"etcd_disk_dir": "/a/../etc"}, {"namespace": "kube-system"}, {"fio_image": ""}):
        site.call("PUT", "/settings", {**cfg, **bad}, 422)


def test_pod_is_locked_down():
    spec = K.pod({"image_pull_secret": ""}, "p", "r", "img", ["fio"], node="m1", certs="/etc/ssl/etcd/ssl", host_network=True)["spec"]
    assert spec["automountServiceAccountToken"] is False and spec["containers"][0]["volumeMounts"][0]["readOnly"] is True
    assert "privileged" not in spec["containers"][0]["securityContext"]
