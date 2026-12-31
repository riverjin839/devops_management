"""테스트 1번의 처음부터 끝까지 — 만들기(라우터), 실행(Celery), 중지, 끊긴 실행 정리(beat)."""
from __future__ import annotations

import copy
import gzip
import logging
import re
import time
import uuid
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild
from app.models.load_test import BenchCriterion, BenchLog, BenchRun
from app.services import run_control
from app.services.k8s_client_pool import get_api_client
from app.services.load_test import LoadTestError
from app.services.load_test import catalog as CAT
from app.services.load_test import criteria as CR
from app.services.load_test import kube as K
from app.services.load_test import parsers as P
from app.services.load_test import plan as PLAN
from app.services.load_test.settings import coerce_params, for_version, get_settings

_log = logging.getLogger(__name__)
ACTIVE = ("queued", "running", "cancelling")
LIVE = (*ACTIVE, "waiting")
QUEUE_TIMEOUT = timedelta(minutes=10)
STALE = timedelta(minutes=3)
MAX_LOG = 2_000_000
CLEAN_SECONDS = 600
_ANSI = re.compile(r"\x1b\[[0-9;]*m")


class Cancelled(Exception):
    pass


def live_run(db: Session, cluster_id: Any) -> Optional[BenchRun]:
    """지금 도는 테스트. 묶음이면 차례를 기다리는 것보다 도는 것이 먼저다."""
    return db.query(BenchRun).filter(BenchRun.cluster_id == cluster_id, BenchRun.status.in_(LIVE)).order_by(BenchRun.status == "waiting", BenchRun.seq).first()


def k8s_version(cluster: Cluster) -> str:
    try:
        return K.version(get_api_client(cluster))
    except Exception as e:  # noqa: BLE001
        raise LoadTestError(502, f"클러스터 버전을 읽을 수 없음 — {K.reason(e)}") from e


