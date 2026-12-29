"""원격 tcpdump — 노드에 SSH 로 붙어 1회 캡처·인터페이스 조회.

권한(D-169 ②, 정책 5·6): operator + **operate** — 화면이 보낸 ``cluster_id`` 와 host 가 실제로 속한 클러스터 전부.
어느 클러스터에도 속하지 않는 host 는 허용하고 감사 ``target_type=host``. 캡처(`tcpdump.capture`)·인터페이스
조회(`tcpdump.interfaces`)는 실행 후 결과로 감사(D-170).
다지점 캡처는 WebSocket `routers/tcpdump_session.py` 가 실행하고, 여기는 미리보기(`/multi/plan`)·대상 추천
(`/probe/stream`, 감사 `tcpdump.probe`)·프리셋 저장(`tcpdump.presets`)을 맡는다. 프리셋은 AppSetting `tcpdump.presets`(클러스터별, 자격증명 없음).
"""
import asyncio
from typing import Any, Callable
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_operator
from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.cluster import Cluster
from app.models.user import User
from app.schemas.tcpdump import (
    TcpdumpCaptureRequest,
    TcpdumpCaptureResponse,
    TcpdumpInterfacesRequest,
    TcpdumpInterfacesResponse,
    TcpdumpMultiRequest,
    TcpdumpOptionsIn,
    TcpdumpPlanResponse,
    TcpdumpPodItem,
    TcpdumpPodsRequest,
    TcpdumpPresetsBody,
    TcpdumpProbeRequest,
    TcpdumpSshAuth,
    TcpdumpTestIn,
)
from app.services import audit_logger
from app.services import tcpdump_multi as TM
from app.services import tcpdump_probe as TP
from app.services.cluster_access import HostScope, arequire_hosts_scope, require_cluster_access, require_hosts_scope
from app.services.command_mask import audit_command, audit_error, audit_hosts
from app.services.k8s_client_pool import K8sClientError, get_api_client
from app.services.sse import Emit, log_evt, step_evt, stream_async_job
from app.services.ssh_runner import SSHTarget
from app.services.tcpdump_runner import (
    capture as tcpdump_capture,
    list_remote_interfaces,
)

router = APIRouter(prefix="/tcpdump", tags=["tcpdump"])


def _readable_cluster(db: Session, user: User, cluster_id) -> Cluster:
    """본문 cluster_id → Cluster. 테넌트 read 판정(정책 6) 후 반환, 없으면 404."""
    cid = UUID(str(cluster_id))
    require_cluster_access(db, user, cid, "read")
    cluster = db.query(Cluster).filter(Cluster.id == cid).first()
    if not cluster:
        raise HTTPException(status_code=404, detail="Cluster not found")
    return cluster


def _ssh_scope(db: Session, user: User, host: str, cluster_id: UUID | None) -> tuple[str, str, str | None]:
    """tcpdump 대상 host 의 operate 판정 + (감사 target_type, target_id, 접속 고정 IP) 반환.

    격리 사용 중 해석 안 되는 host 는 403. 세 번째 값은 ``SSHTarget.connect_ip`` 로 넘긴다(DNS rebinding 차단).
    """
    scope = require_hosts_scope(db, user, [host], also=[cluster_id])
    if cluster_id is not None:
        return "cluster", str(cluster_id), scope.connect_ip(host)
    return "host", host, scope.connect_ip(host)


