"""K8S 부하 테스트 — 출력 읽기(실제 도구 출력), 권한, 합격 기준 관리, 실행·중지·끊긴 실행 정리(가짜 K8S)."""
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
from app.models.load_test import BenchAnalysis, BenchCriterion, BenchRun
from app.services.load_test import ai as AI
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


KUBESTR_FIO = """PVC created kubestr-fio-pvc-l5fj5
FIO test results:

JobName: read_iops
  blocksize=4K filesize=2G iodepth=64 rw=randread
read:
  IOPS=7968.748047 BW(KiB/s)=31891
JobName: write_iops
  blocksize=4K filesize=2G iodepth=64 rw=randwrite
write:
  IOPS=4169.076172 BW(KiB/s)=16693
"""
KUBESTR_LIST = """Available Storage Provisioners:

  rancher.io/local-path:
    Unknown driver type.

    Storage Classes:
      * local-path
"""
BURNER = """time="2026-12-29 12:35:20" level=info msg="pep-bench: ContainersReady 99th: 1900 ms max: 2000 ms avg: 1800 ms"
time="2026-12-29 12:35:20" level=info msg="pep-bench: Ready 99th: 2000 ms max: 2100 ms avg: 1900 ms"
"""


def test_kubestr_tells_failed_storage_from_failed_tool():
    assert P.kubestr_provisioner(KUBESTR_LIST, "local-path") == {"provisioner_found": 1}
    assert P.kubestr_provisioner(KUBESTR_LIST, "local") == {"provisioner_found": 0}
    assert P.kubestr_fio(KUBESTR_FIO) == {"pvc_ok": 1, "kubestr_read_iops": 7969, "kubestr_write_iops": 4169}
    assert P.kubestr_fio("PVC created x\nFIO test results:\n  pod not ready: timeout  -  Error\n")["pvc_ok"] == 0
    with pytest.raises(ValueError, match="forbidden"):
        P.kubestr_fio('Error: persistentvolumeclaims is forbidden: User "x" cannot create\n')
    assert P.kubestr_snapshot("CSI application successfully snapshotted and restored.  -  OK") == {"snapshot_ok": 1}


def _api_metrics(server: str, fast: int, slow: int) -> str:
    line = 'apiserver_request_sli_duration_seconds_bucket{resource="pods",scope="%s",subresource="%s",verb="%s",le="%s"} %s'
    rows = [line % ("resource", "", "POST", "0.1", fast), line % ("resource", "", "POST", "1", fast + slow), line % ("resource", "", "POST", "+Inf", fast + slow),
            line % ("resource", "exec", "POST", "+Inf", 999), line % ("cluster", "", "WATCH", "+Inf", 999)]
    return "\n".join([*rows, f"process_start_time_seconds {server}"])