def prepare(db: Session, cluster: Cluster, kind: str, level: str, target: dict[str, Any], patch: dict[str, Any], k8s: str, run_id: str = "x" * 8) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """화면에서 고른 것 → (강도값, 단계). 미리보기와 실행이 함께 쓴다."""
    if kind not in CAT.KINDS or level not in CAT.LEVELS:
        raise LoadTestError(422, "실행할 수 없는 테스트입니다")
    cfg = for_version(get_settings(db), k8s)
    try:
        params = coerce_params(kind, cfg["levels"][kind][level], patch)
    except ValueError as e:
        raise LoadTestError(422, str(e)) from e
    facts: dict[str, Any] = {}
    try:
        if kind == "etcd_perf":
            facts["layout"] = K.etcd_layout(get_api_client(cluster)) if cfg["etcd_layout"] == "auto" else cfg["etcd_layout"]
        elif kind == "storage_check" and target.get("storage_class"):
            facts["snapshot_class"] = K.snapshot_class(get_api_client(cluster), target["storage_class"])
        elif kind == "cluster_load":
            free = K.free_pods(get_api_client(cluster))
            if params["pods"] > (most := max(free, 0) * cfg["load_max_percent"] // 100):
                raise LoadTestError(422, f"파드 {params['pods']}개를 띄울 자리가 없습니다 — 남은 자리 {free}개의 {cfg['load_max_percent']}%인 {most}개까지 됩니다")
    except LoadTestError:
        raise
    except Exception as e:  # noqa: BLE001
        raise LoadTestError(502, f"클러스터를 읽을 수 없음 — {K.reason(e)}") from e
    return params, PLAN.build(cfg, kind, params, target, ns=f"{cfg['namespace']}-{run_id[:8]}", label=(K.LABEL, run_id), **facts)


def suite_plan(db: Session, cluster: Cluster, level: str, storage_class: Optional[str], k8s: str) -> list[dict[str, Any]]:
    """「한 번에 테스트」 — 종류마다 대상을 알아서 고른다. 할 수 없는 테스트는 사유를 단다."""
    if level not in CAT.LEVELS:
        raise LoadTestError(422, "모르는 강도입니다")
    try:
        nodes = [n for n in K.nodes(get_api_client(cluster)) if n["ready"]]
    except Exception as e:  # noqa: BLE001
        raise LoadTestError(502, f"클러스터를 읽을 수 없음 — {K.reason(e)}") from e
    control = [n["name"] for n in nodes if n["control_plane"]]
    levels, out = get_settings(db)["levels"], []
    targets: dict[str, dict[str, Any]] = {
        "etcd_disk": {"nodes": control}, "etcd_perf": {"nodes": control[:1]}, "cluster_load": {},
        "network": {"nodes": [n["name"] for n in nodes][:levels["network"][level]["max_nodes"]]}}
    for kind, meta in CAT.KINDS.items():
        target = targets.get(kind, {"storage_class": storage_class})
        row = {"kind": kind, "title": meta["title"], "what": meta["what"], "tool": meta["tool"], "target": target, "seconds": 0, "impact": "", "error": None}
        try:
            params, steps = prepare(db, cluster, kind, level, target, {}, k8s)
            row |= {"seconds": PLAN.estimate_seconds(kind, params, len(steps)), "impact": PLAN.impact(kind, params, target)}
        except LoadTestError as e:
            row["error"] = e.message
        out.append(row)
    return out


def create(db: Session, cluster: Cluster, items: list[tuple[str, dict[str, Any], dict[str, Any]]], level: str, actor: str, *, suite: bool = False) -> list[BenchRun]:
    """``items`` = (종류, 대상, 바꾼 값). 묶음이면 첫 테스트만 대기열에 넣고 나머지는 차례를 기다린다."""
    from app.services.cluster_build import runs as BUILD

    CR.seed(db)                                              # 커밋하므로 잠그기 전에
    build = db.query(ClusterBuild).filter(ClusterBuild.cluster_id == cluster.id).with_for_update().first()
    if build is None or build.preparing:
        raise LoadTestError(409, "설치를 마친 구축 클러스터만 테스트할 수 있습니다")
    if cur := live_run(db, cluster.id):
        raise LoadTestError(409, f"테스트 #{cur.seq} 이 실행 중입니다")
    if (work := BUILD.open_run(db, cluster.id)) and work.status in BUILD.ACTIVE:
        raise LoadTestError(409, f"구축 작업 #{work.seq} 이 실행 중입니다")
    suite_id = uuid.uuid4() if suite else None
    k8s = k8s_version(cluster)
    runs: list[BenchRun] = []
    for kind, target, patch in items:
        run_id = uuid.uuid4()
        params, steps = prepare(db, cluster, kind, level, target, patch, k8s, str(run_id))
        rows = CR.for_version(db.query(BenchCriterion).filter(BenchCriterion.kind == kind, BenchCriterion.enabled.is_(True)).all(), k8s)
        runs.append(BenchRun(id=run_id, cluster_id=cluster.id, cluster_name=cluster.name, suite_id=suite_id, seq=run_control.next_seq(db, BenchRun, cluster.id), kind=kind, level=level, k8s_version=k8s,
                             target=target, params=params, steps=[{**s, "no": i, "status": "wait", "seconds": 0, "error": None} for i, s in enumerate(steps, 1)],
                             criteria=[CR.out(c) for c in rows], requested_by=actor, status="waiting" if runs else "queued", queued_at=None if runs else datetime.utcnow()))
        db.add(runs[-1])
        db.flush()
    db.commit()
    return runs


def stop(db: Session, run: BenchRun) -> None:
    """도는 테스트를 멈춘다. 묶음이면 남은 테스트도 하지 않는다."""
    db.refresh(run, with_for_update=True)
    if run.status not in LIVE:
        raise LoadTestError(409, "이미 끝난 테스트입니다")
    rest = db.query(BenchRun).filter(BenchRun.suite_id == run.suite_id, BenchRun.status == "waiting").with_for_update().all() if run.suite_id else []
    if run.status == "waiting" and (cur := live_run(db, run.cluster_id)):
        run = cur
    for r in rest:
        r.status, r.finished_at = "cancelled", datetime.utcnow()
    if run.status in ACTIVE:
        run.status = "cancelling"
    db.commit()


def next_in_suite(db: Session, suite_id: Any) -> Optional[str]:
    """묶음의 다음 테스트를 대기열 상태로 바꾸고 id 를 돌려준다. 앞 테스트가 실패해도 다음으로 간다."""
    rows = db.query(BenchRun).filter(BenchRun.suite_id == suite_id, BenchRun.status.in_(LIVE)).order_by(BenchRun.seq).with_for_update().all()
    if not rows or any(r.status in ACTIVE for r in rows):
        db.rollback()
        return None
    rows[0].status, rows[0].queued_at = "queued", datetime.utcnow()
    db.commit()
    return str(rows[0].id)


class _Runner:
    def __init__(self, db: Session, run: BenchRun, client: Any, cfg: dict[str, Any]) -> None:
        self.db, self.run, self.client, self.cfg, self.ns = db, run, client, cfg, cfg["namespace"]
        self.id = str(run.id)
        self.results: list[dict[str, Any]] = []
        self.extra: dict[str, Any] = {}                      # 도구 출력 밖에서 잰 값
        self.steps: list[dict[str, Any]] = copy.deepcopy(run.steps)
        self._beat = 0.0

    def beat(self) -> None:
        now = time.monotonic()
        if now - self._beat >= 10:
            self._beat, self.run.heartbeat_at = now, datetime.utcnow()
            self.db.commit()

    def tick(self) -> None:
        self.beat()
        self.db.refresh(self.run, attribute_names=["status"])
        if self.run.status == "cancelling":
            raise Cancelled

    def mark(self, step: dict[str, Any], **values: Any) -> None:
        step.update(values)
        self.run.steps = copy.deepcopy(self.steps)
        self.db.commit()

    def save_log(self, no: int, text: str) -> None:
        if len(text) > MAX_LOG:
            text = f"… 앞부분 생략\n{text[-MAX_LOG:]}"
        self.db.merge(BenchLog(run_id=self.run.id, step_no=no, content=gzip.compress(text.encode())))

    def wait(self, name: str, *until: str, tick: Any = None) -> Any:
        end = time.monotonic() + self.cfg["step_timeout_min"] * 60
        return K.wait(self.client, self.ns, name, until, end, tick or self.tick, self.cfg["start_timeout_min"] * 60)

    def create_pod(self, name: str, image: str, command: list[str], **kw: Any) -> None:
        K.k8s.CoreV1Api(self.client).create_namespaced_pod(self.ns, K.pod(self.cfg, name, self.id, image, command, **kw))

    def run_pod(self, name: str, image: str, command: list[str], **kw: Any) -> tuple[str, bool]:
        self.create_pod(name, image, command, **kw)
        p = self.wait(name, "Succeeded", "Failed")
        text = K.log(self.client, self.ns, name)
        K.delete_pod(self.client, self.ns, name)
        return text, p.status.phase == "Succeeded"

    def execute(self, step: dict[str, Any]) -> tuple[list[str], str, bool]:
        """단계 1개 → (실제 명령, 출력, 성공)."""
        kind, name, cmd = self.run.kind, f"bench-{self.id[:8]}-{step['no']}", step["command"]
        if kind == "storage":
            return cmd, *self.run_pod(name, self.cfg["fio_image"], cmd, pvc=f"bench-{self.id[:8]}")
        if kind == "etcd_disk":
            return cmd, *self.run_pod(name, self.cfg["fio_image"], cmd, node=step["node"], host_dir=self.cfg["etcd_disk_dir"])
        if kind == "etcd_perf":
            return cmd, *self.run_pod(name, self.cfg["etcd_image"], cmd, node=step["node"], certs=step["cert_dir"], host_network=True)
        if kind == "storage_check":
            return cmd, *self.run_pod(name, self.cfg["kubestr_image"], cmd, account="bench")
        if kind == "cluster_load":
            return self.load(cmd, name)
        return self.network(step, name)

    def api_histogram(self) -> tuple[str, P.Histogram]:
        try:
            return P.api_latency(K.metrics(self.client))
        except Exception as e:  # noqa: BLE001 — /metrics 권한이 없어도 파드 시작 시간은 잴 수 있다
            _log.warning("API 서버 지표를 읽을 수 없음: %s", K.reason(e))
            return "", {}

    def load(self, cmd: list[str], name: str) -> tuple[list[str], str, bool]:
        server, before = self.api_histogram()
        text, ok = self.run_pod(name, self.cfg["burner_image"], cmd, account="bench", config_dir=PLAN.CONFIG_DIR)
        made, ready = K.load_pods(self.client, self.id)
        if not made:
            return cmd, text, False
        self.extra = {"failed_pods": self.run.params["pods"] - ready}
        for _ in range(4):                                   # API 서버가 여러 대면 같은 서버의 앞뒤 값을 견줘야 한다
            now, after = self.api_histogram()
            if server and now == server:
                self.extra |= {k: P.p99(before[k], after[k]) for k in after}
                break
        return cmd, text, True

    def network(self, step: dict[str, Any], name: str) -> tuple[list[str], str, bool]:
        server, core = f"{name}-s", K.k8s.CoreV1Api(self.client)
        self.create_pod(server, self.cfg["iperf_image"], ["iperf3", "-s", "-p", str(PLAN.PORT)], node=step["server"], extra_labels={"pep.io/bench-server": server})
        ip = self.wait(server, "Running").status.pod_ip
        if step["via"] == "service":
            port = {"port": PLAN.PORT, "targetPort": PLAN.PORT}
            ip = core.create_namespaced_service(self.ns, {"metadata": {"name": server, "labels": {K.LABEL: self.id}},
                                                          "spec": {"selector": {"pep.io/bench-server": server}, "ports": [port]}}).spec.cluster_ip
        cmd = [ip if c == "{server}" else c for c in step["command"]]
        for attempt in range(1, 5):
            text, ok = self.run_pod(f"{name}-c{attempt}", self.cfg["iperf_image"], cmd, node=step["node"])
            # 서버 파드가 Running 이어도 iperf3 가 아직 듣지 않거나 Service 규칙이 퍼지지 않았을 수 있다
            if ok or not any(w in text for w in ("refused", "unable to connect")):
                break
            time.sleep(3)
        K.delete_pod(self.client, self.ns, server)
        return cmd, text, ok

    def collect(self, step: dict[str, Any], text: str) -> str:
        """출력에서 지표를 읽고, 화면에 보일 로그(JSON 덩이를 뺀 글)를 돌려준다."""
        kind = self.run.kind
        text = _ANSI.sub("", re.sub(r"[^\n]*\r(?!\n)", "", text))  # etcdctl 진행 막대 — 줄마다 마지막 모습만
        doc, rest = (None, text) if kind in CAT.TEXT_OUTPUT else P.split_json(text)
        if kind == "etcd_perf":
            values = P.etcd_perf(text)
        elif kind == "cluster_load":
            if not self.extra:
                raise ValueError("부하 파드를 하나도 만들지 못했습니다")
            values = P.kube_burner(text) | self.extra
        elif kind == "storage_check":
            values = {"provisioner": lambda t: P.kubestr_provisioner(t, step["target"]), "pvc": P.kubestr_fio, "snapshot": P.kubestr_snapshot}[step["key"]](text)
            if step["key"] == "provisioner" and all(s["key"] != "snapshot" for s in self.steps):
                values["snapshot_ok"] = 0                    # 이 스토리지의 VolumeSnapshotClass 가 없다
        elif doc is None:
            raise ValueError("도구 출력에 결과(JSON)가 없습니다")
        else:
            values = P.fio_storage(doc, step["key"]) if kind == "storage" else P.fio_fdatasync(doc) if kind == "etcd_disk" else P.iperf(doc)
        names = CAT.METRICS[kind]
        rows = [{"metric": k, "label": names[k][0], "unit": names[k][1], "target": step["target"], "value": v} for k, v in values.items()]
        for c in self.run.criteria:
            if c["extract"] and (not c["step"] or c["step"] == step["key"]):
                rows.append({"metric": c["metric"], "label": c["label"], "unit": c["unit"], "target": step["target"], "value": P.custom(c["extract"], doc, text)})
        self.results += rows
        self.run.results, _ = CR.judge([{**r, "previous": None} for r in self.results], self.run.criteria)
        return P.iperf_text(doc) if kind == "network" else rest

    def go(self) -> None:
        if self.run.kind in CAT.OWN_NAMESPACE:
            self.ns = f"{self.cfg['namespace']}-{self.id[:8]}"
            K.own_namespace(self.client, self.cfg, self.ns, self.id, self.run.kind, self.steps[0].get("files") or {})
        else:
            K.ensure_namespace(self.client, self.ns)
        if self.run.kind == "storage":
            K.k8s.CoreV1Api(self.client).create_namespaced_persistent_volume_claim(self.ns, {
                "metadata": {"name": f"bench-{self.id[:8]}", "labels": {K.LABEL: self.id}},
                "spec": {"accessModes": ["ReadWriteOnce"], "storageClassName": self.run.target["storage_class"], "resources": {"requests": {"storage": f"{self.run.params['pvc_gb']}Gi"}}}})
        for step in self.steps:
            self.tick()
            self.mark(step, status="running")
            at = time.monotonic()
            took = lambda: round(time.monotonic() - at)  # noqa: E731, B023
            try:
                cmd, text, ok = self.execute(step)
                shown = f"$ {PLAN.shown(step, cmd)}\n"
                try:
                    body = self.collect(step, text)
                except (ValueError, KeyError, IndexError, TypeError) as e:
                    self.save_log(step["no"], shown + text)
                    last = " / ".join([ln for ln in text.splitlines() if ln.strip()][-2:])[:300]
                    raise LoadTestError(502, f"결과를 읽을 수 없음 — {last if not ok and last else e}") from e
                self.save_log(step["no"], shown + body)
                self.mark(step, status="done", seconds=took())
            except Cancelled:
                self.mark(step, status="stopped", seconds=took())
                raise
            except Exception as e:  # noqa: BLE001 — 한 단계의 사유를 남기고 테스트를 멈춘다
                self.mark(step, status="failed", seconds=took(), error=(e.message if isinstance(e, LoadTestError) else K.reason(e)))
                raise

    def purge_etcd_keys(self) -> None:
        """중지·실패하면 check perf 가 키를 남길 수 있다 — 남으면 다음 테스트가 시작되지 않는다."""
        step = self.steps[0]
        K.delete_pod(self.client, self.ns, f"bench-{self.id[:8]}-{step['no']}")
        opts = [o for o in step["command"][1:] if o.startswith("--") and not o.startswith(("--load", "--prefix"))]
        self.create_pod(name := f"bench-{self.id[:8]}-purge", self.cfg["etcd_image"], ["etcdctl", *opts, "del", PLAN.ETCD_PREFIX, "--prefix"],
                        node=step["node"], certs=step["cert_dir"], host_network=True)
        self.wait(name, "Succeeded", tick=self.beat)


def _previous(db: Session, run: BenchRun) -> Optional[BenchRun]:
    return db.query(BenchRun).filter(BenchRun.cluster_id == run.cluster_id, BenchRun.kind == run.kind, BenchRun.status == "done", BenchRun.level == run.level, BenchRun.seq < run.seq) \
        .order_by(BenchRun.seq.desc()).first()


def finish(db: Session, run: BenchRun, status: str, error: Optional[str], results: list[dict[str, Any]], leftovers: list[str]) -> None:
    last = _previous(db, run)
    before = {(r["metric"], r["target"]): r["value"] for r in last.results} if last else {}
    run.previous_k8s_version = last.k8s_version if last else None
    run.results, verdict = CR.judge([{**r, "previous": before.get((r["metric"], r["target"]))} for r in results], run.criteria)
    run.verdict = verdict if status == "done" else None
    run.status, run.error, run.leftovers, run.finished_at = status, error, leftovers, datetime.utcnow()
    db.commit()


def _clean(client: Any, cfg: dict[str, Any], run: BenchRun, seconds: float, beat: Any) -> list[str]:
    if run.kind in CAT.OWN_NAMESPACE:
        return K.clean_own(client, str(run.id), seconds, beat)
    return K.clean(client, cfg["namespace"], str(run.id))


def execute(db: Session, run_id: Any) -> None:
    run = db.get(BenchRun, run_id, with_for_update=True)
    if run is None or run.status not in ("queued", "cancelling"):
        return
    if run.status == "cancelling":
        finish(db, run, "cancelled", None, [], [])
        return
    run.status, run.started_at, run.heartbeat_at = "running", datetime.utcnow(), datetime.utcnow()
    db.commit()
    status, error, runner, client = "done", None, None, None
    cfg = for_version(get_settings(db), run.k8s_version or "")
    try:
        client = get_api_client(db.get(Cluster, run.cluster_id))
        runner = _Runner(db, run, client, cfg)
        runner.go()
    except Cancelled:
        status = "cancelled"
    except Exception as e:  # noqa: BLE001 — 사유를 결과에 남긴다
        _log.warning("부하 테스트 실패 run=%s", run_id, exc_info=True)
        db.rollback()
        status, error = "failed", e.message if isinstance(e, LoadTestError) else K.reason(e)
    left: list[str] = []
    if client is not None:
        if status != "done" and run.kind == "etcd_perf" and runner is not None:
            try:
                runner.purge_etcd_keys()
            except Exception as e:  # noqa: BLE001
                left.append(f"etcd 키 {PLAN.ETCD_PREFIX} — {e.message if isinstance(e, LoadTestError) else K.reason(e)}")
        left += _clean(client, cfg, run, CLEAN_SECONDS, runner.beat if runner else lambda: None)
    finish(db, run, status, error, runner.results if runner else [], left)


def watch(db: Session) -> list[str]:
    """워커가 죽어 끊긴 테스트를 실패로 닫고 만든 자원을 지운다 → 이어서 돌릴 묶음의 다음 테스트."""
    now = datetime.utcnow()
    for run in db.query(BenchRun).filter(BenchRun.status.in_(ACTIVE)).with_for_update(skip_locked=True).all():
        seen = run.heartbeat_at
        if (seen and now - seen < STALE) or (not seen and now - (run.queued_at or run.created_at) < QUEUE_TIMEOUT):
            continue
        left = []
        if seen:
            try:
                left = _clean(get_api_client(db.get(Cluster, run.cluster_id)), get_settings(db), run, 0, lambda: None)
            except Exception as e:  # noqa: BLE001
                left = [f"테스트 자원 — {K.reason(e)}"]
        finish(db, run, "cancelled" if run.status == "cancelling" else "failed", "테스트를 돌리던 워커가 멈췄습니다" if seen else "Celery 워커가 테스트를 가져가지 않았습니다", [], left)
    suites = [s for (s,) in db.query(BenchRun.suite_id).filter(BenchRun.status == "waiting").distinct()]
    return [i for i in (next_in_suite(db, s) for s in suites) if i]


def read_log(db: Session, run: BenchRun, no: int) -> str:
    row = db.get(BenchLog, (run.id, no))
    return gzip.decompress(row.content).decode() if row else ""
