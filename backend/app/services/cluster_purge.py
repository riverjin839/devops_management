"""클러스터 삭제 시 연관 데이터 정리(purge).

`db.delete(cluster)` 한 번으로는 클러스터가 안전하게 지워지지 않는다. 두 가지 함정이 있다.

1. **ORM nullify** — 자식 모델이 `relationship("Cluster", backref="xxx")` 로 Cluster 쪽
   컬렉션을 만들면, SQLAlchemy 의 기본 cascade(`save-update, merge`) 에는 delete 가 없어
   부모 삭제 시 자식의 FK 를 NULL 로 UPDATE 한다. `cluster_id` 가 NOT NULL 인 테이블에서는
   이게 곧 아래 에러다 (실제 발생: `check_matrix_results`).

       psycopg2.errors.NotNullViolation:
       null value in column "cluster_id" of relation "check_matrix_results"

   즉 "등록된 클러스터인데 cluster_id 가 없다" 가 아니라, **삭제 과정에서 ORM 이 자식 행의
   cluster_id 를 NULL 로 밀어 넣다가** NOT NULL 제약에 걸린 것이다.

2. **DB CASCADE 를 믿을 수 없음** — 모델에 `ondelete="CASCADE"` 가 있어도 그 제약은 테이블이
   *처음 생성될 때만* 반영된다(`Base.metadata.create_all`). 나중에 ondelete 를 추가한 모델은
   구버전 운영 DB 의 FK 제약에 반영돼 있지 않아 ForeignKeyViolation 이 난다.

그래서 ORM cascade 나 DB cascade 에 기대지 않고, **`cluster_id` 를 가진 모든 테이블을
메타데이터에서 찾아 명시적으로 정리한다.** 모델이 새로 추가돼도 자동으로 포함되므로 같은
버그가 재발하지 않는다 (`tests/test_cluster_deletion.py` 가 정책 누락을 CI 에서 잡는다).
"""
from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import column as sa_column, delete, select, table as sa_table, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import Base

CLUSTER_TABLE = "clusters"

# ── 정책 ────────────────────────────────────────────────────────────────────
# 행을 지우지 않고 cluster_id 만 NULL 로 끊는 테이블(이력/자산 성격 — 클러스터가 사라져도
# 기록 자체는 남겨야 한다). 여기 없는 cluster_id 보유 테이블은 전부 DELETE 된다.
KEEP_ROWS: dict[str, str] = {
    "work_items": "업무 이력 — 클러스터가 사라져도 기록은 보존",
    "node_server_specs": "서버 자산(스펙) 정보 — 클러스터 연결만 해제",
    "dc_devices": "DC 인벤토리 장비(물리 자산) — 클러스터 연결만 해제",
    "dc_asns": "DC 인벤토리 ASN 기록 — 대상 클러스터 연결만 해제",
}

# cluster_id 를 가진 테이블끼리도 FK 로 얽혀 있어 순서가 필요한 것들. 먼저 지운다.
DELETE_FIRST: tuple[str, ...] = (
    "deep_check_results",  # daily_check_logs / deep_check_definitions 참조 (ondelete 없음)
    "check_logs",          # addons 참조 (ondelete 없음)
    "playbooks",           # ansible_inventories 참조 (ondelete 없음)
)

# 삭제되는 행을 참조하는 자식(손자) 테이블은 `child_fks()` 가 메타데이터에서 자동 탐지해
# 부모보다 먼저 정리한다. 예전엔 (notification_logs·batch_job_runs) 를 손으로 나열했는데,
# 목록에 없던 `playbook_runs → playbooks` 같은 FK(ON DELETE 없음) 때문에 플레이북을 한 번이라도
# 실행한 클러스터는 ForeignKeyViolation 으로 **삭제가 막혔다**(새로 등록한 클러스터는 이력이
# 없어 지워지므로 "그 클러스터만 안 지워진다" 로 보였다). 모델의 ondelete=CASCADE 도 구버전 DB
# 제약에는 없을 수 있어(위 2.) 믿지 않고 명시적으로 지운다.
_MAX_DEPTH = 6


def child_fks(parent_name: str) -> list[tuple[Any, Any, str]]:
    """`parent_name` 테이블을 참조하는 (자식 테이블, 자식 FK 컬럼, 참조되는 부모 컬럼명) 목록.

    자기 참조 FK 는 제외한다 — 같은 DELETE 문 안에서 함께 지워진다.
    """
    out: list[tuple[Any, Any, str]] = []
    for table in Base.metadata.sorted_tables:
        if table.name == parent_name:
            continue
        for column in table.columns:
            for fk in column.foreign_keys:
                if fk.column.table.name == parent_name:
                    out.append((table, column, fk.column.name))
    return out


