"""
Celery 앱 설정 및 스케줄 태스크
- 점검 매트릭스(check_matrix) 디스패처가 매분 모든 클러스터/항목의 cron 을 평가해 실행
  (구 아침/점심/저녁 하드코딩 스케줄 완전 대체)
"""
from celery import Celery
from celery.exceptions import Retry
from celery.schedules import crontab
from datetime import datetime
import asyncio

from app.config import settings
from app.services import command_trace

# 실행 명령 추적 — 워커 안 subprocess(kubectl·ansible …)도 실행 로그 sink 가 꽂혀 있으면 기록된다.
command_trace.install()

# Celery 앱 생성
celery_app = Celery(
    "k8s_daily_monitor",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
)

# Celery 설정
celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Asia/Seoul",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=300,  # 5분 타임아웃
    # 브로커(Redis)가 느리거나 죽어 있을 때 publish 가 요청 스레드를 오래 물지 않게 — 기본값은 소켓
    # 타임아웃이 없어(블랙홀 네트워크면 무한 대기) "실행" 버튼 요청이 응답없음이 됐다. 몇 초 안에
    # 실패하면 호출부가 수행을 "큐잉 실패" 로 마감해 화면에 사유가 보인다.
    broker_connection_timeout=3,
    broker_transport_options={"socket_timeout": 10, "socket_connect_timeout": 3},
    task_publish_retry_policy={"max_retries": 2, "interval_start": 0, "interval_step": 0.5, "interval_max": 1},
    redis_socket_timeout=5,
    redis_socket_connect_timeout=3,
)

# LLM 자동 분석은 전용 `llm` 큐로 라우팅한다 — 점검/배치잡이 쓰는 기본(celery) 큐의
# 2-slot 워커 풀을 LLM 대기(최대 120s+)로 점유하지 않도록 격리. 소비자는
# `celery -A app.celery_app worker -Q llm --concurrency=1` 로 따로 띄운다
# (deploy/k8s/base/celery/worker-llm.yaml · docker-compose `celery-worker-llm`).
celery_app.conf.task_routes = {
    "app.celery_app.run_auto_incident_analysis": {"queue": "llm"},
    "app.celery_app.run_auto_incident_analysis_k8s_event": {"queue": "llm"},
    "app.celery_app.backfill_embeddings": {"queue": "llm"},
    "app.celery_app.run_llm_ops_analysis": {"queue": "llm"},
    "app.celery_app.run_llm_ops_report": {"queue": "llm"},
    "app.celery_app.sync_llm_wiki_source": {"queue": "llm"},
}

# Beat 스케줄 설정
celery_app.conf.beat_schedule = {
    # 점검 매트릭스 디스패처 — 매분 Cluster.check_cron_expr(core_bundle) +
    # CheckMatrixSchedule(deep_check/addon 행) 을 평가해 due 한 것만 실행.
    "check-matrix-dispatch": {
        "task": "app.celery_app.run_check_matrix_dispatch",
        "schedule": crontab(minute="*"),
        # 워커 슬롯이 밀려 늦게 집힌 디스패치는 버린다 — 다음 분 디스패치와 겹쳐 같은 셀을
        # 두 번 큐잉하지 않게(셀 단위 조건부 claim 과 이중 방어).
        "options": {"expires": 55},
    },
    # 점검 매트릭스 이력 리텐션 정리 (매일 03:00 KST)
    "check-matrix-log-purge": {
        "task": "app.celery_app.run_check_matrix_log_purge",
        "schedule": crontab(hour=3, minute=0),
    },
    # deep_check_results 리텐션 정리 (매일 03:10 KST)
    "deep-check-results-purge": {
        "task": "app.celery_app.run_deep_check_results_purge",
        "schedule": crontab(hour=3, minute=10),
    },
    # 나머지 로그성 테이블(daily_check_logs/check_logs/k8s_events/audit_logs/
    # user_notifications) 리텐션 정리 — 지금까지 purge 대상이 아니어서 무기한
    # 증가했다. 위 두 purge 와 겹치지 않게 03:20 KST.
    "log-tables-purge": {
        "task": "app.celery_app.run_log_tables_purge",
        "schedule": crontab(hour=3, minute=20),
    },
    # 업무 마감 알림 — 담당자에게 내일 마감·오늘 마감·지연 전환(하루 1회, dedupe_key 로 중복 방지). 08:40 KST.
    "work-item-due-reminder": {
        "task": "app.celery_app.run_work_item_due_reminder",
        "schedule": crontab(hour=8, minute=40),
    },
    # 개인 알림 외부 발송(메일·메신저) — 사용자 설정(즉시/하루 요약·방해 금지)에 맞춰 대기 건을 보낸다.
    "user-notify-delivery": {
        "task": "app.celery_app.run_user_notify_delivery",
        "schedule": crontab(minute="*"),
        "options": {"expires": 55},
    },
    # 기술 트렌드 수집 (07:00 KST)
    "daily-trend-collect": {
        "task": "app.celery_app.run_trend_collect",
        "schedule": crontab(hour=7, minute=0),
    },
    # 리소스 수 스냅샷 — 주기는 운영자가 설정(AppSetting cron). 매분 디스패처가 cron 매치 시 수집.
    "resource-count-snapshot-dispatcher": {
        "task": "app.celery_app.dispatch_resource_count_snapshot",
        "schedule": crontab(minute="*"),
    },
    # BatchJob.cron 디스패처 — 매 분마다 등록된 잡들을 스캔하고
    # cron 표현식이 매치하는 잡을 run_batch_job 으로 큐잉.
    "batch-job-dispatcher": {
        "task": "app.celery_app.run_batch_job_dispatcher",
        "schedule": crontab(minute="*"),
    },
    # 클러스터 아이템(현황 카드) 자동 수집 디스패처 — 매시 정각, 스케줄 시(KST) 일치 아이템 수집.
    # 기본 'K8s 노드 수' 아이템은 schedule_hour=1 (새벽 1시) 로 매일 1회 수집된다.
    "cluster-item-dispatcher": {
        "task": "app.celery_app.run_cluster_item_dispatcher",
        "schedule": crontab(minute=0),
    },
    # 서비스 아키텍처 문서 현행화 — 주기는 운영자 설정(AppSetting cron). 매분 디스패처 평가.
    "arch-doc-sync-dispatcher": {
        "task": "app.celery_app.dispatch_architecture_doc_sync",
        "schedule": crontab(minute="*"),
    },
    # 주간보고 자동 생성 — 설정 cron(기본 금 17:00) 평가 후 Confluence 게시.
    "weekly-report-dispatcher": {
        "task": "app.celery_app.dispatch_weekly_report",
        "schedule": crontab(minute="*"),
    },
    # K8S 자원 효율화 — NS/워크로드 request·usage·quota 샘플 수집(클러스터별 cron, 기본 10분)
    # + 추천 생성 + opt-in NS 자동화 평가. 매분 디스패처가 클러스터별 due 를 평가해 팬아웃.
    "k8s-efficiency-dispatcher": {
        "task": "app.celery_app.dispatch_k8s_efficiency_collect",
        "schedule": crontab(minute="*"),
    },
    # K8S 자원 관리 NS 롤링 갱신 — 대형(namespace 모드) 클러스터의 NS 누적기를 오래된 순으로 다시 모으고
    # 전 NS 가 모이면 개요 스냅샷 게시(웹은 읽기만). K8S_ALLOC_ROLLING=off|viewed(기본)|always.
    "k8s-alloc-rolling-dispatcher": {
        "task": "app.celery_app.dispatch_k8s_alloc_rolling",
        "schedule": crontab(minute="*"),
    },
    # 일일 리포트 NS 롤업 — 전날(+재보정용 그 전날) 샘플을 NS 일 단위로 롤업하고
    # 보관 일수(AppSetting `daily_report.settings.retention_days`) 밖 롤업을 정리. 00:20 KST.
    "daily-report-rollup": {
        "task": "app.celery_app.run_daily_report_rollup",
        "schedule": crontab(hour=0, minute=20),
    },
    # 외부 서비스(도메인·IP:Port) 정기 수집 — AppSetting `external_services.settings.schedule_cron`
    # (기본 매시)을 매분 평가해 due 한 클러스터만 수집(역조회는 backend PTR + 기존 SSH 캐시 유지).
    "external-services-dispatcher": {
        "task": "app.celery_app.dispatch_external_services_collect",
        "schedule": crontab(minute="*"),
    },
    # K8S LLM OPS 운영 점검 리포트 — AppSetting llm_ops.settings.report_cron(기본 07:30 Asia/Seoul) 평가 → 리포트 생성(llm 큐).
    "llm-ops-report-dispatcher": {
        "task": "app.celery_app.dispatch_llm_ops_report",
        "schedule": crontab(minute="*"),
    },
    # LLM 위키 소스 동기화 — 소스별 schedule_cron 평가 → 바뀐 문서만 청크·임베딩(llm 큐).
    "llm-wiki-sync-dispatcher": {
        "task": "app.celery_app.dispatch_llm_wiki_sync",
        "schedule": crontab(minute="*"),
    },
    # 서비스 구성 변경 감지 — 설정 주기(기본 5분)가 지난 opt-in(V1 있는) 클러스터의 정적 파드·cilium-config 를 K8S API 로 수집 →
    # 변경 이력·변경/드리프트 알람(containerd·kubelet 파일은 노드 파라미터 에이전트가 보고).
    "service-config-watch-dispatcher": {
        "task": "app.celery_app.dispatch_service_config_watch",
        "schedule": crontab(minute="*"),
    },
    # K8S 리소스 변경 기록 — 설정 주기(AppSetting k8s_changes.settings, 기본 5분)가 지난 클러스터를 클러스터별 태스크로 팬아웃 →
    # 감시 종류 LIST·정규화 본문 비교 → k8s_resource_changes(클러스터 화면 「변경」 뷰·상세 서랍 「변경」 탭).
    "k8s-changes-dispatcher": {
        "task": "app.celery_app.dispatch_k8s_changes",
        "schedule": crontab(minute="*"),
        "options": {"expires": 55},
    },
    # 공통 서비스(LDAP AD·KEYCLOAK·JENKINS·ARGOCD·NEXUS) 설정 변경 감지 — 감시 주기(AppSetting common_services.watch,
    # 기본 30분)가 지난 인스턴스를 인스턴스별 태스크로 팬아웃 → 저장된 접속 정보로 수집·변경 이력·알람.
    "common-services-watch-dispatcher": {
        "task": "app.celery_app.dispatch_common_services_watch",
        "schedule": crontab(minute="*"),
    },
    # 노드 OS 파라미터 에이전트 무응답 감시 — 마지막 보고가 설정(offline_minutes)보다 오래된
    # 노드에 '에이전트 무응답' 알람(열려 있으면 그대로). 에이전트가 죽으면 변경을 감지할 수 없으므로.
    "node-param-agent-watchdog": {
        "task": "app.celery_app.run_node_param_watchdog",
        "schedule": crontab(minute="*/5"),
        "options": {"expires": 240},
    },
}


def _dispatch_jitter() -> float:
    """디스패처 팬아웃 지연(초) — `K8S_DISPATCH_JITTER_SECONDS`(기본 20, 0 이면 즉시)."""
    import os
    import random
    try:
        j = float(os.getenv("K8S_DISPATCH_JITTER_SECONDS", "20"))
    except ValueError:
        j = 20.0
    return random.uniform(0, j) if j > 0 else 0.0


