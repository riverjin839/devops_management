"""사이드바/상단바 설치 앱 데이터 정리(`_drop_home_prefs_installed_apps`, 2026-12-14).

핵심 계약:
1. home_prefs 행에서 `installed_apps`·`layout_version` 만 지우고 다른 키는 그대로 둔다.
2. 조직 기본 설치 목록(`app_settings.home_prefs_defaults`)을 지운다.
3. 다시 돌아도 결과가 같다(행을 만들지 않는다).
"""
import uuid

import pytest

from app.main import _drop_home_prefs_installed_apps


@pytest.fixture
def db():
    from app.database import SessionLocal, engine, Base
    from app.main import _ensure_pgvector_extension

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


@pytest.fixture
def cleanup(db):
    user_ids: list[str] = []
    yield user_ids
    from app.models.user import User
    from app.models.user_setting import UserSetting

    if user_ids:
        db.query(UserSetting).filter(UserSetting.user_id.in_(user_ids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(user_ids)).delete(synchronize_session=False)
        db.commit()


def _user(db, cleanup, suffix: str):
    from app.models.user import User

    u = User(id=f"u-drop-{suffix}-{uuid.uuid4().hex[:8]}", username=f"drop-{suffix}-{uuid.uuid4().hex[:8]}", role="operator")
    cleanup.append(u.id)
    db.add(u)
    db.commit()
    return u


def _prefs(db, user_id):
    from app.services.user_settings import get_user_setting

    db.expire_all()
    return get_user_setting(db, user_id, "home_prefs", None)


def test_drops_installed_apps_and_keeps_other_keys(db, cleanup):
    from app.services.user_settings import set_user_setting

    legacy = _user(db, cleanup, "legacy")
    clean = _user(db, cleanup, "clean")
    set_user_setting(db, legacy.id, "home_prefs", {
        "installed_apps": ["/bulk-exec", "/tasks-mgmt"], "layout_version": 3,
        "pinned_paths": ["/bulk-exec"], "locale": "en", "theme": "umber",
    })
    set_user_setting(db, clean.id, "home_prefs", {"locale": "ko"})

    _drop_home_prefs_installed_apps()
    _drop_home_prefs_installed_apps()  # 재실행 안전

    assert _prefs(db, legacy.id) == {"pinned_paths": ["/bulk-exec"], "locale": "en", "theme": "umber"}
    assert _prefs(db, clean.id) == {"locale": "ko"}


def test_removes_org_default_list(db):
    from app.models.app_setting import AppSetting
    from app.services.home_prefs import LEGACY_DEFAULTS_KEY

    db.query(AppSetting).filter(AppSetting.key == LEGACY_DEFAULTS_KEY).delete(synchronize_session=False)
    db.add(AppSetting(key=LEGACY_DEFAULTS_KEY, value={"installed_apps": ["/tasks-mgmt"]}))
    db.commit()

    _drop_home_prefs_installed_apps()

    db.expire_all()
    assert db.query(AppSetting).filter(AppSetting.key == LEGACY_DEFAULTS_KEY).first() is None


def test_does_not_create_rows_for_accounts_without_prefs(db, cleanup):
    u = _user(db, cleanup, "none")
    _drop_home_prefs_installed_apps()
    assert _prefs(db, u.id) is None
