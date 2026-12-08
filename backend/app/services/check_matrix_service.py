"""CheckMatrixService — 점검 매트릭스(행 × 열) 그리드 빌드, 셀 이력, 기본 항목 시드,
cron 디스패치 실행, 이력 리텐션 정리.

행(CheckMatrixItem)은 6가지 실행 소스를 가진다:
  - core_bundle : DailyChecker.run_daily_check() 원자 실행 결과 투영. cron 은
                  Cluster.check_cron_expr (Cluster.status authority 보존을 위해 항목별이 아님).
  - deep_check  : registered_checks.REGISTRY 의 check_type 을 DeepCheckService 로 실행.
  - addon       : Addon.type 매칭 인스턴스를 HealthChecker 로 실행.
  - batch_job   : BatchJob.name 매칭 인스턴스를 batch_job_service 로 실행(SSH bash/python — D-066).
  - playbook    : Playbook.name 매칭 인스턴스를 playbook_service 로 실행(Ansible — D-066).
  - manual      : 자동 실행 없음 — record_manual_entry() 로만 값이 채워진다.

deep_check/addon/batch_job/playbook 행의 source_ref 는 전부 "논리 키"(check_type /
addon.type / BatchJob.name / Playbook.name 문자열)이며, 클러스터별 실제 인스턴스는 실행
시점에 이 키로 해석한다(OpsCheckService 의 ``f"type:{check_type}"`` fallback 패턴과 동일 사고).
"""
from __future__ import annotations

import contextvars
import logging
import random
import uuid
from datetime import datetime, timedelta
from typing import Any, Iterable, Optional

from sqlalchemy import asc, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy import event as _sa_event
from sqlalchemy.orm import Session, defer

from app.config import settings
from app.services import command_trace
from app.models import (
    Addon,
    BatchJob,
    CheckMatrixItem,
    CheckMatrixResult,
    CheckMatrixResultLog,
    CheckMatrixRun,
    CheckMatrixRunState,
    CheckMatrixSchedule,
    CheckMatrixSourceType,
    CheckMatrixTrigger,
    Cluster,
    DeepCheckDefinition,
    Playbook,
    StatusEnum,
)

logger = logging.getLogger(__name__)

# Ollama AI 리뷰(core_bundle)와 deep-check 부하 보호 — 이보다 짧은 평균 간격의 cron 은 거부.
MIN_CRON_INTERVAL_MINUTES = 5
RETENTION_SETTINGS_KEY = "check_matrix.settings"
DEFAULT_RETENTION_DAYS = 90
CORE_BUNDLE_ITEM_NAME = "K8S API-SERVER 응답시간"

# 영역(category)별 기본 행 색 — 값은 차트 토큰 프리셋 키(테마 대응, frontend --chart-*).
CATEGORY_DEFAULT_COLORS: dict[str, str] = {
    "k8s": "chart-1",      # blue
    "network": "chart-6",  # cyan
    "storage": "chart-3",  # amber
    "os": "chart-7",       # orange
    "app": "chart-4",      # violet
}

# addon 타입 → 영역. K8s 코어 컴포넌트류와 외부 플랫폼 앱을 구분한다.
_ADDON_CATEGORIES: dict[str, str] = {
    "etcd-leader": "k8s",
    "node-check": "k8s",
    "control-plane": "k8s",
    "system-pod": "k8s",
    "nexus": "app",
    "jenkins": "app",
    "argocd": "app",
    "keycloak": "app",
}

# check_type/addon type → 실제 점검 대상(target_key) 시드 힌트 — D-062 "대상 중복 표시".
# 여러 실행기술이 같은 실물을 검사하는 것이 확인된 조합만 넣는다(추측성 매칭은 잘못된
# "중복" 경고를 만들어 신뢰를 깎으므로 보수적으로 유지). 시드/backfill 의 기본값일 뿐이며
# 운영자가 화면에서 자유롭게 덮어쓸 수 있다(category 와 동일한 UI-First 철학).
_DEEP_CHECK_TARGET_HINTS: dict[str, str] = {
    "etcd_defrag": "etcd",
    "node_pressure": "node",
    "node_health": "node",
    "coredns_health": "coredns",
    "cert_expiry": "certificate",
}
_ADDON_TARGET_HINTS: dict[str, str] = {
    "etcd-leader": "etcd",
    "node-check": "node",
}

_ADDON_LABELS: dict[str, str] = {
    "etcd-leader": "ETCD Leader",
    "node-check": "노드 상태",
    "control-plane": "컨트롤 플레인",
    "system-pod": "시스템 파드",
    "nexus": "Nexus",
    "jenkins": "Jenkins",
    "argocd": "ArgoCD",
    "keycloak": "Keycloak",
}

# BatchJobRun.status(ok/error/timeout/auth_error/connect_error/cancelled) → StatusEnum.
# cancelled 는 판정 없이 중단된 것이라 "위험"이 아니라 대기(추이 차트를 오염시키지 않기 위함).
_BATCH_JOB_STATUS_MAP: dict[str, StatusEnum] = {
    "ok": StatusEnum.healthy,
    "cancelled": StatusEnum.pending,
}

# 등록 마법사 카탈로그(list_catalog)에서만 쓰는 한 줄 설명 — addon 자체엔 description 컬럼이 없다.
_ADDON_DESCRIPTIONS: dict[str, str] = {
    "etcd-leader": "etcd 리더 선출 상태와 헬스를 K8s API 로 확인",
    "node-check": "노드 Ready/Pressure 컨디션을 K8s API 로 확인",
    "control-plane": "API 서버·스케줄러·컨트롤러 매니저 상태를 K8s API 로 확인",
    "system-pod": "CoreDNS 등 시스템 파드 상태를 K8s API 로 확인",
    "nexus": "Nexus 저장소 가용성·쓰기 가능 여부를 HTTP 로 확인",
    "jenkins": "Jenkins 모드·executor·큐 상태를 HTTP 로 확인",
    "argocd": "ArgoCD 애플리케이션 동기화·헬스 상태를 확인",
    "keycloak": "Keycloak 인증 서비스·DB 연결 상태를 HTTP 로 확인",
}


# ──────────────────────────────────────────────────────────────
# 설정(이력 보관 주기)
# ──────────────────────────────────────────────────────────────
def get_settings(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting
    row = db.query(AppSetting).filter(AppSetting.key == RETENTION_SETTINGS_KEY).first()
    val = (row.value if row and isinstance(row.value, dict) else None) or {}
    return {"retention_days": int(val.get("retention_days") or DEFAULT_RETENTION_DAYS)}


def set_settings(db: Session, retention_days: int) -> dict[str, Any]:
    from app.models.app_setting import AppSetting
    retention_days = max(1, int(retention_days))
    row = db.query(AppSetting).filter(AppSetting.key == RETENTION_SETTINGS_KEY).first()
    val = {"retention_days": retention_days}
    if row:
        row.value = val
    else:
        db.add(AppSetting(key=RETENTION_SETTINGS_KEY, value=val))
    db.commit()
    return val


# validate_cron_min_interval 이 최소 간격 판정을 위해 뽑는 연속 실행 시각 표본 수 — 필드 안에
# 값이 여러 개 섞인 cron(예: "0,4 * * * *")의 촘촘한 구간이 표본에 반드시 걸리도록 충분히 크게.
_CRON_INTERVAL_SAMPLE_COUNT = 30


def validate_cron_min_interval(cron_expr: Optional[str]) -> None:
    """연속 실행 시각 여러 개를 표본으로 뽑아 그중 최소 간격이 MIN_CRON_INTERVAL_MINUTES
    미만이면 거부한다.

    처음엔 base 이후 첫 두 실행 시각의 간격만 봤는데, "0,4 * * * *" 처럼 한 필드 안에
    값이 여러 개 섞인 cron 은 그 중 하나의 구간(예: 매시 04분→다음 시 정각, 56분)만
    우연히 표본에 걸리면 실제로는 4분 간격(정각→04분)으로 도는데도 통과해버렸다 —
    연속 표본을 여러 개 뽑아 그 안의 최솟값으로 판정해야 이런 패턴을 놓치지 않는다.
    """
    if not cron_expr:
        return
    try:
        from croniter import croniter
    except ImportError:
        return
    if not croniter.is_valid(cron_expr):
        raise ValueError("올바르지 않은 cron 표현식입니다.")
    base = datetime(2024, 1, 1, 0, 0, 0)
    itr = croniter(cron_expr, base)
    times = [itr.get_next(datetime) for _ in range(_CRON_INTERVAL_SAMPLE_COUNT)]
    min_gap = min((b - a).total_seconds() for a, b in zip(times, times[1:]))
    if min_gap < MIN_CRON_INTERVAL_MINUTES * 60:
        raise ValueError(f"cron 최소 간격은 {MIN_CRON_INTERVAL_MINUTES}분입니다.")


# ──────────────────────────────────────────────────────────────
# 그리드 / 이력
# ──────────────────────────────────────────────────────────────
def _resolve_exec_tech(
    db: Session, item: CheckMatrixItem, memo: Optional[dict[str, Optional[str]]] = None,
) -> Optional[str]:
    if memo is not None:
        key = str(item.id)
        if key not in memo:
            memo[key] = _resolve_exec_tech_raw(db, item)
        return memo[key]
    return _resolve_exec_tech_raw(db, item)


def _resolve_exec_tech_raw(db: Session, item: CheckMatrixItem) -> Optional[str]:
    """행이 실제로 어떤 기술로 실행되는지 — UI 배지(ExecTechBadge)용.

    "Deep Check/Addon" 같은 내부 소스 구현 용어 대신 사용자가 알아보는 실행 기술
    (k8s_api/kubectl/http/promql/snapshot/ssh_bash/ssh_python/ansible/manual) 을 노출한다.
    """
    if item.source_type == CheckMatrixSourceType.core_bundle:
        return "k8s_api"
    if item.source_type == CheckMatrixSourceType.manual:
        return "manual"
    if item.source_type == CheckMatrixSourceType.deep_check:
        from app.services.registered_checks.registry import REGISTRY
        entry = REGISTRY.get(item.source_ref or "")
        return entry[1].exec_tech if entry else None
    if item.source_type == CheckMatrixSourceType.addon:
        from app.services.checkers import EXEC_TECH
        return EXEC_TECH.get(item.source_ref or "")
    if item.source_type == CheckMatrixSourceType.batch_job:
        return _batch_job_exec_tech(db, item.source_ref or "")
    if item.source_type == CheckMatrixSourceType.playbook:
        return "ansible"
    return None


def _batch_job_exec_tech(db: Session, name: str) -> str:
    """이름이 같은 BatchJob 아무 1건으로 실행 기술을 추정 — 클러스터마다 스크립트 종류가
    갈릴 수 있으므로 "대표값"이다(정확한 값은 셀 런북에서 클러스터별로 다시 해석한다)."""
    job = db.query(BatchJob).filter(BatchJob.name == name).first()
    if job is None:
        return "ssh_bash"
    try:
        from app.services.batch_jobs import get_executor
        executor = get_executor(job.job_type)
        if executor is not None and not executor.requires_ssh:
            return "k8s_api"
    except Exception:  # noqa: BLE001
        pass
    if job.execution_mode == "script" and job.script_id:
        from app.models.executable_script import ExecutableScript
        script = db.query(ExecutableScript).filter(ExecutableScript.id == job.script_id).first()
        if script is not None and script.kind == "python":
            return "ssh_python"
        if script is not None and script.kind == "ansible_playbook":
            return "ansible"
    return "ssh_bash"


def _target_duplicate_map(
    db: Session, items: Iterable[CheckMatrixItem], *, tech_memo: Optional[dict[str, Optional[str]]] = None,
) -> dict[str, dict[str, Any]]:
    """``target_key`` 가 있는 활성 행을 묶어, 같은 대상을 2종 이상의 실행기술이 점검 중인
    그룹만 골라낸다(D-062). 같은 target_key 라도 exec_tech 가 전부 같으면(예: 수동 입력
    행 2개) "여러 기술이 중복 점검"이 아니므로 대상에서 제외한다.

    반환: item_id(str) → {"target_key", "duplicate_count"(자기 자신 제외 동료 수), "peers"}.
    """
    groups: dict[str, list[tuple[CheckMatrixItem, Optional[str]]]] = {}
    for it in items:
        if not it.enabled or not it.target_key:
            continue
        groups.setdefault(it.target_key, []).append((it, _resolve_exec_tech(db, it, tech_memo)))

    out: dict[str, dict[str, Any]] = {}
    for target_key, entries in groups.items():
        distinct_techs = {tech for _, tech in entries if tech}
        if len(distinct_techs) < 2:
            continue
        for it, tech in entries:
            peers = [
                {"item_id": str(peer.id), "name": peer.name, "exec_tech": peer_tech}
                for peer, peer_tech in entries
                if peer.id != it.id
            ]
            out[str(it.id)] = {
                "target_key": target_key,
                "duplicate_count": len(peers),
                "peers": peers,
            }
    return out


def _item_to_dict(
    db: Session, item: CheckMatrixItem, dup_map: Optional[dict[str, dict[str, Any]]] = None,
    *, tech_memo: Optional[dict[str, Optional[str]]] = None,
) -> dict[str, Any]:
    dup = (dup_map or {}).get(str(item.id))
    return {
        "id": str(item.id),
        "name": item.name,
        "description": item.description,
        "unit": item.unit,
        "source_type": item.source_type.value,
        "source_ref": item.source_ref,
        "category": item.category,
        "exec_tech": _resolve_exec_tech(db, item, tech_memo),
        # 값이 있으면 이 행 전용 설정(커스텀 카드) — 같은 종류의 다른 행과 공유하지 않는다.
        "definition_id": str(item.definition_id) if item.definition_id else None,
        "color": item.color,
        "is_system": item.is_system,
        "enabled": item.enabled,
        "sort_order": item.sort_order,
        "target_key": item.target_key,
        "affects_cluster_status": bool(getattr(item, "affects_cluster_status", False)),
        # dup 이 없으면 "같은 대상을 다른 기술로도 점검 중"인 경우가 아니라는 뜻 — 0/빈 목록.
        "target_duplicate_count": dup["duplicate_count"] if dup else 0,
        "target_peers": dup["peers"] if dup else [],
    }


def _latest_runs_by_cell(
    db: Session, *, item_id=None,
) -> dict[tuple[str, str], CheckMatrixRun]:
    """(item, cluster) 셀마다 가장 최근 수행 1건 — ``DISTINCT ON`` 한 번으로 모은다.

    결과 테이블(CheckMatrixResult)은 "판정이 나온 실행"만 갱신되므로, 실패·건너뜀이 이어지면
    그리드가 마지막 성공 값을 계속 보여 준다(어제 green 이 오늘도 green). 셀에 최근 수행 상태를
    같이 내려 "값은 오래됐고 최근 실행은 실패했다"를 화면이 구분하게 한다.
    """
    q = (
        db.query(CheckMatrixRun)
        .filter(CheckMatrixRun.trigger != CheckMatrixTrigger.manual_entry)
    )
    if item_id is not None:
        q = q.filter(CheckMatrixRun.item_id == item_id)
    rows = (
        q.distinct(CheckMatrixRun.item_id, CheckMatrixRun.cluster_id)
        .order_by(
            CheckMatrixRun.item_id, CheckMatrixRun.cluster_id, CheckMatrixRun.queued_at.desc(),
        )
        .all()
    )
    return {(str(r.item_id), str(r.cluster_id)): r for r in rows}


def _cell_run_fields(run: Optional[CheckMatrixRun]) -> dict[str, Any]:
    if run is None:
        return {"last_run_state": None, "last_run_at": None, "last_run_message": None, "last_run_id": None}
    at = run.finished_at or run.started_at or run.queued_at
    return {
        "last_run_state": run.run_state.value if run.run_state else None,
        "last_run_at": at.isoformat() if at else None,
        "last_run_message": (run.error or run.message or None),
        "last_run_id": str(run.id),
    }


def build_grid(db: Session, hidden_cluster_ids: Optional[Iterable[Any]] = None) -> dict[str, Any]:
    """``hidden_cluster_ids``: 테넌트 바인딩으로 이 사용자에게 가려진 클러스터(열·셀 모두 제외)."""
    items = (
        db.query(CheckMatrixItem)
        .order_by(CheckMatrixItem.sort_order.asc(), CheckMatrixItem.created_at.asc())
        .all()
    )
    clusters = db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all()
    if hidden_cluster_ids:
        hidden = {str(c) for c in hidden_cluster_ids}
        clusters = [c for c in clusters if str(c.id) not in hidden]

    # 60초 폴링 화면 — details(JSONB, 단계/명령 출력 발췌가 들어 있을 수 있음)는 읽지 않는다.
    result_by_cell: dict[tuple[str, str], Any] = {
        (str(r.item_id), str(r.cluster_id)): r
        for r in db.query(
            CheckMatrixResult.item_id, CheckMatrixResult.cluster_id, CheckMatrixResult.status,
            CheckMatrixResult.value, CheckMatrixResult.message, CheckMatrixResult.checked_at,
        ).all()
    }
    schedule_by_cell: dict[tuple[str, str], CheckMatrixSchedule] = {
        (str(s.item_id), str(s.cluster_id)): s for s in db.query(CheckMatrixSchedule).all()
    }
    run_by_cell = _latest_runs_by_cell(db)

    cells: dict[str, dict[str, dict[str, Any]]] = {}
    for item in items:
        row: dict[str, Any] = {}
        for cluster in clusters:
            key = (str(item.id), str(cluster.id))
            r = result_by_cell.get(key)
            if item.source_type == CheckMatrixSourceType.core_bundle:
                cron_expr = cluster.check_cron_expr
                schedule_enabled = bool(cron_expr) and cluster.check_cron_enabled
            else:
                sch = schedule_by_cell.get(key)
                cron_expr = sch.cron_expr if sch else None
                schedule_enabled = bool(sch and sch.enabled and sch.cron_expr)
            row[str(cluster.id)] = {
                # r 이 없으면 "미실행" — Addon.status 기본값(healthy) 등으로 오인 표시하지 않도록
                # status 를 None 으로 명시 내려보낸다(프론트에서 "—" 렌더).
                "status": r.status.value if r else None,
                "value": r.value if r else None,
                "message": r.message if r else None,
                "checked_at": r.checked_at.isoformat() if r and r.checked_at else None,
                "cron_expr": cron_expr,
                "schedule_enabled": schedule_enabled,
                "has_result": r is not None,
                **_cell_run_fields(run_by_cell.get(key)),
            }
        cells[str(item.id)] = row

    tech_memo: dict[str, Optional[str]] = {}
    dup_map = _target_duplicate_map(db, items, tech_memo=tech_memo)
    return {
        "items": [_item_to_dict(db, i, dup_map, tech_memo=tech_memo) for i in items],
        "clusters": [
            {
                "id": str(c.id), "name": c.name, "check_cron_expr": c.check_cron_expr,
                "check_cron_enabled": c.check_cron_enabled,
                # cluster_status_service.recompute() 가 기록한 종합 상태 — 여기선 저장된 값만
                # 읽는다(매트릭스가 60초마다 폴링하는 화면이라 매번 재집계하면 비용이 크다).
                # 원인까지 필요하면 GET /clusters/{id}/status-breakdown.
                "status": c.status.value if c.status else None,
            }
            for c in clusters
        ],
        "cells": cells,
        # 화면이 cron 을 사람 말로 풀고 "다음 실행" 을 계산할 때 쓰는 기준 시간대(디스패처와 동일).
        "timezone": getattr(_resolve_tz(), "key", "Asia/Seoul"),
    }


def item_detail(
    db: Session, item_id, hidden_cluster_ids: Optional[Iterable[Any]] = None,
) -> Optional[dict[str, Any]]:
    """항목 상세(``/checks/:itemId``, R-4 6차 라운드 4단계) — 이 항목 하나의 클러스터별 cron/최근
    결과를 모은다. ``build_grid()`` 와 같은 셀 계산 규칙을 항목 하나로 좁힌 lean 버전."""
    item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == item_id).first()
    if item is None:
        return None

    # 이 항목의 target_key 를 공유하는 행들만 좁혀서 중복 판정 — build_grid() 처럼 전체를
    # 다시 훑을 필요 없다(item_detail 은 항목 하나짜리 lean 조회).
    dup_map: dict[str, dict[str, Any]] = {}
    if item.target_key:
        peers_qs = (
            db.query(CheckMatrixItem)
            .filter(CheckMatrixItem.target_key == item.target_key)
            .all()
        )
        dup_map = _target_duplicate_map(db, peers_qs)

    clusters = db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all()
    if hidden_cluster_ids:
        hidden = {str(c) for c in hidden_cluster_ids}
        clusters = [c for c in clusters if str(c.id) not in hidden]
    run_by_cluster = {
        cid: r for (_iid, cid), r in _latest_runs_by_cell(db, item_id=item_id).items()
    }
    result_by_cluster = {
        str(r.cluster_id): r
        for r in db.query(CheckMatrixResult).filter(CheckMatrixResult.item_id == item_id).all()
    }
    schedule_by_cluster = {
        str(s.cluster_id): s
        for s in db.query(CheckMatrixSchedule).filter(CheckMatrixSchedule.item_id == item_id).all()
    }

    cells = []
    for cluster in clusters:
        r = result_by_cluster.get(str(cluster.id))
        if item.source_type == CheckMatrixSourceType.core_bundle:
            cron_expr = cluster.check_cron_expr
            schedule_enabled = bool(cron_expr) and cluster.check_cron_enabled
        else:
            sch = schedule_by_cluster.get(str(cluster.id))
            cron_expr = sch.cron_expr if sch else None
            schedule_enabled = bool(sch and sch.enabled and sch.cron_expr)
        cells.append({
            "cluster_id": str(cluster.id),
            "cluster_name": cluster.name,
            "status": r.status.value if r else None,
            "value": r.value if r else None,
            "message": r.message if r else None,
            "checked_at": r.checked_at.isoformat() if r and r.checked_at else None,
            "cron_expr": cron_expr,
            "schedule_enabled": schedule_enabled,
            **_cell_run_fields(run_by_cluster.get(str(cluster.id))),
        })

    return {"item": _item_to_dict(db, item, dup_map), "cells": cells}


