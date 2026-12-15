import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Callable

from anyio.to_thread import current_default_thread_limiter
import anyio
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import ORJSONResponse
from sqlalchemy import event, text, inspect, func

from app.config import settings
import time as _time_mod

from app.services import boot_state, pod_heartbeat, system_error_logger
from app.services.request_context import (
    HEADER as REQUEST_ID_HEADER, get_request_id, install_logging, new_request_id,
)
from app.services.request_id_middleware import RequestIdMiddleware
from app.services import command_trace
from app.services.command_trace import CommandTraceMiddleware
from app.services.memory_watch import MemoryWatchMiddleware
from app.services.dc_inventory.errors import DcError
from app.services.dc_inventory.importer import FileError as DcFileError
from app.database import engine, Base, SessionLocal
from fastapi import Depends

from app.routers import (
    agent_router,
    clusters_router,
    core_bundle_router,
    health_router,
    history_router,
    node_labels_router,
    k8s_rbac_router,
    node_images_router,
    playbooks_router,
    ansible_console_router,
    promql_router,
    work_items_router,
    jira_router,
    confluence_router,
    servicenow_router,
    projects_router,
    sprints_router,
    ui_settings_router,
    workflows_router,
    work_guide_router,
    ops_note_router,
    voc_router,
    alarm_requests_router,
    reactions_router,
    mindmap_router,
    sheets_router,
    sheets_collab_router,
    chart_maker_router,
    management_server_router,
    isilon_nfs_router,
    infra_nodes_router,
    dc_inventory_router,
    topology_trace_router,
    ontology_router,
    analyze_router,
    trends_router,
    versions_router,
    bulk_exec_router,
    saved_scripts_router,
    assistant_router,
    ssh_favorites_router,
    scripts_router,
    etcdctl_router,
    cilium_trace_router,
    mc_client_router,
    node_server_specs_router,
    cluster_custom_fields_router,
    work_item_custom_fields_router,
    backup_router,
    schema_health_router,
    batch_jobs_router,
    commands_router,
    ansible_files_router,
    ansible_inventories_router,
    auth_router,
    auth_oidc_router,
    auth_ldap_router,
    auth_signup_router,
    audit_logs_router,
    system_errors_router,
    system_diagnostics_router,
    check_results_router,
    check_ingest_router,
    check_definitions_router,
    notifications_router,
    lake_services_router,
    bottleneck_router,
    lake_service_types_router,
    service_categories_router,
    ops_check_router,
    k8s_resources_router,
    k8s_allocation_router,
    k8s_efficiency_router,
    node_param_watch_router,
    nic_watch_router,
    node_hub_router,
    manager_router,
    node_inspector_router,
    lifecycle_router,
    inspector_router,
    llm_ops_router,
    llm_wiki_router,
    node_param_ingest_router,
    cilium_datapath_router,
    cilium_datapath_ingest_router,
    service_config_router,
    ns_migration_router,
    daily_report_router,
    daily_report_public_router,
    external_services_router,
    external_services_public_router,
    public_share_router,
    common_services_router,
    k8s_helm_router,
    k8s_exec_router,
    k9s_ssh_router,
    node_ssh_router,
    metric_trend_router,
    service_topology_router,
    architecture_docs_router,
    cluster_items_router,
    cluster_trends_router,
    terminal_appearance_router,
    k8s_events_router,
    k8s_events_ingest_router,
    observability_router,
    observability_ingest_router,
    release_notes_router,
    check_matrix_router,
    llm_settings_router,
    home_prefs_router,
    ns_prefs_router,
    tenants_router,
    cluster_access_grants_router,
)
from app.auth.deps import enforce_cluster_access, get_current_user
from app.auth.feature_access import enforce_feature_access
from app.auth.security import hash_password
from app.models.user import User


_log = logging.getLogger("k8s_monitor.migration")


def _ensure_pgvector_extension() -> None:
    """``CREATE EXTENSION IF NOT EXISTS vector`` — WorkItem/WorkGuide 임베딩 컬럼(Vector 타입)이
    쓰는 pgvector 확장을 보장한다.

    폐쇄망에서는 Postgres 서버에 pgvector 확장 패키지가 Nexus 로 미리 반입되어 있어야 한다
    (docs/AIRGAP_LLM_NEXUS.md 참고). ``Base.metadata.create_all()`` 보다 반드시 먼저 실행해야
    브랜드 뉴 설치에서 ``CREATE TABLE work_items (... embedding vector(768) ...)`` 가
    "type vector does not exist" 로 실패하지 않는다. 확장이 없으면 로깅만 하고 부팅은 계속 —
    이 경우 work_items/work_guides 테이블 생성 자체가 실패할 수 있으나(신규 설치 한정),
    다른 마이그레이션 단계는 개별 try/except 로 격리돼 있어 부팅 자체가 막히지 않는다.
    """
    from sqlalchemy import text as _text
    try:
        with engine.begin() as conn:
            # backend/celery-worker/celery-beat 등 여러 replica 가 동시에 부팅하며 각자 이
            # 함수를 실행하면 "CREATE EXTENSION IF NOT EXISTS" 의 존재 확인→생성이 원자적이지
            # 않아 두 세션이 동시에 생성을 시도해 duplicate key value violates unique
            # constraint "pg_extension_name_index" 로 충돌할 수 있다. 트랜잭션 advisory lock
            # 으로 직렬화해 이 레이스를 막는다 (커밋/롤백 시 자동 해제, 별도 unlock 불필요).
            conn.execute(_text("SELECT pg_advisory_xact_lock(872346192)"))
            conn.execute(_text("CREATE EXTENSION IF NOT EXISTS vector"))
        _log.info("migration: pgvector extension ensured")
    except Exception as e:  # noqa: BLE001
        _log.warning(
            "migration: pgvector extension 생성 실패 (%s) — 임베딩 컬럼 관련 기능 비활성화 가능. "
            "Nexus 로 postgresql-pgvector 패키지 반입 필요.", e,
        )


# ── 부팅 마이그레이션 lock 가드 ───────────────────────────────────────────────
# 1.59 배포 장애(CrashLoopBackOff + 전 화면 응답없음)의 원인: 부팅마다 `ALTER TABLE ... ADD COLUMN
# IF NOT EXISTS` 를 150여 번 실행했는데, PostgreSQL 은 컬럼이 이미 있어도 **먼저 AccessExclusiveLock
# 을 잡고** 존재를 확인한다. 이전 버전 파드에 오래 열린 트랜잭션(터미널 WebSocket·긴 요청)이 `users`
# 를 읽고 있으면 새 파드의 ALTER 가 lock 대기열에 서고, 그 뒤로 모든 파드의 `users` 조회(=모든 인증
# 요청)가 줄줄이 막혀 앱 전체가 멈춘다. 새 파드는 lifespan 이 끝나지 않아 /health 를 못 열고 liveness
# 에 죽어 재시작을 반복한다.
#
# 그래서:
#   1) 이미 있는 컬럼·인덱스는 카탈로그(information_schema/to_regclass)로 먼저 보고 DDL 을 아예 보내지
#      않는다 — 평상시 부팅은 테이블 lock 을 하나도 잡지 않는다.
#   2) 부팅 마이그레이션 구간의 모든 커넥션에 lock_timeout 을 건다 — 대기열에 서더라도 몇 초 안에
#      포기하고 줄을 비켜 준다(다른 요청을 막지 않는다).
#   3) lock 때문에 못 한 컬럼 추가는 부팅 뒤 백그라운드에서 주기적으로 다시 시도한다.
_MIGRATION_DDL_ATTEMPTS = 3
_migration_phase = {"active": False}
_schema_cache: dict[str, set[str]] | None = None
_pending_ddl: dict[str, Callable[[], None]] = {}  # label → 다시 실행할 함수 — lock 경합으로 미룬 DDL


def _lock_timeout_ms() -> int:
    return max(500, int(settings.migration_lock_timeout_seconds * 1000))


@event.listens_for(engine, "checkout")
def _migration_checkout(dbapi_conn, conn_record, _proxy):  # noqa: ANN001
    """부팅 마이그레이션 구간에 풀에서 꺼내는 커넥션에 lock_timeout 을 건다(세션 단위)."""
    if not _migration_phase["active"]:
        return
    try:
        cur = dbapi_conn.cursor()
        cur.execute(f"SET lock_timeout = {_lock_timeout_ms()}")
        cur.close()
        dbapi_conn.commit()
        conn_record.info["pep_lock_timeout"] = True
    except Exception:  # noqa: BLE001 — 설정 실패가 마이그레이션을 막지는 않는다
        pass


@event.listens_for(engine, "checkin")
def _migration_checkin(dbapi_conn, conn_record):  # noqa: ANN001
    """구간 밖으로 커넥션이 새지 않게 반납할 때 lock_timeout 을 원복한다."""
    if not conn_record.info.pop("pep_lock_timeout", False):
        return
    try:
        cur = dbapi_conn.cursor()
        cur.execute("RESET lock_timeout")
        cur.close()
        dbapi_conn.commit()
    except Exception:  # noqa: BLE001
        conn_record.invalidate()


def _reset_schema_cache() -> None:
    global _schema_cache
    _schema_cache = None


def _known_columns(table: str) -> set[str] | None:
    """현재 스키마의 컬럼 목록(카탈로그 조회 1회 캐시). 조회 실패면 None — 호출부는 DDL 로 폴백."""
    global _schema_cache
    if _schema_cache is None:
        from sqlalchemy import text as _text
        try:
            with engine.connect() as conn:
                rows = conn.execute(_text(
                    "SELECT table_name, column_name FROM information_schema.columns "
                    "WHERE table_schema = current_schema()"
                )).all()
            cache: dict[str, set[str]] = {}
            for t, c in rows:
                cache.setdefault(str(t).lower(), set()).add(str(c).lower())
            _schema_cache = cache
        except Exception as e:  # noqa: BLE001
            _log.warning("migration: 컬럼 카탈로그 조회 실패(%s) — DDL 로 폴백", e)
            return None
    return _schema_cache.get(table.lower())


def _relation_exists(name: str) -> bool:
    from sqlalchemy import text as _text
    try:
        with engine.connect() as conn:
            return conn.execute(_text("SELECT to_regclass(:n) IS NOT NULL"), {"n": name}).scalar() is True
    except Exception:  # noqa: BLE001
        return False


def _is_lock_timeout(e: Exception) -> bool:
    orig = getattr(e, "orig", None)
    return getattr(orig, "pgcode", None) == "55P03" or "lock timeout" in str(e).lower()


def _run_ddl(sql: str, *, label: str, attempts: int = _MIGRATION_DDL_ATTEMPTS) -> None:
    """DDL 1건 — lock_timeout 아래에서 실행하고, lock 경합이면 짧게 물러났다 다시 시도한다.

    끝까지 lock 을 못 잡으면 예외를 다시 올린다(호출부가 미룸 목록에 넣는다).
    """
    import time as _time
    from sqlalchemy import text as _text
    for attempt in range(1, attempts + 1):
        try:
            with engine.begin() as conn:
                conn.execute(_text(f"SET LOCAL lock_timeout = {_lock_timeout_ms()}"))
                conn.execute(_text(sql))
            return
        except Exception as e:  # noqa: BLE001
            if not _is_lock_timeout(e) or attempt >= attempts:
                raise
            _log.warning(
                "migration: %s — 다른 세션이 테이블을 잡고 있어 %.1fs 안에 lock 을 못 잡음, 재시도 %d/%d",
                label, _lock_timeout_ms() / 1000, attempt, attempts - 1,
            )
            _time.sleep(attempt)


def _create_all_with_retry() -> None:
    """create_all — 새 테이블의 FK 가 참조 테이블 lock 을 못 잡으면 물러났다 다시, 끝내 못 하면 미룬다."""
    import time as _time
    for attempt in range(1, _MIGRATION_DDL_ATTEMPTS + 1):
        try:
            Base.metadata.create_all(bind=engine)
            _pending_ddl.pop("create_all", None)
            return
        except Exception as e:  # noqa: BLE001
            if _is_lock_timeout(e) and attempt < _MIGRATION_DDL_ATTEMPTS:
                _log.warning("migration: create_all lock 경합 — 재시도 %d/%d", attempt, _MIGRATION_DDL_ATTEMPTS - 1)
                _time.sleep(attempt)
                continue
            if _is_lock_timeout(e):
                _pending_ddl["create_all"] = lambda: Base.metadata.create_all(bind=engine)
                _log.warning("migration: create_all 을 미룬다 — lock 경합, 부팅 뒤 백그라운드에서 다시 시도")
            else:
                logging.getLogger("k8s_monitor.startup").exception("create_all failed — continuing: %s", e)
            return


def _safe_add_column(table: str, col_name: str, col_type: str) -> None:
    """ALTER TABLE ... ADD COLUMN IF NOT EXISTS — 이미 있으면 DDL 을 보내지 않는다(lock 0).

    없을 때만 lock_timeout 아래에서 추가하고, lock 경합으로 실패하면 부팅을 막지 않고
    백그라운드 재시도 목록에 넣는다. 그 밖의 예외도 로깅만 한다 (마이그레이션 실패가
    backend 기동 자체를 막아 CrashLoopBackOff 가 되던 문제 해결).
    """
    known = _known_columns(table)
    if known is not None and col_name.lower() in known:
        return
    sql = f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col_name} {col_type}"
    label = f"{table}.{col_name}"
    try:
        _run_ddl(sql, label=label)
        if known is not None:
            known.add(col_name.lower())
        _pending_ddl.pop(label, None)
        _log.info("migration: ensured %s exists", label)
    except Exception as e:  # noqa: BLE001
        if _is_lock_timeout(e):
            _pending_ddl[label] = lambda: _run_ddl(sql, label=label, attempts=1)
            _log.warning("migration: %s 추가를 미룬다 — lock 경합, 부팅 뒤 백그라운드에서 다시 시도", label)
        else:
            _log.warning("migration: failed to add %s (%s) — continuing", label, e)


def _safe_add_enum_value(type_name: str, value: str) -> None:
    """ALTER TYPE ... ADD VALUE IF NOT EXISTS — 값이 이미 있으면 보내지 않는다(타입 lock 0).

    ADD VALUE 는 다른 DDL 과 한 트랜잭션에 묶으면 실패할 수 있어 단독 커넥션으로 실행한다.
    """
    from sqlalchemy import text as _text
    try:
        with engine.connect() as conn:
            present = conn.execute(_text(
                "SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid "
                "WHERE t.typname = :t AND e.enumlabel = :v"
            ), {"t": type_name, "v": value}).first()
        if present:
            return
        _run_ddl(f"ALTER TYPE {type_name} ADD VALUE IF NOT EXISTS '{value}'", label=f"enum {type_name}.{value}")
        _log.info("migration: enum %s.%s added", type_name, value)
    except Exception as e:  # noqa: BLE001
        _log.warning("migration: enum %s.%s skipped (%s)", type_name, value, e)


def _retry_pending_ddl_forever(interval_seconds: float = 30.0, max_rounds: int = 120) -> None:
    """lock 경합으로 미룬 DDL 을 부팅 뒤 백그라운드에서 다시 시도한다(최대 1시간)."""
    import time as _time
    for _ in range(max_rounds):
        if not _pending_ddl:
            return
        _time.sleep(interval_seconds)
        for label, fn in list(_pending_ddl.items()):
            try:
                fn()
                _pending_ddl.pop(label, None)
                _log.info("migration: 미뤘던 %s 적용 완료", label)
            except Exception as e:  # noqa: BLE001
                if not _is_lock_timeout(e):
                    _pending_ddl.pop(label, None)
                    _log.warning("migration: 미뤘던 %s 실패(%s) — 포기", label, e)
    if _pending_ddl:
        _log.error("migration: 끝내 적용하지 못한 DDL — %s (재시작 시 다시 시도)", ", ".join(_pending_ddl))


def _backfill_work_items_service_from_module() -> None:
    """Phase B (knowledge-workitem-linkage) — module → service 1회성 backfill.

    Idempotent: ``WHERE service IS NULL`` 조건으로 이미 채워진 행은 건드리지 않음.
    매핑: monitoring→prometheus, infra→etcd, backend/frontend→skip(서비스 아님),
    나머지는 module 값을 service 에 1:1 복사 (k8s↔k8s 등).
    """
    from sqlalchemy import text as _text
    sql = _text("""
        UPDATE work_items
           SET service =
             CASE module
               WHEN 'monitoring' THEN 'prometheus'
               WHEN 'infra'      THEN 'etcd'
               ELSE module
             END
         WHERE service IS NULL
           AND module IS NOT NULL
           AND module NOT IN ('backend', 'frontend')
    """)
    try:
        with engine.begin() as conn:
            result = conn.execute(sql)
            n = result.rowcount if result.rowcount is not None else -1
        _log.info("backfill: %s rows updated (module → service)", n)
    except Exception as e:  # noqa: BLE001
        _log.warning("backfill: failed (%s) — continuing", e)


def _extension_exists(name: str) -> bool:
    try:
        with engine.connect() as conn:
            return conn.execute(text("SELECT 1 FROM pg_extension WHERE extname = :n"), {"n": name}).first() is not None
    except Exception:  # noqa: BLE001
        return False


def _safe_exec(sql: str, *, label: str = "") -> None:
    """범용 DDL/DML 실행 헬퍼 — 한 트랜잭션으로 실행하고 예외는 로깅만.

    DROP NOT NULL, ALTER COLUMN TYPE ... USING, UPDATE backfill, ADD CONSTRAINT
    등 IF NOT EXISTS 가 없는 위험한 마이그레이션을 부팅 안전하게 감싼다.
    """
    import re as _re
    # 이미 있는 인덱스는 보내지 않는다 — CREATE INDEX 는 IF NOT EXISTS 여도 테이블에 ShareLock 을
    # 먼저 잡아 그동안 쓰기를 막는다.
    m = _re.match(r"\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?IF\s+NOT\s+EXISTS\s+(\w+)", sql, _re.I)
    if m and _relation_exists(m.group(1)):
        return
    try:
        _run_ddl(sql, label=label or sql[:80])
        if label:
            _log.info("migration: %s ok", label)
    except Exception as e:  # noqa: BLE001
        _log.warning("migration: %s skipped (%s)", label or sql[:80], e)


def _safe_create_index(name: str, table: str, expr: str) -> None:
    """CREATE INDEX IF NOT EXISTS — 부팅 안전 헬퍼."""
    _safe_exec(
        f"CREATE INDEX IF NOT EXISTS {name} ON {table} {expr}",
        label=f"index {name}",
    )


def _constraint_exists(name: str) -> bool:
    """pg_constraint 에 해당 이름의 제약이 이미 있는지."""
    from sqlalchemy import text as _text
    try:
        with engine.begin() as conn:
            row = conn.execute(
                _text("SELECT 1 FROM pg_constraint WHERE conname = :n LIMIT 1"),
                {"n": name},
            ).first()
        return row is not None
    except Exception:  # noqa: BLE001
        return False


def _safe_add_constraint(
    table: str,
    name: str,
    definition: str,
    *,
    requires_tables: tuple[str, ...] = (),
    label: str = "",
) -> None:
    """ADD CONSTRAINT 멱등 헬퍼 — ADD CONSTRAINT 는 IF NOT EXISTS 가 없어 매 부팅마다
    '이미 있음' / '참조 테이블 없음' 으로 warning 이 쌓인다. 이를 막기 위해:

    - 대상 테이블이 없으면 no-op.
    - 참조(requires_tables) 중 없는 테이블이 있으면 info 로 1줄 남기고 skip (warning 아님).
    - 같은 이름의 제약이 이미 있으면 조용히 skip.
    - 그 외에만 실제 ALTER TABLE ADD CONSTRAINT 실행.
    """
    lbl = label or name
    tables = set(inspect(engine).get_table_names())
    if table not in tables:
        return
    missing = [t for t in requires_tables if t not in tables]
    if missing:
        _log.info("migration: %s skipped (참조 테이블 없음: %s)", lbl, ", ".join(missing))
        return
    if _constraint_exists(name):
        return  # 이미 있음 — 조용히 통과 (재부팅 시 warning 누적 방지)
    _safe_exec(f"ALTER TABLE {table} ADD CONSTRAINT {name} {definition}", label=lbl)


def _backfill_impact_simulation_events() -> None:
    """구버전 영향 분석(what-if) 기록을 ``impact_simulation``/``info`` 로 재분류한다(A-17 후속).

    ``ontology_events`` 의 유일한 작성 경로는 처음부터 ``POST /ontology/impact`` 였고, 15차 이전에는
    분류를 클라이언트 값 그대로 저장했다. 온톨로지 화면은 항상
    ``category='config_change'``, ``severity='warning'``, ``title='<이름> 변경 영향 분석'`` 을 보냈고
    ``evidence`` 에 ``requested_by`` 를 넣지 않았다(현행 코드는 항상 넣는다). 이 네 가지가 모두
    맞는 행만 영향 분석으로 확정해 고친다 — 다른 분류로 API 를 직접 부른 행은 표지가 없어 건너뛴다.
    재분류되면 RAG 검색(``rag_service.EXCLUDED_ONTOLOGY_CATEGORIES``)에서 자동으로 빠진다.
    WHERE 가 이미 고친 행과 겹치지 않으므로 매 부팅 재실행해도 안전하다(멱등).
    """
    _safe_exec(
        "UPDATE ontology_events SET category = 'impact_simulation', severity = 'info' "
        "WHERE category = 'config_change' AND severity = 'warning' "
        "AND right(title, 8) = '변경 영향 분석' "
        "AND evidence -> 'requested_by' IS NULL",
        label="ontology_events impact_simulation backfill",
    )


