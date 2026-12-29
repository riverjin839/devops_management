"""구축 설정 — AppSetting ``cluster_build.settings``. GitLab 연결(D-321 동기화와 다른 프로젝트), 파일 위치, 점검 조건, 추천 기준,
설치 Job 을 띄우는 실행 클러스터(``runners``, D-351)."""
from __future__ import annotations

import ipaddress
import re
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.models.cluster import Cluster
from app.services.cluster_build import BuildError
from app.services.cluster_build import versions as V
from app.services.gitlab_sync import settings as GS

SETTINGS_KEY = "cluster_build.settings"
DEFAULTS: dict[str, Any] = {
    "url": "", "project": "", "group": "", "verify_tls": True, "ca_cert": "", "token_encrypted": None, "token_expires_at": None,
    "branch": "{cluster}", "work_branch": "pep-build/{cluster}/{time}",
    "inventory_path": "inventory/{cluster}/inventory.ini", "extra_vars_path": "inventory/{cluster}/extravars.yml",
    "approvals": 1, "check_ttl_min": 120, "after_wait_min": 10,
    "versions": V.DEFAULT_VERSIONS, "timeout_min": 240, "log_keep_days": 365,
    # 동시 작업 0 은 노드 수에 맞춘다(plan.forks)
    "forks": 0, "pod_spare_pct": 30, "pods_pool": "10.232.0.0/13, 172.16.0.0/12", "cp_min_cpu": 4, "cp_min_memory_gb": 8,
    "runners": [], "default_runner": "",
}
# 실행 클러스터 1개. ``cluster_id`` 가 비면 PEP 가 떠 있는 클러스터. ``ready`` 는 마지막 준비 확인 {ok, at, error}
RUNNER: dict[str, Any] = {
    "cluster_id": "", "namespace": "pep-build", "image": "quay.io/kubespray/kubespray:{version}", "reporter_image": "", "image_pull_secret": "", "report_url": "",
    "cpu_request": "1", "memory_request": "2Gi", "memory_limit": "4Gi", "node_selector": "", "max_parallel": 1, "ready": None,
}
OWN = "PEP 가 있는 클러스터"
_NAME = re.compile(r"[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?")
_QTY = re.compile(r"\d+(\.\d+)?(m|[KMGT]i?)?")


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    src = row.value if row and isinstance(row.value, dict) else {}
    cfg = {k: src.get(k, v) for k, v in DEFAULTS.items()}
    if not cfg["runners"]:
        # 실행 클러스터가 하나뿐이던 때(v2.52)의 설정
        one = {**{k: src.get(k, v) for k, v in RUNNER.items()}, "cluster_id": src.get("runner_cluster_id", "")}
        cfg["runners"], cfg["default_runner"] = [one], one["cluster_id"]
    return cfg


def runner(cfg: dict[str, Any], cluster_id: Optional[str] = None) -> dict[str, Any]:
    """실행 클러스터 1개의 설정. ``None`` 이면 먼저 골라 둔 것."""
    want = cfg["default_runner"] if cluster_id is None else cluster_id
    got = next((r for r in cfg["runners"] if r["cluster_id"] == want), None)
    if got is None:
        raise BuildError(422, "실행 클러스터가 구축 설정에 없습니다 — 등록 정보에서 다시 고르세요")
    return got


def runner_name(db: Session, cluster_id: str) -> str:
    if not cluster_id:
        return OWN
    cluster = db.get(Cluster, cluster_id)
    return cluster.name if cluster else "지워진 클러스터"