def get_cell_history(db: Session, item_id, cluster_id, days: int = 30) -> dict[str, Any]:
    cutoff = datetime.utcnow() - timedelta(days=days)
    logs = (
        db.query(CheckMatrixResultLog)
        .filter(
            CheckMatrixResultLog.item_id == item_id,
            CheckMatrixResultLog.cluster_id == cluster_id,
            CheckMatrixResultLog.checked_at >= cutoff,
        )
        .order_by(asc(CheckMatrixResultLog.checked_at))
        .all()
    )
    points = [
        {"checked_at": l.checked_at.isoformat(), "status": l.status.value, "value": l.value}
        for l in logs
    ]
    changes: list[dict[str, Any]] = []
    prev_status: Optional[StatusEnum] = None
    for l in logs:
        if l.status != prev_status:
            changes.append({
                "checked_at": l.checked_at.isoformat(),
                "status": l.status.value,
                "message": l.message,
            })
            prev_status = l.status
    return {"points": points, "changes": list(reversed(changes))}


# ──────────────────────────────────────────────────────────────
# 결과 upsert(레이스 방지: ON CONFLICT DO UPDATE) + 이력 append
# ──────────────────────────────────────────────────────────────
_RUN_ONLY_DETAIL_KEYS = frozenset({"_steps", "_commands", "_runbook", "_step_plan", "_log", "_definition_id"})


def _upsert_result(
    db: Session,
    item_id,
    cluster_id,
    status: StatusEnum,
    value: Optional[float],
    message: Optional[str],
    details: Optional[dict],
    checked_at: Optional[datetime] = None,
) -> None:
    checked_at = checked_at or datetime.utcnow()
    # 단계/명령 출력·런북 스냅샷은 수행 로그(CheckMatrixRun.details)에만 둔다 — 결과 테이블과
    # append-only 이력에 매번 복제하면 셀 1개당 수십 KB 씩 쌓인다.
    if isinstance(details, dict):
        details = {k: v for k, v in details.items() if k not in _RUN_ONLY_DETAIL_KEYS}
    stmt = pg_insert(CheckMatrixResult).values(
        id=uuid.uuid4(),
        item_id=item_id,
        cluster_id=cluster_id,
        status=status,
        value=value,
        message=message,
        details=details,
        checked_at=checked_at,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=["item_id", "cluster_id"],
        set_={
            "status": status,
            "value": value,
            "message": message,
            "details": details,
            "checked_at": checked_at,
        },
    )
    db.execute(stmt)
    db.add(CheckMatrixResultLog(
        item_id=item_id, cluster_id=cluster_id, status=status,
        value=value, message=message, details=details, checked_at=checked_at,
    ))


def record_manual_entry(
    db: Session, item_id, cluster_id, status: StatusEnum,
    value: Optional[float], message: Optional[str],
    *, triggered_by: Optional[str] = None,
) -> None:
    """수동 입력 — 값 기록과 함께 '누가 언제 무엇을 넣었는지'를 실행 로그에도 남긴다.
    자동 점검과 수동 입력을 같은 로그 뷰에서 함께 추적할 수 있어야 하기 때문이다."""
    now = datetime.utcnow()
    _upsert_result(db, item_id, cluster_id, status, value, message, details=None, checked_at=now)
    db.add(CheckMatrixRun(
        item_id=item_id,
        cluster_id=cluster_id,
        trigger=CheckMatrixTrigger.manual_entry,
        triggered_by=triggered_by,
        run_state=CheckMatrixRunState.success,
        status=status,
        value=value,
        message=message,
        details={"_manual": True},
        duration_ms=0,
        queued_at=now,
        started_at=now,
        finished_at=now,
    ))
    db.commit()
    _maybe_recompute_cluster(db, item_id, cluster_id)


def _maybe_recompute_cluster(db: Session, item_id, cluster_id) -> None:
    """클러스터 상태 반영(opt-in)을 켠 행이면 결과가 바뀐 직후 종합 상태를 다시 계산한다."""
    try:
        item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == item_id).first()
        if item is None or not item.affects_cluster_status:
            return
        from app.services import cluster_status_service
        cluster_status_service.recompute(db, cluster_id)
    except Exception:  # noqa: BLE001 — 상태 재계산 실패가 결과 기록을 되돌리면 안 된다
        db.rollback()
        logger.exception("check-matrix: cluster status recompute failed item=%s cluster=%s", item_id, cluster_id)


def project_core_bundle_result(db: Session, cluster: Cluster, log: Any) -> None:
    """DailyChecker 가 커밋한 DailyCheckLog 에서 API 응답시간을 core_bundle 행에 투영."""
    item = (
        db.query(CheckMatrixItem)
        .filter(CheckMatrixItem.source_type == CheckMatrixSourceType.core_bundle)
        .first()
    )
    if item is None:
        return
    value = float(log.api_server_response_time_ms) if log.api_server_response_time_ms is not None else None
    message = f"API 서버 응답시간 {value:.0f}ms" if value is not None else "API 서버 응답 없음"
    _upsert_result(
        db, item.id, cluster.id, log.api_server_status, value, message,
        log.api_server_details, checked_at=log.checked_at,
    )
    db.commit()


# ──────────────────────────────────────────────────────────────
# 논리 키 → 클러스터별 실제 인스턴스 해석 + 실행
# ──────────────────────────────────────────────────────────────
def _dedicated_definition_ids(db: Session):
    """어떤 매트릭스 행이 "자기 전용"으로 물고 있는 정의 id 들 (스칼라 서브쿼리).

    check_type 기반의 공유 해석이 남의 행 전용 정의를 잘못 집지 않도록 제외하는 데 쓴다.
    """
    return (
        select(CheckMatrixItem.definition_id)
        .where(CheckMatrixItem.definition_id.isnot(None))
        .scalar_subquery()
    )


def _resolve_deep_check_definition(db: Session, check_type: str, cluster_id) -> Optional[DeepCheckDefinition]:
    """check_type 공유 해석 — 클러스터 전용 정의 우선, 없으면 글로벌 정의로 fallback.

    행 전용 정의(CheckMatrixItem.definition_id 가 가리키는 정의)와 그 파생본(parent_id 가
    있는 클러스터 오버라이드)은 제외한다 — 같은 check_type 이라도 다른 행의 설정이므로.
    """
    dedicated = _dedicated_definition_ids(db)
    base = db.query(DeepCheckDefinition).filter(
        DeepCheckDefinition.check_type == check_type,
        DeepCheckDefinition.parent_id.is_(None),
        DeepCheckDefinition.id.notin_(dedicated),
    )
    # 같은 범위에 정의가 여럿이면(운영 점검 화면의 "복제" 등) 가장 먼저 만든 것을 일관되게 고른다
    # — 정렬 없는 .first() 는 쿼리마다 다른 행을 집을 수 있다.
    order = (DeepCheckDefinition.created_at.asc(), DeepCheckDefinition.id.asc())
    d = base.filter(DeepCheckDefinition.cluster_id == cluster_id).order_by(*order).first()
    if d is not None:
        return d
    return base.filter(DeepCheckDefinition.cluster_id.is_(None)).order_by(*order).first()


def resolve_definition_for_item(
    db: Session, item: CheckMatrixItem, cluster_id,
) -> Optional[DeepCheckDefinition]:
    """이 행(item)이 이 클러스터에서 실제로 실행할 deep_check 정의.

    - 행 전용 정의(``item.definition_id``)가 있으면 그 계보 안에서만 해석한다:
      그 정의를 parent 로 하는 클러스터 오버라이드가 있으면 그것, 없으면 전용 정의 자신.
    - 없으면 예전과 동일한 check_type 공유 해석(클러스터 전용 → 글로벌).
    """
    if getattr(item, "definition_id", None):
        base = (
            db.query(DeepCheckDefinition)
            .filter(DeepCheckDefinition.id == item.definition_id)
            .first()
        )
        if base is not None:
            override = (
                db.query(DeepCheckDefinition)
                .filter(
                    DeepCheckDefinition.parent_id == base.id,
                    DeepCheckDefinition.cluster_id == cluster_id,
                )
                .first()
            )
            return override or base
    return _resolve_deep_check_definition(db, item.source_ref or "", cluster_id)


def _resolve_addon(db: Session, addon_type: str, cluster_id) -> Optional[Addon]:
    return (
        db.query(Addon)
        .filter(Addon.type == addon_type, Addon.cluster_id == cluster_id)
        .first()
    )


def _resolve_batch_job(db: Session, name: str, cluster_id) -> Optional[BatchJob]:
    """D-066 — source_ref 는 BatchJob.name(논리 키), addon.type 과 동일 패턴으로
    이 클러스터에 같은 이름의 잡이 있는지 해석한다. 여러 클러스터에 같은 이름의 잡을
    등록해 두면(관리서버/운영 표준화) 한 행이 여러 열에서 각자 실행된다."""
    return (
        db.query(BatchJob)
        .filter(BatchJob.name == name, BatchJob.cluster_id == cluster_id)
        .first()
    )


def _resolve_playbook(db: Session, name: str, cluster_id) -> Optional[Playbook]:
    """D-066 — source_ref 는 Playbook.name(논리 키). 위 _resolve_batch_job 과 동일 패턴."""
    return (
        db.query(Playbook)
        .filter(Playbook.name == name, Playbook.cluster_id == cluster_id)
        .first()
    )


# ──────────────────────────────────────────────────────────────
# 등록 마법사 — 실행 기술별 카탈로그 / 저장 전 테스트 / 신규 deep_check 정의 자동 생성
# ──────────────────────────────────────────────────────────────
def named_values(values: Optional[dict[str, Any]]) -> list[dict[str, Any]]:
    """``{name: value}`` → ``[{"name", "value"}]`` — 응답 키 camelCase 변환 면역.

    프론트 axios 인터셉터가 응답 JSON 의 **키** 를 camelCase 로 바꾸므로, 필드명을 dict 키로
    내려보내면 ``label_selector`` 가 ``labelSelector`` 가 되어 폼이 값을 못 찾고 기본값으로
    채운 뒤 저장 시 운영 값을 덮어썼다. 이름을 값 자리에 둔다(런북 inputs 와 같은 패턴).
    """
    return [{"name": str(k), "value": v} for k, v in (values or {}).items()]


