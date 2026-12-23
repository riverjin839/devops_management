"""홈/네비게이션 개인화(home_prefs) 라우터 테스트.

핵심 계약:
1. 미저장 상태는 빈 기본값(HomePrefs())을 돌려준다 — 404/None 이 아니다.
2. PUT은 부분 업데이트 — 보내지 않은 필드는 기존 값을 보존한다.
3. 사용자별로 격리된다 — 남의 home_prefs 를 보거나 건드릴 수 없다.
"""
import uuid

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routers import home_prefs as home_prefs_router
from app.schemas.home_prefs import MAX_HOME_LINKS, HomePrefsUpdate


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


def test_installed_apps_partial_update_preserves_other_fields(db, me, cleanup):
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(default_home_tab="platform", locale="en"),
        db=db, user=me,
    )
    updated = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps=["cluster", "back"]),
        db=db, user=me,
    )
    assert updated.installed_apps == ["cluster", "back"]
    assert updated.default_home_tab == "platform"
    assert updated.locale == "en"


def test_installed_apps_defaults_to_empty_rail(db, me, cleanup):
    """신규 계정 기본값은 빈 레일이다 — 첫 화면(`/`)이 DevOps Manager 이고 클러스터 화면은 그 안에서 연다.
    나머지는 전부 사용자가 `+` 로 직접 추가해야 한다."""
    cleanup.append(me.id)
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert prefs.installed_apps == []
    assert prefs.installed_apps_customized is False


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


# ── 설치 앱: 기본값 따름 / 사용자 지정 / 델타 연산 / 초기화 / 조직 기본값 ─────────────

@pytest.fixture
def org_defaults(db):
    """조직 기본값 행을 테스트 동안만 둔다 — 공유 테스트 DB 의 다른 테스트에 새지 않게."""
    from app.models.app_setting import AppSetting
    from app.services.home_prefs import DEFAULTS_KEY

    def _clear():
        db.query(AppSetting).filter(AppSetting.key == DEFAULTS_KEY).delete(synchronize_session=False)
        db.commit()

    _clear()
    yield
    _clear()


def test_new_account_follows_org_default_until_it_customizes(db, me, cleanup, org_defaults):
    from app.services.home_prefs import set_default_installed_apps

    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(locale="en"), db=db, user=me)
    prefs = home_prefs_router.get_home_prefs(db=db, user=me)
    assert prefs.installed_apps_customized is False
    assert prefs.installed_apps == []

    # admin 이 조직 기본값을 바꾸면 개인화 안 한 계정에 즉시 반영된다.
    set_default_installed_apps(db, ["/tasks-mgmt", "/bulk-exec"])
    assert home_prefs_router.get_home_prefs(db=db, user=me).installed_apps == ["/tasks-mgmt", "/bulk-exec"]


def test_delta_ops_customize_from_effective_list(db, me, cleanup, org_defaults):
    from app.services.home_prefs import set_default_installed_apps

    cleanup.append(me.id)
    set_default_installed_apps(db, ["/tasks-mgmt", "/bulk-exec"])
    updated = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps_add=["/wbs"], installed_apps_remove=["/bulk-exec"]), db=db, user=me,
    )
    assert updated.installed_apps == ["/tasks-mgmt", "/wbs"]
    assert updated.installed_apps_customized is True

    # 이후 조직 기본값이 바뀌어도 사용자 지정 목록은 그대로다.
    set_default_installed_apps(db, ["/settings"])
    assert home_prefs_router.get_home_prefs(db=db, user=me).installed_apps == ["/tasks-mgmt", "/wbs"]


def test_concurrent_style_deltas_do_not_overwrite_each_other(db, me, cleanup, org_defaults):
    """두 기기가 같은 옛 목록을 보고 각자 하나씩 추가해도 둘 다 남는다(전체 교체였다면 하나 유실)."""
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(installed_apps_add=["/a"]), db=db, user=me)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(installed_apps_add=["/b"]), db=db, user=me)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(installed_apps_add=["/a"]), db=db, user=me)
    assert home_prefs_router.get_home_prefs(db=db, user=me).installed_apps == ["/a", "/b"]


def test_reset_returns_to_org_default(db, me, cleanup, org_defaults):
    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(installed_apps=["/bulk-exec"], locale="en"), db=db, user=me)
    updated = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps_reset=True), db=db, user=me,
    )
    assert updated.installed_apps_customized is False
    assert updated.installed_apps == []
    assert updated.locale == "en"


def test_org_default_update_is_admin_audited(db, cleanup, org_defaults):
    from app.models.audit_log import AuditLog
    from app.models.user import User
    from app.routers import ui_settings
    from app.schemas.home_prefs import HomePrefsDefaults

    admin = User(id=f"u-admin-{uuid.uuid4().hex[:8]}", username=f"admin-{uuid.uuid4().hex[:8]}", role="admin")
    cleanup.append(admin.id)
    res = ui_settings.update_home_prefs_defaults(
        payload=HomePrefsDefaults(installed_apps=["/tasks-mgmt", "/bulk-exec", "/bulk-exec"]),
        request=None, db=db, actor=admin,
    )
    assert res.installed_apps == ["/tasks-mgmt", "/bulk-exec"]
    assert ui_settings.get_home_prefs_defaults(db=db, _=admin).installed_apps == ["/tasks-mgmt", "/bulk-exec"]
    log = (
        db.query(AuditLog)
        .filter(AuditLog.action == "settings.home_prefs_defaults.update", AuditLog.actor_username == admin.username)
        .first()
    )
    assert log is not None and log.details["added"] == ["/tasks-mgmt", "/bulk-exec"]
    db.query(AuditLog).filter(AuditLog.actor_username == admin.username).delete(synchronize_session=False)
    db.commit()


