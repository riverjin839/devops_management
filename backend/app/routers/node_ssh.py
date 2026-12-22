"""개별 노드 SSH 터미널 — 임의의 호스트에 로그인 셸을 열어 웹 터미널로 브리지.

k9s 콘솔(`k9s_ssh.py`)이 control-plane 의 `k9s` TUI 만 띄우는 것과 달리, 여기는
**아무 노드에나 붙는 범용 셸**이다. 대상 선택은 기존 base 툴을 그대로 재사용한다:
- 노드 목록: `GET /api/v1/clusters/{id}/node-list` (`bulk_exec.py`) — mc/bulk-exec 와 동일
- SSH 연결/호스트키: `services/ssh_runner`(TOFU) — bulk-exec/etcdctl/mc 와 동일
- PTY ↔ WebSocket 브리지: `services/ssh_pty` (k9s 콘솔과 공유)

엔드포인트:
- `POST /node-ssh/test`      — 연결/자격증명만 검증(명령 실행 없음). 일반 REST(operator).
- `WS  /node-ssh/session`    — 인터랙티브 셸. 전역 `_auth` 미적용이라 핸들러가 직접 토큰 검증.

UI-First: 접속 후 실행할 명령(`initialCommand`)·셸 종류·터미널 타입은 코드에 박지 않고
화면에서 입력받아 init 프레임으로 넘긴다(환경마다 sudo 정책·기본 셸이 다르므로).
셸을 얻은 사용자는 어차피 임의 명령을 칠 수 있으므로 initialCommand 는 권한을 넓히지
않는다 — 다만 무엇이 실행됐는지 감사 로그에 남긴다.

`PEP_NODE_SSH_ENABLED=false` 로 전역 비활성화 가능.

권한·감사(D-169·D-170·D-172):
- `/test` 와 WS 모두 host 가 실제로 속한 클러스터(+화면이 넘긴 cluster_id)의 operate 를 본다.
  어느 클러스터에도 속하지 않는 host(관리 서버 등)는 허용하고 감사 `target_type=host` 로 남긴다(정책 5).
- WS 토큰 문제는 4401, 역할 부족은 4402, 테넌트 거부는 4413(격리 사용 중 해석 안 되는 host 도 4413).
- 접속은 판정한 IP 로 고정한다(`HostScope.connect_ip` → `SSHTarget.connect_ip`, DNS rebinding 차단).
- 테넌트 거부·SSH 접속 실패는 `node.ssh.open` ``status="failure"``. `initialCommand` 는 마스킹 후 500자.
"""
from __future__ import annotations

import logging
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Request, WebSocket
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import SessionLocal, get_db
from app.models import Cluster
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import (
    HOST_UNRESOLVED_DETAIL,
    aresolve_hosts_scope,
    has_cluster_access,
    require_hosts_scope,
)
from app.services.command_mask import audit_command
from app.services.ssh_pty import (
    CLOSE_CLUSTER_FORBIDDEN,
    CLOSE_DISABLED,
    CLOSE_UNAUTHORIZED,
    PtyInitError,
    authenticate_ws,
    bridge_pty,
    deny_ws,
    env_flag_enabled,
    receive_init,
    reject_init,
)
from app.services.ssh_runner import SSHTarget, test_connection
from app.services.ssh_session import SshPassword

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/node-ssh", tags=["node-ssh"])

# 터미널 타입 화이트리스트 — 서버에 없는 terminfo 를 요청하면 셸아웃 에디터가 깨진다.
_ALLOWED_TERMS = {"xterm", "xterm-256color", "vt100", "linux"}
_DEFAULT_TERM = "xterm"


def _node_ssh_enabled() -> bool:
    return env_flag_enabled("PEP_NODE_SSH_ENABLED", default=True)


# ── 연결 테스트 (REST) ───────────────────────────────────────────────────────

class NodeSshTestRequest(BaseModel):
    host: str = Field(..., min_length=1, max_length=255)
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: Optional[SshPassword] = None
    private_key: Optional[str] = None
    connect_timeout: int = Field(default=8, ge=1, le=60)


class NodeSshTestResponse(BaseModel):
    host: str
    status: Literal["ok", "error", "timeout", "auth_error", "connect_error"]
    duration_ms: int = 0
    error: Optional[str] = None


@router.post("/test", response_model=NodeSshTestResponse)
def test_node_ssh(
    body: NodeSshTestRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_operator),
) -> NodeSshTestResponse:
    """터미널을 열기 전에 host/자격증명만 확인한다(명령 실행 없음).

    이 라우터는 WebSocket 때문에 전역 `_auth` 없이 마운트되므로 인증 의존성을
    엔드포인트에 직접 건다. host 가 속한 클러스터의 operate 를 보고(D-169 ⑤ — 다른 테넌트 노드에
    자격증명을 대입해 보는 경로 차단), 결과를 감사(`node.ssh.test`)에 남긴다.
    """
    host = body.host.strip()
    # 격리 사용 중 해석 안 되는 host 는 403, 접속은 판정한 IP 로(connect_ip — DNS rebinding 차단).
    scope = require_hosts_scope(db, current_user, [host])
    scoped = scope.cluster_ids
    result = test_connection(
        SSHTarget(
            host=host,
            port=body.port,
            username=body.username.strip(),
            password=body.password or None,
            private_key=body.private_key or None,
            connect_ip=scope.connect_ip(host),
        ),
        connect_timeout=body.connect_timeout,
    )
    audit_logger.record(
        db, action="node.ssh.test", actor=current_user,
        status="success" if result.status == "ok" else "failure",
        target_type="host", target_id=host,
        details={"host": f"{body.username.strip()}@{host}:{body.port}", "result": result.status,
                 "duration_ms": result.duration_ms,
                 "error": audit_command(result.error, 200) or None,
                 "cluster_ids": [str(c) for c in scoped] or None},
        request=request,
    )
    return NodeSshTestResponse(
        host=result.host,
        status=result.status,
        duration_ms=result.duration_ms,
        error=result.error,
    )


