import json
import os
import re
import subprocess
import tempfile
from datetime import datetime

import httpx
import yaml
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from kubernetes import client as k8s_client, config as k8s_config
from kubernetes.client import ApiException
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from uuid import UUID

from app.services import command_trace
from app.config import settings
from app.database import get_db
from app.models import (
    Cluster,
    Addon,
)
from app.models.cluster import StatusEnum
from app.models.work_item import WorkItem
from app.models.user import User
from app.auth.deps import get_cluster_scope, get_current_user, require_operator
from app.services.cluster_access import ClusterScope
from app.services.cluster_endpoint_policy import check_endpoint, endpoint_denied_reason, get_allowlist
from app.services.cluster_network_mask import mask_cluster, should_mask
from app.services.k8s_diagnose import diagnose_connect_error
from app.services.cluster_purge import purge_cluster_references
from app.services.config_snapshot import record_cluster_meta_snapshots
from app.services.operation_levels import is_operation_level_guarded
from app.services import audit_logger, manager_overview
from app.schemas import (
    ClusterCreate,
    ClusterUpdate,
    ClusterResponse,
    ClusterListResponse,
)

_CONNECT_TIMEOUT = 5  # seconds
# SSE 응답 공통 헤더 — analyze 로그 스트림과 같은 이유(nginx 버퍼링·gzip 이 실시간성을 깸).
_SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "X-Accel-Buffering": "no",
    "Connection": "keep-alive",
    "Content-Encoding": "identity",
}
_K8S_AUTH_TIMEOUT = 15  # seconds — 300노드 규모 API server 부하 고려. heavy call 은 *4 배수.


# ── helpers ──────────────────────────────────────────────────────────────────

def _kubeconfig_store_path(cluster_id: UUID) -> str:
    """클러스터 ID 기반 kubeconfig 저장 경로"""
    return os.path.join(settings.kubeconfig_store_dir, f"{cluster_id}.yaml")


# kubeconfig 저장/재생성은 app/services/kubeconfig.py 의 공용 헬퍼 사용
from app.services.kubeconfig import (
    save_kubeconfig_content as _save_kubeconfig_content,  # noqa: F401  (호환)
    ensure_kubeconfig_file as _ensure_kubeconfig_file,    # noqa: F401  (호환)
    resolve_kubeconfig as _resolve_kubeconfig,
    endpoint_mismatch,
)
from app.services.k8s_client_pool import get_api_client_for_path


def _verify_cluster_connectivity(api_endpoint: str, kubeconfig_path: str | None) -> None:
    """
    클러스터 등록 전 연결 가능 여부 검증.
    - kubeconfig_path 가 제공된 경우: 파일 존재 여부 확인
    - api_endpoint: /healthz 로 HTTP 요청, 응답이 있으면 OK (401/403 포함)
    연결 실패 시 HTTPException(422) 발생.
    """
    # 1) kubeconfig 파일 존재 확인 (경로가 직접 지정된 경우)
    if kubeconfig_path:
        if not os.path.exists(kubeconfig_path):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"kubeconfig 파일을 찾을 수 없습니다: '{kubeconfig_path}'. 경로를 확인하세요.",
            )

    # 2) API 엔드포인트 연결 확인
    healthz_url = api_endpoint.rstrip("/") + "/healthz"
    try:
        with httpx.Client(verify=False, timeout=_CONNECT_TIMEOUT) as client:
            resp = client.get(healthz_url)
        # 401/403 은 인증 문제일 뿐 엔드포인트 자체는 정상
        if resp.status_code >= 500:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"클러스터 API 서버가 오류를 반환했습니다 (HTTP {resp.status_code}). "
                       "API Endpoint를 확인하세요.",
            )
    except HTTPException:
        raise
    except httpx.ConnectError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"클러스터 API 서버에 연결할 수 없습니다: '{api_endpoint}'. "
                   "API Endpoint 주소가 올바른지 확인하세요.",
        )
    except httpx.TimeoutException:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"클러스터 API 서버 연결 시간 초과 ({_CONNECT_TIMEOUT}s): '{api_endpoint}'. "
                   "네트워크 연결 및 방화벽 설정을 확인하세요.",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"클러스터 연결 검증 실패: {str(exc)[:200]}",
        )

    # 3) kubeconfig 로 인증 가능한지 확인 (제공된 경우)
    if kubeconfig_path:
        _verify_kubeconfig_auth(api_endpoint, kubeconfig_path)


def _diagnose_max_retries(kubeconfig_host: str, exc: Exception) -> str:
    """공용 진단 서비스로 이동됨 — 호출부 호환용 thin alias.

    원인 설명 로직은 배치잡 실행기 등과 공유하기 위해
    `services/k8s_diagnose.py` 의 `diagnose_connect_error` 로 옮겼다.
    """
    return diagnose_connect_error(kubeconfig_host, exc)


def _verify_kubeconfig_auth(api_endpoint: str, kubeconfig_path: str) -> None:
    """kubeconfig 인증/권한 유효성 검증."""
    api_client = None
    kubeconfig_host = ""
    try:
        api_client = k8s_config.new_client_from_config(config_file=kubeconfig_path)
        kubeconfig_host = (api_client.configuration.host or "").rstrip("/")
        normalized_api_endpoint = api_endpoint.rstrip("/")
        if kubeconfig_host and kubeconfig_host != normalized_api_endpoint:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    "kubeconfig 서버 주소와 API Endpoint가 일치하지 않습니다. "
                    f"kubeconfig: '{kubeconfig_host}', API Endpoint: '{normalized_api_endpoint}'"
                ),
            )

        v1 = k8s_client.CoreV1Api(api_client)
        v1.list_namespace(limit=1, _request_timeout=_K8S_AUTH_TIMEOUT)
    except HTTPException:
        raise
    except ApiException as exc:
        if exc.status in (401, 403):
            detail = f"kubeconfig 인증에 실패했습니다 (HTTP {exc.status}). 토큰/인증서/권한을 확인하세요. 서버: {kubeconfig_host or '(알 수 없음)'}"
        else:
            detail = f"kubeconfig 검증 실패 (HTTP {exc.status}): {exc.reason}. 서버: {kubeconfig_host or '(알 수 없음)'}"
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)
    except Exception as exc:
        # urllib3 MaxRetryError / ConnectionError / SSLError 등 네트워크 계열은
        # 원인을 추정해서 안내
        exc_text = str(exc).lower()
        if (
            "max retries" in exc_text
            or "newconnectionerror" in exc_text
            or "sslerror" in exc_text
            or "name or service not known" in exc_text
            or "timed out" in exc_text
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=_diagnose_max_retries(kubeconfig_host or api_endpoint, exc),
            )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"kubeconfig 검증 실패: {str(exc)[:200]}",
        )


def _parse_kubeconfig_text(text: str) -> dict:
    """kubeconfig YAML 파싱 + 최소 구조 검증. 실패 시 422 (자격증명 원문은 사유에 싣지 않는다)."""
    try:
        doc = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"kubeconfig YAML 파싱에 실패했습니다: {type(exc).__name__}",
        )
    if not isinstance(doc, dict) or not isinstance(doc.get("clusters"), list) or not doc["clusters"]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="kubeconfig 형식이 올바르지 않습니다 — 'clusters' 항목이 있는 kubeconfig 여야 합니다.",
        )
    return doc


def _kubeconfig_server(doc: dict) -> str:
    """current-context 가 가리키는 cluster 의 server (없으면 첫 cluster)."""
    clusters = [c for c in doc.get("clusters", []) if isinstance(c, dict)]
    by_name = {c.get("name"): c.get("cluster") or {} for c in clusters}
    ctx_name = doc.get("current-context")
    cluster_name = None
    for ctx in doc.get("contexts") or []:
        if isinstance(ctx, dict) and ctx.get("name") == ctx_name:
            cluster_name = (ctx.get("context") or {}).get("cluster")
            break
    entry = by_name.get(cluster_name) if cluster_name in by_name else (clusters[0].get("cluster") if clusters else {})
    return str((entry or {}).get("server") or "").rstrip("/")


def _validate_kubeconfig_for_cluster(text: str, api_endpoint: str | None) -> str:
    """저장 전 kubeconfig 검증: YAML 구조 + server 주소가 클러스터 API Endpoint 와 일치. server 반환."""
    server = _kubeconfig_server(_parse_kubeconfig_text(text))
    ep = (api_endpoint or "").rstrip("/")
    if server and ep and server != ep:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "kubeconfig 서버 주소와 API Endpoint가 일치하지 않습니다. "
                f"kubeconfig: '{server}', API Endpoint: '{ep}'"
            ),
        )
    return server


