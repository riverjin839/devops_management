"""업그레이드 영향 — 목표 버전까지 올리면 제거되는 API 를 쓰는 리소스·Helm 릴리스와 kubelet 버전 차이를 찾는다(조회 전용).

API 서버는 객체를 지금 제공하는 버전으로 돌려주므로 「어떤 버전으로 만들었나」는 객체 본문으로 알 수 없다.
그래서 ``managedFields[].apiVersion``·``last-applied-configuration`` 과 Helm 최신 리비전 매니페스트를 본다.
저장된 것이 없는 호출(스크립트·컨트롤러)은 API 서버 지표로 본다(``api_calls``).
``REMOVED`` 는 업스트림 공지(Deprecated API Migration Guide)를 옮긴 사실 목록이라 설정이 아니다.
"""
from __future__ import annotations

import json
import re
from typing import Any, Optional

import yaml
from kubernetes import client as k8s

from app.services import helm_releases
from app.services.k8s_audit import api_calls

_TIMEOUT = (5, 30)
_LIMIT = 2000
MAX_STEPS = 5
VERIFIED_MINOR = 38  # REMOVED 를 업스트림 공지와 대조한 마지막 minor

# (group, 제거되는 version, kind, plural, 제거 minor, 대체 group/version 또는 None)
REMOVED: list[tuple[str, str, str, str, int, Optional[str]]] = [
    ("admissionregistration.k8s.io", "v1beta1", "MutatingWebhookConfiguration", "mutatingwebhookconfigurations", 22, "admissionregistration.k8s.io/v1"),
    ("admissionregistration.k8s.io", "v1beta1", "ValidatingWebhookConfiguration", "validatingwebhookconfigurations", 22, "admissionregistration.k8s.io/v1"),
    ("apiextensions.k8s.io", "v1beta1", "CustomResourceDefinition", "customresourcedefinitions", 22, "apiextensions.k8s.io/v1"),
    ("apiregistration.k8s.io", "v1beta1", "APIService", "apiservices", 22, "apiregistration.k8s.io/v1"),
    ("certificates.k8s.io", "v1beta1", "CertificateSigningRequest", "certificatesigningrequests", 22, "certificates.k8s.io/v1"),
    ("coordination.k8s.io", "v1beta1", "Lease", "leases", 22, "coordination.k8s.io/v1"),
    ("extensions", "v1beta1", "Ingress", "ingresses", 22, "networking.k8s.io/v1"),
    ("networking.k8s.io", "v1beta1", "Ingress", "ingresses", 22, "networking.k8s.io/v1"),
    ("networking.k8s.io", "v1beta1", "IngressClass", "ingressclasses", 22, "networking.k8s.io/v1"),
    ("rbac.authorization.k8s.io", "v1beta1", "ClusterRole", "clusterroles", 22, "rbac.authorization.k8s.io/v1"),
    ("rbac.authorization.k8s.io", "v1beta1", "ClusterRoleBinding", "clusterrolebindings", 22, "rbac.authorization.k8s.io/v1"),
    ("rbac.authorization.k8s.io", "v1beta1", "Role", "roles", 22, "rbac.authorization.k8s.io/v1"),
    ("rbac.authorization.k8s.io", "v1beta1", "RoleBinding", "rolebindings", 22, "rbac.authorization.k8s.io/v1"),
    ("scheduling.k8s.io", "v1beta1", "PriorityClass", "priorityclasses", 22, "scheduling.k8s.io/v1"),
    ("storage.k8s.io", "v1beta1", "CSIDriver", "csidrivers", 22, "storage.k8s.io/v1"),
    ("storage.k8s.io", "v1beta1", "CSINode", "csinodes", 22, "storage.k8s.io/v1"),
    ("storage.k8s.io", "v1beta1", "StorageClass", "storageclasses", 22, "storage.k8s.io/v1"),
    ("storage.k8s.io", "v1beta1", "VolumeAttachment", "volumeattachments", 22, "storage.k8s.io/v1"),
    ("batch", "v1beta1", "CronJob", "cronjobs", 25, "batch/v1"),
    ("discovery.k8s.io", "v1beta1", "EndpointSlice", "endpointslices", 25, "discovery.k8s.io/v1"),
    ("autoscaling", "v2beta1", "HorizontalPodAutoscaler", "horizontalpodautoscalers", 25, "autoscaling/v2"),
    ("policy", "v1beta1", "PodDisruptionBudget", "poddisruptionbudgets", 25, "policy/v1"),
    ("policy", "v1beta1", "PodSecurityPolicy", "podsecuritypolicies", 25, None),
    ("node.k8s.io", "v1beta1", "RuntimeClass", "runtimeclasses", 25, "node.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta1", "FlowSchema", "flowschemas", 26, "flowcontrol.apiserver.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta1", "PriorityLevelConfiguration", "prioritylevelconfigurations", 26, "flowcontrol.apiserver.k8s.io/v1"),
    ("autoscaling", "v2beta2", "HorizontalPodAutoscaler", "horizontalpodautoscalers", 26, "autoscaling/v2"),
    ("storage.k8s.io", "v1beta1", "CSIStorageCapacity", "csistoragecapacities", 27, "storage.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta2", "FlowSchema", "flowschemas", 29, "flowcontrol.apiserver.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta2", "PriorityLevelConfiguration", "prioritylevelconfigurations", 29, "flowcontrol.apiserver.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta3", "FlowSchema", "flowschemas", 32, "flowcontrol.apiserver.k8s.io/v1"),
    ("flowcontrol.apiserver.k8s.io", "v1beta3", "PriorityLevelConfiguration", "prioritylevelconfigurations", 32, "flowcontrol.apiserver.k8s.io/v1"),
]
_LAST_APPLIED = "kubectl.kubernetes.io/last-applied-configuration"


