"""클러스터 삭제 — 운영 DB 의 실제 FK(모델에 없는 레거시 테이블 포함) 정리 (실제 PostgreSQL).

실제 장애: 모델·git 이력 어디에도 없는 `task` 테이블의 `task_cluster_id_fkey` 와
`playbook_runs → playbooks`(ON DELETE 없음) 때문에 이력 있는 클러스터 삭제가 막혔다.
"""
import uuid

import pytest
from sqlalchemy import insert, text
from sqlalchemy.exc import OperationalError

import app.models  # noqa: F401 — 전체 모델을 metadata 에 등록
from app.database import Base, SessionLocal, engine
from app.models.cluster import Cluster
from app.services.cluster_purge import purge_cluster_references

LEGACY = ("legacy_task_log", "legacy_task", "legacy_note")


@pytest.fixture
def db():
    try:
        with engine.connect():
            pass
    except OperationalError:
        pytest.skip("PostgreSQL 없음")
    try:
        Base.metadata.create_all(bind=engine)
    except Exception:  # noqa: BLE001 — pgvector 없는 로컬 DB: vector 컬럼 테이블과 그 의존만 빼고 만든다
        skip = {t.name for t in Base.metadata.sorted_tables if any("vector" in str(c.type).lower() for c in t.columns)}
        tabs = [t for t in Base.metadata.sorted_tables
                if t.name not in skip and not any(fk.column.table.name in skip for c in t.columns for fk in c.foreign_keys)]
        Base.metadata.create_all(bind=engine, tables=tabs)
    with engine.begin() as c:
        for name in LEGACY:
            c.execute(text(f"DROP TABLE IF EXISTS {name}"))
        c.execute(text("CREATE TABLE legacy_task (id serial PRIMARY KEY, "
                       "cluster_id uuid NOT NULL REFERENCES clusters(id), name text)"))
        c.execute(text("CREATE TABLE legacy_task_log (id serial PRIMARY KEY, "
                       "task_id int NOT NULL REFERENCES legacy_task(id))"))
        c.execute(text("CREATE TABLE legacy_note (id serial PRIMARY KEY, cluster_id uuid REFERENCES clusters(id))"))
    session = SessionLocal()
    ids: list[uuid.UUID] = []
    yield session, ids
    session.rollback()
    with engine.begin() as c:
        for name in LEGACY:
            c.execute(text(f"DROP TABLE IF EXISTS {name}"))
    for cid in ids:
        purge_cluster_references(session, cid)
        session.execute(Base.metadata.tables["clusters"].delete().where(Base.metadata.tables["clusters"].c.id == cid))
    session.commit()
    session.close()


def _seed(session, cid):
    session.add(Cluster(id=cid, name=f"purge-{cid.hex[:8]}", api_endpoint="https://10.0.0.1:6443"))
    session.commit()
    tid = session.execute(text("INSERT INTO legacy_task(cluster_id, name) VALUES (:c, 't') RETURNING id"),
                          {"c": cid}).scalar()
    session.execute(text("INSERT INTO legacy_task_log(task_id) VALUES (:t)"), {"t": tid})
    session.execute(text("INSERT INTO legacy_note(cluster_id) VALUES (:c)"), {"c": cid})
    pb, runs = Base.metadata.tables["playbooks"], Base.metadata.tables["playbook_runs"]
    pid = session.execute(insert(pb).values(cluster_id=cid, name="pb").returning(pb.c.id)).scalar()
    session.execute(insert(runs).values(playbook_id=pid, status="success"))
    session.commit()


def test_purge_cleans_legacy_and_grandchild_tables(db):
    session, ids = db
    target, other = uuid.uuid4(), uuid.uuid4()
    ids.append(other)
    for cid in (target, other):
        _seed(session, cid)

    result = purge_cluster_references(session, target)
    session.execute(Base.metadata.tables["clusters"].delete().where(Base.metadata.tables["clusters"].c.id == target))
    session.commit()  # FK 위반이면 여기서 터진다

    assert result["fk_source"] == "live"
    assert result["unmanaged"] == {"legacy_task_log": 1, "legacy_task": 1}
    assert result["detached"].get("legacy_note") == 1  # 모델에 없는 nullable FK → 연결만 해제
    assert result["deleted"].get("playbook_runs") == 1
    # 다른 클러스터의 행은 그대로
    assert session.execute(text("SELECT count(*) FROM legacy_task WHERE cluster_id = :c"), {"c": other}).scalar() == 1
    assert session.execute(text("SELECT count(*) FROM legacy_task_log")).scalar() == 1
    assert session.execute(text("SELECT count(*) FROM legacy_note")).scalar() == 2