def list_catalog(db: Session) -> dict[str, Any]:
    """등록 마법사용 카탈로그 — "실행 기술 선택 → 그 기술의 점검 종류 목록"을 API 하나로.

    프론트가 exec_tech 별 종류를 하드코딩(예: 예전 ADDON_TYPE_OPTIONS)하지 않도록,
    deep_check(REGISTRY)·addon(CHECKER_REGISTRY)·batch_job(BatchJob 행)·playbook(Playbook 행)·
    manual 을 한 목록으로 합쳐 돌려준다. core_bundle 은 시스템 전용이라 제외한다.
    """
    from app.services.checkers import CHECKER_REGISTRY, EXEC_TECH
    from app.services.registered_checks.registry import list_check_types

    items: list[dict[str, Any]] = []
    for ct in list_check_types():
        items.append({
            "source_type": "deep_check",
            "source_ref": ct["check_type"],
            "display_name": ct["display_name"],
            "description": ct["description"],
            "category": ct["category"],
            "exec_tech": ct["exec_tech"],
            "threshold_fields": ct["threshold_fields"],
            "param_fields": ct["param_fields"],
            "default_thresholds": ct["default_thresholds"],
            "default_params": ct["default_params"],
            "default_threshold_values": named_values(ct["default_thresholds"]),
            "default_param_values": named_values(ct["default_params"]),
            "seed_default": ct["seed_default"],
            # deep_check 는 행 전용 정의(CheckMatrixItem.definition_id)를 붙일 수 있어
            # 같은 종류로 설정이 다른 카드를 여러 장 만들 수 있다.
            "supports_dedicated": True,
        })

    for addon_type in CHECKER_REGISTRY:
        items.append({
            "source_type": "addon",
            "source_ref": addon_type,
            "display_name": _ADDON_LABELS.get(addon_type, addon_type),
            "description": _ADDON_DESCRIPTIONS.get(addon_type, ""),
            "category": _ADDON_CATEGORIES.get(addon_type),
            "exec_tech": EXEC_TECH.get(addon_type),
            "threshold_fields": [],
            "param_fields": [],
            "default_thresholds": {},
            "default_params": {},
            "seed_default": True,
            "supports_dedicated": False,
        })

    # D-066 — BatchJob(SSH bash/python)/Playbook(Ansible) 은 deep_check/addon 처럼 "타입
    # 레지스트리"가 없다(이미 클러스터별로 존재하는 구체적인 잡/플레이북 행). 그래서 카탈로그는
    # 실제 등록된 행에서 파생한다 — 여러 클러스터에 같은 이름으로 등록돼 있으면 이름 1개당
    # 카탈로그 항목 1개(문서상 "논리 키"), 실제 실행 대상은 셀 실행 시점에 이름×클러스터로
    # 다시 해석된다(_resolve_batch_job/_resolve_playbook, addon.type 과 동일 사고).
    batch_job_names: dict[str, str] = {}
    for name, description in (
        db.query(BatchJob.name, BatchJob.description).order_by(BatchJob.name.asc())
    ):
        batch_job_names.setdefault(name, description or "")
    for name, description in batch_job_names.items():
        items.append({
            "source_type": "batch_job",
            "source_ref": name,
            "display_name": name,
            "description": description or "등록된 배치잡(SSH bash/python) — 클러스터별 실제 잡 설정은 /batch-jobs 화면에서 관리합니다.",
            "category": None,
            "exec_tech": _batch_job_exec_tech(db, name),
            "threshold_fields": [],
            "param_fields": [],
            "default_thresholds": {},
            "default_params": {},
            "seed_default": True,
            "supports_dedicated": False,
        })

    playbook_names: dict[str, str] = {}
    for name, description in (
        db.query(Playbook.name, Playbook.description).order_by(Playbook.name.asc())
    ):
        playbook_names.setdefault(name, description or "")
    for name, description in playbook_names.items():
        items.append({
            "source_type": "playbook",
            "source_ref": name,
            "display_name": name,
            "description": description or "등록된 플레이북(Ansible) — 클러스터별 실제 플레이북 설정은 /playbooks 화면에서 관리합니다.",
            "category": None,
            "exec_tech": "ansible",
            "threshold_fields": [],
            "param_fields": [],
            "default_thresholds": {},
            "default_params": {},
            "seed_default": True,
            "supports_dedicated": False,
        })

    items.append({
        "source_type": "manual",
        "source_ref": None,
        "display_name": "수동 입력",
        "description": "자동 실행 없이 값을 직접 입력합니다 (예: 아직 연동이 없는 장비/외부 시스템).",
        "category": None,
        "exec_tech": "manual",
        "threshold_fields": [],
        "param_fields": [],
        "default_thresholds": {},
        "default_params": {},
        "seed_default": True,
        "supports_dedicated": False,
    })

    # "정해진 카드" 밖으로 나가는 길 — 실행 기술별로 운영자가 그 자리에서 새로 만들 수 있는
    # 것들. 프론트가 하드코딩하지 않도록 카탈로그가 함께 알려준다(exec_techs 와 같은 취지).
    creatable = [
        {
            "exec_tech": "ansible",
            "kind": "new_playbook",
            "label": "새 플레이북 만들어 등록",
            "description": (
                "내가 작성한 Ansible Playbook(YAML)을 등록하고 선택한 클러스터에서 "
                "점검으로 실행합니다 — 파일을 붙여넣거나 라이브러리에서 불러올 수 있습니다."
            ),
        },
    ]
    # 커스텀(템플릿형) deep check — 같은 종류로 대상만 바꿔 카드를 여러 장 만드는 용도라
    # "새로 만들기" 선택지로도 함께 노출한다(kind 목록에서 찾지 않아도 되게).
    for ct in list_check_types():
        if not ct["seed_default"]:
            creatable.append({
                "exec_tech": ct["exec_tech"],
                "kind": "custom_check",
                "source_type": "deep_check",
                "source_ref": ct["check_type"],
                "label": f"{ct['display_name']} — 새로 만들기",
                "description": ct["description"],
            })

    exec_techs = sorted({i["exec_tech"] for i in items if i["exec_tech"]})
    exec_techs = sorted(set(exec_techs) | {c["exec_tech"] for c in creatable if c["exec_tech"]})
    return {"exec_techs": exec_techs, "items": items, "creatable": creatable}


def _preview_log(payload: dict[str, Any]) -> str:
    """미리 실행 결과를 사람이 읽을 로그 텍스트로 — "실행에는 항상 상세 로그" 원칙.

    체커마다 details 의 모양이 달라 공통 파서를 둘 수 없으므로, 단계 트레이스가 있으면
    타임라인으로 먼저 풀고 나머지 details 는 그대로 JSON 으로 덧붙인다.
    """
    import json as _json

    lines: list[str] = []
    status = payload.get("status")
    if status:
        lines.append(f"[status] {status}")
    if payload.get("message"):
        lines.append(f"[message] {payload['message']}")
    if payload.get("duration_ms") is not None:
        lines.append(f"[duration] {payload['duration_ms']}ms")
    for step in payload.get("step_plan") or []:
        if isinstance(step, dict):
            lines.append(f"[step] {step.get('label') or step.get('id')} — {step.get('status', '')}".rstrip(" —"))
    details = payload.get("details")
    if details:
        lines.append("[details]")
        try:
            lines.append(_json.dumps(details, ensure_ascii=False, indent=2, default=str))
        except (TypeError, ValueError):
            lines.append(str(details))
    return "\n".join(lines)


def preview_item(
    db: Session,
    source_type: CheckMatrixSourceType,
    source_ref: Optional[str],
    cluster_id,
    *,
    thresholds: Optional[dict[str, Any]] = None,
    params: Optional[dict[str, Any]] = None,
    config: Optional[dict[str, Any]] = None,
    playbook_content: Optional[str] = None,
    inventory_id: Optional[Any] = None,
    extra_vars: Optional[dict[str, Any]] = None,
    tags: Optional[str] = None,
    check_mode: bool = True,
    item: Optional[CheckMatrixItem] = None,
) -> dict[str, Any]:
    """저장 전 1회 실행 — 등록 마법사의 "테스트" 단계. 아무것도 영속화하지 않는다.

    ``item`` 을 주면(항목 상세의 "미리 실행") 그 행이 이 클러스터에서 실제로 쓸 정의의
    임계값/파라미터를 기본으로 깐다 — 화면이 "지금 설정으로 1회 실행" 이라고 말하는데
    점검 종류의 기본값으로 돌면 결과가 거짓이 된다. 호출부가 넘긴 값은 그 위에 덮는다.
    """
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if cluster is None:
        raise ValueError("클러스터를 찾을 수 없습니다.")
    if item is not None and source_type == CheckMatrixSourceType.deep_check:
        effective = resolve_definition_for_item(db, item, cluster.id)
        if effective is not None:
            thresholds = {**(effective.thresholds or {}), **(thresholds or {})}
            params = {**(effective.params or {}), **(params or {})}

    if source_type == CheckMatrixSourceType.deep_check:
        from app.services.registered_checks.registry import REGISTRY
        if not source_ref or source_ref not in REGISTRY:
            raise ValueError(f"알 수 없는 check_type: {source_ref}")
        from app.services.check_definition_runner import DeepCheckService
        out = DeepCheckService(db).run_check_type_once(
            source_ref, cluster=cluster, thresholds=thresholds, params=params,
            in_cluster=False, persist=False,
        )
        return {**out, "log": _preview_log(out)}

    if source_type == CheckMatrixSourceType.addon:
        from app.services.checkers import CHECKER_REGISTRY
        if not source_ref or source_ref not in CHECKER_REGISTRY:
            raise ValueError(f"알 수 없는 addon type: {source_ref}")
        from app.services.health_checker import HealthChecker
        result = HealthChecker(db).preview_addon_check(cluster, source_ref, config)
        out = {
            "status": result.status.value,
            "message": result.message,
            "details": result.details,
            "duration_ms": result.response_time,
        }
        return {**out, "log": _preview_log(out)}

    if source_type == CheckMatrixSourceType.playbook and not source_ref:
        # 마법사에서 방금 작성한(아직 저장 전인) 플레이북 본문을 그대로 1회 실행한다.
        # 기본은 ansible --check (dry-run) — 등록 전 테스트가 운영을 바꾸면 안 되므로,
        # 실제 적용 실행은 호출부가 check_mode=False 로 명시해야 한다.
        return preview_playbook_content(
            db, cluster,
            content=playbook_content or "",
            inventory_id=inventory_id,
            extra_vars=extra_vars,
            tags=tags,
            check_mode=check_mode,
        )

    if source_type in (CheckMatrixSourceType.batch_job, CheckMatrixSourceType.playbook):
        # SSH bash/python·Ansible 은 deep_check/addon 과 달리 부작용이 있을 수 있는 실제
        # 운영 스크립트다(읽기 전용 점검이 아님) — "테스트" 단계에서 실제로 돌리면 등록
        # 마법사를 여는 것만으로 운영 변경이 나갈 위험이 있어, 여기서는 미리 실행하지 않는다.
        label = "배치잡" if source_type == CheckMatrixSourceType.batch_job else "플레이북"
        message = (
            f"{label}은 안전을 위해 등록 전 미리보기에서 실행하지 않습니다 — "
            "이미 존재하는 항목을 매트릭스에 연결할 뿐이니 '적용' 후 셀에서 실행해 확인하세요."
        )
        # 실행하지 않았으므로 "정상" 이라고 말하면 안 된다 — pending + skipped 로 구분한다.
        return {
            "status": "pending",
            "skipped": True,
            "message": message,
            "details": None,
            "duration_ms": 0,
            "log": f"[skipped] {message}",
        }

    raise ValueError("manual/core_bundle 항목은 미리 실행할 수 없습니다.")


def preview_playbook_content(
    db: Session,
    cluster: Cluster,
    *,
    content: str,
    inventory_id: Optional[Any] = None,
    extra_vars: Optional[dict[str, Any]] = None,
    tags: Optional[str] = None,
    check_mode: bool = True,
) -> dict[str, Any]:
    """작성 중인 Playbook YAML 을 대상 클러스터에 1회 실행(기본 dry-run)하고 전체 로그를 돌려준다.

    인벤토리는 (1) 지정한 인벤토리 → (2) 클러스터 기본 인벤토리 → (3) K8s API 노드 목록
    순으로 해석한다(``playbook_service`` 의 실제 실행 경로와 같은 우선순위).
    """
    from app.models.ansible_assets import AnsibleInventory
    from app.services.playbook_executor import run_playbook

    if not (content or "").strip():
        raise ValueError("플레이북 내용(YAML)이 비어 있습니다.")

    inventory_content = None
    inventory_label = "K8s 노드 목록(동적)"
    inv = None
    if inventory_id:
        inv = (
            db.query(AnsibleInventory)
            .filter(AnsibleInventory.id == inventory_id, AnsibleInventory.cluster_id == cluster.id)
            .first()
        )
    if inv is None:
        inv = (
            db.query(AnsibleInventory)
            .filter(
                AnsibleInventory.cluster_id == cluster.id,
                AnsibleInventory.is_default.is_(True),
            )
            .first()
        )
    if inv is not None:
        inventory_content = inv.content
        inventory_label = f"인벤토리 «{inv.name}»"

    inventory_hosts = None
    if inventory_content is None:
        try:
            from app.services import playbook_service
            inventory_hosts = playbook_service.cluster_node_hosts(cluster) or None
        except Exception as e:  # noqa: BLE001 — 노드 목록 해석 실패도 로그로만 남기고 진행
            logger.warning("playbook preview: 노드 목록 해석 실패 (%s)", e)

    result = run_playbook(
        playbook_content=content,
        inventory_content=inventory_content,
        inventory_hosts=inventory_hosts,
        extra_vars=extra_vars or None,
        tags=tags or None,
        check_mode=check_mode,
    )
    header = [
        f"[cluster] {cluster.name}",
        f"[inventory] {inventory_label}",
        f"[mode] {'check (dry-run)' if check_mode else 'apply (실제 실행)'}",
        f"[status] {result.status}",
        f"[message] {result.message}",
        f"[duration] {result.duration_ms}ms",
        "",
    ]
    return {
        "status": result.status,
        "message": result.message,
        "details": {"stats": result.stats, "check_mode": check_mode},
        "duration_ms": result.duration_ms,
        "log": "\n".join(header) + (result.raw_output or "(출력 없음)"),
    }


def ensure_deep_check_definition(
    db: Session,
    check_type: str,
    thresholds: Optional[dict[str, Any]] = None,
    params: Optional[dict[str, Any]] = None,
) -> tuple[DeepCheckDefinition, bool]:
    """**공유** 글로벌 정의가 아직 없으면 등록 마법사가 입력한 값으로 새로 만든다.

    이미 있으면(자동 시드된 기본 타입 포함) 손대지 않는다 — 기존 운영 값을 조용히
    덮어쓰지 않기 위해서다. 반환값의 두 번째 요소가 True 면 이번에 새로 만든 것.

    다른 행이 전용으로 물고 있는 정의(와 그 파생본)는 "이미 있음"으로 치지 않는다 —
    그것을 공유 정의로 오인하면 이 행은 자기 정의 없이 남아 셀이 계속 건너뛰게 된다.
    """
    existing = (
        db.query(DeepCheckDefinition)
        .filter(
            DeepCheckDefinition.check_type == check_type,
            DeepCheckDefinition.cluster_id.is_(None),
            DeepCheckDefinition.parent_id.is_(None),
            DeepCheckDefinition.id.notin_(_dedicated_definition_ids(db)),
        )
        .order_by(DeepCheckDefinition.created_at.asc(), DeepCheckDefinition.id.asc())
        .first()
    )
    if existing is not None:
        return existing, False

    from app.services.registered_checks.registry import REGISTRY
    entry = REGISTRY.get(check_type)
    if entry is None:
        raise ValueError(f"알 수 없는 check_type: {check_type}")
    spec = entry[1]
    definition = DeepCheckDefinition(
        cluster_id=None,
        check_type=check_type,
        name=spec.display_name,
        description=spec.description,
        enabled=getattr(spec, "default_enabled", True),
        thresholds={**spec.default_thresholds, **(thresholds or {})},
        params={**spec.default_params, **(params or {})},
    )
    db.add(definition)
    db.flush()
    return definition, True


def create_dedicated_definition(
    db: Session,
    check_type: str,
    *,
    name: str,
    description: Optional[str] = None,
    thresholds: Optional[dict[str, Any]] = None,
    params: Optional[dict[str, Any]] = None,
) -> DeepCheckDefinition:
    """행(카드) 전용 deep_check 정의를 새로 만든다 — 커스텀 카드의 뼈대.

    ``ensure_deep_check_definition`` 이 "check_type 당 1개의 공유 정의"를 보장하는 것과 달리,
    이쪽은 **항상 새 정의**를 만든다. 호출부(라우터)가 만들어진 정의를
    ``CheckMatrixItem.definition_id`` 에 물려 주면, 같은 점검 종류로 설정이 다른 카드를
    몇 장이든 만들 수 있다(예: custom_http 로 "사내포털 프로브" / "객체스토리지 프로브").
    """
    from app.services.registered_checks.registry import REGISTRY

    entry = REGISTRY.get(check_type)
    if entry is None:
        raise ValueError(f"알 수 없는 check_type: {check_type}")
    spec = entry[1]
    definition = DeepCheckDefinition(
        cluster_id=None,
        check_type=check_type,
        name=(name or spec.display_name)[:150],
        description=description or spec.description,
        enabled=True,
        thresholds={**spec.default_thresholds, **(thresholds or {})},
        params={**spec.default_params, **(params or {})},
    )
    db.add(definition)
    db.flush()
    return definition


def item_source_config(db: Session, item: CheckMatrixItem) -> dict[str, Any]:
    """행의 실행 설정(임계값/파라미터)을 편집 폼이 그릴 수 있는 형태로 돌려준다.

    "기본 등록 카드도 설정을 확인·수정할 수 있어야 한다"는 요건의 조회 쪽 — 매트릭스 셀을
    거치지 않고 항목 자체(행 = 전 클러스터 기준값)를 편집하기 위한 것이다.
    ``dedicated`` 가 False 면 이 값은 같은 check_type 의 다른 행과 공유된다(수정 시 전파).
    """
    out: dict[str, Any] = {
        "item_id": str(item.id),
        "source_type": item.source_type.value,
        "source_ref": item.source_ref,
        "editable": False,
        "dedicated": bool(item.definition_id),
        "definition_id": str(item.definition_id) if item.definition_id else None,
        "threshold_fields": [],
        "param_fields": [],
        "thresholds": {},
        "params": {},
        "threshold_values": [],
        "param_values": [],
        "shared": False,
        "note": None,
    }
    if item.source_type != CheckMatrixSourceType.deep_check:
        out["note"] = (
            "이 실행 방식은 항목 화면에서 직접 편집할 설정이 없습니다 — "
            "애드온은 대시보드, 배치잡은 /batch-jobs, 플레이북은 /playbooks 에서 관리합니다."
        )
        return out

    from app.services.registered_checks.registry import REGISTRY, list_check_types

    entry = REGISTRY.get(item.source_ref or "")
    if entry is None:
        out["note"] = f"알 수 없는 점검 종류입니다: {item.source_ref}"
        return out
    catalog = {c["check_type"]: c for c in list_check_types()}
    ct = catalog.get(item.source_ref or "", {})
    spec = entry[1]

    definition = None
    if item.definition_id:
        definition = (
            db.query(DeepCheckDefinition)
            .filter(DeepCheckDefinition.id == item.definition_id)
            .first()
        )
    if definition is None:
        definition = _resolve_deep_check_definition(db, item.source_ref or "", None)

    out["editable"] = True
    out["threshold_fields"] = ct.get("threshold_fields", [])
    out["param_fields"] = ct.get("param_fields", [])
    thresholds = {**spec.default_thresholds, **((definition.thresholds if definition else None) or {})}
    params = {**spec.default_params, **((definition.params if definition else None) or {})}
    out["thresholds"] = thresholds
    out["params"] = params
    # 화면은 이쪽을 읽는다 — dict 키는 응답 변환에서 camelCase 로 바뀌기 때문(named_values 참고).
    out["threshold_values"] = named_values(thresholds)
    out["param_values"] = named_values(params)
    # 공유 정의를 고치면 같은 점검 종류의 다른 행 전체(= 전 클러스터)에 퍼진다 — 화면이 이를
    # 경고하고, 권한이 없으면 "이 항목 전용으로 분리" 만 허용하도록 알려준다.
    out["shared"] = definition is not None and not item.definition_id
    out["definition_id"] = str(definition.id) if definition else None
    out["definition_name"] = definition.name if definition else None
    if definition is None:
        out["note"] = "아직 점검 정의가 없습니다 — 저장하면 이 항목 전용 정의로 새로 만듭니다."
    elif not item.definition_id:
        out["note"] = (
            f"이 설정은 `{item.source_ref}` 를 쓰는 다른 항목과 공유됩니다 — "
            "이 항목만 다르게 쓰려면 '이 항목 전용 설정으로 분리'를 켜고 저장하세요."
        )
    return out


