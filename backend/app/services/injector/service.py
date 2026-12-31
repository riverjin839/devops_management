"""실행 — 대상 확인 → 사전 점검 → 실행 → 사후 확인.

사전·사후 점검은 인스펙터 항목을 대상 노드에만 돌리고 결과는 이 실행에만 남긴다(인스펙터의 최신 결과는 바꾸지 않는다).
"""
from __future__ import annotations

import logging
import time
from concurrent.futures import as_completed
from datetime import datetime, timedelta
from types import SimpleNamespace
from typing import Any, Callable, Iterable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.injector import InjectorJob, InjectorRun
from app.services import command_trace, maintenance, run_control
from app.services.injector import executors as EX
from app.services.injector import nodes as N
from app.services.injector.catalog import ansible_tasks, render
from app.services.injector.settings import EXECUTOR_LABEL, NODE_EXECUTORS, allowed_namespaces, get_settings
from app.services.inspector import catalog as ICAT
from app.services.inspector import executors as IEX
from app.services.inspector import service as isvc
from app.services.inspector.settings import get_settings as inspector_settings

_log = logging.getLogger(__name__)

Emit = Callable[[dict], None]
_CHECK_STATUS = {"pass": "pass", "na": "pass", "warn": "warn", "fail": "fail", "error": "fail", "pending": "fail"}


class InjectorError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class AllInMaintenance(InjectorError):
    pass


def command_preview(job: Any) -> str:
    spec = job.spec or {}
    if job.executor == "k8s_api":
        return f"kubectl -n {spec.get('namespace')} rollout restart {spec.get('kind')}/{spec.get('name')}"
    return render(spec.get("tasks" if job.executor == "ansible" else "command") or "", job.params or [])


def plan(db: Session, cluster: Cluster, job: InjectorJob, include: Iterable[str] = ()) -> dict[str, Any]:
    """대상과 막는 사유 — 실행 확인창과 실행이 같은 계산을 쓴다.

    유지보수 중인 노드는 ``excluded`` 로 빼고, ``include`` 에 적은 노드만 다시 넣는다.
    """
    cfg = get_settings(db)[job.executor]
    blocked: list[str] = []
    targets: list[dict[str, Any]] = []
    missing: list[str] = []
    if not job.enabled:
        blocked.append("꺼진 작업입니다.")
    if not cfg["enabled"]:
        blocked.append(f"EXECUTOR 「{EXECUTOR_LABEL[job.executor]}」가 꺼져 있습니다.")
    try:
        if job.executor in NODE_EXECUTORS:
            targets, missing = N.select(job, N.list_nodes(cluster))
        elif job.executor == "pod_exec":
            namespace = job.spec["namespace"]
            if namespace not in allowed_namespaces(cfg):
                blocked.append(f"허용하지 않은 네임스페이스: {namespace}")
            else:
                targets = [{"name": p} for p in EX.list_pods(cluster, namespace, job.spec["selector"])]
        else:
            targets = [{"name": f"{job.spec['kind']}/{job.spec['name']}"}]
    except Exception as e:  # noqa: BLE001 — 조회 실패는 실행을 막는 사유
        blocked.append(str(getattr(e, "reason", None) or e)[:300])
    if missing:
        blocked.append(f"클러스터에 없는 노드: {', '.join(missing[:10])}" + (f" 외 {len(missing) - 10:,}대" if len(missing) > 10 else ""))
    if not targets and not blocked:
        blocked.append("대상이 없습니다.")
    windows = maintenance.bulk_exclusions(db, cluster.id, {t["name"] for t in targets} - set(include)) \
        if job.executor in NODE_EXECUTORS else {}
    excluded = [{"name": t["name"], "reason": windows[t["name"]].reason, "ends_at": windows[t["name"]].ends_at}
                for t in targets if t["name"] in windows]
    targets = [t for t in targets if t["name"] not in windows]
    return {"targets": targets, "excluded": excluded, "missing": missing, "blocked": blocked, "command": command_preview(job)}


MAX_WAIT = timedelta(hours=1)


def close_abandoned(db: Session, cluster_id: Any) -> None:
    """죽은 실행과, 작업자가 없어 시작하지 못한 대기 실행을 닫는다. commit 은 호출자."""
    run_control.close_stale(db, InjectorRun, cluster_id)
    db.query(InjectorRun).filter(InjectorRun.cluster_id == cluster_id, InjectorRun.status == "queued",
                                 InjectorRun.started_at < datetime.utcnow() - MAX_WAIT) \
        .update({"status": "failed", "error": "1시간 안에 시작하지 못함 — 작업자를 확인하세요", "finished_at": datetime.utcnow()},
                synchronize_session="fetch")