def test_deleting_user_removes_their_settings(db, cleanup):
    from app.models.user import User
    from app.routers import auth
    from app.services.user_settings import get_user_setting, set_user_setting

    admin = User(id=f"u-adm-{uuid.uuid4().hex[:8]}", username=f"adm-{uuid.uuid4().hex[:8]}", role="admin")
    victim = User(id=f"u-del-{uuid.uuid4().hex[:8]}", username=f"del-{uuid.uuid4().hex[:8]}", role="operator")
    cleanup.extend([admin.id, victim.id])
    db.add_all([admin, victim])
    db.commit()
    set_user_setting(db, victim.id, "home_prefs", {"installed_apps": ["/bulk-exec"]})

    auth.delete_user(user_id=victim.id, request=None, db=db, actor=admin)

    assert get_user_setting(db, victim.id, "home_prefs", None) is None


# ── 순서 변경(move) ───────────────────────────────────────────────────────────

def test_move_reorders_one_item(db, me, cleanup, org_defaults):
    from app.schemas.home_prefs import InstalledAppMove

    cleanup.append(me.id)
    home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(installed_apps=["/a", "/b", "/c"]), db=db, user=me)
    moved = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps_move=InstalledAppMove(id="/c", before="/a")), db=db, user=me,
    )
    assert moved.installed_apps == ["/c", "/a", "/b"]
    to_end = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps_move=InstalledAppMove(id="/c")), db=db, user=me,
    )
    assert to_end.installed_apps == ["/a", "/b", "/c"]
    # 없는 항목 이동은 무시(다른 기기에서 막 제거된 경우).
    same = home_prefs_router.update_home_prefs(
        payload=HomePrefsUpdate(installed_apps_move=InstalledAppMove(id="/zzz", before="/a")), db=db, user=me,
    )
    assert same.installed_apps == ["/a", "/b", "/c"]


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


def test_retired_cluster_overview_path_is_aliased_on_read():
    """화면이 없어진 `/cluster-overview` 와 허브에 흡수된 화면은 읽을 때 버린다."""
    from app.services.home_prefs import _clean_ids, load_prefs

    prefs = load_prefs({
        "installed_apps": ["/cluster-overview", "/bulk-exec", "/clusters"],
        "pinned_paths": ["/cluster-overview"],
        "layout_version": 3,
    })
    assert prefs.installed_apps == ["/bulk-exec"]
    assert prefs.pinned_paths == []
    assert _clean_ids(["/tasks-mgmt", "/cluster-overview"]) == ["/tasks-mgmt"]
    # 조직 기본값을 따르는(None) 행은 그대로 None 이다.
    assert load_prefs({"installed_apps": None, "layout_version": 3}).installed_apps is None


def test_manager_k8s_island_and_hub_paths_are_dropped():
    """DevOps Manager 가 첫 화면이 되며(2026-12-09) `/manager`·`/k8s` 앱, 허브에 흡수된 옛 화면, 지운 나의 아일랜드는
    레일·즐겨찾기에서 빠진다. 허브 밖 화면은 그대로다."""
    from app.services.home_prefs import _clean_ids, load_prefs

    prefs = load_prefs({
        "installed_apps": ["/k8s-manage", "/k8s-allocation", "/tasks-mgmt", "/etcdctl", "/node-labels", "/k9s", "/node-ssh", "/bulk-exec"],
        "pinned_paths": ["/pod-bottleneck", "/ops-checks", "/observability"],
        "layout_version": 3,
    })
    assert prefs.installed_apps == ["/tasks-mgmt", "/bulk-exec"]
    assert prefs.pinned_paths == []
    assert _clean_ids(["/k8s", "/manager", "island", "/island", "/versions", "/wbs"]) == ["/wbs"]


def _put(db, me, **kw):
    return home_prefs_router.update_home_prefs(payload=HomePrefsUpdate(**kw), db=db, user=me)


def test_link_save_adds_edits_and_removes_one_link(db, me, cleanup):
    cleanup.append(me.id)
    _put(db, me, link_save={"name": " Grafana ", "url": "https://grafana.example.local"})
    links = _put(db, me, link_save={"name": "Jira", "url": "http://jira.example.local/x", "open_in": "window"}).links
    assert [(link.name, link.open_in) for link in links] == [("Grafana", "tab"), ("Jira", "window")]

    # 같은 id 로 저장하면 자리를 지킨 채 고친다. 다른 설정만 바꾸는 저장은 링크를 건드리지 않는다.
    _put(db, me, link_save={"id": links[0].id, "name": "대시보드", "url": "https://grafana.example.local"})
    _put(db, me, theme="dark")
    assert [link.name for link in home_prefs_router.get_home_prefs(db=db, user=me).links] == ["대시보드", "Jira"]

    assert [link.name for link in _put(db, me, link_remove=links[0].id).links] == ["Jira"]


@pytest.mark.parametrize("url", ["javascript:alert(1)", "grafana.example.local", "https://", "https://a b"])
def test_link_url_must_be_http(url):
    with pytest.raises(ValidationError):
        HomePrefsUpdate(link_save={"name": "x", "url": url})


def test_link_limit(db, me, cleanup):
    cleanup.append(me.id)
    for i in range(MAX_HOME_LINKS):
        last = _put(db, me, link_save={"name": f"l{i}", "url": "https://example.local"})
    with pytest.raises(HTTPException) as e:
        _put(db, me, link_save={"name": "넘침", "url": "https://example.local"})
    assert e.value.status_code == 409
    # 가득 차도 고치기는 된다.
    assert _put(db, me, link_save={"id": last.links[0].id, "name": "수정", "url": "https://example.local"}).links[0].name == "수정"