def coerce_spec_values(
    fields, values: Optional[dict[str, Any]], *, group: str, ref: Optional[str],
) -> dict[str, Any]:
    """폼 값(문자열이든 이미 타입이 맞든)을 spec 필드 타입으로 강제하고 모르는 키는 거부한다.

    예전엔 키 이름만 확인해서 int 필드에 "abc" 가 그대로 저장됐다가 실행 시점에야 실패했다.
    빈 값/None 은 "기본값으로" — 결과 dict 에서 뺀다.
    """
    types = {f.name: f.type for f in fields}
    out: dict[str, Any] = {}
    for k, v in (values or {}).items():
        if k not in types:
            raise ValueError(f"`{ref}` 에 없는 {group} 필드: {k}")
        if v is None:
            continue
        if isinstance(v, str):
            coerced = _coerce_field_value(v, types[k])
        elif types[k] == "int" and isinstance(v, (int, float)) and not isinstance(v, bool):
            coerced = int(v)
        elif types[k] == "float" and isinstance(v, (int, float)) and not isinstance(v, bool):
            coerced = float(v)
        else:
            coerced = v
        if coerced is not None:
            out[k] = coerced
    return out


def update_item_source_config(
    db: Session,
    item: CheckMatrixItem,
    *,
    thresholds: Optional[dict[str, Any]] = None,
    params: Optional[dict[str, Any]] = None,
    dedicated: bool = False,
) -> dict[str, Any]:
    """행의 임계값/파라미터를 저장한다. ``dedicated`` 면 이 행 전용 정의로 분리(copy-on-write).

    분리 시 기존 공유 정의는 손대지 않고 값을 복제한 새 정의를 만들어 행에 물린다 —
    같은 점검 종류를 쓰는 다른 행이 영향을 받지 않는다.
    """
    if item.source_type != CheckMatrixSourceType.deep_check:
        raise ValueError("임계값/파라미터 편집은 자동 점검(등록된 점검 종류) 항목에서만 가능합니다.")
    from app.services.registered_checks.registry import REGISTRY

    entry = REGISTRY.get(item.source_ref or "")
    if entry is None:
        raise ValueError(f"알 수 없는 check_type: {item.source_ref}")
    spec = entry[1]
    thresholds = coerce_spec_values(spec.threshold_fields, thresholds, group="thresholds", ref=item.source_ref)
    params = coerce_spec_values(spec.param_fields, params, group="params", ref=item.source_ref)

    definition = None
    if item.definition_id:
        definition = (
            db.query(DeepCheckDefinition)
            .filter(DeepCheckDefinition.id == item.definition_id)
            .first()
        )
    # 전용 정의를 못 찾았으면(=아직 없거나 삭제돼 FK 가 NULL 로 풀린 경우) 공유 정의를 본다.
    # 이때는 반드시 "공유"로 취급해야 남의 행과 같이 쓰는 정의를 조용히 덮어쓰지 않는다.
    shared = definition is None
    if definition is None:
        item.definition_id = None
        definition = _resolve_deep_check_definition(db, item.source_ref or "", None)

    created = False
    if definition is None or (shared and dedicated):
        source = definition
        definition = create_dedicated_definition(
            db, item.source_ref or "",
            name=item.name,
            description=item.description,
            thresholds=dict((source.thresholds if source else None) or {}),
            params=dict((source.params if source else None) or {}),
        )
        item.definition_id = definition.id
        created = True

    definition.thresholds = {**(definition.thresholds or {}), **(thresholds or {})}
    definition.params = {**(definition.params or {}), **(params or {})}
    db.commit()
    return {
        "definition_id": str(definition.id),
        "dedicated": bool(item.definition_id),
        "created": created,
    }


# ──────────────────────────────────────────────────────────────
# 커스텀 카드 — 내가 만든 Ansible 플레이북을 점검 항목으로 등록
# ──────────────────────────────────────────────────────────────
def create_playbook_card_targets(
    db: Session,
    *,
    name: str,
    content: str,
    description: Optional[str] = None,
    tags: Optional[str] = None,
    extra_vars: Optional[dict[str, Any]] = None,
    cluster_ids: Optional[list[Any]] = None,
    inventory_ids: Optional[dict[str, Any]] = None,
    playbook_file_id: Optional[Any] = None,
) -> dict[str, Any]:
    """운영자가 작성한 Playbook YAML 을 등록하고 대상 클러스터별 실행 단위를 만든다.

    - ``AnsiblePlaybookFile`` — YAML 본문을 담는 공용 라이브러리 행(이름 unique). 같은
      이름이 이미 있으면 본문을 갱신한다(마법사에서 다시 저장 = 수정).
    - ``Playbook`` — 클러스터별 실행 단위. 매트릭스 행의 ``source_ref`` 는 이 이름(논리 키)
      이므로, 선택한 클러스터마다 같은 이름으로 1건씩 만들어야 해당 열의 셀이 실행된다.

    ``playbook_file_id`` 를 주면 그 라이브러리 파일을 그대로 쓴다(본문 재작성 없음).
    """
    from app.models.ansible_assets import AnsibleInventory, AnsiblePlaybookFile

    name = (name or "").strip()
    if not name:
        raise ValueError("플레이북 이름을 입력하세요.")
    cluster_ids = list(cluster_ids or [])
    if not cluster_ids:
        raise ValueError("이 플레이북을 실행할 클러스터를 1개 이상 선택하세요.")

    pb_file: Optional[AnsiblePlaybookFile] = None
    if playbook_file_id:
        pb_file = (
            db.query(AnsiblePlaybookFile)
            .filter(AnsiblePlaybookFile.id == playbook_file_id)
            .first()
        )
        if pb_file is None:
            raise ValueError("선택한 플레이북 파일을 찾을 수 없습니다.")
    else:
        if not (content or "").strip():
            raise ValueError("플레이북 내용(YAML)을 입력하거나 라이브러리에서 선택하세요.")
        pb_file = (
            db.query(AnsiblePlaybookFile)
            .filter(AnsiblePlaybookFile.name == name)
            .first()
        )
        if pb_file is None:
            pb_file = AnsiblePlaybookFile(
                name=name, description=description, content=content, tags=tags or None,
            )
            db.add(pb_file)
        else:
            pb_file.content = content
            pb_file.description = description or pb_file.description
            pb_file.tags = tags or pb_file.tags
        db.flush()

    inventory_ids = inventory_ids or {}
    created: list[str] = []
    reused: list[str] = []
    for cid in cluster_ids:
        cluster = db.query(Cluster).filter(Cluster.id == cid).first()
        if cluster is None:
            raise ValueError(f"클러스터를 찾을 수 없습니다: {cid}")
        inv_id = inventory_ids.get(str(cid))
        if inv_id:
            inv = (
                db.query(AnsibleInventory)
                .filter(AnsibleInventory.id == inv_id, AnsibleInventory.cluster_id == cluster.id)
                .first()
            )
            if inv is None:
                raise ValueError(f"«{cluster.name}» 에 없는 인벤토리입니다: {inv_id}")
        else:
            # 클러스터 기본 인벤토리가 있으면 자동 연결 — 없으면 playbook_executor 가
            # K8s 노드 목록으로 동적 인벤토리를 만든다(기존 동작).
            inv = (
                db.query(AnsibleInventory)
                .filter(
                    AnsibleInventory.cluster_id == cluster.id,
                    AnsibleInventory.is_default.is_(True),
                )
                .first()
            )
        existing = (
            db.query(Playbook)
            .filter(Playbook.name == name, Playbook.cluster_id == cluster.id)
            .first()
        )
        if existing is not None:
            existing.playbook_file_id = pb_file.id
            existing.inventory_id = inv.id if inv else existing.inventory_id
            existing.description = description or existing.description
            existing.extra_vars = extra_vars or existing.extra_vars
            existing.tags = tags or existing.tags
            reused.append(str(cluster.id))
            continue
        db.add(Playbook(
            cluster_id=cluster.id,
            name=name,
            description=description,
            playbook_file_id=pb_file.id,
            inventory_id=inv.id if inv else None,
            extra_vars=extra_vars or None,
            tags=tags or None,
            status="unknown",
        ))
        created.append(str(cluster.id))
    db.flush()
    return {
        "name": name,
        "playbook_file_id": str(pb_file.id),
        "created_cluster_ids": created,
        "updated_cluster_ids": reused,
    }


def execute_item_for_cluster(db: Session, item: CheckMatrixItem, cluster: Cluster) -> bool:
    """due 한 item × cluster 셀을 실행하고 결과를 upsert.

    실행 로그(CheckMatrixRun)를 함께 남기는 ``execute_run`` 의 얇은 래퍼다 — 기존
    호출부(수동 트리거 없는 경로)의 bool 계약을 유지한다. 실행 대상(정의/애드온)이
    해당 클러스터에 없으면 False 이고, 셀은 "미실행" 상태로 남는다.
    """
    run = create_run(db, item, cluster, trigger=CheckMatrixTrigger.cron)
    outcome = execute_run(db, run.id)
    return outcome["run_state"] == CheckMatrixRunState.success.value


def run_core_bundle(db: Session, cluster: Cluster) -> None:  # cron 경로
    """core_bundle(DailyChecker 원자 실행) — 실행 로그와 함께."""
    item = (
        db.query(CheckMatrixItem)
        .filter(CheckMatrixItem.source_type == CheckMatrixSourceType.core_bundle)
        .first()
    )
    if item is None:
        _run_core_bundle_raw(db, cluster)
        return
    run = create_run(db, item, cluster, trigger=CheckMatrixTrigger.cron)
    execute_run(db, run.id)


def _schedule_type_for_now():
    """cron 실행을 DailyCheckLog 이력에 수동(manual)으로 찍지 않도록 시간대로 라벨링한다."""
    from app.models import CheckScheduleType
    hour = datetime.now(_resolve_tz()).hour
    if hour < 12:
        return CheckScheduleType.morning
    if hour < 17:
        return CheckScheduleType.noon
    return CheckScheduleType.evening


def _run_core_bundle_raw(db: Session, cluster: Cluster, *, scheduled: bool = False):
    import asyncio
    from app.models import CheckScheduleType
    from app.services.core_bundle_checker import DailyChecker

    schedule_type = _schedule_type_for_now() if scheduled else CheckScheduleType.manual
    log = asyncio.run(DailyChecker(db).run_daily_check(str(cluster.id), schedule_type))
    project_core_bundle_result(db, cluster, log)
    return log


# ──────────────────────────────────────────────────────────────
# 실행 로그(CheckMatrixRun) — 모든 수행의 개별 기록
# ──────────────────────────────────────────────────────────────
def create_run(
    db: Session,
    item: CheckMatrixItem,
    cluster: Cluster,
    *,
    trigger: CheckMatrixTrigger,
    triggered_by: Optional[str] = None,
    batch_id: Optional[uuid.UUID] = None,
    forced_definition_id: Optional[str] = None,
) -> CheckMatrixRun:
    """queued 상태의 수행 레코드를 만든다 — 큐잉 직후부터 UI 에 보이게 하려는 것.

    비동기 일괄 실행에서 "몇 건 중 몇 건이 끝났나"를 셀 수 있는 근거가 된다.

    ``forced_definition_id`` 는 "이 정의를 돌린 결과"임이 이미 확정된 경우(정의별
    cron 이 발화한 경로)에 쓴다 — 체크타입만으로 다시 해석하면 클러스터 전용/글로벌
    중 다른 정의를 집을 수 있어서, 실행된 정의를 run 에 못박아 celery 경계를 넘긴다.
    """
    run = CheckMatrixRun(
        batch_id=batch_id,
        item_id=item.id,
        cluster_id=cluster.id,
        trigger=trigger,
        triggered_by=triggered_by,
        run_state=CheckMatrixRunState.queued,
        queued_at=datetime.utcnow(),
        details={
            **({"_definition_id": forced_definition_id} if forced_definition_id else {}),
            "_log": [_log_line(
                f"대기열 등록 — «{item.name}» × «{cluster.name}»"
                + (f" · 요청자 {triggered_by}" if triggered_by else "")
                + f" · 트리거 {trigger.value}"
            )],
        },
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


_LOG_MAX_LINES = 300


def _log_line(text: str) -> str:
    return f"[{datetime.now(_resolve_tz()).strftime('%H:%M:%S')}] {text}"


# 실행 중 대상에 나간 명령(command_trace) — 다음 진행 줄·마감 줄 앞에 ``CMD $ […]`` 줄로 붙인다.
# sink 는 체커 안(다른 스레드일 수 있음)에서 불리므로 DB 를 만지지 않고 리스트에만 쌓는다.
_CMD_PENDING: contextvars.ContextVar[Optional[list[str]]] = contextvars.ContextVar("check_matrix_cmd_pending", default=None)


def _drain_cmd_lines() -> list[str]:
    pending = _CMD_PENDING.get()
    if not pending:
        return []
    taken = pending[:]
    del pending[: len(taken)]
    return [_log_line(f"CMD {c}") for c in taken]


def _progress(db: Session, run: CheckMatrixRun, text: str) -> None:
    """실행 중인 수행에 진행 로그 한 줄을 붙이고 즉시 커밋한다 — 화면이 2초 폴링으로 실시간 표시.

    "모든 실행에는 상세·실시간 로그" 원칙: 결과가 나오기 전에도 지금 무엇을 하는지(대상 해석,
    체커 실행, 판정)를 볼 수 있어야 한다. 로그 기록 실패가 실행을 막지는 않는다.
    """
    # 실행 중 취소 — 다음 단계로 넘어가기 전에 멈춘다(워커 프로세스 중단이 안 됐을 때의 안전망).
    if run.run_state == CheckMatrixRunState.running and _current_state(db, run.id) == CheckMatrixRunState.cancelled:
        raise RunCancelled(str(run.id))
    try:
        details = dict(run.details or {})
        lines = list(details.get("_log") or [])
        lines.extend(_drain_cmd_lines())
        lines.append(_log_line(text))
        details["_log"] = lines[-_LOG_MAX_LINES:]
        run.details = details
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


_COLLECTION_ERROR_LABEL = {"kubeconfig": "kubeconfig", "tls": "TLS 인증서", "connection": "연결"}
# TLS 는 체커 메시지 자체에 조치 안내가 들어 있어 여기서 덧붙이지 않는다.
_COLLECTION_ERROR_HINT = {
    "kubeconfig": "kubeconfig 를 불러오지 못해 점검하지 못했습니다 — /cluster-manage 에서 kubeconfig 를 다시 등록하세요",
    "connection": "API 서버에 연결하지 못해 점검하지 못했습니다 — 엔드포인트·네트워크를 확인하세요",
}


def _step_log_text(st: dict[str, Any]) -> str:
    """체커 단계(ExecutionStep dict) 한 건을 실행 로그 한 줄로."""
    label = st.get("label") or st.get("id") or "?"
    status = st.get("status") or ""
    if status == "running":
        return f"단계 시작 — {label}"
    detail = st.get("detail") or st.get("message") or ""
    dur = st.get("duration_ms")
    tail = f" ({dur}ms)" if isinstance(dur, int) and dur > 0 else ""
    return f"단계 {label}: {status} {detail}".rstrip() + tail


def _finish_run(
    run: CheckMatrixRun,
    state: CheckMatrixRunState,
    *,
    status: Optional[StatusEnum] = None,
    value: Optional[float] = None,
    message: Optional[str] = None,
    details: Optional[dict] = None,
    error: Optional[str] = None,
) -> None:
    # 실행 중에 쌓은 진행 로그(_log)는 결과 details 로 덮어써도 보존하고, 마감 줄을 붙인다.
    prev_log = list(((run.details or {}) if isinstance(run.details, dict) else {}).get("_log") or [])
    outcome = {
        CheckMatrixRunState.success: "완료",
        CheckMatrixRunState.failed: "실패",
        CheckMatrixRunState.skipped: "건너뜀",
        CheckMatrixRunState.cancelled: "취소",
    }.get(state, state.value if hasattr(state, "value") else str(state))
    tail = f"{outcome}"
    if status is not None:
        tail += f" · 판정 {status.value if hasattr(status, 'value') else status}"
    if value is not None:
        tail += f" · 값 {value}"
    if error or message:
        tail += f" — {error or message}"
    merged = dict(details or {})
    merged["_log"] = (prev_log + _drain_cmd_lines() + [_log_line(tail)])[-_LOG_MAX_LINES:]
    run.run_state = state
    run.status = status
    run.value = value
    run.message = message
    run.details = merged
    run.error = error
    run.finished_at = datetime.utcnow()
    if run.started_at:
        run.duration_ms = int((run.finished_at - run.started_at).total_seconds() * 1000)


def execute_run(db: Session, run_id) -> dict[str, Any]:
    """수행 레코드 1건을 실제로 실행하고 결과를 기록한다.

    항상 run 을 종료 상태로 만들고 예외를 삼킨다 — 한 셀의 실패가 일괄 실행 전체를
    중단시키면 안 되고, 실패 자체도 로그로 남아야 하기 때문이다.
    """
    run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
    if run is None:
        return {"error": "run not found", "run_id": str(run_id)}
    item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == run.item_id).first()
    cluster = db.query(Cluster).filter(Cluster.id == run.cluster_id).first()

    if run.run_state == CheckMatrixRunState.cancelled:
        return _run_to_dict(run)  # 집기 전에 취소됨
    run.run_state = CheckMatrixRunState.running
    run.started_at = datetime.utcnow()
    db.commit()
    if run.run_state == CheckMatrixRunState.cancelled:
        return _run_to_dict(run)  # 집는 순간 취소됨(_keep_cancelled_runs 가 되돌림)
    try:
        _progress(db, run, "실행 시작 — 워커가 수행을 집었습니다.")
    except RunCancelled:
        db.rollback()
        return _run_to_dict(db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first() or run)

    if item is None or cluster is None:
        _finish_run(run, CheckMatrixRunState.failed, error="항목 또는 클러스터가 삭제되었습니다.")
        db.commit()
        return _run_to_dict(run)

    cmd_pending: list[str] = []
    cmd_token = _CMD_PENDING.set(cmd_pending)
    try:
        with command_trace.bind(cmd_pending.append):
            _execute_into_run(db, run, item, cluster)
    except RunCancelled:
        db.rollback()
        logger.info("check-matrix run cancelled run_id=%s", run_id)
        run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
    except Exception as e:  # noqa: BLE001
        db.rollback()
        # rollback 이 run 을 만료시키므로 다시 읽어 실패로 마감한다.
        run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
        if run is not None:
            _finish_run(
                run, CheckMatrixRunState.failed, error=f"{type(e).__name__}: {str(e)[:1000]}",
                details={k: v for k, v in (run.details or {}).items() if k != "_log"} or None,
            )
            db.commit()
        logger.exception("check-matrix run failed run_id=%s", run_id)
    finally:
        _CMD_PENDING.reset(cmd_token)
    if run is not None and run.status is not None:
        # K8S LLM OPS 자동 분석 — 설정 수준 이상 결과면 디바운스 후 그 클러스터 AI 진단을 큐에 넣는다(실패 무시).
        try:
            from app.services.llm_ops.auto import maybe_enqueue_analysis
            maybe_enqueue_analysis(db, run.cluster_id, getattr(run.status, "value", str(run.status)))
        except Exception:  # noqa: BLE001
            logger.debug("llm-ops auto analysis hook skipped", exc_info=True)
    return _run_to_dict(run) if run is not None else {"error": "run lost", "run_id": str(run_id)}