def _run_migrations():
    """기존 테이블에 누락된 컬럼 추가 (경량 마이그레이션)"""
    _reset_schema_cache()  # create_all 직후 스키마 기준으로 존재 확인
    # 나의 아일랜드 삭제(1.125 계열, 2026-12-09) 뒤 남겨 둔 islands 테이블 — 한 릴리스 뒤 정리(2026-12-11).
    # 있을 때만 보낸다(DROP 은 없는 테이블에도 잠금을 잡는다).
    if _relation_exists("islands"):
        _safe_exec("DROP TABLE IF EXISTS islands CASCADE", label="drop retired islands table")
    # K8S 인스펙터 재설계(2026-12-15)로 모델을 뺀 옛 라이프사이클 판정 테이블 — 단계 상태(lifecycle_cluster_states)만 남긴다.
    for _t in ("lifecycle_check_results", "lifecycle_runs", "lifecycle_kinds", "lifecycle_checks"):
        if _relation_exists(_t):
            _safe_exec(f"DROP TABLE IF EXISTS {_t} CASCADE", label=f"drop retired {_t} table")
    if _relation_exists("app_settings"):
        _safe_exec("DELETE FROM app_settings WHERE key = 'lifecycle.seeded'", label="drop retired lifecycle.seeded setting")
    inspector = inspect(engine)
    # 멀티테넌시 3단계 — 업무·지식 데이터 tenant_id (NULL = 전체 공유). tenants 테이블은 create_all 이
    # 먼저 만든다. ON DELETE RESTRICT: 데이터가 남은 테넌트를 지우면 그 데이터가 전체 공개로
    # 바뀌므로 막는다(routers/tenants.py 가 409 로 사유를 먼저 알려준다).
    from app.services.tenant_scope import TENANT_SCOPED_TABLES
    _existing_tables = set(inspector.get_table_names())
    if "tenants" in _existing_tables:
        # 멀티테넌시 4단계 — 테넌트별 LLM 라우팅 오버라이드
        _safe_add_column("tenants", "llm_routing", "JSONB")
        # 멀티테넌시 5단계 — 테넌트별 백그라운드 실행 동시성 상한 (NULL = 제한 없음)
        _safe_add_column("tenants", "max_concurrent_runs", "INTEGER")
        # 알람 등록 요청 — PrometheusRule 자동 적용 실행 기록
        _safe_add_column("alarm_requests", "apply_runs", "JSONB")
        # 알람 등록 요청 — 승인 흐름(requested/reviewing/approved/applied) → 상태 항목 하나(in_progress/done/rejected)
        _safe_exec(
            "UPDATE alarm_requests SET status = CASE status WHEN 'applied' THEN 'done' ELSE 'in_progress' END "
            "WHERE status IN ('requested', 'reviewing', 'approved', 'applied')",
            label="alarm_requests.status → in_progress/done",
        )
        _safe_exec("ALTER TABLE alarm_requests ALTER COLUMN status SET DEFAULT 'in_progress'",
                   label="alarm_requests.status default")
    for _t in TENANT_SCOPED_TABLES:
        if _t in _existing_tables:
            _safe_add_column(_t, "tenant_id", "UUID REFERENCES tenants(id) ON DELETE RESTRICT")
            _safe_create_index(f"ix_{_t}_tenant_id", _t, "(tenant_id)")
    # DC 인벤토리 — 서버 단일 원본(dc_devices) 연결 컬럼. 데이터 연결은 자동으로 하지 않고
    # /dc-inventory 의 "기존 데이터 연결" 에서 미리보기 후 선택 적용한다(값 덮어쓰기 방지).
    if "dc_devices" in _existing_tables:
        # 서버 일괄 등록 — 현업 엑셀의 서버 운영 정보(자유 텍스트)
        for _col, _typ in (("server_config", "TEXT"), ("environment", "VARCHAR(64)"), ("purpose", "VARCHAR(255)"),
                           ("os_version", "VARCHAR(255)"), ("network_config", "TEXT"), ("redundancy", "VARCHAR(255)")):
            _safe_add_column("dc_devices", _col, _typ)
    if "dc_halls" in _existing_tables:
        _safe_add_column("dc_halls", "zone_no", "INTEGER")  # 구간 번호(토폴로지 화면의 "DC #n 구간")
    if "dc_devices" in _existing_tables:
        for _t in ("node_server_specs", "infra_nodes"):
            if _t in _existing_tables:
                _safe_add_column(_t, "device_id", "UUID REFERENCES dc_devices(id) ON DELETE SET NULL")
                _safe_create_index(f"ix_{_t}_device_id", _t, "(device_id)")
        # 같은 랙 U 겹침의 2차 방어선(1차는 services/dc_inventory/validation.check_placement).
        # btree_gist 확장 권한이 없으면 건너뛴다 — 서비스 검증만으로도 동작은 같다.
        # 전체 깊이 장비끼리만 대상이고(반깊이 앞·뒤 공유는 서비스가 판정), 일괄 등록이 한 트랜잭션에서
        # 위치를 서로 바꿀 수 있도록 커밋 시점에 검사한다(DEFERRABLE).
        _safe_exec("CREATE EXTENSION IF NOT EXISTS btree_gist", label="extension btree_gist")
        _safe_add_constraint(
            "dc_devices", "dc_devices_no_u_overlap",
            "EXCLUDE USING gist (rack_id WITH =, int4range(position_u, position_u + u_height) WITH &&) "
            "WHERE (rack_id IS NOT NULL AND position_u IS NOT NULL AND is_full_depth AND u_height > 0) "
            "DEFERRABLE INITIALLY DEFERRED",
        )
    if "addons" in inspector.get_table_names():
        _safe_add_column("addons", "details", "JSONB")
        _safe_add_column("addons", "config", "JSONB")
    if "playbooks" in inspector.get_table_names():
        _safe_add_column("playbooks", "show_on_dashboard", "BOOLEAN DEFAULT FALSE")
        _safe_add_column("playbooks", "timeout_seconds", "INTEGER")
    if "playbook_runs" in inspector.get_table_names():
        # R1·R2 — 실시간 실행 로그 + 취소 요청
        _safe_add_column("playbook_runs", "log_lines", "JSONB")
        _safe_add_column("playbook_runs", "cancel_requested", "BOOLEAN NOT NULL DEFAULT FALSE")
        _safe_add_column("playbook_runs", "cancelled_by", "VARCHAR(64)")
    if "playbooks" in inspector.get_table_names():
        # 신규 FK 컬럼 — 컬럼만 먼저, REFERENCES 는 별도 ADD CONSTRAINT 로 분리 (대상 테이블 부재 위험 격리).
        _safe_add_column("playbooks", "playbook_file_id", "UUID")
        _safe_add_column("playbooks", "inventory_id", "UUID")
        _safe_add_constraint(
            "playbooks", "playbooks_playbook_file_id_fkey",
            "FOREIGN KEY (playbook_file_id) REFERENCES ansible_playbook_files(id)",
            requires_tables=("ansible_playbook_files",),
            label="playbooks.playbook_file_id FK",
        )
        _safe_add_constraint(
            "playbooks", "playbooks_inventory_id_fkey",
            "FOREIGN KEY (inventory_id) REFERENCES ansible_inventories(id)",
            requires_tables=("ansible_inventories",),
            label="playbooks.inventory_id FK",
        )
        # 기존 NOT NULL 제약 완화 — 데이터에 NULL 있을 수 있어 위험. 실패해도 부팅 진행.
        _safe_exec(
            "ALTER TABLE playbooks ALTER COLUMN playbook_path DROP NOT NULL",
            label="playbooks.playbook_path DROP NOT NULL",
        )
    if "clusters" in inspector.get_table_names():
        new_cluster_cols = [
            ("region", "VARCHAR(100)"),
            ("operation_level", "VARCHAR(50)"),
            ("max_pod", "INTEGER"),
            ("cilium_config", "TEXT"),
            ("cidr", "VARCHAR(255)"),
            ("internal_ips", "TEXT"),
            ("first_host", "VARCHAR(100)"),
            ("last_host", "VARCHAR(100)"),
            ("description", "TEXT"),
            ("node_count", "INTEGER"),
            ("hostname", "VARCHAR(255)"),
            ("pod_cidr", "VARCHAR(255)"),
            ("pod_first_host", "VARCHAR(100)"),
            ("pod_last_host", "VARCHAR(100)"),
            ("svc_cidr", "VARCHAR(255)"),
            ("svc_first_host", "VARCHAR(100)"),
            ("svc_last_host", "VARCHAR(100)"),
            ("bond0_ip", "VARCHAR(100)"),
            ("bond0_mac", "VARCHAR(50)"),
            ("bond1_ip", "VARCHAR(100)"),
            ("bond1_mac", "VARCHAR(50)"),
            ("bgp_enabled", "BOOLEAN DEFAULT FALSE"),
            ("as_number", "VARCHAR(20)"),
            ("kubeconfig_content", "TEXT"),
            ("k8s_version", "VARCHAR(128)"),
            ("cilium_version", "VARCHAR(128)"),
            ("node_ips", "TEXT"),
            ("custom_values", "JSONB"),
            ("seq", "INTEGER NOT NULL DEFAULT 1000"),
            ("icon", "VARCHAR(64)"),
            ("icon_config", "JSONB"),
            # G-9: TLS 검증 옵트인. 기본 false = 기존 verify=False 동작 유지.
            ("tls_verify", "BOOLEAN NOT NULL DEFAULT FALSE"),
            # Cluster Trends — per-cluster Prometheus URL 오버라이드 + 토글.
            ("prometheus_url", "VARCHAR(512)"),
            ("prometheus_enabled", "BOOLEAN NOT NULL DEFAULT FALSE"),
            # Cluster Trends 노드 매칭 라벨 — NULL/'auto' = 자동 탐지 (D-185).
            ("trend_node_label", "VARCHAR(64)"),
            # Observability 대시보드 — Alertmanager URL + 수집 모드(pull/push) 토글.
            ("alertmanager_url", "VARCHAR(512)"),
            ("observability_mode", "VARCHAR(16) NOT NULL DEFAULT 'pull'"),
            ("observability_enabled", "BOOLEAN NOT NULL DEFAULT FALSE"),
            # 점검 매트릭스 — core_bundle 행(DailyChecker 원자 실행) 클러스터별 cron.
            # check_schedules(구 아침/점심/저녁) 완전 대체.
            ("check_cron_expr", "VARCHAR(100)"),
            ("check_cron_enabled", "BOOLEAN NOT NULL DEFAULT TRUE"),
            ("check_last_run_at", "TIMESTAMP"),
        ]
        for col_name, col_type in new_cluster_cols:
            _safe_add_column("clusters", col_name, col_type)

        # check_cron_expr 백필 — 기존 09/13/18시 하드코딩 스케줄과 동일한 동작을 보존.
        # cron 이 아직 설정 안 된(NULL) 클러스터에만 적용 — 사용자가 명시적으로 지운 경우는 없음
        # (지우기=NULL 로 재설정하는 UI 를 제공하지 않을 예정이라 매 부팅 재적용해도 안전).
        _safe_exec(
            "UPDATE clusters SET check_cron_expr = '0 9,13,18 * * *' WHERE check_cron_expr IS NULL",
            label="backfill clusters.check_cron_expr",
        )

        # seq 백필 — 기존 레코드는 created_at 순서대로 1000, 1010, 1020, ...
        # 새 컬럼이 막 추가됐다면 모두 default(1000) 이라 정렬이 안정적이지 않다.
        try:
            with engine.begin() as conn:
                rows = conn.execute(text(
                    "SELECT id FROM clusters WHERE seq = 1000 ORDER BY created_at"
                )).fetchall()
                if len(rows) > 1:
                    for i, row in enumerate(rows):
                        conn.execute(
                            text("UPDATE clusters SET seq = :seq WHERE id = :id"),
                            {"seq": 1000 + i * 10, "id": row[0]},
                        )
        except Exception as e:  # noqa: BLE001
            _log.warning("migration: clusters.seq backfill skipped — %s", e)

        # 길이 확장 — VARCHAR(32) → VARCHAR(128). 이미 128 이면 _safe_exec 가 no-op (Postgres 가 같은 타입 ALTER 는 허용).
        for col_name in ("k8s_version", "cilium_version"):
            _safe_exec(
                f"ALTER TABLE clusters ALTER COLUMN {col_name} TYPE VARCHAR(128)",
                label=f"clusters.{col_name} extend to VARCHAR(128)",
            )

        # icon: VARCHAR(64) → TEXT — 업로드된 이미지의 base64 data URL (수 KB) 저장용.
        _safe_exec(
            "ALTER TABLE clusters ALTER COLUMN icon TYPE TEXT",
            label="clusters.icon extend to TEXT (for data URL)",
        )

        # 백필: kubeconfig_content 가 NULL 인 기존 레코드 중 파일이 남아있으면 DB 로 복사
        # (/tmp 기반 저장소라 재시작 후 파일이 사라지면 영원히 못 살리므로 한 번은 시도)
        import os as _os
        try:
            with engine.begin() as conn:
                rows = conn.execute(text(
                    "SELECT id, kubeconfig_path FROM clusters "
                    "WHERE (kubeconfig_content IS NULL OR kubeconfig_content = '') "
                    "  AND kubeconfig_path IS NOT NULL AND kubeconfig_path != ''"
                )).fetchall()
                from app.services.secret_box import encrypt as _encrypt_kubeconfig
                for cid, kc_path in rows:
                    if kc_path and _os.path.exists(kc_path):
                        try:
                            with open(kc_path, encoding="utf-8") as f:
                                kc_content = f.read()
                            if kc_content.strip():
                                # 이 UPDATE 는 raw SQL 이라 ORM 의 EncryptedText 컬럼
                                # 타입(app/models/_crypto_types.py)을 거치지 않는다 —
                                # 직접 암호화해서 넣는다(평문으로 새지 않도록).
                                conn.execute(
                                    text("UPDATE clusters SET kubeconfig_content = :c WHERE id = :id"),
                                    {"c": _encrypt_kubeconfig(kc_content), "id": cid},
                                )
                        except Exception:
                            pass
        except Exception:
            pass
    # trend_sources: 마지막 수집 상태 컬럼 추가
    if "trend_sources" in inspector.get_table_names():
        for col_name, col_type in [
            ("last_status", "VARCHAR(20)"),
            ("last_message", "TEXT"),
            ("last_item_count", "INTEGER DEFAULT 0"),
            ("last_collected_at", "TIMESTAMP WITHOUT TIME ZONE"),
            # 15차 A-19·A-10: RSS 항목 종류(NULL=알려진 피드 표→blog) · 증분 수집 기준 시각
            ("item_type", "VARCHAR(20)"),
            ("last_success_at", "TIMESTAMP WITHOUT TIME ZONE"),
        ]:
            _safe_add_column("trend_sources", col_name, col_type)
    # trend_items: 15차 A-8 요약 상태(ok|failed|pending) + 재시도 횟수, A-10 URL 전역 unique
    if "trend_items" in inspector.get_table_names():
        _safe_add_column("trend_items", "summary_status", "VARCHAR(20) NOT NULL DEFAULT 'pending'")
        _safe_add_column("trend_items", "summary_error", "TEXT")
        _safe_add_column("trend_items", "summary_attempts", "INTEGER NOT NULL DEFAULT 0")
        # 구버전이 summary_ko 에 영구 저장한 실패 문구 → failed 로 되돌려 다음 수집 때 재요약(멱등)
        _safe_exec(
            "UPDATE trend_items SET summary_ko = NULL, summary_status = 'failed', summary_attempts = 1, "
            "summary_error = '이전 버전에서 요약 실패 문구로 저장됨 — 다음 수집 때 다시 요약' "
            "WHERE summary_ko LIKE '%요약을 생성할 수 없습니다.'",
            label="trend_items 요약 실패 문구 → failed",
        )
        _safe_exec(
            "UPDATE trend_items SET summary_status = 'ok' WHERE summary_status = 'pending' AND summary_ko IS NOT NULL",
            label="trend_items 기존 요약 → ok",
        )
        _safe_create_index("ix_trend_items_summary_status", "trend_items", "(summary_status)")
        if not _relation_exists("uq_trend_items_url"):
            # 다이제스트 = 그날 새로 발견된 항목(정책 ④) — 가장 먼저 수집된 행만 남기고 재수집 중복을 지운다
            _safe_exec(
                "DELETE FROM trend_items a USING trend_items b WHERE a.url = b.url AND a.url <> '' AND "
                "(a.digest_date > b.digest_date OR (a.digest_date = b.digest_date AND CAST(a.id AS TEXT) > CAST(b.id AS TEXT)))",
                label="trend_items URL 중복 정리",
            )
            _safe_exec(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_trend_items_url ON trend_items (url) WHERE url <> ''",
                label="index uq_trend_items_url",
            )
            _safe_exec(
                "UPDATE trend_digests d SET item_count = "
                "(SELECT COUNT(*) FROM trend_items i WHERE i.digest_date = d.digest_date)",
                label="trend_digests item_count 재계산",
            )
    if "trend_digests" in inspector.get_table_names():
        _safe_exec(
            "UPDATE trend_digests SET overall_summary_ko = NULL "
            "WHERE overall_summary_ko = '오늘 수집된 동향의 종합 요약을 생성할 수 없습니다.'",
            label="trend_digests 종합 요약 실패 문구 정리",
        )

    if "issues" in inspector.get_table_names():
        _safe_add_column("issues", "detail_content", "TEXT")
        # 통합지식 service tag — ui_settings.serviceCatalog 의 slug 와 연결
        _safe_add_column("issues", "service", "VARCHAR(64)")
        _safe_create_index("ix_issues_service", "issues", "(service)")
    if "workflow_steps" in inspector.get_table_names():
        _safe_add_column("workflow_steps", "step_type", "VARCHAR(50) NOT NULL DEFAULT 'action'")
        _safe_add_column("workflow_steps", "status", "VARCHAR(20) NOT NULL DEFAULT 'idle'")
        _safe_add_column("workflow_steps", "reference_type", "VARCHAR(50)")
        _safe_add_column("workflow_steps", "reference_id", "VARCHAR(100)")
        # 상태 어휘 변경 — 실행엔진(idle/running/success/failed) → 기획 게시판(todo/in-progress/blocked/done).
        # 기존 데이터를 새 값으로 매핑. 이미 매핑됐으면 WHERE 조건이 0건이라 no-op.
        _safe_exec(
            "UPDATE workflow_steps SET status = CASE status "
            "  WHEN 'idle' THEN 'todo' "
            "  WHEN 'running' THEN 'in-progress' "
            "  WHEN 'success' THEN 'done' "
            "  WHEN 'failed' THEN 'blocked' "
            "  ELSE status END "
            "WHERE status IN ('idle','running','success','failed')",
            label="workflow_steps.status remap",
        )
    # tasks: Date → DateTime 마이그레이션 + 칸반 보드 필드 추가
    if "tasks" in inspector.get_table_names():
        task_col_map = {col["name"]: col["type"].__class__.__name__ for col in inspector.get_columns("tasks")}
        # Date → Timestamp 타입 변경. USING cast 실패 가능 (잘못된 데이터) — _safe_exec 로 격리.
        for col_name in ("scheduled_at", "completed_at"):
            if col_name in task_col_map and task_col_map[col_name].upper() == "DATE":
                _safe_exec(
                    f"ALTER TABLE tasks ALTER COLUMN {col_name} TYPE TIMESTAMP WITHOUT TIME ZONE "
                    f"USING {col_name}::TIMESTAMP WITHOUT TIME ZONE",
                    label=f"tasks.{col_name} Date→Timestamp",
                )
        # 칸반 보드 신규 컬럼
        _safe_add_column("tasks", "kanban_status", "VARCHAR(20) NOT NULL DEFAULT 'todo'")
        _safe_add_column("tasks", "module", "VARCHAR(50)")
        _safe_add_column("tasks", "type_label", "VARCHAR(20)")
        _safe_add_column("tasks", "effort_hours", "INTEGER")
        _safe_add_column("tasks", "done_condition", "TEXT")
        # 통합지식 service tag — ui_settings.serviceCatalog 의 slug 와 연결
        _safe_add_column("tasks", "service", "VARCHAR(64)")
        _safe_create_index("ix_tasks_service", "tasks", "(service)")
        # 기존 completed_at 있는 레코드 → done 으로 동기화. 이미 done 이면 idempotent.
        _safe_exec(
            "UPDATE tasks SET kanban_status = 'done' "
            "WHERE completed_at IS NOT NULL AND kanban_status != 'done'",
            label="tasks.kanban_status sync from completed_at",
        )
        # Sub-task / issue link FK 컬럼 — 컬럼만 먼저, FK constraint 는 별도.
        _safe_add_column("tasks", "parent_id", "UUID")
        _safe_add_column("tasks", "issue_id", "UUID")
        _safe_add_constraint(
            "tasks", "tasks_parent_id_fkey",
            "FOREIGN KEY (parent_id) REFERENCES tasks(id) ON DELETE CASCADE",
            requires_tables=("tasks",),
            label="tasks.parent_id FK",
        )
        _safe_add_constraint(
            "tasks", "tasks_issue_id_fkey",
            "FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE SET NULL",
            requires_tables=("issues",),
            label="tasks.issue_id FK",
        )
    # issues: Date → DateTime + primary/secondary assignee
    if "issues" in inspector.get_table_names():
        issue_col_map = {col["name"]: col["type"].__class__.__name__ for col in inspector.get_columns("issues")}
        for col_name in ("occurred_at", "resolved_at"):
            if col_name in issue_col_map and issue_col_map[col_name].upper() == "DATE":
                _safe_exec(
                    f"ALTER TABLE issues ALTER COLUMN {col_name} TYPE TIMESTAMP WITHOUT TIME ZONE "
                    f"USING {col_name}::TIMESTAMP WITHOUT TIME ZONE",
                    label=f"issues.{col_name} Date→Timestamp",
                )
        # 3-step primary_assignee 마이그레이션 — 각 단계 격리. UPDATE 가 비어도 SET NOT NULL 진행해도 됨
        # (assignee 자체가 NOT NULL 이면 primary_assignee 도 NOT NULL 가능).
        _safe_add_column("issues", "primary_assignee", "VARCHAR(100)")
        _safe_exec(
            "UPDATE issues SET primary_assignee = assignee WHERE primary_assignee IS NULL",
            label="issues.primary_assignee backfill",
        )
        _safe_exec(
            "ALTER TABLE issues ALTER COLUMN primary_assignee SET NOT NULL",
            label="issues.primary_assignee SET NOT NULL",
        )
        _safe_add_column("issues", "secondary_assignee", "VARCHAR(100)")

    if "tasks" in inspector.get_table_names():
        _safe_add_column("tasks", "primary_assignee", "VARCHAR(100)")
        _safe_exec(
            "UPDATE tasks SET primary_assignee = assignee WHERE primary_assignee IS NULL",
            label="tasks.primary_assignee backfill",
        )
        _safe_exec(
            "ALTER TABLE tasks ALTER COLUMN primary_assignee SET NOT NULL",
            label="tasks.primary_assignee SET NOT NULL",
        )
        _safe_add_column("tasks", "secondary_assignee", "VARCHAR(100)")

    # ──────────────────────────────────────────────────────────────────────
    # WorkItem 통합 마이그레이션 — `tasks` 테이블을 work_items 로 rename + type
    # 디스크리미네이터 추가 + 의미 동일 컬럼 통일 (content/category/started_at/
    # closed_at/resolution) + issues 데이터 INSERT + issues DROP.
    #
    # 모든 단계는 _safe_* 헬퍼로 격리되어 한 단계가 실패해도 부팅이 막히지 않는다.
    # 기 마이그레이션된 환경(이미 work_items 가 있고 tasks 가 없는 환경)에서는
    # 각 단계가 자체 가드(inspector 선체크)로 no-op 가 된다.
    # ──────────────────────────────────────────────────────────────────────
    inspector = inspect(engine)  # 위 마이그레이션이 테이블/컬럼을 변경했을 수 있어 재취득
    existing_tables = set(inspector.get_table_names())

    # 1) tasks → work_items rename (work_items 가 아직 없을 때만)
    if "tasks" in existing_tables and "work_items" not in existing_tables:
        _safe_exec("ALTER TABLE tasks RENAME TO work_items", label="rename tasks→work_items")
        # FK constraint 이름도 일관성 위해 rename (실패해도 무해)
        for old, new in (
            ("tasks_parent_id_fkey", "work_items_parent_id_fkey"),
            ("tasks_issue_id_fkey", "work_items_related_id_fkey"),
            ("tasks_cluster_id_fkey", "work_items_cluster_id_fkey"),
        ):
            _safe_exec(
                f"ALTER TABLE work_items RENAME CONSTRAINT {old} TO {new}",
                label=f"rename constraint {old}→{new}",
            )
        existing_tables = set(inspect(engine).get_table_names())

    # 2) 컬럼 rename (Task 측 명칭 → 통일 명칭)
    if "work_items" in existing_tables:
        wi_cols = {c["name"] for c in inspect(engine).get_columns("work_items")}
        renames = (
            ("task_content", "content"),
            ("task_category", "category"),
            ("result_content", "resolution"),
            ("scheduled_at", "started_at"),
            ("completed_at", "closed_at"),
            ("issue_id", "related_work_item_id"),
        )
        for old, new in renames:
            if old in wi_cols and new not in wi_cols:
                _safe_exec(
                    f"ALTER TABLE work_items RENAME COLUMN {old} TO {new}",
                    label=f"rename work_items.{old}→{new}",
                )
        # type 디스크리미네이터 + issue 전용 detail_content 컬럼 추가
        _safe_add_column("work_items", "type", "VARCHAR(20) NOT NULL DEFAULT 'task'")
        _safe_add_column("work_items", "detail_content", "TEXT")
        _safe_create_index("ix_work_items_type", "work_items", "(type)")
        _safe_create_index("ix_work_items_started_at", "work_items", "(started_at DESC)")
        # G-I1: Enterprise audit 픽스 — 자주 필터되는 컬럼 인덱스 5개
        # kanban 보드/멤버별/클러스터별/날짜 필터의 N+ secondary lookup 대비.
        _safe_create_index("ix_work_items_kanban_status", "work_items", "(kanban_status)")
        _safe_create_index("ix_work_items_primary_assignee", "work_items", "(primary_assignee)")
        _safe_create_index("ix_work_items_cluster_id", "work_items", "(cluster_id)")
        _safe_create_index("ix_work_items_closed_at", "work_items", "(closed_at DESC)")
        # 칸반 보드 메인 쿼리용 복합 인덱스 — (status, recency)
        _safe_create_index(
            "ix_work_items_status_started",
            "work_items",
            "(kanban_status, started_at DESC)",
        )
        # Jira 연동 — 가져온 이슈 linkage 컬럼 (구버전 DB 호환). jira_issue_id 가 정규
        # dedup 키이며, 부분 UNIQUE 인덱스로 "Jira 이슈 1건 = work_item 1건" 보장.
        _safe_add_column("work_items", "jira_issue_id", "VARCHAR(50)")
        _safe_add_column("work_items", "jira_issue_key", "VARCHAR(50)")
        _safe_add_column("work_items", "jira_url", "TEXT")
        _safe_add_column("work_items", "jira_status", "VARCHAR(100)")
        _safe_add_column("work_items", "jira_synced_at", "TIMESTAMP WITHOUT TIME ZONE")
        _safe_add_column("work_items", "jira_updated_at", "TIMESTAMP WITHOUT TIME ZONE")
        _safe_add_column("work_items", "jira_watchers", "JSONB")
        _safe_create_index("ix_work_items_jira_issue_key", "work_items", "(jira_issue_key)")
        _safe_exec(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_work_items_jira_issue_id "
            "ON work_items (jira_issue_id) WHERE jira_issue_id IS NOT NULL",
            label="unique index work_items.jira_issue_id",
        )

    # 3) issues → work_items 백필 (issues 테이블이 존재할 때만)
    existing_tables = set(inspect(engine).get_table_names())
    if "issues" in existing_tables and "work_items" in existing_tables:
        _safe_exec(
            """
            INSERT INTO work_items (
                id, type, assignee, primary_assignee, secondary_assignee,
                cluster_id, cluster_name, service, confluence_url, remarks,
                category, content, resolution, detail_content,
                started_at, closed_at,
                priority, kanban_status,
                created_at, updated_at
            )
            SELECT
                id, 'issue', assignee, primary_assignee, secondary_assignee,
                cluster_id, cluster_name, service, confluence_url, remarks,
                issue_area, issue_content, action_content, detail_content,
                occurred_at, resolved_at,
                'medium',
                CASE WHEN resolved_at IS NOT NULL THEN 'done' ELSE 'todo' END,
                created_at, updated_at
            FROM issues
            ON CONFLICT (id) DO NOTHING
            """,
            label="backfill issues→work_items",
        )
        # related_work_item_id FK 재구성 — 기존엔 issues 를 가리켰음. 이제 work_items 자기참조로 교체.
        _safe_exec(
            "ALTER TABLE work_items DROP CONSTRAINT IF EXISTS tasks_issue_id_fkey",
            label="drop legacy tasks_issue_id_fkey",
        )
        _safe_exec(
            "ALTER TABLE work_items DROP CONSTRAINT IF EXISTS work_items_related_id_fkey",
            label="drop legacy work_items_related_id_fkey",
        )
        _safe_add_constraint(
            "work_items", "work_items_related_work_item_id_fkey",
            "FOREIGN KEY (related_work_item_id) REFERENCES work_items(id) ON DELETE SET NULL",
            requires_tables=("work_items",),
            label="add work_items.related_work_item_id FK→work_items",
        )
        # 백필이 끝났으면 issues 테이블 DROP
        _safe_exec("DROP TABLE IF EXISTS issues CASCADE", label="drop legacy issues table")

    # 4) 통일 컬럼 NOT NULL 보강 — 통합 직후 NULL 값이 없을 때만 가능. 일부 행에 NULL 이
    # 있으면 _safe_exec 가 격리해 건너뛰고 다음 부팅에서 다시 시도된다.
    if "work_items" in set(inspect(engine).get_table_names()):
        wi_col_info = {c["name"]: c.get("nullable", True) for c in inspect(engine).get_columns("work_items")}
        for col in ("category", "content", "started_at", "kanban_status", "priority", "type"):
            if col in wi_col_info and wi_col_info[col]:
                _safe_exec(
                    f"ALTER TABLE work_items ALTER COLUMN {col} SET NOT NULL",
                    label=f"work_items.{col} SET NOT NULL",
                )

    # Phase B (knowledge-workitem-linkage) — service 하위 component 컬럼 추가 +
    # 기존 module 값을 service 로 1회성 backfill (idempotent).
    if "projects" not in set(inspect(engine).get_table_names()):
        try:
            _safe_exec(
                """CREATE TABLE IF NOT EXISTS projects (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    name VARCHAR(200) NOT NULL,
                    description TEXT,
                    goal TEXT,
                    color VARCHAR(20) NOT NULL DEFAULT 'blue',
                    start_date DATE,
                    end_date DATE,
                    status VARCHAR(20) NOT NULL DEFAULT 'active',
                    created_at TIMESTAMP DEFAULT NOW(),
                    updated_at TIMESTAMP DEFAULT NOW()
                )""",
                label="projects table",
            )
        except Exception as e:
            logger.warning(f"migration: projects table skipped ({e})")

    if "work_items" in set(inspect(engine).get_table_names()):
        _safe_add_column("work_items", "project_id", "UUID REFERENCES projects(id) ON DELETE SET NULL")
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_work_items_project_id ON work_items(project_id)",
            label="work_items.project_id index",
        )
        _safe_add_column("work_items", "title", "VARCHAR(200)")
        _safe_add_column("work_items", "component", "VARCHAR(64)")
        # 다중 대상 클러스터 — 같은 업무를 여러 클러스터에서 수행. cluster_id 는 대표값 유지.
        _safe_add_column("work_items", "cluster_ids", "JSONB")
        _safe_add_column("work_items", "cluster_names", "JSONB")
        # 사용자 정의 필드 값
        _safe_add_column("work_items", "custom_values", "JSONB")
        # 공통업무(파트 회의 등)
        _safe_add_column("work_items", "all_attendees", "BOOLEAN NOT NULL DEFAULT FALSE")
        # 스프린트(반복) 소속 — sprints 테이블은 create_all 로 생성됨.
        _safe_add_column("work_items", "sprint_id", "UUID")
        # 유사 WorkItem 검색용 임베딩(제목+본문) — pgvector 확장 필요 (_ensure_pgvector_extension).
        _safe_add_column("work_items", "embedding", f"VECTOR({settings.embedding_dim})")
        # 스프린트 JIRA 번호 및 Confluence 링크
        _safe_add_column("sprints", "jira_no", "VARCHAR(100)")
        _safe_add_column("sprints", "confluence_link", "VARCHAR(500)")
        _safe_create_index("ix_work_items_sprint_id", "work_items", "(sprint_id)")
        # 등록자(생성자) — 본인이 등록한 work item 을 (담당자가 아니어도) 수정/삭제할 수 있도록.
        _safe_add_column("work_items", "created_by", "VARCHAR(100)")
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_work_items_created_by ON work_items(created_by)",
            label="work_items.created_by index",
        )
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_work_items_component ON work_items(component)",
            label="work_items.component index",
        )
        _backfill_work_items_service_from_module()

    # clusters: statusenum 에 'pending' 값 추가 (PostgreSQL enum 확장)
    try:
        with engine.begin() as conn:
            conn.execute(text("ALTER TYPE statusenum ADD VALUE IF NOT EXISTS 'pending'"))
    except Exception:
        pass  # 이미 존재하거나 enum 이름이 다를 경우 무시

    # infra_nodes: 물리 서버 노드 테이블 생성
    if "infra_nodes" not in inspector.get_table_names():
        with engine.begin() as conn:
            conn.execute(text('''
                CREATE TABLE infra_nodes (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    cluster_id UUID NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
                    hostname VARCHAR(255) NOT NULL,
                    rack_name VARCHAR(100),
                    ip_address VARCHAR(45),
                    role VARCHAR(20) NOT NULL DEFAULT \'worker\',
                    cpu_cores INTEGER,
                    ram_gb INTEGER,
                    disk_gb INTEGER,
                    os_info VARCHAR(200),
                    switch_name VARCHAR(100),
                    notes TEXT,
                    auto_synced BOOLEAN DEFAULT FALSE,
                    version INTEGER NOT NULL DEFAULT 1,
                    created_at TIMESTAMP DEFAULT NOW(),
                    updated_at TIMESTAMP DEFAULT NOW()
                )
            '''))
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_infra_nodes_cluster_hostname "
                "ON infra_nodes(cluster_id, hostname)"
            ))
            conn.execute(text(
                "CREATE INDEX IF NOT EXISTS ix_infra_nodes_cluster_hostname "
                "ON infra_nodes(cluster_id, hostname)"
            ))
    else:
        _safe_add_column("infra_nodes", "version", "INTEGER NOT NULL DEFAULT 1")
        _safe_exec(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_infra_nodes_cluster_hostname "
            "ON infra_nodes(cluster_id, hostname)",
            label="unique index infra_nodes(cluster_id, hostname)",
        )
        _safe_create_index("ix_infra_nodes_cluster_hostname", "infra_nodes", "(cluster_id, hostname)")
        # D-100 — 예전 화면이 빈 값을 '' 로 저장했다. 그룹핑이 "(미지정)" 으로 묶이도록 NULL 로 정규화(멱등).
        for _col in ("rack_name", "ip_address", "os_info", "switch_name", "notes"):
            _safe_exec(
                f"UPDATE infra_nodes SET {_col} = NULL WHERE {_col} IS NOT NULL AND btrim({_col}) = ''",
                label=f"infra_nodes.{_col} blank -> NULL",
            )

    # isilon_servers / isilon_commands: Isilon NFS 모니터링 (테이블은 create_all 로 생성,
    # 구버전 DB 호환용으로 신규 컬럼 보강). 향후 컬럼 추가 시 여기에 _safe_add_column 추가.
    if "isilon_servers" in inspector.get_table_names():
        _safe_add_column("isilon_servers", "is_default", "BOOLEAN DEFAULT FALSE")
        _safe_add_column("isilon_servers", "encrypted_password", "VARCHAR")
        _safe_add_column("isilon_servers", "encrypted_private_key", "VARCHAR")
    if "isilon_commands" in inspector.get_table_names():
        _safe_add_column("isilon_commands", "show_on_overview", "BOOLEAN DEFAULT TRUE")
        _safe_add_column("isilon_commands", "is_builtin", "BOOLEAN DEFAULT FALSE")
        _safe_create_index("ix_isilon_commands_server", "isilon_commands", "(server_id)")

    # topology_audit_logs: 토폴로지 변경 감사 로그
    if "topology_audit_logs" not in inspector.get_table_names():
        with engine.begin() as conn:
            conn.execute(text('''
                CREATE TABLE topology_audit_logs (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    cluster_id UUID NOT NULL REFERENCES clusters(id) ON DELETE CASCADE,
                    entity_type VARCHAR(20) NOT NULL,
                    entity_id VARCHAR(100),
                    action VARCHAR(30) NOT NULL,
                    scope VARCHAR(40) NOT NULL,
                    status VARCHAR(20) NOT NULL DEFAULT 'success',
                    reason TEXT,
                    before_data JSONB,
                    after_data JSONB,
                    created_at TIMESTAMP DEFAULT NOW()
                )
            '''))
    else:
        # 구버전 DB — scope 가 VARCHAR(20) 이면 "infra_topology.force_fix"(24자) 감사 INSERT 가 실패해
        # 노드 삭제가 500 이었다. varchar 확장은 재기록 없이 끝나고 이미 40 이어도 무해(멱등).
        _safe_exec(
            "ALTER TABLE topology_audit_logs ALTER COLUMN scope TYPE VARCHAR(40)",
            label="topology_audit_logs.scope widen to VARCHAR(40)",
        )

    # work_guides: 계층 구조 + 정렬 컬럼 추가
    if "work_guides" in inspector.get_table_names():
        _safe_add_column("work_guides", "parent_id", "UUID")
        _safe_add_column("work_guides", "sort_order", "INTEGER NOT NULL DEFAULT 0")
        # 유사 문서 검색용 임베딩(제목+본문) — pgvector 확장 필요 (_ensure_pgvector_extension).
        _safe_add_column("work_guides", "embedding", f"VECTOR({settings.embedding_dim})")
        # Confluence 문서 동기화 메타 (routers/confluence.py — import/export)
        _safe_add_column("work_guides", "source", "VARCHAR(20) DEFAULT 'pep'")
        _safe_add_column("work_guides", "confluence_page_id", "VARCHAR(50)")
        _safe_add_column("work_guides", "confluence_space_key", "VARCHAR(50)")
        _safe_add_column("work_guides", "confluence_version", "INTEGER")
        _safe_add_column("work_guides", "confluence_synced_at", "TIMESTAMP")
        _safe_add_column("work_guides", "confluence_sync_status", "VARCHAR(20)")
        _safe_add_column("work_guides", "confluence_sync_error", "TEXT")
        _safe_create_index("ix_work_guides_confluence_page_id", "work_guides", "(confluence_page_id)")
        # 시맨틱 검색용 HNSW 인덱스 — pgvector 미설치 환경이면 로깅만 하고 계속 (fail-open).
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_work_guides_embedding_hnsw "
            "ON work_guides USING hnsw (embedding vector_cosine_ops)",
            label="work_guides embedding hnsw index",
        )

    # ops_notes: RAG(근거 인용) 검색용 임베딩 — 구버전 DB 호환 보강.
    if "ops_notes" in inspector.get_table_names():
        _safe_add_column("ops_notes", "embedding", f"VECTOR({settings.embedding_dim})")

    # ontology_events: RAG(근거 인용) 검색용 임베딩 — 구버전 DB 호환 보강.
    if "ontology_events" in inspector.get_table_names():
        _safe_add_column("ontology_events", "embedding", f"VECTOR({settings.embedding_dim})")
        _backfill_impact_simulation_events()

    # 지식베이스(KnowledgePage) 기능 제거 — 더 이상 사용하지 않는 테이블 정리(데이터 불필요).
    # 구버전 DB 에 남아있을 수 있는 3개 테이블을 안전하게 DROP.
    for _kb_table in ("knowledge_presence", "knowledge_page_versions", "knowledge_pages"):
        if _kb_table in inspector.get_table_names():
            _safe_exec(f"DROP TABLE IF EXISTS {_kb_table} CASCADE", label=f"drop {_kb_table}")

    # confluence_url 컬럼 — 모든 작성형 엔티티 (tasks/issues/ops_notes/work_guides/
    # command_entries/workflows/mindmaps)에 공통으로 Confluence 문서 링크를 저장.
    # work_items 는 통합 후 명칭. tasks/issues 는 마이그레이션 이전 환경 호환.
    _current_tables = set(inspect(engine).get_table_names())
    for tbl in (
        "work_items", "tasks", "issues", "ops_notes", "work_guides",
        "command_entries", "workflows", "mindmaps",
    ):
        if tbl in _current_tables:
            _safe_add_column(tbl, "confluence_url", "TEXT")

    # dl_url 컬럼 — 운영 노트(ops_notes) 전용 DL(Data Lake 등) 참고 링크.
    if "ops_notes" in _current_tables:
        _safe_add_column("ops_notes", "dl_url", "TEXT")

    # node_server_specs: 자산 대장 신규 필드
    if "node_server_specs" in inspector.get_table_names():
        _safe_add_column("node_server_specs", "is_ssd", "BOOLEAN")
        _safe_add_column("node_server_specs", "is_vm", "BOOLEAN")
        _safe_add_column("node_server_specs", "current_usage", "VARCHAR(255)")
        _safe_add_column("node_server_specs", "purchase_purpose", "VARCHAR(255)")
        _safe_add_column("node_server_specs", "non_os_disk_gb", "INTEGER")
        # disk_type: VARCHAR(32) → VARCHAR(255). 이미 255 이상이면 _safe_exec 가 no-op.
        _safe_exec(
            "ALTER TABLE node_server_specs ALTER COLUMN disk_type TYPE VARCHAR(255)",
            label="node_server_specs.disk_type extend",
        )

    # daily_check_logs: AI 자동 리뷰 필드 추가 + 구버전 누락 컬럼 방어 보충
    # 각 ALTER 는 _safe_add_column 으로 IF NOT EXISTS + try/except 처리되어 한 컬럼이
    # 실패해도 다른 컬럼은 계속 진행, 부팅 자체는 막히지 않는다.
    if "daily_check_logs" in inspector.get_table_names():
        for col_name, col_type in [
            # 모델에 일찍부터 있던 컬럼들 — 일부 오래된 DB 에는 빠져 있을 수 있음
            ("checked_at", "TIMESTAMP WITHOUT TIME ZONE"),
            ("check_duration_seconds", "INTEGER"),
            ("api_server_details", "JSONB"),
            ("components_status", "JSONB"),
            ("nodes_status", "JSONB"),
            ("system_pods_status", "JSONB"),
            ("resource_summary", "JSONB"),
            ("error_messages", "JSONB"),
            ("warning_messages", "JSONB"),
            # AI 자동 리뷰 (Phase 1)
            ("ai_summary", "TEXT"),
            ("ai_remediation", "TEXT"),
            ("ai_diff", "JSONB"),
            ("ai_trend", "JSONB"),
            ("ai_status", "VARCHAR(20)"),
            ("ai_generated_at", "TIMESTAMP WITHOUT TIME ZONE"),
        ]:
            _safe_add_column("daily_check_logs", col_name, col_type)
        # checked_at 가 방금 추가됐다면 기존 행 backfill — check_date 를 기본값으로 사용.
        _safe_exec(
            "UPDATE daily_check_logs SET checked_at = check_date WHERE checked_at IS NULL",
            label="daily_check_logs.checked_at backfill",
        )
        # 인덱스 — daily_check 결과 라우터가 ORDER BY checked_at DESC 를 자주 함.
        _safe_create_index(
            "ix_daily_check_logs_checked_at", "daily_check_logs", "(checked_at DESC)"
        )
        _safe_create_index(
            "ix_daily_check_logs_cluster_checked", "daily_check_logs",
            "(cluster_id, checked_at DESC)",
        )

    # check_logs: 구버전 누락 컬럼 방어 보충 (history.py 가 checked_at 으로 ORDER BY)
    if "check_logs" in inspector.get_table_names():
        for col_name, col_type in [
            ("checked_at", "TIMESTAMP WITHOUT TIME ZONE"),
            ("addon_id", "UUID"),  # FK 는 따로 추가 — ADD COLUMN IF NOT EXISTS 는 REFERENCES 함께 못 씀
            ("raw_output", "JSONB"),
        ]:
            _safe_add_column("check_logs", col_name, col_type)
        # FK constraint 별도 추가 (이미 있거나 addons 부재 모두 silently skip)
        _safe_add_constraint(
            "check_logs", "check_logs_addon_id_fkey",
            "FOREIGN KEY (addon_id) REFERENCES addons(id)",
            requires_tables=("addons",),
            label="check_logs.addon_id FK",
        )
        _safe_exec(
            "UPDATE check_logs SET checked_at = NOW() WHERE checked_at IS NULL",
            label="check_logs.checked_at backfill",
        )
        # 인덱스 — history.py 가 ORDER BY checked_at DESC 빈번.
        _safe_create_index("ix_check_logs_checked_at", "check_logs", "(checked_at DESC)")
        _safe_create_index("ix_check_logs_cluster_addon", "check_logs", "(cluster_id, addon_id)")

    # deep_check_definitions / deep_check_results — Super Pod 결과 저장.
    # SQLAlchemy create_all 이 이미 생성하지만, 명시적으로 인덱스/idempotent 보장.
    if "deep_check_definitions" in inspector.get_table_names():
        # 정의별 cron 디스패치 anchor (schedule_cron 배선) — 구버전 DB 보강.
        _safe_add_column("deep_check_definitions", "last_run_at", "TIMESTAMP WITHOUT TIME ZONE")
        _safe_add_column(
            "deep_check_definitions", "affects_cluster_status", "BOOLEAN NOT NULL DEFAULT FALSE",
        )
        # parent_id — 클러스터 전용 오버라이드가 파생된 원본(글로벌) 정의. 매트릭스 행 전용
        # 정의(check_matrix_items.definition_id) 계보를 구분해, 같은 check_type 으로 여러 행을
        # 만들어도 클러스터 오버라이드가 섞이지 않게 한다.
        _safe_add_column("deep_check_definitions", "parent_id", "UUID")
        _safe_add_constraint(
            "deep_check_definitions", "fk_deep_check_definitions_parent",
            "FOREIGN KEY (parent_id) REFERENCES deep_check_definitions(id) ON DELETE CASCADE",
            label="deep_check_definitions.parent_id FK",
        )
        _safe_create_index("ix_deep_check_definitions_cluster", "deep_check_definitions", "(cluster_id)")
        _safe_create_index("ix_deep_check_definitions_type", "deep_check_definitions", "(check_type)")
        _safe_create_index("ix_deep_check_definitions_parent", "deep_check_definitions", "(parent_id)")
    if "deep_check_results" in inspector.get_table_names():
        # 구버전 DB 호환 — 테이블이 이미 있으면 create_all 이 컬럼을 추가하지 않으므로
        # 모델에 새로 생긴 컬럼을 명시적으로 보강한다. (index 생성보다 먼저!)
        for col_name, col_type in [
            ("check_type", "VARCHAR(50)"),
            ("definition_id", "UUID"),
            ("ai_summary", "TEXT"),
            ("ai_remediation", "TEXT"),
            ("duration_ms", "INTEGER"),
            ("checked_at", "TIMESTAMP WITHOUT TIME ZONE"),
            # 아래 두 컬럼은 모델 원본 컬럼이지만, 일부 구버전 DB(수동 스키마 초기화 등)에는
            # 실제로 누락된 사례가 있었다 — 클러스터 삭제 시 ORM 이 연관 deep_check_results
            # 행을 select 하며 500 ("column deep_check_results.status/.message does not
            # exist")로 이어짐. 앞으로 이런 개별 누락을 사람이 계속 따라잡지 않도록
            # _sync_missing_model_columns() 안전망도 함께 추가했다 (아래 참고).
            ("status", "statusenum NOT NULL DEFAULT 'healthy'"),
            ("message", "TEXT"),
            ("details", "JSONB"),
        ]:
            _safe_add_column("deep_check_results", col_name, col_type)
        # check_type 이 방금 추가됐다면 기존 행 backfill (NULL → 'unknown', 모델은 NOT NULL).
        _safe_exec(
            "UPDATE deep_check_results SET check_type = 'unknown' WHERE check_type IS NULL",
            label="deep_check_results.check_type backfill",
        )
        # checked_at 이 방금 추가됐다면 기존 행 backfill (NULL → 현재시각).
        _safe_exec(
            "UPDATE deep_check_results SET checked_at = NOW() WHERE checked_at IS NULL",
            label="deep_check_results.checked_at backfill",
        )
        # daily_check_log_id: 초기 스키마는 NOT NULL(모든 deep 결과가 일일점검 회차에
        # 종속)이었으나, 지금은 정의 단독 실행("지금 점검"/매트릭스 셀 실행)이 회차 없이
        # NULL 로 저장한다 — 모델은 nullable 인데 구버전 DB 에 NOT NULL 이 남아 있으면
        # 매트릭스 deep_check 실행이 전부 IntegrityError(500) 로 죽는다. create_all 은
        # 기존 컬럼의 제약을 바꾸지 않으므로 여기서 명시적으로 푼다.
        _safe_exec(
            "ALTER TABLE deep_check_results ALTER COLUMN daily_check_log_id DROP NOT NULL",
            label="deep_check_results.daily_check_log_id nullable",
        )
        _safe_create_index("ix_deep_check_results_cluster", "deep_check_results", "(cluster_id)")
        _safe_create_index("ix_deep_check_results_daily_log", "deep_check_results", "(daily_check_log_id)")
        _safe_create_index("ix_deep_check_results_checked_at", "deep_check_results", "(checked_at DESC)")
        # 정의별 실행 이력 조회용 (definitions/{id}/results)
        _safe_create_index("ix_deep_check_results_definition", "deep_check_results", "(definition_id, checked_at DESC)")

    # user_jira_credentials: 인증 방식 컬럼 (PAT | 세션 쿠키). 구버전 DB 는 PAT 전용이라 기본 'pat'.
    if "user_jira_credentials" in inspector.get_table_names():
        _safe_add_column("user_jira_credentials", "auth_type", "VARCHAR(16) NOT NULL DEFAULT 'pat'")
        # 파드 내 SSO 폼 자동 로그인용 저장 로그인 정보(옵트인, secret_box 암호문).
        _safe_add_column("user_jira_credentials", "sso_login_encrypted", "TEXT")
        # SSO 폼 로그인이 Jira 와 함께 캡처하는 Confluence 세션 쿠키(secret_box 암호문).
        _safe_add_column("user_jira_credentials", "confluence_cookie_encrypted", "TEXT")
        # Jira 원본 로그인 계정(username/key) — 이슈 생성 시 담당자(assignee) 지정용.
        _safe_add_column("user_jira_credentials", "jira_username", "VARCHAR(150)")
        # 내부 ServiceNow ITSM 세션 쿠키(1차 구현 — Jira 쿠키 재사용 폴백 후 승격 저장).
        _safe_add_column("user_jira_credentials", "servicenow_cookie_encrypted", "TEXT")

    # work_items: Jira Epic(상위 이슈) — 주간보고 진척률 집계 기준.
    if "work_items" in inspector.get_table_names():
        _safe_add_column("work_items", "jira_epic", "VARCHAR(200)")
        # 업무 생성 시 함께 만든 Confluence 문서 링크.
        _safe_add_column("work_items", "confluence_page_id", "VARCHAR(50)")
        _safe_add_column("work_items", "confluence_url", "TEXT")
        # PEP → Confluence 반영(동기화) 마지막 시각 — jira_synced_at 과 동일한 목적.
        _safe_add_column("work_items", "confluence_synced_at", "TIMESTAMP WITHOUT TIME ZONE")
        # Jira 원본 항목 동기화 — Epic / Sub-task / 컴포넌트 / 라벨 / 상태 카테고리.
        # 게시판 표를 Jira 와 같은 축으로 보여주기 위해 축약 매핑(type/type_label) 과 별도로
        # 원본 값을 보관한다.
        _safe_add_column("work_items", "jira_epic_key", "VARCHAR(50)")
        _safe_add_column("work_items", "jira_epic_summary", "VARCHAR(200)")
        _safe_add_column("work_items", "jira_issue_type", "VARCHAR(50)")
        _safe_add_column("work_items", "jira_parent_key", "VARCHAR(50)")
        _safe_add_column("work_items", "jira_parent_summary", "VARCHAR(200)")
        _safe_add_column("work_items", "jira_status_category", "VARCHAR(20)")
        _safe_add_column("work_items", "jira_components", "JSONB")
        _safe_add_column("work_items", "jira_labels", "JSONB")
        _safe_create_index("ix_work_items_jira_epic_key", "work_items", "(jira_epic_key)")
        _safe_create_index("ix_work_items_jira_parent_key", "work_items", "(jira_parent_key)")
        _safe_create_index("ix_work_items_jira_issue_type", "work_items", "(jira_issue_type)")
        # 프로비저닝(Jira+Confluence 동시 생성) 마지막 시도 결과 — null 이면 시도한 적 없음.
        _safe_add_column("work_items", "provision_status", "VARCHAR(20)")
        _safe_add_column("work_items", "provision_jira_error", "TEXT")
        _safe_add_column("work_items", "provision_confluence_error", "TEXT")
        # 마감일(Jira duedate 동기화 + PEP 직접 편집) + Jira 원격 링크에서 찾은 Confluence
        # 페이지 전체 목록(복수) — 기존 confluence_url(단일, 수동 편집)과 별개.
        _safe_add_column("work_items", "due_date", "DATE")
        _safe_add_column("work_items", "confluence_links", "JSONB")
        # ServiceNow ITSM 연동(수동 등록) — Jira 연동 업무를 사내 ServiceNow 에도 등록한 결과.
        _safe_add_column("work_items", "servicenow_sys_id", "VARCHAR(50)")
        _safe_add_column("work_items", "servicenow_number", "VARCHAR(50)")
        _safe_add_column("work_items", "servicenow_url", "TEXT")
        _safe_add_column("work_items", "servicenow_status", "VARCHAR(100)")
        _safe_add_column("work_items", "servicenow_synced_at", "TIMESTAMP WITHOUT TIME ZONE")
        _safe_add_column("work_items", "servicenow_register_error", "TEXT")
        _safe_create_index("ix_work_items_servicenow_number", "work_items", "(servicenow_number)")

    # batch_jobs: 저장형 자격증명 컬럼 추가 (스케줄 실행용)
    if "batch_jobs" in inspector.get_table_names():
        _safe_add_column("batch_jobs", "encrypted_password", "TEXT")
        _safe_add_column("batch_jobs", "encrypted_private_key", "TEXT")
        # 스케줄러 판정 가시화 (왜 스케줄이 안 돌았는지)
        _safe_add_column("batch_jobs", "last_schedule_check_at", "TIMESTAMP")
        _safe_add_column("batch_jobs", "last_schedule_note", "VARCHAR(200)")

    # batch_job_runs: 실행 추적성(admin 상세 제어) — 누가 실행했는지 + 그 시점의
    # 실제 파라미터 스냅샷(dry_run 여부 등).
    if "batch_job_runs" in inspector.get_table_names():
        _safe_add_column("batch_job_runs", "triggered_by_user_id", "VARCHAR(36)")
        _safe_add_column("batch_job_runs", "triggered_by_username", "VARCHAR(64)")
        _safe_add_column("batch_job_runs", "params_snapshot", "JSONB")
        # 단계별 실행 trace + 실측 명령 기록 (배치잡 진행 상태 가시화)
        _safe_add_column("batch_job_runs", "steps", "JSONB")
        _safe_add_column("batch_job_runs", "commands", "JSONB")

    # batch_jobs: 실행 중지(stop) 기능 — Celery 로 큐잉된(스케줄/일괄) 실행을
    # revoke(terminate=True) 로 찾아 중단하기 위한 task id 추적.
    if "batch_jobs" in inspector.get_table_names():
        _safe_add_column("batch_jobs", "active_task_id", "VARCHAR(64)")

    # batch_jobs/batch_job_runs: 스크립트 라이브러리 연동(Phase 2) — 컬럼만 먼저,
    # REFERENCES 는 별도 ADD CONSTRAINT 로 분리(대상 테이블 부재 위험 격리, playbooks
    # FK 컬럼과 동일 패턴).
    if "batch_jobs" in inspector.get_table_names():
        _safe_add_column("batch_jobs", "execution_mode", "VARCHAR(20) NOT NULL DEFAULT 'system'")
        _safe_add_column("batch_jobs", "script_id", "UUID")
        _safe_add_column("batch_jobs", "script_version_id", "UUID")
        _safe_add_constraint(
            "batch_jobs", "batch_jobs_script_id_fkey",
            "FOREIGN KEY (script_id) REFERENCES executable_scripts(id)",
            requires_tables=("executable_scripts",),
            label="batch_jobs.script_id FK",
        )
        _safe_add_constraint(
            "batch_jobs", "batch_jobs_script_version_id_fkey",
            "FOREIGN KEY (script_version_id) REFERENCES executable_script_versions(id)",
            requires_tables=("executable_script_versions",),
            label="batch_jobs.script_version_id FK",
        )
    if "batch_job_runs" in inspector.get_table_names():
        _safe_add_column("batch_job_runs", "script_version_id", "UUID")
        _safe_add_constraint(
            "batch_job_runs", "batch_job_runs_script_version_id_fkey",
            "FOREIGN KEY (script_version_id) REFERENCES executable_script_versions(id)",
            requires_tables=("executable_script_versions",),
            label="batch_job_runs.script_version_id FK",
        )

    # users: 강제 비밀번호 변경 플래그 + 레거시 role 정규화 + 에디터 개인 설정
    if "users" in inspector.get_table_names():
        _safe_add_column("users", "must_change_password", "BOOLEAN NOT NULL DEFAULT FALSE")
        _safe_add_column("users", "editor_white_bg", "BOOLEAN DEFAULT FALSE")
        _safe_add_column("users", "password_changed_at", "TIMESTAMP")
        # 계정 잠금(5회 실패) + 메일 6자리 잠금 해제 — services/account_lockout.py
        _safe_add_column("users", "failed_login_count", "INTEGER NOT NULL DEFAULT 0")
        _safe_add_column("users", "locked_at", "TIMESTAMP")
        _safe_add_column("users", "locked_ip", "VARCHAR(64)")
        _safe_add_column("users", "unlock_code_hash", "VARCHAR(128)")
        _safe_add_column("users", "unlock_code_expires_at", "TIMESTAMP")
        _safe_add_column("users", "unlock_code_sent_at", "TIMESTAMP")
        _safe_add_column("users", "unlock_code_attempts", "INTEGER NOT NULL DEFAULT 0")
        # 레거시: 'user' role 을 'viewer' 로 일회성 변환. 신규 코드는 'viewer/operator/admin' 만 사용.
        _safe_exec(
            "UPDATE users SET role='viewer' WHERE role='user'",
            label="users.role 'user' → 'viewer'",
        )
        # 담당자 명부 필드 흡수(구 app_settings.assignees JSON) — users 테이블 자체가 명부다.
        # username/hashed_password 를 NULL 허용으로 푸는 작업은 모델이 nullable=True 로
        # 선언하고 있어 부팅 시 _relax_not_null_drift() 가 자동으로 처리한다.
        _safe_add_column("users", "employee_id", "VARCHAR(64)")
        _safe_add_column("users", "email", "VARCHAR(255)")
        _safe_add_column("users", "ip", "VARCHAR(64)")
        _safe_add_column("users", "seat_location", "VARCHAR(64)")
        _safe_add_column("users", "primary_role", "VARCHAR(64)")
        _safe_add_column("users", "secondary_role", "VARCHAR(64)")
        # 정/부 담당역할 → "담당 업무"(duty) 하나로 통합. 옛 두 값을 ", " 로 이어 1회 백필한다
        # (duty 가 비어 있는 행만 — 멱등). 옛 컬럼은 남겨 두되 코드에서는 더 이상 쓰지 않는다.
        _safe_add_column("users", "duty", "VARCHAR(255)")
        _safe_exec(
            "UPDATE users SET duty = NULLIF(CONCAT_WS(', ', "
            "NULLIF(TRIM(primary_role), ''), NULLIF(TRIM(secondary_role), '')), '') "
            "WHERE duty IS NULL AND (COALESCE(TRIM(primary_role), '') <> '' "
            "OR COALESCE(TRIM(secondary_role), '') <> '')",
            label="users.primary_role/secondary_role → duty 통합",
        )
        _safe_exec(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_users_employee_id ON users (employee_id) "
            "WHERE employee_id IS NOT NULL",
            label="users.employee_id unique index",
        )
        # 첫 로그인 비밀번호 변경 — 사번으로 자동 발급된 뒤 한 번도 비밀번호를 바꾸지 않은 계정
        # (username = 사번, password_changed_at 없음)은 아직 초기 비밀번호(=사번)이므로 변경 대상으로 표시한다.
        # 예전엔 강제 변경 정책을 폐기하면서 매 부팅 플래그를 FALSE 로 되돌렸지만, 첫 로그인 변경을 다시
        # 도입하면서 그 초기화는 없앴다. 비밀번호를 바꾸면 password_changed_at 이 채워져 다시 걸리지 않는다(멱등).
        _safe_exec(
            "UPDATE users SET must_change_password = TRUE "
            "WHERE must_change_password = FALSE AND password_changed_at IS NULL "
            "AND hashed_password IS NOT NULL AND employee_id IS NOT NULL AND username = employee_id",
            label="users.must_change_password ← 초기 비밀번호(=사번) 계정",
        )

    # audit_logs: create_all 이 테이블 자체는 만들지만 보조 인덱스만 명시.
    if "audit_logs" in inspector.get_table_names():
        _safe_create_index("ix_audit_logs_created_at_desc", "audit_logs", "(created_at DESC)")
        # 멀티테넌시 5단계 — 감사 로그 테넌트 귀속 (FK 없음: 테넌트가 지워져도 기록은 남는다)
        _safe_add_column("audit_logs", "tenant_id", "VARCHAR(36)")
        _safe_add_column("audit_logs", "tenant_name", "VARCHAR(100)")
        _safe_create_index("ix_audit_logs_tenant_created", "audit_logs", "(tenant_id, created_at DESC)")

    # ops_check_*: 운영 점검 콘솔 — 테이블은 create_all 이 생성, 폴링/조회용 인덱스만 보강.
    if "ops_check_runs" in inspector.get_table_names():
        _safe_create_index("ix_ops_check_runs_cluster_created", "ops_check_runs", "(cluster_id, created_at DESC)")
    if "ops_check_run_items" in inspector.get_table_names():
        _safe_create_index("ix_ops_check_run_items_run", "ops_check_run_items", "(run_id)")
        _safe_create_index("ix_ops_check_run_items_ref", "ops_check_run_items", "(source, item_ref_id)")

    # check_matrix_items: 영역 구분(category) + 커스텀 행 색(color, 차트 토큰 프리셋 키) —
    # 구버전 DB 보강. 값 backfill 은 _seed_check_matrix_items 의 backfill_item_metadata 가 담당.
    if "check_matrix_items" in inspector.get_table_names():
        _safe_add_column("check_matrix_items", "category", "VARCHAR(50)")
        _safe_add_column("check_matrix_items", "color", "VARCHAR(20)")
        # definition_id — 이 행 전용 deep_check 정의(커스텀 카드). NULL 이면 기존처럼
        # check_type 으로 공유 정의를 해석한다(구버전 DB 는 전부 NULL = 동작 변화 없음).
        _safe_add_column("check_matrix_items", "definition_id", "UUID")
        _safe_add_constraint(
            "check_matrix_items", "fk_check_matrix_items_definition",
            "FOREIGN KEY (definition_id) REFERENCES deep_check_definitions(id) ON DELETE SET NULL",
            requires_tables=("deep_check_definitions",),
            label="check_matrix_items.definition_id FK",
        )
        _safe_create_index("ix_check_matrix_items_definition", "check_matrix_items", "(definition_id)")
        # target_key — 실제 점검 대상(예: "etcd") 식별자, D-062 "대상 중복 표시". category 와
        # 같은 자유 문자열 철학(운영자가 화면에서 편집). backfill 은 backfill_item_metadata 담당.
        _safe_add_column("check_matrix_items", "target_key", "VARCHAR(80)")
        # 배치잡·플레이북·수동 입력 행의 클러스터 종합 상태 반영 opt-in (2026-10 상용화 P2).
        _safe_add_column("check_matrix_items", "affects_cluster_status", "BOOLEAN NOT NULL DEFAULT FALSE")

    # check_matrix_runs: 점검 매트릭스 수행 로그 — 테이블은 create_all 이 생성하고,
    # 셀별 최근 로그 조회 / 배치 진행률 폴링 / 리텐션 퍼지 스캔용 인덱스만 보강한다.
    if "check_matrix_runs" in inspector.get_table_names():
        _safe_create_index(
            "ix_check_matrix_runs_cell", "check_matrix_runs", "(item_id, cluster_id, queued_at DESC)",
        )
        _safe_create_index("ix_check_matrix_runs_queued_at", "check_matrix_runs", "(queued_at DESC)")
        _safe_create_index("ix_check_matrix_runs_batch", "check_matrix_runs", "(batch_id)")

    # checkmatrixrunstate: 'cancelled' — 대기/실행 중 수행 취소(1.59 후속). 이미 있으면 보내지 않는다.
    _safe_add_enum_value("checkmatrixrunstate", "cancelled")

    # checkmatrixsourcetype: 'batch_job'/'playbook' 값 추가(D-066) — PostgreSQL enum 은
    # create_all 이 새로 만들 때만 전체 값을 반영하고, 기존 DB 의 이미 존재하는 enum 타입에는
    # 값을 추가해주지 않는다. ALTER TYPE ... ADD VALUE 는 트랜잭션 내 다른 DDL 과 묶이면
    # 실패할 수 있어 단독 커넥션으로 분리한다(statusenum 'pending' 추가와 동일 패턴).
    for _sourcetype_value in ("batch_job", "playbook"):
        try:
            with engine.begin() as conn:
                conn.execute(text(f"ALTER TYPE checkmatrixsourcetype ADD VALUE IF NOT EXISTS '{_sourcetype_value}'"))
        except Exception:
            pass  # 이미 존재하거나 enum 이름이 다를 경우 무시

    # os_param_changes: OS 파라미터 변경 이력 — 테이블은 create_all, 조회 인덱스 보강.
    if "os_param_changes" in inspector.get_table_names():
        _safe_create_index("ix_os_param_changes_to_snap", "os_param_changes", "(node, to_snapshot_id)")
        _safe_create_index("ix_os_param_changes_cluster_detected", "os_param_changes", "(cluster_id, detected_at DESC)")
    # node_nic_states: NIC 상태 — 수집 출처(agent|ssh). 테이블은 create_all, 1.103 이전 DB 는 컬럼 보강.
    if "node_nic_states" in inspector.get_table_names():
        _safe_add_column("node_nic_states", "source", "VARCHAR(16)")
    # node_param_agents: 노드 파라미터 에이전트 상태 — 테이블은 create_all, 워치독 조회 인덱스 보강.
    if "node_param_agents" in inspector.get_table_names():
        _safe_create_index("ix_node_param_agents_last_seen", "node_param_agents", "(last_seen_at)")
    # cilium_datapath_runs: 「지금 수집」 실행 — 에이전트 작업 수신(long-poll)이 진행 중 실행을 자주 찾는다.
    if "cilium_datapath_runs" in inspector.get_table_names():
        _safe_create_index("ix_cilium_datapath_runs_cluster_status", "cilium_datapath_runs", "(cluster_id, status, created_at)")
    # node_inspect_runs: 노드 인스펙터 실행 — 클러스터별 최근 실행·직전 실행(모드별) 조회.
    if "node_inspect_runs" in inspector.get_table_names():
        _safe_create_index("ix_node_inspect_runs_cluster_mode", "node_inspect_runs", "(cluster_id, mode, started_at)")
    if "inspector_runs" in inspector.get_table_names():
        _safe_create_index("ix_inspector_runs_cluster_started", "inspector_runs", "(cluster_id, started_at)")
    # K8S LLM OPS — 테이블은 create_all. 실행 이력·이슈 조회 인덱스와 위키 청크·페이지 벡터 인덱스.
    if "llm_ops_runs" in inspector.get_table_names():
        _safe_create_index("ix_llm_ops_runs_kind_cluster", "llm_ops_runs", "(kind, cluster_id, started_at DESC)")
    if "llm_ops_findings" in inspector.get_table_names():
        _safe_create_index("ix_llm_ops_findings_cluster_state", "llm_ops_findings", "(cluster_id, state, last_seen DESC)")
    if "agent_conversations" in inspector.get_table_names():
        _safe_add_column("agent_conversations", "summary", "TEXT")
        _safe_add_column("agent_conversations", "summary_upto", "INTEGER NOT NULL DEFAULT 0")
        # DEVOPS AI ASSISTANT — 대화의 프로젝트 소속
        _safe_add_column("agent_conversations", "project_id", "UUID")
        _safe_create_index("ix_agent_conversations_project_id", "agent_conversations", "(project_id)")
    if "agent_messages" in inspector.get_table_names():
        # DEVOPS AI ASSISTANT — 답 위의 조사 과정(읽기 도구 호출)
        _safe_add_column("agent_messages", "steps", "JSONB")
        # DEVOPS AI ASSISTANT — 답을 만든 기능 + 답 평가
        _safe_add_column("agent_messages", "skill_id", "UUID")
        _safe_create_index("ix_agent_messages_skill_id", "agent_messages", "(skill_id)")
        _safe_add_column("agent_messages", "feedback", "VARCHAR(8)")
        _safe_add_column("agent_messages", "feedback_reason", "VARCHAR(32)")
        _safe_add_column("agent_messages", "feedback_note", "TEXT")
        _safe_add_column("agent_messages", "feedback_at", "TIMESTAMP")
    if "assistant_skills" in inspector.get_table_names():
        _safe_add_column("assistant_skills", "use_count", "INTEGER NOT NULL DEFAULT 0")
    if "llm_wiki_documents" in inspector.get_table_names():
        # Confluence 소스 — 원본 버전·링크 (본문을 받기 전에 바뀐 페이지만 고른다)
        _safe_add_column("llm_wiki_documents", "source_rev", "VARCHAR(64)")
        _safe_add_column("llm_wiki_documents", "source_url", "VARCHAR(1000)")
    if "llm_wiki_chunks" in inspector.get_table_names():
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_llm_wiki_chunks_embedding_hnsw "
            "ON llm_wiki_chunks USING hnsw (embedding vector_cosine_ops)",
            label="llm_wiki_chunks embedding hnsw index",
        )
    if "llm_wiki_pages" in inspector.get_table_names():
        _safe_exec(
            "CREATE INDEX IF NOT EXISTS ix_llm_wiki_pages_embedding_hnsw "
            "ON llm_wiki_pages USING hnsw (embedding vector_cosine_ops)",
            label="llm_wiki_pages embedding hnsw index",
        )
    # 하이브리드 검색의 키워드 축(ILIKE '%단어%') — pg_trgm GIN 인덱스가 있으면 순차 스캔 대신 쓴다.
    # 확장이 없는 DB(권한·이미지)여도 검색은 그대로 동작한다(인덱스만 못 만든다). 새·작은 위키 테이블에만 만든다.
    if "llm_wiki_chunks" in inspector.get_table_names() or "llm_wiki_pages" in inspector.get_table_names():
        _safe_exec("CREATE EXTENSION IF NOT EXISTS pg_trgm", label="pg_trgm extension")
        if _extension_exists("pg_trgm"):
            if "llm_wiki_chunks" in inspector.get_table_names():
                _safe_exec("CREATE INDEX IF NOT EXISTS ix_llm_wiki_chunks_text_trgm "
                           "ON llm_wiki_chunks USING gin (text gin_trgm_ops)", label="llm_wiki_chunks text trgm index")
            if "llm_wiki_pages" in inspector.get_table_names():
                _safe_exec("CREATE INDEX IF NOT EXISTS ix_llm_wiki_pages_body_trgm "
                           "ON llm_wiki_pages USING gin (body_md gin_trgm_ops)", label="llm_wiki_pages body trgm index")
    # service_config_versions: 서비스 구성 설정 버전 — 테이블은 create_all, 화면 조회 인덱스 보강.
    if "service_config_versions" in inspector.get_table_names():
        _safe_create_index("ix_service_config_versions_lookup", "service_config_versions",
                           "(cluster_id, service, version_no DESC)")
        _safe_add_column("service_config_versions", "files", "JSONB")  # CONTAINERD certs.d 파일
        # 날짜 버전 이름(YYYYMMDD-HH:MM) — 기존 행은 created_at 을 적용 설정 version_tz(기본 Asia/Seoul)로 바꿔 채운다.
        # 같은 범위·같은 분이면 .2 .3 … (services/service_config/version_label.py 와 같은 규칙).
        _safe_add_column("service_config_versions", "version_label", "VARCHAR(32)")
        _safe_exec(
            "WITH tz AS (SELECT COALESCE((SELECT value->>'version_tz' FROM app_settings "
            "  WHERE key = 'service_config.settings'), 'Asia/Seoul') AS name), "
            "b AS (SELECT v.id, to_char((v.created_at AT TIME ZONE 'UTC') AT TIME ZONE (SELECT name FROM tz), "
            "  'YYYYMMDD-HH24:MI') AS base, v.cluster_id, v.service, v.group_id, v.version_no "
            "  FROM service_config_versions v WHERE v.version_label IS NULL), "
            "n AS (SELECT id, base, ROW_NUMBER() OVER (PARTITION BY cluster_id, service, group_id, base "
            "  ORDER BY version_no) AS rn FROM b) "
            "UPDATE service_config_versions v SET version_label = n.base || CASE WHEN n.rn > 1 THEN '.' || n.rn ELSE '' END "
            "FROM n WHERE v.id = n.id",
            label="service_config_versions.version_label backfill",
        )
    if "service_config_apply_runs" in inspector.get_table_names():
        _safe_create_index("ix_service_config_apply_runs_lookup", "service_config_apply_runs",
                           "(cluster_id, service, started_at DESC)")
        _safe_add_column("service_config_apply_runs", "version_label", "VARCHAR(32)")
        _safe_exec(
            "UPDATE service_config_apply_runs r SET version_label = v.version_label "
            "FROM service_config_versions v WHERE r.version_label IS NULL AND v.version_label IS NOT NULL "
            "AND v.cluster_id = r.cluster_id AND v.service = r.service "
            "AND v.group_id IS NOT DISTINCT FROM r.group_id AND v.version_no = r.version_no",
            label="service_config_apply_runs.version_label backfill",
        )
    if "service_config_items" in inspector.get_table_names():
        _safe_add_column("service_config_items", "min_value", "VARCHAR(64)")
        _safe_add_column("service_config_items", "max_value", "VARCHAR(64)")
        _safe_add_column("service_config_items", "versions", "JSONB")
    if "service_config_changes" in inspector.get_table_names():
        _safe_create_index("ix_service_config_changes_lookup", "service_config_changes",
                           "(cluster_id, service, detected_at DESC)")
    if "service_config_groups" in inspector.get_table_names():
        _safe_create_index("ix_service_config_groups_lookup", "service_config_groups", "(cluster_id, service, sort_order)")
    # common_service_*: 공통 서비스 — 테이블은 create_all, 스냅샷·변경·실행 조회 인덱스 보강.
    if "common_service_instances" in inspector.get_table_names():
        _safe_add_column("common_service_instances", "fail_count", "INTEGER NOT NULL DEFAULT 0")
        _safe_add_column("common_service_instances", "tenant_id", "UUID")
    if "common_service_snapshots" in inspector.get_table_names():
        _safe_create_index("ix_common_service_snapshots_lookup", "common_service_snapshots",
                           "(instance_id, component, collected_at DESC)")
    if "common_service_changes" in inspector.get_table_names():
        _safe_create_index("ix_common_service_changes_lookup", "common_service_changes", "(instance_id, detected_at DESC)")
    if "common_service_runs" in inspector.get_table_names():
        _safe_create_index("ix_common_service_runs_lookup", "common_service_runs", "(instance_id, started_at DESC)")

    # cluster_items: 현황 아이템 — 문자형/도메인상태 컬럼은 구버전 DB 호환을 위해 보강.
    if "cluster_items" in inspector.get_table_names():
        _safe_add_column("cluster_items", "current_text", "TEXT")
        _safe_add_column("cluster_items", "previous_text", "TEXT")
        _safe_add_column("cluster_items", "result_status", "VARCHAR(20)")
        _safe_create_index("ix_cluster_items_cluster", "cluster_items", "(cluster_id)")

    # k8s_events: kubewatch 웹훅 수신 이벤트 — 테이블은 create_all, 인덱스 보강.
    if "k8s_events" in inspector.get_table_names():
        _safe_create_index("ix_k8s_events_received_at", "k8s_events", "(received_at DESC)")
        _safe_create_index("ix_k8s_events_severity", "k8s_events", "(severity)")
        _safe_create_index("ix_k8s_events_cluster_received", "k8s_events", "(cluster_id, received_at DESC)")
        # AI 자동 분석 연결 (incident_analyses) — 구버전 DB 호환 보강.
        _safe_add_column("k8s_events", "analysis_id", "UUID")
        _safe_add_column("k8s_events", "analysis_status", "VARCHAR(16)")

    # alert_events: Alertmanager / 사내 alert-forwarder 수신 알람 — 테이블은 create_all, 인덱스 보강.
    if "alert_events" in inspector.get_table_names():
        _safe_create_index(
            "ix_alert_events_cluster_received", "alert_events", "(cluster_id, received_at DESC)")
        _safe_create_index("ix_alert_events_status_severity", "alert_events", "(status, severity)")
        _safe_create_index(
            "ix_alert_events_fingerprint_starts", "alert_events", "(fingerprint, starts_at DESC)")
        # AI 자동 분석 연결 (incident_analyses) — 구버전 DB 호환 보강.
        _safe_add_column("alert_events", "analysis_id", "UUID")
        _safe_add_column("alert_events", "analysis_status", "VARCHAR(16)")
    # incident_analyses: alert 트리거로 처음 생성됐던 테이블에 k8s_event 트리거 지원 추가.
    if "incident_analyses" in inspector.get_table_names():
        _safe_add_column("incident_analyses", "k8s_event_id", "UUID")
        _safe_add_column("incident_analyses", "degraded", "BOOLEAN")
        _safe_create_index("ix_incident_analyses_k8s_event", "incident_analyses", "(k8s_event_id)")

    # observability_*: 관측 모듈/지표 카탈로그 + push 모드 스냅샷.
    if "observability_metrics" in inspector.get_table_names():
        _safe_create_index(
            "ix_observability_metrics_module_sort", "observability_metrics", "(module_key, sort_order)")
    if "observability_snapshots" in inspector.get_table_names():
        _safe_create_index(
            "ix_obs_snapshots_lookup",
            "observability_snapshots",
            "(cluster_id, module_key, kind, collected_at DESC)",
        )

    # PEP/APP 서비스 카테고리(Runtime/Catalog/Workflow/JupyterLab 등) — service_categories 는
    # create_all 로 신규 생성, lake_service_types/lake_services 에 domain/category_id 보강.
    if "lake_service_types" in inspector.get_table_names():
        _safe_add_column("lake_service_types", "domain", "VARCHAR(10) NOT NULL DEFAULT 'pep'")
        _safe_add_column("lake_service_types", "category_id", "UUID")
        _safe_add_column("lake_service_types", "color", "VARCHAR(20)")
        _safe_create_index("ix_lake_types_domain_category", "lake_service_types", "(domain, category_id)")
        _safe_add_constraint(
            "lake_service_types", "lake_service_types_category_id_fkey",
            "FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE SET NULL",
            requires_tables=("service_categories",),
            label="lake_service_types.category_id FK",
        )
    if "lake_services" in inspector.get_table_names():
        _safe_add_column("lake_services", "domain", "VARCHAR(10) NOT NULL DEFAULT 'pep'")
        _safe_create_index("ix_lake_services_domain", "lake_services", "(domain)")

    # 로그성 테이블 리텐션 purge 쿼리(WHERE <ts> < cutoff)가 seq scan 없이 돌도록
    # 타임스탬프 컬럼에 인덱스 보강. daily_check_logs/check_logs/user_notifications 는
    # 지금까지 purge 대상이 아니었어서 인덱스가 없었다 — purge_logging_tables 추가와 짝.
    if "daily_check_logs" in inspector.get_table_names():
        _safe_create_index("ix_daily_check_logs_check_date", "daily_check_logs", "(check_date)")
    if "check_logs" in inspector.get_table_names():
        _safe_create_index("ix_check_logs_checked_at", "check_logs", "(checked_at)")
    if "user_notifications" in inspector.get_table_names():
        _safe_create_index("ix_user_notifications_created_at", "user_notifications", "(created_at)")
        # 업무 알람 상용화(P0~P3) — 받는 사람을 users.id 로 판정 + 읽은 시각·중복 방지 키·외부 발송 상태.
        _safe_add_column("user_notifications", "recipient_user_id", "VARCHAR(36)")
        _safe_add_column("user_notifications", "read_at", "TIMESTAMP")
        _safe_add_column("user_notifications", "dedupe_key", "VARCHAR(200)")
        _safe_add_column("user_notifications", "external_status", "VARCHAR(20)")
        _safe_add_column("user_notifications", "external_channels", "JSONB")
        _safe_add_column("user_notifications", "external_error", "TEXT")
        _safe_add_column("user_notifications", "external_sent_at", "TIMESTAMP")
        # 외부 발송 점유·보류 — 다음 시도 시각(중복 발송 방지 + 보류 건이 배치를 막지 않게).
        _safe_add_column("user_notifications", "external_next_at", "TIMESTAMP")
        _safe_create_index("ix_user_notifications_external_next_at", "user_notifications", "(external_next_at)")
        _safe_create_index("ix_user_notifications_recipient_user_id", "user_notifications", "(recipient_user_id)")
        _safe_create_index("ix_user_notifications_dedupe_key", "user_notifications", "(dedupe_key)")
        # (받는 사람, 중복 방지 키) 유일 — 겹친 실행이 남긴 중복은 가장 먼저 만든 행만 남기고 지운 뒤 건다.
        _safe_exec(
            "DELETE FROM user_notifications n USING user_notifications o "
            "WHERE n.dedupe_key IS NOT NULL AND n.recipient_user_id IS NOT NULL "
            "AND o.recipient_user_id = n.recipient_user_id AND o.dedupe_key = n.dedupe_key "
            "AND (o.created_at, o.id::text) < (n.created_at, n.id::text)",
            label="user_notifications dedupe duplicates cleanup",
        )
        _safe_exec(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_user_notifications_recipient_dedupe "
            "ON user_notifications (recipient_user_id, dedupe_key) "
            "WHERE dedupe_key IS NOT NULL AND recipient_user_id IS NOT NULL",
            label="index uq_user_notifications_recipient_dedupe",
        )
        _safe_create_index("ix_user_notifications_external_status", "user_notifications", "(external_status)")
        # 예전 행 채우기 — username·사번은 유일하므로 그대로, display_name 은 활성 사용자 중 한 명일 때만
        # (동명이인이면 비워 둔다 — 조회도 그런 이름은 매칭하지 않는다).
        _safe_exec(
            "UPDATE user_notifications n SET recipient_user_id = u.id FROM users u "
            "WHERE n.recipient_user_id IS NULL AND (n.recipient = u.username OR n.recipient = u.employee_id)",
            label="user_notifications.recipient_user_id backfill (username)",
        )
        _safe_exec(
            "UPDATE user_notifications n SET recipient_user_id = u.id FROM users u "
            "WHERE n.recipient_user_id IS NULL AND n.recipient = u.display_name "
            "AND (SELECT count(*) FROM users u2 WHERE u2.display_name = u.display_name) = 1",
            label="user_notifications.recipient_user_id backfill (unique display_name)",
        )
    if "work_items" in inspector.get_table_names():
        _safe_add_column("work_items", "watchers", "JSONB")
        # k8s 효율화 샘플/실행 로그 — purge(log_retention_service) 가 sampled_at/queued_at 로 스캔.
        _safe_create_index("ix_k8s_ns_samples_at", "k8s_ns_samples", "(sampled_at)")
        _safe_create_index("ix_k8s_wl_samples_at", "k8s_workload_samples", "(sampled_at)")
        _safe_create_index("ix_k8s_eff_runs_queued", "k8s_efficiency_runs", "(queued_at)")
    # 외부 서비스 스냅샷 — 정방향 검증(fwd_cache)·응답 확인(probe_results) 결과 컬럼(1.63 이후 추가).
    if "external_service_snapshots" in inspector.get_table_names():
        _safe_add_column("external_service_snapshots", "fwd_cache", "JSONB")
        _safe_add_column("external_service_snapshots", "probe_results", "JSONB")
        _safe_add_column("external_service_snapshots", "tls_results", "JSONB")
    # 시트 2·3단계 — 탭 속성(조건부 서식·유효성·메모·필터·숨김·인쇄 영역·차트)·이름 정의.
    if "sheet_tabs" in inspector.get_table_names():
        _safe_add_column("sheet_tabs", "extras", "JSONB NOT NULL DEFAULT '{}'::jsonb")
    if "sheet_docs" in inspector.get_table_names():
        _safe_add_column("sheet_docs", "names", "JSONB NOT NULL DEFAULT '[]'::jsonb")


