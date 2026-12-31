"""등록 점검(``registered_checks``) → 인스펙터 Python 내장 판정기 ``check.<종류>``.

인증서 만료·etcd 단편화·PVC·OOM 처럼 응답 하나로 판정할 수 없는 점검은 체커가 조회·계산·판정까지 한다.
기준 값(params)은 체커의 임계값·파라미터를 한 묶음으로 받고, 라벨·도움말은 레지스트리 선언(``field_specs``)에서
화면으로 간다.
"""
from __future__ import annotations

from typing import Any, Callable

from app.services.inspector.cluster_build import FIELDS as BUILD_FIELDS
from app.services.registered_checks.registry import REGISTRY

PREFIX = "check."

# (check_type, 제목, 영역, 그룹, 심각도, 설명) — 기본 항목. 처음 켤지는 레지스트리의 ``default_enabled``.
_DEFAULTS: list[tuple[str, str, str, list[str], str, str]] = [
    ("cert_expiry", "K8S 인증서 만료", "k8s", ["day2", "regular"], "fail", "컨트롤 플레인 인증서 최소 잔여일. 파드 실행이 막힌 환경은 SSH 로 수집한 스냅샷을 읽는다."),
    ("etcd_defrag", "etcd 단편화·알람", "k8s", ["regular"], "fail", "etcd DB 단편화율과 알람. 데몬형 etcd 는 SSH 로 수집한 스냅샷을 읽는다."),
    ("node_health", "노드 상태·네트워킹", "k8s", ["regular"], "fail", "Ready·Pressure·Taint·할당량과 CNI·kube-proxy 파드."),
    ("node_pressure", "노드 Pressure", "k8s", ["regular"], "fail", "Memory·Disk·PID Pressure 노드 수."),
    ("node_inspector", "노드 검사", "linux", ["regular"], "fail", "「노드」 탭의 검사를 K8S API·노드 에이전트 값으로 돌린다. SSH 가 필요한 검사는 해당 없음."),
    ("pvc_health", "PVC·PV 상태", "k8s", ["regular"], "fail", "Pending·Lost PVC 와 주인 없는 PV."),
    ("image_pull", "이미지 풀·CrashLoop", "k8s", ["regular"], "fail", "ImagePullBackOff·CrashLoopBackOff 컨테이너."),
    ("stuck_terminating", "종료 지연 Pod", "k8s", ["regular"], "fail", "Terminating 에서 오래 멈춘 Pod."),
    ("oom_events", "OOM·Evicted", "k8s", ["regular"], "fail", "최근 OOMKilled·Evicted 건수."),
    ("audit_rbac", "cluster-admin 수", "k8s", ["regular"], "warn", "cluster-admin 권한을 가진 대상 수와 Audit 정책."),
    ("removed_api", "제거되는 API", "k8s", ["regular"], "warn", "목표 버전까지 올리면 제거되는 API 를 쓰는 리소스와 Helm 릴리스."),
    ("coredns_health", "CoreDNS 에러율", "core", ["regular"], "fail", "CoreDNS 파드 준비 상태와 최근 로그 에러율."),
    ("cni_flow", "Cilium drop 비율", "core", ["regular"], "fail", "Hubble flow 의 drop 비율."),
    ("external_to_pod", "외부 → Pod 호출", "core", ["regular"], "fail", "PEP 에서 API·지정 주소로 보낸 호출 실패율."),
    ("pod_to_pod", "Pod 간 통신", "core", ["regular"], "fail", "임시 probe Pod 를 만들어 다른 Pod 로 연결한 뒤 지운다 — 클러스터에 Pod 를 만든다."),
    ("kernel_param_drift", "OS 파라미터 변경", "linux", ["regular"], "warn", "수집한 커널 파라미터 스냅샷의 최근 변경."),
    ("minio_health", "MinIO 상태", "core", ["regular"], "fail", "MinIO health 응답. 주소를 넣고 켠다."),
    ("isilon_nfs", "Isilon NFS", "core", ["regular"], "fail", "K8S 가 쓰는 NFS export·쿼터·노드 상태."),
]