def _execute_into_run(
    db: Session, run: CheckMatrixRun, item: CheckMatrixItem, cluster: Cluster,
) -> None:
    from app.services.check_matrix_runbook import build_runbook

    runbook = build_runbook(db, item, cluster)
    base_details: dict[str, Any] = {"_runbook": runbook}
    forced_definition_id = (run.details or {}).get("_definition_id")
    _progress(
        db, run,
        f"실행 계획 — 방식 {item.source_type.value}"
        + (f" · 대상 {runbook.get('target')}" if runbook.get("target") else "")
        + (f" · 명령 {len(runbook.get('commands') or [])}개" if runbook.get("commands") else ""),
    )
    if runbook.get("blocked_reason"):
        _progress(db, run, f"주의: {runbook['blocked_reason']}")

    if item.source_type == CheckMatrixSourceType.manual:
        _finish_run(
            run, CheckMatrixRunState.skipped,
            message="수동 입력 항목이라 자동 실행 대상이 아닙니다 — 셀 상세에서 값을 입력하세요.",
            details=base_details,
        )
        db.commit()
        return

    if item.source_type == CheckMatrixSourceType.core_bundle:
        _progress(db, run, "핵심 점검(DailyChecker) 실행 중 — API 서버·컴포넌트·노드·시스템 파드")
        log = _run_core_bundle_raw(db, cluster, scheduled=run.trigger == CheckMatrixTrigger.cron)
        value = (
            float(log.api_server_response_time_ms)
            if log.api_server_response_time_ms is not None else None
        )
        _finish_run(
            run, CheckMatrixRunState.success,
            status=log.api_server_status,
            value=value,
            message=(f"API 서버 응답시간 {value:.0f}ms" if value is not None else "API 서버 응답 없음"),
            details={
                **base_details,
                "overall_status": log.overall_status.value if log.overall_status else None,
                "api_server_details": log.api_server_details,
                "components_status": log.components_status,
                "nodes_status": log.nodes_status,
                "system_pods_status": log.system_pods_status,
                "error_messages": log.error_messages,
                "warning_messages": log.warning_messages,
                "daily_check_log_id": str(log.id),
            },
        )
        db.commit()
        return

    if item.source_type == CheckMatrixSourceType.deep_check:
        definition = None
        if forced_definition_id:
            definition = (
                db.query(DeepCheckDefinition)
                .filter(DeepCheckDefinition.id == forced_definition_id)
                .first()
            )
        if definition is None:
            definition = resolve_definition_for_item(db, item, cluster.id)
        if definition is None:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message=runbook.get("blocked_reason") or f"`{item.source_ref}` 점검 정의가 없습니다.",
                details=base_details,
            )
            db.commit()
            return
        from app.services.check_definition_runner import DeepCheckService
        from app.services.registered_checks.registry import extract_cell_value

        _progress(db, run, f"점검 정의 «{definition.name}» 실행 중 (check_type={definition.check_type})")
        streamed = [0]

        def _on_step(st: dict[str, Any]) -> None:
            # 체커 단계 진입·종료를 그 자리에서 실행 로그에 남긴다 — 끝난 뒤 몰아서가 아니라
            # 실행 중에 무엇을 하고 있는지 보이게(2초 폴링 패널). 기록 실패는 _progress 가 삼킨다.
            _progress(db, run, _step_log_text(st))
            streamed[0] += 1

        res = DeepCheckService(db).run_definition_once(
            definition.id, cluster=cluster, persist=True, on_step=_on_step,
        )
        if not streamed[0]:
            # 실시간 콜백이 하나도 안 왔으면(체커가 _step 을 안 쓰는 등) 결과의 단계로 폴백.
            for st in (res.get("details") or {}).get("_steps") or res.get("steps") or []:
                if isinstance(st, dict):
                    _progress(db, run, _step_log_text(st))
        collection_error = res.get("collection_error")
        if collection_error:
            # 클러스터에 붙지도 못한 수집 실패 — 클러스터 상태를 판정한 게 아니므로 셀 값을
            # 덮지 않고(이전 결과 유지) 실행 실패로 남긴다. 셀에는 실패 표식이 붙는다.
            _progress(db, run, f"수집 실패({_COLLECTION_ERROR_LABEL.get(collection_error, collection_error)}) — 판정하지 않고 이전 값을 유지합니다.")
            hint = _COLLECTION_ERROR_HINT.get(collection_error)
            reason = res.get("message") or "클러스터에 연결하지 못했습니다."
            _finish_run(
                run, CheckMatrixRunState.failed,
                error=f"{hint} — {reason}" if hint else reason,
                details={**base_details, **(res.get("details") or {}), "_step_plan": res.get("step_plan") or []},
            )
            db.commit()
            return
        try:
            status = StatusEnum(res.get("status", "pending"))
        except ValueError:
            status = StatusEnum.pending
        # 셀 대표값(잔여일/실패율/건수 등) — "정상" 라벨 대신 숫자가 보이게 한다.
        value = extract_cell_value(item.source_ref, res.get("details"))
        details = {**base_details, **(res.get("details") or {}), "_step_plan": res.get("step_plan") or []}
        _upsert_result(db, item.id, cluster.id, status, value, res.get("message") or "", res.get("details"))
        _finish_run(
            run, CheckMatrixRunState.success,
            status=status, value=value, message=res.get("message") or "", details=details,
        )
        db.commit()
        return

    if item.source_type == CheckMatrixSourceType.addon:
        addon = _resolve_addon(db, item.source_ref, cluster.id)
        if addon is None:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message=runbook.get("blocked_reason") or f"`{item.source_ref}` 애드온이 없습니다.",
                details=base_details,
            )
            db.commit()
            return
        from app.services.health_checker import HealthChecker
        _progress(db, run, f"애드온 «{addon.name}» 헬스 체크 실행 중")
        result = HealthChecker(db).run_single_addon_check(cluster.id, addon.id)
        if result is None:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message="애드온 실행 대상을 해석하지 못했습니다.", details=base_details,
            )
            db.commit()
            return
        _upsert_result(
            db, item.id, cluster.id, result.status, result.response_time,
            result.message or "", result.details,
        )
        _finish_run(
            run, CheckMatrixRunState.success,
            status=result.status, value=result.response_time,
            message=result.message or "",
            details={**base_details, **(result.details or {})},
        )
        db.commit()
        return

    if item.source_type == CheckMatrixSourceType.batch_job:
        job = _resolve_batch_job(db, item.source_ref, cluster.id)
        if job is None:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message=runbook.get("blocked_reason") or f"`{item.source_ref}` 배치잡이 없습니다.",
                details=base_details,
            )
            db.commit()
            return
        if not job.enabled:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message=f"배치잡 «{job.name}» 이 비활성화(enabled=false)되어 있습니다 — /batch-jobs 화면에서 켜야 자동/수동 실행이 됩니다.",
                details=base_details,
            )
            db.commit()
            return
        import asyncio
        from app.services import batch_job_service

        # cron 자동 실행은 scheduled 자격증명(job.encrypted_password/encrypted_private_key)
        # 으로만 동작해야 한다는 원칙(UI-First §3)을 매트릭스 실행도 그대로 따른다 —
        # host/password/private_key 를 넘기지 않으면 execute_job() 이 job 에 저장된
        # 스케줄용 자격증명으로 자동 폴백한다(없으면 그 사유가 실행 결과에 그대로 남는다).
        bj_trigger = "schedule" if run.trigger == CheckMatrixTrigger.cron else "manual"
        _progress(db, run, f"배치잡 «{job.name}» 실행 중 (job_type={job.job_type})")
        try:
            _job_run, exec_result = asyncio.run(batch_job_service.execute_job(
                db, job, trigger=bj_trigger, triggered_by_username=run.triggered_by,
            ))
        except Exception as e:  # noqa: BLE001
            _finish_run(run, CheckMatrixRunState.failed, error=str(e)[:1000], details=base_details)
            db.commit()
            return
        status = _BATCH_JOB_STATUS_MAP.get(exec_result.status, StatusEnum.critical)
        message = (
            exec_result.error
            or f"배치잡 «{job.name}» 실행 결과: {exec_result.status}"
            + (f" (exit={exec_result.exit_code})" if exec_result.exit_code is not None else "")
        )
        details = {
            **base_details,
            "_steps": exec_result.steps,
            "_commands": exec_result.commands,
            "batch_job_run_id": str(_job_run.id),
            "executed_command": exec_result.executed_command,
            "exit_code": exec_result.exit_code,
        }
        _upsert_result(db, item.id, cluster.id, status, None, message, details)
        _finish_run(run, CheckMatrixRunState.success, status=status, value=None, message=message, details=details)
        db.commit()
        _maybe_recompute_cluster(db, item.id, cluster.id)
        return

    if item.source_type == CheckMatrixSourceType.playbook:
        playbook = _resolve_playbook(db, item.source_ref, cluster.id)
        if playbook is None:
            _finish_run(
                run, CheckMatrixRunState.skipped,
                message=runbook.get("blocked_reason") or f"`{item.source_ref}` 플레이북이 없습니다.",
                details=base_details,
            )
            db.commit()
            return
        from app.services import playbook_service

        pb_trigger = "schedule" if run.trigger == CheckMatrixTrigger.cron else "check_matrix"
        _progress(db, run, f"플레이북 «{playbook.name}» 실행 중 (ansible-playbook)")
        try:
            _pb_run, pb_result = playbook_service.execute_playbook_run(
                db, playbook, trigger=pb_trigger, triggered_by_username=run.triggered_by,
            )
        except Exception as e:  # noqa: BLE001
            _finish_run(run, CheckMatrixRunState.failed, error=str(e)[:1000], details=base_details)
            db.commit()
            return
        try:
            status = StatusEnum(pb_result.status)
        except ValueError:
            status = StatusEnum.critical
        details = {**base_details, "stats": pb_result.stats, "playbook_run_id": str(_pb_run.id)}
        _upsert_result(db, item.id, cluster.id, status, None, pb_result.message or "", details)
        _finish_run(
            run, CheckMatrixRunState.success,
            status=status, value=None, message=pb_result.message or "", details=details,
        )
        db.commit()
        _maybe_recompute_cluster(db, item.id, cluster.id)
        return

    _finish_run(
        run, CheckMatrixRunState.skipped,
        message=f"지원하지 않는 실행 방식입니다: {item.source_type.value}", details=base_details,
    )
    db.commit()


# ──────────────────────────────────────────────────────────────
# 실행 트리거 — 셀 / 클러스터(열) / 항목(행)
# ──────────────────────────────────────────────────────────────
def _batch_targets_for_cluster(db: Session, cluster: Cluster) -> list[CheckMatrixItem]:
    """클러스터 단위 일괄 실행 대상 — 활성 항목 중 자동 실행 가능한 것.

    manual 항목은 자동 실행 개념이 없어 제외한다. 대상 정의/애드온이 없는 항목은
    제외하지 않는다 — 'skipped' 로 로그에 남아야 셀이 왜 비어 있는지 알 수 있다.
    """
    return (
        db.query(CheckMatrixItem)
        .filter(CheckMatrixItem.enabled.is_(True))
        .filter(CheckMatrixItem.source_type != CheckMatrixSourceType.manual)
        .order_by(CheckMatrixItem.sort_order.asc(), CheckMatrixItem.created_at.asc())
        .all()
    )


def execute_definition_for_cluster(db: Session, definition_id, cluster: Cluster) -> dict[str, Any]:
    """정의별 cron(`DeepCheckDefinition.schedule_cron`)이 발화한 실행.

    같은 check_type 의 매트릭스 행이 있으면 그 셀의 수행으로 로그를 남긴다 — 사용자
    입장에서는 매트릭스 셀이 갱신된 것이므로, 자동/수동을 막론하고 한 곳에서 이력을
    볼 수 있어야 한다. 매트릭스에 없는 커스텀 정의는 DeepCheckResult 에만 남는다.
    """
    definition = (
        db.query(DeepCheckDefinition).filter(DeepCheckDefinition.id == definition_id).first()
    )
    if definition is None:
        return {"error": "definition not found", "definition_id": str(definition_id)}

    # 행 전용 정의(커스텀 카드)면 그 정의를 물고 있는 행이 우선 — check_type 만으로 찾으면
    # 같은 종류의 다른 행(공유 정의 행)의 셀에 결과가 잘못 붙는다.
    base_id = definition.parent_id or definition.id
    item = (
        db.query(CheckMatrixItem)
        .filter(CheckMatrixItem.definition_id == base_id)
        .first()
    )
    if item is None:
        item = (
            db.query(CheckMatrixItem)
            .filter(
                CheckMatrixItem.source_type == CheckMatrixSourceType.deep_check,
                CheckMatrixItem.source_ref == definition.check_type,
                CheckMatrixItem.definition_id.is_(None),
            )
            .first()
        )
    if item is None:
        from app.services.check_definition_runner import DeepCheckService
        DeepCheckService(db).run_definition_once(definition.id, cluster=cluster, persist=True)
        return {"definition_id": str(definition.id), "cluster_id": str(cluster.id), "logged": False}

    # 글로벌 정의의 cron 이 전 클러스터로 퍼질 때, 이 클러스터에 오버라이드(클러스터 전용
    # 사본)가 있으면 그 셀의 실효 정의는 사본이다 — 글로벌 값으로 덮어 돌리면 셀이 오버라이드
    # 결과와 글로벌 결과를 번갈아 보여 준다. 실효 정의가 이것이 아니면 이번 발화는 건너뛴다
    # (오버라이드 셀은 자기 셀 cron 으로 돈다).
    effective = resolve_definition_for_item(db, item, cluster.id)
    if effective is not None and effective.id != definition.id:
        return {
            "definition_id": str(definition.id), "cluster_id": str(cluster.id),
            "logged": False, "skipped": "cluster_override",
        }
    run = create_run(
        db, item, cluster,
        trigger=CheckMatrixTrigger.cron, forced_definition_id=str(definition.id),
    )
    result = execute_run(db, run.id)
    return {**result, "logged": True}


