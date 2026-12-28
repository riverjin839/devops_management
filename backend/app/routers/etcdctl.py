"""etcdctl 명령을 master (control-plane) 노드에 SSH로 수행 + etcd 서비스 로그 조회.

기본 전제:
- control-plane master1 서버에 etcd 가 systemd 유닛(`etcd.service`) 로 동작
- etcd 환경 변수는 `/etc/etcd.env` 에 저장 (ETCDCTL_API, ETCDCTL_ENDPOINTS,
  ETCDCTL_CACERT, ETCDCTL_CERT, ETCDCTL_KEY 등)
- 이 가정이 맞지 않아도 `env_file` 파라미터로 경로를 바꾸거나
  `use_env=false` 로 비워둘 수 있음

보안:
- SSH 인증정보는 요청에만 존재, DB 저장 안 함
- etcdctl 내부에서 신뢰된 CA/cert 만 사용 (TLS 자동)
- 테넌트 판정은 경로 클러스터(``_cluster_scoped``)에 더해 접속 host 가 실제로 속한 클러스터의
  operate 까지 본다(`/bulk-exec` 와 동일 — "호스트 직접 입력"으로 다른 테넌트 노드를 겨누는 우회 차단).
- 감사는 실행 **후** 실제 결과(`status`·`exit_code`·`host`·`duration_ms`)로 남기고, 명령은
  ``services/command_mask`` 로 비밀값(``--password``·``--user u:p``·``*_PASSWORD=``)을 가린 뒤 500자까지.
  응답 ``executed_command`` 도 같은 마스킹을 거친다(D-170·D-176 ③).
"""
import os
import shlex
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from kubernetes import client as k8s_client
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Cluster
from app.models.user import User
from app.auth.deps import require_operator
from app.services.kubeconfig import ensure_kubeconfig_file
from app.services.ssh_runner import SSHTarget, run_bulk
from app.services import audit_logger
from app.services.cluster_access import arequire_hosts_scope
from app.services.command_mask import audit_command, audit_error, mask_command
from app.services.k8s_client_pool import get_api_client_for_path
from app.services.ssh_session import SshPassword

router = APIRouter(tags=["etcdctl"])


# ── 프리셋 etcdctl 서브커맨드 ────────────────────────────────────────────────

PRESETS: dict[str, dict[str, str]] = {
    "endpoint-health": {
        "label": "엔드포인트 정상 여부",
        "args": "endpoint health --write-out=table",
    },
    "endpoint-status": {
        "label": "엔드포인트 상태",
        "args": "endpoint status --write-out=table",
    },
    "member-list": {
        "label": "멤버 목록",
        "args": "member list --write-out=table",
    },
    "alarm-list": {
        "label": "알람 목록",
        "args": "alarm list",
    },
    "db-size": {
        "label": "DB 크기 조회",
        "args": "endpoint status --write-out=json",
    },
    "defrag": {
        "label": "DB 조각 모음 (주의: 쓰기 잠금)",
        "args": "defrag --cluster",
    },
    "compact-rev": {
        "label": "압축 — 현재 리비전까지",
        "args": "compact $(etcdctl endpoint status --write-out=\"json\" | grep -oE '\"Revision\":[0-9]+' | head -1 | cut -d: -f2)",
    },
    "snapshot-save": {
        "label": "스냅샷 저장 (/tmp/etcd-snapshot-<시각>.db)",
        "args": "snapshot save /tmp/etcd-snapshot-$(date +%s).db",
    },
    "watch-key-range": {
        "label": "/registry 키 조회 (접두사, 키만, 처음 20개)",
        "args": "get /registry/ --prefix --keys-only --limit=20",
    },
}


def _result_details(host: str, command: str, r, exc: BaseException | None = None) -> dict:
    """실행 감사 details — 실제 결과 기준(D-170). 명령·오류는 마스킹 후 자른다.

    ``r`` 이 없으면(실행 도중 예외) ``result="exception"`` + 마스킹한 예외 요약.
    """
    if r is None:
        return {
            "host": host,
            "command": audit_command(command),
            "result": "exception",
            "exit_code": None,
            "duration_ms": None,
            "error": audit_error(exc) or "실행이 끝나기 전에 중단됨",
        }
    return {
        "host": host,
        "command": audit_command(command),
        "result": r.status,
        "exit_code": r.exit_code,
        "duration_ms": r.duration_ms,
        "error": audit_command(r.error, 200) or None,
    }