def _validate_kubeconfig_path(path: str) -> dict:
    """kubeconfig_path 로 지정된 파일이 실제 kubeconfig 인지 확인 — 임의 파일 경로 지정 방지.

    GET /kubeconfig 는 경로의 파일 내용을 그대로 돌려주므로 (구 레코드 호환),
    kubeconfig 가 아닌 파일(/etc/passwd 등)을 가리키게 둘 수 없다.
    """
    if not os.path.isfile(path):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"kubeconfig 파일을 찾을 수 없습니다: '{path}'. 경로를 확인하세요.",
        )
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read(1024 * 1024)
    except (OSError, UnicodeDecodeError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"kubeconfig 파일을 읽을 수 없습니다: '{path}'.",
        )
    return _parse_kubeconfig_text(text)


def _kubeconfig_server_denied(entries: list[str], doc: dict) -> str | None:
    """kubeconfig 의 server(current-context) 가 허용 대역 밖이면 사유. 연결 검증의 인증 단계(k8s SDK)는
    api_endpoint 가 아니라 이 주소로 접속하므로 api_endpoint 와 별도로 본다."""
    server = _kubeconfig_server(doc)
    if not entries or not server:
        return None
    denied = endpoint_denied_reason(entries, server)
    return f"kubeconfig 의 server — {denied}" if denied else None


def _ensure_kubeconfig_server_allowed(db: Session, doc: dict) -> None:
    denied = _kubeconfig_server_denied(get_allowlist(db), doc)
    if denied:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=denied)


# ── 클러스터 생성 시 자동 등록할 기본 애드온 ─────────────────────────────────
DEFAULT_ADDONS = [
    {"name": "etcd Leader",    "type": "etcd-leader",    "icon": "💾", "description": "etcd leader election & health status"},
    {"name": "Node Status",    "type": "node-check",     "icon": "🖥️", "description": "Node readiness & pressure conditions"},
    {"name": "Control Plane",  "type": "control-plane",  "icon": "🎛️", "description": "API Server, Scheduler, Controller Manager"},
    {"name": "CoreDNS",        "type": "system-pod",     "icon": "🔍", "description": "Cluster DNS service"},
]

router = APIRouter(prefix="/clusters", tags=["clusters"])


# ── Kubeconfig request/response schemas ───────────────────────────────────────
class KubeconfigUpdateRequest(BaseModel):
    content: str


class KubeconfigResponse(BaseModel):
    content: str
    path: str


# ── routes ────────────────────────────────────────────────────────────────────

@router.get("", response_model=ClusterListResponse)
def get_clusters(
    db: Session = Depends(get_db),
    scope: ClusterScope = Depends(get_cluster_scope),
    user: User = Depends(get_current_user),
):
    """전체 클러스터 목록 조회 — 사용자 지정 seq 오름차순, 동률은 이름 순.

    테넌트 바인딩으로 가려진 클러스터는 빠진다(멀티테넌시 2단계) — ClusterSidebar 등 모든
    클러스터 선택 UI 가 이 목록을 쓰므로 여기서 거르면 화면 전체가 같이 좁혀진다.
    viewer 네트워크 정보 숨김 정책이 켜져 있으면 viewer 응답에서 IP·CIDR 등을 비운다.
    """
    clusters = (
        scope.apply(db.query(Cluster), Cluster.id)
        .order_by(Cluster.seq.asc(), Cluster.name.asc())
        .all()
    )
    if should_mask(db, user):
        return ClusterListResponse(data=[mask_cluster(c) for c in clusters])
    return ClusterListResponse(data=clusters)


class ReorderRequest(BaseModel):
    """드래그앤드랍 정렬 결과: 클러스터 id 를 원하는 순서대로 보냄."""
    cluster_ids: list[UUID] = Field(..., min_length=1)


@router.post("/reorder")
def reorder_clusters(
    payload: ReorderRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_operator),
):
    """순서 일괄 갱신 — 받은 순서대로 seq 를 10 간격으로 재할당."""
    ids = payload.cluster_ids
    if len(set(ids)) != len(ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="cluster_ids 에 중복 id 가 포함되어 있습니다.",
        )
    # 한 번의 IN 조회로 가져온다 (예전엔 id 마다 1건씩 조회 — N+1).
    by_id = {c.id: c for c in db.query(Cluster).filter(Cluster.id.in_(ids)).all()}
    missing = next((cid for cid in ids if cid not in by_id), None)
    if missing is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Cluster {missing} not found",
        )
    for i, cid in enumerate(ids):
        by_id[cid].seq = 1000 + i * 10
    db.commit()
    return {"updated": len(payload.cluster_ids)}


