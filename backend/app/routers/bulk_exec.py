"""Bulk SSH/SCP 엔드포인트 + 클러스터 노드 목록 조회."""
import asyncio
import os
import time
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from kubernetes import client as k8s_client
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Cluster
from app.models.user import User
from app.auth.deps import require_operator
from app.schemas.bulk_exec import (
    BulkExecRequest, BulkExecResponse, BulkExecResultItem,
    FetchFileRequest, FetchFileResponse,
    NodeListResponse, NodeMaintenance, NodeSummary,
)
from app.services.kubeconfig import ensure_kubeconfig_file
from app.services.script_wrap import wrap_script_for_language
from app.services.ssh_runner import SSHTarget, fetch_remote_file, run_bulk
from app.services import audit_logger, maintenance
from app.services.cluster_access import arequire_hosts_scope
from app.services.command_mask import audit_command, audit_error, audit_hosts
from app.services.k8s_client_pool import get_api_client_for_path

router = APIRouter(tags=["bulk-exec"])


# ── Node list (for target selection UI) ─────────────────────────────────────

@router.get("/clusters/{cluster_id}/node-list", response_model=NodeListResponse)
def list_cluster_nodes(cluster_id: UUID, db: Session = Depends(get_db)):
    """클러스터의 노드 목록을 반환.

    SSH 일괄 실행 대상을 선택하기 위한 용도. kubeconfig 로 k8s API 에 붙어
    노드 이름 + InternalIP + roles + 상태를 가져온다.
    """
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")

    kc_path = ensure_kubeconfig_file(cluster)
    if not kc_path or not os.path.exists(kc_path):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="kubeconfig 가 없습니다. 먼저 kubeconfig 를 등록하세요.",
        )

    try:
        api_client = get_api_client_for_path(kc_path)
        v1 = k8s_client.CoreV1Api(api_client)
        nodes = v1.list_node(_request_timeout=10)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"노드 조회 실패: {str(e)[:200]}",
        )

    master_role_keys = ("node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master")
    items: list[NodeSummary] = []
    for n in nodes.items:
        labels = n.metadata.labels or {}
        roles: list[str] = []
        if any(k in labels for k in master_role_keys):
            roles.append("control-plane")
        # node-role.kubernetes.io/<role>=""
        for k in labels:
            if k.startswith("node-role.kubernetes.io/") and k not in master_role_keys:
                roles.append(k.split("/", 1)[1])
        if not roles:
            roles.append("worker")

        internal_ip: str | None = None
        external_ip: str | None = None
        for addr in (n.status.addresses or []):
            if addr.type == "InternalIP" and not internal_ip:
                internal_ip = addr.address
            elif addr.type == "ExternalIP" and not external_ip:
                external_ip = addr.address

        ready = False
        for c in (n.status.conditions or []):
            if c.type == "Ready":
                ready = (c.status == "True")
                break

        ni = n.status.node_info
        items.append(NodeSummary(
            name=n.metadata.name,
            internal_ip=internal_ip,
            external_ip=external_ip,
            roles=sorted(set(roles)),
            ready=ready,
            os=getattr(ni, "os_image", None),
            kubelet_version=getattr(ni, "kubelet_version", None),
        ))

    excluded = maintenance.bulk_exclusions(db, cluster_id, [i.name for i in items])
    for i in items:
        w = excluded.get(i.name)
        if w:
            i.maintenance = NodeMaintenance(reason=w.reason, ends_at=w.ends_at)

    return NodeListResponse(
        cluster_id=cluster_id,
        cluster_name=cluster.name,
        nodes=sorted(items, key=lambda x: x.name),
    )


def _ensure_no_unconfirmed_maintenance(db: Session, payload: BulkExecRequest) -> None:
    """화면을 연 뒤에 걸린 유지보수도 막는다 — 다시 넣겠다고 표시한 노드만 통과."""
    by_cluster: dict[UUID, list[str]] = {}
    for t in payload.targets:
        cid = t.cluster_id or payload.cluster_id
        if cid and not t.include_maintenance:
            by_cluster.setdefault(cid, []).append(t.name or t.host)
    blocked = [n for cid, names in by_cluster.items() for n in maintenance.bulk_exclusions(db, cid, names)]
    if blocked:
        shown = ", ".join(blocked[:5]) + (f" 외 {len(blocked) - 5}대" if len(blocked) > 5 else "")
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"유지보수 중인 노드가 있어 실행하지 않았습니다: {shown}. 꼭 필요하면 노드 목록에서 다시 체크하세요.",
        )


# ── Bulk Exec ────────────────────────────────────────────────────────────────