def _sync_missing_model_columns() -> None:
    """모델에는 정의돼 있지만 실제 DB 테이블에는 없는 컬럼을 자동으로 보강하는 안전망.

    위 `_run_migrations()` 는 테이블별로 "새로 생긴 컬럼"을 사람이 직접 나열해 챙기는
    방식인데, 목록에서 하나라도 빠지면 배포 후에는 조용히 있다가 그 컬럼을 건드리는
    요청에서만 500(UndefinedColumn)으로 드러난다 (예: deep_check_results.status/.message —
    클러스터 삭제 시 ORM 이 연관 행을 select 하면서 발견됨). 매번 새 에러가 날 때마다
    한 컬럼씩 추가하는 대신, 부팅마다 `Base.metadata` 의 전체 테이블/컬럼을 실제 DB와
    비교해 빠진 컬럼을 자동으로 채운다.

    - 항상 nullable 로 추가한다 — 기존 행에 대한 안전한 backfill 값을 알 수 없으므로,
      모델이 `nullable=False` 라도 여기서는 NOT NULL 제약을 걸지 않는다. NOT NULL 이
      필요하면 위 `_run_migrations()` 에 backfill + `_safe_exec("... SET NOT NULL")` 을
      명시적으로 추가할 것 — 이 함수는 "부팅이 막히지 않게 하는" 안전망이지, 정합성
      보장(NOT NULL/기본값 등)을 대체하지 않는다.
    - 타입 컴파일에 실패하는 컬럼(커스텀 TypeDecorator 등)은 조용히 건너뛰고 경고만
      남긴다 — 그런 컬럼은 위 `_run_migrations()` 에 수동으로 추가해야 한다.
    """
    ins = inspect(engine)
    existing_tables = set(ins.get_table_names())
    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            continue  # 신규 테이블은 create_all 이 이미 전체 컬럼과 함께 생성했다.
        try:
            existing_cols = {c["name"] for c in ins.get_columns(table.name)}
        except Exception as e:  # noqa: BLE001
            _log.warning("migration: %s 컬럼 조회 실패(%s) — 자동 보강 스킵", table.name, e)
            continue
        for col in table.columns:
            if col.name in existing_cols:
                continue
            try:
                type_sql = col.type.compile(dialect=engine.dialect)
            except Exception as e:  # noqa: BLE001
                _log.warning(
                    "migration: %s.%s 자동 보강 실패 — 타입 컴파일 불가(%s), "
                    "_run_migrations() 에 수동 추가 필요", table.name, col.name, e,
                )
                continue
            _safe_add_column(table.name, col.name, type_sql)
            _log.warning(
                "migration: %s.%s 가 모델에는 있으나 DB에 없어 자동 보강함(nullable). "
                "NOT NULL/기본값/backfill 이 필요하면 _run_migrations() 에 명시적으로 추가할 것.",
                table.name, col.name,
            )