@router.get("/{cluster_id}", response_model=ClusterResponse)
def get_cluster(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """클러스터 상세 조회 — 목록과 같은 viewer 네트워크 정보 숨김 정책을 따른다."""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    if should_mask(db, user):
        return mask_cluster(cluster)
    return cluster


@router.get("/{cluster_id}/status-breakdown")
def get_cluster_status_breakdown(cluster_id: UUID, db: Session = Depends(get_db)):
    """클러스터 종합 상태의 원인 목록 — `cluster_status_service.recompute()` 를 다시 돌려
    항상 최신 신호로 답한다(조회만으로 재계산되는 게 이상해 보일 수 있지만, 이 함수는
    멱등이라 부작용이 없고 캐시 무효화 걱정 없이 항상 신선한 원인 목록을 준다)."""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    from app.services.cluster_status_service import recompute
    return recompute(db, cluster_id)


@router.post("", response_model=ClusterResponse, status_code=status.HTTP_201_CREATED)
def create_cluster(
    cluster_data: ClusterCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 생성 (등록 전 연결 검증 포함, skip_connectivity_check=True 시 임시 등록)"""
    # 보호(guarded) 운영레벨로 바로 생성하는 것도 admin 만 — 수정(update_cluster)의 같은 규칙을
    # 생성 경로로 우회하지 못하게 한다(보호 레벨 지정 권한은 생성·수정 모두 admin 에게만 있다).
    if actor.role != "admin" and is_operation_level_guarded(db, cluster_data.operation_level):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="보호 운영레벨로 클러스터를 생성하는 것은 admin 만 할 수 있습니다.",
        )
    # 중복 이름 체크
    existing = db.query(Cluster).filter(Cluster.name == cluster_data.name).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cluster with this name already exists",
        )

    # kubeconfig_content 는 임시 파일에 저장 후 검증에 활용
    payload = cluster_data.model_dump(exclude={"kubeconfig_content", "skip_connectivity_check"})
    content = cluster_data.kubeconfig_content
    effective_path = payload.get("kubeconfig_path")
    skip_check = cluster_data.skip_connectivity_check

    connectivity_failed = False
    connectivity_error: str | None = None

    # kubeconfig 를 경로로만 지정한 경우 — 연결 검증 생략(skip) 여부와 무관하게 실제 kubeconfig 인지
    # 확인한다. GET /kubeconfig 가 경로의 파일 내용을 그대로 돌려주므로(구 레코드 호환) 임의 파일
    # 경로(/etc/passwd 등)를 등록해 읽어내는 우회로를 막는다. (content 가 있으면 저장 경로로 대체됨)
    if effective_path and not (content and content.strip()):
        _ensure_kubeconfig_server_allowed(db, _validate_kubeconfig_path(effective_path))

    # 허용 대역 정책 — 연결 검증 생략(skip) 여부와 무관하게 확인한다. 등록되면 이후 점검·수집이
    # 이 주소로 요청을 보내기 때문이다. (임시 파일을 만들기 전에 거절)
    denied = check_endpoint(db, cluster_data.api_endpoint or "")
    if denied:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=denied)
    # 업로드한 kubeconfig 의 server 도 확인한다 — 연결 검증을 생략하면 server 와 api_endpoint 의
    # 일치 비교가 없어, 허용된 api_endpoint 에 대역 밖 server 를 가진 kubeconfig 를 짝지을 수 있다.
    # (정책이 비어 있으면 파싱하지 않아 기존 동작 그대로)
    if content and content.strip() and get_allowlist(db):
        _ensure_kubeconfig_server_allowed(db, _parse_kubeconfig_text(content.strip()))

    temp_kubeconfig_path = None
    if content and content.strip():
        with tempfile.NamedTemporaryFile(mode="w", suffix=".yaml", delete=False, encoding="utf-8") as temp_file:
            temp_file.write(content.strip())
            temp_kubeconfig_path = temp_file.name
        effective_path = temp_kubeconfig_path

    try:
        api_ep = (cluster_data.api_endpoint or '').strip()
        if skip_check:
            # 연결 검증을 완전히 생략 — 즉시 등록(pending). 실제 상태는 후속 헬스체크가 갱신.
            # (검증 호출 자체가 최대 _K8S_AUTH_TIMEOUT 만큼 블로킹될 수 있어 skip 시엔 호출하지 않는다.)
            connectivity_failed = True
            connectivity_error = "연결 검증 생략(skip_connectivity_check) — 헬스체크로 상태 확인 예정"
        elif not api_ep:
            connectivity_failed = True
            connectivity_error = "API Endpoint 미입력 — 임시(가등록) 상태"
        else:
            _verify_cluster_connectivity(api_ep, effective_path)
    finally:
        if temp_kubeconfig_path and os.path.exists(temp_kubeconfig_path):
            os.remove(temp_kubeconfig_path)

    # 연결 실패 시 pending 상태로 설정
    if connectivity_failed:
        payload["status"] = StatusEnum.pending

    cluster = Cluster(**payload)
    db.add(cluster)
    db.flush()  # cluster.id 확정

    # kubeconfig content 가 있으면 DB 에 보관하고 파일로도 저장
    if content and content.strip():
        cleaned = content.strip()
        cluster.kubeconfig_content = cleaned
        cluster.kubeconfig_path = _save_kubeconfig_content(cluster.id, cleaned)

    # 기본 애드온 자동 등록
    for addon_config in DEFAULT_ADDONS:
        db.add(Addon(cluster_id=cluster.id, **addon_config))

    # 새 클러스터에도 샘플 점검 playbook 을 자동으로 채워 넣는다.
    # 본문은 ansible_playbook_files (DB 라이브러리) 를 통해 공유 — 이미 lifespan 시드에서
    # upsert 됐다면 그 row 를 재사용하고, 없으면 디스크에서 읽어 새로 등록한다.
    try:
        from app.main import _SAMPLE_PLAYBOOKS
        from app.models.ansible_assets import AnsiblePlaybookFile
        from app.models.playbook import Playbook as PlaybookModel

        base_dir = settings.ansible_playbook_dir.rstrip("/")
        for sp in _SAMPLE_PLAYBOOKS:
            file_row = db.query(AnsiblePlaybookFile).filter(
                AnsiblePlaybookFile.name == sp["name"],
            ).first()
            if file_row is None:
                disk_path = f"{base_dir}/{sp['playbook_path']}"
                if os.path.exists(disk_path):
                    try:
                        with open(disk_path, "r", encoding="utf-8") as f:
                            body = f.read()
                        file_row = AnsiblePlaybookFile(
                            name=sp["name"],
                            description=sp["description"],
                            content=body,
                        )
                        db.add(file_row)
                        db.flush()
                    except OSError:
                        file_row = None
            db.add(PlaybookModel(
                cluster_id=cluster.id,
                name=sp["name"],
                description=sp["description"],
                playbook_file_id=file_row.id if file_row else None,
                inventory_path=None,
                extra_vars=sp.get("extra_vars"),
                show_on_dashboard=sp.get("show_on_dashboard", False),
            ))
    except Exception:
        # 샘플 seed 실패해도 클러스터 등록 자체는 성공시킴 — 추후 lifespan 의 seed 가 보완.
        pass

    db.commit()

    # 기본 아이템(K8s 노드 수 등) 자동 생성 — 실패해도 클러스터 등록은 성공.
    try:
        from app.services import cluster_item_service as cis
        cis.ensure_builtin_items(db, cluster)
    except Exception:
        db.rollback()

    # 기본 정기 실행 — 새 클러스터도 다음 재시작을 기다리지 않고 「정기 점검」 그룹이 돈다. 연결됐으면 첫 점검도 바로 큐에.
    try:
        from app.models.inspector import InspectorSchedule
        from app.services.inspector import schedule as inspector_schedule
        inspector_schedule.seed(db)
        sch = db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id).first()
        if sch and not connectivity_failed:
            inspector_schedule.enqueue(db, sch, trigger="job", requested_by="클러스터 등록")
    except Exception:
        db.rollback()

    # pending 상태가 아닌 경우에만 노드 IP 자동 수집 수행
    if not connectivity_failed:
        # kubeconfig 가 등록돼 있으면 노드 IP/노드 수/마스터 hostname 을 best-effort 로 채움.
        # 실패해도 클러스터 등록 자체는 성공시킴 — 사용자가 이후 "IP 수집" 버튼으로 재시도 가능.
        try:
            _collect_node_basics(cluster, db)
        except Exception:
            pass

    db.refresh(cluster)
    audit_logger.record(
        db,
        action="cluster.create",
        actor=actor,
        status="success",
        target_type="cluster",
        target_id=cluster.id,
        details={"name": cluster.name},
        request=request,
    )
    return cluster


@router.put("/{cluster_id}", response_model=ClusterResponse)
def update_cluster(
    cluster_id: UUID,
    cluster_data: ClusterUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 수정"""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")

    update_data = cluster_data.model_dump(exclude_unset=True)

    # 보호(guarded) 운영레벨에서 빼거나 넣는 변경은 admin 만 — operator 가 레벨을 바꿔 보호(k9s
    # --readonly 강제·PTY 접속 확인)를 스스로 해제하지 못하게 한다.
    if "operation_level" in update_data and actor.role != "admin":
        old_level = (cluster.operation_level or "").strip()
        new_level = (update_data.get("operation_level") or "").strip()
        if new_level != old_level and (
            is_operation_level_guarded(db, old_level) or is_operation_level_guarded(db, new_level)
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="보호 운영레벨로 바꾸거나 보호 운영레벨에서 해제하는 변경은 admin 만 할 수 있습니다.",
            )

    # 이름 변경 시: 유일성 검사 + work_item 의 비정규화 cluster_name/cluster_names 동기화.
    old_name = cluster.name
    new_name = update_data.get("name")
    renaming = bool(new_name) and new_name != old_name
    if renaming:
        dup = (
            db.query(Cluster)
            .filter(Cluster.name == new_name, Cluster.id != cluster_id)
            .first()
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="이미 존재하는 클러스터 이름입니다.",
            )

    new_path = update_data.get("kubeconfig_path")
    if new_path and new_path != cluster.kubeconfig_path:
        _ensure_kubeconfig_server_allowed(db, _validate_kubeconfig_path(new_path))

    new_endpoint = update_data.get("api_endpoint")
    if new_endpoint is not None and new_endpoint != cluster.api_endpoint:
        denied = check_endpoint(db, new_endpoint)
        if denied:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=denied)

    for key, value in update_data.items():
        setattr(cluster, key, value)

    db.commit()
    db.refresh(cluster)
    manager_overview.invalidate(cluster_id)

    details: dict[str, object] = {"name": cluster.name, "fields": sorted(update_data.keys())}
    if renaming:
        details["renamed_from"] = old_name
    audit_logger.record(
        db,
        action="cluster.update",
        actor=actor,
        status="success",
        target_type="cluster",
        target_id=cluster_id,
        details=details,
        request=request,
    )

    if renaming:
        try:
            cid = str(cluster_id)
            # 단일 대표 cluster_name 갱신
            db.query(WorkItem).filter(WorkItem.cluster_id == cluster_id).update(
                {WorkItem.cluster_name: new_name}, synchronize_session=False,
            )
            # 다중 cluster_names(JSONB) — 해당 id 를 포함한 행만 이름 배열 재구성
            multi_rows = db.query(WorkItem).filter(WorkItem.cluster_ids.contains([cid])).all()
            if multi_rows:
                name_by = {str(c.id): c.name for c in db.query(Cluster).all()}
                for w in multi_rows:
                    if isinstance(w.cluster_ids, list):
                        w.cluster_names = [name_by.get(str(x), "") for x in w.cluster_ids]
            db.commit()
        except Exception:  # noqa: BLE001 — 동기화 실패가 rename 자체를 되돌리지 않도록
            db.rollback()

    return cluster


def _detach_cluster_from_work_items(db: Session, cluster_id: UUID) -> None:
    """다중 대상 업무의 `cluster_ids`/`cluster_names` 에서 삭제된 클러스터를 제거한다.

    대표 필드(`cluster_id`)는 cluster_purge 가 NULL 로 끊지만, JSONB 배열에 남은 UUID 는
    이름을 잃은 유령 항목이 되므로 같이 정리한다. 다른 대상 클러스터가 남아 있으면 그중
    첫 번째를 대표로 승격해 "cluster_id = cluster_ids[0]" 불변식을 유지한다.
    """
    cid = str(cluster_id)
    rows = db.query(WorkItem).filter(WorkItem.cluster_ids.contains([cid])).all()
    for item in rows:
        ids = item.cluster_ids if isinstance(item.cluster_ids, list) else []
        names = item.cluster_names if isinstance(item.cluster_names, list) else []
        pairs = [
            (x, names[i] if i < len(names) else "")
            for i, x in enumerate(ids)
            if str(x) != cid
        ]
        item.cluster_ids = [x for x, _ in pairs]
        item.cluster_names = [n for _, n in pairs]
        # 대표가 방금 삭제된 클러스터였다면 남은 첫 대상으로 승격 (없으면 NULL 유지)
        if item.cluster_id is None or str(item.cluster_id) == cid:
            item.cluster_id = UUID(str(pairs[0][0])) if pairs else None
            item.cluster_name = pairs[0][1] if pairs else None


@router.delete("/{cluster_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cluster(
    cluster_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 삭제"""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    snapshot: dict[str, object] = {"name": cluster.name}

    # FK 제약 때문에 Cluster 삭제 전 연관 데이터 처리.
    # 테이블을 손으로 나열하면 모델이 추가될 때마다 누락돼 삭제가 깨진다(실제로
    # check_matrix_results 에서 NotNullViolation 재발). cluster_purge 가 메타데이터에서
    # cluster_id 보유 테이블을 전수 탐색해 정리하므로 여기서는 호출만 한다 — 정책/사유는
    # app/services/cluster_purge.py 참고.
    try:
        purge = purge_cluster_references(db, cluster_id)
        _detach_cluster_from_work_items(db, cluster_id)
        db.delete(cluster)
        db.commit()
    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"클러스터 삭제 중 연관 데이터 정리에 실패했습니다: {getattr(exc, 'orig', exc)}",
        ) from exc

    # 자원 관리 화면의 드릴다운 캐시/개요 스냅샷(Redis 공유 포함)도 비운다 — 삭제된
    # 클러스터의 스냅샷이 TTL(기본 24h) 동안 잔존하지 않게(BE-14).
    try:
        from app.routers.k8s_allocation import invalidate_cluster_cache
        invalidate_cluster_cache(cluster_id)
    except Exception:  # noqa: BLE001
        pass

    # 저장된 kubeconfig 파일 삭제 — DB 삭제가 커밋된 뒤에만. (커밋 전에 지우면 삭제가
    # 실패했을 때 클러스터는 남아 있는데 kubeconfig 파일만 사라진 상태가 된다.)
    stored_path = _kubeconfig_store_path(cluster_id)
    if os.path.exists(stored_path):
        try:
            os.remove(stored_path)
        except OSError:
            pass

    if purge.get("unmanaged"):
        # 모델에 없는(운영 DB 에만 남은) 테이블에서 지운 행 — 무엇을 지웠는지 감사 기록에 남긴다.
        snapshot["purged_unmanaged_tables"] = purge["unmanaged"]
    if purge["errors"]:
        # 삭제 자체는 성공했지만 일부 테이블 정리가 실패한 경우 — 조용히 넘기지 않고 남긴다.
        snapshot["purge_errors"] = purge["errors"]
    audit_logger.record(
        db,
        action="cluster.delete",
        actor=actor,
        status="success",
        target_type="cluster",
        target_id=cluster_id,
        details=snapshot,
        request=request,
    )
    return None


@router.get("/{cluster_id}/kubeconfig", response_model=KubeconfigResponse)
def get_kubeconfig(
    cluster_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 kubeconfig 내용 조회 — DB 우선, 파일은 폴백.

    cluster-admin 자격증명 원문을 반환하므로 viewer 는 접근할 수 없다.
    """
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")

    # 자격증명 원문 열람 — 성공/실패와 무관하게 열람 시도를 남긴다 (내용은 기록하지 않음).
    audit_logger.record(
        db,
        action="cluster.kubeconfig.read",
        actor=actor,
        status="success",
        target_type="cluster",
        target_id=cluster_id,
        details={"name": cluster.name},
        request=request,
    )

    # 1) DB 에 kubeconfig_content 가 있으면 그것이 진실 (컨테이너 재시작 대비)
    if cluster.kubeconfig_content:
        # 파일이 없으면 재생성해서 kubectl/k8s SDK 경로 수요도 채움
        path = _ensure_kubeconfig_file(cluster) or ""
        if path and path != cluster.kubeconfig_path:
            cluster.kubeconfig_path = path
            db.commit()
        return KubeconfigResponse(content=cluster.kubeconfig_content, path=path)

    # 2) DB 에는 없고 파일만 있는 (구) 레코드 호환
    path = cluster.kubeconfig_path
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            content = f.read()
        # 다음 조회부터는 DB 에서 바로 내려주도록 백필
        cluster.kubeconfig_content = content
        db.commit()
        return KubeconfigResponse(content=content, path=path)

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="kubeconfig 파일이 없습니다. 먼저 kubeconfig를 등록하세요.",
    )


@router.put("/{cluster_id}/kubeconfig", response_model=KubeconfigResponse)
def update_kubeconfig(
    cluster_id: UUID,
    body: KubeconfigUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 kubeconfig 내용 저장/수정"""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")

    if not body.content.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="kubeconfig 내용이 비어 있습니다.",
        )

    cleaned = body.content.strip()
    # 저장 전 검증 — 잘못된 kubeconfig 가 들어가면 이후 모든 점검·배치잡이 실패한다.
    server = _validate_kubeconfig_for_cluster(cleaned, cluster.api_endpoint)
    _ensure_kubeconfig_server_allowed(db, _parse_kubeconfig_text(cleaned))
    saved_path = _save_kubeconfig_content(cluster_id, cleaned)
    cluster.kubeconfig_path = saved_path
    cluster.kubeconfig_content = cleaned
    db.commit()
    audit_logger.record(
        db,
        action="cluster.kubeconfig.update",
        actor=actor,
        status="success",
        target_type="cluster",
        target_id=cluster_id,
        details={"name": cluster.name, "server": server},
        request=request,
    )
    return KubeconfigResponse(content=cleaned, path=saved_path)


# ── 연결 검증 (verify) ─────────────────────────────────────────────────────────
# 동기 엔드포인트(POST /verify)와 SSE 스트림(POST /verify/stream)이 같은 단계 함수와
# 마무리 로직을 공유한다 — 두 경로의 판정·상태 전이·감사 기록이 어긋나지 않게 하기 위함.

VERIFY_STEPS: list[tuple[str, str]] = [
    ("api_server", "API server"),
    ("kubeconfig_auth", "kubeconfig 인증"),
    ("kubectl_nodes", "kubectl get nodes"),
]


def _verify_step_api_server(cluster) -> dict:
    try:
        healthz_url = (cluster.api_endpoint or "").rstrip("/") + "/healthz"
        with httpx.Client(verify=False, timeout=_CONNECT_TIMEOUT) as client:
            resp = client.get(healthz_url)
        ok = resp.status_code < 500
        return {"check": "api_server", "ok": ok, "detail": f"HTTP {resp.status_code} — {resp.text[:80].strip()}"}
    except httpx.ConnectError as e:
        return {"check": "api_server", "ok": False, "detail": f"연결 실패: {str(e)[:80]}"}
    except httpx.TimeoutException:
        return {"check": "api_server", "ok": False, "detail": f"타임아웃 ({_CONNECT_TIMEOUT}s)"}
    except Exception as e:  # noqa: BLE001
        return {"check": "api_server", "ok": False, "detail": str(e)[:80]}


def _verify_step_kubeconfig_auth(kc_path: str | None, kc_reason: str) -> dict:
    # kubeconfig 파일이 없으면 실패 사유(미등록 / 경로만 등록·워커 미공유 / 재생성 실패)를 그대로 노출한다.
    if not (kc_path and os.path.exists(kc_path)):
        return {"check": "kubeconfig_auth", "ok": None, "detail": kc_reason or "kubeconfig 파일 없음"}
    try:
        api_client = get_api_client_for_path(kc_path)
        v1 = k8s_client.CoreV1Api(api_client)
        v1.list_namespace(limit=1, _request_timeout=_K8S_AUTH_TIMEOUT)
        return {"check": "kubeconfig_auth", "ok": True, "detail": "인증 성공"}
    except ApiException as e:
        return {"check": "kubeconfig_auth", "ok": False, "detail": f"HTTP {e.status}: {e.reason}"}
    except Exception as e:  # noqa: BLE001
        return {"check": "kubeconfig_auth", "ok": False, "detail": str(e)[:80]}


def _kubectl_error_detail(stderr: str, mismatch: str | None) -> str:
    """kubectl stderr 요약 — klog 접두사(`E1202 … memcache.go:265]`)를 걷어내고 마지막 의미 있는 줄을 보인다.

    예전엔 앞 100자만 잘라 `E1202 10:00:00.123 185 memcache.go:265] cou…` 처럼 원인이 잘려 보였다.
    """
    lines = [ln.strip() for ln in (stderr or "").splitlines() if ln.strip()]
    msgs = [re.sub(r"^[EWIF]\d{4} [\d:.]+\s+\d+\s+\S+:\d+\]\s*", "", ln) for ln in lines]
    detail = msgs[-1] if msgs else "kubectl 실패(출력 없음)"
    if "provide credentials" in detail or "Unauthorized" in detail:
        detail = f"인증 거부(401): {detail}"
    detail = detail[:300]
    return f"{detail} — {mismatch}" if mismatch else detail


def _verify_step_kubectl_nodes(cluster, kc_path: str | None, kc_reason: str) -> dict:
    if not (kc_path and os.path.exists(kc_path)):
        return {"check": "kubectl_nodes", "ok": None, "detail": kc_reason or "kubeconfig 파일 없음"}
    try:
        # `--server <API Endpoint>` 로 덮어쓰지 않는다 — 인증 정보는 kubeconfig server 용이다
        # (Endpoint 가 다른 apiserver 를 가리키면 401). 불일치는 사유로 따로 알린다.
        cmd = ["kubectl", "--kubeconfig", kc_path, "get", "nodes", "--no-headers"]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        mismatch = endpoint_mismatch(cluster, kc_path)
        if res.returncode == 0:
            node_lines = [l for l in res.stdout.strip().split("\n") if l]
            detail = f"{len(node_lines)}개 노드 조회 성공"
            return {"check": "kubectl_nodes", "ok": True, "detail": f"{detail} — 주의: {mismatch}" if mismatch else detail}
        return {"check": "kubectl_nodes", "ok": False, "detail": _kubectl_error_detail(res.stderr, mismatch)}
    except Exception as e:  # noqa: BLE001
        return {"check": "kubectl_nodes", "ok": False, "detail": str(e)[:80]}


def _kubeconfig_file_server_denied(entries: list[str], kc_path: str | None) -> str | None:
    if not entries or not (kc_path and os.path.exists(kc_path)):
        return None
    try:
        with open(kc_path, encoding="utf-8") as f:
            doc = yaml.safe_load(f.read(1024 * 1024))
    except (OSError, UnicodeDecodeError, yaml.YAMLError):
        return None  # 읽기·파싱 실패는 인증 단계가 그대로 사유를 보여준다
    return _kubeconfig_server_denied(entries, doc) if isinstance(doc, dict) else None


def _iter_verify_steps(cluster, allowlist: list[str] | None = None):
    """검증 단계를 하나씩 실행하며 결과 dict 를 yield 한다 (동기·스트림 공용).

    ``allowlist``(엔드포인트 허용 대역)가 있으면 대역 밖 주소로는 요청을 보내지 않는다 —
    api_endpoint 가 밖이면 api_server 실패 + 나머지 건너뜀, kubeconfig 의 server 만 밖이면
    인증·kubectl 단계(둘 다 그 server 로 접속)를 건너뜀.
    """
    entries = allowlist or []
    denied_reason = endpoint_denied_reason(entries, cluster.api_endpoint or "")
    if denied_reason:
        yield {"check": "api_server", "ok": False, "detail": denied_reason}
        skip = "허용 대역 밖 엔드포인트라 실행하지 않음"
        yield {"check": "kubeconfig_auth", "ok": None, "detail": skip}
        yield {"check": "kubectl_nodes", "ok": None, "detail": skip}
        return
    yield _verify_step_api_server(cluster)
    kc_path, kc_reason = _resolve_kubeconfig(cluster)
    kc_denied = _kubeconfig_file_server_denied(entries, kc_path)
    if kc_denied:
        yield {"check": "kubeconfig_auth", "ok": None, "detail": f"{kc_denied} — 인증 확인을 실행하지 않음"}
        # kubectl 도 kubeconfig server 로 접속하므로 같은 이유로 건너뛴다.
        yield {"check": "kubectl_nodes", "ok": None, "detail": f"{kc_denied} — kubectl 을 실행하지 않음"}
        return
    yield _verify_step_kubeconfig_auth(kc_path, kc_reason)
    yield _verify_step_kubectl_nodes(cluster, kc_path, kc_reason)


def _verify_result_code(ok: bool | None) -> str:
    return "ok" if ok is True else "fail" if ok is False else "skip"


def _finalize_verify(db: Session, cluster, results: list[dict], actor: User, request: Request) -> dict:
    """전 단계 결과로 cluster.status 를 판정·반영하고 감사 로그를 남긴 뒤 응답 dict 를 만든다.

    - 전부 OK           → healthy
    - API 도달 불가      → pending (연결 불가. critical 은 "연결은 되는데 addon critical" 전용)
    - API 는 되는데 kubeconfig 부재/인증불가 → warning — 예전엔 healthy 로 마킹해
      "클러스터는 연결됨인데 배치잡·점검은 kubeconfig 미등록 에러" 모순이 생겼다.
      kubectl/SDK 를 쓰는 모든 기능이 실패할 상태이므로 미리 warning 으로 드러낸다.
    """
    api_ok = next((r["ok"] for r in results if r["check"] == "api_server"), False)
    overall_ok = all(r["ok"] is True for r in results)
    if overall_ok:
        new_status = StatusEnum.healthy
        status_reason = None
    elif not api_ok:
        new_status = StatusEnum.pending
        status_reason = "API 서버 도달 불가"
    else:
        new_status = StatusEnum.warning
        failing = [r for r in results if r["ok"] is not True]
        status_reason = " / ".join(f"{r['check']}: {r['detail']}" for r in failing)[:300]
    prev_status = cluster.status
    cluster.status = new_status
    cluster.updated_at = datetime.utcnow()
    db.commit()

    # verify 는 cluster.status 를 바꾸는 실행 동작이라 결과와 상태 전이를 남긴다.
    # 단계별 상세 문구(서버 주소·에러 원문)는 싣지 않고 check → 결과 코드만 기록한다.
    audit_logger.record(
        db,
        action="cluster.verify",
        actor=actor,
        status="success" if overall_ok else "failure",
        target_type="cluster",
        target_id=cluster.id,
        details={
            "name": cluster.name,
            "checks": {r["check"]: _verify_result_code(r["ok"]) for r in results},
            "status_from": getattr(prev_status, "value", prev_status),
            "status_to": new_status.value,
        },
        request=request,
    )

    return {
        "cluster_id": str(cluster.id),
        "cluster_name": cluster.name,
        "ok": overall_ok,
        "status": new_status.value,
        "status_reason": status_reason,
        "results": results,
    }


def _get_cluster_or_404(db: Session, cluster_id: UUID):
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    return cluster


@router.post("/{cluster_id}/verify")
def verify_cluster(
    cluster_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 연결 상태 상세 검증 (전 단계 완료 후 한 번에 응답)."""
    cluster = _get_cluster_or_404(db, cluster_id)
    results = list(_iter_verify_steps(cluster, get_allowlist(db)))
    return _finalize_verify(db, cluster, results, actor, request)


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False)}\n\n"


