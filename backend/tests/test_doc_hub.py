"""문서 허브(D-283~D-288) 회귀 테스트 — 실제 DB."""
import os

import pytest

os.environ["DATABASE_URL"] = os.environ.get(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test",
)

from app.database import SessionLocal, Base, engine  # noqa: E402
from app.main import _ensure_pgvector_extension, _run_migrations  # noqa: E402
from app.models.app_setting import AppSetting  # noqa: E402
from app.routers import doc_hub  # noqa: E402
from app.schemas.doc_hub import DocHubSettings  # noqa: E402


@pytest.fixture(scope="module")
def _schema():
    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    _run_migrations()


@pytest.fixture
def db(_schema):
    session = SessionLocal()
    yield session
    session.close()


def test_settings_default_and_save(db):
    db.query(AppSetting).filter(AppSetting.key == doc_hub.SETTINGS_KEY).delete()
    db.commit()
    assert doc_hub.get_settings(db, None).drawio_url == ""
    doc_hub.put_settings(DocHubSettings(drawio_url="https://drawio.local", notify_on_approve=False), db, None)
    got = doc_hub.get_settings(db, None)
    assert got.drawio_url == "https://drawio.local" and got.notify_on_approve is False


def test_settings_broken_value_falls_back(db):
    row = db.query(AppSetting).filter(AppSetting.key == doc_hub.SETTINGS_KEY).first()
    row.value = {"notify_channel_id": "not-a-uuid"}
    db.commit()
    assert doc_hub.load_settings(db) == DocHubSettings()
