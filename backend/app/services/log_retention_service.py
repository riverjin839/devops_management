"""로그성 테이블 리텐션 정리 — 무한 증가 방지.

``check_matrix_result_logs``/``deep_check_results`` 는 이미 각자 도메인 서비스
(``check_matrix_service.purge_expired_logs`` / ``check_definition_runner.purge_expired_results``)
에 청크 삭제 purge 가 있다. 이 모듈은 그 패턴을 나머지 로그성 테이블에도 동일하게
적용한다 — ``daily_check_logs``/``check_logs``/``k8s_events``/``user_notifications``/
``alert_events`` 는 지금까지 purge 대상이 아니어서 무기한 증가했고, ``audit_logs`` 는
감사 추적 목적상 더 긴 기간을 둔다.

보관 일수는 테이블 성격에 따라 하드코딩한다(운영자가 조정하려면 이 상수만 바꾸면
됨) — check_matrix/deep_check 의 사용자 설정 가능한 ``retention_days`` 와는 별개다
(그쪽은 "점검 이력 조회 기간"이라는 다른 목적의 UI 설정).
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog
from app.models.check_log import CheckLog
from app.models.core_bundle_snapshot import DailyCheckLog
from app.models.alert_event import AlertEvent
from app.models.incident_analysis import IncidentAnalysis
from app.models.agent_conversation import AgentConversation, AgentMessage
from app.models.k8s_event import K8sEvent
from app.models.user_notification import UserNotification, WorkAlarmDismissal
from app.models.k8s_efficiency import K8sEfficiencyRun, K8sNamespaceSample, K8sWorkloadSample
from app.models.ns_migration import NsMigrationRun
from app.models.cilium_datapath import CiliumDatapathRun
from app.models.node_inspector import NodeInspectRun
from app.models.inspector import InspectorRun
from app.models.llm_ops import LlmOpsReport, LlmOpsRun
from app.models.service_config import ServiceConfigApplyRun, ServiceConfigChange
from app.models.common_service import CommonServiceChange, CommonServiceRun, CommonServiceSnapshot
from app.models.system_error_log import SystemErrorLog

# daily_check_logs/check_logs 는 점검 이력 조회 UX 를 감안해 90일, k8s_events 는
# 변경 이벤트라 회전이 빨라 21일, audit_logs 는 감사 추적 목적상 1년,
# user_notifications 는 알림 배지 성격이라 90일이면 충분하다.
# alert_events 는 인시던트 회고에 쓰이므로 90일 — AppSetting["alert_notify.settings"]
# 의 retention_days 로 운영자가 화면에서 조정할 수 있다(아래 _alert_retention_days).
RETENTION_DAYS: dict[str, int] = {
    "daily_check_logs": 90,
    "check_logs": 90,
    "k8s_events": 21,
    "audit_logs": 365,
    # 읽은 알림 90일. 안 읽은 알림은 놓친 일일 수 있어 1년까지 남긴다(_purge_user_notifications).
    "user_notifications": 90,
    "user_notifications_unread": 365,
    # 일정 알람 '오늘 그만 보기' 기록 — 그날만 의미가 있다.
    "work_alarm_dismissals": 30,
    "alert_events": 90,
    # AI 자동 분석 이력 — 알람과 같은 회고 목적이라 동일 90일.
    "incident_analyses": 90,
    # AI 챗봇 대화 — 개인 참고용 이력이라 넉넉히 180일.
    "agent_conversations": 180,
    "agent_messages": 180,
    # k8s 자원 효율화 — NS 샘플은 추이 분석용이라 길게, 워크로드 샘플(컨테이너 JSONB, 대용량)은
    # 추천 윈도(7일)+여유만, 실행 로그는 감사 추적 목적상 1년.
    "k8s_ns_samples": 400,
    "k8s_workload_samples": 8,
    "k8s_efficiency_runs": 365,
    # NS 마이그레이션 실행 로그 — 운영 반영 감사 추적용 1년.
    "ns_migration_runs": 365,
    # 서비스 구성 적용 실행 이력 — 노드 설정 변경 감사 추적용 1년.
    "service_config_apply_runs": 365,
    # 서비스 구성 노드 설정 값 변경 이력 — OS 파라미터 변경 이력과 같은 400일.
    "service_config_changes": 400,
    # Cilium 데이터패스 「지금 수집」 실행 이력 — 진단용이라 90일.
    "cilium_datapath_runs": 90,
    # 노드 인스펙터 실행 이력 — 업그레이드·노드 추가 전 점검 근거(경고 확인자 포함)라 1년.
    "node_inspect_runs": 365,
    # 라이프사이클·K8S 인스펙터 실행 이력 — 단계 전환 근거라 1년.
    # K8S 인스펙터 실행 이력 — DAY 전환 근거라 1년.
    "inspector_runs": 365,
    # K8S LLM OPS 실행 로그(AI 진단·리포트·위키 동기화) — 진단용이라 90일, 운영 점검 리포트는 회고용 1년.
    "llm_ops_runs": 90,
    "llm_ops_reports": 365,
    # 공통 서비스 — 변경 이력은 서비스 구성과 같은 400일, 실행 로그 1년, 수집 스냅샷은 변경 이력과 같은 400일.
    "common_service_changes": 400,
    "common_service_runs": 365,
    "common_service_snapshots": 400,
    # 서버 오류(요청 ID 추적) — 장애 회고용이라 30일.
    "system_error_logs": 30,
}


def _alert_retention_days(db: Session) -> int:
    """알람 보존기간은 UI 설정이 우선 — 읽기 실패 시 기본값으로 폴백."""
    try:
        from app.services.observability.alert_router import get_alert_settings

        return int(get_alert_settings(db).get("retention_days") or RETENTION_DAYS["alert_events"])
    except Exception:  # noqa: BLE001
        return RETENTION_DAYS["alert_events"]

_MAX_BATCHES = 50
_BATCH_SIZE = 5000


def _purge_simple(db: Session, model, ts_column, retention_days: int) -> int:
    """자식 FK 참조가 없는 테이블용 — 청크 단위 삭제 + 배치 상한
    (check_matrix_service.purge_expired_logs 와 동일 패턴)."""
    cutoff = datetime.utcnow() - timedelta(days=retention_days)
    total_deleted = 0
    for _ in range(_MAX_BATCHES):
        ids = [
            row[0]
            for row in db.query(model.id).filter(ts_column < cutoff).limit(_BATCH_SIZE).all()
        ]
        if not ids:
            break
        db.query(model).filter(model.id.in_(ids)).delete(synchronize_session=False)
        db.commit()
        total_deleted += len(ids)
        if len(ids) < _BATCH_SIZE:
            break
    return total_deleted


def _purge_daily_check_logs(db: Session, retention_days: int) -> int:
    """``daily_check_logs`` 청크 삭제.

    ``deep_check_results.daily_check_log_id`` / ``notification_logs.daily_check_log_id``
    가 이 테이블을 참조하지만(FK, ondelete 없음, nullable) 각자 별도 리텐션을 가지므로,
    삭제 대상 배치의 참조만 먼저 NULL 처리해 FK 위반 없이 안전하게 지운다(참조하는
    행 자체는 보존 — 그쪽은 자기 리텐션에 따라 별도로 정리된다).
    """
    from app.models.check_definitions import DeepCheckResult, NotificationLog

    cutoff = datetime.utcnow() - timedelta(days=retention_days)
    total_deleted = 0
    for _ in range(_MAX_BATCHES):
        ids = [
            row[0]
            for row in db.query(DailyCheckLog.id)
            .filter(DailyCheckLog.check_date < cutoff)
            .limit(_BATCH_SIZE)
            .all()
        ]
        if not ids:
            break
        db.query(DeepCheckResult).filter(DeepCheckResult.daily_check_log_id.in_(ids)).update(
            {"daily_check_log_id": None}, synchronize_session=False,
        )
        db.query(NotificationLog).filter(NotificationLog.daily_check_log_id.in_(ids)).update(
            {"daily_check_log_id": None}, synchronize_session=False,
        )
        db.query(DailyCheckLog).filter(DailyCheckLog.id.in_(ids)).delete(synchronize_session=False)
        db.commit()
        total_deleted += len(ids)
        if len(ids) < _BATCH_SIZE:
            break
    return total_deleted


def purge_all(db: Session) -> dict[str, Any]:
    """모든 로그성 테이블을 순회하며 개별 try/except 로 격리 정리.

    한 테이블 실패가 나머지 테이블 정리를 막지 않도록 fault-tolerant 하게 처리한다
    (backup_service 의 per-table 격리 컨벤션과 동일).
    """
    results: dict[str, Any] = {}

    try:
        deleted = _purge_daily_check_logs(db, RETENTION_DAYS["daily_check_logs"])
        results["daily_check_logs"] = {
            "deleted": deleted, "retention_days": RETENTION_DAYS["daily_check_logs"],
        }
    except Exception as e:  # noqa: BLE001
        db.rollback()
        results["daily_check_logs"] = {"error": str(e)[:200]}

    simple_targets = [
        ("check_logs", CheckLog, CheckLog.checked_at),
        ("k8s_events", K8sEvent, K8sEvent.received_at),
        ("audit_logs", AuditLog, AuditLog.created_at),
        ("alert_events", AlertEvent, AlertEvent.received_at),
        ("incident_analyses", IncidentAnalysis, IncidentAnalysis.created_at),
        ("agent_messages", AgentMessage, AgentMessage.created_at),
        ("agent_conversations", AgentConversation, AgentConversation.updated_at),
        ("k8s_ns_samples", K8sNamespaceSample, K8sNamespaceSample.sampled_at),
        ("k8s_workload_samples", K8sWorkloadSample, K8sWorkloadSample.sampled_at),
        ("k8s_efficiency_runs", K8sEfficiencyRun, K8sEfficiencyRun.queued_at),
        ("ns_migration_runs", NsMigrationRun, NsMigrationRun.queued_at),
        ("service_config_apply_runs", ServiceConfigApplyRun, ServiceConfigApplyRun.started_at),
        ("service_config_changes", ServiceConfigChange, ServiceConfigChange.detected_at),
        ("common_service_changes", CommonServiceChange, CommonServiceChange.detected_at),
        ("common_service_runs", CommonServiceRun, CommonServiceRun.started_at),
        ("common_service_snapshots", CommonServiceSnapshot, CommonServiceSnapshot.collected_at),
        ("system_error_logs", SystemErrorLog, SystemErrorLog.created_at),
        ("cilium_datapath_runs", CiliumDatapathRun, CiliumDatapathRun.created_at),
        ("node_inspect_runs", NodeInspectRun, NodeInspectRun.started_at),
        ("inspector_runs", InspectorRun, InspectorRun.started_at),
        ("llm_ops_runs", LlmOpsRun, LlmOpsRun.started_at),
        ("llm_ops_reports", LlmOpsReport, LlmOpsReport.created_at),
    ]
    try:
        results["user_notifications"] = _purge_user_notifications(db)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        results["user_notifications"] = {"error": str(e)[:200]}
    try:
        days = RETENTION_DAYS["work_alarm_dismissals"]
        deleted = _purge_simple(db, WorkAlarmDismissal, WorkAlarmDismissal.created_at, days)
        results["work_alarm_dismissals"] = {"deleted": deleted, "retention_days": days}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        results["work_alarm_dismissals"] = {"error": str(e)[:200]}

    for name, model, ts_column in simple_targets:
        try:
            days = _alert_retention_days(db) if name == "alert_events" else RETENTION_DAYS[name]
            deleted = _purge_simple(db, model, ts_column, days)
            results[name] = {"deleted": deleted, "retention_days": days}
        except Exception as e:  # noqa: BLE001
            db.rollback()
            results[name] = {"error": str(e)[:200]}

    # K8S 리소스 변경 이력 — 보관 일수는 화면 설정(AppSetting k8s_changes.settings.retention_days).
    try:
        from app.services.k8s_changes.collect import get_settings as _k8s_change_settings, purge_old

        results["k8s_resource_changes"] = {"deleted": purge_old(db),
                                           "retention_days": _k8s_change_settings(db)["retention_days"]}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        results["k8s_resource_changes"] = {"error": str(e)[:200]}

    return results


def _purge_user_notifications(db: Session) -> dict:
    """읽은 알림은 90일, 안 읽은 알림은 1년이 지나면 지운다."""
    from datetime import datetime, timedelta

    from sqlalchemy import or_

    now = datetime.utcnow()
    read_cut = now - timedelta(days=RETENTION_DAYS["user_notifications"])
    unread_cut = now - timedelta(days=RETENTION_DAYS["user_notifications_unread"])
    deleted = (
        db.query(UserNotification)
        .filter(or_(
            (UserNotification.is_read.is_(True)) & (UserNotification.created_at < read_cut),
            UserNotification.created_at < unread_cut,
        ))
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": deleted, "retention_days": RETENTION_DAYS["user_notifications"],
            "unread_retention_days": RETENTION_DAYS["user_notifications_unread"]}