async def _run_audited(db: Session, request: Request, actor: User, *, action: str, cluster_id: UUID,
                       host: str, bash_cmd: str, run):
    """``run()``(SSH 실행 코루틴 팩토리)을 수행하고 **정확히 1행** 감사한다 — 예외로 끝나도 failure 로 남긴다."""
    r = None
    exc: BaseException | None = None
    try:
        r = (await run())[0]
        return r
    except BaseException as e:  # noqa: BLE001 — 취소(CancelledError)까지 감사 후 그대로 다시 올린다
        exc = e
        raise
    finally:
        audit_logger.record(
            db,
            action=action,
            actor=actor,
            status="success" if r is not None and r.status == "ok" else "failure",
            target_type="cluster",
            target_id=cluster_id,
            details=_result_details(host, bash_cmd, r, exc),
            request=request,
        )


# ── schemas ──────────────────────────────────────────────────────────────────

class EtcdMasterCandidate(BaseModel):
    name: str
    internal_ip: Optional[str] = None
    external_ip: Optional[str] = None


class EtcdMasterCandidatesResponse(BaseModel):
    cluster_id: UUID
    cluster_name: str
    candidates: list[EtcdMasterCandidate]


class EtcdCtlRequest(BaseModel):
    # 타겟 — host (IP/FQDN) 중 하나 직접 지정, 아니면 master-candidates 에서 선택된 값
    host: str = Field(..., description="master (etcd 실행) 호스트 IP/FQDN")
    port: int = 22
    username: str = "root"
    password: Optional[SshPassword] = None
    private_key: Optional[str] = None

    # etcdctl 구성
    args: str = Field(..., description="etcdctl 뒤에 붙을 인자 (예: 'endpoint health')")
    env_file: str = Field(default="/etc/etcd.env", description="env 파일 경로. 비우면 env 로드 없이 실행.")
    use_env: bool = Field(default=True, description="env_file 을 source 할지 여부")
    extra_env: dict[str, str] = Field(default_factory=dict, description="추가 환경변수")
    etcdctl_path: str = Field(default="etcdctl", description="etcdctl 바이너리 경로 (PATH 에 있다는 전제)")

    timeout: int = Field(default=30, ge=1, le=300)


class EtcdCtlResponse(BaseModel):
    host: str
    status: Literal["ok", "error", "timeout", "auth_error", "connect_error"]
    exit_code: Optional[int] = None
    stdout: str = ""
    stderr: str = ""
    duration_ms: int = 0
    error: Optional[str] = None
    executed_command: str = ""


class EtcdLogsRequest(BaseModel):
    host: str
    port: int = 22
    username: str = "root"
    password: Optional[SshPassword] = None
    private_key: Optional[str] = None

    unit: str = Field(default="etcd.service", description="systemd unit 이름")
    tail: int = Field(default=200, ge=1, le=5000, description="마지막 N줄")
    since: Optional[str] = Field(default=None, description="journalctl --since (예: '10 min ago')")
    grep: Optional[str] = Field(default=None, description="필터 키워드 (대소문자 무시)")


class EtcdLogsResponse(BaseModel):
    host: str
    status: Literal["ok", "error", "timeout", "auth_error", "connect_error"]
    exit_code: Optional[int] = None
    stdout: str = ""
    stderr: str = ""
    duration_ms: int = 0
    error: Optional[str] = None
    executed_command: str = ""


# ── endpoints ────────────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}/etcdctl/presets")
def list_presets():
    """UI 에서 보여줄 프리셋 etcdctl 명령 목록."""
    return {"presets": [{"key": k, **v} for k, v in PRESETS.items()]}


@router.get("/clusters/{cluster_id}/etcdctl/master-candidates", response_model=EtcdMasterCandidatesResponse)
def list_master_candidates(cluster_id: UUID, db: Session = Depends(get_db)):
    """etcd 가 돌 가능성이 높은 master(control-plane) 노드 후보 리스트."""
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

    master_labels = ("node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master")
    candidates: list[EtcdMasterCandidate] = []
    for n in nodes.items:
        labels = n.metadata.labels or {}
        if not any(k in labels for k in master_labels):
            continue
        internal_ip = external_ip = None
        for addr in (n.status.addresses or []):
            if addr.type == "InternalIP" and not internal_ip:
                internal_ip = addr.address
            elif addr.type == "ExternalIP" and not external_ip:
                external_ip = addr.address
        candidates.append(EtcdMasterCandidate(
            name=n.metadata.name, internal_ip=internal_ip, external_ip=external_ip,
        ))

    # 이름 오름차순 (master-1, master-2, ...) — 관례상 첫 번째가 master1
    candidates.sort(key=lambda c: c.name)

    return EtcdMasterCandidatesResponse(
        cluster_id=cluster_id, cluster_name=cluster.name, candidates=candidates,
    )