# ── 인터랙티브 셸 (WebSocket) ────────────────────────────────────────────────

@router.websocket("/session")
async def node_ssh_terminal(
    websocket: WebSocket,
    token: str | None = None,
    cluster_id: str | None = None,
):
    """개별 노드 로그인 셸을 웹 터미널로 브리지.

    `cluster_id` 는 감사 로그의 맥락 표시에만 쓴다(클러스터 밖 관리 서버도 붙을 수
    있어야 하므로 필수가 아니다). 실제 대상은 init 프레임의 host 다.
    """
    db = SessionLocal()
    user: User | None = None
    duration: float | None = None
    label = ""
    cluster_name: str | None = None
    initial_command = ""
    node_name = ""
    try:
        if not _node_ssh_enabled():
            await deny_ws(websocket, CLOSE_DISABLED)
            return
        user, deny_code = authenticate_ws(token, db)
        if user is None:
            await deny_ws(websocket, deny_code or CLOSE_UNAUTHORIZED)
            return

        cluster_uuid: UUID | None = None
        if cluster_id:
            try:
                cluster_uuid = UUID(cluster_id)
            except (ValueError, AttributeError):
                cluster_uuid = None
        if cluster_uuid is not None:
            cluster = db.query(Cluster).filter(Cluster.id == cluster_uuid).first()
            cluster_name = cluster.name if cluster else None

        await websocket.accept()

        try:
            init = await receive_init(websocket)
        except PtyInitError as e:
            await reject_init(websocket, str(e))
            return

        # 테넌트 바인딩 — 화면이 넘긴 cluster_id 뿐 아니라 host 가 실제로 속한 클러스터까지 본다
        # (cluster_id 를 빼고 접속해 우회하는 것을 막는다).
        scope = await aresolve_hosts_scope(db, [init.host])
        scoped = set(scope.cluster_ids)
        if cluster_uuid is not None:
            scoped.add(cluster_uuid)
        label = init.label
        node_name = str(init.raw.get("nodeName") or "").strip()[:128]
        initial_command = str(init.raw.get("initialCommand") or "").strip()
        term = str(init.raw.get("term") or _DEFAULT_TERM)
        if term not in _ALLOWED_TERMS:
            term = _DEFAULT_TERM
        base_details = {
            "cluster": cluster_name,
            "host": label,
            "node": node_name or None,
            "initial_command": audit_command(initial_command) or None,
        }
        # 클러스터 밖 host(관리 서버 등)는 허용하되 감사 대상은 host 로 남긴다(정책 5).
        audit_target = ("cluster", str(cluster_uuid)) if cluster_uuid else ("host", init.host)

        forbidden = [cid for cid in scoped if not has_cluster_access(db, user, cid, "operate")]
        if forbidden:
            audit_logger.record(
                db, action="node.ssh.open", actor=user, status="failure",
                target_type=audit_target[0], target_id=audit_target[1],
                details={**base_details, "reason": "tenant_forbidden",
                         "forbidden_cluster_ids": [str(c) for c in forbidden]},
            )
            await reject_init(websocket, "이 노드가 속한 클러스터에 대한 실행 권한이 없습니다 (테넌트 바인딩)",
                              code=CLOSE_CLUSTER_FORBIDDEN)
            return
        # 격리 사용 중 해석되지 않는 host 는 거부(fail-closed) — 판정 때 못 푼 이름이 접속 때 풀려 우회하지 않게.
        if scope.unresolved:
            audit_logger.record(
                db, action="node.ssh.open", actor=user, status="failure",
                target_type=audit_target[0], target_id=audit_target[1],
                details={**base_details, "reason": "host_unresolved"},
            )
            await reject_init(websocket, HOST_UNRESOLVED_DETAIL, code=CLOSE_CLUSTER_FORBIDDEN)
            return

        def _log_open() -> None:
            audit_logger.record(
                db, action="node.ssh.open", actor=user, status="success",
                target_type=audit_target[0], target_id=audit_target[1],
                details=base_details,
            )

        def _log_fail(reason: str) -> None:
            audit_logger.record(
                db, action="node.ssh.open", actor=user, status="failure",
                target_type=audit_target[0], target_id=audit_target[1],
                details={**base_details, "reason": "ssh_failed", "error": reason},
            )

        duration = await bridge_pty(
            websocket,
            init,
            command=initial_command or None,
            term=term,
            target_meta={
                "name": node_name or None,
                "cluster_id": str(cluster_uuid) if cluster_uuid else None,
                "cluster_name": cluster_name,
                # 판정한 IP 로 접속(DNS rebinding 차단) — 호스트 키·감사 label 은 init.host 그대로.
                "connect_ip": scope.connect_ip(init.host),
            },
            on_open=_log_open,
            on_fail=_log_fail,
        )
    finally:
        if user is not None and duration is not None:
            try:
                audit_logger.record(
                    db, action="node.ssh.close", actor=user, status="success",
                    target_type="host", target_id=label,
                    details={"host": label, "node": node_name or None,
                             "duration_seconds": duration},
                )
            except Exception:  # noqa: BLE001
                pass
        try:
            await websocket.close()
        except Exception:  # noqa: BLE001
            pass
        db.close()