# 문제 대상 이름이 담긴 details 키 — 결과의 대상 목록으로 보여 준다. ``nodes``·``results`` 는 실패 표시가 있는 것만.
_BAD_KEYS = ("not_ready_nodes", "pressured", "pending_pvcs", "lost_pvcs", "orphan_pvs", "pull_failures", "crash_loops",
             "stuck_pods", "events", "not_ready_pods", "alarms", "missing_exports",
             "removed_apis")
_NAME_KEYS = ("node", "pod", "object", "name", "endpoint", "target", "path")
_WHY_KEYS = ("reason", "conditions", "phase", "error", "message")

_STATUS = {"healthy": "pass", "warning": "warn", "critical": "fail"}


def _bad_targets(details: dict[str, Any]) -> list[dict[str, str]]:
    def rows(key: str) -> list[Any]:
        v = details.get(key)
        return v if isinstance(v, list) else []

    def failed(x: Any) -> bool:
        return isinstance(x, dict) and (x.get("ok") is False or x.get("cluster_ok") is False)

    out: list[dict[str, str]] = []
    for x in [x for k in _BAD_KEYS for x in rows(k)] + [x for k in ("nodes", "results") for x in rows(k) if failed(x)]:
        if not isinstance(x, dict):
            out.append({"name": str(x)[:200], "value": ""})
            continue
        name = str(next((x[k] for k in _NAME_KEYS if x.get(k)), "-"))
        if x.get("namespace"):
            name = f"{x['namespace']}/{name}"
        why = next((x[k] for k in _WHY_KEYS if x.get(k)), "")
        out.append({"name": name[:200], "value": ", ".join(map(str, why)) if isinstance(why, list) else str(why)[:200]})
    return out


def probe(check_type: str) -> Callable[..., dict[str, Any]]:
    """레지스트리 체커 1개를 판정기 함수로."""
    def run(ctx: Any, params: dict[str, Any]) -> dict[str, Any]:
        from app.services.lifecycle.probes import R
        from app.services.registered_checks.base import DeepCheckContext

        cls, spec = REGISTRY[check_type]
        merged = {**spec.default_thresholds, **spec.default_params, **params}
        out = cls().safe_run(DeepCheckContext(cluster=ctx.cluster, thresholds=merged, params=merged))
        details = out.details or {}
        # 붙지 못했거나 조회 중 예외가 난 것은 클러스터 문제가 아니라 수집 실패다.
        status = "pending" if out.collection_error or "error" in details else _STATUS.get(out.status.value, "pending")
        return R(status, " ".join(out.message.split())[:500], _bad_targets(details) if status != "pass" else [])
    return run


def probes() -> dict[str, Callable[..., dict[str, Any]]]:
    return {PREFIX + t: probe(t) for t in REGISTRY}


def field_specs() -> list[dict[str, Any]]:
    """화면 폼용 — 판정기별 기준 값 필드(이름·종류·라벨·기본값·도움말)."""
    return [{"key": PREFIX + t, "label": spec.display_name, "fields": [
        {"name": f.name, "type": f.type, "label": f.label, "default": f.default, "help": f.help}
        for f in (*spec.threshold_fields, *spec.param_fields)]} for t, (_, spec) in REGISTRY.items()] + BUILD_FIELDS


def default_params(check_type: str) -> dict[str, Any]:
    spec = REGISTRY[check_type][1]
    return {**spec.default_thresholds, **spec.default_params}


def default_items() -> list[dict[str, Any]]:
    return [{"key": PREFIX + t, "title": title, "area": area, "executor": "python",
             "spec": {"builtin": PREFIX + t, "params": default_params(t)}, "target": "cluster",
             "parse": "text", "parse_arg": None, "op": "not_empty", "expected": None, "severity": severity,
             "groups": groups, "hint": hint, "enabled": REGISTRY[t][1].default_enabled}
            for t, title, area, groups, severity, hint in _DEFAULTS]