def _build_etcdctl_command(req: EtcdCtlRequest) -> str:
    """안전하게 합쳐진 bash 명령 문자열 생성.

    env 파일 source + extra env 설정 + etcdctl 실행.
    """
    parts: list[str] = []
    # /etc/etcd.env 같은 파일은 ENV=VALUE 포맷이므로 `set -a; source file; set +a` 로 export.
    if req.use_env and req.env_file:
        parts.append(f"set -a && source {shlex.quote(req.env_file)} && set +a")
    for k, v in (req.extra_env or {}).items():
        # 환경변수 이름은 영문/숫자/언더스코어만 허용
        if not k.replace("_", "").isalnum():
            continue
        parts.append(f"export {k}={shlex.quote(v)}")
    # etcdctl 인자 — 사용자가 직접 입력하므로 shell 해석을 허용 (예: $(date +%s))
    parts.append(f"{shlex.quote(req.etcdctl_path)} {req.args}")
    return " && ".join(parts)


@router.post("/clusters/{cluster_id}/etcdctl/run", response_model=EtcdCtlResponse)
async def run_etcdctl(
    cluster_id: UUID,
    payload: EtcdCtlRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """master 노드에 SSH 로 접속해서 etcdctl 명령 수행."""
    if not payload.password and not payload.private_key:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="password 또는 private_key 중 하나는 필수입니다.",
        )
    if not payload.args.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="etcdctl 인자는 비어있을 수 없습니다.",
        )
    # cluster 존재 확인만 (미등록/타사용자 cluster_id 방지)
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    # 경로 클러스터는 _cluster_scoped 가 봤다 — host 가 실제로 속한 클러스터도 operate 필요(D-169 ③).
    # 격리 사용 중 해석 안 되는 host 는 403, 접속은 판정한 IP 로(connect_ip — DNS rebinding 차단).
    scope = await arequire_hosts_scope(db, actor, [payload.host], also=[cluster_id])

    bash_cmd = _build_etcdctl_command(payload)
    # bash -c "..." 로 한 번에 실행. source 지원을 위해 bash 강제.
    remote_cmd = f"bash -lc {shlex.quote(bash_cmd)}"

    target = SSHTarget(
        host=payload.host, port=payload.port, username=payload.username,
        password=payload.password, private_key=payload.private_key,
        connect_ip=scope.connect_ip(payload.host),
    )
    r = await _run_audited(
        db, request, actor, action="etcdctl.run", cluster_id=cluster_id, host=payload.host, bash_cmd=bash_cmd,
        run=lambda: run_bulk(
            [target],
            action="ssh",
            command=remote_cmd,
            mode="sequential",
            connect_timeout=min(payload.timeout, 10),
            exec_timeout=payload.timeout,
            parallelism=1,
        ),
    )
    return EtcdCtlResponse(
        host=r.host, status=r.status, exit_code=r.exit_code,
        stdout=r.stdout, stderr=r.stderr, duration_ms=r.duration_ms,
        error=r.error, executed_command=mask_command(bash_cmd),
    )


@router.post("/clusters/{cluster_id}/etcdctl/logs", response_model=EtcdLogsResponse)
async def get_etcd_logs(
    cluster_id: UUID,
    payload: EtcdLogsRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """master 노드에서 etcd 서비스 journalctl 로그를 가져온다."""
    if not payload.password and not payload.private_key:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="password 또는 private_key 중 하나는 필수입니다.",
        )
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    scope = await arequire_hosts_scope(db, actor, [payload.host], also=[cluster_id])

    # journalctl -u etcd.service -n <tail> --no-pager [--since "..."] [ | grep -i "..." ]
    cmd_parts = [f"journalctl -u {shlex.quote(payload.unit)} -n {int(payload.tail)} --no-pager"]
    if payload.since:
        cmd_parts.append(f"--since {shlex.quote(payload.since)}")
    bash_cmd = " ".join(cmd_parts)
    if payload.grep:
        bash_cmd = f"{bash_cmd} | grep -i {shlex.quote(payload.grep)}"

    remote_cmd = f"bash -lc {shlex.quote(bash_cmd)}"

    target = SSHTarget(
        host=payload.host, port=payload.port, username=payload.username,
        password=payload.password, private_key=payload.private_key,
        connect_ip=scope.connect_ip(payload.host),
    )
    r = await _run_audited(
        db, request, actor, action="etcdctl.logs", cluster_id=cluster_id, host=payload.host, bash_cmd=bash_cmd,
        run=lambda: run_bulk(
            [target],
            action="ssh",
            command=remote_cmd,
            mode="sequential",
            connect_timeout=10,
            exec_timeout=60,
            parallelism=1,
        ),
    )
    return EtcdLogsResponse(
        host=r.host, status=r.status, exit_code=r.exit_code,
        stdout=r.stdout, stderr=r.stderr, duration_ms=r.duration_ms,
        error=r.error, executed_command=mask_command(bash_cmd),
    )
