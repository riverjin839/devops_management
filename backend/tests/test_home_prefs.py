"""홈/네비게이션 개인화(home_prefs) 라우터 테스트.

핵심 계약:
1. 미저장 상태는 빈 기본값(HomePrefs())을 돌려준다 — 404/None 이 아니다.
2. PUT은 부분 업데이트 — 보내지 않은 필드는 기존 값을 보존한다.
3. 사용자별로 격리된다 — 남의 home_prefs 를 보거나 건드릴 수 없다.
"""
import uuid

import pytest

from app.routers import home_prefs as home_prefs_router
from app.schemas.home_prefs import HomePrefsUpdate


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


def _user(suffix: str):
    from app.models.user import User

    return User(
        id=f"u-{suffix}-{uuid.uuid4().hex[:8]}",
        username=f"user-{suffix}",
        display_name=f"사용자 {suffix}",
        role="operator",
    )


@pytest.fixture
def me():
    return _user("me")


@pytest.fixture
def other():
    return _user("other")


@pytest.fixture
def cleanup(db):
    user_ids: list[str] = []
    yield user_ids
    from app.models.user_setting import UserSetting

    if user_ids:
        from app.models.user import User

        db.query(UserSetting).filter(UserSetting.user_id.in_(user_ids)).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(user_ids)).delete(synchronize_session=False)
        db.commit()


def test_get_without_prior_save_returns_defaults(db, me, cleanup):
    cleanup.append(me.id)
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert prefs.default_home_tab is None
    assert prefs.pinned_paths == []


def test_put_then_get_roundtrips(db, me, cleanup):
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(default_home_tab="platform", pinned_paths=["/bulk-exec", "/tasks-mgmt"]),
        db=db, user=me,
    )
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert prefs.default_home_tab == "platform"
    assert prefs.pinned_paths == ["/bulk-exec", "/tasks-mgmt"]


def test_put_is_partial_and_preserves_unset_fields(db, me, cleanup):
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(
        # 허브에 흡수되지 않는 경로를 쓴다 — `/etcdctl` 같은 흡수 경로는 읽을 때 버린다(별도 테스트).
        payload=HomePrefsUpdate(default_home_tab="work", pinned_paths=["/bulk-exec"]),
        db=db, user=me,
    )
    # pinned_paths 를 보내지 않은 업데이트 — default_home_tab 만 바뀌고 기존 pinned_paths 는 유지.
    updated = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(default_home_tab="platform"),
        db=db, user=me,
    )
    assert updated.default_home_tab == "platform"
    assert updated.pinned_paths == ["/bulk-exec"]


def test_locale_partial_update_preserves_other_fields(db, me, cleanup):
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(default_home_tab="platform", pinned_paths=["/bulk-exec"]),
        db=db, user=me,
    )
    updated = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(locale="en"),
        db=db, user=me,
    )
    assert updated.locale == "en"
    assert updated.default_home_tab == "platform"
    assert updated.pinned_paths == ["/bulk-exec"]


def test_prefs_are_isolated_per_user(db, me, other, cleanup):
    cleanup.append(me.id)
    cleanup.append(other.id)
    home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(default_home_tab="platform", pinned_paths=["/bulk-exec"]),
        db=db, user=me,
    )
    other_prefs = home_prefs_router.get_home_prefs(db=db, user=other)
    assert other_prefs.default_home_tab is None
    assert other_prefs.pinned_paths == []


def test_deleting_user_removes_their_settings(db, cleanup):
    from app.models.user import User
    from app.routers import auth
    from app.services.user_settings import get_user_setting, set_user_setting

    admin = User(id=f"u-adm-{uuid.uuid4().hex[:8]}", username=f"adm-{uuid.uuid4().hex[:8]}", role="admin")
    victim = User(id=f"u-del-{uuid.uuid4().hex[:8]}", username=f"del-{uuid.uuid4().hex[:8]}", role="operator")
    cleanup.extend([admin.id, victim.id])
    db.add_all([admin, victim])
    db.commit()
    set_user_setting(db, victim.id, "home_prefs", {"pinned_paths": ["/bulk-exec"]})

    auth.delete_user(user_id=victim.id, request=None, db=db, actor=admin)

    assert get_user_setting(db, victim.id, "home_prefs", None) is None


# ── 테마·강조색 ──────────────────────────────────────────────────────────────

def test_theme_and_accent_roundtrip_and_partial(db, me, cleanup):
    cleanup.append(me.id)
    assert home_prefs_router.get_home_prefs(db=db, user=me).theme is None
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(theme="umber", accent="teal"), db=db, user=me)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(locale="en"), db=db, user=me)
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert (prefs.theme, prefs.accent, prefs.locale) == ("umber", "teal", "en")


def test_invalid_theme_or_accent_rejected():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        HomePrefsUpdate(theme="<script>")
    with pytest.raises(ValidationError):
        HomePrefsUpdate(accent="pink")


def test_corrupt_stored_theme_does_not_break_read(db, me, cleanup):
    from app.services.user_settings import set_user_setting

    cleanup.append(me.id)
    set_user_setting(db, me.id, "home_prefs", {"theme": "BAD THEME!", "accent": "pink", "pinned_paths": ["/bulk-exec"]})
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert prefs.theme is None and prefs.accent is None and prefs.pinned_paths == ["/bulk-exec"]


def test_retired_paths_are_dropped_from_pinned_on_read():
    """화면이 없어진 `/cluster-overview`, 허브에 흡수된 옛 화면, `/manager`·`/k8s`·나의 아일랜드는 읽을 때 버린다."""
    from app.services.home_prefs import _clean_ids, load_prefs

    prefs = load_prefs({"pinned_paths": ["/cluster-overview", "/pod-bottleneck", "/ops-checks", "/observability", "/bulk-exec"]})
    assert prefs.pinned_paths == ["/bulk-exec"]
    assert _clean_ids(["/k8s", "/manager", "island", "/island", "/versions", "/wbs"]) == ["/wbs"]


def test_legacy_installed_apps_keys_are_ignored_and_not_written_back(db, me, cleanup):
    """2026-12-14 제거한 설치 앱 키는 응답에 나오지 않고, 저장하면 행에서 빠진다."""
    from app.services.user_settings import get_user_setting, set_user_setting

    cleanup.append(me.id)
    set_user_setting(db, me.id, "home_prefs", {"installed_apps": ["/bulk-exec"], "layout_version": 3, "locale": "en"})
    out = home_prefs_router.get_home_prefs(db=db, user=me)
    assert "installed_apps" not in out.model_dump() and out.locale == "en"
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(theme="umber"), db=db, user=me)
    db.expire_all()
    stored = get_user_setting(db, me.id, "home_prefs", None)
    assert "installed_apps" not in stored and "layout_version" not in stored
    assert (stored["locale"], stored["theme"]) == ("en", "umber")