def minor_of(version: str) -> Optional[int]:
    """``v1.29.8``·``1.29``·``29+`` → 29."""
    m = re.match(r"^v?1\.(\d+)", str(version or "").strip()) or re.match(r"^(\d+)", str(version or "").strip())
    return int(m.group(1)) if m else None


def _gv(group: str, version: str) -> str:
    return f"{group}/{version}" if group else version


def removed_upto(target: int) -> list[tuple[str, str, str, str, int, Optional[str]]]:
    return [r for r in REMOVED if r[4] <= target]


def used_api_versions(obj: dict[str, Any]) -> set[str]:
    """객체를 만든·고친 쪽이 쓴 apiVersion 들."""
    meta = obj.get("metadata") or {}
    out = {m.get("apiVersion") for m in meta.get("managedFields") or [] if m.get("apiVersion")}
    raw = (meta.get("annotations") or {}).get(_LAST_APPLIED)
    if raw:
        try:
            av = json.loads(raw).get("apiVersion")
            if av:
                out.add(av)
        except (ValueError, AttributeError):
            pass
    return out


def _finding(entry: tuple, level: str, ns: str, name: str, source: str, release: str = "") -> dict[str, Any]:
    group, version, kind, _plural, removed_in, repl = entry
    return {"level": level, "kind": kind, "namespace": ns, "name": name, "api_version": _gv(group, version),
            "replacement": repl or "", "removed_in": f"1.{removed_in}", "source": source, "release": release}


