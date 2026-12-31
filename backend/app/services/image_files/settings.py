"""이미지 파일 설정 — AppSetting ``image_files.settings`` (UI-First, 「이미지 파일」 ▸ 설정).

``registries`` 는 원본 레지스트리마다 대신 쓸 주소·계정·CA 다. containerd 미러나 노드에만 넣은 레지스트리 계정은
PEP 가 알 수 없으므로 여기 적는다. 암호는 암호화해 두고 화면에는 돌려주지 않는다.
"""
from __future__ import annotations

import re
import ssl
from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services import secret_box

SETTINGS_KEY = "image_files.settings"
# 백업이 맨 위 키만 가리므로(SENSITIVE_JSON_KEYS) 암호는 레지스트리 행이 아니라 여기 {원본: 암호문} 으로 둔다
PASSWORDS = "registry_passwords_encrypted"
DEFAULTS: dict[str, Any] = {"max_image_mb": 2048, "max_file_mb": 50, "registries": []}
REGISTRY: dict[str, Any] = {"host": "", "url": "", "user": "", "password_encrypted": None, "verify_tls": True, "ca_cert": ""}
_HOST = re.compile(r"[A-Za-z0-9.-]+(:\d+)?")
_URL = re.compile(r"https?://[A-Za-z0-9.-]+(:\d+)?(/[A-Za-z0-9._-]+)*")


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    src = row.value if row and isinstance(row.value, dict) else {}
    cfg = {k: src.get(k, v) for k, v in DEFAULTS.items()}
    passwords = src.get(PASSWORDS) or {}
    cfg["registries"] = [{**{k: r.get(k, v) for k, v in REGISTRY.items()}, "password_encrypted": passwords.get(r["host"])}
                         for r in cfg["registries"]]
    return cfg


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    old = {r["host"]: r for r in get_settings(db)["registries"]}
    rows = [_registry(r, old.get(r["host"].strip().lower())) for r in patch["registries"]]
    if len({r["host"] for r in rows}) != len(rows):
        raise ValueError("같은 레지스트리가 두 번 있습니다")
    limits = {"max_image_mb": patch["max_image_mb"], "max_file_mb": patch["max_file_mb"]}
    value = {**limits, "registries": [{k: v for k, v in r.items() if k != "password_encrypted"} for r in rows],
             PASSWORDS: {r["host"]: r["password_encrypted"] for r in rows if r["password_encrypted"]}}
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    db.commit()
    return {**limits, "registries": rows}


def _registry(r: dict[str, Any], old: dict[str, Any] | None) -> dict[str, Any]:
    host, url, user = r["host"].strip().lower(), r["url"].strip().rstrip("/"), r["user"].strip()
    if not _HOST.fullmatch(host):
        raise ValueError(f"레지스트리 '{host}' 를 읽을 수 없습니다 — docker.io, registry.example.com:5000 모양")
    if url and not _URL.fullmatch(url):
        raise ValueError(f"{host} 주소를 읽을 수 없습니다 — https://nexus.example.com/docker-hub 모양")
    ca = r["ca_cert"].strip()
    if ca:
        try:
            ssl.create_default_context(cadata=ca)
        except (ssl.SSLError, ValueError) as e:
            raise ValueError(f"{host} CA 인증서를 읽을 수 없습니다 — PEM 전체를 붙여 넣으세요") from e
    saved = (old or {}).get("password_encrypted")
    encrypted = None
    if user and r["password"]:
        encrypted = secret_box.encrypt(r["password"])
    elif user and saved:
        if url != old["url"] or (old["verify_tls"] and not r["verify_tls"]):
            raise ValueError(f"{host} 주소나 인증서 검증을 바꾸려면 암호를 다시 입력하세요 — 저장된 암호를 다른 서버로 보내지 않습니다")
        encrypted = saved
    return {"host": host, "url": url, "user": user, "password_encrypted": encrypted, "verify_tls": r["verify_tls"], "ca_cert": ca}


def public(cfg: dict[str, Any]) -> dict[str, Any]:
    rows = [{**{k: v for k, v in r.items() if k != "password_encrypted"}, "has_password": bool(r["password_encrypted"])}
            for r in cfg["registries"]]
    return {**cfg, "registries": rows}
