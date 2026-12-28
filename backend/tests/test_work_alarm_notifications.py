"""업무 알람 상용화(P0~P3) 회귀 테스트.

- 받는 사람을 users.id 로 판정(동명이인 오배달 방지) + 예전 문자열 행 호환
- 일정 알람: 마감일 우선 판정, 회의·교육 제외, 백로그 규칙, '오늘 그만 보기'
- 업무 이벤트 알림(배정·상태·댓글·멘션), 마감 알림 중복 방지
- 사용자 설정(앱 끔/전부 끔), 외부 발송(방해 금지·하루 요약), 채널 비밀 값 가림·URL 검증
라우터 함수를 FastAPI DI 없이 직접 호출한다(다른 실통합 테스트와 같은 패턴).
"""
import os
import uuid
from datetime import date, datetime, timedelta

import pytest
from fastapi import HTTPException

os.environ.setdefault("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test")

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.models.user import User  # noqa: E402
from app.models.user_notification import (  # noqa: E402
    UserNotification, UserNotificationPref, WorkAlarmDismissal,
)
from app.models.work_item import WorkItem  # noqa: E402
from app.models.work_item_comment import WorkItemComment  # noqa: E402
from app.routers import notifications as nr  # noqa: E402
from app.services import user_notify as un  # noqa: E402
from app.services import user_notify_delivery as ud  # noqa: E402
from app.services import work_alarms as wa  # noqa: E402
from app.services.tenant_scope import TenantScope  # noqa: E402

TAG = f"wa{uuid.uuid4().hex[:6]}"
ADMIN_SCOPE = TenantScope(is_admin=True, tenant_ids=frozenset())


@pytest.fixture
def db():
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


def _user(db, key, display, role="operator", email=None):
    u = User(id=str(uuid.uuid4()), username=f"{TAG}-{key}", display_name=display, hashed_password="x",
             role=role, is_active=True, email=email)
    db.add(u)
    db.commit()
    return u