def verify_event_stream(db: Session, cluster, actor: User, request: Request):
    """연결 검증 SSE 이벤트 스트림.

    이벤트 (snake_case JSON, ``data:`` 한 줄):
      - ``{"type":"step","check":..,"label":..,"status":"running"}`` — 단계 시작
      - ``{"type":"step","check":..,"label":..,"status":"ok|fail|skip","detail":..}`` — 단계 완료
      - ``{"type":"done", ...동기 /verify 와 같은 응답 dict}`` — 상태 반영·감사 기록 후
      - ``{"type":"error","message":..}`` — 마무리 중 예외

    클라이언트가 중간에 끊으면(중지 버튼) 남은 단계는 실행하지 않고 cluster.status 도
    바꾸지 않는다 — 부분 결과로 상태를 판정하면 거짓 상태가 남는다. 대신 감사 로그에
    ``aborted`` 와 그때까지의 단계 결과를 남겨 누가 언제 돌리다 멈췄는지는 추적된다.
    """
    labels = dict(VERIFY_STEPS)
    results: list[dict] = []
    steps = _iter_verify_steps(cluster, get_allowlist(db))
    try:
        for check, label in VERIFY_STEPS:
            yield _sse({"type": "step", "check": check, "label": label, "status": "running"})
            # 이 단계가 클러스터에 날린 명령(kubectl 등)을 관리자 실행 로그에 먼저 남긴다(command_trace).
            # 동기 제너레이터는 next() 마다 다른 스레드 컨텍스트라 bind 를 단계 안에서만 연다.
            with command_trace.collecting() as cmds:
                r = next(steps)
            for evt in command_trace.drain_events(cmds):
                yield _sse(evt)
            results.append(r)
            yield _sse({
                "type": "step",
                "check": r["check"],
                "label": labels.get(r["check"], r["check"]),
                "status": _verify_result_code(r["ok"]),
                "detail": r["detail"],
            })
    except GeneratorExit:
        try:
            audit_logger.record(
                db,
                action="cluster.verify",
                actor=actor,
                status="aborted",
                target_type="cluster",
                target_id=cluster.id,
                details={
                    "name": cluster.name,
                    "checks": {r["check"]: _verify_result_code(r["ok"]) for r in results},
                },
                request=request,
            )
        except Exception:  # noqa: BLE001 — 감사 로그 실패가 정리를 깨지 않게
            pass
        raise

    try:
        payload = _finalize_verify(db, cluster, results, actor, request)
        yield _sse({"type": "done", **payload})
    except Exception as e:  # noqa: BLE001 — SSE 로는 에러도 이벤트로 보낸다
        yield _sse({"type": "error", "message": str(e)[:200] or "검증 결과 반영에 실패했습니다."})


