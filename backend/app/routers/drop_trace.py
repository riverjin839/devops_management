"""TCPDUMP ▸ 드롭 추적(D-327) — 실패한 호출을 다시 보내 버린 노드·계층을 찾는다.

실행은 요청 안에서 SSE 로 돈다(Celery 아님) — SSH 자격증명을 큐·DB 에 싣지 않으려고. 화면을 떠나도 끝까지 돌고,
멈추려면 ``/runs/{id}/cancel``. 클러스터당 동시 1회(409). 감사: `tcpdump.trace` · `tcpdump.trace_cancel` · `tcpdump.trace_settings`.
권한: 실행·중지 = operator + operate, 이력 = read(viewer 네트워크 숨김이 켜지면 주소·원본을 뺀다), 설정 저장 = admin.
"""
import asyncio
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin, require_operator
from app.database import SessionLocal, get_db
from app.models.cluster import Cluster
from app.models.drop_trace import DropTraceRun
from app.models.user import User
from app.routers.tcpdump import _test_spec, ssh_target_factory
from app.schemas.drop_trace import DropTraceRequest, DropTraceRunDetail, DropTraceRunSummary, DropTraceSettings
from app.services import audit_logger, run_control
from app.services import tcpdump_multi as TM
from app.services import tcpdump_probe as TP
from app.services.cluster_access import arequire_hosts_scope, require_cluster_access
from app.services.cluster_network_mask import should_mask
from app.services.command_mask import audit_command, audit_error, audit_hosts
from app.services.drop_trace import runner as DR
from app.services.drop_trace import settings as DS
from app.services.k8s_client_pool import get_api_client
from app.services.sse import Emit, log_evt, step_evt, stream_async_job

router = APIRouter(prefix="/tcpdump/trace", tags=["tcpdump"])

HISTORY_LIMIT = 100


def _summary(run: DropTraceRun, masked: bool) -> DropTraceRunSummary:
    out = DropTraceRunSummary.model_validate(run)
    return out.model_copy(update={"target": "", "client_ip": "", "error": None}) if masked else out


def _detail(run: DropTraceRun, masked: bool) -> DropTraceRunDetail:
    result = run.result or {}
    if masked:
        result = {"calls": [], "commands": [],
                  "nodes": [{**n, "host": "", "raw": {}, "errors": {}} for n in result.get("nodes", [])]}
    return DropTraceRunDetail(**_summary(run, masked).model_dump(), result=result)


def _run(db: Session, user: User, run_id: UUID, level: str) -> DropTraceRun:
    run = db.get(DropTraceRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="추적 기록이 없습니다.")
    require_cluster_access(db, user, run.cluster_id, level)
    return run