def run_cell_now(
    db: Session, item: CheckMatrixItem, cluster: Cluster, *, triggered_by: Optional[str] = None,
) -> dict[str, Any]:
    """셀 1건 동기 실행 — 요청 스레드에서 끝까지 실행한다(테스트·내부 호출용).

    화면의 "지금 실행" 은 ``queue_cell_now`` 를 쓴다 — 동기 HTTP 는 프록시 타임아웃(60s)에
    잘리고 실행 중 로그를 볼 수 없다.
    """
    run = create_run(
        db, item, cluster,
        trigger=CheckMatrixTrigger.manual_cell, triggered_by=triggered_by, batch_id=uuid.uuid4(),
    )
    return execute_run(db, run.id)


_DEFAULT_TASK_TIME_LIMIT = 280


def _task_time_limit(db: Session, item: CheckMatrixItem) -> Optional[int]:
    """플레이북 행은 Playbook.timeout_seconds(최대 1800초)가 기본 셀 태스크 한도(280초)를 넘을 수 있다 —
    태스크를 그보다 넉넉히(+60초) 잡지 않으면 ansible 이 끝나기 전에 워커가 강제 종료한다."""
    if item.source_type != CheckMatrixSourceType.playbook or not item.source_ref:
        return None
    longest = (
        db.query(Playbook.timeout_seconds)
        .filter(Playbook.name == item.source_ref, Playbook.timeout_seconds.isnot(None))
        .order_by(Playbook.timeout_seconds.desc())
        .limit(1)
        .scalar()
    )
    if not longest or longest + 60 <= _DEFAULT_TASK_TIME_LIMIT:
        return None
    return int(longest) + 60


def _active_pairs(db: Session, pairs: list[tuple[CheckMatrixItem, Cluster]]) -> dict[tuple[str, str], CheckMatrixRun]:
    """이미 queued/running 인 (item, cluster) 수행 — 같은 셀을 두 번 큐잉하지 않기 위해."""
    if not pairs:
        return {}
    item_ids = {i.id for i, _ in pairs}
    cluster_ids = {c.id for _, c in pairs}
    rows = (
        db.query(CheckMatrixRun)
        .filter(
            CheckMatrixRun.run_state.in_([CheckMatrixRunState.queued, CheckMatrixRunState.running]),
            CheckMatrixRun.item_id.in_(item_ids),
            CheckMatrixRun.cluster_id.in_(cluster_ids),
        )
        .all()
    )
    return {(str(r.item_id), str(r.cluster_id)): r for r in rows}


def start_batch(
    db: Session,
    pairs: list[tuple[CheckMatrixItem, Cluster]],
    *,
    trigger: CheckMatrixTrigger,
    triggered_by: Optional[str] = None,
    background: Any = None,
) -> dict[str, Any]:
    """여러 셀을 queued 로 만들고 Celery 로 fan-out 한다.

    큐잉만 하고 즉시 반환하므로 요청이 오래 물리지 않는다. 호출자는 batch_id 로
    진행 상황(queued → running → success/failed/cancelled)을 폴링한다. Celery 가 없거나
    큐잉이 실패하면 해당 run 은 failed 로 마감돼 UI 에서 원인을 볼 수 있다.

    ``background`` (FastAPI ``BackgroundTasks``)를 주면 브로커 publish 를 **응답을 보낸 뒤**로
    미룬다 — 예전엔 셀마다 publish 를 요청 안에서 해, 브로커가 느리거나 죽어 있으면 클러스터 수 ×
    재시도 시간만큼 요청이 물려 화면이 "응답없음" 이 되고 batch_id 를 못 받아 로그도 열 수 없었다.

    이미 실행 중/대기 중인 셀은 다시 큐잉하지 않는다(더블 클릭·연타·cron 과 수동 실행의
    겹침 방지) — 응답의 ``skipped`` / ``active_run_ids`` 로 알려준다.
    """
    batch_id = uuid.uuid4()
    active = _active_pairs(db, pairs)
    fresh = [(i, c) for i, c in pairs if (str(i.id), str(c.id)) not in active]
    runs = _create_runs(db, fresh, trigger=trigger, triggered_by=triggered_by, batch_id=batch_id)
    limits = {str(i.id): _task_time_limit(db, i) for i, _ in fresh}
    plan = [(str(r.id), limits.get(str(r.item_id))) for r in runs]
    out: dict[str, Any] = {
        "batch_id": str(batch_id),
        "total": len(runs),
        "queued": len(runs),
        "skipped": len(pairs) - len(fresh),
        "errors": [],
        "run_ids": [str(r.id) for r in runs],
        "active_run_ids": [str(r.id) for r in active.values()],
    }
    if background is not None and plan:
        background.add_task(publish_runs, plan)
        return out
    queued, errors = publish_runs(plan, db=db)
    out["queued"] = queued
    out["errors"] = errors
    return out


def _create_runs(
    db: Session,
    pairs: list[tuple[CheckMatrixItem, Cluster]],
    *,
    trigger: CheckMatrixTrigger,
    triggered_by: Optional[str],
    batch_id: uuid.UUID,
) -> list[CheckMatrixRun]:
    """queued 수행 레코드를 한 트랜잭션으로 만든다 — 클러스터가 많아도 커밋 1회."""
    now = datetime.utcnow()
    runs: list[CheckMatrixRun] = []
    for item, cluster in pairs:
        run = CheckMatrixRun(
            id=uuid.uuid4(), batch_id=batch_id, item_id=item.id, cluster_id=cluster.id,
            trigger=trigger, triggered_by=triggered_by,
            run_state=CheckMatrixRunState.queued, queued_at=now,
            details={"_log": [_log_line(
                f"대기열 등록 — «{item.name}» × «{cluster.name}»"
                + (f" · 요청자 {triggered_by}" if triggered_by else "")
                + f" · 트리거 {trigger.value}"
            )]},
        )
        db.add(run)
        runs.append(run)
    if runs:
        db.commit()
    return runs


def publish_runs(plan: list[tuple[str, Optional[int]]], *, db: Optional[Session] = None) -> tuple[int, list[str]]:
    """queued 수행들을 Celery 로 보낸다. 브로커가 한 번 실패하면 나머지는 시도하지 않고 바로 실패로 마감한다.

    태스크 id = 수행 id — 취소할 때 그대로 revoke 할 수 있다. 실패 사유는 수행 로그에 남아
    화면(실행 로그 패널)에서 원인을 본다. ``db`` 가 없으면(응답 뒤 백그라운드) 자체 세션을 연다.
    """
    from app.celery_app import run_check_matrix_run_one

    own = db is None
    if own:
        from app.database import SessionLocal
        db = SessionLocal()
    queued = 0
    errors: list[str] = []
    broker_error: Optional[str] = None
    try:
        for run_id, limit in plan:
            if broker_error is None:
                try:
                    opts: dict[str, Any] = {"task_id": run_id}
                    if limit:
                        opts.update(time_limit=limit, soft_time_limit=limit - 30)
                    run_check_matrix_run_one.apply_async(args=[run_id], **opts)
                    queued += 1
                    continue
                except Exception as e:  # noqa: BLE001
                    logger.exception("check-matrix batch queue failed run_id=%s", run_id)
                    broker_error = str(e)[:200]
            run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
            if run is None or run.run_state != CheckMatrixRunState.queued:
                continue
            _finish_run(
                run, CheckMatrixRunState.failed,
                error=f"실행 큐잉 실패 — Celery 워커/브로커 상태를 확인하세요: {broker_error}",
            )
            db.commit()
            errors.append(broker_error)
    finally:
        if own:
            db.close()
    return queued, errors


# ── 취소 ─────────────────────────────────────────────────────────────────────
class RunCancelled(Exception):
    """실행 중인 수행이 사용자 취소로 중단됐다 — execute_run 이 잡아 cancelled 를 유지한다."""


@_sa_event.listens_for(Session, "before_flush")
def _keep_cancelled_runs(session: Session, _ctx: Any, _instances: Any) -> None:
    """취소된 수행을 워커가 뒤늦게 success/failed 로 덮지 않게 한다 — 중앙 가드.

    실행 중 취소는 워커 프로세스 중단(revoke)과 단계 사이 확인(``_progress``)으로 멈추지만,
    체커가 콜백 예외를 삼키거나 revoke 가 닿지 않으면 실행이 끝까지 가서 상태를 덮을 수 있다.
    flush 직전에 DB 의 현재 상태가 cancelled 면 상태 변경만 되돌린다(로그 줄은 그대로 남는다).
    """
    from sqlalchemy import inspect as _sa_inspect
    for obj in list(session.dirty):
        if not isinstance(obj, CheckMatrixRun) or obj.run_state == CheckMatrixRunState.cancelled:
            continue
        if not _sa_inspect(obj).attrs.run_state.history.has_changes():
            continue
        try:
            row = session.connection().execute(
                select(CheckMatrixRun.run_state, CheckMatrixRun.error).where(CheckMatrixRun.id == obj.id)
            ).first()
        except Exception:  # noqa: BLE001
            continue
        if row is not None and row[0] == CheckMatrixRunState.cancelled:
            obj.run_state = CheckMatrixRunState.cancelled
            obj.status = None
            obj.value = None
            obj.error = row[1]


def _current_state(db: Session, run_id) -> Optional[CheckMatrixRunState]:
    try:
        return (
            db.query(CheckMatrixRun.run_state).filter(CheckMatrixRun.id == run_id)
            .execution_options(populate_existing=True).scalar()
        )
    except Exception:  # noqa: BLE001
        return None


def cancel_runs(
    db: Session,
    *,
    run_ids: Optional[Iterable[Any]] = None,
    batch_id: Optional[Any] = None,
    actor: Optional[str] = None,
    hidden_cluster_ids: Optional[Iterable[Any]] = None,
) -> dict[str, Any]:
    """대기/실행 중인 수행을 취소한다 — 대기 중은 워커가 집지 않고, 실행 중은 워커 프로세스를 중단한다.

    판정이 없는 중단이라 셀 값은 덮지 않는다(이전 결과 유지). 이미 끝난 수행은 건드리지 않는다.
    """
    q = db.query(CheckMatrixRun).filter(
        CheckMatrixRun.run_state.in_([CheckMatrixRunState.queued, CheckMatrixRunState.running]),
    )
    if batch_id is not None:
        q = q.filter(CheckMatrixRun.batch_id == batch_id)
    if run_ids is not None:
        q = q.filter(CheckMatrixRun.id.in_(list(run_ids)))
    if hidden_cluster_ids:
        q = q.filter(CheckMatrixRun.cluster_id.notin_(list(hidden_cluster_ids)))
    rows = q.all()
    reason = f"사용자 취소{f' — {actor}' if actor else ''}"
    was_running: list[str] = []
    for run in rows:
        if run.run_state == CheckMatrixRunState.running:
            was_running.append(str(run.id))
        _finish_run(run, CheckMatrixRunState.cancelled, error=reason,
                    details={k: v for k, v in (run.details or {}).items() if k != "_log"} or None)
    if rows:
        db.commit()
    revoke_errors: list[str] = []
    if rows:
        try:
            from app.celery_app import celery_app
            # 대기 중은 워커가 받더라도 버리게, 실행 중은 프로세스를 끊는다(태스크 id = 수행 id).
            waiting = [str(r.id) for r in rows if str(r.id) not in was_running]
            if waiting:
                celery_app.control.revoke(waiting)
            if was_running:
                celery_app.control.revoke(was_running, terminate=True, signal="SIGTERM")
        except Exception as e:  # noqa: BLE001 — 브로커가 죽어도 DB 상태는 이미 취소다
            revoke_errors.append(str(e)[:200])
            logger.warning("check-matrix cancel revoke failed: %s", e)
    return {
        "cancelled": len(rows),
        "was_running": len(was_running),
        "run_ids": [str(r.id) for r in rows],
        "revoke_errors": revoke_errors,
    }


def queue_cell_now(
    db: Session, item: CheckMatrixItem, cluster: Cluster, *, triggered_by: Optional[str] = None,
    background: Any = None,
) -> dict[str, Any]:
    """셀 1건 비동기 실행 — queued 수행 레코드를 즉시 돌려준다.

    화면은 받은 ``id`` 로 ``GET /runs/{id}`` 를 폴링해 단계·명령 출력을 실시간으로 보여 준다.
    같은 셀이 이미 실행 중이면 새로 만들지 않고 그 수행을 ``deduplicated=True`` 로 돌려준다.
    """
    out = start_batch(
        db, [(item, cluster)],
        trigger=CheckMatrixTrigger.manual_cell, triggered_by=triggered_by, background=background,
    )
    run_id = (out["run_ids"] or out["active_run_ids"] or [None])[0]
    run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first() if run_id else None
    if run is None:
        raise RuntimeError("수행 레코드를 만들지 못했습니다.")
    d = _run_to_dict(run)
    d["deduplicated"] = not out["run_ids"]
    d["item_name"] = item.name
    d["cluster_name"] = cluster.name
    return d


def run_cluster_now(
    db: Session, cluster: Cluster, *, triggered_by: Optional[str] = None, background: Any = None,
) -> dict[str, Any]:
    """클러스터(열) 단위 — 이 클러스터의 모든 자동 점검 항목을 일괄 수행."""
    items = _batch_targets_for_cluster(db, cluster)
    return start_batch(
        db, [(i, cluster) for i in items],
        trigger=CheckMatrixTrigger.manual_cluster, triggered_by=triggered_by, background=background,
    )


def run_item_now(
    db: Session, item: CheckMatrixItem, *, triggered_by: Optional[str] = None,
    allowed_cluster_ids: Optional[Iterable[Any]] = None, background: Any = None,
) -> dict[str, Any]:
    """공통 점검 항목(행) 단위 — 이 사용자가 실행할 수 있는 클러스터에 같은 점검을 일괄 수행.

    ``allowed_cluster_ids`` 가 주어지면 그 안의 클러스터만 대상이다 — 라우터가 테넌트
    바인딩(operate)을 통과한 클러스터만 넘긴다. 다른 테넌트 클러스터로 새면 안 된다.
    """
    clusters = db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all()
    if allowed_cluster_ids is not None:
        allowed = {str(c) for c in allowed_cluster_ids}
        clusters = [c for c in clusters if str(c.id) in allowed]
    out = start_batch(
        db, [(item, c) for c in clusters],
        trigger=CheckMatrixTrigger.manual_item, triggered_by=triggered_by, background=background,
    )
    out["cluster_count"] = len(clusters)
    return out


# ──────────────────────────────────────────────────────────────
# 소스 설정 편집 — 기본 등록 항목의 params/thresholds/config 를 매트릭스에서 직접 수정
# ──────────────────────────────────────────────────────────────
def _coerce_field_value(raw: str, field_type: str) -> Any:
    """편집 폼의 문자열 값을 spec 필드 타입으로 강제. 빈 문자열은 None(=오버라이드 제거)."""
    import json as _json

    raw = (raw or "").strip()
    if raw == "":
        return None
    if field_type == "int":
        try:
            return int(float(raw))
        except ValueError:
            raise ValueError(f"'{raw}' 는 정수 값이 아닙니다.")
    if field_type == "float":
        try:
            return float(raw)
        except ValueError:
            raise ValueError(f"'{raw}' 는 숫자 값이 아닙니다.")
    if field_type == "boolean":
        return raw.lower() in ("true", "1", "yes", "on", "y")
    if field_type == "list":
        # JSON 배열 우선, 아니면 줄바꿈/쉼표 구분 문자열 목록.
        try:
            parsed = _json.loads(raw)
            if isinstance(parsed, list):
                return parsed
        except ValueError:
            pass
        return [tok.strip() for tok in raw.replace("\n", ",").split(",") if tok.strip()]
    return raw  # string