def _relax_not_null_drift() -> None:
    """모델 nullable ↔ DB NOT NULL 드리프트 자동 완화 (services/schema_health.py).

    `_sync_missing_model_columns()` 가 누락 '컬럼'을 채운다면 이쪽은 누락된 '제약 완화'를
    맡는다. 같은 종류의 사후 대응(에러 나면 한 컬럼씩 추가)을 반복하지 않기 위한 안전망이고,
    운영자는 Settings ▸ 스키마 점검 화면에서 현재 드리프트를 직접 확인·복구할 수 있다.
    """
    from app.services.schema_health import relax_not_null_drift

    relaxed = relax_not_null_drift()
    if relaxed:
        _log.info("migration: relaxed %d legacy NOT NULL constraint(s)", relaxed)


def _seed_observability_catalog():
    """관측 모듈/지표 카탈로그 seed — 실제 기본값은 services/observability/catalog_seed.py."""
    from app.services.observability.catalog_seed import seed_observability_catalog

    seed_observability_catalog()


def _seed_default_metric_cards():
    """Seed default PromQL metric cards if the table is empty."""
    from app.models.metric_card import MetricCard

    db = SessionLocal()
    try:
        if db.query(MetricCard).count() > 0:
            return  # already seeded

        defaults = [
            MetricCard(
                title="CrashLoopBackOff Pods",
                description="Number of pods stuck in CrashLoopBackOff",
                icon="🚨",
                promql='sum(kube_pod_container_status_waiting_reason{reason="CrashLoopBackOff"}) OR on() vector(0)',
                unit="count",
                display_type="value",
                category="alert",
                thresholds="warning:1,critical:3",
                sort_order=0,
            ),
            MetricCard(
                title="Failed Pods",
                description="Number of pods in Failed phase",
                icon="💀",
                promql='sum(kube_pod_status_phase{phase="Failed"}) OR on() vector(0)',
                unit="count",
                display_type="value",
                category="alert",
                thresholds="warning:1,critical:5",
                sort_order=1,
            ),
            MetricCard(
                title="Cluster CPU Usage",
                description="Overall cluster CPU utilization",
                icon="⚡",
                promql='100 - (avg(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100)',
                unit="%",
                display_type="gauge",
                category="resource",
                thresholds="warning:70,critical:90",
                sort_order=2,
            ),
            MetricCard(
                title="Cluster Memory Usage",
                description="Overall cluster memory utilization",
                icon="🧠",
                promql="100 * (1 - (sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes)))",
                unit="%",
                display_type="gauge",
                category="resource",
                thresholds="warning:75,critical:90",
                sort_order=3,
            ),
            MetricCard(
                title="PVC Disk Usage > 80%",
                description="Persistent volumes nearing capacity",
                icon="💾",
                promql="(kubelet_volume_stats_used_bytes / kubelet_volume_stats_capacity_bytes) * 100 > 80",
                unit="%",
                display_type="list",
                category="storage",
                thresholds="warning:80,critical:95",
                sort_order=4,
            ),
            MetricCard(
                title="Inbound Network Traffic",
                description="Cluster-wide inbound traffic rate",
                icon="🌐",
                promql="sum(rate(container_network_receive_bytes_total[5m]))",
                unit="bytes/s",
                display_type="value",
                category="network",
                sort_order=5,
            ),
        ]

        db.add_all(defaults)
        db.commit()
    finally:
        db.close()