@router.get("/settings", response_model=DropTraceSettings)
def get_settings(cluster_id: UUID = Query(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require_cluster_access(db, user, cluster_id, "read")
    return DS.load(db, cluster_id)


@router.put("/settings", response_model=DropTraceSettings)
def put_settings(body: DropTraceSettings, request: Request, cluster_id: UUID = Query(...),
                 db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    require_cluster_access(db, actor, cluster_id, "operate")
    try:
        DS.save(db, cluster_id, body.model_dump())
    except TM.TcpdumpMultiError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    audit_logger.record(db, action="tcpdump.trace_settings", actor=actor, target_type="cluster", target_id=str(cluster_id),
                        details=body.model_dump(), request=request)
    return body


@router.get("/runs", response_model=list[DropTraceRunSummary])
def list_runs(cluster_id: UUID = Query(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require_cluster_access(db, user, cluster_id, "read")
    run_control.close_stale(db, DropTraceRun, cluster_id)
    db.commit()
    rows = (db.query(DropTraceRun).filter(DropTraceRun.cluster_id == cluster_id)
            .order_by(DropTraceRun.started_at.desc()).limit(HISTORY_LIMIT).all())
    masked = should_mask(db, user)
    return [_summary(r, masked) for r in rows]


@router.get("/runs/{run_id}", response_model=DropTraceRunDetail)
def get_run(run_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return _detail(_run(db, user, run_id, "read"), should_mask(db, user))


@router.post("/runs/{run_id}/cancel", response_model=DropTraceRunSummary)
def cancel_run(run_id: UUID, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_operator)):
    run = _run(db, actor, run_id, "operate")
    run_control.request_cancel(db, DropTraceRun, run)
    audit_logger.record(db, action="tcpdump.trace_cancel", actor=actor, target_type="cluster",
                        target_id=str(run.cluster_id), details={"run_id": str(run.id)}, request=request)
    return _summary(run, False)


def _set_pods(run_id: UUID, namespace: Optional[str]) -> None:
    with SessionLocal() as db:
        db.query(DropTraceRun).filter(DropTraceRun.id == run_id).update({"pod_namespace": namespace})
        db.commit()


@router.post("/stream")
async def trace_stream(payload: DropTraceRequest, request: Request, db: Session = Depends(get_db),
                       actor: User = Depends(require_operator)):
    """SSE — ``run``{id} · ``step`` · ``matrix``{result} · 마지막 ``result``(DropTraceRunDetail)."""
    if not payload.password and not payload.private_key:
        raise HTTPException(status_code=422, detail="password 또는 private_key 중 하나는 필수입니다.")
    require_cluster_access(db, actor, payload.cluster_id, "operate")
    if db.get(Cluster, payload.cluster_id) is None:
        raise HTTPException(status_code=404, detail="Cluster not found")
    cfg = DS.load(db, payload.cluster_id)
    test = _test_spec(payload.test)
    sports = list(dict.fromkeys(payload.sports))
    sender_host = payload.sender_host.strip()
    try:
        DS.validate(cfg)
        TM.validate_host(sender_host, "테스트 위치")
        for n in payload.nodes:
            TM.validate_host(n.host, n.name)
        TM.build_test_command(DR.fire_test(test, sports), sports)
        host, port = TP.guess_target(test)
        if port is None:
            raise TM.TcpdumpMultiError("명령에서 도착지 주소·포트를 찾지 못했습니다.")
        TM.validate_host(host, "도착지")
        if not TP.uses_sport(test):
            raise TM.TcpdumpMultiError("같은 호출을 다시 보내려면 명령의 출발 포트 자리에 {sport} 가 있어야 합니다.")
    except TM.TcpdumpMultiError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    run_control.lock(db, DropTraceRun, payload.cluster_id)
    run_control.close_stale(db, DropTraceRun, payload.cluster_id)
    if run_control.running(db, DropTraceRun, payload.cluster_id):
        db.commit()
        raise HTTPException(status_code=409, detail="이 클러스터에서 드롭 추적이 이미 실행 중입니다.")
    run = DropTraceRun(cluster_id=payload.cluster_id, target=f"{host}:{port}", settings=cfg, actor=actor.username)
    db.add(run)
    db.commit()
    run_id = run.id
    db.refresh(actor)  # commit 이 만료시킨 값을 채워 둔다 — 스트림이 시작되면 이 세션은 닫혀 있다

    async def job(sdb: Session, emit: Emit) -> DropTraceRunDetail:
        loop = asyncio.get_running_loop()
        row, cluster = sdb.get(DropTraceRun, run_id), sdb.get(Cluster, payload.cluster_id)
        hosts = [sender_host]
        out: dict[str, Any] | None = None
        trace: DR.Trace | None = None
        status, err = "failed", None

        def step(name: str, label: str, state: str) -> None:
            step_evt(emit, name, label, state)

        emit({"type": "run", "id": str(run_id)})
        try:
            with run_control.RunWatch(DropTraceRun, run_id) as watch:
                try:
                    api = get_api_client(cluster)
                    k8s_nodes = await loop.run_in_executor(None, TP.load_nodes, api)
                except Exception as e:  # noqa: BLE001
                    raise HTTPException(status_code=502, detail=f"노드 조회 실패: {str(e)[:200]}") from e
                try:
                    target = await loop.run_in_executor(None, TP.resolve_target, api, host, port, k8s_nodes)
                except Exception as e:  # noqa: BLE001 — 서비스를 못 풀면 도착지 포트만 본다
                    log_evt(emit, "warn", f"서비스 조회 실패 — 파드 포트 없이 진행: {str(e)[:200]}")
                    target = TP.Target(host=host, port=port)
                sender = next((n for n in k8s_nodes if sender_host in (n.ip, n.name)),
                              TP.Node(name=payload.test.sender.strip(), ip=sender_host))
                nodes = DR.pick([(n.name.strip(), n.host.strip(), n.iface) for n in payload.nodes], k8s_nodes, sender,
                                target, payload.max_nodes)
                hosts = sorted({n.host for n in nodes})
                scope = await arequire_hosts_scope(sdb, actor, hosts, also=[payload.cluster_id])
                trace = DR.Trace(
                    run_id=str(run_id), cluster=cluster, api=api, nodes=nodes,
                    total_nodes=sum(1 for n in k8s_nodes if n.ip != sender.ip), test=test, sports=sports, target=target,
                    cfg=cfg, target_for=ssh_target_factory(payload, scope), step=step,
                    push=lambda result: emit({"type": "matrix", "result": result, "client_ip": trace.client_ip}),
                    on_pods=lambda ns: _set_pods(run_id, ns), watch=watch, connect_timeout=payload.connect_timeout)
                out = await loop.run_in_executor(None, trace.run)
            status = "done"
        except run_control.RunCancelled:
            status = "cancelled"
        except HTTPException as e:
            err = str(e.detail)
            raise
        except TM.TcpdumpMultiError as e:
            err = str(e)
            raise HTTPException(status_code=422, detail=err) from e
        except Exception as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다
            err = audit_error(e)
            raise
        finally:
            sdb.refresh(row)
            row.status, row.error, row.finished_at = status, err, datetime.utcnow()
            if trace is not None:
                row.client_ip = trace.client_ip
                row.result = out["result"] if out else trace.snapshot()
            row.verdict = out["verdict"] if out else None
            sdb.commit()
            audit_logger.record(
                sdb, action="tcpdump.trace", actor=actor, status="failure" if status == "failed" else "success",
                target_type="cluster", target_id=str(payload.cluster_id), request=request,
                details={"run_id": str(run_id), "status": status, "sender": sender_host, "hosts": audit_hosts(hosts),
                         "target": f"{host}:{port}", "kernel_source": cfg["kernel_source"],
                         "test_command": audit_command(TM.build_test_command(DR.fire_test(test, sports), sports)),
                         "verdict": (out or {}).get("verdict", {}).get("text"), "error": audit_command(err, 200) or None})
        return _detail(row, False)

    return stream_async_job(job, name="drop-trace")
