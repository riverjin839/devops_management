"""``/llm-ops`` · ``/llm-wiki`` 라우터 — 권한·자격증명 거부·조회 응답 형태."""
import uuid

import pytest
from fastapi.testclient import TestClient

from app.auth.security import create_access_token, hash_password
from app.database import Base, SessionLocal, engine
from app.main import _ensure_pgvector_extension, _run_migrations, app
from app.models.cluster import Cluster
from app.models.llm_ops import LlmOpsFinding, LlmWikiSource
from app.models.user import User

PREFIX = "llmops-api-"


@pytest.fixture(scope="module", autouse=True)
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    yield


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.rollback()
    s.query(LlmWikiSource).filter(LlmWikiSource.name.like(f"{PREFIX}%")).delete(synchronize_session=False)
    ids = [c.id for c in s.query(Cluster).filter(Cluster.name.like(f"{PREFIX}%")).all()]
    if ids:
        s.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id.in_(ids)).delete(synchronize_session=False)
    s.query(Cluster).filter(Cluster.name.like(f"{PREFIX}%")).delete(synchronize_session=False)
    s.query(User).filter(User.username.like(f"{PREFIX}%")).delete(synchronize_session=False)
    s.commit()
    s.close()


@pytest.fixture
def client():
    return TestClient(app)


def _h(db, role):
    u = User(username=f"{PREFIX}{role}-{uuid.uuid4().hex[:6]}", hashed_password=hash_password("x"), role=role,
             display_name=role, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token(subject=u.username, role=u.role)}"}


def test_overview_findings_and_patch_permissions(db, client):
    c = Cluster(name=f"{PREFIX}{uuid.uuid4().hex[:6]}", api_endpoint="https://127.0.0.1:6443")
    db.add(c)
    db.commit()
    f = LlmOpsFinding(cluster_id=c.id, fingerprint=uuid.uuid4().hex, severity="warning", title="x", state="open",
                      occurrences=1, guide_steps=[])
    db.add(f)
    db.commit()
    viewer, operator = _h(db, "viewer"), _h(db, "operator")

    r = client.get("/api/v1/llm-ops/overview", headers=viewer)
    assert r.status_code == 200
    row = next(x for x in r.json()["clusters"] if x["cluster_id"] == str(c.id))
    assert row["open"] == 1 and row["warning"] == 1

    r = client.get(f"/api/v1/llm-ops/findings?cluster_id={c.id}", headers=viewer)
    assert r.status_code == 200 and len(r.json()["items"]) == 1

    assert client.patch(f"/api/v1/llm-ops/findings/{f.id}", json={"state": "acked"}, headers=viewer).status_code == 403
    r = client.patch(f"/api/v1/llm-ops/findings/{f.id}", json={"state": "resolved"}, headers=operator)
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "resolved"


def test_settings_admin_only_and_validation(db, client):
    viewer, admin = _h(db, "viewer"), _h(db, "admin")
    assert client.get("/api/v1/llm-ops/settings", headers=viewer).status_code == 200
    assert client.put("/api/v1/llm-ops/settings", json={"window_hours": 12}, headers=viewer).status_code == 403
    assert client.put("/api/v1/llm-ops/settings", json={"report_cron": "nope"}, headers=admin).status_code in (400, 422)


def test_wiki_source_rejects_secrets_in_config_and_non_admin(db, client):
    admin, operator = _h(db, "admin"), _h(db, "operator")
    body = {"name": f"{PREFIX}git", "kind": "git", "config": {"url": "https://git.example.com/a.git"}}
    assert client.post("/api/v1/llm-wiki/sources", json=body, headers=operator).status_code == 403
    bad = {**body, "config": {"url": "https://git.example.com/a.git", "token": "secret"}}
    assert client.post("/api/v1/llm-wiki/sources", json=bad, headers=admin).status_code in (400, 422)
    bad_url = {**body, "config": {"url": "https://u:p@git.example.com/a.git"}}
    assert client.post("/api/v1/llm-wiki/sources", json=bad_url, headers=admin).status_code in (400, 422)
    r = client.post("/api/v1/llm-wiki/sources", json=body, headers=admin)
    assert r.status_code in (200, 201), r.text
    assert client.get("/api/v1/llm-wiki/sources", headers=operator).status_code == 200