def update_source_config(
    db: Session,
    item: CheckMatrixItem,
    cluster: Cluster,
    entries: list[dict[str, str]],
) -> dict[str, Any]:
    """셀의 실행 소스 설정을 갱신한다 — 기본 등록 항목의 확인·수정 요건.

    - deep_check: 해석된 정의(클러스터 전용 우선, 없으면 글로벌)의 thresholds/params 를
      spec 필드 타입으로 강제해 저장. 알 수 없는 필드명은 400 (오타로 조용히 무시되는 것 방지).
      값을 비우면 해당 오버라이드를 제거해 spec 기본값으로 되돌린다.
      **copy-on-write**: 해석된 정의가 글로벌(cluster_id IS NULL)이면, 저장 직전에 그 값을
      그대로 복제한 클러스터 전용 정의를 새로 만들고 그 사본에 편집을 적용한다 — 원본 글로벌
      정의는 손대지 않으므로 다른 클러스터에 영향이 없다(예전엔 글로벌을 직접 수정해 전
      클러스터에 적용됐다).
    - addon: 해석된 애드온 인스턴스의 config 를 갱신(JSON 파싱 시도 후 실패 시 문자열).
      애드온은 원래 클러스터별 인스턴스라 글로벌 개념이 없다 — copy-on-write 대상 아님.
    - entries 는 {group, name, value(문자열)} — 응답/요청 키 케이스 변환이 실제 파라미터
      이름을 건드리지 못하도록 이름을 값 자리에 둔 런북 inputs 와 같은 형태다.
    """
    if item.source_type == CheckMatrixSourceType.deep_check:
        from app.services.registered_checks.registry import REGISTRY

        entry = REGISTRY.get(item.source_ref or "")
        if entry is None:
            raise ValueError(f"알 수 없는 check_type: {item.source_ref}")
        spec = entry[1]
        field_types: dict[tuple[str, str], str] = {}
        for f in spec.threshold_fields:
            field_types[("thresholds", f.name)] = f.type
        for f in spec.param_fields:
            field_types[("params", f.name)] = f.type

        definition = resolve_definition_for_item(db, item, cluster.id)
        if definition is None:
            raise ValueError(
                f"이 클러스터에 `{item.source_ref}` 점검 정의가 없습니다 — "
                "운영 점검(Ops Checks) 화면에서 정의를 먼저 만드세요."
            )

        copied_from_global = False
        if definition.cluster_id is None:
            global_def = definition
            definition = DeepCheckDefinition(
                cluster_id=cluster.id,
                # 행 전용 정의에서 파생한 오버라이드만 계보를 남긴다 — 공유(레거시) 정의의
                # 사본은 parent_id 를 비워 둬야 check_type 공유 해석이 계속 찾을 수 있다.
                parent_id=global_def.id if item.definition_id else None,
                check_type=global_def.check_type,
                name=global_def.name,
                description=global_def.description,
                enabled=global_def.enabled,
                thresholds=dict(global_def.thresholds or {}),
                params=dict(global_def.params or {}),
            )
            db.add(definition)
            db.flush()
            copied_from_global = True

        thresholds = dict(definition.thresholds or {})
        params = dict(definition.params or {})
        for e in entries:
            group, name, raw = e["group"], e["name"], e.get("value", "")
            if group not in ("thresholds", "params"):
                raise ValueError(f"알 수 없는 설정 그룹: {group}")
            ftype = field_types.get((group, name))
            if ftype is None:
                raise ValueError(f"`{item.source_ref}` 에 없는 {group} 필드: {name}")
            coerced = _coerce_field_value(raw, ftype)
            target = thresholds if group == "thresholds" else params
            if coerced is None:
                target.pop(name, None)  # 기본값으로 복귀
            else:
                target[name] = coerced
        definition.thresholds = thresholds
        definition.params = params
        db.commit()
        return {
            "updated": "definition",
            "definition_id": str(definition.id),
            "scope": "cluster",
            "copied_from_global": copied_from_global,
        }

    if item.source_type == CheckMatrixSourceType.addon:
        import json as _json

        addon = _resolve_addon(db, item.source_ref, cluster.id)
        if addon is None:
            raise ValueError(
                f"이 클러스터에 `{item.source_ref}` 애드온이 등록돼 있지 않습니다."
            )
        from app.services.check_matrix_runbook import MASKED_VALUE, is_secret_key

        config = dict(addon.config or {})
        for e in entries:
            if e["group"] != "config":
                raise ValueError(f"애드온은 config 그룹만 수정할 수 있습니다: {e['group']}")
            name, raw = e["name"], (e.get("value") or "").strip()
            # 런북은 비밀값을 ******** 로 가려 보낸다 — 그대로 돌아오면 "바꾸지 않음" 이다
            # (가린 문자열로 실제 토큰을 덮어쓰면 안 된다).
            if raw == MASKED_VALUE and is_secret_key(name) and name in config:
                continue
            if raw == "":
                config.pop(name, None)
                continue
            try:
                config[name] = _json.loads(raw)
            except ValueError:
                config[name] = raw
        addon.config = config
        db.commit()
        return {
            "updated": "addon", "addon_id": str(addon.id), "scope": "cluster",
            "copied_from_global": False,
        }

    raise ValueError("core_bundle/manual 항목에는 편집할 소스 설정이 없습니다.")


# ──────────────────────────────────────────────────────────────
# 실행 로그 조회
# ──────────────────────────────────────────────────────────────
def _run_to_dict(run: CheckMatrixRun, *, include_details: bool = False) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": str(run.id),
        "batch_id": str(run.batch_id) if run.batch_id else None,
        "item_id": str(run.item_id),
        "cluster_id": str(run.cluster_id),
        "trigger": run.trigger.value if run.trigger else None,
        "triggered_by": run.triggered_by,
        "run_state": run.run_state.value if run.run_state else None,
        "status": run.status.value if run.status else None,
        "value": run.value,
        "message": run.message,
        "error": run.error,
        "duration_ms": run.duration_ms,
        "queued_at": run.queued_at.isoformat() if run.queued_at else None,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
    }
    if include_details:
        details = dict(run.details or {})
        out["steps"] = details.pop("_steps", []) or []
        out["step_plan"] = details.pop("_step_plan", []) or []
        out["commands"] = details.pop("_commands", []) or []
        out["runbook"] = details.pop("_runbook", None)
        out["log_lines"] = command_trace.visible_lines(details.pop("_log", []) or [])
        details.pop("_definition_id", None)
        out["details"] = details
    return out