def _seed_cluster_items():
    """모든 클러스터에 기본(builtin) 아이템(K8s 노드 수 등)을 보장한다.

    신규 클러스터는 생성 시점에 보장되지만, 구버전 데이터/누락 보정을 위해
    부팅 시에도 한 번 점검한다. (idempotent — 이미 있으면 skip)
    """
    from app.models import Cluster
    from app.services import cluster_item_service as cis

    db = SessionLocal()
    try:
        for cluster in db.query(Cluster).all():
            try:
                cis.ensure_builtin_items(db, cluster)
            except Exception:  # noqa: BLE001
                db.rollback()
    finally:
        db.close()


def _seed_default_trend_sources():
    """기본 트렌드 수집 소스 등록 (최초 1회)"""
    from app.models.trend import TrendSource

    db = SessionLocal()
    try:
        if db.query(TrendSource).count() > 0:
            return
        defaults = [
            TrendSource(name="Kubernetes", source_type="github_release", url="kubernetes/kubernetes", category="k8s"),
            TrendSource(name="Cilium",     source_type="github_release", url="cilium/cilium",         category="cilium"),
            TrendSource(name="Linux Kernel", source_type="github_release", url="torvalds/linux",      category="linux"),
            TrendSource(name="Kubernetes 블로그", source_type="rss", url="https://kubernetes.io/feed.xml",       category="k8s"),
            TrendSource(name="Cilium 블로그",     source_type="rss", url="https://cilium.io/blog/rss.xml",      category="cilium"),
            TrendSource(name="CNCF 블로그",       source_type="rss", url="https://www.cncf.io/blog/feed/",      category="cncf"),
            TrendSource(name="LWN.net",           source_type="rss", url="https://lwn.net/headlines/rss",       category="linux"),
            TrendSource(name="kernel.org",        source_type="rss", url="https://www.kernel.org/feeds/all.atom.xml", category="linux"),
        ]
        db.add_all(defaults)
        db.commit()
    finally:
        db.close()