def test_api_latency_uses_only_requests_during_the_run():
    server, before = P.api_latency(_api_metrics("1.7e+09", 1000, 500))
    _, after = P.api_latency(_api_metrics("1.7e+09", 1098, 502))
    assert server == "1.7e+09"
    assert P.p99(before["api_mutating_p99_s"], after["api_mutating_p99_s"]) == 0.55          # 100건 중 99번째 = 0.1~1초 구간의 절반
    assert P.p99(before["api_get_p99_s"], after["api_get_p99_s"]) is None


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
        self.log, self.on_wait, self.free, self.ready, self.snapshot, self.version = [], None, 1000, 30, None, "v1.34.3"
        self.outputs = {"fio": _fio(), "etcdctl": ETCD_PASS, "/bin/kube-burner": BURNER, "/kubestr": KUBESTR_LIST, "/kubestr fio": KUBESTR_FIO,
                        "/kubestr csicheck": "CSI application successfully snapshotted and restored."}
        self.nodes = [{"name": n, "control_plane": n == "m1", "ready": n != "w9"} for n in ("m1", "w1", "w9")]
        self.api = iter([_api_metrics("1", 100, 0), _api_metrics("2", 5, 0), _api_metrics("1", 200, 0)])

    def install(self, mp) -> None:
        core = NS(list_namespaced_pod=lambda *_a, **_k: NS(items=[]), create_namespaced_pod=self._create, create_namespace=lambda _b: None, create_namespaced_persistent_volume_claim=lambda _ns, b: self.log.append(("pvc", b)))
        mp.setattr(R, "get_api_client", lambda _c: NS())
        mp.setattr(R.K.k8s, "CoreV1Api", lambda _c=None: core)
        mp.setattr(R.K, "wait", self._wait)
        mp.setattr(R.K, "log", self._output)
        mp.setattr(R.K, "version", lambda _c: self.version)
        mp.setattr(R.K, "nodes", lambda _c: self.nodes)
        mp.setattr(R.K, "free_pods", lambda _c: self.free)
        mp.setattr(R.K, "snapshot_class", lambda _c, _sc: self.snapshot)
        mp.setattr(R.K, "metrics", lambda _c: next(self.api))
        mp.setattr(R.K, "load_pods", lambda _c, _id: (self.ready and 30, self.ready))
        mp.setattr(R.K, "own_namespace", lambda _c, _cfg, ns, _id, kind, files: self.log.append(("own", ns, kind, sorted(files))))
        mp.setattr(R.K, "clean_own", lambda _c, run, _s, _b: self.log.append(("clean_own", run)) or [])
        mp.setattr(R.K, "delete_pod", lambda _c, _ns, name: self.log.append(("delete", name)))
        mp.setattr(R.K, "clean", lambda _c, _ns, run: self.log.append(("clean", run)) or [])

    def _output(self, _c, _ns, name):
        cmd = self.pods[name]["spec"]["containers"][0]["command"]
        return self.outputs.get(" ".join(cmd[:2]), self.outputs.get(cmd[0]))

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
    monkeypatch.setattr(celery.run_load_test_analysis, "delay", lambda _id: None)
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
        ids = [i for row in db.query(BenchRun.id, BenchRun.suite_id).filter(BenchRun.cluster_id == cid) for i in row if i]
        db.query(BenchAnalysis).filter(BenchAnalysis.subject_id.in_(ids)).delete()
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
    # 다음 테스트는 바로 앞 값과 비교한다
    again = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    assert {r["metric"]: r["previous"] for r in _execute(site, again["id"])["results"]}["randread_iops"] == 1000


def _load(site, **kw):
    return {"kind": "cluster_load", "level": "light", "confirm": site.name, **kw}


def test_cluster_load_measures_pods_and_api(site):
    run = site.call("POST", f"{site.path}/runs", _load(site), 202)
    assert "jobIterations: 30" in run["steps"][0]["command"] and run["id"][:8] in run["steps"][0]["command"]
    got = _execute(site, run["id"])
    rows = {r["metric"]: r for r in got["results"]}
    assert (rows["pod_ready_p99_s"]["value"], rows["failed_pods"]["value"], got["verdict"]) == (2, 0, "pass")
    assert rows["api_mutating_p99_s"]["value"] == 0.099 and rows["api_get_p99_s"]["value"] is None      # 다른 API 서버(2)의 값과는 견주지 않는다
    assert site.fake.log[0] == ("own", f"pep-bench-{run['id'][:8]}", "cluster_load", ["config.yml", "pod.yml"]) and site.fake.log[-1] == ("clean_own", run["id"])
    assert next(iter(site.fake.pods.values()))["spec"]["serviceAccountName"] == "bench"


def test_cluster_load_counts_pods_that_never_got_ready(site):
    site.fake.ready = 20
    got = _execute(site, site.call("POST", f"{site.path}/runs", _load(site), 202)["id"])
    assert got["verdict"] == "fail" and next(r for r in got["results"] if r["metric"] == "failed_pods")["value"] == 10
    site.fake.ready, site.fake.outputs["/bin/kube-burner"] = 0, "namespaces is forbidden\n"
    got = _execute(site, site.call("POST", f"{site.path}/runs", _load(site), 202)["id"])
    assert got["status"] == "failed" and "forbidden" in got["error"]