@celery_app.task(bind=True, name="app.celery_app.run_check_matrix_dispatch", ignore_result=True)
def run_check_matrix_dispatch(self):
    """점검 매트릭스 디스패처 — 매분 실행, due 한 core_bundle(Cluster.check_cron_expr) +
    항목별 스케줄(CheckMatrixSchedule) 을 평가해 그 자리에서 동기 실행.

    구 run_scheduled_check/run_scheduled_single_check(고정 09/13/18시 + CheckSchedule
    on/off) 를 완전 대체. core_bundle 실행은 기존 DailyChecker.run_daily_check() 를
    그대로 호출하므로 Cluster.status authority·AI 리뷰 파이프라인은 무변경.
    """
    import logging
    from app.database import SessionLocal
    from app.services import check_matrix_service as cms

    db = SessionLocal()
    try:
        import os
        try:
            jitter = float(os.getenv("K8S_DISPATCH_JITTER_SECONDS", "20"))
        except ValueError:
            jitter = 20.0
        return cms.dispatch_due(db, jitter_seconds=jitter)
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("run_check_matrix_dispatch failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(
    bind=True,
    name="app.celery_app.run_check_matrix_core_bundle_one",
    time_limit=180,
    soft_time_limit=150,
    ignore_result=True,
)
def run_check_matrix_core_bundle_one(self, cluster_id: str):
    """디스패처가 fan-out 한 단일 클러스터 core_bundle 실행.

    독립된 time_limit 을 가지므로 이 클러스터가 느리거나 멎어도 같은 분에 큐잉된
    다른 클러스터/셀 태스크에 영향을 주지 않는다(과거엔 디스패처 태스크 하나 안에서
    전 클러스터를 직렬 실행해 하나가 느리면 전체가 5분 SIGKILL 로 유실됐다).
    """
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.services import check_matrix_service as cms

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found", "cluster_id": cluster_id}
        cms.run_core_bundle(db, cluster)
        return {"cluster_id": cluster_id, "ok": True}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("check-matrix core_bundle task failed cluster_id=%s: %s", cluster_id, e)
        return {"error": str(e)[:200], "cluster_id": cluster_id}
    finally:
        db.close()


@celery_app.task(
    bind=True,
    name="app.celery_app.run_check_matrix_cell_one",
    time_limit=280,
    soft_time_limit=240,
    ignore_result=True,
)
def run_check_matrix_cell_one(self, item_id: str, cluster_id: str):
    """디스패처가 fan-out 한 단일 item×cluster 셀(deep_check/addon) 실행."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster, CheckMatrixItem
    from app.services import check_matrix_service as cms

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        item = db.query(CheckMatrixItem).filter(CheckMatrixItem.id == item_id).first()
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if item is None or cluster is None:
            return {
                "error": "item or cluster not found",
                "item_id": item_id,
                "cluster_id": cluster_id,
            }
        # 큐잉(지터 최대 20초) 사이에 항목이 꺼졌거나 셀 스케줄이 꺼졌으면 실행하지 않는다.
        from app.models import CheckMatrixSchedule
        sch = (
            db.query(CheckMatrixSchedule)
            .filter(CheckMatrixSchedule.item_id == item.id, CheckMatrixSchedule.cluster_id == cluster.id)
            .first()
        )
        if not item.enabled or sch is None or not sch.enabled or not sch.cron_expr:
            return {"item_id": item_id, "cluster_id": cluster_id, "executed": False, "skipped": "disabled"}
        executed = cms.execute_item_for_cluster(db, item, cluster)
        return {"item_id": item_id, "cluster_id": cluster_id, "executed": executed}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception(
            "check-matrix cell task failed item_id=%s cluster_id=%s: %s", item_id, cluster_id, e,
        )
        return {"error": str(e)[:200], "item_id": item_id, "cluster_id": cluster_id}
    finally:
        db.close()


@celery_app.task(
    bind=True,
    name="app.celery_app.run_check_matrix_definition_one",
    time_limit=280,
    soft_time_limit=240,
    ignore_result=True,
)
def run_check_matrix_definition_one(self, definition_id: str, cluster_id: str):
    """디스패처가 fan-out 한 단일 DeepCheckDefinition×cluster 실행."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.services import check_matrix_service as cms

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found", "cluster_id": cluster_id}
        return cms.execute_definition_for_cluster(db, definition_id, cluster)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception(
            "check-matrix definition task failed definition_id=%s cluster_id=%s: %s",
            definition_id, cluster_id, e,
        )
        return {
            "error": str(e)[:200],
            "definition_id": definition_id,
            "cluster_id": cluster_id,
        }
    finally:
        db.close()


@celery_app.task(
    bind=True,
    name="app.celery_app.run_check_matrix_run_one",
    time_limit=280,
    soft_time_limit=240,
    ignore_result=True,
)
def run_check_matrix_run_one(self, run_id: str):
    """사용자가 트리거한 일괄 수행(클러스터 열 / 항목 행)의 개별 셀 실행.

    ``CheckMatrixRun`` 이 이미 queued 로 만들어져 있고, 이 태스크는 그 레코드를
    running → success/failed/skipped 로 진행시킨다. 셀마다 독립 태스크라 느린
    클러스터 하나가 나머지 셀을 막지 않는다.
    """
    import logging
    from app.database import SessionLocal
    from app.models.check_matrix import CheckMatrixRun, CheckMatrixRunState
    from app.services import check_matrix_service as cms
    from app.services.tenant_concurrency import WAIT_INTERVAL, TenantRunLimitTimeout, acquire_run_slot

    db = SessionLocal()
    try:
        run = db.query(CheckMatrixRun).filter(CheckMatrixRun.id == run_id).first()
        if run is None or run.run_state != CheckMatrixRunState.queued:
            return {"run_id": run_id, "skipped": True}

        def _note(msg: str) -> None:
            run.message = msg  # 수행 로그의 대기 중 행에 사유 표시
            db.commit()
            cms._progress(db, run, f"대기 — {msg}")

        try:
            # 매트릭스는 queued 30분 초과 run 을 stale 로 마감하므로(_sweep_stale_runs) 대기는 20분까지.
            slot = acquire_run_slot(self, db, cluster_id=run.cluster_id, kind="check_matrix_run",
                                    ref=run_id, label="점검 매트릭스 셀", on_wait=_note,
                                    max_wait_retries=20 * 60 // WAIT_INTERVAL)
        except TenantRunLimitTimeout as e:
            cms._finish_run(run, CheckMatrixRunState.failed, error=str(e))
            db.commit()
            return {"run_id": run_id, "error": "tenant_limit_timeout"}
        try:
            return cms.execute_run(db, run_id)
        finally:
            slot.release()
    except Retry:
        raise  # 테넌트 슬롯 대기 — 재시도 예외는 삼키지 않는다
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("check-matrix run task failed run_id=%s: %s", run_id, e)
        return {"error": str(e)[:200], "run_id": run_id}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_check_matrix_log_purge", ignore_result=True)
def run_check_matrix_log_purge(self):
    """점검 매트릭스 이력 리텐션 정리 — 매일 03:00 KST, 설정된 보관 일수 초과분 청크 삭제."""
    import logging
    from app.database import SessionLocal
    from app.services import check_matrix_service as cms

    db = SessionLocal()
    try:
        return cms.purge_expired_logs(db)
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("run_check_matrix_log_purge failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_resource_counts")
def collect_resource_counts(self):
    """전 클러스터 리소스 수 스냅샷(하루 1회). 일일점검 리뷰 추세용.

    클러스터 조회 + 직렬 수집(클러스터 수가 많지 않고 카운트는 가벼움). 한 클러스터
    실패가 다음 클러스터를 막지 않도록 개별 try/except.
    """
    from app.database import SessionLocal
    from app.models import Cluster, SnapshotSource
    from app.services import resource_count_service as rcs

    db = SessionLocal()
    results: list[dict] = []
    try:
        for cluster in db.query(Cluster).all():
            try:
                snap = rcs.collect_for_cluster(db, cluster, source=SnapshotSource.auto.value)
                results.append({"cluster": cluster.name, "snapshot_id": str(snap.id)})
            except Exception as e:  # noqa: BLE001
                db.rollback()
                results.append({"cluster": cluster.name, "error": str(e)[:200]})
        return {"executed_at": datetime.now().isoformat(), "results": results}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_resource_counts_one")
def collect_resource_counts_one(self, cluster_id: str, user_id: str | None = None):
    """단일 클러스터 리소스 수 스냅샷 — 수동 "지금 스냅샷"(비동기) 용.

    동기 요청에서 돌리면 big k8s 에서 게이트웨이 타임아웃(504) → 큐잉해서 worker 가 처리.
    """
    import logging
    from app.database import SessionLocal
    from app.models import Cluster, SnapshotSource
    from app.services import resource_count_service as rcs

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found", "cluster_id": cluster_id}
        snap = rcs.collect_for_cluster(db, cluster, source=SnapshotSource.manual.value, user_id=user_id)
        return {"cluster": cluster.name, "snapshot_id": str(snap.id), "counts": snap.counts}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("manual snapshot failed cluster=%s: %s", cluster_id, e)
        return {"error": str(e)[:200], "cluster_id": cluster_id}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_resource_count_snapshot", ignore_result=True)
def dispatch_resource_count_snapshot(self):
    """운영자 설정 cron 에 맞춰 리소스 수 스냅샷을 트리거(매분 평가).

    배치잡 디스패처와 동일하게 croniter + tz + last_run 앵커로 cron 틱당 최대 1회 발사.
    """
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal
    from app.services import resource_count_service as rcs

    log = logging.getLogger(__name__)
    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": False, "reason": "croniter_missing"}

    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = ZoneInfo("Asia/Seoul")

    db = SessionLocal()
    try:
        sch = rcs.get_schedule(db)
        if not sch.get("enabled"):
            return {"dispatched": False, "reason": "disabled"}
        cron_expr = (sch.get("cron") or "").strip()
        if not croniter.is_valid(cron_expr):
            return {"dispatched": False, "reason": "invalid_cron"}

        now_aware = datetime.now(_tz.utc).astimezone(tz)
        now_naive = now_aware.replace(tzinfo=None)
        last = sch.get("last_run_at")
        if last:
            try:
                anchor = datetime.fromisoformat(last).astimezone(tz).replace(tzinfo=None)
            except Exception:  # noqa: BLE001
                anchor = now_naive - timedelta(days=1)
        else:
            anchor = now_naive - timedelta(days=1)

        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            return {"dispatched": False, "reason": "cron_eval_error"}

        if next_fire > now_naive:
            return {"dispatched": False, "reason": "not_due", "next_fire": next_fire.isoformat()}

        # due → 수집 트리거 + last_run 갱신(현재 UTC iso)
        collect_resource_counts.delay()
        rcs.set_schedule(db, sch["enabled"], cron_expr, last_run_at=datetime.now(_tz.utc).isoformat())
        return {"dispatched": True, "fired_at": now_aware.isoformat()}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.sync_all_architecture_docs", ignore_result=True)
def sync_all_architecture_docs(self):
    """auto_sync_enabled 문서 전체 현행화 — 문서 하나의 실패가 배치를 막지 않는다."""
    import logging
    from app.database import SessionLocal
    from app.models import LakeService
    from app.models.service_arch_doc import ServiceArchDoc
    from app.services import architecture_doc_service as ads

    log = logging.getLogger(__name__)
    db = SessionLocal()
    synced, failed = 0, 0
    try:
        docs = (
            db.query(ServiceArchDoc)
            .filter(ServiceArchDoc.auto_sync_enabled.is_(True))
            .all()
        )
        for doc in docs:
            service = db.query(LakeService).filter(
                LakeService.id == doc.lake_service_id, LakeService.enabled.is_(True)
            ).first()
            if service is None:
                continue
            try:
                res = ads.sync_doc(db, service, triggered_by="scheduled")
                if res.last_sync_status == "failed":
                    failed += 1
                else:
                    synced += 1
            except Exception as e:  # noqa: BLE001
                db.rollback()
                failed += 1
                log.exception("arch doc scheduled sync 실패 service=%s: %s", doc.lake_service_id, e)
        return {"synced": synced, "failed": failed}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_architecture_doc_sync", ignore_result=True)
def dispatch_architecture_doc_sync(self):
    """운영자 설정 cron 에 맞춰 아키텍처 문서 현행화 트리거(매분 평가).

    리소스 스냅샷 디스패처와 동일 — croniter + tz + last_run 앵커로 cron 틱당 최대 1회.
    """
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal
    from app.services import architecture_doc_service as ads

    log = logging.getLogger(__name__)
    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": False, "reason": "croniter_missing"}

    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = ZoneInfo("Asia/Seoul")

    db = SessionLocal()
    try:
        sch = ads.get_schedule(db)
        if not sch.get("enabled"):
            return {"dispatched": False, "reason": "disabled"}
        cron_expr = (sch.get("cron") or "").strip()
        if not croniter.is_valid(cron_expr):
            return {"dispatched": False, "reason": "invalid_cron"}

        now_aware = datetime.now(_tz.utc).astimezone(tz)
        now_naive = now_aware.replace(tzinfo=None)
        last = sch.get("last_run_at")
        if last:
            try:
                anchor = datetime.fromisoformat(last).astimezone(tz).replace(tzinfo=None)
            except Exception:  # noqa: BLE001
                anchor = now_naive - timedelta(days=1)
        else:
            anchor = now_naive - timedelta(days=1)

        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            return {"dispatched": False, "reason": "cron_eval_error"}

        if next_fire > now_naive:
            return {"dispatched": False, "reason": "not_due", "next_fire": next_fire.isoformat()}

        sync_all_architecture_docs.delay()
        ads.set_schedule(db, sch["enabled"], cron_expr, last_run_at=datetime.now(_tz.utc).isoformat())
        return {"dispatched": True, "fired_at": now_aware.isoformat()}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.generate_arch_doc_llm", ignore_result=True)
def generate_arch_doc_llm(self, doc_id: str):
    """아키텍처 문서 LLM enrichment — 최초 sync 시 백그라운드 1회 (fail-safe).

    LLM 호출은 ``generate_llm_content`` 안에서 클러스터 소유 테넌트의 라우팅 컨텍스트로 감싼다
    (수동 재생성과 같은 경로, 정책 ⑨). 예기치 않은 예외로 끝나면 pending 에 고착되지 않게
    llm_status=error + 사유를 남긴다(남기지 못해도 조회 시 10분 후 error 로 복구된다).
    """
    import logging
    from app.database import SessionLocal
    from app.models import LakeService
    from app.models.service_arch_doc import ServiceArchDoc
    from app.services import architecture_doc_service as ads

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        doc = db.query(ServiceArchDoc).filter(ServiceArchDoc.id == doc_id).first()
        if doc is None:
            return {"error": "doc not found", "doc_id": doc_id}
        service = db.query(LakeService).filter(LakeService.id == doc.lake_service_id).first()
        if service is None:
            return {"error": "service not found", "doc_id": doc_id}
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            doc = loop.run_until_complete(ads.generate_llm_content(db, doc, service))
        finally:
            loop.close()
        return {"doc_id": doc_id, "llm_status": doc.llm_status}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("generate_arch_doc_llm 실패 doc=%s: %s", doc_id, e)
        try:
            stuck = db.query(ServiceArchDoc).filter(ServiceArchDoc.id == doc_id).first()
            if stuck is not None and stuck.llm_status == "pending":
                ads.record_llm_failure(
                    db, stuck, status="error",
                    message=f"AI 분석 작업이 예외로 중단됐습니다: {str(e)[:200]}", code="task_exception",
                )
                db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
            log.warning("generate_arch_doc_llm: 실패 상태 기록 실패 doc=%s", doc_id, exc_info=True)
        return {"error": str(e)[:200], "doc_id": doc_id}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_trend_collect", ignore_result=True)
def run_trend_collect(self):
    """매일 07:00 KST 기술 트렌드 수집 — 증분(소스별 마지막 성공 수집 이후분만, A-10).

    화면의 수동 수집과 같은 다이제스트 락을 쓴다 — 이미 수집 중이면 건너뛴다(중복 삽입 방지, A-9).
    """
    import logging
    from datetime import date as _date

    from app.database import SessionLocal
    from app.services.trends.collect_lock import collect_lock
    from app.services.trends.trend_service import TrendService

    today = _date.today()
    token = collect_lock.acquire(today)
    if token is None:
        logging.getLogger(__name__).info("run_trend_collect: %s 다이제스트를 이미 수집 중 — 건너뜀", today)
        return {"digest_date": str(today), "status": "skipped", "reason": "이미 수집 중입니다"}

    db = SessionLocal()
    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)
        svc = TrendService(db)
        digest = loop.run_until_complete(
            svc.run_daily_collect(today, lookback_days=None, lock_token=token)
        )
        token = None  # run_daily_collect 가 해제했다
        return {
            "digest_date": str(digest.digest_date),
            "status": digest.status,
            "item_count": digest.item_count,
            "error_message": digest.error_message,
        }
    finally:
        if token is not None:
            collect_lock.release(today, token)
        loop.close()
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_batch_job")
def run_batch_job(
    self,
    job_id: str,
    *,
    password: str | None = None,
    private_key: str | None = None,
    trigger: str = "schedule",
    triggered_by_user_id: str | None = None,
    triggered_by_username: str | None = None,
):
    """Execute a registered batch job by id.

    Used for scheduled runs (Celery Beat) and ad-hoc background triggers
    (`trigger="bulk"` from the bulk-run endpoint, which passes the
    requesting user via `triggered_by_*` so the resulting BatchJobRun keeps
    an admin-visible record of who queued it — pure `trigger="schedule"`
    runs from Beat leave these None). If `password`/`private_key` are not
    supplied, `execute_job` falls back to the encrypted credentials saved
    on the BatchJob row.
    """
    from uuid import UUID
    from app.database import SessionLocal
    from app.services.batch_job_service import get_job_or_404

    db = SessionLocal()
    try:
        job = get_job_or_404(db, UUID(job_id))
        if not job.enabled:
            return {"job_id": job_id, "skipped": True, "reason": "disabled"}

        # 멀티테넌시 5단계 — 클러스터 소유 테넌트의 동시 실행 상한. 차 있으면 재시도로 돌려보낸다.
        from app.services.tenant_concurrency import TenantRunLimitTimeout, acquire_run_slot
        try:
            slot = acquire_run_slot(self, db, cluster_id=job.cluster_id, kind="batch_job",
                                    ref=job_id, label=job.name)
        except TenantRunLimitTimeout as e:
            _record_batch_job_wait_timeout(db, job, str(e), trigger=trigger,
                                           user_id=triggered_by_user_id, username=triggered_by_username)
            return {"job_id": job_id, "skipped": True, "reason": "tenant_limit_timeout"}

        try:
            return _run_batch_job_body(self, db, job, job_id, password=password, private_key=private_key,
                                       trigger=trigger, triggered_by_user_id=triggered_by_user_id,
                                       triggered_by_username=triggered_by_username)
        finally:
            slot.release()
    finally:
        db.close()