# (자식 테이블, 자식 FK 컬럼, 부모 컬럼, 자식 컬럼 nullable, ON DELETE 동작)
FkEdge = tuple[str, str, str, bool, str]

_PG_DELETE_RULES = {"a": "", "r": "RESTRICT", "c": "CASCADE", "n": "SET NULL", "d": "SET DEFAULT"}

# 운영 DB 의 실제 FK 제약 — 모델 메타데이터가 모르는 테이블(구버전에 만들어지고 모델에서 빠진
# 레거시 테이블 등)도 잡는다. 실제 장애: 모델·git 이력 어디에도 없는 `task` 테이블의
# `task_cluster_id_fkey` 때문에 클러스터 삭제가 막혔다. 단일 컬럼 FK 만 다룬다.
_LIVE_FK_SQL = text("""
SELECT cl.relname AS child, a.attname AS child_col, pcl.relname AS parent,
       pa.attname AS parent_col, NOT a.attnotnull AS nullable, c.confdeltype AS deltype
FROM pg_constraint c
JOIN pg_class cl ON cl.oid = c.conrelid
JOIN pg_namespace n ON n.oid = cl.relnamespace
JOIN pg_class pcl ON pcl.oid = c.confrelid
JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = c.confkey[1]
WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND n.nspname = current_schema()
""")


def metadata_fk_graph() -> dict[str, list[FkEdge]]:
    """모델 메타데이터 기준 FK 그래프 (부모 → 자식 간선). 운영 DB 조회 실패 시 폴백."""
    graph: dict[str, list[FkEdge]] = {}
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            for fk in column.foreign_keys:
                parent = fk.column.table.name
                if parent == table.name:
                    continue
                graph.setdefault(parent, []).append(
                    (table.name, column.name, fk.column.name, bool(column.nullable), (fk.ondelete or "").upper())
                )
    return graph


def live_fk_graph(db: Session) -> dict[str, list[FkEdge]] | None:
    """운영 DB(pg_catalog) 의 실제 FK 그래프. 조회 실패(PostgreSQL 아님 등)면 None."""
    try:
        with db.begin_nested():
            rows = db.execute(_LIVE_FK_SQL).all()
    except SQLAlchemyError:
        return None
    graph: dict[str, list[FkEdge]] = {}
    for child, child_col, parent, parent_col, nullable, deltype in rows:
        if child == parent:
            continue  # 자기 참조 — 같은 DELETE 문 안에서 함께 지워진다
        if isinstance(deltype, bytes):
            deltype = deltype.decode()
        graph.setdefault(parent, []).append(
            (child, child_col, parent_col, bool(nullable), _PG_DELETE_RULES.get(str(deltype), ""))
        )
    return graph


def cluster_ref_tables() -> dict[str, str]:
    """`clusters.id` 를 참조하는 모든 테이블 → FK 컬럼명 매핑 (메타데이터에서 자동 추출)."""
    refs: dict[str, str] = {}
    for table in Base.metadata.sorted_tables:
        if table.name == CLUSTER_TABLE:
            continue
        for column in table.columns:
            if any(fk.column.table.name == CLUSTER_TABLE for fk in column.foreign_keys):
                refs[table.name] = column.name
                break
    return refs


def purge_order() -> list[str]:
    """DELETE 대상 테이블을 FK 의존성 안전 순서로 나열한다."""
    refs = cluster_ref_tables()
    targets = [name for name in refs if name not in KEEP_ROWS]
    first = [name for name in DELETE_FIRST if name in targets]
    rest = sorted(name for name in targets if name not in first)
    return first + rest


