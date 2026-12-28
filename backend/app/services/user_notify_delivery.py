"""개인 알림 외부 채널(메일 · 메신저 웹훅) 발송 — Celery Beat `user-notify-delivery`(매분).

흐름: `create_notification` 이 `external_status=pending` + `external_channels=[email|webhook]` 으로
저장 → 여기서 사용자 설정(즉시/하루 요약, 방해 금지 시간)에 맞춰 관리자가 지정한 채널로 보낸다.

- 채널은 관리자가 Settings(알림 화면 '발송 채널') 에서 고른다(AppSetting `user_notify.delivery`):
  메일 = email 형 `NotificationChannel`(SMTP 설정 재사용, 받는 사람만 사용자 메일로 바꿈),
  메신저 = webhook 형 채널(사내 메신저 게이트웨이 — 본문에 받는 사람 username·사번·메일을 함께 보냄).
- 방해 금지 시간에는 보류했다가 끝나면 보낸다. 하루 요약은 지정 시각 이후 하루 한 번 묶어 보낸다.
- 위험 알림(`urgent`)은 방해 금지·하루 요약을 기다리지 않고 바로 보낸다(사용자가 끌 수 있다).
- 실패한 채널만 `RETRY_AFTER` 간격으로 다시 보내고, 끝까지 실패하면 `external_status=failed` + 사유로 남긴다
  (발송 이력은 `notification_logs`).
- fail-safe — 어떤 예외도 Beat 태스크 밖으로 올리지 않는다.

중복 발송 방지 · 보류 처리
- 대기 건은 `FOR UPDATE SKIP LOCKED` 로 골라 `sending` + 점유 기한(`external_next_at`)으로 바꾸고 바로
  커밋한다(점유). 채널이 느려 실행이 1분을 넘겨도 다음 실행은 점유된 건을 건너뛴다. 워커가 죽어 점유가
  풀리지 않으면 기한(`CLAIM_LEASE`)이 지난 뒤 다시 집는다.
- 방해 금지·하루 요약으로 보류한 건은 `pending` + 다음 시도 시각으로 돌려놓아 그때까지 조회에서 빠진다
  — 보류 건이 오래된 순 배치를 차지해 다른 사람의 알림을 막지 않는다. 설정 변경을 반영하도록 보류는
  최대 `HOLD_RECHECK` 마다 다시 판정한다.
- 하루 요약은 그 사용자의 보류 건을 배치와 상관없이 모두 묶는다(배치에서 잘린 건이 다음 날로 밀리지 않게).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func

from app.services.user_notify import EVENT_CATALOG, effective_prefs
from app.services.work_alarms import service_tz

logger = logging.getLogger(__name__)

DELIVERY_KEY = "user_notify.delivery"
DEFAULT_DELIVERY = {
    "enabled": True,
    "email_channel_id": None,
    "webhook_channel_id": None,
    # 메일·메신저 본문의 링크 앞에 붙일 PEP 주소(예: https://pep.example.com). 비우면 경로만.
    "app_base_url": "",
}
BATCH_LIMIT = 500
# 점유 기한 — 이 시간 안에 끝나지 않은 `sending` 은 워커가 죽은 것으로 보고 다시 집는다.
CLAIM_LEASE = timedelta(minutes=10)
# 실패한 뒤 다시 보내기까지 — 다 쓰면 실패로 끝낸다.
RETRY_AFTER = tuple(timedelta(minutes=m) for m in (1, 5, 15, 60))
# 보류 건을 다시 판정하는 최대 간격(사용자가 방해 금지·요약 설정을 바꿨을 때 반영되도록).
HOLD_RECHECK = timedelta(minutes=30)
# 하루 요약 본문에 넣는 최대 줄 수 — 넘치면 '외 N건'.
DIGEST_MAX_LINES = 100
# 방해 금지·요약 대기 중이라도 이보다 오래된 건 버린다(며칠 묵은 알림을 한꺼번에 쏟지 않게).
MAX_PENDING_AGE = timedelta(days=3)


def get_delivery_settings(db) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == DELIVERY_KEY).first()
    val = row.value if row is not None and isinstance(row.value, dict) else {}
    out = dict(DEFAULT_DELIVERY)
    out.update({k: val.get(k) for k in DEFAULT_DELIVERY if k in val})
    return out


def set_delivery_settings(db, data: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    cur = get_delivery_settings(db)
    for k in DEFAULT_DELIVERY:
        if k in data:
            cur[k] = data[k]
    cur["enabled"] = bool(cur.get("enabled"))
    for k in ("email_channel_id", "webhook_channel_id"):
        cur[k] = str(cur[k]) if cur.get(k) else None
    cur["app_base_url"] = (cur.get("app_base_url") or "").strip().rstrip("/")
    row = db.query(AppSetting).filter(AppSetting.key == DELIVERY_KEY).first()
    if row is None:
        db.add(AppSetting(key=DELIVERY_KEY, value=cur))
    else:
        row.value = cur
    db.commit()
    return cur


def _hm(v: str | None) -> tuple[int, int] | None:
    try:
        h, m = (v or "").split(":")
        h, m = int(h), int(m)
        if 0 <= h < 24 and 0 <= m < 60:
            return h, m
    except (ValueError, AttributeError):
        pass
    return None


def in_quiet_hours(prefs: dict[str, Any], local_now: datetime) -> bool:
    s, e = _hm(prefs.get("quiet_start")), _hm(prefs.get("quiet_end"))
    if not s or not e or s == e:
        return False
    cur = (local_now.hour, local_now.minute)
    if s < e:
        return s <= cur < e
    return cur >= s or cur < e  # 자정을 넘는 구간(22:00~07:00)


def digest_due(prefs: dict[str, Any], last_digest_at: datetime | None, local_now: datetime) -> bool:
    hm = _hm(prefs.get("digest_hour")) or (9, 0)
    if (local_now.hour, local_now.minute) < hm:
        return False
    if last_digest_at is None:
        return True
    last_local = last_digest_at.replace(tzinfo=timezone.utc).astimezone(local_now.tzinfo)
    return last_local.date() < local_now.date()


def _link(base: str, link: str | None) -> str:
    if not link:
        return ""
    return f"{base}{link}" if base else link


def next_local_time(hm: tuple[int, int], local_now: datetime) -> datetime:
    """local_now 이후 처음 오는 HH:MM(서비스 시간대) → UTC-naive."""
    cand = local_now.replace(hour=hm[0], minute=hm[1], second=0, microsecond=0)
    if cand <= local_now:
        cand += timedelta(days=1)
    return cand.astimezone(timezone.utc).replace(tzinfo=None)


def hold_until(prefs: dict[str, Any], last_digest_at: datetime | None, local_now: datetime) -> datetime | None:
    """지금 보내면 안 되는 사용자면 다음 시도 시각(UTC-naive), 보내도 되면 None."""
    now_utc = local_now.astimezone(timezone.utc).replace(tzinfo=None)
    cap = now_utc + HOLD_RECHECK
    if in_quiet_hours(prefs, local_now):
        return min(next_local_time(_hm(prefs.get("quiet_end")) or (0, 0), local_now), cap)
    if prefs.get("digest_mode") == "daily" and not digest_due(prefs, last_digest_at, local_now):
        return min(next_local_time(_hm(prefs.get("digest_hour")) or (9, 0), local_now), cap)
    return None


def _claim(db, now: datetime, *, user_id=None) -> list:
    """보낼 건을 골라 `sending` 으로 점유하고 커밋한다(다른 실행과 겹치지 않게).

    `user_id` 를 주면 그 사용자의 보류 건(`pending`)을 다음 시도 시각과 상관없이 모두 — 하루 요약용.
    """
    from sqlalchemy import or_

    from app.models.user_notification import UserNotification as N

    q = db.query(N)
    if user_id is None:
        q = q.filter(
            N.external_status.in_(("pending", "sending")),
            or_(N.external_next_at.is_(None), N.external_next_at <= now),
        ).order_by(N.created_at.asc()).limit(BATCH_LIMIT)
    else:
        q = q.filter(N.external_status == "pending", N.recipient_user_id == user_id).order_by(N.created_at.asc())
    rows = q.with_for_update(skip_locked=True).all()
    for n in rows:
        n.external_status = "sending"
        n.external_next_at = now + CLAIM_LEASE
    db.commit()
    return rows


def _send(db, channel, kind: str, user, subject: str, body: str, link: str) -> tuple[str, str | None]:
    from app.services.notifier import send_via_channel

    if kind == "email":
        if not user.email:
            return "skipped", "사용자 메일 주소 없음"
        override = {"to": [user.email]}
    else:
        override = {"template": None, "extra_payload": {
            "recipient": user.username, "employee_id": user.employee_id, "email": user.email,
            "display_name": user.display_name, "link": link,
        }}
    log = send_via_channel(db, channel, subject, body, config_override=override)
    return log.status, log.error


def deliver_pending(db, now_utc: datetime | None = None) -> dict[str, int]:
    """대기 중인 외부 발송을 처리한다. 반환: 처리 결과별 건수."""
    from app.models.notification_channel import NotificationChannel
    from app.models.user import User
    from app.models.user_notification import UserNotification, UserNotificationPref

    counts = {"sent": 0, "failed": 0, "skipped": 0, "held": 0, "retry": 0}
    now = now_utc or datetime.utcnow()
    local_now = now.replace(tzinfo=timezone.utc).astimezone(service_tz())
    cfg = get_delivery_settings(db)
    pending = _claim(db, now)
    if not pending:
        return counts

    def _finish(n, status: str, error: str | None = None):
        if n.external_sent_at:  # 한 채널로라도 나갔으면 보낸 알림이다 — 못 보낸 채널은 사유로 남는다
            status = "sent"
        n.external_status = status
        n.external_error = error
        n.external_next_at = None
        counts[status] += 1

    def _settle(rows, results: dict[str, tuple[str, str | None]]) -> bool:
        """채널별 결과를 알림에 적는다. 다시 보낼 것이 남았으면 True."""
        again = False
        for n in rows:
            mine = {k: results[k] for k in (n.external_channels or []) if k in results}
            failed = [k for k, (s, _) in mine.items() if s == "failed"]
            if any(s == "sent" for s, _ in mine.values()):
                n.external_sent_at = now
            error = "; ".join(e for s, e in mine.values() if e and (s == "failed" or not failed))[:500] or None
            if failed and n.external_attempts < len(RETRY_AFTER):
                n.external_status, n.external_error = "pending", error
                n.external_next_at = now + RETRY_AFTER[n.external_attempts]
                n.external_channels = failed
                n.external_attempts += 1
                counts["retry"] += 1
                again = True
            else:
                no_channel = None if n.external_sent_at else "이 알림의 채널이 지정되지 않음"
                _finish(n, "failed" if failed else "skipped", error or no_channel)
        return again

    def _deliver(user, kinds, compose, link: str) -> dict[str, tuple[str, str | None]]:
        results: dict[str, tuple[str, str | None]] = {}
        for kind in kinds:
            ch = channels.get(kind)
            if ch is None:
                continue
            try:
                results[kind] = _send(db, ch, kind, user, *compose(kind), link)
            except Exception as e:  # noqa: BLE001
                results[kind] = ("failed", str(e)[:300])
        return results

    def _deliver_each(user, rows) -> None:
        for n in rows:
            link = _link(base, n.link)
            message = f"[PEP] {n.title}", (n.body or "") + (f"\n{link}" if link else "")
            _settle([n], _deliver(user, n.external_channels or [], lambda _kind: message, link))
            db.commit()  # 한 건씩 확정 — 도중에 죽어도 이미 보낸 건은 다시 보내지 않는다

    def _hold(rows, until: datetime):
        for n in rows:
            n.external_status = "pending"
            n.external_next_at = until
        counts["held"] += len(rows)

    def _expired(n) -> bool:
        return bool(n.created_at and now - n.created_at > MAX_PENDING_AGE)

    channels: dict[str, Any] = {}
    if cfg.get("enabled"):
        for kind, key in (("email", "email_channel_id"), ("webhook", "webhook_channel_id")):
            cid = cfg.get(key)
            if cid:
                ch = db.query(NotificationChannel).filter(NotificationChannel.id == cid).first()
                if ch is not None and ch.enabled:
                    channels[kind] = ch

    by_user: dict[Any, list] = {}
    for n in pending:
        if n.recipient_user_id is None:
            _finish(n, "skipped", "받는 사람을 사용자로 특정할 수 없음")
        elif _expired(n):
            _finish(n, "skipped", "보류 기간 초과")
        elif not channels:
            _finish(n, "skipped", "관리자가 발송 채널을 지정하지 않음" if cfg.get("enabled") else "외부 발송 꺼짐")
        else:
            by_user.setdefault(n.recipient_user_id, []).append(n)
    db.commit()

    base = cfg.get("app_base_url") or ""
    for uid, rows in by_user.items():
        user = db.query(User).filter(User.id == uid).first()
        if user is None or not user.is_active:
            for n in rows:
                _finish(n, "skipped", "비활성 사용자")
            db.commit()
            continue
        pref_row = db.query(UserNotificationPref).filter(UserNotificationPref.user_id == uid).first()
        prefs = effective_prefs(pref_row)
        if prefs["urgent_now"]:
            _deliver_each(user, [n for n in rows if n.urgent])
            rows = [n for n in rows if not n.urgent]
            if not rows:
                continue
        until = hold_until(prefs, pref_row.last_digest_at if pref_row else None, local_now)
        if until is not None:
            _hold(rows, until)
            db.commit()
            continue
        if prefs["digest_mode"] == "daily":
            retry_at = db.query(func.min(UserNotification.external_next_at)).filter(
                UserNotification.recipient_user_id == uid, UserNotification.external_status == "pending",
                UserNotification.external_attempts > 0, UserNotification.external_next_at > now).scalar()
            if retry_at:  # 못 보낸 요약이 다시 나갈 때 함께 묶는다
                _hold(rows, retry_at)
                db.commit()
                continue
            # 배치에서 잘렸거나 보류 중인 이 사용자의 나머지 건도 함께 묶는다.
            seen = {n.id for n in rows}
            for n in _claim(db, now, user_id=uid):
                if n.id in seen:
                    continue
                if _expired(n):
                    _finish(n, "skipped", "보류 기간 초과")
                else:
                    rows.append(n)
            kinds = sorted({k for n in rows for k in (n.external_channels or [])})

            def _digest(kind: str) -> tuple[str, str]:
                mine = [n for n in rows if kind in (n.external_channels or [])]
                lines = [f"- [{EVENT_CATALOG.get(n.type, {}).get('label', n.type)}] {n.title}"
                         + (f" — {n.body}" if n.body else "")
                         + (f"\n  {_link(base, n.link)}" if n.link else "") for n in mine[:DIGEST_MAX_LINES]]
                if len(mine) > DIGEST_MAX_LINES:
                    lines.append(f"- 외 {len(mine) - DIGEST_MAX_LINES:,}건 — 알림 화면에서 확인")
                return f"[PEP] 알림 요약 {len(mine):,}건", "\n".join(lines)

            if _settle(rows, _deliver(user, kinds, _digest, _link(base, "/notifications"))):
                db.commit()  # 오늘 요약을 보낸 것으로 치지 않는다 — 그러면 다시 보내기가 내일로 밀린다
                continue
            if pref_row is None:
                pref_row = UserNotificationPref(user_id=uid, prefs={})
                db.add(pref_row)
            pref_row.last_digest_at = now
            db.commit()
            continue
        _deliver_each(user, rows)
    db.commit()
    return counts