@router.post("/{cluster_id}/verify/stream")
def verify_cluster_stream(
    cluster_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """클러스터 연결 검증 — 단계별 결과를 SSE 로 실시간 중계한다.

    화면의 "연결 검증" 버튼이 이 엔드포인트를 쓴다(fetch + reader 로 소비, snake_case 원문 JSON).
    판정·상태 반영·감사 기록은 동기 ``POST /verify`` 와 같은 함수를 쓴다.
    """
    cluster = _get_cluster_or_404(db, cluster_id)
    return StreamingResponse(
        verify_event_stream(db, cluster, actor, request),
        media_type="text/event-stream",
        headers=_SSE_HEADERS,
    )


# ── 자동 업데이트 (kubeconfig 기반) ───────────────────────────────────────────

def _extract_flag_value(container_spec, flag: str) -> str | None:
    """kube-apiserver / kube-controller-manager 컨테이너 command/args 에서 --flag=value 또는 --flag value 추출."""
    tokens: list[str] = []
    if container_spec.command:
        tokens.extend(container_spec.command)
    if container_spec.args:
        tokens.extend(container_spec.args)
    prefix = f"--{flag}="
    for i, tok in enumerate(tokens):
        if tok.startswith(prefix):
            return tok[len(prefix):]
        if tok == f"--{flag}" and i + 1 < len(tokens):
            return tokens[i + 1]
    return None


def _cidr_range(cidr: str | None) -> tuple[str | None, str | None]:
    """CIDR 에서 first/last host 를 계산 (IPv4). 실패 시 (None, None)."""
    if not cidr:
        return None, None
    try:
        import ipaddress
        net = ipaddress.ip_network(cidr.strip(), strict=False)
        hosts = list(net.hosts()) if net.num_addresses > 2 else [net.network_address, net.broadcast_address]
        if not hosts:
            return None, None
        return str(hosts[0]), str(hosts[-1])
    except Exception:
        return None, None


def _infer_node_cidr(ips: list[str]) -> tuple[str | None, str | None, str | None]:
    """노드 InternalIP 목록에서 **최소 공통 supernet** 을 추정해
    (cidr, first_host, last_host) 반환. 실패 / 범위가 너무 넓으면 (None, None, None).

    - 1개: 해당 IP 의 /24 로 가정 (worker 1 대 환경 대비).
    - 2개+: 모든 IP 를 포함하는 가장 좁은 IPv4 네트워크.
    - 결과 prefix < 16 (10.0.0.0/8 류) 면 신뢰도 낮다고 판단해 None 반환.
    """
    import ipaddress

    valid: list[ipaddress.IPv4Address] = []
    for ip in ips or []:
        if not ip:
            continue
        try:
            addr = ipaddress.ip_address(ip.strip())
        except ValueError:
            continue
        if isinstance(addr, ipaddress.IPv4Address):
            valid.append(addr)

    if not valid:
        return None, None, None

    if len(valid) == 1:
        net = ipaddress.IPv4Network(f"{valid[0]}/24", strict=False)
    else:
        lo = min(int(a) for a in valid)
        hi = max(int(a) for a in valid)
        xor = lo ^ hi
        prefix_len = 32
        while xor:
            xor >>= 1
            prefix_len -= 1
        net_addr = lo & ~((1 << (32 - prefix_len)) - 1) & 0xFFFFFFFF
        try:
            net = ipaddress.IPv4Network((net_addr, prefix_len))
        except (ValueError, TypeError):
            return None, None, None

    if net.prefixlen < 16:
        # 너무 넓음 (예: 10.0.0.0/8) — 노드가 여러 리전/VPC 에 걸쳐 있거나
        # 부정확한 추정. 자동 갱신 안 함.
        return None, None, None

    cidr_str = str(net)
    hosts = list(net.hosts()) if net.num_addresses > 2 else [net.network_address, net.broadcast_address]
    if not hosts:
        return cidr_str, None, None
    return cidr_str, str(hosts[0]), str(hosts[-1])


def _collect_node_basics(cluster: Cluster, db: Session) -> bool:
    """클러스터 등록 직후 호출되는 노드 IP/Count/master hostname best-effort 수집기.

    auto_update_cluster 의 풀 로직 중 "k8s API 만 호출해서 안전하게 채울 수 있는" 부분만 추려
    초기 등록 시 nodeIps 가 비어있는 상태(미수집)가 발생하지 않도록 한다.

    실패 시 False 반환하고 호출부에서 swallow — 등록 자체를 막지 않는다.
    """
    import json as _json
    kc_path = _ensure_kubeconfig_file(cluster)
    if not kc_path or not os.path.exists(kc_path):
        return False
    try:
        api_client = get_api_client_for_path(kc_path)
        v1 = k8s_client.CoreV1Api(api_client)
        nodes = v1.list_node(_request_timeout=_K8S_AUTH_TIMEOUT * 4)
    except Exception:
        return False

    items = nodes.items
    cluster.node_count = len(items)

    ip_list: list[dict] = []
    for n in items:
        internal_ips: list[str] = []
        external_ip: str | None = None
        for addr in (n.status.addresses or []) if n.status else []:
            if addr.type == "InternalIP" and addr.address and addr.address not in internal_ips:
                internal_ips.append(addr.address)
            elif addr.type == "ExternalIP" and addr.address and not external_ip:
                external_ip = addr.address
        labels = n.metadata.labels or {}
        is_master = any(l in labels for l in (
            "node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master",
        ))
        ip_list.append({
            "name": n.metadata.name,
            "ip": internal_ips[0] if internal_ips else None,
            "ips": internal_ips,
            "external_ip": external_ip,
            "master": is_master,
        })
    ip_list.sort(key=lambda x: (not x["master"], x["name"]))
    cluster.node_ips = _json.dumps(ip_list, ensure_ascii=False)

    master_nodes = [r for r in ip_list if r["master"]]
    pick = (master_nodes or ip_list)[0] if ip_list else None
    if pick:
        cluster.hostname = pick["name"]

    # 등록 시 첫 메타 스냅샷 — 이후 auto-update 와 비교 가능한 baseline 이 된다.
    record_cluster_meta_snapshots(db, cluster, datetime.utcnow())

    db.commit()
    return True


@router.post("/{cluster_id}/auto-update")
def auto_update_cluster(
    cluster_id: UUID,
    dry_run: bool = False,
    db: Session = Depends(get_db),
    _: User = Depends(require_operator),
):
    """kubeconfig/k8s API 만으로 얻을 수 있는 클러스터 메타데이터를 자동 수집/반영.

    채우는 필드: node_count, hostname (master 후보), max_pod, pod_cidr/first/last,
    svc_cidr/first/last, cilium_config, bgp_enabled, as_number.
    NIC (bond*), Node CIDR 비트마스크는 kubeconfig 만으로는 알 수 없어 건너뜀.

    dry_run=True 면 DB 에 반영하지 않고 {current, proposed, diff} 만 돌려준다.
    """
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")

    kc_path = _ensure_kubeconfig_file(cluster)
    if not kc_path or not os.path.exists(kc_path):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="kubeconfig가 없습니다. 먼저 kubeconfig를 등록하세요.",
        )

    # dry_run 시 비교 대상 스냅샷 (현재 DB 값)
    _DIFF_FIELDS = [
        ("nodeCount", "node_count"),
        ("hostname", "hostname"),
        ("maxPod", "max_pod"),
        ("cidr", "cidr"),
        ("firstHost", "first_host"),
        ("lastHost", "last_host"),
        ("svcCidr", "svc_cidr"),
        ("svcFirstHost", "svc_first_host"),
        ("svcLastHost", "svc_last_host"),
        ("podCidr", "pod_cidr"),
        ("podFirstHost", "pod_first_host"),
        ("podLastHost", "pod_last_host"),
        ("ciliumConfig", "cilium_config"),
        ("bgpEnabled", "bgp_enabled"),
        ("asNumber", "as_number"),
        ("k8sVersion", "k8s_version"),
        ("ciliumVersion", "cilium_version"),
        ("nodeIps", "node_ips"),
        ("bond0Ip",  "bond0_ip"),
        ("bond0Mac", "bond0_mac"),
        ("bond1Ip",  "bond1_ip"),
        ("bond1Mac", "bond1_mac"),
    ]
    current: dict[str, object] = {
        camel: getattr(cluster, snake) for camel, snake in _DIFF_FIELDS
    }

    updated: dict[str, object] = {}
    warnings: list[str] = []

    try:
        api_client = get_api_client_for_path(kc_path)
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=f"kubeconfig 로드 실패: {str(e)[:120]}")

    v1 = k8s_client.CoreV1Api(api_client)
    custom = k8s_client.CustomObjectsApi(api_client)
    version_api = k8s_client.VersionApi(api_client)

    # 0. k8s server version (VersionApi)
    #    git_version 은 배포판(RKE2/EKS/OpenShift) 에 따라 매우 길어질 수 있음 →
    #    DB 컬럼 (VARCHAR(128)) 보호 위해 truncate.
    try:
        ver = version_api.get_code(_request_timeout=_K8S_AUTH_TIMEOUT)
        k8s_ver = getattr(ver, "git_version", None) or getattr(ver, "major", None)
        if k8s_ver:
            k8s_ver = str(k8s_ver)[:128]
            cluster.k8s_version = k8s_ver
            updated["k8sVersion"] = k8s_ver
    except Exception as e:
        warnings.append(f"k8s 버전 조회 실패 ({type(e).__name__}): {str(e)[:120]}")

    # 1. nodes → node_count, hostname(master), max_pod, node_ips
    try:
        nodes = v1.list_node(_request_timeout=_K8S_AUTH_TIMEOUT * 4)
        items = nodes.items
        cluster.node_count = len(items)
        updated["nodeCount"] = len(items)

        # 노드별 IP 수집 — 노드당 InternalIP 가 여러 개 (bond0/bond1) 인 경우 모두 수집.
        # k8s API (status.addresses) 가 bonding 설정에 따라 InternalIP 를 복수 반환하는
        # 경우가 있음. 인터페이스 이름(bond0 등) 은 k8s API 로 알 수 없으므로,
        # 이전 SSH 수집(`collect-node-nics`)으로 채워둔 `interfaces[]` 를 노드명/IP 매칭으로
        # 보존해 bond0/bond1 표기가 auto-update 후에도 사라지지 않도록 한다.
        import json as _json

        existing_ifaces_by_name: dict[str, list] = {}
        existing_ifaces_by_ip: dict[str, list] = {}
        if cluster.node_ips:
            try:
                _prev = _json.loads(cluster.node_ips)
                if isinstance(_prev, list):
                    for _p in _prev:
                        _ifaces = _p.get("interfaces") if isinstance(_p, dict) else None
                        if not _ifaces:
                            continue
                        _nm = _p.get("name")
                        if _nm:
                            existing_ifaces_by_name[_nm] = _ifaces
                        _ips = _p.get("ips") or ([_p.get("ip")] if _p.get("ip") else [])
                        for _ip in _ips:
                            if _ip:
                                existing_ifaces_by_ip[_ip] = _ifaces
            except Exception:
                pass

        ip_list: list[dict] = []
        for n in items:
            internal_ips: list[str] = []
            external_ip: str | None = None
            for addr in (n.status.addresses or []) if n.status else []:
                if addr.type == "InternalIP" and addr.address:
                    if addr.address not in internal_ips:
                        internal_ips.append(addr.address)
                elif addr.type == "ExternalIP" and addr.address and not external_ip:
                    external_ip = addr.address
            labels = n.metadata.labels or {}
            is_master = any(l in labels for l in (
                "node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master",
            ))
            entry: dict = {
                "name": n.metadata.name,
                "ip": internal_ips[0] if internal_ips else None,   # 호환성: 1차 IP
                "ips": internal_ips,                               # 전체 InternalIP 배열
                "external_ip": external_ip,
                "master": is_master,
            }
            # 이전 SSH 수집의 interfaces[] 보존 — 이름 우선, IP fallback
            preserved_ifaces = existing_ifaces_by_name.get(n.metadata.name)
            if not preserved_ifaces:
                for _ip in internal_ips:
                    if _ip in existing_ifaces_by_ip:
                        preserved_ifaces = existing_ifaces_by_ip[_ip]
                        break
            if preserved_ifaces:
                entry["interfaces"] = preserved_ifaces
            ip_list.append(entry)
        # 정렬: master 먼저, 그 다음 이름
        ip_list.sort(key=lambda x: (not x["master"], x["name"]))
        node_ips_json = _json.dumps(ip_list, ensure_ascii=False)
        cluster.node_ips = node_ips_json
        updated["nodeIps"] = node_ips_json

        # Master 노드의 interfaces[] 가 살아있으면 클러스터 테이블의 bond0/bond1
        # IP/MAC 컬럼도 함께 갱신 (서버 스펙 카드/디테일 뷰 용).
        master_entry = next(
            (e for e in ip_list if e.get("master") and e.get("interfaces")),
            None,
        )
        if master_entry:
            for ifc in master_entry.get("interfaces") or []:
                if not isinstance(ifc, dict):
                    continue
                nm = (ifc.get("name") or "").lower()
                ips = [ip for ip in (ifc.get("ips") or []) if ip]
                mac = ifc.get("mac")
                if nm == "bond0":
                    if ips and cluster.bond0_ip != ips[0]:
                        cluster.bond0_ip = ips[0]
                        updated["bond0Ip"] = ips[0]
                    if mac and cluster.bond0_mac != mac:
                        cluster.bond0_mac = mac
                        updated["bond0Mac"] = mac
                elif nm == "bond1":
                    if ips and cluster.bond1_ip != ips[0]:
                        cluster.bond1_ip = ips[0]
                        updated["bond1Ip"] = ips[0]
                    if mac and cluster.bond1_mac != mac:
                        cluster.bond1_mac = mac
                        updated["bond1Mac"] = mac

        # Node CIDR 추정 — 실제 노드 InternalIP 들의 최소 공통 supernet.
        # 노드당 여러 IP 가 있으면 전부 평탄화해서 계산 → bond0/bond1 모두 포함하는 subnet 도출.
        all_ips: list[str] = [ip for row in ip_list for ip in (row.get("ips") or [])]
        inferred_cidr, first_h, last_h = _infer_node_cidr(all_ips)
        if inferred_cidr:
            cluster.cidr = inferred_cidr
            updated["cidr"] = inferred_cidr
            if first_h:
                cluster.first_host = first_h
                updated["firstHost"] = first_h
            if last_h:
                cluster.last_host = last_h
                updated["lastHost"] = last_h
        elif all_ips:
            warnings.append(
                f"Node CIDR 추정 실패 — 노드 IP {len(all_ips)}개가 너무 분산되어 있거나 "
                "IPv4 가 아닙니다 (최소 공통 subnet 이 /16 보다 넓음)."
            )

        master_labels = ("node-role.kubernetes.io/control-plane", "node-role.kubernetes.io/master")
        master_nodes = [n for n in items if any(l in (n.metadata.labels or {}) for l in master_labels)]
        pick = (master_nodes or items)[0] if items else None
        if pick:
            cluster.hostname = pick.metadata.name
            updated["hostname"] = pick.metadata.name
            allocatable = (pick.status.allocatable or {}) if pick.status else {}
            pods_str = allocatable.get("pods")
            if pods_str:
                try:
                    cluster.max_pod = int(pods_str)
                    updated["maxPod"] = int(pods_str)
                except ValueError:
                    warnings.append(f"maxPod 파싱 실패: {pods_str}")

        # pod CIDR: 노드 spec.podCIDR 들을 모아 최소 덮는 대역을 추정하기는 어렵고,
        # kube-controller-manager --cluster-cidr 를 우선 사용. 아래에서 처리.
    except Exception as e:
        warnings.append(f"nodes 조회 실패 ({type(e).__name__}): {str(e)[:120]}")

    # 2. kube-apiserver / kube-controller-manager pod 의 플래그에서 CIDR 추출.
    #    300노드 규모에서 kube-system 전체 pod list 는 수 MB~수십 MB → worker timeout 원인.
    #    → master hostname 기반 static-pod 이름으로 직접 read, 실패 시 label_selector+limit=1 fallback.
    def _fetch_control_plane_pod(component: str):
        # static-pod 이름 규칙: "{component}-{master-hostname}"
        if cluster.hostname:
            candidate = f"{component}-{cluster.hostname}"
            try:
                return v1.read_namespaced_pod(
                    candidate, "kube-system",
                    _request_timeout=_K8S_AUTH_TIMEOUT,
                )
            except ApiException as _e:
                if _e.status != 404:
                    warnings.append(f"{candidate} read 실패 ({type(_e).__name__}): HTTP {_e.status}")
            except Exception as _e:
                warnings.append(f"{candidate} read 실패 ({type(_e).__name__}): {str(_e)[:80]}")

        # fallback — label_selector + limit=1 (전체 pod 을 훑지 않음)
        try:
            res = v1.list_namespaced_pod(
                "kube-system",
                label_selector=f"component={component}",
                limit=1,
                _request_timeout=_K8S_AUTH_TIMEOUT * 2,
            )
            return res.items[0] if res.items else None
        except Exception as _e:
            warnings.append(f"{component} pod 조회 실패 ({type(_e).__name__}): {str(_e)[:120]}")
            return None

    try:
        api_pod = _fetch_control_plane_pod("kube-apiserver")
        ctrl_pod = _fetch_control_plane_pod("kube-controller-manager")

        if api_pod and api_pod.spec and api_pod.spec.containers:
            svc_range = _extract_flag_value(api_pod.spec.containers[0], "service-cluster-ip-range")
            if svc_range:
                cluster.svc_cidr = svc_range
                first, last = _cidr_range(svc_range)
                cluster.svc_first_host = first
                cluster.svc_last_host = last
                updated["svcCidr"] = svc_range
                if first: updated["svcFirstHost"] = first
                if last: updated["svcLastHost"] = last

        if ctrl_pod and ctrl_pod.spec and ctrl_pod.spec.containers:
            pod_range = _extract_flag_value(ctrl_pod.spec.containers[0], "cluster-cidr")
            if pod_range:
                cluster.pod_cidr = pod_range
                first, last = _cidr_range(pod_range)
                cluster.pod_first_host = first
                cluster.pod_last_host = last
                updated["podCidr"] = pod_range
                if first: updated["podFirstHost"] = first
                if last: updated["podLastHost"] = last
    except Exception as e:
        warnings.append(f"system pods 플래그 조회 실패 ({type(e).__name__}): {str(e)[:120]}")

    # 3. Cilium config — ConfigMap/kube-system/cilium-config
    try:
        cm = v1.read_namespaced_config_map("cilium-config", "kube-system", _request_timeout=_K8S_AUTH_TIMEOUT * 2)
        data = cm.data or {}
        # 핵심만 보여주기 (tunnel, kube-proxy-replacement, ipv4-native-routing-cidr, enable-bgp-control-plane 등)
        interesting_keys = [
            "tunnel", "routing-mode", "kube-proxy-replacement",
            "ipv4-native-routing-cidr", "ipv6-native-routing-cidr",
            "enable-bgp-control-plane", "bpf-lb-mode", "cluster-pool-ipv4-cidr",
        ]
        lines = [f"{k}: {data[k]}" for k in interesting_keys if k in data]
        if lines:
            cluster.cilium_config = "\n".join(lines)
            updated["ciliumConfig"] = cluster.cilium_config
        if data.get("enable-bgp-control-plane", "").lower() == "true":
            cluster.bgp_enabled = True
            updated["bgpEnabled"] = True
        # Cilium 버전 — ConfigMap 에 cilium-version 키 있으면 우선. VARCHAR(128) 보호.
        cv = data.get("cilium-version") or data.get("cni-version")
        if cv:
            cluster.cilium_version = cv.strip()[:128]
            updated["ciliumVersion"] = cluster.cilium_version
    except ApiException as e:
        if e.status != 404:
            warnings.append(f"cilium-config 조회 실패 (ApiException): HTTP {e.status}")
    except Exception as e:
        warnings.append(f"cilium-config 조회 실패 ({type(e).__name__}): {str(e)[:120]}")

    # 3.5 Cilium 버전 — ConfigMap 에 없으면 cilium-agent 이미지 태그로 fallback
    #     300노드에서 label_selector 있어도 300개 pod 반환되므로 limit=1 로 제한.
    if not updated.get("ciliumVersion"):
        try:
            cpods = v1.list_namespaced_pod(
                "kube-system",
                label_selector="k8s-app=cilium",
                limit=1,
                _request_timeout=_K8S_AUTH_TIMEOUT * 2,
            )
            agent_pod = next((p for p in cpods.items if p.spec and p.spec.containers), None)
            if agent_pod:
                img = agent_pod.spec.containers[0].image or ""
                # `quay.io/cilium/cilium:v1.16.3` → `v1.16.3`
                last = img.rsplit("/", 1)[-1]
                if ":" in last:
                    tag = last.rsplit(":", 1)[1][:128]
                    cluster.cilium_version = tag
                    updated["ciliumVersion"] = tag
        except Exception as e:
            warnings.append(f"cilium-agent pod 조회 실패 ({type(e).__name__}): {str(e)[:120]}")

    # 4. Cilium BGP — CiliumBGPClusterConfig (신규) 또는 CiliumBGPPeeringPolicy (구) CR
    try:
        # 신규 CRD (Cilium 1.16+)
        crs = custom.list_cluster_custom_object(
            group="cilium.io", version="v2alpha1", plural="ciliumbgpclusterconfigs",
            _request_timeout=_K8S_AUTH_TIMEOUT * 2,
        )
        items = crs.get("items") or []
        for item in items:
            for inst in (item.get("spec", {}).get("bgpInstances") or []):
                local_asn = inst.get("localASN")
                if local_asn:
                    cluster.bgp_enabled = True
                    cluster.as_number = str(local_asn)
                    updated["bgpEnabled"] = True
                    updated["asNumber"] = str(local_asn)
                    break
    except ApiException:
        # 신규 CRD 없으면 구 버전 시도
        try:
            crs = custom.list_cluster_custom_object(
                group="cilium.io", version="v2alpha1", plural="ciliumbgppeeringpolicies",
                _request_timeout=_K8S_AUTH_TIMEOUT * 2,
            )
            for item in (crs.get("items") or []):
                for vr in (item.get("spec", {}).get("virtualRouters") or []):
                    local_asn = vr.get("localASN")
                    if local_asn:
                        cluster.bgp_enabled = True
                        cluster.as_number = str(local_asn)
                        updated["bgpEnabled"] = True
                        updated["asNumber"] = str(local_asn)
                        break
        except ApiException:
            pass  # BGP 미설정 클러스터
        except Exception as e:
            warnings.append(f"BGP 조회 실패 ({type(e).__name__}): {str(e)[:120]}")
    except Exception as e:
        warnings.append(f"BGP 조회 실패: {str(e)[:120]}")

    if dry_run:
        # ORM 변경사항은 버리고 현재 DB 값 유지
        db.rollback()
        diff = []
        for camel, _snake in _DIFF_FIELDS:
            if camel in updated:
                diff.append({
                    "field": camel,
                    "current": current.get(camel),
                    "proposed": updated[camel],
                    "changed": current.get(camel) != updated[camel],
                })
        return {
            "cluster_id": str(cluster_id),
            "cluster_name": cluster.name,
            "dry_run": True,
            "current": current,
            "proposed": updated,
            "diff": diff,
            "warnings": warnings,
        }

    now_ts = datetime.utcnow()
    cluster.updated_at = now_ts

    # 메타 변경 히스토리 — 논리 그룹별 hash 가 다를 때만 새 스냅샷 추가.
    # auto-update 가 매번 호출돼도 실제 변경된 그룹 수만 카운트되어 누적된다.
    snapshot_changed = record_cluster_meta_snapshots(db, cluster, now_ts)

    db.commit()
    db.refresh(cluster)

    return {
        "cluster_id": str(cluster_id),
        "cluster_name": cluster.name,
        "dry_run": False,
        "updated": updated,
        "snapshots_recorded": snapshot_changed,
        "warnings": warnings,
    }