_SAMPLE_PLAYBOOKS = [
    {
        "name": "NTP / Chrony 동기화 점검",
        "description": "각 노드의 시간 동기화 상태와 drift 를 점검 (chronyc tracking / timedatectl).",
        "playbook_path": "ntp_sync_check.yml",
        "extra_vars": {"max_drift_ms": 1000},
        "show_on_dashboard": True,
    },
    {
        "name": "디스크 사용률 점검",
        "description": "df -P 결과를 파싱해 임계 (warn 80%, crit 90%) 초과 파티션 검출.",
        "playbook_path": "disk_usage_check.yml",
        "extra_vars": {"warn_pct": 80, "crit_pct": 90},
        "show_on_dashboard": True,
    },
    {
        "name": "K8s 권장 sysctl 감사",
        "description": "net.bridge.bridge-nf-call-iptables, ip_forward, swappiness 등 권장값 위반 검출.",
        "playbook_path": "kernel_sysctl_audit.yml",
        "extra_vars": None,
        "show_on_dashboard": False,
    },
    {
        "name": "노드 부하 (load average) 점검",
        "description": "load5 / CPU코어 비율로 부하 경고 (warn 0.8, crit 1.5).",
        "playbook_path": "node_load_check.yml",
        "extra_vars": {"warn_ratio": 0.8, "crit_ratio": 1.5},
        "show_on_dashboard": True,
    },
    {
        "name": "K8s 인증서 만료 점검",
        "description": "/etc/kubernetes/pki/*.crt 들의 NotAfter 까지 남은 일수 (warn 60일 · crit 14일).",
        "playbook_path": "cert_expiry_check.yml",
        "extra_vars": {"warn_days": 60, "crit_days": 14},
        "show_on_dashboard": True,
    },
]


def _seed_default_playbooks():
    """샘플 playbook 시드.

    구조: ``ansible/playbooks/*.yml`` 본문을 DB(``ansible_playbook_files``) 에 적재한 뒤,
    각 클러스터에 대해 ``Playbook`` 행을 생성하고 ``playbook_file_id`` 로 연결한다.
    이렇게 하면 사용자가 운영 중 카드 본문을 수정·재배포할 때도 컨테이너 이미지를
    다시 만들 필요 없이 DB 만으로 관리된다.

    이미 같은 name 으로 등록된 playbook 이 있으면 skip — 사용자 변경을 보존.
    """
    from app.models.ansible_assets import AnsiblePlaybookFile
    from app.models.cluster import Cluster
    from app.models.playbook import Playbook

    # 1) 디스크의 .yml 본문을 읽어 ansible_playbook_files 에 upsert.
    base_dir = settings.ansible_playbook_dir.rstrip("/")
    file_id_by_sample: dict[str, "uuid.UUID"] = {}
    db = SessionLocal()
    try:
        for sp in _SAMPLE_PLAYBOOKS:
            disk_path = f"{base_dir}/{sp['playbook_path']}"
            if not os.path.exists(disk_path):
                # 파일이 없으면 스킵 — 컨테이너 빌드 컨텍스트에 ansible/ 가 빠진 경우.
                continue
            try:
                with open(disk_path, "r", encoding="utf-8") as f:
                    body = f.read()
            except OSError:
                continue

            existing = db.query(AnsiblePlaybookFile).filter(
                AnsiblePlaybookFile.name == sp["name"],
            ).first()
            if existing is None:
                row = AnsiblePlaybookFile(
                    name=sp["name"],
                    description=sp["description"],
                    content=body,
                )
                db.add(row)
                db.flush()
                file_id_by_sample[sp["name"]] = row.id
            else:
                # 기존 description 만 갱신 (content 는 사용자 편집 가능성 있어 보존).
                if existing.description != sp["description"]:
                    existing.description = sp["description"]
                file_id_by_sample[sp["name"]] = existing.id
        db.commit()

        # 2) 등록된 클러스터마다 Playbook 행을 생성, playbook_file_id 로 연결.
        clusters = db.query(Cluster).all()
        if not clusters:
            return  # 클러스터가 등록될 때까지 보류 (재기동 시 다시 시도됨)

        added = 0
        for cluster in clusters:
            existing_names = {
                row[0] for row in db.query(Playbook.name)
                .filter(Playbook.cluster_id == cluster.id).all()
            }
            for sp in _SAMPLE_PLAYBOOKS:
                if sp["name"] in existing_names:
                    continue
                pb = Playbook(
                    cluster_id=cluster.id,
                    name=sp["name"],
                    description=sp["description"],
                    # 신 모델: DB 본문을 가리키는 FK 사용. (구 playbook_path 는 더 이상 의존하지 않음)
                    playbook_file_id=file_id_by_sample.get(sp["name"]),
                    inventory_path=None,   # ← K8s 전체 노드를 동적 inventory 로 사용
                    extra_vars=sp.get("extra_vars"),
                    show_on_dashboard=sp.get("show_on_dashboard", False),
                )
                db.add(pb)
                added += 1
        if added:
            db.commit()
    finally:
        db.close()


def _seed_default_deep_check_definitions():
    """Seed default DeepCheckDefinition rows — registry 에 신규 check_type 이 추가되면
    같은 check_type 의 글로벌 정의가 없을 때만 자동 등록.

    사용자가 글로벌 정의를 삭제했다면 다음 부팅 시 다시 채워진다.
    클러스터별 정의 (cluster_id IS NOT NULL) 와 사용자 수정은 영향 없음.
    """
    from app.models.check_definitions import DeepCheckDefinition
    from app.services.registered_checks import REGISTRY

    db = SessionLocal()
    try:
        existing = {
            row[0]
            for row in db.query(DeepCheckDefinition.check_type)
            .filter(DeepCheckDefinition.cluster_id.is_(None))
            .all()
        }
        # 정렬 시작점: 기존 최대 sort_order 다음.
        max_sort = (
            db.query(DeepCheckDefinition.sort_order)
            .order_by(DeepCheckDefinition.sort_order.desc())
            .limit(1)
            .scalar()
        ) or 0
        sort_order = max_sort + 10 if existing else 0
        added = 0
        for ct, (_, spec) in REGISTRY.items():
            if ct in existing:
                continue
            # custom_* 같은 템플릿형 타입은 admin 이 인스턴스를 직접 만든다 — 자동 시드 제외.
            if not getattr(spec, "seed_default", True):
                continue
            db.add(DeepCheckDefinition(
                cluster_id=None,
                check_type=ct,
                name=spec.display_name,
                description=spec.description,
                enabled=getattr(spec, "default_enabled", True),
                schedule_cron=None,
                thresholds=dict(spec.default_thresholds),
                params=dict(spec.default_params),
                sort_order=sort_order,
            ))
            sort_order += 10
            added += 1
        if added:
            db.commit()
    finally:
        db.close()


def _seed_default_isilon_commands():
    """Isilon NFS 수집용 기본(builtin) 명령을 글로벌 기본(server_id IS NULL)으로 시드.

    isilon_service.BUILTIN_COMMANDS 를 key 기준 idempotent 로 등록한다(같은 글로벌 key 가
    없을 때만). 운영자가 편집/비활성/추가할 수 있고, 삭제한 builtin 은 다음 부팅 시 복구된다.
    시드 전 validate_isi_command 로 읽기전용·무부하 정책을 재확인한다(부하 보호).
    """
    from app.models.isilon_server import IsilonCommand
    from app.services.isilon_service import BUILTIN_COMMANDS, validate_isi_command

    db = SessionLocal()
    try:
        existing = {
            row[0]
            for row in db.query(IsilonCommand.key)
            .filter(IsilonCommand.server_id.is_(None))
            .all()
        }
        added = 0
        for spec in BUILTIN_COMMANDS:
            if spec["key"] in existing:
                continue
            try:
                validate_isi_command(spec["command"])
            except Exception as e:  # noqa: BLE001 — 잘못된 builtin 은 스킵(로그만).
                _startup_log.warning("isilon builtin '%s' skipped (invalid): %s", spec["key"], e)
                continue
            db.add(IsilonCommand(
                server_id=None,
                key=spec["key"],
                label=spec["label"],
                section=spec["section"],
                command=spec["command"],
                parse_mode=spec.get("parse_mode", "text"),
                timeout_seconds=spec.get("timeout_seconds", 15),
                enabled=spec.get("enabled", True),
                show_on_overview=spec.get("show_on_overview", True),
                sort_order=spec.get("sort_order", 100),
                is_builtin=True,
            ))
            added += 1
        if added:
            db.commit()
    finally:
        db.close()


def _seed_default_metric_checklist_items():
    """리소스 수 추세 체크리스트 기본 항목(글로벌) 시드 — item_key 매칭 idempotent.

    운영자가 글로벌 항목을 삭제하면 다음 부팅 시 복구. 클러스터별 정의는 영향 없음.
    """
    from app.models.resource_count import MetricChecklistItem
    from app.services.resource_count_service import DEFAULT_ITEMS

    db = SessionLocal()
    try:
        existing = {
            row[0]
            for row in db.query(MetricChecklistItem.item_key)
            .filter(MetricChecklistItem.cluster_id.is_(None))
            .all()
        }
        added = 0
        for i, (key, label, kind) in enumerate(DEFAULT_ITEMS):
            if key in existing:
                continue
            db.add(MetricChecklistItem(
                cluster_id=None, item_key=key, label=label, resource_kind=kind,
                enabled=True, sort_order=i * 10, params={},
            ))
            added += 1
        if added:
            db.commit()
    finally:
        db.close()


def _seed_node_param_watch_rules():
    """노드 OS 파라미터 감시 기본 공통 규칙 — 규칙 테이블이 비어 있을 때만(지운 규칙은 되살리지 않는다)."""
    from app.services.node_param_watch.service import seed_default_rules

    db = SessionLocal()
    try:
        seed_default_rules(db)
    finally:
        db.close()


def _seed_node_inspector_checks():
    """노드 인스펙터 기본 검사 정의 — 없는 check_id 만(운영자가 고치거나 지운 검사는 건드리지 않는다)."""
    from app.services.node_inspector.seed import seed_default_checks

    db = SessionLocal()
    try:
        seed_default_checks(db)
    finally:
        db.close()


def _seed_inspector_items():
    """K8S 인스펙터 기본 그룹(DAY0~3)·점검 항목 — 없는 key 만(관리자가 고치거나 지운 항목은 건드리지 않는다)."""
    from app.services.inspector.catalog import seed_defaults

    db = SessionLocal()
    try:
        seed_defaults(db)
    finally:
        db.close()


def _seed_assistant_skills():
    """DEVOPS AI ASSISTANT 기능 센터 기본 기능 — 없는 slug 만(운영자가 고치거나 지운 기능은 건드리지 않는다)."""
    from app.services.assistant.skills import seed_default_skills

    db = SessionLocal()
    try:
        seed_default_skills(db)
    finally:
        db.close()


def _seed_alarm_catalog():
    """알람 등록 요청 화면의 서비스별 알람 카탈로그 — 비어 있을 때만(지운 항목은 되살리지 않는다)."""
    from app.services.alarm_requests import seed_catalog

    db = SessionLocal()
    try:
        seed_catalog(db)
    finally:
        db.close()


def _seed_service_config_catalog():
    """서비스 구성 설정 목록·의존 규칙 — 없는 것만 추가(운영자 수정 보존)."""
    from app.services.service_config.catalog_seed import seed_catalog, seed_rules

    db = SessionLocal()
    try:
        seed_catalog(db)
        seed_rules(db)
    finally:
        db.close()


def _seed_default_lake_service_types():
    """LAKE 8 builtin service_type 을 DB 에 자동 등록.

    service_type slug 매칭 idempotent — 이미 있으면 skip (label/category 등은
    운영자가 수정했을 수 있어 보존). 운영자가 builtin row 를 삭제한 경우 부팅 시
    자동 복구.

    PDCA: lake-service-type-management
    """
    from app.models import LakeServiceType
    from app.services.lake_checkers import SERVICE_TYPE_CATALOG

    db = SessionLocal()
    try:
        existing_slugs = {
            row[0] for row in db.query(LakeServiceType.service_type).all()
        }
        added = 0
        for idx, (slug, meta) in enumerate(SERVICE_TYPE_CATALOG.items()):
            if slug in existing_slugs:
                continue
            db.add(LakeServiceType(
                service_type=slug,
                label=meta["label"],
                category=meta["category"],
                default_path=meta["default_path"],
                description=meta.get("description"),
                icon=None,            # frontend ICON_MAP fallback 사용
                is_builtin=True,
                enabled=True,
                sort_order=(idx + 1) * 10,  # 10, 20, ...
            ))
            added += 1
        if added:
            db.commit()
            _log.info("seeded %d builtin lake service types", added)
    finally:
        db.close()


# domain='app' builtin 카테고리 4개(K8s 내부에 배포되는 사용자/데이터 서비스) — key -> (label, icon, sort_order)
# icon 은 frontend CLUSTER_ICON_OPTIONS 화이트리스트(resolveClusterIcon 공용 리졸버)의
# lucide 컴포넌트 이름이어야 렌더된다 — 화이트리스트에 없는 이름은 텍스트로 취급됨에 주의.
# (2026-07 재편: 기존에 domain='pep' 로 잘못 시드되던 LAKE 데이터 플랫폼 카탈로그를 domain='app' 으로
#  이전 — Airflow/Spark/Trino/StarRocks 등은 DevOps 관리 인프라가 아니라 K8s 위에서 사용자가 쓰는
#  애플리케이션 서비스이기 때문. "JupyterLab" 단독 카테고리는 폐지하고 Workbench 로 흡수.)
_APP_BUILTIN_CATEGORIES: dict[str, tuple[str, str, int]] = {
    "runtime":   ("Runtime",   "Cpu",          10),
    "catalog":   ("Catalog",   "Database",     20),
    "workbench": ("Workbench", "FlaskConical", 30),
    "airready":  ("AI Ready",  "Sparkles",     40),
}

# 기존 8 builtin LakeServiceType slug -> APP 카테고리 key (Trino 는 기존 위치인 runtime 유지).
_APP_TYPE_CATEGORY_KEY: dict[str, str] = {
    "spark": "runtime", "starrocks": "runtime", "trino": "runtime", "iceberg": "runtime",
    "polaris": "catalog",
    "airflow": "workbench", "superset": "workbench", "jupyterlab": "workbench",
}

# domain='app' 신규 custom 타입 — 기존 8종에 없던 카탈로그 항목 추가분.
_APP_NEW_TYPES: list[dict] = [
    {"service_type": "catalog-datahub", "label": "DataHub", "category_key": "catalog",
     "icon": "Database", "description": "메타데이터 카탈로그 / 데이터 디스커버리"},
]

# domain='pep' — DevOps 엔지니어가 직접 운영하는 플랫폼 인프라 서비스. APP 서비스와 달리 하위
# 모듈로 묶지 않고 평면 목록(미분류, category_id=None)으로 관리한다. is_builtin=False(custom) —
# 아직 전용 헬스체커가 없어 GenericHealthzChecker(HTTP GET default_path) 로 동작하며, 운영자가
# 자유롭게 수정/삭제할 수 있다.
_PEP_NEW_TYPES: list[dict] = [
    {"service_type": "k8s",        "label": "Kubernetes", "icon": "Server",     "description": "컨트롤 플레인 / 워크로드 / 노드"},
    {"service_type": "cilium",     "label": "Cilium",     "icon": "Network",    "description": "CNI / eBPF / 네트워크 정책"},
    {"service_type": "linux",      "label": "Linux",      "icon": "Cog",        "description": "OS / 커널 파라미터 / 시스템 리소스"},
    {"service_type": "keycloak",   "label": "Keycloak",   "icon": "ShieldCheck","description": "인증 / SSO / Realm 관리"},
    {"service_type": "nexus",      "label": "Nexus",      "icon": "Boxes",      "description": "아티팩트 / 레지스트리"},
    {"service_type": "cicd",       "label": "CI/CD",      "icon": "Workflow",   "description": "빌드 / 배포 파이프라인"},
    {"service_type": "prometheus", "label": "Prometheus", "icon": "Activity",   "description": "메트릭 수집 / 알람"},
    {"service_type": "grafana",    "label": "Grafana",    "icon": "Layers",     "description": "대시보드 / 시각화"},
    {"service_type": "aistor",     "label": "AIStor",     "icon": "HardDrive",  "description": "AI 워크로드용 오브젝트 스토리지"},
    {"service_type": "network",    "label": "Network",    "icon": "Waypoints",  "description": "L2/L3 스위치 / 라우팅 / 방화벽"},
]

# 폐지 대상 — 과거 domain='pep' 로 잘못 시드됐던 builtin 카테고리 4개(Runtime/Catalog/Workflow/
# JupyterLab). 마이그레이션이 8종 타입을 domain='app' 신규 카테고리로 재배정한 뒤 삭제한다.
_LEGACY_PEP_CATEGORY_KEYS = ("runtime", "catalog", "workflow", "jupyterlab")


def _seed_dc_inventory_defaults():
    """DC 인벤토리 기본 VRF(PUBLIC·PRIVATE) — 테이블이 비어 있을 때만 넣는다(이후 화면에서 편집)."""
    from app.models.dc_inventory import DcVrf
    db = SessionLocal()
    try:
        if db.query(DcVrf).count() == 0:
            db.add_all([DcVrf(name="PUBLIC"), DcVrf(name="PRIVATE")])
            db.commit()
            _log.info("seeded 2 default dc vrfs")
    finally:
        db.close()


