"""계정 잠금 — 연속 비밀번호 실패 N회(기본 5)면 잠그고, 등록 메일 6자리 인증번호나 관리자가 푼다.

`login_rate_limiter`(Redis 15분 임시 차단)와 다른 점:
- DB(`users.locked_at`)에 남아 풀어 줄 때까지 유지된다(시간이 지나도 저절로 풀리지 않음).
- 요청 IP 가 담당자 명부에 등록된 그 사람의 IP(`users.ip`)와 같으면 실패를 세지도, 잠그지도 않는다.
  이미 다른 IP 에서 잠긴 계정이라도 등록 IP 에서는 비밀번호 확인을 받는다 — 남이 일부러 틀려서
  자리에 앉은 본인을 잠가 버리지 못하게. 등록 IP 에서의 무차별 대입은 IP 단위 제한(5분 20회)이 막는다.
- 로컬 비밀번호가 있는 계정만 대상이다(LDAP·SSO 전용 계정은 비밀번호를 그쪽에서 확인한다).

정책 값은 AppSetting ``auth.lockout`` 에 두고 Settings ▸ 접근 제어 ▸ "계정 잠금 정책" 에서 고친다(UI-First).
인증번호는 해시만 저장하고, 메일 본문은 알림 발송 이력(`notification_logs`)에 남기지 않는다.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from typing import Any

from app.config import settings

logger = logging.getLogger("k8s_monitor.account_lockout")

SETTINGS_KEY = "auth.lockout"
DEFAULT_POLICY: dict[str, Any] = {
    "enabled": True,
    "max_failures": 5,          # 이 횟수만큼 연속으로 틀리면 잠금
    "same_ip_exempt": True,     # 요청 IP = 등록 IP 이면 잠그지 않음
    "code_ttl_minutes": 10,     # 인증번호 유효 시간
    "resend_seconds": 60,       # 재발송 간격
    "code_max_attempts": 5,     # 인증번호 입력 허용 횟수(넘으면 그 번호는 무효)
}
_BOUNDS = {
    "max_failures": (3, 20),
    "code_ttl_minutes": (1, 60),
    "resend_seconds": (10, 600),
    "code_max_attempts": (1, 10),
}

LOCKED_MESSAGE = "비밀번호를 여러 번 틀려 계정이 잠겼습니다."


def _now() -> datetime:
    return datetime.utcnow()


# ── 정책 ─────────────────────────────────────────────────────────────────────


def get_policy(db) -> dict[str, Any]:
    out = dict(DEFAULT_POLICY)
    try:
        from app.models.app_setting import AppSetting

        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
        val = row.value if row is not None and isinstance(row.value, dict) else {}
    except Exception:  # noqa: BLE001 — 설정을 못 읽어도 기본 정책으로 로그인은 된다
        db.rollback()
        val = {}
    for k in DEFAULT_POLICY:
        if k in val:
            out[k] = val[k]
    return _normalize(out)


def _normalize(p: dict[str, Any]) -> dict[str, Any]:
    out = dict(DEFAULT_POLICY)
    out["enabled"] = bool(p.get("enabled", True))
    out["same_ip_exempt"] = bool(p.get("same_ip_exempt", True))
    for k, (lo, hi) in _BOUNDS.items():
        try:
            v = int(p.get(k, DEFAULT_POLICY[k]))
        except (TypeError, ValueError):
            v = DEFAULT_POLICY[k]
        out[k] = max(lo, min(hi, v))
    return out


def set_policy(db, data: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    cur = get_policy(db)
    cur.update({k: data[k] for k in DEFAULT_POLICY if k in data})
    cur = _normalize(cur)
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=cur))
    else:
        row.value = cur
    db.commit()
    return cur


def bounds() -> dict[str, list[int]]:
    return {k: [lo, hi] for k, (lo, hi) in _BOUNDS.items()}


# ── 판정 ─────────────────────────────────────────────────────────────────────


def applies(policy: dict[str, Any], user) -> bool:
    """이 계정이 잠금 대상인가 — 정책이 켜져 있고 로컬 비밀번호가 있는 계정."""
    return bool(policy.get("enabled")) and user is not None and bool(getattr(user, "hashed_password", None))


def is_registered_ip(user, ip: str | None) -> bool:
    reg = (getattr(user, "ip", None) or "").strip()
    return bool(reg) and bool(ip) and reg == (ip or "").strip()


def is_exempt(policy: dict[str, Any], user, ip: str | None) -> bool:
    return bool(policy.get("same_ip_exempt")) and is_registered_ip(user, ip)


def is_locked(user) -> bool:
    return getattr(user, "locked_at", None) is not None


def mask_email(email: str | None) -> str | None:
    e = (email or "").strip()
    if "@" not in e:
        return None
    local, domain = e.split("@", 1)
    head = local[:2] if len(local) > 2 else local[:1]
    return f"{head}***@{domain}"


def locked_detail(user) -> dict[str, Any]:
    """423 응답 본문 — 로그인 화면이 잠금 안내와 인증번호 받기를 그린다."""
    masked = mask_email(getattr(user, "email", None))
    return {
        "code": "account_locked",
        "message": LOCKED_MESSAGE,
        "email_masked": masked,
        "can_email": masked is not None,
    }


def register_failure(db, user, ip: str, policy: dict[str, Any]) -> dict[str, Any]:
    """비밀번호 실패 1회 — 커밋까지 한다. 반환: {counted, locked_now, count, remaining, exempt}."""
    if is_exempt(policy, user, ip):
        return {"counted": False, "locked_now": False, "count": user.failed_login_count or 0,
                "remaining": None, "exempt": True}
    user.failed_login_count = (user.failed_login_count or 0) + 1
    locked_now = False
    if user.failed_login_count >= policy["max_failures"] and not is_locked(user):
        user.locked_at = _now()
        user.locked_ip = (ip or "")[:64] or None
        locked_now = True
    db.commit()
    remaining = max(0, policy["max_failures"] - user.failed_login_count)
    return {"counted": True, "locked_now": locked_now, "count": user.failed_login_count,
            "remaining": remaining, "exempt": False}


def _clear(user) -> None:
    user.failed_login_count = 0
    user.locked_at = None
    user.locked_ip = None
    user.unlock_code_hash = None
    user.unlock_code_expires_at = None
    user.unlock_code_attempts = 0


def register_success(db, user) -> None:
    """로그인 성공 — 실패 횟수·잠금(등록 IP 에서 풀린 경우)·남은 인증번호를 지운다."""
    if (user.failed_login_count or 0) == 0 and not is_locked(user) and not user.unlock_code_hash:
        return
    _clear(user)
    db.commit()


def unlock(db, user) -> dict[str, Any]:
    """관리자 잠금 해제. 반환: 해제 전 상태 스냅샷(감사 기록용)."""
    before = {
        "was_locked": is_locked(user),
        "locked_at": user.locked_at.isoformat() if user.locked_at else None,
        "locked_ip": user.locked_ip,
        "failed_login_count": user.failed_login_count or 0,
        "code_invalidated": bool(user.unlock_code_hash),
    }
    _clear(user)
    db.commit()
    return before


# ── 인증번호 ─────────────────────────────────────────────────────────────────


def _hash_code(user_id: str, code: str) -> str:
    key = (settings.secret_key or "").encode()
    return hmac.new(key, f"{user_id}:{code}".encode(), hashlib.sha256).hexdigest()


class UnlockError(Exception):
    def __init__(self, code: str, detail: str, status_code: int = 400):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.status_code = status_code


def _email_channel(db):
    """메일 발송 채널 — 개인 알림 발송 설정(`user_notify.delivery`)의 메일 채널, 없으면 켜진 메일 채널 하나,
    그것도 없으면 환경변수 SMTP(설정돼 있을 때). 저장하지 않는 임시 채널 객체를 돌려준다."""
    from app.models.notification_channel import NotificationChannel, NotificationChannelType
    from app.services.user_notify_delivery import get_delivery_settings

    ch = None
    try:
        cid = get_delivery_settings(db).get("email_channel_id")
        if cid:
            ch = db.query(NotificationChannel).filter(NotificationChannel.id == cid).first()
        if ch is None:
            ch = (
                db.query(NotificationChannel)
                .filter(NotificationChannel.channel_type == NotificationChannelType.email,
                        NotificationChannel.enabled.is_(True))
                .first()
            )
    except Exception:  # noqa: BLE001
        db.rollback()
        ch = None
    if ch is None and settings.smtp_host:
        ch = NotificationChannel(name="env-smtp", channel_type=NotificationChannelType.email, config={})
    return ch


def _send_code_mail(db, user, code: str, ttl_minutes: int) -> tuple[bool, str | None]:
    from app.services.notifier import EmailChannel

    ch = _email_channel(db)
    if ch is None:
        return False, "메일 발송 채널이 설정되지 않아 인증번호를 보낼 수 없습니다. 관리자에게 잠금 해제를 요청하세요."
    subject = "[PEP] 계정 잠금 해제 인증번호"
    body = (
        f"{user.display_name or user.username} 님,\n\n"
        f"PEP 계정({user.username})의 잠금 해제 인증번호는 {code} 입니다.\n"
        f"{ttl_minutes:,}분 안에 로그인 화면에 입력하세요.\n\n"
        "본인이 요청하지 않았다면 이 메일을 무시하고 관리자에게 알려 주세요."
    )
    try:
        # send_via_channel 을 쓰지 않는다 — 발송 이력(notification_logs)에 인증번호 본문이 남지 않게.
        status, err = EmailChannel(ch, {"to": [user.email]}).send(subject, body)
    except Exception as exc:  # noqa: BLE001
        status, err = "failed", str(exc)[:300]
    if status != "sent":
        logger.warning("unlock code mail failed for %s: %s", user.username, err)
        return False, "인증번호 메일을 보내지 못했습니다. 관리자에게 잠금 해제를 요청하세요."
    return True, None


def issue_code(db, user, policy: dict[str, Any]) -> dict[str, Any]:
    """잠긴 계정에 6자리 인증번호를 만들어 등록 메일로 보낸다."""
    if not is_locked(user):
        raise UnlockError("not_locked", "잠긴 계정이 아닙니다. 로그인 화면에서 다시 로그인하세요.")
    if not mask_email(user.email):
        raise UnlockError("no_email", "등록된 메일이 없어 인증번호를 보낼 수 없습니다. 관리자에게 잠금 해제를 요청하세요.")
    now = _now()
    if user.unlock_code_sent_at is not None:
        wait = policy["resend_seconds"] - int((now - user.unlock_code_sent_at).total_seconds())
        if wait > 0:
            raise UnlockError("resend_wait", f"{wait}초 뒤에 다시 보낼 수 있습니다.", 429)
    code = f"{secrets.randbelow(1_000_000):06d}"
    ok, err = _send_code_mail(db, user, code, policy["code_ttl_minutes"])
    if not ok:
        raise UnlockError("mail_failed", err or "메일 발송 실패", 503)
    user.unlock_code_hash = _hash_code(user.id, code)
    user.unlock_code_expires_at = now + timedelta(minutes=policy["code_ttl_minutes"])
    user.unlock_code_sent_at = now
    user.unlock_code_attempts = 0
    db.commit()
    return {
        "email_masked": mask_email(user.email),
        "expires_in_seconds": policy["code_ttl_minutes"] * 60,
        "resend_after_seconds": policy["resend_seconds"],
    }


def verify_code(db, user, code: str, policy: dict[str, Any]) -> None:
    """맞으면 잠금을 푼다(커밋). 틀리면 UnlockError — 남은 시도 횟수를 알려 준다."""
    if not is_locked(user):
        raise UnlockError("not_locked", "잠긴 계정이 아닙니다. 로그인 화면에서 다시 로그인하세요.")
    if not user.unlock_code_hash or user.unlock_code_expires_at is None:
        raise UnlockError("no_code", "먼저 인증번호를 메일로 받으세요.")
    if _now() > user.unlock_code_expires_at:
        user.unlock_code_hash = None
        db.commit()
        raise UnlockError("expired", "인증번호 유효 시간이 지났습니다. 다시 받으세요.")
    code = (code or "").strip()
    if not (len(code) == 6 and code.isdigit()) or not hmac.compare_digest(
        user.unlock_code_hash, _hash_code(user.id, code)
    ):
        user.unlock_code_attempts = (user.unlock_code_attempts or 0) + 1
        left = policy["code_max_attempts"] - user.unlock_code_attempts
        if left <= 0:
            user.unlock_code_hash = None
            user.unlock_code_expires_at = None
            db.commit()
            raise UnlockError("too_many_attempts", "인증번호를 여러 번 틀려 무효가 됐습니다. 다시 받으세요.")
        db.commit()
        raise UnlockError("invalid_code", f"인증번호가 맞지 않습니다. (남은 시도 {left}회)")
    _clear(user)
    db.commit()