def list_runs(
    db: Session,
    *,
    item_id=None,
    cluster_id=None,
    batch_id=None,
    trigger: Optional[str] = None,
    run_state: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
    hidden_cluster_ids: Optional[Iterable[Any]] = None,
) -> dict[str, Any]:
    q = db.query(CheckMatrixRun)
    if hidden_cluster_ids:
        q = q.filter(CheckMatrixRun.cluster_id.notin_(list(hidden_cluster_ids)))
    if item_id:
        q = q.filter(CheckMatrixRun.item_id == item_id)
    if cluster_id:
        q = q.filter(CheckMatrixRun.cluster_id == cluster_id)
    if batch_id:
        q = q.filter(CheckMatrixRun.batch_id == batch_id)
    if trigger:
        try:
            q = q.filter(CheckMatrixRun.trigger == CheckMatrixTrigger(trigger))
        except ValueError:
            raise ValueError(f"알 수 없는 trigger: {trigger}")
    if run_state:
        states = []
        for token in run_state.split(","):
            token = token.strip()
            try:
                states.append(CheckMatrixRunState(token))
            except ValueError:
                continue
        if states:
            q = q.filter(CheckMatrixRun.run_state.in_(states))
    total = q.count()
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    rows = (
        q.options(defer(CheckMatrixRun.details))  # 목록은 details 를 안 쓴다 — 명령 출력까지 든 JSONB
        .order_by(CheckMatrixRun.queued_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    # 이름 조인은 N+1 을 피하려 이번 페이지에 나온 id 만 한 번에 맵으로 만든다.
    page_items = {r.item_id for r in rows}
    page_clusters = {r.cluster_id for r in rows}
    item_names = {
        str(i.id): i.name
        for i in db.query(CheckMatrixItem.id, CheckMatrixItem.name).filter(CheckMatrixItem.id.in_(page_items))
    } if page_items else {}
    cluster_names = {
        str(c.id): c.name
        for c in db.query(Cluster.id, Cluster.name).filter(Cluster.id.in_(page_clusters))
    } if page_clusters else {}
    runs = []
    for r in rows:
        d = _run_to_dict(r)
        d["item_name"] = item_names.get(str(r.item_id))
        d["cluster_name"] = cluster_names.get(str(r.cluster_id))
        runs.append(d)
    return {"total": total, "limit": limit, "offset": offset, "runs": runs}


def get_run(db: Session, run_id) -> Optional[dict[str, Any]]:
    run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
    if run is None:
        return None
    out = _run_to_dict(run, include_details=True)
    item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == run.item_id).first()
    cluster = db.query(Cluster).filter(Cluster.id == run.cluster_id).first()
    out["item_name"] = item.name if item else None
    out["cluster_name"] = cluster.name if cluster else None
    return out


# ──────────────────────────────────────────────────────────────
# 매분 cron 디스패치 (Celery Beat → run_check_matrix_dispatch 태스크가 호출)
# ──────────────────────────────────────────────────────────────
def _resolve_tz():
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
    try:
        return ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return ZoneInfo("Asia/Seoul")


def _anchor_naive(last_run_at: Optional[datetime], now_utc: datetime, tz) -> datetime:
    from datetime import timezone as _tz
    # last_run_at 이 비어 있으면 "방금 막 등록됨" 으로 본다 — 예전엔 하루 전을 기준점으로 잡아
    # 새 스케줄(예: 0 3 * * *)이 등록 1분 안에 엉뚱한 시각에 발화했다. 이번 분에 걸리는 cron 만
    # 발화하도록 1분 전을 기준점으로 쓴다.
    raw = last_run_at or (now_utc - timedelta(seconds=61))
    if raw.tzinfo is None:
        raw = raw.replace(tzinfo=_tz.utc)
    return raw.astimezone(tz).replace(tzinfo=None)


def _claim(db: Session, column, row_id_col, row_id, old_value, new_value) -> bool:
    """``last_run_at`` 조건부 갱신 — 동시에 돈 디스패처 둘 중 하나만 이 발화를 가져간다.

    읽은 값(old_value)이 그대로일 때만 갱신하고 rowcount 로 승패를 가린다. 디스패처가 워커 슬롯
    대기로 밀려 같은 분에 두 개가 겹쳐 실행돼도 셀이 두 번 큐잉되지 않는다.
    """
    from sqlalchemy import update as _update

    table = row_id_col.class_
    cond = column.is_(None) if old_value is None else column == old_value
    res = db.execute(
        _update(table).where(row_id_col == row_id, cond).values({column.key: new_value})
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return (res.rowcount or 0) == 1


def dispatch_due(db: Session, *, jitter_seconds: float = 20.0) -> dict[str, Any]:
    """due 한 core_bundle/cell/definition 을 평가해 **개별 Celery 태스크로 큐잉**한다.

    과거에는 이 함수 자체가(=디스패처 태스크 본체가) due 한 모든 점검을 동기·직렬로
    실행했다 — 클러스터가 여러 개거나 느린 클러스터가 하나만 섞여 있어도 디스패처
    태스크가 ``task_time_limit``(5분) 을 넘겨 SIGKILL 당하고, 그 시점 이후 클러스터의
    점검은 재시도 없이 통째로 유실됐다(``last_run_at`` 은 실행 *전에* 커밋되므로).
    이제 디스패처는 cron 평가 + 큐잉만 하고 수 초 내 끝나며, 실제 실행은
    ``run_check_matrix_core_bundle_one`` / ``_cell_one`` / ``_definition_one`` 개별
    태스크가 각자의 time_limit 안에서 담당한다 — 한 클러스터가 느려도 다른 클러스터
    점검에 영향을 주지 않는다.

    ``jitter_seconds`` 는 동일 분에 due 한 여러 클러스터가 정확히 같은 순간에
    kubectl/K8s API 를 두드리는 thundering herd 를 완화하기 위해 큐잉 시점에 랜덤
    countdown 을 준다(0 이면 즉시 실행).
    """
    from datetime import timezone as _tz

    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": 0, "reason": "croniter_missing"}

    # lazy import — celery_app 이 이 모듈을 함수 내부에서 import 하는 순환 의존을 피한다.
    from app.celery_app import (
        run_check_matrix_cell_one,
        run_check_matrix_core_bundle_one,
        run_check_matrix_definition_one,
    )

    tz = _resolve_tz()
    now_utc = datetime.now(_tz.utc)
    now_aware = now_utc.astimezone(tz)
    now_naive = now_aware.replace(tzinfo=None)
    check_at = now_utc.replace(tzinfo=None)

    def _countdown() -> float:
        return random.uniform(0, jitter_seconds) if jitter_seconds > 0 else 0

    core_queued = 0
    cell_queued = 0
    errors: list[str] = []

    # 1) core_bundle — Cluster.check_cron_expr (Cluster.status authority 는 여기서만 갱신)
    for cluster in db.query(Cluster).filter(
        Cluster.check_cron_expr.isnot(None), Cluster.check_cron_enabled.is_(True),
    ).all():
        cron_expr = (cluster.check_cron_expr or "").strip()
        if not cron_expr or not croniter.is_valid(cron_expr):
            continue
        anchor = _anchor_naive(cluster.check_last_run_at, now_utc, tz)
        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            continue
        if next_fire > now_naive:
            continue
        if not _claim(db, Cluster.check_last_run_at, Cluster.id, cluster.id, cluster.check_last_run_at, check_at):
            continue
        try:
            run_check_matrix_core_bundle_one.apply_async(
                args=[str(cluster.id)], countdown=_countdown(),
            )
            core_queued += 1
        except Exception as e:  # noqa: BLE001
            errors.append(f"core:{cluster.name}:{str(e)[:150]}")
            logger.exception("check-matrix core dispatch queue failed cluster=%s", cluster.name)

    # 2) deep_check / addon 행 — CheckMatrixSchedule
    schedules = (
        db.query(CheckMatrixSchedule)
        .filter(CheckMatrixSchedule.enabled.is_(True))
        .filter(CheckMatrixSchedule.cron_expr.isnot(None))
        .all()
    )
    for sch in schedules:
        cron_expr = (sch.cron_expr or "").strip()
        if not cron_expr or not croniter.is_valid(cron_expr):
            continue
        anchor = _anchor_naive(sch.last_run_at, now_utc, tz)
        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            continue
        if next_fire > now_naive:
            continue

        item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == sch.item_id).first()
        cluster = db.query(Cluster).filter(Cluster.id == sch.cluster_id).first()
        # 비활성 항목·수동 입력 항목은 cron 대상이 아니다 — 예전엔 비활성 항목도 계속 돌았고,
        # 수동 항목은 매 주기 "건너뜀" 로그를 쌓았다.
        if (
            item is None or cluster is None or not item.enabled
            or item.source_type in (CheckMatrixSourceType.manual, CheckMatrixSourceType.core_bundle)
        ):
            continue
        if not _claim(
            db, CheckMatrixSchedule.last_run_at, CheckMatrixSchedule.id, sch.id, sch.last_run_at, check_at,
        ):
            continue
        try:
            run_check_matrix_cell_one.apply_async(
                args=[str(item.id), str(cluster.id)], countdown=_countdown(),
            )
            cell_queued += 1
        except Exception as e:  # noqa: BLE001
            errors.append(f"cell:{item.name}:{cluster.name}:{str(e)[:150]}")
            logger.exception(
                "check-matrix cell dispatch queue failed item=%s cluster=%s", item.name, cluster.name,
            )

    # 3) DeepCheckDefinition.schedule_cron — 정의별 단독 cron (custom_* 정의의 주 스케줄).
    #    글로벌 정의(cluster_id NULL)는 전체 클러스터 대상으로 실행한다.
    definition_queued = 0
    due_defs = (
        db.query(DeepCheckDefinition)
        .filter(DeepCheckDefinition.enabled.is_(True))
        .filter(DeepCheckDefinition.schedule_cron.isnot(None))
        .all()
    )
    for d in due_defs:
        cron_expr = (d.schedule_cron or "").strip()
        if not cron_expr or not croniter.is_valid(cron_expr):
            continue
        anchor = _anchor_naive(d.last_run_at, now_utc, tz)
        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            continue
        if next_fire > now_naive:
            continue
        if not _claim(
            db, DeepCheckDefinition.last_run_at, DeepCheckDefinition.id, d.id, d.last_run_at, check_at,
        ):
            continue

        if d.cluster_id is not None:
            targets = db.query(Cluster).filter(Cluster.id == d.cluster_id).all()
        else:
            targets = db.query(Cluster).all()
        for cluster in targets:
            try:
                run_check_matrix_definition_one.apply_async(
                    args=[str(d.id), str(cluster.id)], countdown=_countdown(),
                )
                definition_queued += 1
            except Exception as e:  # noqa: BLE001
                errors.append(f"definition:{d.name}:{cluster.name}:{str(e)[:150]}")
                logger.exception(
                    "check-matrix definition dispatch queue failed def=%s cluster=%s", d.name, cluster.name,
                )

    # 4) 고아 수행 정리 — 워커가 실행 중 죽으면 run 이 queued/running 으로 영원히 남아
    #    UI 에 "실행 중"이 계속 떠 있게 된다. 개별 태스크 time_limit(280s)를 훨씬 넘긴
    #    수행은 실패로 마감한다. 디스패처가 매분 돌므로 자연스러운 스위퍼 자리다.
    stale_swept = _sweep_stale_runs(db)

    return {
        "mode": "fan_out",
        "core_fired": core_queued,
        "cell_fired": cell_queued,
        "definition_fired": definition_queued,
        "stale_swept": stale_swept,
        "errors": errors,
        "executed_at": now_aware.isoformat(),
    }


_STALE_RUN_MINUTES = 30  # running: 개별 태스크 time_limit(280s) 대비 충분한 여유
# queued: 테넌트 동시 실행 슬롯 대기(최대 20분)와 2-slot 워커 큐 적체를 감안해 넉넉히 —
# 예전엔 queued 도 30분이라, 많은 클러스터를 한 번에 돌리면 아직 차례를 기다리던 수행이
# "워커 재시작" 으로 오인 마감되고 run_one 이 이를 건너뛰어 영영 실행되지 않았다.
_STALE_QUEUED_MINUTES = 90


def _sweep_stale_runs(db: Session) -> int:
    """오래 끝나지 않은 수행을 실패로 마감한다 (워커 사망 등).

    running 은 시작 시각(started_at) 기준 30분, queued 는 큐잉 시각 기준 90분.
    """
    from sqlalchemy import and_, or_

    now = datetime.utcnow()
    running_cutoff = now - timedelta(minutes=_STALE_RUN_MINUTES)
    queued_cutoff = now - timedelta(minutes=_STALE_QUEUED_MINUTES)
    try:
        swept = (
            db.query(CheckMatrixRun)
            .filter(or_(
                and_(
                    CheckMatrixRun.run_state == CheckMatrixRunState.running,
                    CheckMatrixRun.started_at.isnot(None),
                    CheckMatrixRun.started_at < running_cutoff,
                ),
                and_(
                    CheckMatrixRun.run_state == CheckMatrixRunState.running,
                    CheckMatrixRun.started_at.is_(None),
                    CheckMatrixRun.queued_at < running_cutoff,
                ),
                and_(
                    CheckMatrixRun.run_state == CheckMatrixRunState.queued,
                    CheckMatrixRun.queued_at < queued_cutoff,
                ),
            ))
            .update(
                {
                    CheckMatrixRun.run_state: CheckMatrixRunState.failed,
                    CheckMatrixRun.error: (
                        "제한 시간 안에 완료되지 않아 실패로 마감했습니다 — "
                        "Celery 워커가 재시작됐거나 태스크가 유실됐을 수 있습니다 "
                        f"(실행 중 {_STALE_RUN_MINUTES}분 / 대기 {_STALE_QUEUED_MINUTES}분 초과)."
                    ),
                    CheckMatrixRun.finished_at: now,
                },
                synchronize_session=False,
            )
        )
        if swept:
            db.commit()
            logger.warning("check-matrix: swept %d stale run(s)", swept)
        return swept
    except Exception:  # noqa: BLE001 — 스위퍼 실패가 디스패치를 막으면 안 된다
        db.rollback()
        logger.exception("check-matrix stale run sweep failed")
        return 0


# ──────────────────────────────────────────────────────────────
# 리텐션 정리 (일 1회 Celery Beat)
# ──────────────────────────────────────────────────────────────
def purge_expired_logs(
    db: Session, *, batch_size: int = 5000, time_budget_seconds: float = 240.0,
) -> dict[str, Any]:
    """보관 기간이 지난 값 이력·수행 로그를 청크 단위로 지운다.

    예전엔 테이블당 하루 50×5000=250k 행 상한이 있어, 하루에 그보다 많이 쌓이는 설치본은 영원히
    따라잡지 못했다. 이제는 행 수가 아니라 **시간 예산**(태스크 한도 300초 안쪽의 240초)으로 끊는다 —
    예산 안에서는 다 지울 때까지 돌고, 남으면 ``remaining=True`` 로 알려 다음 날 이어서 지운다.
    """
    import time as _time

    retention_days = get_settings(db)["retention_days"]
    cutoff = datetime.utcnow() - timedelta(days=retention_days)
    deadline = _time.monotonic() + time_budget_seconds
    state = {"remaining": False}

    def _purge(model, ts_col) -> int:
        deleted = 0
        while True:
            if _time.monotonic() >= deadline:
                state["remaining"] = True
                break
            ids = [
                row[0]
                for row in db.query(model.id).filter(ts_col < cutoff).limit(batch_size).all()
            ]
            if not ids:
                break
            db.query(model).filter(model.id.in_(ids)).delete(synchronize_session=False)
            db.commit()
            deleted += len(ids)
            if len(ids) < batch_size:
                break
        return deleted

    # 실행 로그(runs)는 details 에 명령 출력 발췌를 담아 행이 크므로 값 이력과 함께 정리한다.
    total_deleted = _purge(CheckMatrixResultLog, CheckMatrixResultLog.checked_at)
    runs_deleted = _purge(CheckMatrixRun, CheckMatrixRun.queued_at)
    if state["remaining"]:
        logger.warning("check-matrix purge: 시간 예산(%ss) 소진 — 남은 행은 다음 정리 때 이어서 지운다", time_budget_seconds)
    return {
        "retention_days": retention_days,
        "deleted": total_deleted,
        "runs_deleted": runs_deleted,
        "remaining": state["remaining"],
    }


# ──────────────────────────────────────────────────────────────
# 기본 항목 시드 (main.py lifespan, 테이블 비어있을 때만)
# ──────────────────────────────────────────────────────────────
_SEED_LOCK_KEY = 0x434D5345  # "CMSE" — 백엔드 레플리카 여러 개가 동시에 부팅할 때의 시드 경합 가드


def seed_default_items(db: Session) -> int:
    # 트랜잭션 범위 advisory lock — 레플리카 둘이 동시에 "비어 있음" 을 보고 핵심 항목(core_bundle)을
    # 두 번 만드는 경합을 막는다. 뒤에 온 쪽은 앞쪽 커밋을 기다렸다가 count>0 을 보고 빠진다.
    from sqlalchemy import text as _text
    try:
        db.execute(_text("SELECT pg_advisory_xact_lock(:k)"), {"k": _SEED_LOCK_KEY})
    except Exception:  # noqa: BLE001 — PostgreSQL 이 아니면 잠금 없이 진행(테스트 환경 등)
        db.rollback()
    if db.query(CheckMatrixItem).count() > 0:
        db.commit()  # 잠금 해제
        return 0

    added = 0
    sort_order = 0

    db.add(CheckMatrixItem(
        name=CORE_BUNDLE_ITEM_NAME,
        description=(
            "DailyChecker 원자 실행(API 서버/컴포넌트/노드/시스템파드) 결과 중 API 응답시간 투영. "
            "cron 은 클러스터 열 헤더에서 설정(Cluster.status 산정과 직결 — 삭제 불가)."
        ),
        unit="ms",
        source_type=CheckMatrixSourceType.core_bundle,
        source_ref=None,
        category="k8s",
        color=CATEGORY_DEFAULT_COLORS.get("k8s"),
        is_system=True,
        sort_order=sort_order,
    ))
    sort_order += 10
    added += 1

    from app.services.registered_checks import REGISTRY
    from app.services.registered_checks.registry import get_cell_value_unit
    for check_type, (_, spec) in REGISTRY.items():
        # custom_* 템플릿형 타입은 check_type→정의 1:1 매핑이 성립하지 않으므로 매트릭스 제외.
        if not getattr(spec, "seed_default", True):
            continue
        db.add(CheckMatrixItem(
            name=spec.display_name,
            description=spec.description,
            unit=get_cell_value_unit(check_type),
            source_type=CheckMatrixSourceType.deep_check,
            source_ref=check_type,
            category=spec.category,
            color=CATEGORY_DEFAULT_COLORS.get(spec.category),
            target_key=_DEEP_CHECK_TARGET_HINTS.get(check_type),
            is_system=False,
            sort_order=sort_order,
        ))
        sort_order += 10
        added += 1

    db.flush()
    seeded_deep_ids = [
        r[0] for r in db.query(CheckMatrixItem.id)
        .filter(CheckMatrixItem.source_type == CheckMatrixSourceType.deep_check)
    ]
    addon_types = sorted({row[0] for row in db.query(Addon.type).distinct().all() if row[0]})
    for addon_type in addon_types:
        category = _ADDON_CATEGORIES.get(addon_type)
        db.add(CheckMatrixItem(
            name=_ADDON_LABELS.get(addon_type, addon_type),
            source_type=CheckMatrixSourceType.addon,
            source_ref=addon_type,
            category=category,
            color=CATEGORY_DEFAULT_COLORS.get(category or ""),
            target_key=_ADDON_TARGET_HINTS.get(addon_type),
            is_system=False,
            sort_order=sort_order,
        ))
        sort_order += 10
        added += 1

    db.commit()
    record_seeded_items(db, seeded_deep_ids)
    return added


def backfill_item_metadata(db: Session) -> int:
    """기존 DB 행에 셀 값 단위·영역(category)·기본 색을 보강한다 (idempotent — 빈 값만).

    seed 는 테이블이 비어 있을 때만 돌기 때문에, 이 필드들이 도입되기 전에 시드된
    설치본은 값 없이 남는다. 매 부팅 시 호출해도 안전하며, 운영자가 직접 지운 값을
    다시 채우지는 않는다 — NULL/'' 만 대상. (색은 category 가 방금 채워진 행에만 부여.)
    """
    from app.services.registered_checks import REGISTRY
    from app.services.registered_checks.registry import CELL_VALUE_SPECS

    updated = 0
    for row in db.query(CheckMatrixItem).all():
        touched = False
        # 색 기본값 부여는 "category 를 방금 이 루프에서 얻었을 때"만이어야 한다 —
        # unit/target_key 만 바뀐 경우까지 touched 로 묶으면 운영자가 지운 색을 도로
        # 칠하게 된다(D-062 target_key 백필 도입 때 실제로 이 버그가 났다).
        category_touched = False
        if row.source_type == CheckMatrixSourceType.deep_check:
            entry = CELL_VALUE_SPECS.get(row.source_ref or "")
            if not row.unit and entry and entry[0]:
                row.unit = entry[0]
                touched = True
            if not row.category:
                reg = REGISTRY.get(row.source_ref or "")
                if reg:
                    row.category = reg[1].category
                    touched = True
                    category_touched = True
            if not row.target_key:
                hint = _DEEP_CHECK_TARGET_HINTS.get(row.source_ref or "")
                if hint:
                    row.target_key = hint
                    touched = True
        elif row.source_type == CheckMatrixSourceType.core_bundle and not row.category:
            row.category = "k8s"
            touched = True
            category_touched = True
        elif row.source_type == CheckMatrixSourceType.addon:
            if not row.category:
                cat = _ADDON_CATEGORIES.get(row.source_ref or "")
                if cat:
                    row.category = cat
                    touched = True
                    category_touched = True
            if not row.target_key:
                hint = _ADDON_TARGET_HINTS.get(row.source_ref or "")
                if hint:
                    row.target_key = hint
                    touched = True
        # 색은 category 를 방금 얻었고 색이 비어 있을 때만 기본값 부여.
        if category_touched and row.category and not row.color:
            row.color = CATEGORY_DEFAULT_COLORS.get(row.category)
        if touched:
            updated += 1
    if updated:
        db.commit()
    return updated


# 하위 호환 별칭 — 기존 호출부/테스트가 단위 backfill 이름으로 부른다.
backfill_item_units = backfill_item_metadata


SCHEDULE_SEED_STATE_KEY = "check_matrix.schedule_seed_state"
DEFAULT_SEED_CRON = "15 9,13,18 * * *"


def _schedule_seed_state(db: Session):
    from app.models.app_setting import AppSetting
    row = db.query(AppSetting).filter(AppSetting.key == SCHEDULE_SEED_STATE_KEY).first()
    val = row.value if row and isinstance(row.value, dict) else None
    return row, val


def seed_default_schedules(db: Session, *, cluster_ids: Optional[Iterable[Any]] = None) -> int:
    """기본 등록(seed) deep_check 행에 클러스터별 기본 cron(``15 9,13,18 * * *``)을 1회만 부여한다.

    예전엔 매 부팅마다 "스케줄 행이 없는 모든 deep_check 항목 × 클러스터" 에 cron 을 다시 넣었다 —
    운영자가 일부러 주기를 비워 둔 사용자 생성 항목까지 재스케줄되고, 새 클러스터는 다음
    재시작 전까지 자동 점검이 없었다. 이제는 AppSetting 에 "시드한 항목/클러스터" 를 기록해,

    - 처음 한 번: 시드 출처 항목(``seed_item_ids``)에만 부여.
    - 그 뒤: 아직 시드하지 않은 **클러스터**(새로 추가된 클러스터)에만 부여 — 클러스터 생성
      API 가 ``cluster_ids`` 로 즉시 호출하고, 부팅 시에도 누락분을 메운다.
    - 구버전 설치본(기록 없음): 현재 상태를 기록만 하고 아무것도 추가하지 않는다(보존).

    시드된 행은 ``last_run_at = now`` 로 만들어 등록 직후 즉시 발화하지 않는다.
    """
    from app.models.app_setting import AppSetting
    from app.services.registered_checks import REGISTRY

    row, state = _schedule_seed_state(db)
    all_clusters = db.query(Cluster).all()
    deep_items = (
        db.query(CheckMatrixItem)
        .filter(CheckMatrixItem.source_type == CheckMatrixSourceType.deep_check)
        .all()
    )
    if state is None:
        # 구버전 설치본: 지금 있는 deep_check 항목을 "시드 출처" 로, 지금 있는 클러스터를 "처리됨"
        # 으로 기록만 한다(이미 운영 중인 스케줄 구성을 바꾸지 않는다).
        state = {
            "seed_item_ids": [str(i.id) for i in deep_items if i.definition_id is None],
            "seeded_cluster_ids": [str(c.id) for c in all_clusters],
        }
        if row is None:
            db.add(AppSetting(key=SCHEDULE_SEED_STATE_KEY, value=state))
        else:
            row.value = state
        db.commit()
        return 0

    seed_item_ids = set(state.get("seed_item_ids") or [])
    seeded_clusters = set(state.get("seeded_cluster_ids") or [])
    wanted = {str(c) for c in cluster_ids} if cluster_ids is not None else None
    targets = [
        c for c in all_clusters
        if str(c.id) not in seeded_clusters and (wanted is None or str(c.id) in wanted)
    ]
    if not targets:
        return 0

    existing = {(str(s.item_id), str(s.cluster_id)) for s in db.query(CheckMatrixSchedule).all()}
    now = datetime.utcnow()
    added = 0
    for item in deep_items:
        if str(item.id) not in seed_item_ids:
            continue
        entry = REGISTRY.get(item.source_ref)
        if not (bool(entry[1].default_enabled) if entry else True):
            continue
        for cluster in targets:
            if (str(item.id), str(cluster.id)) in existing:
                continue
            db.add(CheckMatrixSchedule(
                item_id=item.id, cluster_id=cluster.id,
                cron_expr=DEFAULT_SEED_CRON, enabled=True, last_run_at=now,
            ))
            added += 1
    state = {
        "seed_item_ids": sorted(seed_item_ids),
        "seeded_cluster_ids": sorted(seeded_clusters | {str(c.id) for c in targets}),
    }
    row, _ = _schedule_seed_state(db)
    if row is None:
        db.add(AppSetting(key=SCHEDULE_SEED_STATE_KEY, value=state))
    else:
        row.value = state
    db.commit()
    return added


def record_seeded_items(db: Session, item_ids: Iterable[Any]) -> None:
    """``seed_default_items`` 가 방금 만든 deep_check 행을 "시드 출처" 로 기록한다(신규 설치)."""
    from app.models.app_setting import AppSetting

    row, state = _schedule_seed_state(db)
    state = dict(state or {"seed_item_ids": [], "seeded_cluster_ids": []})
    state["seed_item_ids"] = sorted(set(state.get("seed_item_ids") or []) | {str(i) for i in item_ids})
    if row is None:
        db.add(AppSetting(key=SCHEDULE_SEED_STATE_KEY, value=state))
    else:
        row.value = state
    db.commit()


# ──────────────────────────────────────────────────────────────
# 항목 삭제 / 실행 소스 변경 시 정리
# ──────────────────────────────────────────────────────────────
def delete_dedicated_definition(db: Session, definition_id, *, keep_item_id=None) -> bool:
    """행 전용 정의와 그 클러스터 오버라이드(parent_id)를 지운다 — 다른 행이 물고 있으면 보존.

    그대로 남겨 두면, 더 이상 아무 행도 물지 않는 순간 check_type 공유 해석이 그 정의를
    "공유 글로벌 정의" 로 오인해 같은 종류의 다른 행이 삭제된 카드의 URL/임계값으로 돌았다.
    이력(DeepCheckResult)은 남기되 정의 참조만 끊는다(운영 점검 화면의 삭제와 같은 방식).
    """
    from app.models import DeepCheckResult

    if not definition_id:
        return False
    other = (
        db.query(CheckMatrixItem.id)
        .filter(CheckMatrixItem.definition_id == definition_id)
    )
    if keep_item_id is not None:
        other = other.filter(CheckMatrixItem.id != keep_item_id)
    if other.first() is not None:
        return False
    ids = [definition_id] + [
        r[0] for r in db.query(DeepCheckDefinition.id).filter(DeepCheckDefinition.parent_id == definition_id)
    ]
    db.query(DeepCheckResult).filter(DeepCheckResult.definition_id.in_(ids)).update(
        {DeepCheckResult.definition_id: None}, synchronize_session=False,
    )
    db.query(CheckMatrixItem).filter(CheckMatrixItem.definition_id.in_(ids)).update(
        {CheckMatrixItem.definition_id: None}, synchronize_session=False,
    )
    db.query(DeepCheckDefinition).filter(DeepCheckDefinition.id.in_(ids)).delete(synchronize_session=False)
    return True


def reset_item_cells(db: Session, item: CheckMatrixItem) -> None:
    """실행 소스가 바뀐 행의 셀 값/이력을 비운다 — 다른 점검의 값·단위가 섞여 보이지 않게.

    수행 로그(CheckMatrixRun)는 감사 목적으로 남긴다. 새 소스가 수동 입력이면 cron 이 의미가
    없으므로 셀 스케줄도 지운다.
    """
    db.query(CheckMatrixResult).filter(CheckMatrixResult.item_id == item.id).delete(synchronize_session=False)
    db.query(CheckMatrixResultLog).filter(CheckMatrixResultLog.item_id == item.id).delete(synchronize_session=False)
    if item.source_type == CheckMatrixSourceType.manual:
        db.query(CheckMatrixSchedule).filter(CheckMatrixSchedule.item_id == item.id).delete(synchronize_session=False)