def _seed_default_service_categories():
    """APP 서비스(domain='app') builtin 카테고리 4개(Runtime/Catalog/Workbench/AI Ready) 시드 +
    기존 8 builtin LakeServiceType 을 domain='app' 으로 재배정 + 과거 domain='pep' 오분류
    카테고리 4개 정리 + PEP/APP custom 타입(신규 11종) 추가.

    - 카테고리 시드: 이미 있는 (domain='app', key) 는 skip.
    - 8종 재배정: `domain == 'pep'` 인 동안만(=아직 마이그레이션 전) 1회성으로 domain/category_id
      갱신 — 재시작마다 강제 되돌리던 과거 로직을 대체. 이미 'app' 으로 넘어간 뒤에는 손대지 않아
      운영자의 이후 재분류를 보존한다.
    - 신규 타입(PEP 10종 + APP 1종): service_type slug 중복이면 skip.
    - 레거시 카테고리 정리: 8종이 전부 재배정된 뒤(참조 0건)에만 안전하게 삭제.
    """
    from app.models import ServiceCategory, LakeServiceType

    db = SessionLocal()
    try:
        existing = {
            row[0]: row[1] for row in
            db.query(ServiceCategory.key, ServiceCategory.id).filter(ServiceCategory.domain == "app").all()
        }
        added = 0
        for key, (label, icon, sort_order) in _APP_BUILTIN_CATEGORIES.items():
            if key in existing:
                continue
            row = ServiceCategory(
                domain="app", key=key, label=label, icon=icon,
                is_builtin=True, enabled=True, sort_order=sort_order,
            )
            db.add(row)
            db.flush()
            existing[key] = row.id
            added += 1
        if added:
            db.commit()
            _log.info("seeded %d builtin app service categories", added)

        # 기존 8 builtin type 재배정 — domain 이 아직 'pep' 인 것만(1회성, 자동 종료).
        migrated = 0
        for slug, cat_key in _APP_TYPE_CATEGORY_KEY.items():
            cat_id = existing.get(cat_key)
            if cat_id is None:
                continue
            type_row = db.query(LakeServiceType).filter(
                LakeServiceType.service_type == slug, LakeServiceType.domain == "pep",
            ).first()
            if type_row is None:
                continue
            type_row.category_id = cat_id
            type_row.domain = "app"
            migrated += 1
        if migrated:
            db.commit()
            _log.info("migrated %d builtin lake service types pep→app domain", migrated)

        # 신규 custom 타입(PEP 10종 + APP 1종) — slug 중복이면 skip.
        existing_slugs = {row[0] for row in db.query(LakeServiceType.service_type).all()}
        new_types = 0
        for meta in _APP_NEW_TYPES:
            if meta["service_type"] in existing_slugs:
                continue
            db.add(LakeServiceType(
                service_type=meta["service_type"], label=meta["label"], category="catalog",
                default_path="/health", description=meta.get("description"), icon=meta.get("icon"),
                is_builtin=False, enabled=True, sort_order=100,
                domain="app", category_id=existing.get(meta["category_key"]),
            ))
            existing_slugs.add(meta["service_type"])
            new_types += 1
        for idx, meta in enumerate(_PEP_NEW_TYPES):
            if meta["service_type"] in existing_slugs:
                continue
            db.add(LakeServiceType(
                service_type=meta["service_type"], label=meta["label"],
                default_path="/health", description=meta.get("description"), icon=meta.get("icon"),
                is_builtin=False, enabled=True, sort_order=(idx + 1) * 10,
                domain="pep", category_id=None,
            ))
            existing_slugs.add(meta["service_type"])
            new_types += 1
        if new_types:
            db.commit()
            _log.info("seeded %d new pep/app service types", new_types)

        # 레거시 domain='pep' 카테고리 4개 정리 — 참조하는 타입이 남아있으면(마이그레이션 실패 등)
        # 안전하게 건너뛴다(FK ondelete=SET NULL 이라 삭제해도 에러는 안 나지만, 남은 참조가 있다는
        # 건 위 재배정이 아직 안 끝났다는 신호이므로 다음 부팅에서 재시도).
        legacy_rows = db.query(ServiceCategory).filter(
            ServiceCategory.domain == "pep", ServiceCategory.key.in_(_LEGACY_PEP_CATEGORY_KEYS),
        ).all()
        removed = 0
        for row in legacy_rows:
            still_referenced = db.query(LakeServiceType.id).filter(
                LakeServiceType.category_id == row.id,
            ).first()
            if still_referenced is not None:
                continue
            db.delete(row)
            removed += 1
        if removed:
            db.commit()
            _log.info("removed %d legacy pep-domain service categories", removed)
    finally:
        db.close()


# 폐지 대상 — 구 "서비스 카탈로그"(Settings → 관리 서비스 → 서비스 카탈로그 서브탭,
# ui_settings.serviceCatalog 에 저장되던 /services 지식 카탈로그·업무 태그용 아이콘/색상 정의).
# PEP 서비스(LakeServiceType domain='pep') 로 흡수 통합하며 아이콘은 PEP 쪽 값을 우선한다 —
# color 배지만 PEP 에 없던 필드라 카탈로그 값으로 보강한다.
_PEP_CATALOG_COLOR_MERGE: dict[str, str] = {
    "k8s": "sky", "keycloak": "amber", "nexus": "blue",
    "prometheus": "red", "grafana": "orange", "cilium": "cyan",
}

# 카탈로그에만 있고 PEP 서비스 타입에는 없던 서비스 — custom 타입으로 새로 추가해 보존.
_PEP_CATALOG_ONLY_TYPES: list[dict] = [
    {"service_type": "jenkins", "label": "Jenkins", "icon": "Wrench", "color": "orange",
     "description": "CI / 파이프라인"},
    {"service_type": "argocd", "label": "ArgoCD", "icon": "GitBranch", "color": "purple",
     "description": "GitOps / Application 동기화"},
    {"service_type": "etcd", "label": "etcd", "icon": "Database", "color": "emerald",
     "description": "K8s 백업 / consensus"},
    {"service_type": "hubble", "label": "Hubble", "icon": "Eye", "color": "sky",
     "description": "Cilium observability"},
    {"service_type": "ingress", "label": "Ingress", "icon": "ArrowRightLeft", "color": "pink",
     "description": "NGINX / 트래픽 진입"},
    {"service_type": "storage", "label": "Storage", "icon": "Container", "color": "violet",
     "description": "PV / StorageClass / 스토리지 백엔드"},
]


def _merge_service_catalog_into_pep_types():
    """구 "서비스 카탈로그" 데이터를 PEP 서비스(LakeServiceType domain='pep') 로 1회성 흡수.

    - 이름이 겹치는 서비스(k8s/keycloak/nexus/prometheus/grafana/cilium): 아이콘은 이미 PEP
      쪽에 세팅돼 있으므로 건드리지 않고, color 배지만 비어있으면 카탈로그 값으로 채운다.
    - 카탈로그에만 있던 서비스(jenkins/argocd/etcd/hubble/ingress/storage): PEP 서비스에
      custom 타입(category_id=None, 미분류)으로 새로 추가.
    idempotent — 이미 색이 채워졌거나 slug 가 존재하면 skip.
    """
    from app.models import LakeServiceType

    db = SessionLocal()
    try:
        rows = db.query(LakeServiceType).filter(
            LakeServiceType.domain == "pep",
            LakeServiceType.service_type.in_(_PEP_CATALOG_COLOR_MERGE.keys()),
        ).all()
        updated = 0
        for row in rows:
            if row.color:
                continue
            row.color = _PEP_CATALOG_COLOR_MERGE[row.service_type]
            updated += 1
        if updated:
            db.commit()
            _log.info("merged %d legacy service-catalog colors into pep service types", updated)

        existing_slugs = {row[0] for row in db.query(LakeServiceType.service_type).all()}
        max_sort = db.query(func.max(LakeServiceType.sort_order)).filter(
            LakeServiceType.domain == "pep",
        ).scalar() or 0
        added = 0
        for idx, meta in enumerate(_PEP_CATALOG_ONLY_TYPES):
            if meta["service_type"] in existing_slugs:
                continue
            db.add(LakeServiceType(
                service_type=meta["service_type"], label=meta["label"],
                default_path="/health", description=meta.get("description"),
                icon=meta.get("icon"), color=meta.get("color"),
                is_builtin=False, enabled=True,
                sort_order=max_sort + (idx + 1) * 10,
                domain="pep", category_id=None,
            ))
            existing_slugs.add(meta["service_type"])
            added += 1
        if added:
            db.commit()
            _log.info("migrated %d legacy service-catalog-only types into pep service types", added)
    finally:
        db.close()


def _migrate_assignee_roster_to_users():
    """구 담당자 명부(``app_settings.assignees`` JSON) 를 ``users`` 테이블로 1회 흡수.

    담당자 명부와 로그인 계정이 분리된 두 저장소였던 문제(명부를 고쳐도 이미 만들어진
    계정에 반영 안 되고, 계정 쪽 역할 변경은 명부에 안 보이던) 를 해소한다 — 지금은
    ``users`` 테이블 자체가 명부다. 처리 후 JSON 키를 지우므로 다음 부팅부터는 바로
    no-op(멱등) — 이 함수는 과거 데이터를 흡수하는 1회성 다리 역할만 한다.
    """
    from app.models.app_setting import AppSetting
    from app.services.assignee_accounts import migrate_legacy_roster_into_users

    db = SessionLocal()
    try:
        setting = db.query(AppSetting).filter(AppSetting.key == "assignees").first()
        if setting is None:
            return
        if isinstance(setting.value, list) and setting.value:
            result = migrate_legacy_roster_into_users(db, setting.value)
            _log.info(
                "migrated %d legacy assignee roster row(s) into users (%d errors)",
                len(result["migrated"]), len(result["errors"]),
            )
        db.delete(setting)
        db.commit()
    finally:
        db.close()


def _migrate_home_prefs_layout():
    """사이드바/상단바 설치 목록(`home_prefs.installed_apps`)의 **행 단위 버전** 이관.

    예전엔 1단계(그룹 단위 백필) → 2단계(leaf 치환 + 업무 도메인 grandfather) → 3단계(상단바
    `/tasks-mgmt` 하나로 정리) 세 함수가 `app_settings` 의 전역 sentinel 로 "1회만" 실행됐다.
    sentinel 이 데이터(`user_settings`)와 떨어져 있어, sentinel 만 사라지면(운영 DB 를 가리킨
    채 돈 pytest 의 cleanup, 구 백업 replace 복원, app_settings 수동 정리 등) 다음 배포 부팅에서
    세 단계가 처음부터 다시 돌아 ① 개인화한 적 없는 계정엔 앱 42개가 전부 설치되고 ② 개인화한
    계정은 직접 고른 상단바 항목이 지워졌다("배포하면 사이드바 셋업이 다 추가되는" 버그).

    지금은 상태 없는(stateless) 행 단위 이관이다 — 몇 번을 다시 돌아도 결과가 같다:
    - 버전 표식(`layout_version`)이 **행 자체**에 있어 데이터와 함께 백업·복원된다.
    - `layout_version` 이 이미 최신인 행은 건드리지 않는다.
    - 버전이 없는 행은 **모양으로만** 판정한다. legacy 모양(`installed_apps` 키 없음 = 1단계
      이전, 옛 그룹 id 포함 = 2단계 이전)일 때만 변환하고, 이미 leaf 모양이면 목록은 그대로 두고
      버전만 찍는다 — 사용자가 고른 항목을 빼는(3단계식 뺄셈) 일은 절대 없다.
    - home_prefs 행이 없는 계정은 만들지 않는다 — API 기본값(`/tasks-mgmt` 하나)을 그대로 쓴다.
      그래서 부트스트랩 admin 과의 실행 순서 제약도 없다.
    """
    from app.models.user_setting import UserSetting
    from app.schemas.home_prefs import HOME_PREFS_LAYOUT_VERSION

    # 1단계 이전(사이드바가 전부 보이던 시절) 계정의 옛 그룹 id → leaf 스냅샷. 옛 id 로 저장된
    # 값을 치환하는 용도라 이후 GROUPS 재편을 따라 바꾸지 않는다 — 키는 옛 id 그대로가 맞다.
    LEGACY_GROUP_LEAF_PATHS = {
        "cluster": ["/cluster-overview", "/k8s-manage", "/k8s-allocation", "/k9s", "/cluster-trends",
                    "/node-labels", "/node-images", "/k8s-rbac", "/clusters", "/ops-checks",
                    "/observability", "/alerts", "/k8s-events", "/incident-analysis",
                    "/daily-check/review", "/daily-check/settings", "/pod-bottleneck", "/versions",
                    "/bulk-exec", "/node-ssh", "/etcdctl", "/cluster-manage", "/k8s-logs"],
        "server": ["/node-specs", "/kernel-params", "/infra-topology"],
        "network": ["/cilium-trace", "/service-topology", "/service-architecture", "/architecture",
                    "/packet-flow", "/cidr", "/links"],
        "storage": ["/mc", "/isilon-nfs"],
        "services": ["/lake-services"],
        "devops": ["/playbooks", "/commands", "/scripts"],
        "system": ["/settings"],
    }
    # 1단계가 installed_apps 키가 없던 계정에 주던 기본 목록(당시 사이드바 전체 = 이전과 동일).
    LEGACY_FULL_SIDEBAR = ["cluster", "server", "network", "storage", "services", "devops", "system", "back"]
    TOPBAR_DEFAULT = "/tasks-mgmt"

    db = SessionLocal()
    try:
        upgraded = stamped = 0
        changes: list[tuple[str, list, list]] = []  # (user_id, before, after) — 감사 기록용
        for row in db.query(UserSetting).filter(UserSetting.key == "home_prefs").all():
            value = row.value if isinstance(row.value, dict) else {}
            version = value.get("layout_version")
            if isinstance(version, int) and version >= HOME_PREFS_LAYOUT_VERSION:
                continue

            current = value.get("installed_apps")
            if not isinstance(current, list):
                current = list(LEGACY_FULL_SIDEBAR)
            current = [a for a in current if isinstance(a, str)]

            if any(a in LEGACY_GROUP_LEAF_PATHS for a in current):
                expanded: list[str] = []
                for app_id in current:
                    for leaf in LEGACY_GROUP_LEAF_PATHS.get(app_id, [app_id]):
                        if leaf not in expanded:
                            expanded.append(leaf)
                # 2단계(업무 도메인 grandfather) + 3단계(상단바는 /tasks-mgmt 만)의 순효과.
                if TOPBAR_DEFAULT not in expanded:
                    expanded.append(TOPBAR_DEFAULT)
                row.value = {**value, "installed_apps": expanded, "layout_version": HOME_PREFS_LAYOUT_VERSION}
                changes.append((row.user_id, list(value.get("installed_apps") or []), expanded))
                upgraded += 1
            else:
                row.value = {**value, "installed_apps": current, "layout_version": HOME_PREFS_LAYOUT_VERSION}
                stamped += 1
        db.commit()
        if upgraded or stamped:
            _log.info(
                "home_prefs layout v%d: upgraded %d legacy row(s), stamped %d current row(s) unchanged",
                HOME_PREFS_LAYOUT_VERSION, upgraded, stamped,
            )
        # 목록을 실제로 바꾼 행만 감사 로그에 남긴다 — "왜 내 메뉴가 바뀌었나" 문의의 근거.
        # 버전만 찍은 행은 사용자에게 보이는 변화가 없어 기록하지 않는다.
        from app.services import audit_logger

        for user_id, before, after in changes:
            audit_logger.record(
                db,
                action="home_prefs.layout_migrate",
                actor_username="system",
                target_type="user",
                target_id=user_id,
                details={
                    "layout_version": HOME_PREFS_LAYOUT_VERSION,
                    "before": before,
                    "added": [a for a in after if a not in before],
                    "removed": [a for a in before if a not in after],
                },
            )
    finally:
        db.close()


def _seed_check_matrix_items():
    """점검 매트릭스 기본 행 시드 — 테이블이 비어있을 때만(사용자 삭제/추가는 보존)."""
    from app.services import check_matrix_service as cms

    db = SessionLocal()
    try:
        added = cms.seed_default_items(db)
        if added:
            _log.info("seeded %d check matrix items", added)
        # 단위/영역/기본색 도입 이전에 시드된 설치본 보강 — 빈 값만 채운다(idempotent).
        filled = cms.backfill_item_metadata(db)
        if filled:
            _log.info("backfilled metadata for %d check matrix items", filled)
    finally:
        db.close()


def _seed_check_matrix_schedules():
    """시드된 deep_check 행 중 REGISTRY.default_enabled 인 것만 클러스터별 기본 cron 부여."""
    from app.services import check_matrix_service as cms

    db = SessionLocal()
    try:
        added = cms.seed_default_schedules(db)
        if added:
            _log.info("seeded %d check matrix schedules", added)
    finally:
        db.close()


def _seed_initial_admin():
    """Create the bootstrap admin if no users exist yet. Idempotent."""
    db = SessionLocal()
    try:
        if db.query(User).count() > 0:
            return
        admin = User(
            username=settings.initial_admin_username,
            hashed_password=hash_password(settings.initial_admin_password),
            role="admin",
            display_name="Administrator",
            # 설정 파일의 초기 비밀번호 — 첫 로그인 "내 정보 등록" 팝업에서 바꾸게 한다.
            must_change_password=True,
        )
        db.add(admin)
        db.commit()
    finally:
        db.close()


_INSECURE_SECRET_KEYS = {
    "your-secret-key-change-in-production",
    "your-super-secret-key-change-this-in-production",
    "change_me_in_production",
    "changeme",
    "secret",
    "",
}