def _record_batch_job_wait_timeout(db, job, message: str, *, trigger: str,
                                   user_id: str | None, username: str | None) -> None:
    """테넌트 슬롯 대기 초과 — 실행 이력에 실패 행을 남겨 "로그 보기"에서 사유가 보이게 한다."""
    from app.models.batch_job import BatchJobRun

    now = datetime.utcnow()
    try:
        db.add(BatchJobRun(
            job_id=job.id, status="error", trigger=trigger, triggered_by_user_id=user_id,
            triggered_by_username=username, error=message[:1000], stderr=message,
            steps=[{"id": "tenant_slot", "label": "테넌트 실행 슬롯", "status": "failed", "detail": message}],
            duration_ms=0, started_at=now, finished_at=now,
        ))
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()


def _run_batch_job_body(self, db, job, job_id: str, *, password, private_key, trigger,
                        triggered_by_user_id, triggered_by_username):
    from app.services.batch_job_service import execute_job

    # "중지" 요청이 이 실행을 revoke(terminate=True) 로 찾아 죽일 수 있도록
    # 자기 자신의 celery task id 를 잡에 기록해둔다. execute_job 이 끝나면
    # (성공/실패 불문) 항상 다시 None 으로 지운다.
    job.active_task_id = self.request.id
    db.commit()

    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        try:
            run, result = loop.run_until_complete(
                execute_job(
                    db,
                    job,
                    password=password,
                    private_key=private_key,
                    trigger=trigger,
                    triggered_by_user_id=triggered_by_user_id,
                    triggered_by_username=triggered_by_username,
                )
            )
        finally:
            # execute_job 이 정상 경로(_run_and_record)를 못 타고 일찍 raise 하는
            # 예외적인 경우(예: UnknownJobType)에도 active_task_id 는 항상 정리한다.
            if job.active_task_id == self.request.id:
                job.active_task_id = None
                db.commit()
    finally:
        loop.close()

    return {
        "job_id": job_id,
        "run_id": str(run.id),
        "status": result.status,
        "duration_ms": result.duration_ms,
    }


@celery_app.task(bind=True, name="app.celery_app.run_batch_job_dispatcher", ignore_result=True)
def run_batch_job_dispatcher(self):
    """Scan registered BatchJob rows and queue any whose cron expression
    is due. Runs every minute via Celery Beat.

    A job fires when its cron's "previous fire time" is strictly newer
    than ``last_run_at`` — that way Beat downtime (worker restart, brief
    outage) doesn't cause a flood of catch-up runs, and a normal-running
    minute fires each cron at most once.

    Design Ref: §2.3.2 — tz-aware dispatcher.
    croniter is timezone-naive, so we convert ``last_run_at`` (naive UTC
    in DB) and ``now`` to ``settings.batch_jobs_timezone`` before passing
    them. The DB column itself stays naive UTC — no migration.
    """
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal
    from app.models import BatchJob
    from app.services.batch_jobs import get_executor

    log = logging.getLogger(__name__)

    try:
        from croniter import croniter
    except ImportError:
        log.warning("croniter not installed — batch job dispatcher disabled")
        return {"dispatched": 0, "reason": "croniter_missing"}

    # Resolve timezone with safe fallback so a typo in BATCH_JOBS_TIMEZONE
    # never kills the dispatcher for all jobs.
    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
        tz_name = settings.batch_jobs_timezone
    except (ZoneInfoNotFoundError, ValueError, OSError):
        log.warning(
            "invalid BATCH_JOBS_TIMEZONE=%r — falling back to Asia/Seoul",
            settings.batch_jobs_timezone,
        )
        tz = ZoneInfo("Asia/Seoul")
        tz_name = "Asia/Seoul"

    db = SessionLocal()
    dispatched: list[str] = []
    skipped_reasons: dict[str, int] = {}
    try:
        now_utc = datetime.now(_tz.utc)
        now_aware = now_utc.astimezone(tz)
        check_at = now_utc.replace(tzinfo=None)  # naive UTC — DB 컬럼과 동일 기준
        jobs = (
            db.query(BatchJob)
            .filter(BatchJob.enabled.is_(True))
            .filter(BatchJob.cron.isnot(None))
            .all()
        )
        for job in jobs:
            # 매 분 평가 결과를 잡에 기록 → 운영자가 "왜 스케줄이 안 돌았는지" 확인 가능.
            note: str | None = None
            cron_expr = (job.cron or "").strip()
            if not cron_expr:
                continue
            executor = get_executor(job.job_type)
            job_needs_ssh = True if executor is None else executor.requires_ssh
            if not croniter.is_valid(cron_expr):
                skipped_reasons["invalid_cron"] = skipped_reasons.get("invalid_cron", 0) + 1
                note = "cron 표현식 오류"
            elif job_needs_ssh and not (job.encrypted_password or job.encrypted_private_key):
                # No saved credentials → unattended run can't authenticate.
                # (수동 실행은 요청에 비밀번호를 실어 동작하지만, 무인 스케줄은 저장 자격증명 필요)
                skipped_reasons["no_credentials"] = skipped_reasons.get("no_credentials", 0) + 1
                note = "저장된 자격증명 없음 — 무인 실행 불가 (자격증명 저장 필요)"
            else:
                # last_run_at is naive UTC in DB. Re-attach UTC tzinfo, then convert
                # to the configured zone so croniter interprets cron in the operator's tz.
                raw_anchor = job.last_run_at or (now_utc - timedelta(days=1)).replace(tzinfo=None)
                anchor_naive = raw_anchor.replace(tzinfo=_tz.utc).astimezone(tz).replace(tzinfo=None)
                now_naive = now_aware.replace(tzinfo=None)
                try:
                    next_fire = croniter(cron_expr, anchor_naive).get_next(datetime)
                except Exception:
                    skipped_reasons["cron_eval_error"] = skipped_reasons.get("cron_eval_error", 0) + 1
                    note = "cron 평가 오류"
                else:
                    if next_fire > now_naive:
                        note = f"대기 — 다음 실행 {next_fire:%Y-%m-%d %H:%M} ({tz_name})"
                    else:
                        # anchor(last_run_at)를 큐잉 시점에 바로 전진시킨다. 예전엔
                        # execute_job 이 실제로 "끝난" 뒤에야 last_run_at 을 갱신했는데,
                        # 워커가 바빠서 큐잉된 태스크가 1분 안에 시작도 못 하면 다음 분
                        # 디스패처가 여전히 옛 anchor 를 보고 같은 잡을 또 큐잉했다
                        # (etcd defrag 같은 잡이 중복 실행될 수 있었음). execute_job 이
                        # 완료 후 다시 last_run_at 을 finished_at 으로 갱신하므로 anchor 는
                        # 계속 전진만 한다(역행 없음).
                        run_batch_job.delay(str(job.id))
                        dispatched.append(str(job.id))
                        job.last_run_at = check_at
                        note = "실행 큐잉됨"

            job.last_schedule_check_at = check_at
            if note is not None:
                job.last_schedule_note = note

        try:
            db.commit()
        except Exception:
            db.rollback()

        return {
            "checked": len(jobs),
            "dispatched": len(dispatched),
            "dispatched_ids": dispatched,
            "skipped": skipped_reasons,
            "executed_at": now_aware.isoformat(),
            "timezone": tz_name,
        }
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_review_and_notify", ignore_result=True)
def run_review_and_notify(self, daily_check_log_id: str):
    """Ollama 기반 AI 리뷰 생성 → DailyCheckLog 에 저장 → 알림 채널 fan-out.

    DailyChecker.run_daily_check() commit 직후 .delay() 로 호출된다.
    Ollama / Notifier 가 fail-safe 라 이 태스크가 raise 해도 점검 자체는 영향 없음.
    """
    from app.database import SessionLocal
    from app.services.review_service import ReviewService

    db = SessionLocal()
    try:
        svc = ReviewService(db)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            result = loop.run_until_complete(svc.review_and_persist(daily_check_log_id))
        finally:
            loop.close()

        # 알림은 best-effort. 실패해도 리뷰 결과는 남는다.
        try:
            from app.services.notifier import notify_for_check_log
            notify_for_check_log(db, daily_check_log_id)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("Notifier dispatch failed")

        return {
            "daily_check_log_id": daily_check_log_id,
            "ai_status": result.get("ai_status"),
        }
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_single_check")
def run_single_check(self, cluster_id: str):
    """단일 클러스터 체크 실행 (수동)"""
    from app.database import SessionLocal
    from app.models import CheckScheduleType
    from app.services.core_bundle_checker import DailyChecker

    db = SessionLocal()

    try:
        checker = DailyChecker(db)

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        result = loop.run_until_complete(
            checker.run_daily_check(cluster_id, CheckScheduleType.manual)
        )
        loop.close()

        return {
            "cluster_id": cluster_id,
            "status": result.overall_status.value,
            "api_server_status": result.api_server_status.value,
            "total_nodes": result.total_nodes,
            "ready_nodes": result.ready_nodes,
            "checked_at": result.checked_at.isoformat()
        }

    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_cluster_item_dispatcher", ignore_result=True)