@router.get("/{cluster_id}/cilium-config")
def get_cluster_cilium_config(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Cilium ConfigMap 조회 (kubectl 또는 저장된 설정)

    viewer 네트워크 정보 숨김 정책이 켜져 있으면 viewer 에게는 CIDR·라우팅 설정이 담긴
    ConfigMap 을 내주지 않는다(kubectl 호출도 하지 않음) — ``source: "masked"``.
    """
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if not cluster:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cluster not found")
    if should_mask(db, user):
        return {
            "live": None,
            "stored": None,
            "source": "masked",
            "error": "viewer 네트워크 정보 숨김 정책으로 Cilium 설정을 표시하지 않습니다 (Settings → 접근 제어).",
        }

    live_config = None
    error_msg = None
    # 경로 직접 사용 금지 — 다른 파드에 남은 옛 kubeconfig 파일(만료 토큰)을 쓰지 않게 resolver 경유.
    kc_path, _kc_reason = _resolve_kubeconfig(cluster)
    if kc_path and os.path.exists(kc_path):
        try:
            cmd = ["kubectl", "--kubeconfig", kc_path, "-n", "kube-system", "get", "configmap", "cilium-config", "-o", "yaml"]
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
            if res.returncode == 0:
                live_config = res.stdout
            else:
                error_msg = res.stderr.strip()[:200]
        except Exception as e:
            error_msg = str(e)[:100]

    return {
        "live": live_config,
        "stored": cluster.cilium_config,
        "source": "live" if live_config else ("stored" if cluster.cilium_config else "none"),
        "error": error_msg,
    }