@router.post("", response_model=TcpdumpCaptureResponse)
def tcpdump_run(
    payload: TcpdumpCaptureRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """선택한 원격 호스트(노드)에 SSH 로 붙어 tcpdump 를 1회 수행.

    - 자격증명은 요청에만 존재, DB 저장 안 함 (bulk-exec 와 동일 패턴).
    - BPF 필터는 shlex.quote 로 감싸서 전달.
    - 화면이 보낸 ``cluster_id`` 와 host 소속 클러스터 전부의 operate 를 본다(D-169 ②).
    """
    if not payload.password and not payload.private_key:
        raise HTTPException(
            status_code=422,
            detail="password 또는 private_key 중 하나는 필수입니다.",
        )
    target_type, target_id, connect_ip = _ssh_scope(db, actor, payload.host, payload.cluster_id)

    target = SSHTarget(
        host=payload.host, port=payload.port, username=payload.username,
        password=payload.password, private_key=payload.private_key,
        connect_ip=connect_ip,
    )
    # 감사는 try/finally 로 정확히 1행 — 캡처 도중 예외도 failure(마스킹한 예외 요약)로 남긴다.
    result = None
    exc: BaseException | None = None
    try:
        result = tcpdump_capture(
            target,
            interface=payload.interface,
            bpf_filter=payload.bpf_filter,
            duration_sec=payload.duration_sec,
            packet_count=payload.packet_count,
            use_sudo=payload.use_sudo,
            connect_timeout=payload.connect_timeout,
        )
    except BaseException as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다
        exc = e
        raise
    finally:
        if result is not None:
            details = {
                "host": payload.host,
                "interface": payload.interface,
                "command": audit_command(result.executed),
                "result": result.status,
                "exit_code": result.exit_code,
                "duration_ms": result.duration_ms,
                "packets": len(result.packets),
                "error": audit_command(result.error, 200) or None,
            }
        else:
            details = {
                "host": payload.host,
                "interface": payload.interface,
                "command": None,
                "result": "exception",
                "exit_code": None,
                "duration_ms": None,
                "packets": 0,
                "error": audit_error(exc) or "실행이 끝나기 전에 중단됨",
            }
        audit_logger.record(
            db, action="tcpdump.capture", actor=actor,
            status="success" if result is not None and result.status == "ok" else "failure",
            target_type=target_type, target_id=target_id,
            details=details,
            request=request,
        )
    return TcpdumpCaptureResponse(**result.to_dict())


@router.post("/interfaces", response_model=TcpdumpInterfacesResponse)
def tcpdump_interfaces(
    payload: TcpdumpInterfacesRequest,
    request: Request,
    cluster_id: UUID | None = Query(None, description="화면이 선택한 클러스터(선택) — 테넌트 판정에 함께 쓴다"),
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """원격 호스트의 네트워크 인터페이스 목록 조회 (`ip -o link show`)."""
    if not payload.password and not payload.private_key:
        raise HTTPException(
            status_code=422,
            detail="password 또는 private_key 중 하나는 필수입니다.",
        )
    target_type, target_id, connect_ip = _ssh_scope(db, actor, payload.host, cluster_id)
    target = SSHTarget(
        host=payload.host, port=payload.port, username=payload.username,
        password=payload.password, private_key=payload.private_key,
        connect_ip=connect_ip,
    )
    ifaces: list | None = None
    exc: BaseException | None = None
    try:
        ifaces = list_remote_interfaces(target, connect_timeout=payload.connect_timeout)
    except BaseException as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다(정확히 1행)
        exc = e
        raise
    finally:
        details = {"host": payload.host, "command": "ip -o link show", "count": len(ifaces or [])}
        if exc is not None:
            details["error"] = audit_error(exc)
        audit_logger.record(
            db, action="tcpdump.interfaces", actor=actor,
            # list_remote_interfaces 는 실패를 빈 목록으로 돌려준다 — 빈 목록 = 실패로 본다.
            status="success" if ifaces else "failure",
            target_type=target_type, target_id=target_id,
            details=details,
            request=request,
        )
    return TcpdumpInterfacesResponse(host=payload.host, interfaces=ifaces)


# ── TCPDUMP 다지점 캡처 ──────────────────────────────────────────────────────

PRESETS_KEY = "tcpdump.presets"


def _test_spec(t: TcpdumpTestIn) -> TM.TestSpec:
    return TM.TestSpec(method=t.method, sender=t.sender.strip(), target=t.target.strip(),
                       count=t.count, gap=t.gap, sport=t.sport)


def _options(o: TcpdumpOptionsIn) -> TM.Options:
    return TM.Options(proto=o.proto, extra_filter=o.extra_filter, duration=o.duration,
                      packets=o.packets, snaplen=o.snaplen)


def multi_inputs(payload: TcpdumpMultiRequest) -> tuple[list[TM.Point], TM.TestSpec, TM.Options]:
    points = [TM.Point(role=p.role, name=p.name.strip(), host=p.host.strip(), ip=p.ip.strip(), port=p.port,
                       iface=p.iface.strip() or "any", pod_ip=p.pod_ip.strip(), backend=p.backend)
              for p in payload.points]
    return points, _test_spec(payload.test), _options(payload.options)


def ssh_target_factory(auth: TcpdumpSshAuth, scope: HostScope) -> Callable[[str], SSHTarget]:
    """host → 판정한 IP 로 고정한 접속 정보(DNS rebinding 차단)."""
    def target_for(host: str) -> SSHTarget:
        return SSHTarget(host=host, port=auth.port, username=auth.username, password=auth.password,
                         private_key=auth.private_key, connect_ip=scope.connect_ip(host))
    return target_for


@router.post("/multi/plan", response_model=TcpdumpPlanResponse)
def tcpdump_multi_plan(payload: TcpdumpMultiRequest, _actor: User = Depends(require_operator)):
    """실행 전 명령 미리보기 — 노드에 접속하지 않는다."""
    try:
        return TM.plan(*multi_inputs(payload))
    except TM.TcpdumpMultiError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("/probe/stream")
async def tcpdump_probe_stream(
    payload: TcpdumpProbeRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """대상 노드 추천 — K8S 노드에서 짧게 캡처하면서 테스트 호출을 보낸다. SSE ``step`` + 마지막 ``result``."""
    if not payload.password and not payload.private_key:
        raise HTTPException(status_code=422, detail="password 또는 private_key 중 하나는 필수입니다.")
    require_cluster_access(db, actor, payload.cluster_id, "operate")
    test, opts = _test_spec(payload.test), _options(payload.options)
    sender_host = payload.sender_host.strip()
    try:
        TM.validate_host(sender_host, "테스트 위치")
        TM.build_test_command(test)
        host, port = TP.guess_target(test)
    except TM.TcpdumpMultiError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        def step(name: str, label: str, status_: str) -> None:
            step_evt(emit, name, label, status_)

        loop = asyncio.get_running_loop()
        result: dict[str, Any] | None = None
        err: str | None = None
        hosts: list[str] = [sender_host]
        try:
            step("nodes", "노드 확인", "running")
            cluster = sdb.query(Cluster).filter(Cluster.id == payload.cluster_id).first()
            if cluster is None:
                raise HTTPException(status_code=404, detail="Cluster not found")
            try:
                api_client = get_api_client(cluster)
                nodes = await loop.run_in_executor(None, TP.load_nodes, api_client)
            except Exception as e:  # noqa: BLE001
                step("nodes", "노드 확인 실패", "failed")
                raise HTTPException(status_code=502, detail=f"노드 조회 실패: {str(e)[:200]}") from e
            try:
                target = await loop.run_in_executor(None, TP.resolve_target, api_client, host, port, nodes)
            except Exception as e:  # noqa: BLE001 — 서비스를 못 풀어도 주소·포트만으로 찾는다
                log_evt(emit, "warn", f"서비스 조회 실패 — 백엔드 파드 추천 없이 진행: {str(e)[:200]}")
                target = TP.Target(host=host, port=port)
            picked = TP.pick_nodes(nodes, sender_host, target, payload.max_nodes)
            sender = next((n for n in nodes if sender_host in (n.ip, n.name)),
                          TP.Node(name=payload.test.sender.strip(), ip=sender_host))
            step("nodes", f"노드 {len(picked):,}/{len(nodes):,}", "done")
            hosts = sorted({sender.ip, *(n.ip for n in picked)})
            scope = await arequire_hosts_scope(sdb, actor, hosts, also=[payload.cluster_id])
            target_for = ssh_target_factory(payload, scope)
            result = await loop.run_in_executor(None, lambda: TP.run_probe(
                picked, nodes, target, sender, test, opts, target_for, step, payload.connect_timeout))
            return result
        except TM.TcpdumpMultiError as e:
            err = str(e)
            raise HTTPException(status_code=422, detail=err) from e
        except Exception as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다
            err = audit_error(e)
            raise
        finally:
            audit_logger.record(
                sdb, action="tcpdump.probe", actor=actor, status="success" if result is not None else "failure",
                target_type="cluster", target_id=str(payload.cluster_id),
                details={
                    "sender": sender_host, "hosts": audit_hosts(hosts),
                    "test_command": audit_command(TM.build_test_command(test)),
                    "recommended": [c["name"] for c in (result or {}).get("candidates", []) if c["recommended"]],
                    "error": audit_command(err, 200) or None,
                },
                request=request,
            )

    return stream_async_job(job, name="tcpdump-probe")


@router.post("/pods", response_model=list[TcpdumpPodItem])
def tcpdump_pods(
    payload: TcpdumpPodsRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """백엔드 파드 고르기 — 이름·노드·노드 IP·파드 IP·컨테이너 포트(최대 200개)."""
    from kubernetes import client as k8s

    cluster = _readable_cluster(db, user, payload.cluster_id)
    try:
        v1 = k8s.CoreV1Api(get_api_client(cluster))
        node_ip = {}
        for n in v1.list_node().items:
            addrs = {a.type: a.address for a in (n.status.addresses or [])}
            node_ip[n.metadata.name] = addrs.get("InternalIP") or addrs.get("ExternalIP") or ""
        ns = payload.namespace.strip()
        pods = (v1.list_namespaced_pod(ns) if ns else v1.list_pod_for_all_namespaces()).items
    except K8sClientError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"파드 목록 조회 실패: {str(e)[:200]}") from e
    q = payload.name_filter.strip().lower()
    out: list[TcpdumpPodItem] = []
    for p in pods:
        if q and q not in p.metadata.name.lower():
            continue
        if not p.status.pod_ip or not p.spec.node_name or p.spec.host_network:
            continue
        ports = sorted({cp.container_port for c in (p.spec.containers or []) for cp in (c.ports or [])})
        out.append(TcpdumpPodItem(namespace=p.metadata.namespace, name=p.metadata.name, node=p.spec.node_name,
                                  node_ip=node_ip.get(p.spec.node_name, ""), pod_ip=p.status.pod_ip, ports=ports))
        if len(out) >= 200:
            break
    return out


def _load_presets(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == PRESETS_KEY).first()
    return dict(row.value) if row and isinstance(row.value, dict) else {}


@router.get("/presets", response_model=TcpdumpPresetsBody)
def tcpdump_presets(
    cluster_id: UUID = Query(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    require_cluster_access(db, user, cluster_id, "read")
    return TcpdumpPresetsBody(presets=_load_presets(db).get(str(cluster_id), []))


@router.put("/presets", response_model=TcpdumpPresetsBody)
def tcpdump_presets_save(
    body: TcpdumpPresetsBody,
    request: Request,
    cluster_id: UUID = Query(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터의 프리셋 목록을 통째로 바꾼다(이름 바꾸기·삭제 포함). 자격증명은 스키마에 없어 저장될 수 없다."""
    require_cluster_access(db, actor, cluster_id, "operate")
    value = _load_presets(db)
    value[str(cluster_id)] = [p.model_dump() for p in body.presets]
    row = db.query(AppSetting).filter(AppSetting.key == PRESETS_KEY).first()
    if row is None:
        db.add(AppSetting(key=PRESETS_KEY, value=value))
    else:
        row.value = value
    db.commit()
    audit_logger.record(db, action="tcpdump.presets", actor=actor, target_type="cluster", target_id=str(cluster_id),
                        details={"names": [p.name for p in body.presets]}, request=request)
    return body