def run_cluster_item_dispatcher(self):
    """현황 카드(ClusterItem) 자동 수집 디스패처 — 매시 정각 실행(Beat).

    현재 시(KST)와 아이템의 schedule_hour 가 일치하고 auto_enabled 인
    아이템을 수집한다. 기본 'K8s 노드 수' 는 schedule_hour=1 → 매일 새벽 1시.
    """
    from datetime import datetime, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.database import SessionLocal
    from app.services import cluster_item_service as cis

    try:
        tz = ZoneInfo("Asia/Seoul")
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = None
    now_hour = (
        datetime.now(_tz.utc).astimezone(tz).hour if tz else datetime.utcnow().hour
    )

    db = SessionLocal()
    try:
        results = cis.run_due_auto_items(db, now_hour)
        return {
            "executed_at": datetime.now().isoformat(),
            "hour_kst": now_hour,
            "fired": len(results),
            "results": results,
        }
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_ops_check_batch")
def run_ops_check_batch(self, run_id: str):
    """운영 점검 콘솔 — 선택한 항목 묶음(OpsCheckRun)을 백그라운드 실행.

    항목마다 진행 상태/결과를 즉시 커밋하므로 콘솔이 폴링으로 진행률을 본다.
    """
    from app.database import SessionLocal
    from app.models.ops_check import OpsCheckRun, OpsCheckRunItem
    from app.services.ops_check_service import OpsCheckService
    from app.services.tenant_concurrency import TenantRunLimitTimeout, acquire_run_slot

    db = SessionLocal()
    try:
        run = db.query(OpsCheckRun).filter(OpsCheckRun.id == run_id).first()
        if run is None or run.status not in ("pending",):
            return {"run_id": run_id, "skipped": True}

        def _note(msg: str, *, fail: bool = False) -> None:
            # 대기 사유를 아직 안 돈 항목의 메시지로 보여준다(콘솔이 항목 메시지를 폴링).
            for it in db.query(OpsCheckRunItem).filter(OpsCheckRunItem.run_id == run.id,
                                                       OpsCheckRunItem.status == "queued").all():
                it.message = msg
                if fail:
                    it.status = "error"
                    it.finished_at = datetime.utcnow()
            if fail:
                run.status = "done"
                run.error_count = run.total or 0
                run.finished_at = datetime.utcnow()
            db.commit()

        try:
            slot = acquire_run_slot(self, db, cluster_id=run.cluster_id, kind="ops_check",
                                    ref=run_id, label=f"운영 점검 {run.total or 0}건", on_wait=_note)
        except TenantRunLimitTimeout as e:
            _note(str(e), fail=True)
            return {"run_id": run_id, "error": "tenant_limit_timeout"}
        try:
            OpsCheckService(db).execute_run(run_id)
        finally:
            slot.release()
        return {"run_id": run_id, "status": "done"}
    except Retry:
        raise  # 테넌트 슬롯 대기 — 재시도 예외는 삼키지 않는다
    except Exception as e:  # noqa: BLE001
        import logging
        logging.getLogger(__name__).exception("run_ops_check_batch failed (%s): %s", run_id, e)
        return {"run_id": run_id, "error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_deep_check_for_cluster")
def run_deep_check_for_cluster(self, cluster_id: str, daily_check_log_id: str | None = None):
    """클러스터의 enabled deep check 전체를 백그라운드로 실행 + AI 리뷰 큐잉.

    수동 "지금 실행"(POST /deep-check/run/{cluster_id}) 이 exec·파드생성 다수를
    직렬로 도는 동안 요청이 블로킹/504 되는 것을 막기 위해 worker 로 넘긴다.
    """
    from app.database import SessionLocal
    from app.services.check_definition_runner import DeepCheckService
    from app.services.tenant_concurrency import TenantRunLimitTimeout, acquire_run_slot

    db = SessionLocal()
    try:
        slot = acquire_run_slot(self, db, cluster_id=cluster_id, kind="deep_check", ref=cluster_id,
                                label="클러스터 심층 점검")
    except TenantRunLimitTimeout as e:
        import logging
        logging.getLogger(__name__).warning("run_deep_check_for_cluster(%s): %s", cluster_id, e)
        db.close()
        return {"cluster_id": cluster_id, "error": str(e)[:200]}
    except BaseException:
        db.close()
        raise
    try:
        svc = DeepCheckService(db)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            n, log_id = loop.run_until_complete(
                svc.run_for_cluster(
                    cluster_id,
                    in_cluster=False,
                    daily_check_log_id=daily_check_log_id,
                )
            )
        finally:
            loop.close()

        if log_id:
            try:
                run_review_and_notify.delay(log_id)
            except Exception:  # noqa: BLE001
                import logging
                logging.getLogger(__name__).warning(
                    "run_deep_check_for_cluster: review 큐잉 실패 (log=%s)", log_id
                )
        return {"cluster_id": cluster_id, "checks_run": n, "daily_check_log_id": log_id}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        import logging
        logging.getLogger(__name__).exception(
            "run_deep_check_for_cluster failed (%s): %s", cluster_id, e
        )
        return {"cluster_id": cluster_id, "error": str(e)[:200]}
    finally:
        slot.release()
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_deep_check_results_purge", ignore_result=True)
def run_deep_check_results_purge(self):
    """deep_check_results 리텐션 정리 — 매일 03:10 KST, 보관일수 초과분 청크 삭제.

    check_matrix_result_logs 와 동일하게 무한 증가를 막는다(각 cron 실행마다 행 적재).
    """
    import logging
    from app.database import SessionLocal
    from app.services.check_definition_runner import purge_expired_results

    db = SessionLocal()
    try:
        return purge_expired_results(db)
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("run_deep_check_results_purge failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_log_tables_purge", ignore_result=True)
def run_log_tables_purge(self):
    """daily_check_logs/check_logs/k8s_events/audit_logs/user_notifications 리텐션
    정리 — 매일 03:20 KST. 테이블별 보관일수는 log_retention_service.RETENTION_DAYS.
    """
    import logging
    from app.database import SessionLocal
    from app.services import log_retention_service

    db = SessionLocal()
    try:
        return log_retention_service.purge_all(db)
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("run_log_tables_purge failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_daily_report_rollup", time_limit=900, ignore_result=True)
def run_daily_report_rollup(self, days: int = 2):
    """일일 리포트 NS 롤업 — 어제부터 `days` 일치(늦게 도착한 샘플 보정) 재계산 + 보관기간 밖 정리."""
    import logging
    from app.database import SessionLocal
    from app.services.k8s_efficiency import daily_report

    db = SessionLocal()
    try:
        return daily_report.rollup_recent(db, days=days)
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("run_daily_report_rollup failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_node_param_watchdog", ignore_result=True)
def run_node_param_watchdog(self):
    """노드 OS 파라미터 에이전트 무응답 감시 — ``services/node_param_watch/service.run_watchdog``."""
    import logging

    from app.database import SessionLocal
    from app.services.node_param_watch.service import run_watchdog

    db = SessionLocal()
    try:
        return run_watchdog(db)
    except Exception as exc:  # noqa: BLE001 — 다음 주기에 다시 돈다
        db.rollback()
        logging.getLogger(__name__).warning("node-param watchdog 실패: %s", exc)
        return {"error": str(exc)}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_external_services_collect", ignore_result=True)
def dispatch_external_services_collect(self):
    """외부 서비스 정기 수집 디스패처 — 설정 cron 을 클러스터별 마지막 수집 시각 기준으로 평가해 팬아웃."""
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal
    from app.models import Cluster
    from app.models.external_service import ExternalServiceSnapshot
    from app.services import external_services as es

    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": [], "reason": "croniter_missing"}
    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = ZoneInfo("Asia/Seoul")

    db = SessionLocal()
    fired: list[str] = []
    try:
        cfg = es.get_settings(db)
        cron_expr = cfg["schedule_cron"]
        if not cfg["schedule_enabled"] or not croniter.is_valid(cron_expr):
            return {"dispatched": [], "reason": "disabled"}
        now_naive = datetime.now(_tz.utc).astimezone(tz).replace(tzinfo=None)
        last_by = {s.cluster_id: s.collected_at for s in db.query(ExternalServiceSnapshot).all()}
        for cluster in db.query(Cluster).all():
            last = last_by.get(cluster.id)
            anchor = (last.replace(tzinfo=_tz.utc).astimezone(tz).replace(tzinfo=None) if last
                      else now_naive - timedelta(days=1))
            if croniter(cron_expr, anchor).get_next(datetime) > now_naive:
                continue
            collect_external_services_one.apply_async(args=[str(cluster.id)], countdown=_dispatch_jitter())
            fired.append(cluster.name)
        return {"dispatched": fired}
    except Exception as e:  # noqa: BLE001
        logging.getLogger(__name__).exception("dispatch_external_services_collect failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_external_services_one", time_limit=600,
                 soft_time_limit=540, ignore_result=True)