def _assert_secret_key_is_safe():
    """DEBUG=false(운영성 배포)인데 SECRET_KEY 가 기본/placeholder 값이면 기동을 거부한다.

    SECRET_KEY 는 JWT 서명키이자 secret_box(Jira/Isilon 자격증명 암호화) 파생키의
    원천이므로, 기본값 그대로 배포되면 토큰 위조 + 저장된 모든 비밀 복호화로
    직결된다. 조용히 경고만 남기고 계속 뜨는 대신 명시적으로 기동을 막는다.
    """
    if settings.debug:
        return
    key = settings.secret_key or ""
    if key.strip().lower() in _INSECURE_SECRET_KEYS or len(key) < 32:
        raise RuntimeError(
            "SECRET_KEY 가 기본값이거나 32자 미만입니다. 운영 배포(DEBUG=false)에서는 "
            "무작위로 생성된 32자 이상의 SECRET_KEY 를 반드시 설정해야 합니다 "
            "(예: python -c \"import secrets; print(secrets.token_urlsafe(32))\"). "
            "기동을 중단합니다."
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: DB 테이블 생성 + 마이그레이션 + seed.
    # 각 단계는 개별 try/except 로 격리해 한 군데 실패가 backend 전체를 막아
    # CrashLoopBackOff 가 되는 일을 방지한다. 실패는 로그로 남기되 부팅은 계속.
    # 단, SECRET_KEY 안전성 검사는 예외 — 운영 배포에서 기본 키로 뜨는 것 자체가
    # 보안 사고이므로 여기서만 fail-fast 로 부팅을 막는다.
    _assert_secret_key_is_safe()
    _startup_log = logging.getLogger("k8s_monitor.startup")

    # sync 라우트(89%) 가 공유하는 anyio 스레드풀을 기본값(40)보다 넉넉하게 —
    # §config.py sync_threadpool_size 주석 참고.
    current_default_thread_limiter().total_tokens = settings.sync_threadpool_size

    # 실행 명령 추적(관리자 "로그 보기") — subprocess 감사 훅 + run_in_executor(None) 가 contextvars 를 넘기게.
    command_trace.install()
    try:
        asyncio.get_running_loop().set_default_executor(
            command_trace.ContextThreadPoolExecutor(thread_name_prefix="pep-exec"),
        )
    except Exception:  # noqa: BLE001
        _startup_log.warning("command_trace: default executor 교체 실패 — 스레드 안 명령은 실행 로그에 안 남을 수 있음")

    boot_state.begin()
    boot_state.pending_ddl_provider = lambda: list(_pending_ddl)
    _t = _time_mod.monotonic()
    try:
        _ensure_pgvector_extension()
        boot_state.record_step("pgvector", _t)
    except Exception as e:  # noqa: BLE001
        boot_state.record_step("pgvector", _t, e)
        _startup_log.exception("pgvector extension step failed — continuing: %s", e)

    # 멀티 replica(backend HPA, celery worker/beat 이미지 공용) 가 동시에 부팅하며
    # 각자 create_all + _run_migrations + seed_* 를 실행한다. 전부 IF NOT EXISTS
    # 기반이라 대부분 멱등이지만, 드물게 동시 CREATE TABLE/INDEX 가 카탈로그 레벨
    # race(예: duplicate key value violates unique constraint "pg_type_typname_nsp_index")
    # 로 실패할 수 있고, 그 replica 는 해당 단계 전체를 경고만 남기고 스킵해 다음
    # 재시작까지 스키마 보강이 잠복될 수 있다. 세션 레벨 advisory lock 으로 replica
    # 간 부팅 마이그레이션 시퀀스 전체를 직렬화한다 — 별도 커넥션을 부팅 동안 계속
    # 들고 있다가(다른 replica 는 lock 대기) 끝나면 명시적으로 unlock. pgvector 확장
    # 생성은 이미 자체 xact-lock(다른 키)이 있어 위에서 별도 처리됨.
    # 대기는 상한을 둔다 — 다른 replica 가 오래 붙잡고 있어도 이 파드의 부팅이 무한정 멈추지 않게.
    # (모든 DDL 에 lock_timeout 이 걸려 있어 락 없이 진행해도 다른 요청을 막지 않는다.)
    _lock_conn = None
    _locked = False
    try:
        import time as _time
        _lock_conn = engine.connect()
        _deadline = _time.monotonic() + settings.migration_advisory_wait_seconds
        while True:
            _locked = bool(_lock_conn.execute(text("SELECT pg_try_advisory_lock(872346193)")).scalar())
            _lock_conn.commit()
            if _locked or _time.monotonic() >= _deadline:
                break
            _time.sleep(2)
        boot_state.set_advisory_lock("acquired" if _locked else "timeout")
        if not _locked:
            _startup_log.warning(
                "startup migration lock 을 %ss 안에 못 잡음 — 다른 replica 가 마이그레이션 중, 락 없이 진행",
                settings.migration_advisory_wait_seconds,
            )
    except Exception as e:  # noqa: BLE001
        boot_state.set_advisory_lock("failed")
        _startup_log.warning("startup migration lock 획득 실패(%s) — 락 없이 진행", e)
        if _lock_conn is not None:
            try:
                _lock_conn.close()
            except Exception:  # noqa: BLE001
                pass
            _lock_conn = None

    _migration_phase["active"] = True
    try:
        _t = _time_mod.monotonic()
        _create_all_with_retry()
        boot_state.record_step("create_all", _t, None if "create_all" not in _pending_ddl else RuntimeError("lock 경합으로 미룸"))
        for step_name, step in [
            ("migrations", _run_migrations),
            ("sync_missing_model_columns", _sync_missing_model_columns),
            # 누락 컬럼(위)과 짝을 이루는 제약 드리프트 안전망 — 모델이 nullable 인데
            # DB 에 레거시 NOT NULL 이 남아 있으면 그 컬럼을 비운 저장이 전부 500 이 된다.
            ("relax_not_null_drift", _relax_not_null_drift),
            ("seed_metric_cards", _seed_default_metric_cards),
            ("seed_cluster_items", _seed_cluster_items),
            ("seed_trend_sources", _seed_default_trend_sources),
            ("seed_playbooks", _seed_default_playbooks),
            ("seed_deep_check_definitions", _seed_default_deep_check_definitions),
            ("seed_isilon_commands", _seed_default_isilon_commands),
            ("seed_check_matrix_items", _seed_check_matrix_items),
            ("seed_check_matrix_schedules", _seed_check_matrix_schedules),
            ("seed_metric_checklist_items", _seed_default_metric_checklist_items),
            ("seed_node_param_watch_rules", _seed_node_param_watch_rules),
            ("seed_node_inspector_checks", _seed_node_inspector_checks),
            ("seed_inspector_items", _seed_inspector_items),
            ("seed_service_config_catalog", _seed_service_config_catalog),
            ("seed_lake_service_types", _seed_default_lake_service_types),
            ("seed_service_categories", _seed_default_service_categories),
            ("seed_dc_inventory_defaults", _seed_dc_inventory_defaults),
            ("seed_alarm_catalog", _seed_alarm_catalog),
            ("seed_assistant_skills", _seed_assistant_skills),
            ("merge_service_catalog_into_pep_types", _merge_service_catalog_into_pep_types),
            ("seed_observability_catalog", _seed_observability_catalog),
            # 행 단위 버전 이관 — 전역 sentinel 이 없어 몇 번을 다시 돌아도 개인 설정을
            # 덮지 않는다(home_prefs 행이 없는 계정은 만들지 않으므로 실행 순서 제약도 없다).
            ("migrate_home_prefs_layout", _migrate_home_prefs_layout),
            ("seed_initial_admin", _seed_initial_admin),
            ("migrate_assignee_roster_to_users", _migrate_assignee_roster_to_users),
        ]:
            _t = _time_mod.monotonic()
            try:
                step()
                boot_state.record_step(step_name, _t)
            except Exception as e:  # noqa: BLE001
                boot_state.record_step(step_name, _t, e)
                _startup_log.exception("startup step '%s' failed — continuing: %s", step_name, e)
    finally:
        _migration_phase["active"] = False
        if _lock_conn is not None:
            try:
                if _locked:
                    _lock_conn.execute(text("SELECT pg_advisory_unlock(872346193)"))
            except Exception:  # noqa: BLE001
                pass
            finally:
                _lock_conn.close()
    if _pending_ddl:
        import threading
        _startup_log.warning(
            "lock 경합으로 미룬 DDL %d건 — 백그라운드에서 30초마다 다시 시도: %s",
            len(_pending_ddl), ", ".join(_pending_ddl),
        )
        threading.Thread(target=_retry_pending_ddl_forever, name="pending-ddl", daemon=True).start()
    boot_state.finish()
    # 이 파드의 버전·부팅 결과·메모리를 Redis 에 주기적으로 알린다 — 시스템 진단이 전 파드를 한눈에 본다.
    pod_heartbeat.start(app.version)
    yield
    # Shutdown: 필요한 정리 작업


# FastAPI 앱 생성
# default_response_class=ORJSONResponse: stdlib json 대신 orjson(Rust) 으로 직렬화 —
# 목록 엔드포인트(§.all() 124곳) 의 대용량 JSON 응답 직렬화 비용을 낮춘다.
install_logging()  # 앱 로그 줄마다 [req=요청ID] — services/request_context.py

app = FastAPI(
    title=settings.app_name,
    description="DevOps K8s Daily Monitoring Dashboard API",
    version="1.155.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
    default_response_class=ORJSONResponse,
)

# CORS 설정 - Kubernetes 환경 지원
allowed_origins = [
    "http://localhost:5173",
    "http://localhost:3000",
    "http://frontend",
    "http://frontend:80",
]

# 환경변수로 추가 origin 설정 가능
extra_origins = os.getenv("ALLOWED_ORIGINS", "")
if extra_origins:
    allowed_origins.extend([o.strip() for o in extra_origins.split(",") if o.strip()])

# 요청 ID — 가장 안쪽(gzip·CORS 보다 먼저 add)이라 5xx 응답 본문을 압축 전에 읽어 사유로 남긴다.
app.add_middleware(RequestIdMiddleware)
# 실행 명령 추적 — 관리자 요청에서 노드·클러스터에 나간 명령을 X-PEP-Commands 헤더로 돌려준다(services/command_trace.py).
app.add_middleware(CommandTraceMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[REQUEST_ID_HEADER, command_trace.HEADER],
)


@app.exception_handler(DcError)
async def _dc_inventory_error(request: Request, exc: DcError):
    """DC 인벤토리 도메인 예외 → 사유·코드·충돌 대상을 담은 4xx (빈 500 금지)."""
    content = {"detail": exc.detail, "code": exc.code}
    if exc.conflict:
        content["conflict"] = exc.conflict
    return ORJSONResponse(status_code=exc.status_code, content=content)


@app.exception_handler(DcFileError)
async def _dc_inventory_file_error(request: Request, exc: DcFileError):
    return ORJSONResponse(status_code=exc.status_code, content={"detail": exc.detail, "code": "bad_file"})


@app.exception_handler(Exception)
async def _unhandled_exception(request: Request, exc: Exception):
    """처리 안 된 예외 — 빈 500 대신 요청 ID 를 담아 돌려주고, 스택과 함께 system_error_logs 에 남긴다.

    화면은 "요청 ID" 로 Settings ▸ 서버 오류에서 이 기록을 찾는다(파드 로그는 재시작하면 사라진다).
    """
    rid = request.scope.get("pep_request_id") or get_request_id() or new_request_id()
    logging.getLogger("k8s_monitor.unhandled").error(
        "unhandled %s %s req=%s", request.method, request.url.path, rid, exc_info=exc,
    )
    await anyio.to_thread.run_sync(lambda: system_error_logger.record(
        request_id=rid, method=request.method, path=request.url.path, status_code=500,
        username=system_error_logger.username_from_headers(request.headers),
        app_version=request.app.version, exc=exc,
    ))
    return ORJSONResponse(
        status_code=500,
        content={
            "detail": f"서버 내부 오류({type(exc).__name__}) — 요청 ID {rid} 로 Settings ▸ 서버 오류에서 원인을 확인하세요.",
            "request_id": rid,
        },
        headers={REQUEST_ID_HEADER: rid},
    )

# 대용량 목록/응답(§.all() 124곳)을 무압축으로 보내지 않도록 gzip. SSE 스트림 5곳은
# 각 핸들러가 "Content-Encoding: identity" 헤더를 직접 얹어 스스로 제외한다 —
# gzip 이 SSE 를 건드리면 zlib 내부 버퍼링 때문에 실시간 tail 이 깨진다.
app.add_middleware(GZipMiddleware, minimum_size=500)

# 워커 메모리 진단 — 가장 바깥에 둬 스트리밍 응답의 본문 전송이 끝난 시점까지 잰다(services/memory_watch.py).
app.add_middleware(MemoryWatchMiddleware, delta_mb=settings.mem_watch_delta_mb, rss_mb=settings.mem_watch_rss_mb)

# Public routers (no auth) — login + liveness/readiness probes.
app.include_router(auth_router, prefix="/api/v1")
# 사내 IdP SSO(OIDC) — 로그인 진입점이라 public. 설정 조회·수정·연결 확인은 엔드포인트가 require_admin.
app.include_router(auth_oidc_router, prefix="/api/v1")
# 사내 디렉터리(LDAP/AD) 설정 — 로그인은 /auth/login 이 처리하고, 이 라우터의 설정·연결 확인은 엔드포인트가 require_admin.
app.include_router(auth_ldap_router, prefix="/api/v1")
# 로그인 화면 가입 신청 — 신청 접수·공개 설정만 public, 설정·목록·승인·거절은 엔드포인트가 require_admin.
app.include_router(auth_signup_router, prefix="/api/v1")
app.include_router(health_router, prefix="/api/v1")
# Super pod ingest 는 bearer 토큰만 자체 검증 — JWT 의존성 없음.
app.include_router(check_ingest_router, prefix="/api/v1")

# Protected routers — every endpoint below requires a valid JWT.
# enforce_feature_access: Settings "접근 제어" 규칙을 화면 전용 API 에도 서버 측에서 강제한다
# (UI 숨김만으로는 API 직접 호출을 막지 못한다 — app/auth/feature_access.py).
_auth = [Depends(get_current_user), Depends(enforce_feature_access)]
# 경로에 cluster_id 가 있는 라우터 — 테넌트 바인딩이 있으면 조회(GET)는 read, 변경은 operate 를
# 요구한다 (services/cluster_access.py). 바인딩 없는 클러스터는 기존처럼 열려 있다.
_cluster_scoped = _auth + [Depends(enforce_cluster_access)]
app.include_router(clusters_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(history_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(core_bundle_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(check_matrix_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(playbooks_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(ansible_console_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(agent_router, prefix="/api/v1", dependencies=_auth)
app.include_router(llm_settings_router, prefix="/api/v1", dependencies=_auth)
app.include_router(promql_router, prefix="/api/v1", dependencies=_auth)
app.include_router(work_items_router, prefix="/api/v1", dependencies=_auth)
app.include_router(jira_router, prefix="/api/v1", dependencies=_auth)
app.include_router(confluence_router, prefix="/api/v1", dependencies=_auth)
app.include_router(servicenow_router, prefix="/api/v1", dependencies=_auth)
app.include_router(projects_router, prefix="/api/v1", dependencies=_auth)
app.include_router(sprints_router, prefix="/api/v1", dependencies=_auth)
app.include_router(ui_settings_router, prefix="/api/v1", dependencies=_auth)
app.include_router(node_labels_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(k8s_rbac_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(node_images_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(workflows_router, prefix="/api/v1", dependencies=_auth)
app.include_router(work_guide_router, prefix="/api/v1", dependencies=_auth)
app.include_router(ops_note_router, prefix="/api/v1", dependencies=_auth)
app.include_router(voc_router, prefix="/api/v1", dependencies=_auth)
app.include_router(alarm_requests_router, prefix="/api/v1", dependencies=_auth)
app.include_router(reactions_router, prefix="/api/v1", dependencies=_auth)
app.include_router(mindmap_router, prefix="/api/v1", dependencies=_auth)
app.include_router(sheets_router, prefix="/api/v1", dependencies=_auth)
# 함께 편집 WebSocket — 전역 _auth 대신 핸들러가 query token 을 직접 검증(k8s_exec 와 같은 방식).
app.include_router(sheets_collab_router, prefix="/api/v1")
app.include_router(chart_maker_router, prefix="/api/v1", dependencies=_auth)
app.include_router(management_server_router, prefix="/api/v1", dependencies=_auth)
app.include_router(isilon_nfs_router, prefix="/api/v1", dependencies=_auth)
app.include_router(infra_nodes_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(topology_trace_router, prefix="/api/v1", dependencies=_cluster_scoped)  # 본문 cluster_id 는 엔드포인트가 read/operate 판정(D-169)
app.include_router(ontology_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(analyze_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(trends_router, prefix="/api/v1", dependencies=_auth)
app.include_router(versions_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(bulk_exec_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(saved_scripts_router, prefix="/api/v1", dependencies=_auth)
app.include_router(assistant_router, prefix="/api/v1", dependencies=_auth)
app.include_router(ssh_favorites_router, prefix="/api/v1", dependencies=_auth)
app.include_router(scripts_router, prefix="/api/v1", dependencies=_auth)
app.include_router(etcdctl_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(cilium_trace_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(mc_client_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(node_server_specs_router, prefix="/api/v1", dependencies=_cluster_scoped)
# DC 인벤토리 — 전역 자산(테넌트·클러스터 범위 아님). 쓰기 권한은 엔드포인트가 require_operator/admin 으로 건다.
app.include_router(dc_inventory_router, prefix="/api/v1", dependencies=_auth)
app.include_router(cluster_custom_fields_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(work_item_custom_fields_router, prefix="/api/v1", dependencies=_auth)
app.include_router(backup_router, prefix="/api/v1", dependencies=_auth)
app.include_router(schema_health_router, prefix="/api/v1", dependencies=_auth)
app.include_router(batch_jobs_router, prefix="/api/v1", dependencies=_auth)
app.include_router(commands_router, prefix="/api/v1", dependencies=_auth)
app.include_router(ansible_files_router, prefix="/api/v1", dependencies=_auth)
app.include_router(ansible_inventories_router, prefix="/api/v1", dependencies=_auth)
# Deep check 결과 조회/관리/이력 — JWT 보호.
app.include_router(check_results_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(check_definitions_router, prefix="/api/v1", dependencies=_auth)
app.include_router(notifications_router, prefix="/api/v1", dependencies=_auth)
app.include_router(audit_logs_router, prefix="/api/v1", dependencies=_auth)
app.include_router(system_errors_router, prefix="/api/v1", dependencies=_auth)
app.include_router(system_diagnostics_router, prefix="/api/v1", dependencies=_auth)
# lake-service-monitoring (신규 PDCA) — LAKE OSS 서비스 모니터링.
app.include_router(lake_services_router, prefix="/api/v1", dependencies=_auth)
# pod-bottleneck-analyzer (신규 PDCA) — pod-to-pod 병목 진단 (4-Probe Strategy).
app.include_router(bottleneck_router, prefix="/api/v1", dependencies=_auth)
# lake-service-type-management (신규 PDCA) — DB-driven service_type 카탈로그.
app.include_router(lake_service_types_router, prefix="/api/v1", dependencies=_auth)
# PEP/APP 서비스 상위 카테고리 카탈로그 (Runtime/Catalog/Workflow/JupyterLab 등, Settings 관리).
app.include_router(service_categories_router, prefix="/api/v1", dependencies=_auth)
# ops-checks (운영 점검 통합 콘솔) — 여러 점검 소스를 골라 일괄/개별 실행.
app.include_router(ops_check_router, prefix="/api/v1", dependencies=_cluster_scoped)
# k8s-resources (Lens 식 상세 관리) — 리소스 탐색 + 쓰기 액션(require_operator) + RBAC/CRD.
app.include_router(k8s_resources_router, prefix="/api/v1", dependencies=_cluster_scoped)
# k8s-allocation (자원 관리) — 노드/NS/워크로드/파드 단위 request vs 사용량(slack) 가시화(읽기 전용).
app.include_router(k8s_allocation_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(k8s_efficiency_router, prefix="/api/v1", dependencies=_cluster_scoped)
# 노드 OS 파라미터 감시 — 에이전트 보고 수신(Bearer NODE_PARAM_INGEST_TOKEN 자체 검증, fail-closed)을
# 먼저 include 해 같은 prefix 의 무인증 경로가 우선 매칭되게 하고, 나머지(규칙·상태·매니페스트)는 JWT.
app.include_router(node_param_ingest_router, prefix="/api/v1")
app.include_router(node_param_watch_router, prefix="/api/v1", dependencies=_cluster_scoped)
# NIC 상태(본딩/LACP·링크·MTU·ring buffer·드롭·offload) — 에이전트 보고의 nic 필드를 저장, 서비스 구성 ▸ NIC 화면(읽기 전용).
app.include_router(nic_watch_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(node_hub_router, prefix="/api/v1", dependencies=_cluster_scoped)
# DevOps Manager 홈(/manager) — 클러스터별 K8S 서비스·노드 OS·점검·알람 집계 + 차트. 경로에 cluster_id 가 없어 가시 범위는 get_cluster_scope 로 거른다.
app.include_router(manager_router, prefix="/api/v1", dependencies=_auth)
app.include_router(node_inspector_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(lifecycle_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(inspector_router, prefix="/api/v1", dependencies=_cluster_scoped)
# K8S LLM OPS — AI 진단·운영 점검 리포트(분석 전용). 경로 cluster_id 는 _cluster_scoped, 목록은 get_cluster_scope.
app.include_router(llm_ops_router, prefix="/api/v1", dependencies=_cluster_scoped)
# LLM 위키 — 내부 MD 문서 소스 동기화·위키 페이지·변경 제안(관리 엔드포인트는 require_admin).
app.include_router(llm_wiki_router, prefix="/api/v1", dependencies=_auth)
# Cilium 데이터패스(eBPF) — Rust 노드 에이전트 보고·작업 수신·로그(Bearer CILIUM_BPF_AGENT_TOKEN 자체 검증, fail-closed)를
# 먼저 include 하고, 화면 API(맵 사용률·프로그램·지금 수집 SSE·설정·매니페스트)는 JWT.
app.include_router(cilium_datapath_ingest_router, prefix="/api/v1")
app.include_router(cilium_datapath_router, prefix="/api/v1", dependencies=_cluster_scoped)
# 서비스 구성(etcd·containerd·cilium·OS 설정 목록·현재 값·설정 버전) — K8S 허브 ▸ 구성.
app.include_router(service_config_router, prefix="/api/v1", dependencies=_cluster_scoped)
# NS 마이그레이션(개발 → 운영) — 소스 read·타깃 operate 는 body 의 클러스터라 라우터가 직접 검사한다.
app.include_router(ns_migration_router, prefix="/api/v1", dependencies=_cluster_scoped)
# 일일 리포트 — 공개 조회(`/public/daily-report/*`)는 비인증(로그인 없는 공개 화면), 설정은 JWT.
app.include_router(daily_report_public_router, prefix="/api/v1")
app.include_router(daily_report_router, prefix="/api/v1", dependencies=_auth)
# 외부 서비스(도메인·IP:Port) — 공개 조회(`/public/external-services/*`)는 비인증(저장 스냅샷만), 수집·설정은 JWT.
app.include_router(external_services_public_router, prefix="/api/v1")
app.include_router(external_services_router, prefix="/api/v1", dependencies=_auth)
app.include_router(common_services_router, prefix="/api/v1", dependencies=_auth)
# 공개 화면 공유 링크(만료 기한이 있는 접근 토큰) 관리 — require_admin.
app.include_router(public_share_router, prefix="/api/v1", dependencies=_auth)
# cluster-trends — per-node 메트릭 추이(Prometheus range query, 노드 명시선택+상한).
app.include_router(cluster_trends_router, prefix="/api/v1", dependencies=_cluster_scoped)
# helm 릴리스 뷰어(읽기 전용).
app.include_router(k8s_helm_router, prefix="/api/v1", dependencies=_cluster_scoped)
# pod exec 터미널(WebSocket) — 전역 _auth 미적용, 핸들러 내부에서 토큰 직접 검증.
app.include_router(k8s_exec_router, prefix="/api/v1")
# k9s TUI SSH 터미널(WebSocket) — 전역 _auth 미적용, 핸들러 내부에서 토큰 직접 검증.
app.include_router(k9s_ssh_router, prefix="/api/v1")
# 개별 노드 SSH 터미널(WebSocket) — 위와 동일. REST 인 /node-ssh/test 는 엔드포인트에서
# require_operator 를 직접 건다.
app.include_router(node_ssh_router, prefix="/api/v1")
# metric-trend — 일일점검 리뷰: 리소스 수 추세 체크리스트(자동/수동 스냅샷 + 체크 + 항목 CRUD).
app.include_router(metric_trend_router, prefix="/api/v1", dependencies=_cluster_scoped)
# service-topology — 서비스 동작 플로우 가시화(자동 그래프 + 수동 연계 + 실트래픽).
app.include_router(service_topology_router, prefix="/api/v1", dependencies=_cluster_scoped)
app.include_router(architecture_docs_router, prefix="/api/v1", dependencies=_auth)
app.include_router(cluster_items_router, prefix="/api/v1", dependencies=_cluster_scoped)
# terminal-appearance — 모든 로그 화면(LogViewer) 공유 글꼴/색상 테마(개인화 + admin 공용 배포).
app.include_router(terminal_appearance_router, prefix="/api/v1", dependencies=_auth)
# k8s_events — kubewatch 웹훅 수신(토큰 인증) + 이벤트 조회(JWT)
app.include_router(k8s_events_ingest_router, prefix="/api/v1")
app.include_router(k8s_events_router, prefix="/api/v1", dependencies=_auth)
# observability — 관측 스택 지표 대시보드(JWT) + 알람/스냅샷 수신(Bearer 토큰 자체 검증).
# ingest 라우터를 먼저 include 해야 같은 prefix 에서 무인증 경로가 우선 매칭된다.
app.include_router(observability_ingest_router, prefix="/api/v1")
app.include_router(observability_router, prefix="/api/v1", dependencies=_auth)
app.include_router(release_notes_router, prefix="/api/v1", dependencies=_auth)
# 홈/네비게이션 개인화 — 기본 홈 탭, 즐겨찾기 경로 (user_settings 재사용, 스키마 변경 없음)
app.include_router(home_prefs_router, prefix="/api/v1", dependencies=_auth)
# NS 선택 기억 — 마지막 선택·최근 선택 NS (user_settings 재사용, 스키마 변경 없음)
app.include_router(ns_prefs_router, prefix="/api/v1", dependencies=_auth)
app.include_router(tenants_router, prefix="/api/v1", dependencies=_auth)
app.include_router(cluster_access_grants_router, prefix="/api/v1", dependencies=_auth)


@app.get("/")
def root():
    return {
        "name": settings.app_name,
        "version": "1.155.0",
        "status": "running"
    }


@app.get("/health")
def health_check():
    """Kubernetes liveness/readiness probe endpoint"""
    return {"status": "healthy"}


@app.get("/health/live")
def liveness_check():
    """Kubernetes liveness probe - checks if app is running"""
    return {"status": "alive"}


@app.get("/health/ready")
def readiness_check():
    """Kubernetes readiness probe - checks if app is ready to serve traffic"""
    try:
        # Check database connection
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
        return {"status": "ready", "database": "connected"}
    except Exception as e:
        return {"status": "not_ready", "database": "disconnected", "error": str(e)}