def purge_cluster_references(db: Session, cluster_id: UUID) -> dict[str, Any]:
    """클러스터를 지우기 전에 참조 데이터를 정리한다.

    커밋하지 않는다 — 호출자가 `db.delete(cluster)` 까지 마친 뒤 한 트랜잭션으로 커밋한다.
    개별 테이블 처리는 SAVEPOINT 로 격리해, 한 테이블이 실패해도 나머지가 정리되고 실패
    사유가 `errors` 에 모인다(운영자가 원인 테이블을 바로 알 수 있게).

    Returns:
        {"deleted": {table: rows}, "detached": {table: rows}, "errors": [{table, error}]}
    """
    tables = Base.metadata.tables
    refs = cluster_ref_tables()
    deleted: dict[str, int] = {}
    detached: dict[str, int] = {}
    errors: list[dict[str, str]] = []

    def _run(label: str, stmt) -> int | None:
        """SAVEPOINT 안에서 statement 실행 — 실패해도 바깥 트랜잭션은 살아남는다."""
        try:
            with db.begin_nested():
                return db.execute(stmt).rowcount or 0
        except SQLAlchemyError as exc:  # noqa: BLE001 — 사유를 모아 호출자에게 전달
            errors.append({"table": label, "error": str(exc.orig if hasattr(exc, "orig") else exc)})
            return None

    graph = live_fk_graph(db)
    source = "live" if graph is not None else "metadata"
    if graph is None:
        graph = metadata_fk_graph()
    unmanaged: dict[str, int] = {}

    # 테이블당 경량 TableClause 하나 — 그래프가 언급하는 컬럼을 모두 담아, 모든 SQL 이 같은 객체를
    # 참조해 `table.col` 로 한정되게 한다(이름만 쓰면 없는 컬럼이 바깥 쿼리로 해석될 위험).
    # 모델에 없는 테이블(운영 DB 에만 있는 레거시)도 같은 방식으로 다룬다.
    needed: dict[str, set[str]] = {CLUSTER_TABLE: {"id"}}
    for name, col in refs.items():
        needed.setdefault(name, set()).add(col)
    for parent_name, edges in graph.items():
        for child_name, col_name, parent_col, _n, _o in edges:
            needed.setdefault(parent_name, set()).add(parent_col)
            needed.setdefault(child_name, set()).add(col_name)
    light = {name: sa_table(name, *(sa_column(c) for c in sorted(cols))) for name, cols in needed.items()}

    def _clear_dependents(parent_name: str, parent_where, path: frozenset[str], depth: int) -> None:
        """`parent_name` 의 `parent_where` 행을 참조하는 자식 행을 (재귀적으로) 먼저 정리한다.

        - 보존 대상이거나 ON DELETE SET NULL 이거나 **모델에 없는 테이블** 이면서 FK 가 nullable → 연결만 끊는다.
        - 보존 대상인데 NOT NULL → 지우지 않고 사유를 남긴다.
        - 그 외 → 손자부터 정리한 뒤 삭제.
        """
        if depth > _MAX_DEPTH:
            return
        for child_name, col_name, parent_col, nullable, ondelete in graph.get(parent_name, []):
            if child_name in path:
                continue  # FK 순환 방지
            parent_t, child_t = light[parent_name], light[child_name]
            col = child_t.c[col_name]
            match = col.in_(select(parent_t.c[parent_col]).where(parent_where))
            known = child_name in tables
            if child_name in KEEP_ROWS and not nullable:
                errors.append({"table": child_name, "error": f"{col_name} is NOT NULL — 보존 행이 삭제 대상을 참조"})
                continue
            if nullable and (child_name in KEEP_ROWS or ondelete == "SET NULL" or not known):
                rows = _run(child_name, update(child_t).where(match).values({col: None}))
                if rows:
                    detached[child_name] = detached.get(child_name, 0) + rows
                continue
            _clear_dependents(child_name, match, path | {child_name}, depth + 1)
            rows = _run(child_name, delete(child_t).where(match))
            if rows:
                deleted[child_name] = deleted.get(child_name, 0) + rows
                if not known:
                    unmanaged[child_name] = unmanaged.get(child_name, 0) + rows

    # cluster_id 보유 테이블 정리 — 보존 대상은 NULL 처리, 나머지는 자식부터 정리 후 삭제
    for name in purge_order():
        table = tables[name]
        _clear_dependents(name, light[name].c[refs[name]] == cluster_id, frozenset({name}), 0)
        rows = _run(name, delete(table).where(table.c[refs[name]] == cluster_id))
        if rows is not None:
            deleted[name] = deleted.get(name, 0) + rows

    # 마지막으로 clusters 행 자체를 참조하는 나머지(모델에 없는 테이블 포함) 를 정리한다.
    _clear_dependents(CLUSTER_TABLE, light[CLUSTER_TABLE].c.id == cluster_id, frozenset({CLUSTER_TABLE}), 0)

    for name, _reason in KEEP_ROWS.items():
        table = tables.get(name)
        if table is None or name not in refs:
            continue
        column = table.c[refs[name]]
        if not column.nullable:  # 보존 정책인데 NOT NULL 이면 NULL 처리가 불가능하다
            errors.append({"table": name, "error": "cluster_id is NOT NULL — 보존 정책 적용 불가"})
            continue
        rows = _run(name, update(table).where(column == cluster_id).values({column.name: None}))
        if rows is not None:
            detached[name] = rows

    return {"deleted": deleted, "detached": detached, "errors": errors, "unmanaged": unmanaged, "fk_source": source}