def collect_external_services_one(self, cluster_id: str):
    """단일 클러스터 외부 서비스 정기 수집(자격증명 없음 — backend PTR 역조회)."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.services import external_services as es

    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found"}
        return es.collect(db, cluster, resolver="backend", actor="schedule")
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("collect_external_services_one failed %s: %s", cluster_id, e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_service_config_watch", ignore_result=True)
def dispatch_service_config_watch(self):
    """서비스 구성 변경 감지 디스패처 — 감시 설정 주기가 지난 opt-in 클러스터를 클러스터별 태스크로 팬아웃."""
    import logging
    from datetime import datetime

    from app.database import SessionLocal
    from app.services.service_config import watch as W

    db = SessionLocal()
    try:
        now = datetime.utcnow()
        state = W.get_state(db)
        due = W.due_clusters(db, now, state)
        for c in due:
            state[str(c.id)] = now.timestamp()
            collect_service_config_watch_one.apply_async(args=[str(c.id)], countdown=_dispatch_jitter())
        if due:
            W.set_state(db, state)
        return {"dispatched": [c.name for c in due]}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("dispatch_service_config_watch failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_service_config_watch_one", time_limit=300,
                 soft_time_limit=270, ignore_result=True)
def collect_service_config_watch_one(self, cluster_id: str):
    """단일 클러스터 서비스 구성 주기 수집(K8S API, 자격증명 없음) → 변경 이력·알람."""
    import logging

    from app.database import SessionLocal
    from app.models import Cluster
    from app.services.service_config import watch as W

    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found"}
        return W.collect_cluster(db, cluster)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("collect_service_config_watch_one failed %s: %s", cluster_id, e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_k8s_changes", ignore_result=True)
def dispatch_k8s_changes(self):
    """K8S 리소스 변경 기록 디스패처 — 주기가 지난 감시 대상 클러스터를 클러스터별 태스크로 팬아웃."""
    import logging
    from datetime import datetime

    from app.database import SessionLocal
    from app.services.k8s_changes import collect as KC

    db = SessionLocal()
    try:
        now = datetime.utcnow()
        state = KC.get_state(db)
        due = KC.due_clusters(db, now, state)
        for c in due:
            state[str(c.id)] = now.timestamp()
            collect_k8s_changes_one.apply_async(args=[str(c.id)], countdown=_dispatch_jitter())
        if due:
            KC.set_state(db, state)
        return {"dispatched": [c.name for c in due]}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("dispatch_k8s_changes failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_k8s_changes_one", time_limit=600,
                 soft_time_limit=570, ignore_result=True)
def collect_k8s_changes_one(self, cluster_id: str):
    """단일 클러스터 리소스 변경 수집(K8S API LIST) → 변경 이력."""
    import logging

    from app.database import SessionLocal
    from app.models import Cluster
    from app.services.k8s_changes import collect as KC

    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found"}
        return KC.collect_cluster(db, cluster)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("collect_k8s_changes_one failed %s: %s", cluster_id, e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_common_services_watch", ignore_result=True)
def dispatch_common_services_watch(self):
    """공통 서비스 변경 감지 디스패처 — 감시 주기가 지난 인스턴스를 인스턴스별 태스크로 팬아웃."""
    import logging
    from datetime import datetime

    from app.database import SessionLocal
    from app.services.common_services import service as S

    db = SessionLocal()
    try:
        due = S.due_instances(db, datetime.utcnow())
        for inst in due:
            # 다음 분 디스패치가 같은 인스턴스를 또 보내지 않게 시도 시각을 먼저 찍는다(결과는 수집이 덮어씀).
            inst.last_collected_at = datetime.utcnow()
        db.commit()
        for inst in due:
            collect_common_service_one.apply_async(args=[str(inst.id)], countdown=_dispatch_jitter())
        return {"dispatched": [i.name for i in due]}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("dispatch_common_services_watch failed: %s", e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.collect_common_service_one", time_limit=300,
                 soft_time_limit=270, ignore_result=True)
def collect_common_service_one(self, instance_id: str):
    """공통 서비스 인스턴스 1개 주기 수집(저장된 접속 정보) → 스냅샷·변경 이력·알람·실행 로그."""
    import logging

    from app.database import SessionLocal
    from app.services.common_services import service as S

    db = SessionLocal()
    try:
        return S.collect_scheduled(db, instance_id)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).exception("collect_common_service_one failed %s: %s", instance_id, e)
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.compute_work_item_embedding")
def compute_work_item_embedding(self, work_item_id: str):
    """WorkItem 제목+본문 임베딩을 비동기로 계산·저장.

    create_work_item/update_work_item 이 커밋 직후 .delay() 로 큐잉한다(best-effort —
    Celery/Redis/Ollama 미가용이어도 쓰기 응답 자체는 이미 끝난 뒤라 영향 없음).
    """
    import logging
    from app.database import SessionLocal
    from app.models.work_item import WorkItem
    from app.services.embedding_service import build_embedding_text, embedding_service

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        item = db.query(WorkItem).filter(WorkItem.id == work_item_id).first()
        if item is None:
            return {"work_item_id": work_item_id, "skipped": True, "reason": "not found"}

        text = build_embedding_text(item.title, item.content)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            vector = loop.run_until_complete(embedding_service.embed(text))
        finally:
            loop.close()

        if vector is None:
            return {"work_item_id": work_item_id, "skipped": True, "reason": "embedding unavailable"}

        item.embedding = vector
        db.commit()
        return {"work_item_id": work_item_id, "dim": len(vector)}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("compute_work_item_embedding failed (%s): %s", work_item_id, e)
        return {"work_item_id": work_item_id, "error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.compute_work_guide_embedding")
def compute_work_guide_embedding(self, work_guide_id: str):
    """WorkGuide(지식허브 TipTap 문서) 제목+본문 임베딩을 비동기로 계산·저장.

    create_guide/update_guide 가 커밋 직후 .delay() 로 큐잉한다(best-effort).
    """
    import logging
    from app.database import SessionLocal
    from app.models.work_guide import WorkGuide
    from app.services.embedding_service import build_embedding_text, embedding_service

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        guide = db.query(WorkGuide).filter(WorkGuide.id == work_guide_id).first()
        if guide is None:
            return {"work_guide_id": work_guide_id, "skipped": True, "reason": "not found"}

        text = build_embedding_text(guide.title, guide.content)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            vector = loop.run_until_complete(embedding_service.embed(text))
        finally:
            loop.close()

        if vector is None:
            return {"work_guide_id": work_guide_id, "skipped": True, "reason": "embedding unavailable"}

        guide.embedding = vector
        db.commit()
        return {"work_guide_id": work_guide_id, "dim": len(vector)}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("compute_work_guide_embedding failed (%s): %s", work_guide_id, e)
        return {"work_guide_id": work_guide_id, "error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.dispatch_weekly_report", ignore_result=True)
def dispatch_weekly_report(self):
    """주간보고 자동 생성·게시 디스패처 — 설정 cron 을 매분 평가해 tick 당 최대 1회 실행.

    아키텍처 문서 디스패처와 동일한 croniter + tz + last_run 앵커 패턴. 게시는 사용자
    세션이 필요하므로, **마지막으로 Confluence 세션이 확인된 사용자**의 자격으로 수행한다
    (없으면 건너뛴다 — 자동 게시는 세션 없이는 불가능하다)."""
    import asyncio
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal

    log = logging.getLogger(__name__)
    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": False, "reason": "croniter_missing"}

    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = ZoneInfo("Asia/Seoul")

    db = SessionLocal()
    try:
        from app.models.app_setting import AppSetting
        from app.models.user import User
        from app.models.user_jira_credential import UserJiraCredential
        from app.routers.jira import (
            WEEKLY_SETTINGS_KEY, DEFAULT_WEEKLY_SETTINGS, _get_config,
            _publish_weekly_steps,
        )
        from app.schemas.jira import WeeklyPublishRequest

        row = db.query(AppSetting).filter(AppSetting.key == WEEKLY_SETTINGS_KEY).first()
        sch = dict(DEFAULT_WEEKLY_SETTINGS)
        if row and isinstance(row.value, dict):
            sch.update(row.value)
        if not sch.get("auto_enabled"):
            return {"dispatched": False, "reason": "disabled"}
        cron_expr = (sch.get("auto_cron") or "").strip()
        if not croniter.is_valid(cron_expr):
            return {"dispatched": False, "reason": "invalid_cron"}

        now_aware = datetime.now(_tz.utc).astimezone(tz)
        now_naive = now_aware.replace(tzinfo=None)
        last = sch.get("last_run_at")
        try:
            anchor = (datetime.fromisoformat(last).astimezone(tz).replace(tzinfo=None)
                      if last else now_naive - timedelta(days=7))
        except Exception:  # noqa: BLE001
            anchor = now_naive - timedelta(days=7)
        try:
            next_fire = croniter(cron_expr, anchor).get_next(datetime)
        except Exception:  # noqa: BLE001
            return {"dispatched": False, "reason": "cron_eval_error"}
        if next_fire > now_naive:
            return {"dispatched": False, "reason": "not_due"}

        # 게시 주체 — Confluence 세션이 저장된 사용자 중 가장 최근 검증된 사람.
        cred = (
            db.query(UserJiraCredential)
            .filter(UserJiraCredential.confluence_cookie_encrypted.isnot(None))
            .order_by(UserJiraCredential.last_verified_at.desc().nullslast())
            .first()
        )
        if not cred:
            return {"dispatched": False, "reason": "no_confluence_session"}
        actor = db.query(User).filter(User.username == cred.username).first()
        if not actor:
            return {"dispatched": False, "reason": "actor_missing"}

        space_key = (sch.get("space_key") or "").strip()
        if not space_key:
            return {"dispatched": False, "reason": "no_space_key"}

        # 수동 게시(동기·SSE)와 같은 본체 — 빌드·제목·세션·렌더·upsert 단계. 자동 게시는 감사 기록을
        # 남기지 않던 기존 동작을 유지한다(audit=False).
        cfg = _get_config(db)
        loop = asyncio.new_event_loop()
        try:
            result, failed_step = loop.run_until_complete(_publish_weekly_steps(
                db, actor, WeeklyPublishRequest(), cfg=cfg, settings=sch, audit=False))
        finally:
            loop.close()
        if failed_step == "session":
            return {"dispatched": False, "reason": "confluence_unavailable"}
        if failed_step in ("build", "target", "render"):
            # 빌드 예외·제목 템플릿 오류 — 예전에는 예외로 빠져 "error" 였다.
            log.warning("weekly report dispatcher failed at %s: %s", failed_step, result.detail)
            return {"dispatched": False, "reason": "error"}

        sch["last_run_at"] = datetime.now(_tz.utc).isoformat()
        if row:
            row.value = sch
        else:
            db.add(AppSetting(key=WEEKLY_SETTINGS_KEY, value=sch))
        db.commit()
        log.info("weekly report auto-publish: %s", result.status)
        return {"dispatched": True, "result": result.status, "action": result.action or None}
    except Exception as exc:  # noqa: BLE001 - 디스패처는 절대 죽지 않는다
        log.warning("weekly report dispatcher failed: %s", exc)
        return {"dispatched": False, "reason": "error"}
    finally:
        db.close()



def _run_incident_analyzer(db, cluster_id, ctx):
    """자동 분석 실행 — 클러스터 소유 테넌트의 LLM 컨텍스트 안에서 분석기를 고르고 돌린다(D-114).

    테넌트가 incident_analysis LLM 을 지정했으면 게이트웨이 경유 분석기가 선택되고(factory),
    LLM 사용량도 그 테넌트에 귀속된다. 소유 테넌트가 없으면 전역 설정 그대로.
    """
    from app.services.analyzers.factory import get_analyzer
    from app.services.llm.service import llm_tenant_context
    from app.services.tenant_concurrency import owner_tenant
    from app.services.tenant_scope import llm_tenant_dict

    import logging

    log = logging.getLogger(__name__)
    try:
        tenant = llm_tenant_dict(owner_tenant(db, cluster_id))
    except Exception:  # noqa: BLE001 — 테넌트 조회 실패가 분석을 막지 않게(전역 설정으로)
        log.warning("auto incident analysis: 소유 테넌트 조회 실패 (cluster=%s)", cluster_id, exc_info=True)
        # 실패한 쿼리로 세션이 aborted 상태로 남으면 이후 설정 조회·결과 commit 이 모두 실패해
        # 분석 행이 running 에 고착된다 — 되돌려 두고 전역 설정으로 진행한다.
        try:
            db.rollback()
        except Exception:  # noqa: BLE001
            log.debug("auto incident analysis: rollback 실패", exc_info=True)
        tenant = None
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        with llm_tenant_context(tenant):
            analyzer = get_analyzer(db)
            # run_until_complete 가 만드는 태스크는 현재 contextvars 를 복사하므로 테넌트가 이어진다.
            return loop.run_until_complete(analyzer.analyze(ctx))
    finally:
        loop.close()

@celery_app.task(bind=True, name="app.celery_app.run_auto_incident_analysis",
                 ignore_result=True, time_limit=240)
def run_auto_incident_analysis(self, alert_event_id: str, rule_id: str | None = None,
                               include_logs: bool = False, notify_analysis: bool = False):
    """알람 1건에 대한 AI 자동 분석 — 전용 `llm` 큐에서 실행.

    `services/observability/analysis_hook.maybe_enqueue_analysis` 가 scope 매칭·
    디바운스·레이트 검사를 통과시킨 알람만 여기 도착한다 (수동 실행은
    `POST /observability/alerts/{id}/analyze`). 분석은 **읽기 전용**이다 —
    결과는 사람이 읽는 조치 가이드일 뿐 어떤 실행 경로도 없다.
    실패해도 알람 자체에는 영향이 없다 (analysis_status=failed 로만 기록).
    """
    import logging
    import time as _time
    import uuid as _uuid
    from datetime import datetime as _dt

    from app.database import SessionLocal
    from app.models import AlertEvent, IncidentAnalysis

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        try:
            event_uuid = _uuid.UUID(str(alert_event_id))
        except ValueError:
            return {"ok": False, "reason": "bad_id"}
        event = db.query(AlertEvent).filter(AlertEvent.id == event_uuid).first()
        if event is None:
            return {"ok": False, "reason": "alert_not_found"}

        analysis = IncidentAnalysis(
            alert_event_id=event.id,
            cluster_id=event.cluster_id,
            namespace=event.namespace,
            resource=event.resource,
            trigger="alert" if rule_id else "manual",
            status="running",
            matched_rule_id=rule_id,
        )
        db.add(analysis)
        db.flush()
        event.analysis_id = analysis.id
        event.analysis_status = "running"
        db.commit()
        db.refresh(analysis)

        started = _time.monotonic()
        try:
            from app.services.incident_context_builder import build_context_from_alert

            ctx = build_context_from_alert(db, event, include_logs=include_logs)
            result = _run_incident_analyzer(db, event.cluster_id, ctx)

            analysis.severity = result.severity
            analysis.root_cause = result.root_cause
            analysis.suggested_actions = list(result.suggested_actions or [])
            analysis.related_runbooks = list(result.related_runbooks or [])
            analysis.citations = list(getattr(result, "citations", None) or [])
            analysis.confidence = result.confidence
            analysis.analyzed_by = result.analyzed_by
            analysis.degraded = bool(getattr(result, "degraded", False))
            # 분석기 실패·응답 파싱 실패로 만든 대체 결과는 성공(done)으로 저장하지 않는다 (D-115).
            if analysis.degraded:
                analysis.status = "failed"
                analysis.error = (result.degraded_reason or "분석기 응답 없음 — 대체 결과")[:500]
            else:
                analysis.status = "done"
        except Exception as exc:  # noqa: BLE001
            log.warning("auto incident analysis failed (alert=%s): %s", alert_event_id, exc)
            analysis.status = "failed"
            analysis.degraded = False
            analysis.error = str(exc)[:500]
        analysis.duration_ms = int((_time.monotonic() - started) * 1000)
        analysis.finished_at = _dt.utcnow()
        event.analysis_status = analysis.status
        db.commit()

        # 후속 알림은 best-effort — 실패해도 분석 결과는 남는다.
        if notify_analysis and analysis.status == "done":
            try:
                from app.services.user_notify import notify_broadcast
                summary = (analysis.root_cause or "")[:200]
                notify_broadcast(
                    db,
                    type="alert",
                    title=f"[AI 분석] {event.alertname}",
                    body=f"원인 분석: {summary}",
                    link=f"/alerts?id={event.id}",
                    # 테넌트에 묶인 클러스터의 분석 결과는 그 클러스터를 볼 수 있는 사용자에게만(D-101).
                    cluster_id=event.cluster_id,
                )
                db.commit()
            except Exception:  # noqa: BLE001
                log.exception("analysis notify failed")

        return {"ok": True, "analysis_id": str(analysis.id), "status": analysis.status}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_auto_incident_analysis_k8s_event",
                 ignore_result=True, time_limit=240)
def run_auto_incident_analysis_k8s_event(self, k8s_event_id: str, rule_id: str | None = None,
                                         include_logs: bool = False, notify_analysis: bool = False):
    """K8s 이벤트(kubewatch) 1건에 대한 AI 자동 분석 — 전용 `llm` 큐에서 실행.

    `services/observability/analysis_hook.maybe_enqueue_analysis_for_k8s_event` 가
    scope 매칭·디바운스·레이트 검사를 통과시킨 이벤트만 여기 도착한다 (수동 실행은
    `POST /events/{id}/analyze`). `run_auto_incident_analysis`(알람용)와 동일한
    분석 전용/fail-safe 계약 — 실패해도 이벤트 자체에는 영향이 없다.
    """
    import logging
    import time as _time
    import uuid as _uuid
    from datetime import datetime as _dt

    from app.database import SessionLocal
    from app.models import K8sEvent, IncidentAnalysis

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        try:
            event_uuid = _uuid.UUID(str(k8s_event_id))
        except ValueError:
            return {"ok": False, "reason": "bad_id"}
        event = db.query(K8sEvent).filter(K8sEvent.id == event_uuid).first()
        if event is None:
            return {"ok": False, "reason": "k8s_event_not_found"}

        analysis = IncidentAnalysis(
            k8s_event_id=event.id,
            cluster_id=event.cluster_id,
            namespace=event.namespace,
            resource=event.resource_name,
            trigger="k8s_event" if rule_id else "manual",
            status="running",
            matched_rule_id=rule_id,
        )
        db.add(analysis)
        db.flush()
        event.analysis_id = analysis.id
        event.analysis_status = "running"
        db.commit()
        db.refresh(analysis)

        started = _time.monotonic()
        try:
            from app.services.incident_context_builder import build_context_from_k8s_event

            ctx = build_context_from_k8s_event(db, event, include_logs=include_logs)
            result = _run_incident_analyzer(db, event.cluster_id, ctx)

            analysis.severity = result.severity
            analysis.root_cause = result.root_cause
            analysis.suggested_actions = list(result.suggested_actions or [])
            analysis.related_runbooks = list(result.related_runbooks or [])
            analysis.citations = list(getattr(result, "citations", None) or [])
            analysis.confidence = result.confidence
            analysis.analyzed_by = result.analyzed_by
            analysis.degraded = bool(getattr(result, "degraded", False))
            # 분석기 실패·응답 파싱 실패로 만든 대체 결과는 성공(done)으로 저장하지 않는다 (D-115).
            if analysis.degraded:
                analysis.status = "failed"
                analysis.error = (result.degraded_reason or "분석기 응답 없음 — 대체 결과")[:500]
            else:
                analysis.status = "done"
        except Exception as exc:  # noqa: BLE001
            log.warning("auto incident analysis failed (k8s_event=%s): %s", k8s_event_id, exc)
            analysis.status = "failed"
            analysis.degraded = False
            analysis.error = str(exc)[:500]
        analysis.duration_ms = int((_time.monotonic() - started) * 1000)
        analysis.finished_at = _dt.utcnow()
        event.analysis_status = analysis.status
        db.commit()

        if notify_analysis and analysis.status == "done":
            try:
                from app.services.user_notify import notify_broadcast
                summary = (analysis.root_cause or "")[:200]
                notify_broadcast(
                    db,
                    type="k8s_event",
                    title=f"[AI 분석] {event.resource_kind}/{event.resource_name}",
                    body=f"원인 분석: {summary}",
                    link="/k8s-events",
                    cluster_id=event.cluster_id,  # 볼 수 있는 사용자에게만(D-101)
                )
                db.commit()
            except Exception:  # noqa: BLE001
                log.exception("analysis notify failed")

        return {"ok": True, "analysis_id": str(analysis.id), "status": analysis.status}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.compute_ops_note_embedding")
def compute_ops_note_embedding(self, ops_note_id: str):
    """OpsNote 제목+앞뒤면 임베딩을 비동기로 계산·저장 (RAG 근거 인용용).

    ops_note 라우터의 create/update 가 커밋 직후 .delay() 로 큐잉한다(best-effort —
    compute_work_item_embedding 과 동일 패턴).
    """
    import logging
    from app.database import SessionLocal
    from app.models.ops_note import OpsNote
    from app.services.embedding_service import build_embedding_text, embedding_service

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        note = db.query(OpsNote).filter(OpsNote.id == ops_note_id).first()
        if note is None:
            return {"ops_note_id": ops_note_id, "skipped": True, "reason": "not found"}

        body = "\n\n".join(p for p in (note.content, note.back_content) if p)
        text = build_embedding_text(note.title, body)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            vector = loop.run_until_complete(embedding_service.embed(text))
        finally:
            loop.close()

        if vector is None:
            return {"ops_note_id": ops_note_id, "skipped": True, "reason": "embedding unavailable"}

        note.embedding = vector
        db.commit()
        return {"ops_note_id": ops_note_id, "dim": len(vector)}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("compute_ops_note_embedding failed (%s): %s", ops_note_id, e)
        return {"ops_note_id": ops_note_id, "error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.compute_ontology_event_embedding")
def compute_ontology_event_embedding(self, ontology_event_id: str):
    """OntologyEvent(구성변경 영향분석 이벤트) 제목+설명 임베딩을 비동기로 계산·저장.

    ontology 라우터의 `analyze_config_change_impact` 가 이벤트 커밋 직후 .delay() 로
    큐잉한다(best-effort — compute_ops_note_embedding 과 동일 패턴). RAG 근거 인용에서
    "과거 이런 구성 변경이 이런 영향을 미쳤다"는 사내 이력으로 검색된다.
    """
    import logging
    from app.database import SessionLocal
    from app.models.ontology import OntologyEvent
    from app.services.embedding_service import build_embedding_text, embedding_service

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        event = db.query(OntologyEvent).filter(OntologyEvent.id == ontology_event_id).first()
        if event is None:
            return {"ontology_event_id": ontology_event_id, "skipped": True, "reason": "not found"}

        text = build_embedding_text(event.title, event.description)
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            vector = loop.run_until_complete(embedding_service.embed(text))
        finally:
            loop.close()

        if vector is None:
            return {"ontology_event_id": ontology_event_id, "skipped": True, "reason": "embedding unavailable"}

        event.embedding = vector
        db.commit()
        return {"ontology_event_id": ontology_event_id, "dim": len(vector)}
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("compute_ontology_event_embedding failed (%s): %s", ontology_event_id, e)
        return {"ontology_event_id": ontology_event_id, "error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.backfill_embeddings", ignore_result=True,
                 time_limit=3600, soft_time_limit=3500)
def backfill_embeddings(self):
    """embedding 이 NULL 인 행 전수 백필 — RAG 도입/모델 교체 시 1회성 수동 실행.

    `POST /llm/backfill-embeddings` (admin) 가 전용 llm 큐로 큐잉한다.
    행 단위 실패는 건너뛰고 계속 진행한다.
    """
    import logging
    from app.database import SessionLocal
    from app.services.embedding_service import build_embedding_text, embedding_service

    log = logging.getLogger(__name__)
    db = SessionLocal()
    stats = {"work_items": 0, "work_guides": 0, "ops_notes": 0, "ontology_events": 0, "errors": 0}

    def _embed_sync(text: str):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            return loop.run_until_complete(embedding_service.embed(text))
        finally:
            loop.close()

    try:
        from app.models.work_item import WorkItem
        from app.models.work_guide import WorkGuide
        from app.models.ops_note import OpsNote
        from app.models.ontology import OntologyEvent

        targets = [
            ("work_items", WorkItem, lambda r: build_embedding_text(r.title, r.content)),
            ("work_guides", WorkGuide, lambda r: build_embedding_text(r.title, r.content)),
            ("ops_notes", OpsNote, lambda r: build_embedding_text(
                r.title, "\n\n".join(p for p in (r.content, r.back_content) if p))),
            ("ontology_events", OntologyEvent, lambda r: build_embedding_text(r.title, r.description)),
        ]
        for key, model, text_fn in targets:
            try:
                rows = db.query(model).filter(model.embedding.is_(None)).limit(2000).all()
            except Exception as e:  # noqa: BLE001
                db.rollback()
                log.warning("backfill: %s 조회 실패 — 건너뜀 (%s)", key, e)
                continue
            for row in rows:
                try:
                    vector = _embed_sync(text_fn(row))
                    if vector is None:
                        continue
                    row.embedding = vector
                    db.commit()
                    stats[key] += 1
                except Exception:  # noqa: BLE001
                    db.rollback()
                    stats["errors"] += 1
        return stats
    finally:
        db.close()


# ── K8S 자원 효율화 (수집 → 추천 → 자동화 / 적용·롤백 실행) ───────────────────────
@celery_app.task(bind=True, name="app.celery_app.dispatch_k8s_efficiency_collect", ignore_result=True)
def dispatch_k8s_efficiency_collect(self):
    """클러스터별 effective cron(전역 기본 + 오버라이드)을 croniter 로 평가해 due 한 클러스터만
    `collect_k8s_efficiency_one` 으로 팬아웃(직렬 아님 — 대형 클러스터가 다른 클러스터를 막지 않게)."""
    import logging
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    from app.config import settings
    from app.database import SessionLocal
    from app.models import Cluster
    from app.services.k8s_efficiency import settings as effcfg

    log = logging.getLogger(__name__)
    try:
        from croniter import croniter
    except ImportError:
        return {"dispatched": [], "reason": "croniter_missing"}
    try:
        tz = ZoneInfo(settings.batch_jobs_timezone)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        tz = ZoneInfo("Asia/Seoul")

    db = SessionLocal()
    fired: list[str] = []
    try:
        sch = effcfg.get_schedule(db)
        if not sch.get("enabled"):
            return {"dispatched": [], "reason": "disabled"}
        now_aware = datetime.now(_tz.utc).astimezone(tz)
        now_naive = now_aware.replace(tzinfo=None)
        for cluster in db.query(Cluster).all():
            enabled, cron_expr, last = effcfg.effective_cron(sch, str(cluster.id))
            if not enabled or not croniter.is_valid((cron_expr or "").strip()):
                continue
            anchor = now_naive - timedelta(days=1)
            if last:
                try:
                    anchor = datetime.fromisoformat(last).astimezone(tz).replace(tzinfo=None)
                except Exception:  # noqa: BLE001
                    pass
            try:
                next_fire = croniter(cron_expr.strip(), anchor).get_next(datetime)
            except Exception:  # noqa: BLE001
                continue
            if next_fire > now_naive:
                continue
            # 같은 분에 due 한 다른 작업(점검 매트릭스·리소스 카운트 등)과 같은 클러스터를 정확히
            # 같은 순간에 두드리지 않도록 0~jitter 초 랜덤 지연(점검 매트릭스 dispatch_due 와 동일 정책).
            collect_k8s_efficiency_one.apply_async(args=[str(cluster.id)], countdown=_dispatch_jitter())
            effcfg.mark_cluster_run(db, str(cluster.id), datetime.now(_tz.utc).isoformat())
            fired.append(cluster.name)
        if fired:
            log.info("k8s efficiency collect dispatched: %s", fired)
        return {"dispatched": fired, "fired_at": now_aware.isoformat()}
    finally:
        db.close()


_EFF_COLLECT_TIME_LIMIT = 900


@celery_app.task(bind=True, name="app.celery_app.collect_k8s_efficiency_one",
                 time_limit=_EFF_COLLECT_TIME_LIMIT, soft_time_limit=840)
def collect_k8s_efficiency_one(self, cluster_id: str, run_id: str | None = None, triggered_by: str | None = None):
    """단일 클러스터 수집 → 추천 생성 → 자동화 평가. 실행 로그(K8sEfficiencyRun)에 단계/로그 기록.
    전역 task_time_limit(300s)은 369노드급 전수 순회에 부족해 태스크 단위로 늘린다.

    클러스터당 in-flight 락(`lock.guard_or_mark_skipped`)으로 직전 실행이 아직 진행 중이면 즉시
    반환한다 — 대형 클러스터가 한 사이클(cron 간격)보다 오래 걸릴 때 실행이 계속 쌓여 워커를
    독점하는 걸 막는다(300노드급 실측)."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.models.k8s_efficiency import K8sEfficiencyRun
    from app.services import audit_logger
    from app.services.k8s_efficiency import automation as effauto
    from app.services.k8s_efficiency import engine as effengine
    from app.services.k8s_efficiency import lock as efflock
    from app.services.k8s_efficiency import settings as effcfg
    from app.services.k8s_efficiency.collector import STEP_PLAN, collect_cluster
    from app.services.k8s_efficiency.runs import RunLogger, create_run

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found", "cluster_id": cluster_id}
        run = db.query(K8sEfficiencyRun).filter(K8sEfficiencyRun.id == run_id).first() if run_id else None
        if run is None:
            run = create_run(db, cluster.id, "collect", trigger="schedule", triggered_by=triggered_by,
                             step_plan=STEP_PLAN + [{"id": "recommend", "label": "추천 생성"},
                                                    {"id": "automation", "label": "자동화 평가"}])
        run.celery_task_id = getattr(self.request, "id", None)
        if not efflock.guard_or_mark_skipped(db, cluster, run, _EFF_COLLECT_TIME_LIMIT + 120):
            return {"skipped": "overlap", "cluster_id": cluster_id, "run_id": str(run.id)}
        try:
            rl = RunLogger(db, run)
            rl.start()
            rl.log(f"클러스터 {cluster.name} 수집 시작")
            result: dict = {}
            try:
                result = collect_cluster(db, cluster, log=rl.log, step=rl.step)
            except Exception as e:  # noqa: BLE001
                db.rollback()
                log.exception("k8s efficiency collect failed cluster=%s", cluster_id)
                rl.log(f"수집 실패: {str(e)[:300]}")
                rl.finish("failed", error=str(e)[:300])
                return {"error": str(e)[:200], "cluster_id": cluster_id, "run_id": str(run.id)}

            defaults = effcfg.get_policy_defaults(db)
            rl.step("recommend", "running", None)
            try:
                rec = effengine.generate(db, cluster, defaults, log=rl.log)
                rl.step("recommend", "success", f"generated={rec.get('generated')} source={rec.get('usage_source')}")
                result["recommendations"] = rec
            except Exception as e:  # noqa: BLE001
                db.rollback()
                log.exception("k8s efficiency recommend failed cluster=%s", cluster_id)
                rl.log(f"추천 생성 실패: {str(e)[:300]}")
                rl.step("recommend", "failed", str(e)[:300])

            rl.step("automation", "running", None)
            try:
                auto = effauto.dispatch_auto(
                    db, cluster, defaults, log=rl.log,
                    enqueue=lambda rid: run_k8s_efficiency_run.delay(str(rid)),
                )
                rl.step("automation", "success" if auto.get("runs") else "skipped",
                        f"runs={len(auto.get('runs') or [])}" if not auto.get("skipped") else auto["skipped"])
                result["automation"] = auto
            except Exception as e:  # noqa: BLE001
                db.rollback()
                log.exception("k8s efficiency automation failed cluster=%s", cluster_id)
                rl.log(f"자동화 평가 실패: {str(e)[:300]}")
                rl.step("automation", "failed", str(e)[:300])

            state = "succeeded" if "recommendations" in result else "partial"
            rl.log(f"완료 — NS {result.get('namespaces')} / 워크로드 {result.get('workloads')} / {result.get('elapsed_ms')}ms")
            rl.finish(state, summary=result)
            audit_logger.record(db, action="k8s.efficiency.collect.run", actor_username=triggered_by or "scheduler",
                                status="success" if state == "succeeded" else "failure", target_type="cluster",
                                target_id=str(cluster.id), details={"run_id": str(run.id), **{k: v for k, v in result.items() if k != "recommendations"}})
            return {"cluster": cluster.name, "run_id": str(run.id), **result}
        finally:
            efflock.release(str(cluster.id))
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_k8s_efficiency_recommend", time_limit=600)
def run_k8s_efficiency_recommend(self, run_id: str):
    """추천만 재생성(수집 없이) — 수동 "추천 재생성" 버튼."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.models.k8s_efficiency import K8sEfficiencyRun
    from app.services.k8s_efficiency import engine as effengine
    from app.services.k8s_efficiency import settings as effcfg
    from app.services.k8s_efficiency.runs import RunLogger

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        run = db.query(K8sEfficiencyRun).filter(K8sEfficiencyRun.id == run_id).first()
        if run is None:
            return {"error": "run not found"}
        cluster = db.query(Cluster).filter(Cluster.id == run.cluster_id).first()
        rl = RunLogger(db, run)
        rl.start()
        rl.step("recommend", "running", None)
        try:
            rec = effengine.generate(db, cluster, effcfg.get_policy_defaults(db), log=rl.log)
            rl.step("recommend", "success", f"generated={rec.get('generated')} source={rec.get('usage_source')}")
            rl.finish("succeeded", summary=rec)
            return rec
        except Exception as e:  # noqa: BLE001
            db.rollback()
            log.exception("recommend failed run=%s", run_id)
            rl.log(f"추천 생성 실패: {str(e)[:300]}")
            rl.step("recommend", "failed", str(e)[:300])
            rl.finish("failed", error=str(e)[:300])
            return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(bind=True, name="app.celery_app.run_k8s_efficiency_run", time_limit=600)
def run_k8s_efficiency_run(self, run_id: str):
    """적용/롤백/쿼터 조정/CR 스케일 run 실행 — apply.execute_run + 감사 기록."""
    import logging
    from app.database import SessionLocal
    from app.models.k8s_efficiency import K8sEfficiencyRun

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        run = db.query(K8sEfficiencyRun).filter(K8sEfficiencyRun.id == run_id).first()
        if run is None:
            return {"error": "run not found"}
        if run.run_state not in ("queued",):
            return {"error": f"run already {run.run_state}"}
        # 멀티테넌시 5단계 — 테넌트 동시 실행 상한. 대기 사유는 실행 로그에 남는다.
        from app.services.k8s_efficiency.runs import RunLogger
        from app.services.tenant_concurrency import TenantRunLimitTimeout, acquire_run_slot
        try:
            slot = acquire_run_slot(self, db, cluster_id=run.cluster_id, kind="k8s_efficiency_run",
                                    ref=run_id, label=f"효율화 {run.run_type}",
                                    on_wait=RunLogger(db, run).log)
        except TenantRunLimitTimeout as e:
            RunLogger(db, run).log(str(e))
            run.run_state = "failed"
            run.error = str(e)[:1000]
            run.finished_at = datetime.utcnow()
            db.commit()
            return {"run_id": run_id, "error": "tenant_limit_timeout"}
        try:
            return _run_k8s_efficiency_body(self, db, run, log)
        finally:
            slot.release()
    finally:
        db.close()


def _run_k8s_efficiency_body(self, db, run, log):
    from app.models import Cluster
    from app.models.k8s_efficiency import K8sNamespacePolicy
    from app.services import audit_logger
    from app.services.k8s_efficiency.apply import execute_run

    run_id = str(run.id)
    cluster = db.query(Cluster).filter(Cluster.id == run.cluster_id).first()
    run.celery_task_id = getattr(self.request, "id", None)
    db.commit()
    try:
        execute_run(db, run, cluster)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        log.exception("efficiency run failed run=%s", run_id)
        run.run_state = "failed"
        run.error = str(e)[:1000]
        db.commit()
    # CR 어댑터 적용 성공 시 정책의 current 값을 갱신(다음 자동화 판단 기준).
    if run.run_state in ("succeeded", "partial") and not run.dry_run:
        for i, t in enumerate(run.targets or []):
            if t.get("type") == "custom_resource" and str(i) in (run.after or {}):
                idx = t.get("policy_target_index")
                pol = (db.query(K8sNamespacePolicy)
                       .filter(K8sNamespacePolicy.cluster_id == run.cluster_id,
                               K8sNamespacePolicy.namespace == t.get("namespace")).first())
                if pol is not None and idx is not None and idx < len(pol.custom_targets or []):
                    ct = list(pol.custom_targets)
                    ct[idx] = {**ct[idx], "current": t.get("value")}
                    pol.custom_targets = ct
                    db.commit()
    audit_logger.record(db, action=f"k8s.efficiency.{run.run_type}.run",
                        actor_username=run.triggered_by or "automation",
                        status="success" if run.run_state == "succeeded" else "failure",
                        target_type="cluster", target_id=str(run.cluster_id),
                        details={"run_id": str(run.id), "trigger": run.trigger, "dry_run": run.dry_run,
                                 "summary": run.summary, "error": run.error})
    return {"run_id": str(run.id), "state": run.run_state, "summary": run.summary}


# ── NS 마이그레이션(개발 → 운영) ──────────────────────────────────────────────────
@celery_app.task(bind=True, name="app.celery_app.run_ns_migration", time_limit=900)
def run_ns_migration(self, run_id: str):
    """NS 마이그레이션 계획/적용 run — engine.execute_run + 감사 기록. 동시성 슬롯은 타깃 클러스터 기준."""
    import logging
    from app.database import SessionLocal
    from app.models import Cluster
    from app.models.ns_migration import NsMigrationRun
    from app.services import audit_logger
    from app.services.k8s_efficiency.runs import RunLogger
    from app.services.ns_migration.engine import execute_run
    from app.services.tenant_concurrency import TenantRunLimitTimeout, acquire_run_slot

    log = logging.getLogger(__name__)
    db = SessionLocal()
    try:
        run = db.query(NsMigrationRun).filter(NsMigrationRun.id == run_id).first()
        if run is None:
            return {"error": "run not found"}
        if run.run_state != "queued":
            return {"error": f"run already {run.run_state}"}
        try:
            slot = acquire_run_slot(self, db, cluster_id=run.target_cluster_id, kind="ns_migration_run",
                                    ref=run_id, label=f"NS 마이그레이션 {run.target_namespace}",
                                    on_wait=RunLogger(db, run).log)
        except TenantRunLimitTimeout as e:
            RunLogger(db, run).finish("failed", error=str(e))
            return {"run_id": run_id, "error": "tenant_limit_timeout"}
        try:
            src = db.query(Cluster).filter(Cluster.id == run.source_cluster_id).first()
            dst = db.query(Cluster).filter(Cluster.id == run.target_cluster_id).first()
            if src is None or dst is None:
                RunLogger(db, run).finish("failed", error="소스 또는 타깃 클러스터가 삭제됐습니다.")
            else:
                try:
                    execute_run(db, run, src, dst)
                except Exception as e:  # noqa: BLE001
                    db.rollback()
                    log.exception("ns migration run failed run=%s", run_id)
                    RunLogger(db, run).finish("failed", error=str(e))
        finally:
            slot.release()
        if run.mode == "apply":
            audit_logger.record(db, action="k8s.ns_migration.apply",
                                actor_username=run.triggered_by or "automation",
                                status="success" if run.run_state == "succeeded" else "failure",
                                target_type="cluster", target_id=str(run.target_cluster_id),
                                details={"run_id": run_id, "source_ns": run.source_namespace,
                                         "target_ns": run.target_namespace, "summary": run.summary,
                                         "error": run.error})
        return {"run_id": run_id, "state": run.run_state, "summary": run.summary}
    finally:
        db.close()


# ── K8S 자원 관리 NS 롤링 갱신 ───────────────────────────────────────────────────
@celery_app.task(bind=True, name="app.celery_app.dispatch_k8s_alloc_rolling", ignore_result=True)
def dispatch_k8s_alloc_rolling(self):
    """매분 — 롤링 대상 클러스터(viewed: 최근 화면을 연 클러스터 / always: 전부)를
    `refresh_k8s_alloc_rolling_one` 으로 팬아웃. 소형(cluster 모드) 판정은 태스크가 노드 수로 한다."""
    from app.database import SessionLocal
    from app.models import Cluster
    from app.routers import k8s_allocation as ka

    if not ka._rolling_enabled():
        return {"dispatched": [], "reason": "disabled"}
    db = SessionLocal()
    fired: list[str] = []
    try:
        for cluster in db.query(Cluster).all():
            cid = str(cluster.id)
            if ka._ROLLING_MODE == "viewed" and not ka.recently_viewed(cid):
                continue
            # 같은 분의 다른 디스패처와 겹치지 않게 짧게 분산(예산이 1분을 넘지 않도록 최대 5초).
            refresh_k8s_alloc_rolling_one.apply_async(args=[cid], countdown=min(_dispatch_jitter(), 5.0))
            fired.append(cluster.name)
        return {"dispatched": fired}
    finally:
        db.close()


_ALLOC_ROLLING_TIME_LIMIT = 300


@celery_app.task(bind=True, name="app.celery_app.refresh_k8s_alloc_rolling_one",
                 time_limit=_ALLOC_ROLLING_TIME_LIMIT, soft_time_limit=270, ignore_result=True)
def refresh_k8s_alloc_rolling_one(self, cluster_id: str):
    """클러스터 1개 NS 롤링 갱신 1회. 클러스터당 Redis 락으로 직전 틱이 아직 돌면 건너뛴다(겹침 방지)."""
    import logging
    import uuid

    from app.database import SessionLocal
    from app.models import Cluster
    from app.routers import k8s_allocation as ka
    from app.services.k8s_alloc_rolling import refresh_cluster
    from app.services.kubeconfig import ensure_kubeconfig_file

    log = logging.getLogger(__name__)
    store = ka._ns_cache
    if store is None:
        return {"skipped": "no_shared_store"}
    token = uuid.uuid4().hex
    if not store.acquire_lock(f"{cluster_id}:rolling", token, _ALLOC_ROLLING_TIME_LIMIT + 30):
        return {"skipped": "overlap", "cluster_id": cluster_id}
    db = SessionLocal()
    try:
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        if cluster is None:
            return {"error": "cluster not found", "cluster_id": cluster_id}
        ensure_kubeconfig_file(cluster)
        return refresh_cluster(cluster)
    except Exception as e:  # noqa: BLE001
        log.warning("k8s alloc rolling failed cluster=%s: %s", cluster_id, str(e)[:300])
        return {"error": str(e)[:200], "cluster_id": cluster_id}
    finally:
        db.close()
        store.release_lock(f"{cluster_id}:rolling", token)


@celery_app.task(name="app.celery_app.run_work_item_due_reminder", ignore_result=True)
def run_work_item_due_reminder():
    """업무 마감 알림(내일 마감·오늘 마감·지연 전환) — `services/work_alarms.run_due_reminders`."""
    import logging

    from app.database import SessionLocal
    from app.services.work_alarms import run_due_reminders

    db = SessionLocal()
    try:
        return run_due_reminders(db)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).warning("work item due reminder failed: %s", str(e)[:300])
        return {"error": str(e)[:200]}
    finally:
        db.close()


@celery_app.task(name="app.celery_app.run_user_notify_delivery", ignore_result=True)
def run_user_notify_delivery():
    """개인 알림 외부 채널 발송 — `services/user_notify_delivery.deliver_pending`."""
    import logging

    from app.database import SessionLocal
    from app.services.user_notify_delivery import deliver_pending

    db = SessionLocal()
    try:
        return deliver_pending(db)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        logging.getLogger(__name__).warning("user notify delivery failed: %s", str(e)[:300])
        return {"error": str(e)[:200]}
    finally:
        db.close()


# ── K8S LLM OPS / LLM 위키 ──────────────────────────────────────────────────

def _run_async(coro):
    import asyncio

    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


def _cron_due(cron_expr: str, tz_name: str, last_iso: str | None, *, lookback=None) -> bool:
    """croniter + tz + last_run 앵커 — 앵커 이후 다음 발화 시각이 지났으면 True."""
    from datetime import datetime, timedelta, timezone as _tz
    from zoneinfo import ZoneInfo

    from croniter import croniter

    tz = ZoneInfo(tz_name)
    now = datetime.now(_tz.utc).astimezone(tz).replace(tzinfo=None)
    try:
        anchor = (datetime.fromisoformat(last_iso).astimezone(tz).replace(tzinfo=None)
                  if last_iso else now - (lookback or timedelta(minutes=1)))
    except Exception:  # noqa: BLE001
        anchor = now - (lookback or timedelta(minutes=1))
    return croniter(cron_expr, anchor).get_next(datetime) <= now


@celery_app.task(name="app.celery_app.run_llm_ops_analysis", ignore_result=True, time_limit=900)
def run_llm_ops_analysis(cluster_id: str, trigger: str = "auto"):
    """클러스터 1개 AI 진단(분석 전용) — 자동 분석 훅이 넣는다. 실행 기록은 LlmOpsRun."""
    import uuid as _uuid

    from app.database import SessionLocal
    from app.models.llm_ops import LlmOpsRun
    from app.services.llm_ops.analyzer import execute_analysis
    from app.services.llm_ops.runlog import create_run

    db = SessionLocal()
    try:
        cid = _uuid.UUID(str(cluster_id))
        if db.query(LlmOpsRun).filter(LlmOpsRun.kind == "analysis", LlmOpsRun.cluster_id == cid,
                                      LlmOpsRun.status == "running").first():
            return {"ok": False, "reason": "busy"}
        run = create_run(db, "analysis", cluster_id=cid, trigger=trigger, requested_by="system")
        r = _run_async(execute_analysis(db, cid, run.id))
        return {"ok": True, "status": r.status}
    finally:
        db.close()


@celery_app.task(name="app.celery_app.run_llm_ops_report", ignore_result=True, time_limit=3600)
def run_llm_ops_report(trigger: str = "cron"):
    from app.database import SessionLocal
    from app.services.llm_ops.report import execute_report
    from app.services.llm_ops.runlog import create_run

    db = SessionLocal()
    try:
        run = create_run(db, "report", trigger=trigger, requested_by="system")
        r = _run_async(execute_report(db, run.id))
        return {"ok": True, "status": r.status}
    finally:
        db.close()


@celery_app.task(name="app.celery_app.dispatch_llm_ops_report", ignore_result=True)
def dispatch_llm_ops_report():
    """운영 점검 리포트 cron 디스패처 — tick 당 최대 1회. 앵커는 AppSetting llm_ops.state.report_last_run_at."""
    from datetime import datetime, timezone as _tz

    from app.database import SessionLocal
    from app.services.llm_ops import settings as S

    db = SessionLocal()
    try:
        cfg = S.get_settings(db)
        if not cfg["report_enabled"]:
            return {"dispatched": False, "reason": "disabled"}
        state = S.get_state(db)
        try:
            due = _cron_due(cfg["report_cron"], cfg["report_timezone"], state.get("report_last_run_at"))
        except Exception:  # noqa: BLE001
            return {"dispatched": False, "reason": "cron_eval_error"}
        if not due:
            return {"dispatched": False, "reason": "not_due"}
        S.set_state(db, {"report_last_run_at": datetime.now(_tz.utc).isoformat()})
        run_llm_ops_report.apply_async(kwargs={"trigger": "cron"}, queue="llm")
        return {"dispatched": True}
    finally:
        db.close()


@celery_app.task(name="app.celery_app.sync_llm_wiki_source", ignore_result=True, time_limit=3600)
def sync_llm_wiki_source(source_id: str, trigger: str = "cron"):
    import uuid as _uuid

    from app.database import SessionLocal
    from app.models.llm_ops import LlmOpsRun, LlmWikiSource
    from app.services.llm_ops.runlog import create_run
    from app.services.llm_wiki.sync import execute_sync

    db = SessionLocal()
    try:
        sid = _uuid.UUID(str(source_id))
        src = db.get(LlmWikiSource, sid)
        if src is None or src.kind == "upload":
            return {"ok": False, "reason": "not_syncable"}
        if db.query(LlmOpsRun).filter(LlmOpsRun.kind == "wiki_sync", LlmOpsRun.source_id == sid,
                                      LlmOpsRun.status == "running").first():
            return {"ok": False, "reason": "busy"}
        run = create_run(db, "wiki_sync", source_id=sid, trigger=trigger, requested_by="system",
                         options={"source": src.name})
        r = _run_async(execute_sync(db, sid, run.id))
        return {"ok": True, "status": r.status}
    finally:
        db.close()


@celery_app.task(name="app.celery_app.dispatch_llm_wiki_sync", ignore_result=True)
def dispatch_llm_wiki_sync():
    """소스별 schedule_cron 평가 — 앵커는 소스의 last_sync_at(UTC naive)."""
    from app.database import SessionLocal
    from app.models.llm_ops import LlmWikiSource
    from app.services.llm_ops import settings as S

    db = SessionLocal()
    dispatched = 0
    try:
        tz = S.get_settings(db)["report_timezone"]
        for src in db.query(LlmWikiSource).filter(LlmWikiSource.enabled.is_(True),
                                                  LlmWikiSource.schedule_cron.isnot(None),
                                                  LlmWikiSource.kind != "upload").all():
            last = src.last_sync_at.isoformat() + "+00:00" if src.last_sync_at else None
            try:
                due = _cron_due(src.schedule_cron, tz, last)
            except Exception:  # noqa: BLE001
                continue
            if due:
                sync_llm_wiki_source.apply_async(args=[str(src.id)], kwargs={"trigger": "cron"}, queue="llm")
                dispatched += 1
        return {"dispatched": dispatched}
    finally:
        db.close()
