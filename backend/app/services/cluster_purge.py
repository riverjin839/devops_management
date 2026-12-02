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

from sqlalchemy import delete, select, update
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

    def _clear_dependents(parent, parent_where, path: frozenset[str], depth: int) -> None:
        """`parent` 의 `parent_where` 행을 참조하는 자식 행을 (재귀적으로) 먼저 정리한다.

        - 자식 FK 가 nullable 이고 보존 대상이거나 ON DELETE SET NULL → 연결만 끊는다.
        - 그 외 → 손자부터 정리한 뒤 삭제.
        """
        if depth > _MAX_DEPTH:
            return
        for child, column, ref_col in child_fks(parent.name):
            if child.name in path:
                continue  # FK 순환 방지
            match = column.in_(select(parent.c[ref_col]).where(parent_where))
            ondelete = (next(iter(column.foreign_keys)).ondelete or "").upper()
            if child.name in KEEP_ROWS and not column.nullable:
                # 보존 대상 행은 지우지 않는다 — 막히면 사유를 남겨 운영자가 보게 한다.
                errors.append({"table": child.name, "error": f"{column.name} is NOT NULL — 보존 행이 삭제 대상을 참조"})
                continue
            if column.nullable and (child.name in KEEP_ROWS or ondelete == "SET NULL"):
                rows = _run(child.name, update(child).where(match).values({column.name: None}))
                if rows:
                    detached[child.name] = detached.get(child.name, 0) + rows
                continue
            _clear_dependents(child, match, path | {child.name}, depth + 1)
            rows = _run(child.name, delete(child).where(match))
            if rows:
                deleted[child.name] = deleted.get(child.name, 0) + rows

    # cluster_id 보유 테이블 정리 — 보존 대상은 NULL 처리, 나머지는 자식부터 정리 후 삭제
    for name in purge_order():
        table = tables[name]
        where = table.c[refs[name]] == cluster_id
        _clear_dependents(table, where, frozenset({name}), 0)
        rows = _run(name, delete(table).where(where))
        if rows is not None:
            deleted[name] = deleted.get(name, 0) + rows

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

    return {"deleted": deleted, "detached": detached, "errors": errors}
