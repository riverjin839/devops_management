"""지운 기능이 남긴 테이블 — 부팅 마이그레이션이 정리한다(나의 아일랜드 `islands`, 2026-12-11)."""
import os

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from sqlalchemy import text  # noqa: E402


def test_run_migrations_drops_retired_islands_table():
    from app.database import Base, engine
    from app.main import _ensure_pgvector_extension, _relation_exists, _run_migrations

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS islands (id varchar PRIMARY KEY, name varchar)"))
    assert _relation_exists("islands")

    _run_migrations()
    assert not _relation_exists("islands")

    # 두 번째 부팅 — 테이블이 없어도 아무 일 없이 지나간다.
    _run_migrations()
    assert not _relation_exists("islands")
