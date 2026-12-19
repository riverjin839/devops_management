"""원격 tcpdump — 노드에 SSH 로 붙어 1회 캡처·인터페이스 조회.

권한(D-169 ②, 정책 5·6): operator + **operate** — 화면이 보낸 ``cluster_id`` 와 host 가 실제로 속한 클러스터 전부.
어느 클러스터에도 속하지 않는 host 는 허용하고 감사 ``target_type=host``. 캡처(`tcpdump.capture`)·인터페이스
조회(`tcpdump.interfaces`)는 실행 후 결과로 감사(D-170).
"""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models.user import User
from app.schemas.tcpdump import (
    TcpdumpCaptureRequest,
    TcpdumpCaptureResponse,
    TcpdumpInterfacesRequest,
    TcpdumpInterfacesResponse,
)
from app.services import audit_logger
from app.services.cluster_access import require_hosts_scope
from app.services.command_mask import audit_command, audit_error
from app.services.ssh_runner import SSHTarget
from app.services.tcpdump_runner import (
    capture as tcpdump_capture,
    list_remote_interfaces,
)

router = APIRouter(prefix="/tcpdump", tags=["tcpdump"])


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