def test_cluster_load_stays_within_free_pods(site):
    site.fake.free = 30
    assert "24개까지" in site.call("POST", f"{site.path}/runs", _load(site), 422)["detail"]
    site.call("POST", f"{site.path}/runs", _load(site, params=[{"key": "pods", "value": "24"}]), 202)


@pytest.mark.parametrize("snapshot,steps,value", [(None, 2, 0), ("ceph-snap", 3, 1)])
def test_kubestr_checks_snapshot_only_with_a_class(site, snapshot, steps, value):
    site.fake.snapshot = snapshot
    got = _execute(site, site.call("POST", f"{site.path}/runs", _storage(site, kind="storage_check", storage_class="local-path"), 202)["id"])
    assert len(got["steps"]) == steps and got["verdict"] == "pass"
    assert {r["metric"]: r["value"] for r in got["results"]} == {"provisioner_found": 1, "pvc_ok": 1, "kubestr_read_iops": 7969, "kubestr_write_iops": 4169, "snapshot_ok": value}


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
    for bad in ({"extract": "no group"}, {"extract": "("}, {"op": "<"}, {"metric": "slowest_s"}, {"extract": None}, {"source_url": "javascript:alert(1)"}):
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


# ── 한 번에 테스트 ─────────────────────────────────────────────────────────────

def _start_suite(site, kinds, **kw):
    return site.call("POST", f"{site.path}/suites", {"kinds": kinds, "storage_class": "ceph", "confirm": site.name, **kw}, 202)


def _next(suite_id: str):
    with SessionLocal() as db:
        return R.next_in_suite(db, suite_id)


def test_suite_picks_targets_and_explains_what_it_cannot_run(site):
    site.fake.nodes, site.fake.free = site.fake.nodes[:1], 0
    items = {i["kind"]: i for i in site.call("POST", f"{site.path}/suites/preview", {"storage_class": "ceph"})["items"]}
    assert set(items) == set(CAT.KINDS) and items["etcd_disk"]["target"] == "m1" and items["storage"]["target"] == "ceph"
    assert "2대 이상" in items["network"]["error"] and "자리가 없습니다" in items["cluster_load"]["error"] and items["etcd_disk"]["error"] is None
    assert "2대 이상" in site.call("POST", f"{site.path}/suites", {"kinds": ["network"], "confirm": site.name}, 422)["detail"]


def test_suite_runs_one_by_one_and_goes_on_after_a_failure(site):
    suite = _start_suite(site, ["storage", "etcd_disk", "storage_check"])
    # 순서는 고른 순서가 아니라 정해진 순서다
    assert [(r["kind"], r["status"]) for r in suite["runs"]] == [("etcd_disk", "queued"), ("storage", "waiting"), ("storage_check", "waiting")]
    assert _next(suite["id"]) is None                                          # 앞 테스트가 아직 도는 중
    site.call("POST", f"{site.path}/runs", _storage(site), 409)
    good, site.fake.outputs["fio"] = site.fake.outputs["fio"], "fio: failed\n"
    assert _execute(site, suite["runs"][0]["id"])["status"] == "failed"
    site.fake.outputs["fio"] = good
    for run in suite["runs"][1:]:
        assert _next(suite["id"]) == run["id"]
        assert _execute(site, run["id"])["status"] == "done"
    assert _next(suite["id"]) is None
    assert site.call("GET", f"{site.path}/suites/{suite['id']}")["live_run_id"] is None and (last := site.call("GET", site.path)["last_suite"])["id"] == suite["id"]
    assert (last["total"], last["done"], last["bad"], last["live"]) == (3, 3, 2, False)     # 실패한 etcd 디스크 + ceph 를 못 찾은 스토리지 진단


def test_stopping_a_suite_cancels_the_rest_and_watch_resumes_lost_ones(site):
    suite = _start_suite(site, ["etcd_disk", "storage", "network"])
    with SessionLocal() as db:                                                 # 앞 테스트의 워커가 죽었다
        row = db.get(BenchRun, suite["runs"][0]["id"])
        row.status, row.heartbeat_at = "running", datetime.utcnow() - timedelta(hours=1)
        db.commit()
        assert R.watch(db) == [suite["runs"][1]["id"]]
    site.call("POST", f"{site.path}/runs/{suite['runs'][2]['id']}/stop")        # 기다리는 것을 멈춰도 도는 것까지 멈춘다
    assert [r["status"] for r in site.call("GET", f"{site.path}/suites/{suite['id']}")["runs"]] == ["failed", "cancelling", "cancelled"]


