"""GitLab 동기화 설정 — AppSetting ``gitlab.sync``. 토큰은 암호화해 두고 응답에는 저장 여부·만료일만 준다."""
from __future__ import annotations

import re
import ssl
from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services import secret_box

SETTINGS_KEY = "gitlab.sync"
TARGETS = {"metrics": "메트릭", "items": "항목", "groups": "그룹", "schedules": "정기 실행"}
DEFAULTS: dict[str, Any] = {
    "url": "", "project": "", "verify_tls": True, "ca_cert": "", "branch": "cluster/{cluster}", "work_branch": "pep/{cluster}/{time}",
    "targets": list(TARGETS), "approvals": 1, "interval_min": 5, "auto_import": False, "token_encrypted": None, "token_expires_at": None,
}
_BRANCH_RE = re.compile(r"(?!.*(?:\.\.|//|\.lock$))[A-Za-z0-9{][A-Za-z0-9._/{}-]*[A-Za-z0-9}]")


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    src = row.value if row and isinstance(row.value, dict) else {}
    return {k: src.get(k, v) for k, v in DEFAULTS.items()}


def apply_connection(cfg: dict[str, Any], patch: dict[str, Any], defaults: dict[str, Any]) -> None:
    """GitLab 연결 값(주소·프로젝트·토큰·인증서)을 ``cfg`` 에 넣고 검사한다."""
    token = (patch.pop("token", None) or "").strip()
    before = dict(cfg)
    cfg.update({k: v.strip() if isinstance(v, str) else v for k, v in patch.items() if k in defaults})
    cfg["url"] = cfg["url"].rstrip("/")
    cfg["project"] = cfg["project"].strip("/")
    if cfg["url"] and not re.fullmatch(r"https?://[^\s/?#@]+(/[^\s?#@]*)?", cfg["url"]):
        raise ValueError("주소는 https://gitlab.example.com 모양이어야 합니다")
    if cfg["token_encrypted"] and not token:
        if cfg["url"] != before["url"]:
            raise ValueError("주소를 바꾸려면 토큰을 다시 입력하세요 — 저장된 토큰을 다른 서버로 보내지 않습니다")
        if before["verify_tls"] and not cfg["verify_tls"]:
            raise ValueError("인증서 검증을 끄려면 토큰을 다시 입력하세요 — 저장된 토큰을 확인하지 않은 서버로 보내지 않습니다")
    if cfg["ca_cert"]:
        try:
            ssl.create_default_context(cadata=cfg["ca_cert"])
        except (ssl.SSLError, ValueError) as exc:
            raise ValueError("CA 인증서를 읽을 수 없습니다 — PEM 전체를 붙여 넣으세요") from exc
    if token:
        cfg["token_encrypted"], cfg["token_expires_at"] = secret_box.encrypt(token), None


def check_branch(value: str, label: str, needed: set[str]) -> None:
    if not _BRANCH_RE.fullmatch(value) or set(re.findall(r"{(\w*)}", value)) != needed:
        raise ValueError(f"{label} 이름에는 {' 와 '.join('{%s}' % n for n in sorted(needed))} 가 있어야 하고 영문·숫자·. _ - / 만 쓸 수 있습니다")


def save(db: Session, key: str, cfg: dict[str, Any]) -> None:
    row = db.query(AppSetting).filter(AppSetting.key == key).first()
    if row:
        row.value = cfg
    else:
        db.add(AppSetting(key=key, value=cfg))
    db.commit()


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    """``token`` 은 새 값일 때만 온다. 잘못된 값은 화면에 보일 ``ValueError``."""
    cfg = get_settings(db)
    apply_connection(cfg, patch, DEFAULTS)
    check_branch(cfg["branch"], "클러스터 브랜치", {"cluster"})
    check_branch(cfg["work_branch"], "작업 브랜치", {"cluster", "time"})
    if not cfg["targets"]:
        raise ValueError("대상을 하나 이상 고르세요")
    save(db, SETTINGS_KEY, cfg)
    return cfg


def public(cfg: dict[str, Any]) -> dict[str, Any]:
    return {**{k: v for k, v in cfg.items() if k != "token_encrypted"}, "token_saved": bool(cfg["token_encrypted"]),
            "configured": configured(cfg), "target_options": [{"value": k, "label": v} for k, v in TARGETS.items()]}


def configured(cfg: dict[str, Any]) -> bool:
    return bool(cfg["url"] and cfg["project"] and cfg["token_encrypted"])
