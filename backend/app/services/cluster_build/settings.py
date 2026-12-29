"""구축 설정 — AppSetting ``cluster_build.settings``. GitLab 연결(D-321 동기화와 다른 프로젝트), 파일 위치, 점검 조건, 설치 Job."""
from __future__ import annotations

import re
from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services.cluster_build import versions as V
from app.services.gitlab_sync import settings as GS

SETTINGS_KEY = "cluster_build.settings"
DEFAULTS: dict[str, Any] = {
    "url": "", "project": "", "group": "", "verify_tls": True, "ca_cert": "", "token_encrypted": None, "token_expires_at": None,
    "branch": "{cluster}", "work_branch": "pep-build/{cluster}/{time}",
    "inventory_path": "inventory/{cluster}/inventory.ini", "extra_vars_path": "inventory/{cluster}/extravars.yml",
    "approvals": 1, "check_ttl_min": 120, "after_wait_min": 10,
    "versions": V.DEFAULT_VERSIONS,
    "image": "quay.io/kubespray/kubespray:{version}", "reporter_image": "", "image_pull_secret": "",
    # 비우면 PEP 가 떠 있는 클러스터. 다른 등록 클러스터를 고르면 그 클러스터에 Job 을 띄운다
    "runner_cluster_id": "", "namespace": "pep-build", "report_url": "",
    "cpu_request": "1", "memory_request": "2Gi", "memory_limit": "4Gi", "node_selector": "",
    "timeout_min": 240, "max_parallel": 1, "log_keep_days": 365,
}
_NAME = re.compile(r"[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?")
_QTY = re.compile(r"\d+(\.\d+)?(m|[KMGT]i?)?")


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    src = row.value if row and isinstance(row.value, dict) else {}
    return {k: src.get(k, v) for k, v in DEFAULTS.items()}


def node_selector(text: str) -> dict[str, str]:
    out = {}
    for part in (p.strip() for p in text.replace("\n", ",").split(",")):
        if part:
            k, sep, v = part.partition("=")
            if not sep or not k.strip():
                raise ValueError(f"노드 고르기는 라벨=값 모양이어야 합니다 — {part[:60]}")
            out[k.strip()] = v.strip()
    return out


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    cfg = get_settings(db)
    GS.apply_connection(cfg, patch, DEFAULTS)
    cfg["group"] = cfg["group"].strip("/")
    GS.check_branch(cfg["branch"], "클러스터 브랜치", {"cluster"})
    GS.check_branch(cfg["work_branch"], "작업 브랜치", {"cluster", "time"})
    for key, label in (("inventory_path", "인벤토리"), ("extra_vars_path", "extra vars")):
        if cfg[key] or key == "inventory_path":
            check_path(cfg[key], label)
    if "{version}" not in cfg["image"]:
        raise ValueError("설치 이미지에는 {version} 이 있어야 합니다")
    if not _NAME.fullmatch(cfg["namespace"]):
        raise ValueError("네임스페이스는 영문 소문자·숫자·- 만 쓸 수 있습니다")
    if cfg["report_url"] and not re.fullmatch(r"https?://[^\s?#@]+", cfg["report_url"]):
        raise ValueError("보고 주소는 http(s):// 로 시작해야 합니다")
    for key in ("cpu_request", "memory_request", "memory_limit"):
        if not _QTY.fullmatch(cfg[key]):
            raise ValueError(f"자원 값을 읽을 수 없습니다 — {cfg[key][:20]}")
    node_selector(cfg["node_selector"])
    if not cfg["versions"]:
        raise ValueError("Kubespray 버전을 하나 이상 넣으세요")
    for r in cfg["versions"]:
        if not re.fullmatch(r"v\d+\.\d+\.\d+", r["kubespray"]) or not (V.parse(r["k8s_min"]) and V.parse(r["k8s_max"])) \
                or V.parse(r["k8s_min"]) > V.parse(r["k8s_max"]):
            raise ValueError(f"버전 표를 읽을 수 없습니다 — {r['kubespray'][:20]}")
    cfg["versions"] = list(reversed(V.ordered(cfg["versions"])))
    GS.save(db, SETTINGS_KEY, cfg)
    return cfg


def check_path(value: str, label: str) -> None:
    if not re.fullmatch(r"(?!/)(?!.*(?:^|/)\.\.(?:/|$))(?!.*//)[A-Za-z0-9._/{}-]+", value) or value.endswith("/"):
        raise ValueError(f"{label} 위치는 저장소 안의 파일 경로여야 합니다 — {value[:80]}")


def public(cfg: dict[str, Any]) -> dict[str, Any]:
    return {**{k: v for k, v in cfg.items() if k != "token_encrypted"}, "token_saved": bool(cfg["token_encrypted"]),
            "configured": bool(cfg["url"] and (cfg["project"] or cfg["group"]) and cfg["token_encrypted"])}