# ── AI 분석 · 보고서 ─────────────────────────────────────────────────────────

def _llm(monkeypatch, text: str = "", status: str = "ok", error=None) -> list[str]:
    from app.services.llm import llm_service

    seen: list[str] = []

    async def chat(purpose, prompt, **_kw):
        assert purpose == "load_test_report"
        seen.append(prompt)
        return NS(status=status, text=text, error=error, model="m1")
    monkeypatch.setattr(llm_service, "chat_for_purpose", chat)
    return seen


def _analyze(site, path: str, subject_id: str) -> dict:
    import asyncio

    site.call("POST", f"{site.path}/{path}/{subject_id}/analysis", status=202)
    site.call("POST", f"{site.path}/{path}/{subject_id}/analysis", status=409)   # 분석 중
    with SessionLocal() as db:
        asyncio.run(AI.analyze(db, subject_id))
    return site.call("GET", f"{site.path}/{path}/{subject_id}")["analysis"]


def test_analysis_cites_real_rows_and_never_changes_the_verdict(site, monkeypatch):
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    site.call("POST", f"{site.path}/runs/{run['id']}/analysis", status=409)      # 끝나기 전
    before = _execute(site, run["id"])
    seen = _llm(monkeypatch, "```json\n" + json.dumps({"summary": "읽기가 느립니다", "verdict": "pass", "actions": ["OSD 확인", ""],
                                                        "findings": [{"title": "읽기", "detail": "d", "evidence": ["R1", "r3", "R999"]}, {"title": "원인", "detail": "e", "evidence": []}, "x"]}) + "\n```")
    a = _analyze(site, "runs", run["id"])
    assert a["status"] == "ok" and a["actions"] == ["OSD 확인"] and [len(f["evidence"]) for f in a["findings"]] == [2, 0]
    assert a["findings"][0]["evidence"][0]["value"] == before["results"][0]["value"]
    assert "R1 | 스토리지 · ceph | 랜덤 읽기 4k IOPS | 값 1000" in seen[0] and "수집 데이터 시작" in seen[0]
    assert site.call("GET", f"{site.path}/runs/{run['id']}")["verdict"] == before["verdict"]


@pytest.mark.parametrize("text,status,error,want", [("그냥 글", "ok", None, "형식"), ("", "offline", "connection refused", "connection refused")])
def test_analysis_failure_keeps_the_reason(site, monkeypatch, text, status, error, want):
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    _execute(site, run["id"])
    _llm(monkeypatch, text, status, error)
    a = _analyze(site, "runs", run["id"])
    assert a["status"] == "error" and want in a["error"]


def test_analysis_never_stays_pending(site):
    run = site.call("POST", f"{site.path}/runs", _storage(site), 202)
    _execute(site, run["id"])
    site.call("POST", f"{site.path}/runs/{run['id']}/analysis", status=202)
    with SessionLocal() as db:
        db.get(BenchAnalysis, run["id"]).created_at = datetime.utcnow() - timedelta(hours=1)
        db.commit()
    assert site.call("GET", f"{site.path}/runs/{run['id']}")["analysis"]["status"] == "error"
    site.call("POST", f"{site.path}/runs/{run['id']}/analysis", status=202)       # 다시 할 수 있다