def create_run(db: Session, cluster: Cluster, job: InjectorJob, requested_by: str, *, trigger: str = "manual",
               status: str = "running") -> InjectorRun:
    """실행 기록 — 클러스터마다 한 번에 하나. commit 한다."""
    run_control.lock(db, InjectorRun, cluster.id)
    close_abandoned(db, cluster.id)
    busy = db.query(InjectorRun).filter(InjectorRun.cluster_id == cluster.id,
                                        InjectorRun.status.in_(("queued", "running"))).first()
    if busy:
        db.rollback()
        raise InjectorError(409, f"이 클러스터에서 #{busy.seq} {busy.job_name} 이(가) 실행 중입니다.")
    run = InjectorRun(cluster_id=cluster.id, job_id=job.id, job_name=job.name, trigger=trigger, status=status,
                      requested_by=requested_by, seq=run_control.next_seq(db, InjectorRun, cluster.id))
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


class _Recorder:
    def __init__(self, db: Session, run: InjectorRun, emit: Emit) -> None:
        self.db, self.run, self.emit = db, run, emit
        self.rows: list[dict[str, Any]] = []

    def add(self, target: str, phase: str, label: str, status: str, value: str, ms: int = 0) -> None:
        row = {"target": target, "phase": phase, "label": label, "status": status, "value": value[:500], "ms": ms}
        self.rows.append(row)
        self.emit({"type": "item", **row})
        self.run.results = list(self.rows)
        self.db.commit()


def _checks(rec: _Recorder, ctx: IEX.RunCtx, cluster: Cluster, keys: list[str], node_names: list[str], phase: str) -> bool:
    """인스펙터 항목을 돌린다 — 하나라도 실패·수집 실패면 False."""
    if not keys:
        return True
    items = {it.key: it for it in ICAT.cluster_view(rec.db, cluster.id).items}
    ok = True
    for key in keys:
        ctx.check_cancel()
        it = items.get(key)
        if it is None:
            rec.add("-", phase, key, "fail", "인스펙터 항목이 없습니다.")
            ok = False
            continue
        if it.target == "node" and node_names:
            it = SimpleNamespace(**{**vars(it), "node_glob": ",".join(node_names)})
        t0 = time.monotonic()
        try:
            res = isvc.judge_item(it, IEX.RUNNERS[it.executor](ctx, [it]).get(it.key))
        except run_control.RunCancelled:
            raise
        except Exception as e:  # noqa: BLE001
            res = {"status": "error", "value": str(e)[:300]}
        ms = int((time.monotonic() - t0) * 1000)
        status = _CHECK_STATUS.get(res["status"], "fail")
        bad = [n for n in res.get("nodes") or [] if n.get("status") in ("fail", "error")]
        for n in bad:
            rec.add(n["name"], phase, it.title, "fail", str(n.get("value") or ""), ms)
        if not bad:
            rec.add("-", phase, it.title, status, str(res.get("value") or ""), ms)
        ok = ok and status != "fail"
    return ok


def _run_targets(rec: _Recorder, ctx: IEX.RunCtx, cluster: Cluster, job: InjectorJob, targets: list[dict[str, Any]],
                 creds: Any, watch: run_control.RunWatch) -> bool:
    cfg = get_settings(rec.db)[job.executor]
    # 워커 스레드는 DB 세션을 만지지 않는다 — 작업 정의는 값 복사본으로 넘긴다.
    snap = SimpleNamespace(name=job.name, spec=dict(job.spec), params=list(job.params or []), timeout=job.timeout,
                           executor=job.executor)
    parallel = max(1, job.parallel) if job.executor != "ansible" else 1
    failed = False

    def one(target: dict[str, Any]) -> tuple[str, bool, str, int]:
        t0 = time.monotonic()
        try:
            if snap.executor == "bash":
                ok, value = EX.run_bash(snap, target, creds, cfg, watch)
            elif snap.executor == "ansible":
                ok, value = EX.run_ansible(snap, target, creds, cfg, ctx)
            elif snap.executor == "pod_exec":
                ok, value = EX.run_pod_exec(snap, cluster_ref, target["name"], watch)
            else:
                ok, value = EX.run_k8s_api(snap, cluster_ref, watch)
        except run_control.RunCancelled:
            raise
        except Exception as e:  # noqa: BLE001 — 대상 하나의 오류는 그 대상의 실패
            ok, value = False, str(getattr(e, "reason", None) or e)[:300]
        return target["name"], ok, value, int((time.monotonic() - t0) * 1000)

    cluster_ref = SimpleNamespace(id=cluster.id, name=cluster.name, kubeconfig_path=cluster.kubeconfig_path,
                                  kubeconfig_content=cluster.kubeconfig_content, api_endpoint=cluster.api_endpoint)
    label = EXECUTOR_LABEL[job.executor]
    with command_trace.ContextThreadPoolExecutor(max_workers=parallel) as pool:
        for i in range(0, len(targets), parallel):
            batch = targets[i:i + parallel]
            if failed and job.stop_on_fail:
                for t in targets[i:]:
                    rec.add(t["name"], "run", label, "skip", "앞 대상이 실패해 실행하지 않음")
                break
            watch.check()
            for fut in as_completed([pool.submit(one, t) for t in batch]):
                name, ok, value, ms = fut.result()
                watch.check()  # 중지로 끊긴 접속을 실패로 남기지 않는다
                rec.add(name, "run", label, "pass" if ok else "fail", value, ms)
                failed = failed or not ok
    return not failed