@router.post("/bulk-exec/run", response_model=BulkExecResponse)
async def bulk_exec_run(
    payload: BulkExecRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """여러 호스트에 SSH/SCP 일괄 실행.

    인증 정보는 요청에만 존재하고 저장되지 않는다.
    """
    # 타겟이 속한 클러스터에 테넌트 바인딩이 있으면 operate 권한 필요 (멀티테넌시 1단계).
    # cluster_id 를 빼고 host 만 넘겨 우회하지 못하도록 host 가 실제로 속한 클러스터도 본다.
    # 격리 사용 중 해석 안 되는 host 는 403, 접속은 판정한 IP 로(connect_ip — DNS rebinding 차단).
    targets = payload.targets or []
    scope = await arequire_hosts_scope(
        db, actor, (t.host for t in targets),
        also=[payload.cluster_id, *(t.cluster_id for t in targets)],
    )
    if payload.action == "ssh" and not (payload.command and payload.command.strip()):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="command 는 필수입니다 (ssh 모드).")
    if payload.action == "scp":
        if not (payload.scp_content is not None and (payload.scp_remote_path or "").strip()):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail="scp_content / scp_remote_path 는 필수입니다.")

    if not payload.password and not payload.private_key:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="password 또는 private_key 중 하나는 필수입니다.")

    _ensure_no_unconfirmed_maintenance(db, payload)

    targets = [
        SSHTarget(
            host=t.host,
            port=t.port or payload.port,
            username=t.username or payload.username,
            password=payload.password,
            private_key=payload.private_key,
            name=t.name,
            # UUID -> str (SSHTarget 는 str 보존; 응답 시 다시 UUID 로 변환)
            cluster_id=str(t.cluster_id) if t.cluster_id else None,
            cluster_name=t.cluster_name,
            connect_ip=scope.connect_ip(t.host),
        )
        for t in payload.targets
    ]

    command = payload.command
    if payload.action == "ssh" and payload.language == "python" and command:
        command = wrap_script_for_language(command, "python")

    # 감사는 실행 **후** 실제 결과로(D-170) — 명령은 마스킹 후 500자, 호스트는 앞 20개(정책 7).
    # try/finally 로 정확히 1행: 실행 도중 예외(취소 포함)도 failure + 마스킹한 예외 요약으로 남긴다.
    start = time.monotonic()
    results = None
    exc: BaseException | None = None
    try:
        results = await run_bulk(
            targets,
            action=payload.action,
            command=command,
            scp_content=(payload.scp_content.encode("utf-8") if payload.scp_content is not None else None),
            scp_remote_path=payload.scp_remote_path,
            mode=payload.mode,
            connect_timeout=payload.connect_timeout,
            exec_timeout=payload.exec_timeout,
            parallelism=payload.parallelism,
            chunk_size=payload.chunk_size,
            chunk_pause_ms=payload.chunk_pause_ms,
        )
    except BaseException as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다
        exc = e
        raise
    finally:
        total_elapsed = int((time.monotonic() - start) * 1000)
        done = results or []
        ok = sum(1 for r in done if r.status == "ok")
        err = len(done) - ok
        audit_logger.record(
            db,
            action="bulk_exec.run",
            actor=actor,
            status="success" if results and err == 0 else "failure",
            target_type="bulk_exec",
            details={
                "action": payload.action,
                "mode": payload.mode,
                "language": payload.language,
                "target_count": len(payload.targets or []),
                "hosts": audit_hosts(t.host for t in (payload.targets or [])),
                "command": audit_command(payload.command) if payload.action == "ssh" else None,
                "scp_remote_path": payload.scp_remote_path if payload.action == "scp" else None,
                "ok_count": ok,
                "error_count": err,
                "failed_hosts": audit_hosts(r.host for r in done if r.status != "ok"),
                "duration_ms": total_elapsed,
                "error": audit_error(exc) if results is None else None,
            },
            request=request,
        )

    items = [BulkExecResultItem(**r.to_dict()) for r in results]

    return BulkExecResponse(
        action=payload.action,
        mode=payload.mode,
        total=len(results),
        ok_count=ok,
        error_count=err,
        total_duration_ms=total_elapsed,
        results=items,
    )


# ── SCP: 다른 노드에서 불러오기 ───────────────────────────────────────────────

@router.post("/bulk-exec/fetch-file", response_model=FetchFileResponse)
async def bulk_exec_fetch_file(
    payload: FetchFileRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """SCP 업로드 내용 입력을 다른 노드에 이미 있는 텍스트 파일로 채운다.

    파일을 직접 다른 노드로 복사하는 게 아니라, 내용을 화면으로 가져와 검토·수정한
    뒤 (필요하면 다시) 여러 노드에 업로드하는 용도. 인증 정보는 요청에만 존재하고
    저장되지 않는다(bulk_exec_run 과 동일 원칙).
    """
    scope = await arequire_hosts_scope(db, actor, [payload.host])
    if not payload.password and not payload.private_key:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="password 또는 private_key 중 하나는 필수입니다.")

    target = SSHTarget(
        host=payload.host, port=payload.port, username=payload.username,
        password=payload.password, private_key=payload.private_key,
        connect_ip=scope.connect_ip(payload.host),
    )
    fetched = None
    exc: BaseException | None = None
    try:
        fetched = await asyncio.to_thread(
            fetch_remote_file, target, payload.remote_path, payload.connect_timeout,
        )
    except BaseException as e:  # noqa: BLE001 — 감사 후 그대로 다시 올린다(정확히 1행)
        exc = e
        raise
    finally:
        res = fetched.result if fetched is not None else None
        audit_logger.record(
            db,
            action="bulk_exec.fetch_file",
            actor=actor,
            status="success" if res is not None and res.status == "ok" else "failure",
            target_type="bulk_exec",
            details={"host": payload.host, "remote_path": payload.remote_path,
                     "result": res.status if res is not None else "exception",
                     "error": (audit_command(res.error, 200) or None) if res is not None
                     else (audit_error(exc) or "실행이 끝나기 전에 중단됨")},
            request=request,
        )
    result = fetched.result
    return FetchFileResponse(
        host=result.host,
        status=result.status,
        content=result.stdout,
        size=len(result.stdout.encode("utf-8")) if result.status == "ok" else 0,
        error=result.error,
        steps=fetched.steps,
        commands=fetched.commands,
    )
