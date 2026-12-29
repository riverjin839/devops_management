"""부하 시험 설정 — AppSetting ``load_test.settings``. 도구 이미지, 네임스페이스, etcd 인증서 위치, 강도별 값."""
from __future__ import annotations

import copy
import re
from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting
from app.services.load_test import catalog as CAT

SETTINGS_KEY = "load_test.settings"
DEFAULTS: dict[str, Any] = {
    "namespace": "pep-bench", "image_pull_secret": "", "step_timeout_min": 20, "start_timeout_min": 5,
    "fio_image": "xridge/fio:latest", "iperf_image": "networkstatic/iperf3:latest", "etcd_image": "gcr.io/etcd-development/etcd:v3.5.21",
    "kubestr_image": "ghcr.io/kastenhq/kubestr:v0.4.49", "burner_image": "quay.io/kube-burner/kube-burner:v2.9.0",
    # 클러스터 부하가 띄우는 파드 — 노드에 이미 있는 이미지면 pull 시간이 섞이지 않는다
    "load_pod_image": "registry.k8s.io/pause:3.10",
    # 남은 파드 자리의 이만큼까지만 부하 파드를 띄운다
    "load_max_percent": 80,
    # etcd 디스크 시험이 파일을 쓰는 노드 디렉터리 — etcd 데이터와 같은 디스크여야 뜻이 있다
    "etcd_disk_dir": "/var/lib/pep-bench",
    # auto: kube-system 에 etcd 파드가 있으면 kubeadm, 없으면 kubespray(호스트 서비스)
    "etcd_layout": "auto", "etcd_endpoint": "https://127.0.0.1:2379",
    "kubeadm_cert_dir": "/etc/kubernetes/pki/etcd", "kubeadm_cacert": "ca.crt", "kubeadm_cert": "healthcheck-client.crt", "kubeadm_key": "healthcheck-client.key",
    "kubespray_cert_dir": "/etc/ssl/etcd/ssl", "kubespray_cacert": "ca.pem", "kubespray_cert": "admin-{node}.pem", "kubespray_key": "admin-{node}-key.pem",
}
_NAME = re.compile(r"[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?")


def get_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    src = row.value if row and isinstance(row.value, dict) else {}
    out = {k: src.get(k, v) for k, v in DEFAULTS.items()}
    levels = copy.deepcopy(CAT.LEVEL_DEFAULTS)
    for kind, by_level in (src.get("levels") or {}).items():
        for level, values in by_level.items():
            if kind in levels and level in levels[kind]:
                levels[kind][level].update({k: v for k, v in values.items() if k in levels[kind][level]})
    out["levels"] = levels
    return out


def coerce_params(kind: str, base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    """화면에서 글로 온 값을 기본값의 타입으로 바꾸고 범위를 본다."""
    out = dict(base)
    for key, raw in patch.items():
        if key not in base:
            raise ValueError(f"모르는 값 — {key[:30]}")
        label = CAT.PARAM_LABELS[kind][key]
        if key == "load":
            if str(raw) not in ("s", "m", "l", "xl"):
                raise ValueError(f"{label} 은(는) s·m·l·xl 중 하나입니다")
            out[key] = str(raw)
            continue
        try:
            value = int(str(raw).strip())
        except ValueError as e:
            raise ValueError(f"{label} 은(는) 숫자여야 합니다") from e
        low = 0 if key == "service" else 1
        if not low <= value <= 100_000:
            raise ValueError(f"{label} 은(는) {low}~100000 입니다")
        out[key] = value
    if "size_gb" in out and out["size_gb"] >= out["pvc_gb"]:
        raise ValueError("시험 파일은 PVC 보다 작아야 합니다")
    if kind == "storage_check" and out["pvc_gb"] < 10:
        raise ValueError("kubestr 는 2GB 파일을 4개 씁니다 — PVC 는 10 GiB 이상이어야 합니다")
    return out


def set_settings(db: Session, patch: dict[str, Any], levels: list[dict[str, Any]]) -> dict[str, Any]:
    cfg = get_settings(db)
    cfg.update({k: v.strip() if isinstance(v, str) else v for k, v in patch.items() if k in DEFAULTS})
    if not _NAME.fullmatch(cfg["namespace"]) or len(cfg["namespace"]) > 40 or cfg["namespace"] in ("default", "kube-system", "kube-public"):
        raise ValueError("네임스페이스는 시험 전용 이름이어야 합니다(영문 소문자·숫자·-, 40자까지)")
    for key in ("fio_image", "iperf_image", "etcd_image", "kubestr_image", "burner_image", "load_pod_image"):
        if not cfg[key] or " " in cfg[key]:
            raise ValueError("도구 이미지 주소를 넣으세요")
    for key in ("etcd_disk_dir", "kubeadm_cert_dir", "kubespray_cert_dir"):
        if not re.fullmatch(r"/(?!.*\.\.)[A-Za-z0-9._/-]+", cfg[key]) or cfg[key].rstrip("/") in ("", "/etc", "/var", "/var/lib", "/var/lib/etcd"):
            raise ValueError(f"노드 디렉터리를 확인하세요 — {cfg[key][:60]}")
    if cfg["etcd_layout"] not in ("auto", "kubeadm", "kubespray"):
        raise ValueError("etcd 구성은 auto·kubeadm·kubespray 중 하나입니다")
    for row in levels:
        kind, level = row["kind"], row["level"]
        if kind not in cfg["levels"] or level not in CAT.LEVELS:
            raise ValueError("모르는 시험 종류나 강도입니다")
        cfg["levels"][kind][level] = coerce_params(kind, cfg["levels"][kind][level], {row["key"]: row["value"]})
    row_ = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    if row_ is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=cfg))
    else:
        row_.value = cfg
    db.commit()
    return cfg