@pytest.fixture
def people(db):
    out = {
        "kim1": _user(db, "kim1", f"{TAG}김철수"),
        "kim2": _user(db, "kim2", f"{TAG}김철수"),        # 동명이인
        "lee": _user(db, "lee", f"{TAG}이영희", email="lee@example.com"),
        "park": _user(db, "park", f"{TAG}박민수"),
    }
    yield out
    ids = [u.id for u in out.values()]
    names = [u.username for u in out.values()] + [u.display_name for u in out.values()]
    db.rollback()
    db.query(UserNotification).filter(
        (UserNotification.recipient_user_id.in_(ids)) | (UserNotification.recipient.in_(names))
    ).delete(synchronize_session=False)
    db.query(WorkAlarmDismissal).filter(WorkAlarmDismissal.user_id.in_(ids)).delete(synchronize_session=False)
    db.query(UserNotificationPref).filter(UserNotificationPref.user_id.in_(ids)).delete(synchronize_session=False)
    items = db.query(WorkItem).filter(WorkItem.category.like(f"{TAG}%")).all()
    for it in items:
        db.query(WorkItemComment).filter(WorkItemComment.work_item_id == it.id).delete(synchronize_session=False)
        db.delete(it)
    db.commit()
    db.query(User).filter(User.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


def _item(db, assignee, **kw):
    it = WorkItem(
        id=uuid.uuid4(), type=kw.pop("type", "task"), assignee=assignee, primary_assignee=assignee,
        category=f"{TAG}-cat", title=kw.pop("title", "업무"), content="본문",
        started_at=kw.pop("started_at", datetime.utcnow()), kanban_status=kw.pop("kanban_status", "todo"),
        **kw,
    )
    db.add(it)
    db.commit()
    db.refresh(it)
    return it


def _mine(db, user):
    return db.query(UserNotification).filter(nr._mine_filter(db, user)).all()


# ── 받는 사람 판정 ────────────────────────────────────────────────────────────
def test_ambiguous_display_name_is_not_delivered(db, people):
    idx = un.UserIndex.load(db)
    assert idx.resolve(people["kim1"].display_name) is None          # 동명이인 → 아무에게도
    assert idx.resolve(people["lee"].display_name).id == people["lee"].id
    assert idx.resolve(people["kim1"].username).id == people["kim1"].id


def test_legacy_rows_match_username_and_unique_name_only(db, people):
    db.add_all([
        UserNotification(recipient=people["kim1"].display_name, type="info", title="동명이인"),
        UserNotification(recipient=people["kim1"].username, type="info", title="username"),
        UserNotification(recipient=people["lee"].display_name, type="info", title="유일한 이름"),
    ])
    db.commit()
    assert {n.title for n in _mine(db, people["kim1"])} == {"username"}
    assert {n.title for n in _mine(db, people["kim2"])} == set()
    assert {n.title for n in _mine(db, people["lee"])} == {"유일한 이름"}


def test_new_rows_use_user_id(db, people):
    n = un.create_notification(db, user=people["kim2"], type="work_item_comment", title="t")
    db.commit()
    assert n.recipient_user_id == people["kim2"].id
    assert [x.title for x in _mine(db, people["kim2"])] == ["t"]
    assert _mine(db, people["kim1"]) == []


# ── 사용자 설정 ──────────────────────────────────────────────────────────────
def test_prefs_inapp_off_keeps_history_only_and_all_off_skips(db, people):
    lee = people["lee"]
    db.add(UserNotificationPref(user_id=lee.id, prefs={
        "work_item_comment": {"inapp": False, "email": True, "webhook": False},
        "work_item_status": {"inapp": False, "email": False, "webhook": False},
    }))
    db.commit()
    a = un.create_notification(db, user=lee, type="work_item_comment", title="c")
    b = un.create_notification(db, user=lee, type="work_item_status", title="s")
    db.commit()
    assert a.is_read is True and a.external_status == "pending" and a.external_channels == ["email"]
    assert b is None


def test_dedupe_key_prevents_duplicates(db, people):
    u = people["park"]
    assert un.create_notification(db, user=u, type="work_item_due_today", title="a", dedupe_key="k1")
    db.flush()
    assert un.create_notification(db, user=u, type="work_item_due_today", title="a", dedupe_key="k1") is None


# ── 일정 알람 ────────────────────────────────────────────────────────────────
def test_my_alarms_uses_due_date_and_excludes_schedule_types(db, people):
    lee = people["lee"]
    today = wa.local_today()
    long_ago = datetime.utcnow() - timedelta(days=30)
    in_progress_not_due = _item(db, lee.display_name, title="시작만 지남", started_at=long_ago,
                                due_date=today + timedelta(days=5), kanban_status="in_progress")
    overdue = _item(db, lee.username, title="마감 지남", started_at=long_ago, due_date=today - timedelta(days=2))
    tomorrow = _item(db, f"{people['park'].username},{lee.display_name}", title="내일",
                     started_at=long_ago, due_date=today + timedelta(days=1))
    _item(db, lee.username, title="지난 회의", type="meeting", started_at=long_ago)
    _item(db, lee.username, title="백로그", kanban_status="backlog", started_at=long_ago)
    _item(db, lee.username, title="완료", kanban_status="done", started_at=long_ago)
    started_today = _item(db, lee.username, title="오늘 시작", started_at=wa.day_start_utc(today) + timedelta(hours=3))

    res = wa.compute_my_alarms(db, db.query(WorkItem), lee, today)
    assert [r["id"] for r in res["overdue"]] == [str(overdue.id)]
    assert res["overdue"][0]["overdue_days"] == 2 and res["overdue"][0]["basis"] == "due_date"
    assert [r["id"] for r in res["due_today"]] == [str(started_today.id)]
    assert [r["id"] for r in res["due_tomorrow"]] == [str(tomorrow.id)]
    assert str(in_progress_not_due.id) not in {r["id"] for b in ("overdue", "due_today", "due_tomorrow") for r in res[b]}


def test_ambiguous_name_assignee_is_not_my_alarm(db, people):
    today = wa.local_today()
    _item(db, people["kim1"].display_name, due_date=today)
    assert wa.compute_my_alarms(db, db.query(WorkItem), people["kim1"], today)["due_today"] == []


def test_dismiss_hides_line_for_today_and_restore(db, people):
    from app.routers.work_items import dismiss_my_alarm, get_my_alarms, restore_my_alarms

    lee = people["lee"]
    it = _item(db, lee.username, due_date=wa.local_today())
    assert len(get_my_alarms(db=db, scope=ADMIN_SCOPE, user=lee)["due_today"]) == 1
    dismiss_my_alarm(item_id=it.id, db=db, scope=ADMIN_SCOPE, user=lee)
    dismiss_my_alarm(item_id=it.id, db=db, scope=ADMIN_SCOPE, user=lee)  # 두 번 눌러도 1행
    res = get_my_alarms(db=db, scope=ADMIN_SCOPE, user=lee)
    assert res["due_today"] == [] and res["dismissed"] == 1
    # 내일이면 다시 보인다
    tomorrow = wa.local_today() + timedelta(days=1)
    assert len(wa.compute_my_alarms(db, db.query(WorkItem), lee, tomorrow)["overdue"]) == 1
    assert restore_my_alarms(db=db, user=lee)["restored"] == 1
    assert len(get_my_alarms(db=db, scope=ADMIN_SCOPE, user=lee)["due_today"]) == 1


def test_due_reminders_once_per_day(db, people):
    lee = people["lee"]
    today = wa.local_today()
    _item(db, lee.username, title="내일", due_date=today + timedelta(days=1))
    _item(db, lee.username, title="오늘", due_date=today)
    _item(db, lee.username, title="어제", due_date=today - timedelta(days=1))
    sent = _item(db, lee.username, title="그저께", due_date=today - timedelta(days=2))
    # 어제 실행이 이미 지연 알림을 보냈다 — 키 날짜는 '지연된 첫날'(기준일 다음 날)
    db.add(UserNotification(recipient=lee.username, recipient_user_id=lee.id, type="work_item_overdue",
                            title="이미 보냄", is_read=True,
                            dedupe_key=f"work_item_overdue:{sent.id}:{(today - timedelta(days=1)).isoformat()}"))
    db.commit()
    wa.run_due_reminders(db, today)
    wa.run_due_reminders(db, today)
    rows = [n for n in _mine(db, lee) if n.type.startswith("work_item_") and n.title != "이미 보냄"]
    assert sorted(n.type for n in rows) == ["work_item_due_soon", "work_item_due_today", "work_item_overdue"]


def test_overdue_reminder_catches_up_missed_run(db, people):
    """지연 첫날 실행이 빠져도 다음 실행이 한 번 보낸다 — 오래된 지연은 새로 알리지 않는다."""
    lee = people["lee"]
    today = wa.local_today()
    missed = _item(db, lee.username, title="놓친 지연", due_date=today - timedelta(days=3))
    _item(db, lee.username, title="오래된 지연", due_date=today - timedelta(days=wa.OVERDUE_CATCHUP_DAYS + 1))
    wa.run_due_reminders(db, today)
    wa.run_due_reminders(db, today + timedelta(days=1))       # 다음 날 다시 돌아도 같은 지연은 한 번
    rows = [n for n in _mine(db, lee) if n.type == "work_item_overdue"]
    assert [n.work_item_id for n in rows] == [missed.id]
    assert rows[0].dedupe_key == f"work_item_overdue:{missed.id}:{(today - timedelta(days=2)).isoformat()}"


def test_dedupe_key_is_unique_per_user_across_sessions(db, people):
    """겹친 실행(다른 세션)이 같은 키를 넣어도 DB 유일 인덱스로 한 건만 남는다."""
    lee = people["lee"]
    other = SessionLocal()
    try:
        first = un.create_notification(other, user=lee, type="work_item_due_today", title="a", dedupe_key="k-dup")
        assert first is not None
        other.commit()
        # 먼저 조회로 걸러지는 길을 건너뛰고(겹친 실행이 동시에 조회를 통과한 상황) 바로 넣어 본다.
        n = UserNotification(recipient=lee.username, recipient_user_id=lee.id, type="work_item_due_today",
                             title="b", dedupe_key="k-dup")
        db.add(n)
        with pytest.raises(Exception):
            db.flush()
        db.rollback()
    finally:
        other.close()
    assert len([x for x in _mine(db, lee) if x.dedupe_key == "k-dup"]) == 1


def test_create_notification_swallows_dedupe_race(db, people, monkeypatch):
    """조회를 통과한 뒤 다른 실행이 먼저 넣었으면 None — 같은 트랜잭션의 다른 변경은 살아 있다."""
    lee, park = people["lee"], people["park"]
    other = SessionLocal()
    try:
        un.create_notification(other, user=lee, type="work_item_due_today", title="a", dedupe_key="k-race")
        other.commit()
    finally:
        other.close()
    real_query = db.query

    class _NoHit:
        def filter(self, *a, **k):
            return self

        def first(self):
            return None

    monkeypatch.setattr(db, "query", lambda *a, **k: _NoHit() if a and a[0] is UserNotification.id else real_query(*a, **k))
    keep = un.create_notification(db, user=park, type="work_item_due_today", title="keep")
    assert un.create_notification(db, user=lee, type="work_item_due_today", title="b", dedupe_key="k-race") is None
    db.commit()
    monkeypatch.undo()
    assert keep is not None and [x.title for x in _mine(db, park)] == ["keep"]
    assert [x.title for x in _mine(db, lee) if x.dedupe_key == "k-race"] == ["a"]


def test_stream_snapshot_ends_for_inactive_or_expired(db, people):
    lee = people["lee"]
    payload = {"sub": lee.username, "exp": datetime.utcnow().timestamp() + 3600, "iat": datetime.utcnow().timestamp()}
    un.create_notification(db, user=lee, type="work_item_due_today", title="새 알림")
    db.commit()
    sig, snap = nr._stream_snapshot(lee.id, payload, [lee.username], None)
    assert snap["unread"] == 1 and snap["latest"]["title"] == "새 알림"
    assert nr._stream_snapshot(lee.id, payload, [lee.username], sig) == (sig, None)   # 그대로면 보낼 것 없음
    assert nr._stream_snapshot(lee.id, {**payload, "exp": 1}, [], sig)[0] == "end"
    lee.is_active = False
    db.commit()
    assert nr._stream_snapshot(lee.id, payload, [], sig)[0] == "end"


# ── 업무 이벤트 ──────────────────────────────────────────────────────────────
def test_comment_mentions_and_stakeholders(db, people):
    lee, park, kim1 = people["lee"], people["park"], people["kim1"]
    it = _item(db, lee.username, created_by=kim1.username, watchers=[park.username])
    c = WorkItemComment(work_item_id=it.id, author=kim1.username, body=f"<p>@{park.username} 확인 부탁, a@b.com</p>")
    un.notify_work_item_comment(db, it, kim1, c)
    db.commit()
    assert [n.type for n in _mine(db, park)] == ["work_item_mention"]      # 구독자지만 멘션 1건만
    assert [n.type for n in _mine(db, lee)] == ["work_item_comment"]
    assert _mine(db, kim1) == []                                          # 작성자 본인 제외


def test_parse_mentions_ignores_email():
    assert un.parse_mentions("@kim, mail a@b.com @이영희.") == ["kim", "이영희"]


def test_status_and_assignment_events(db, people):
    from app.routers.work_items import patch_status
    from app.schemas.work_item import WorkItemStatusPatch

    lee, park = people["lee"], people["park"]
    admin = _user(db, "adm", f"{TAG}관리자", role="admin")
    try:
        it = _item(db, lee.username, created_by=park.username)
        patch_status(item_id=it.id, payload=WorkItemStatusPatch(kanban_status="in_progress"),
                     db=db, actor=admin, scope=ADMIN_SCOPE)
        assert {n.type for n in _mine(db, lee)} == {"work_item_status"}
        assert {n.type for n in _mine(db, park)} == {"work_item_status"}
        un.notify_work_item_assigned(db, it, admin, [park.display_name])
        db.commit()
        assert "work_item_assigned" in {n.type for n in _mine(db, park)}
    finally:
        db.query(UserNotification).filter(UserNotification.recipient_user_id == admin.id).delete()
        db.query(User).filter(User.id == admin.id).delete()
        db.commit()


# ── 외부 발송 ────────────────────────────────────────────────────────────────
def test_quiet_hours_and_digest_due():
    from zoneinfo import ZoneInfo

    tz = ZoneInfo("Asia/Seoul")
    p = {"quiet_start": "22:00", "quiet_end": "07:00", "digest_hour": "09:00"}
    assert ud.in_quiet_hours(p, datetime(2026, 1, 1, 23, 0, tzinfo=tz))
    assert ud.in_quiet_hours(p, datetime(2026, 1, 1, 6, 59, tzinfo=tz))
    assert not ud.in_quiet_hours(p, datetime(2026, 1, 1, 7, 0, tzinfo=tz))
    assert not ud.digest_due(p, None, datetime(2026, 1, 1, 8, 0, tzinfo=tz))
    assert ud.digest_due(p, None, datetime(2026, 1, 1, 9, 5, tzinfo=tz))
    sent_today = datetime(2026, 1, 1, 0, 30)  # UTC 00:30 = KST 09:30
    assert not ud.digest_due(p, sent_today, datetime(2026, 1, 1, 18, 0, tzinfo=tz))


def test_deliver_pending_sends_and_skips(db, people, monkeypatch):
    from app.models.notification_channel import NotificationChannel, NotificationChannelType

    lee, park = people["lee"], people["park"]
    ch = NotificationChannel(name=f"{TAG}-mail", channel_type=NotificationChannelType.email, config={"smtp_host": "x"})
    db.add(ch)
    db.commit()
    saved = ud.get_delivery_settings(db)
    try:
        ud.set_delivery_settings(db, {"enabled": True, "email_channel_id": str(ch.id), "webhook_channel_id": None})
        for u in (lee, park):
            db.add(UserNotificationPref(user_id=u.id, prefs={"work_item_comment": {"inapp": True, "email": True}}))
        db.commit()
        a = un.create_notification(db, user=lee, type="work_item_comment", title="메일로")
        b = un.create_notification(db, user=park, type="work_item_comment", title="메일 없음")
        db.commit()
        calls = []
        monkeypatch.setattr(ud, "_send", lambda _db, _ch, kind, user, s, body, link: (
            calls.append((kind, user.email)) or (("sent", None) if user.email else ("skipped", "사용자 메일 주소 없음"))))
        ud.deliver_pending(db)
        db.refresh(a)
        db.refresh(b)
        assert a.external_status == "sent" and b.external_status == "skipped"
        assert ("email", "lee@example.com") in calls
    finally:
        ud.set_delivery_settings(db, saved)
        db.delete(ch)
        db.commit()


# ── 채널 비밀 값·대상 주소 ───────────────────────────────────────────────────
def test_channel_config_masking_and_merge():
    cfg = {"smtp_password": "pw", "headers": {"Authorization": "Bearer t"}, "url": "https://hook"}
    viewer = nr._mask_config(cfg, is_admin=False)
    assert viewer["smtp_password"] == nr.MASK and viewer["headers"]["Authorization"] == nr.MASK
    assert viewer["url"] == nr.MASK
    assert nr._mask_config(cfg, is_admin=True)["url"] == "https://hook"
    merged = nr._merge_masked({"smtp_password": nr.MASK, "headers": {"Authorization": nr.MASK}, "url": "https://new"}, cfg)
    assert merged == {"smtp_password": "pw", "headers": {"Authorization": "Bearer t"}, "url": "https://new"}


@pytest.mark.parametrize("url", ["file:///etc/passwd", "http://169.254.169.254/latest", "http://127.0.0.1:8000/x",
                                 "http://localhost/x", "http://metadata.google.internal/"])
def test_webhook_url_validation_rejects(url):
    with pytest.raises(HTTPException):
        nr._validate_target_url(url, "url")


def test_webhook_url_validation_allows_private_gateway():
    nr._validate_target_url("http://10.1.2.3:8080/cube", "url")   # 폐쇄망 메신저 게이트웨이


def test_channel_routes_require_roles():
    from app.auth.deps import require_admin, require_operator

    want = {("GET", "/notifications/channels"): require_operator,
            ("POST", "/notifications/channels"): require_admin,
            ("PUT", "/notifications/channels/{cid}"): require_admin,
            ("DELETE", "/notifications/channels/{cid}"): require_admin,
            ("POST", "/notifications/test/{cid}"): require_admin,
            ("GET", "/notifications/log"): require_admin,
            ("PUT", "/notifications/delivery-settings"): require_admin}
    seen = {}
    for r in nr.router.routes:
        for m in r.methods:
            deps = {d.call for d in r.dependant.dependencies}
            seen[(m, r.path)] = deps
    for key, dep in want.items():
        assert dep in seen[key], key


def test_today_is_service_timezone():
    # UTC 15:30 = KST 다음날 00:30
    assert wa.local_today(datetime(2026, 3, 1, 15, 30)) == date(2026, 3, 2)


def test_prefs_roundtrip_as_list(db, people):
    lee = people["lee"]
    body = nr.PrefsIn(events=[nr.EventChannels(type="work_item_mention", inapp=False, email=True)],
                      digest_mode="daily", digest_hour="08:30", quiet_start="22:00", quiet_end="07:00")
    out = nr.put_my_prefs(body=body, db=db, user=lee)
    got = {e["type"]: e for e in out["events"]}
    assert got["work_item_mention"]["inapp"] is False and got["work_item_mention"]["email"] is True
    assert got["work_item_comment"]["inapp"] is True          # 안 보낸 종류는 기본값
    assert out["digest_mode"] == "daily" and out["quiet_start"] == "22:00" and out["urgent_now"] is True
    assert nr.put_my_prefs(body=nr.PrefsIn(urgent_now=False), db=db, user=lee)["urgent_now"] is False
    with pytest.raises(HTTPException):
        nr.put_my_prefs(body=nr.PrefsIn(events=[nr.EventChannels(type="nope")]), db=db, user=lee)


def test_stream_opts_out_of_gzip():
    """GZipMiddleware 가 SSE 를 압축하면 브라우저에 이벤트가 전달되지 않는다(curl 은 gzip 을 안 보내 안 드러남)."""
    import inspect

    assert '"Content-Encoding": "identity"' in inspect.getsource(nr.my_notification_stream)


# ── 외부 발송: 중복 방지(점유) · 보류 건이 배치를 막지 않음 · 요약 묶음 ──────────
@pytest.fixture
def mail_channel(db, monkeypatch):
    """메일 채널 지정 + `_send` 기록. 다른 테스트가 남긴 대기 건이 작은 배치를 차지하지 않게 치운다(테스트 DB)."""
    from app.models.notification_channel import NotificationChannel, NotificationChannelType

    db.query(UserNotification).filter(UserNotification.external_status.in_(("pending", "sending"))).update(
        {UserNotification.external_status: "skipped"}, synchronize_session=False)
    ch = NotificationChannel(name=f"{TAG}-mail2", channel_type=NotificationChannelType.email, config={"smtp_host": "x"})
    db.add(ch)
    db.commit()
    saved = ud.get_delivery_settings(db)
    ud.set_delivery_settings(db, {"enabled": True, "email_channel_id": str(ch.id), "webhook_channel_id": None})
    calls = []
    monkeypatch.setattr(ud, "_send", lambda _db, _ch, kind, user, s, body, link: (
        calls.append((user.username, s)) or ("sent", None)))
    yield calls
    ud.set_delivery_settings(db, saved)
    db.delete(ch)
    db.commit()


def _mail_pref(db, user, **kw):
    db.add(UserNotificationPref(user_id=user.id, prefs={"work_item_comment": {"inapp": True, "email": True}}, **kw))
    db.commit()


def _mail(db, user, title):
    n = un.create_notification(db, user=user, type="work_item_comment", title=title)
    db.commit()
    return n


def test_overlapping_delivery_does_not_resend(db, people, mail_channel):
    """앞 실행이 점유한 건(또는 행 잠금 중인 건)은 겹친 다음 실행이 다시 보내지 않는다."""
    lee = people["lee"]
    _mail_pref(db, lee)
    a = _mail(db, lee, "점유됨")
    now = datetime.utcnow()
    assert [n.id for n in ud._claim(db, now)] == [a.id]      # 앞 실행이 점유하고 아직 끝나지 않음
    ud.deliver_pending(db, now_utc=now + timedelta(minutes=1))
    assert mail_channel == []
    db.refresh(a)
    assert a.external_status == "sending"

    b = _mail(db, lee, "잠김")
    other = SessionLocal()
    try:   # 다른 실행이 막 집어 든(커밋 전 행 잠금) 건은 건너뛴다
        other.query(UserNotification).filter(UserNotification.id == b.id).with_for_update().one()
        ud.deliver_pending(db, now_utc=now + timedelta(minutes=1))
        assert mail_channel == []
    finally:
        other.rollback()
        other.close()

    # 점유 기한이 지나면(워커가 죽음) 다시 집는다.
    ud.deliver_pending(db, now_utc=now + ud.CLAIM_LEASE + timedelta(minutes=1))
    assert sorted(t for _, t in mail_channel) == ["[PEP] 잠김", "[PEP] 점유됨"]


def test_held_rows_do_not_block_other_users(db, people, mail_channel, monkeypatch):
    """방해 금지로 보류한 오래된 건이 오래된 순 배치를 차지해 다른 사람의 알림을 막지 않는다."""
    lee, park = people["lee"], people["park"]
    monkeypatch.setattr(ud, "BATCH_LIMIT", 1)
    now = datetime.utcnow()
    h = now.replace(tzinfo=wa.timezone.utc).astimezone(wa.service_tz()).hour
    _mail_pref(db, lee, quiet_start=f"{(h - 1) % 24:02d}:00", quiet_end=f"{(h + 1) % 24:02d}:00")
    _mail_pref(db, park)
    held = _mail(db, lee, "방해 금지")
    _mail(db, park, "즉시")
    ud.deliver_pending(db, now_utc=now)             # 배치 1건 = 보류 건 → 보류 시각까지 조회에서 빠진다
    db.refresh(held)
    assert held.external_status == "pending" and held.external_next_at > now
    ud.deliver_pending(db, now_utc=now)
    assert mail_channel == [(park.username, "[PEP] 즉시")]


def test_digest_bundles_rows_beyond_batch(db, people, mail_channel, monkeypatch):
    """하루 요약은 배치에서 잘린 건까지 한 번에 묶는다(나머지가 다음 날로 밀리지 않게)."""
    lee = people["lee"]
    monkeypatch.setattr(ud, "BATCH_LIMIT", 1)
    _mail_pref(db, lee, digest_mode="daily", digest_hour="00:00")
    rows = [_mail(db, lee, f"요약{i}") for i in range(3)]
    ud.deliver_pending(db)
    assert mail_channel == [(lee.username, "[PEP] 알림 요약 3건")]
    for n in rows:
        db.refresh(n)
        assert n.external_status == "sent"


def _flaky(monkeypatch, calls, down):
    """`down` 에 든 채널만 실패하는 `_send`."""
    monkeypatch.setattr(ud, "_send", lambda _db, _ch, kind, user, s, body, link: (
        calls.append((kind, s, body)) or (("failed", f"{kind} 접속 거부") if kind in down else ("sent", None))))


@pytest.fixture
def two_channels(db, mail_channel):
    from app.models.notification_channel import NotificationChannel, NotificationChannelType

    ch = NotificationChannel(name=f"{TAG}-hook2", channel_type=NotificationChannelType.webhook, config={"url": "http://x"})
    db.add(ch)
    db.commit()
    ud.set_delivery_settings(db, {"webhook_channel_id": str(ch.id)})
    yield []
    db.delete(ch)
    db.commit()


def _both_pref(db, user, **kw):
    db.add(UserNotificationPref(user_id=user.id, prefs={"work_item_comment": {"inapp": True, "email": True, "webhook": True}}, **kw))
    db.commit()


def test_failed_channel_is_retried_without_resending_the_other(db, people, two_channels, monkeypatch):
    lee, calls, down = people["lee"], two_channels, {"webhook"}
    _both_pref(db, lee)
    _flaky(monkeypatch, calls, down)
    n = _mail(db, lee, "둘 다")
    now = datetime.utcnow()
    ud.deliver_pending(db, now_utc=now)
    db.refresh(n)
    assert n.external_status == "pending" and "webhook" in n.external_error
    ud.deliver_pending(db, now_utc=now + timedelta(seconds=30))        # 아직 다시 보낼 때가 아니다
    down.clear()
    ud.deliver_pending(db, now_utc=now + timedelta(minutes=2))
    ud.deliver_pending(db, now_utc=now + timedelta(hours=3))
    db.refresh(n)
    assert (n.external_status, n.external_error) == ("sent", None)
    assert [k for k, *_ in calls] == ["email", "webhook", "webhook"]


def test_retry_gives_up_with_reason(db, people, two_channels, monkeypatch):
    lee, calls = people["lee"], two_channels
    _both_pref(db, lee)
    _flaky(monkeypatch, calls, {"email", "webhook"})
    n = _mail(db, lee, "계속 실패")
    now = datetime.utcnow()
    for h in range(8):
        ud.deliver_pending(db, now_utc=now + timedelta(hours=2 * h))
    db.refresh(n)
    assert n.external_status == "failed" and n.external_error == "email 접속 거부; webhook 접속 거부"
    assert len(calls) == 2 * (1 + len(ud.RETRY_AFTER))


def test_failed_digest_is_retried_the_same_day(db, people, two_channels, monkeypatch):
    lee, calls, down = people["lee"], two_channels, {"webhook"}
    _both_pref(db, lee, digest_mode="daily", digest_hour="00:00")
    _flaky(monkeypatch, calls, down)
    now = datetime(2026, 1, 1, 3, 0)                                    # 서비스 시간대 낮
    first = _mail(db, lee, "첫째")
    ud.deliver_pending(db, now_utc=now)
    second = _mail(db, lee, "둘째")                                      # 새 알림이 와도 다시 보낼 때까지 기다린다
    ud.deliver_pending(db, now_utc=now + timedelta(seconds=30))
    assert [k for k, *_ in calls] == ["email", "webhook"]
    down.clear()
    ud.deliver_pending(db, now_utc=now + timedelta(minutes=2))
    db.refresh(first)
    db.refresh(second)
    assert first.external_status == second.external_status == "sent"
    again = {k: body for k, _s, body in calls[2:]}
    assert "첫째" not in again["email"] and "둘째" in again["email"]      # 메일로 이미 간 줄은 되풀이하지 않는다
    assert "첫째" in again["webhook"] and "둘째" in again["webhook"]


@pytest.mark.parametrize("mode", ["quiet", "daily"])
@pytest.mark.parametrize("urgent_now", [True, False])
def test_urgent_does_not_wait(db, people, mail_channel, mode, urgent_now):
    lee = people["lee"]
    now = datetime(2026, 1, 1, 3, 0)
    h = now.replace(tzinfo=wa.timezone.utc).astimezone(wa.service_tz()).hour
    hold = ({"quiet_start": f"{(h - 1) % 24:02d}:00", "quiet_end": f"{(h + 1) % 24:02d}:00"} if mode == "quiet"
            else {"digest_mode": "daily", "digest_hour": f"{(h + 1) % 24:02d}:00"})
    _mail_pref(db, lee, urgent_now=urgent_now, **hold)
    _mail(db, lee, "보통")
    un.create_notification(db, user=lee, type="work_item_comment", title="위험", urgent=True)
    db.commit()
    ud.deliver_pending(db, now_utc=now)
    assert mail_channel == ([(lee.username, "[PEP] 위험")] if urgent_now else [])


def test_hold_until_quiet_end_and_next_digest():
    tz = wa.service_tz()
    now = datetime(2026, 1, 1, 23, 0, tzinfo=tz)
    quiet = {"quiet_start": "22:00", "quiet_end": "07:00", "digest_mode": "immediate"}
    assert ud.hold_until(quiet, None, now) == now.astimezone(wa.timezone.utc).replace(tzinfo=None) + ud.HOLD_RECHECK
    early = datetime(2026, 1, 1, 6, 50, tzinfo=tz)   # 방해 금지 끝(07:00)이 재판정 간격보다 가깝다
    assert ud.hold_until(quiet, None, early) == datetime(2026, 1, 1, 7, 0, tzinfo=tz).astimezone(
        wa.timezone.utc).replace(tzinfo=None)
    digest = {"digest_mode": "daily", "digest_hour": "09:00"}
    assert ud.hold_until(digest, None, datetime(2026, 1, 1, 8, 45, tzinfo=tz)) is not None
    assert ud.hold_until(digest, None, datetime(2026, 1, 1, 9, 5, tzinfo=tz)) is None


def test_broadcast_with_cluster_reaches_only_cluster_viewers(db, people):
    """클러스터에 묶인 알림은 그 클러스터를 볼 수 있는 사용자에게만 간다(D-101)."""
    from app.models.cluster import Cluster
    from app.models.tenant import ClusterBinding, Tenant, TenantMember

    cluster = Cluster(name=f"{TAG}-c", api_endpoint="https://c:6443")
    tenant = Tenant(name=f"{TAG}-t")
    db.add_all([cluster, tenant])
    db.flush()
    db.add_all([
        TenantMember(tenant_id=tenant.id, user_id=people["lee"].id),
        ClusterBinding(tenant_id=tenant.id, cluster_id=cluster.id, access="read"),
    ])
    db.flush()
    made = un.notify_broadcast(db, type="node_alert", title="NotReady", cluster_id=cluster.id)
    ids = {n.recipient_user_id for n in made}
    assert people["lee"].id in ids
    assert people["park"].id not in ids