def test_report_covers_the_suite_and_escapes(site, monkeypatch):
    site.fake.outputs["fio"] = _fio() + "<script>alert(1)</script>\n"
    items = site.call("GET", "/criteria")["items"]
    c = next(i for i in items if i["metric"] == "randread_iops")
    site.call("PUT", f"/criteria/{c['id']}", {**c, "value": 5000})
    site.call("POST", "/criteria", {"kind": "storage", "metric": "x_ns", "label": "=1+1", "op": "<=", "step": "randread", "extract": "jobs/0/read/iops"}, 201)
    suite = _start_suite(site, ["etcd_disk", "storage"])
    base = f"/api/v1/load-test{site.path}/suites/{suite['id']}/export"
    client = TestClient(app)
    assert client.get(base).status_code == 409
    _execute(site, suite["runs"][0]["id"])
    _execute(site, _next(suite["id"]))
    _llm(monkeypatch, json.dumps({"summary": "요약 <b>", "findings": [], "actions": []}))
    _analyze(site, "suites", suite["id"])
    html = client.get(base).text
    assert "미달·실패 1개" in html and "etcd 디스크 #1" in html and "5,000 이상" in html and "요약 &lt;b&gt;" in html
    assert "<script>" not in html and "&lt;script&gt;" in html and "http" not in html.split("</style>")[0]
    csv_text = client.get(base, params={"format": "csv"}).text
    assert csv_text.startswith("\ufeff클러스터") and "'=1+1" in csv_text and "랜덤 읽기 4k IOPS,1000,,이상,5000.0,,미달" in csv_text


# ── K8S 버전 ─────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("k8s,etcd,pause", [("v1.29.4", "3.5.21", "3.9"), ("v1.33.2+k3s1", "3.5.24", "3.10"), ("v1.34.0", "3.6.5", "3.10.1"), ("v1.40.1", "3.6.8", "3.10.2")])
def test_tool_images_follow_the_cluster_version(k8s, etcd, pause):
    cfg = ST.for_version(ST.DEFAULTS, k8s)
    assert cfg["etcd_image"].endswith(f":v{etcd}") and cfg["load_pod_image"].endswith(f":{pause}")
    assert ST.for_version({**ST.DEFAULTS, "etcd_image": "reg.local/etcd:1"}, k8s)["etcd_image"] == "reg.local/etcd:1"


def test_untouched_old_image_setting_becomes_versioned(site):
    with SessionLocal() as db:
        db.add(AppSetting(key=ST.SETTINGS_KEY, value={"etcd_image": "gcr.io/etcd-development/etcd:v3.5.21", "load_pod_image": "reg.local/pause:3.9"}))
        db.commit()
        cfg = ST.get_settings(db)
    assert cfg["etcd_image"].endswith("v{etcd}") and cfg["load_pod_image"] == "reg.local/pause:3.9"


def test_versioned_criterion_replaces_the_general_one(site):
    base = next(c for c in site.call("GET", "/criteria")["items"] if c["metric"] == "pod_ready_p99_s")
    site.call("POST", "/criteria", {**base, "label": "1.34 부터", "value": 1, "k8s_min": "1.34"}, 201)
    site.call("POST", "/criteria", {**base, "k8s_min": "1.35", "k8s_max": "1.34"}, 422)
    site.call("POST", "/criteria", {**base, "k8s_min": "v1.34"}, 422)
    limits = []
    for version in ("v1.33.9", "v1.34.0"):
        site.fake.version = version
        run = _execute(site, site.call("POST", f"{site.path}/runs", _load(site), 202)["id"])
        limits.append((run["k8s_version"], next(r["limit"] for r in run["results"] if r["metric"] == "pod_ready_p99_s"), run["verdict"], run["previous_k8s_version"]))
        site.fake.api = iter([_api_metrics("1", 100, 0), _api_metrics("1", 200, 0)])
    assert limits == [("v1.33.9", 5, "pass", None), ("v1.34.0", 1, "fail", "v1.33.9")]


def test_overview_lists_installed_clusters_only(site):
    mine = lambda: next((i for i in site.call("GET", "/overview")["items"] if i["cluster_id"] == str(site.cid)), None)  # noqa: E731
    assert {t["kind"]: t["last"] for t in mine()["tests"]} == dict.fromkeys(CAT.KINDS)
    _execute(site, site.call("POST", f"{site.path}/runs", _storage(site), 202)["id"])
    assert next(t["last"]["status"] for t in mine()["tests"] if t["kind"] == "storage") == "done" and mine()["can_run"] is True
    site.edit(cluster={"operation_level": None})
    assert mine()["can_run"] is False
    site.edit(build={"preparing": True})
    assert mine() is None