def same_runner(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return all(a[k] == b[k] for k in RUNNER if k != "ready")


def set_ready(db: Session, checked: dict[str, Any], ready: dict[str, Any]) -> None:
    """준비 확인 결과. 확인하는 동안 설정이 바뀌었으면 버린다."""
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).with_for_update().first()
    cfg = get_settings(db)
    if row and any(same_runner(r, checked) for r in cfg["runners"]):
        row.value = {**row.value, "runners": [{**r, "ready": ready} if same_runner(r, checked) else r for r in cfg["runners"]], "default_runner": cfg["default_runner"]}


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
    have = cfg["runners"]
    GS.apply_connection(cfg, patch, DEFAULTS)
    cfg["group"] = cfg["group"].strip("/")
    GS.check_branch(cfg["branch"], "클러스터 브랜치", {"cluster"})
    GS.check_branch(cfg["work_branch"], "작업 브랜치", {"cluster", "time"})
    for key, label in (("inventory_path", "인벤토리"), ("extra_vars_path", "extra vars")):
        if cfg[key] or key == "inventory_path":
            check_path(cfg[key], label)
    try:
        if not [ipaddress.ip_network(p.strip()) for p in cfg["pods_pool"].split(",") if p.strip()]:
            raise ValueError
    except ValueError:
        raise ValueError("파드 대역 후보는 10.232.0.0/13 처럼 쉼표로 나눠 넣으세요") from None
    ids = [r["cluster_id"] for r in cfg["runners"]]
    if not ids or len(set(ids)) != len(ids) or cfg["default_runner"] not in ids:
        raise ValueError("실행 클러스터를 하나 이상, 겹치지 않게 두고 그중 하나를 우선 선택하세요")
    cfg["runners"] = [{**r, "ready": next((o["ready"] for o in have if same_runner(o, r)), None)} for r in cfg["runners"]]
    for r in cfg["runners"]:
        _check_runner(db, r)
    if not cfg["versions"]:
        raise ValueError("Kubespray 버전을 하나 이상 넣으세요")
    for r in cfg["versions"]:
        if not re.fullmatch(r"v\d+\.\d+\.\d+", r["kubespray"]) or not (V.parse(r["k8s_min"]) and V.parse(r["k8s_max"])) \
                or V.parse(r["k8s_min"]) > V.parse(r["k8s_max"]):
            raise ValueError(f"버전 표를 읽을 수 없습니다 — {r['kubespray'][:20]}")
    cfg["versions"] = list(reversed(V.ordered(cfg["versions"])))
    GS.save(db, SETTINGS_KEY, cfg)
    return cfg


def _check_runner(db: Session, r: dict[str, Any]) -> None:
    if r["cluster_id"] and db.get(Cluster, r["cluster_id"]) is None:
        raise ValueError("실행 클러스터로 고른 클러스터가 없습니다")
    if "{version}" not in r["image"]:
        raise ValueError("설치 이미지에는 {version} 이 있어야 합니다")
    if not _NAME.fullmatch(r["namespace"]):
        raise ValueError("네임스페이스는 영문 소문자·숫자·- 만 쓸 수 있습니다")
    if r["report_url"] and not re.fullmatch(r"https?://[^\s?#@]+", r["report_url"]):
        raise ValueError("보고 주소는 http(s):// 로 시작해야 합니다")
    for key in ("cpu_request", "memory_request", "memory_limit"):
        if not _QTY.fullmatch(r[key]):
            raise ValueError(f"자원 값을 읽을 수 없습니다 — {r[key][:20]}")
    node_selector(r["node_selector"])


def check_path(value: str, label: str) -> None:
    if not re.fullmatch(r"(?!/)(?!.*(?:^|/)\.\.(?:/|$))(?!.*//)[A-Za-z0-9._/{}-]+", value) or value.endswith("/"):
        raise ValueError(f"{label} 위치는 저장소 안의 파일 경로여야 합니다 — {value[:80]}")


def public(cfg: dict[str, Any]) -> dict[str, Any]:
    return {**{k: v for k, v in cfg.items() if k != "token_encrypted"}, "token_saved": bool(cfg["token_encrypted"]),
            "configured": bool(cfg["url"] and (cfg["project"] or cfg["group"]) and cfg["token_encrypted"])}