def scan_objects(current: int, target: int, objects_by_plural: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """지금은 아직 제공되지만 목표 버전까지 가면 사라지는 API 로 관리되는 객체."""
    out = []
    for entry in REMOVED:
        if not current < entry[4] <= target:
            continue
        gv = _gv(entry[0], entry[1])
        for obj in objects_by_plural.get(entry[3], []):
            if gv in used_api_versions(obj):
                meta = obj.get("metadata") or {}
                out.append(_finding(entry, "crit", meta.get("namespace") or "", meta.get("name") or "", "live"))
    return out


def scan_helm(target: int, records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Helm 최신 리비전 매니페스트 안의 제거 API — 다음 helm upgrade 가 실패한다."""
    index = {(_gv(e[0], e[1]), e[2]): e for e in removed_upto(target)}
    out = []
    for r in records:
        try:
            docs = list(yaml.safe_load_all(r.get("manifest") or ""))
        except yaml.YAMLError:
            continue
        for d in docs:
            if not isinstance(d, dict):
                continue
            entry = index.get((d.get("apiVersion"), d.get("kind")))
            if entry:
                meta = d.get("metadata") or {}
                out.append(_finding(entry, "crit", meta.get("namespace") or r.get("namespace") or "",
                                    meta.get("name") or "", "helm", f"{r.get('namespace')}/{r.get('name')}"))
    return out


def scan_calls(current: int, target: int, calls: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """API 서버가 받은 제거 예정 API 호출. 지표에는 이미 고친 클라이언트의 옛 호출도 남으므로 주의로 둔다."""
    known = {(e[0], e[1], e[3]): e for e in REMOVED}
    out = []
    for c in calls:
        minor = minor_of(c["removed_release"])
        if minor is None or not current < minor <= target:
            continue
        group, version, resource = c["group"], c["version"], c["resource"]
        _g, _v, kind, _p, _m, repl = known.get((group, version, resource), (group, version, resource, resource, minor, None))
        out.append({**_finding((group, version, kind, resource, minor, repl), "warn", "", "", "request"),
                    "calls": {"window": c["window"], "verbs": c["verbs"]}})
    return out


def kubelet_skew(target: int, nodes: list[dict[str, Any]]) -> dict[str, Any]:
    """kubelet 은 API 서버보다 최대 3 minor(1.28 미만은 2) 낮을 수 있다."""
    allowed = 3 if target >= 28 else 2
    bad = []
    for n in nodes:
        ver = ((n.get("status") or {}).get("nodeInfo") or {}).get("kubeletVersion") or ""
        m = minor_of(ver)
        if m is None or target - m > allowed:
            bad.append({"name": (n.get("metadata") or {}).get("name") or "", "version": ver})
    return {"total": len(nodes), "allowed_skew": allowed, "incompatible": bad}


def steps(current: int, target: int, findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for m in range(current + 1, target + 1):
        apis = sorted({f"{_gv(e[0], e[1])} {e[2]}" for e in REMOVED if e[4] == m})
        found = sum(1 for f in findings if f["removed_in"] == f"1.{m}")
        out.append({"from": f"1.{m - 1}", "to": f"1.{m}", "removed_apis": apis, "found": found})
    return out


# ── 조회 ─────────────────────────────────────────────────────────────────────

def _get(api_client: Any, path: str) -> Optional[list[dict[str, Any]]]:
    """경로를 제공하지 않으면 None(404), 그 외 오류는 그대로 올린다."""
    try:
        resp = api_client.call_api(path, "GET", query_params=[("limit", _LIMIT)], auth_settings=["BearerToken"],
                                   _preload_content=False, _return_http_data_only=True, _request_timeout=_TIMEOUT)
    except k8s.ApiException as e:
        if e.status == 404:
            return None
        raise
    return json.loads(resp.data).get("items") or []


def _path(gv: str, plural: str) -> str:
    return f"/api/{gv}/{plural}" if "/" not in gv else f"/apis/{gv}/{plural}"


def server_minor(api_client: Any) -> tuple[Optional[int], str]:
    info = k8s.VersionApi(api_client).get_code(_request_timeout=_TIMEOUT)
    return minor_of(info.minor) or minor_of(info.git_version), info.git_version or ""


def scan(api_client: Any, current: int, target: int) -> tuple[list[dict[str, Any]], list[str]]:
    """(제거 API 를 쓰는 대상, 확인하지 못한 사유)."""
    errors: list[str] = []
    if target > VERIFIED_MINOR:
        errors.append(f"1.{VERIFIED_MINOR + 1} 이후 제거 API 는 아직 목록에 없음")
    objects: dict[str, list[dict[str, Any]]] = {}
    for entry in REMOVED:
        if not current < entry[4] <= target or entry[3] in objects:
            continue
        old = _gv(entry[0], entry[1])
        for gv in [v for v in (entry[5], old) if v]:
            try:
                items = _get(api_client, _path(gv, entry[3]))
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{entry[2]} 조회 실패: {str(exc)[:200]}")
                break
            if items is not None:
                objects[entry[3]] = items
                break
    findings = scan_objects(current, target, objects)
    try:
        findings += scan_helm(target, helm_releases.latest_records(api_client))
    except Exception as exc:  # noqa: BLE001
        errors.append(f"Helm 릴리스 조회 실패: {str(exc)[:200]}")
    findings.sort(key=lambda f: (f["removed_in"], f["kind"], f["namespace"], f["name"]))
    return findings, errors


def analyze(api_client: Any, current: int, git_version: str, target: int, prometheus_url: Optional[str] = None) -> dict[str, Any]:
    findings, errors = scan(api_client, current, target)
    requested = api_calls.load(api_client, prometheus_url)
    findings += scan_calls(current, target, requested["calls"])
    errors += requested["errors"]
    nodes: list[dict[str, Any]] = []
    try:
        resp = k8s.CoreV1Api(api_client).list_node(_preload_content=False, _request_timeout=_TIMEOUT)
        nodes = json.loads(resp.data).get("items") or []
    except Exception as exc:  # noqa: BLE001
        errors.append(f"노드 조회 실패: {str(exc)[:200]}")
    return {
        "current": f"1.{current}", "git_version": git_version, "target": f"1.{target}",
        "path": [f"1.{m}" for m in range(current, target + 1)],
        "findings": findings, "steps": steps(current, target, findings),
        "nodes": kubelet_skew(target, nodes), "api_servers": {"total": requested["servers"], "seen": requested["seen"]},
        "errors": errors,
    }