def execute(db: Session, run_id: Any, creds: Any, emit: Emit, include: Iterable[str] = ()) -> InjectorRun:
    """실행 본문 — 어떤 실패도 실행 행에 남긴다. ``include`` = 유지보수 중이어도 실행할 노드."""
    run = db.get(InjectorRun, run_id)
    emit({"type": "run", "id": str(run.id), "seq": run.seq})

    def step(name: str, status: str) -> None:
        emit({"type": "step", "name": name, "status": status})

    try:
        cluster = db.get(Cluster, run.cluster_id)
        job = db.get(InjectorJob, run.job_id) if run.job_id else None
        if job is None:
            raise InjectorError(404, "작업이 삭제되었습니다.")
        with run_control.RunWatch(InjectorRun, run_id) as watch:
            rec = _Recorder(db, run, emit)
            step("target", "running")
            p = plan(db, cluster, job, include)
            if job.executor in NODE_EXECUTORS and creds is None:
                p["blocked"].append("SSH 접속 정보가 없습니다.")
            if job.executor == "ansible" and ansible_tasks(job.spec.get("tasks") or "")[1]:
                p["blocked"].append("작업 YAML 오류")
            if p["blocked"]:
                raise InjectorError(422, " / ".join(p["blocked"]))
            for x in p["excluded"]:
                rec.add(x["name"], "target", "유지보수", "skip", f"유지보수 중이라 제외 — {x['reason']}")
            if not p["targets"]:
                raise AllInMaintenance(409, "대상이 모두 유지보수 중이라 실행하지 않음")
            run.targets = [t["name"] for t in p["targets"]]
            db.commit()
            step("target", "done")
            ctx = IEX.RunCtx(db, cluster, inspector_settings(db), lambda *_a: None, creds, watch)
            nodes = run.targets if job.executor in NODE_EXECUTORS else []
            step("pre", "running")
            if not _checks(rec, ctx, cluster, job.pre_checks or [], nodes, "pre"):
                step("pre", "failed")
                run.status, run.error = "failed", "사전 점검 실패 — 실행하지 않음"
            else:
                step("pre", "done")
                step("run", "running")
                ran = _run_targets(rec, ctx, cluster, job, p["targets"], creds, watch)
                step("run", "done" if ran else "failed")
                checked = True
                if ran:
                    step("post", "running")
                    checked = _checks(rec, ctx, cluster, job.post_checks or [], nodes, "post")
                    step("post", "done" if checked else "failed")
                run.status = "done" if ran and checked else "failed"
                if not ran:
                    bad = sum(1 for r in rec.rows if r["phase"] == "run" and r["status"] == "fail")
                    run.error = f"대상 {bad:,}개 실패"
                elif not checked:
                    run.error = "사후 확인 실패"
    except run_control.RunCancelled:
        run.status, run.error = "cancelled", "중지됨"
    except Exception as e:  # noqa: BLE001
        db.rollback()
        run = db.get(InjectorRun, run_id)
        # 정기 실행이 유지보수로 건너뛴 것은 실패 알림을 보낼 일이 아니다.
        run.status = "cancelled" if isinstance(e, AllInMaintenance) and run.trigger == "schedule" else "failed"
        run.error = (e.message if isinstance(e, InjectorError) else f"실행 오류: {e}")[:1000]
        _log.warning("injector run %s: %s", run_id, run.error)
    run.finished_at = datetime.utcnow()
    db.commit()
    return run
