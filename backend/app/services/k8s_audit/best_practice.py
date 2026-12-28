"""모범 사례 감사 — 워크로드의 파드 템플릿을 규칙으로 판정한다(조회 전용).

순수 판정(``audit``)과 조회(``load``)를 나눴다 — ``audit`` 는 dict 만 받는다.
규칙 끄기·제외 네임스페이스는 ``settings`` (UI-First).
"""
from __future__ import annotations

import json
from typing import Any, Callable, Optional

from kubernetes import client as k8s

from app.services.k8s_changes.relations import matches, pod_template, selector_of

_TIMEOUT = (5, 30)
_LIMIT = 5000
KINDS = {
    "deployments": ("Deployment", "AppsV1Api", "list_deployment_for_all_namespaces"),
    "statefulsets": ("StatefulSet", "AppsV1Api", "list_stateful_set_for_all_namespaces"),
    "daemonsets": ("DaemonSet", "AppsV1Api", "list_daemon_set_for_all_namespaces"),
    "cronjobs": ("CronJob", "BatchV1Api", "list_cron_job_for_all_namespaces"),
}
_SERVING = ("deployments", "statefulsets", "daemonsets")

Finding = tuple[str, str]  # (level, 근거)


def _containers(spec: dict[str, Any]) -> list[dict[str, Any]]:
    return list(spec.get("containers") or [])


def _run_as_root(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    pod_sc = spec.get("securityContext") or {}
    out = []
    for c in _containers(spec):
        sc = c.get("securityContext") or {}
        uid = sc.get("runAsUser", pod_sc.get("runAsUser"))
        non_root = sc.get("runAsNonRoot", pod_sc.get("runAsNonRoot"))
        if uid == 0:
            out.append(("crit", f"{c.get('name')}: runAsUser 0"))
        elif non_root is not True and not uid:
            out.append(("warn", f"{c.get('name')}: runAsNonRoot 미설정"))
    return out


def _privileged(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    return [("crit", f"{c.get('name')}: privileged") for c in _containers(spec)
            if (c.get("securityContext") or {}).get("privileged") is True]


def _host_namespace(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    used = [k for k in ("hostNetwork", "hostPID", "hostIPC") if spec.get(k) is True]
    return [("crit", ", ".join(used))] if used else []


def _host_path_write(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    paths = {v.get("name"): (v.get("hostPath") or {}).get("path") for v in spec.get("volumes") or [] if v.get("hostPath")}
    out = []
    for c in _containers(spec) + list(spec.get("initContainers") or []):
        for m in c.get("volumeMounts") or []:
            if m.get("name") in paths and m.get("readOnly") is not True:
                out.append(("crit", f"{c.get('name')}: {paths[m['name']]} (rw)"))
    return out


def _missing(kind: str) -> Callable[[dict[str, Any], dict[str, Any], dict[str, Any]], list[Finding]]:
    def check(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
        out = []
        for c in _containers(spec):
            have = (c.get("resources") or {}).get(kind) or {}
            lack = [r for r in ("cpu", "memory") if r not in have]
            if lack:
                out.append(("warn", f"{c.get('name')}: {', '.join(lack)}"))
        return out
    return check


def _no_readiness(spec: dict[str, Any], obj: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    if obj["_kind"] not in _SERVING:
        return []
    return [("warn", str(c.get("name"))) for c in _containers(spec) if not c.get("readinessProbe")]


def _latest_tag(spec: dict[str, Any], _o: dict[str, Any], _c: dict[str, Any]) -> list[Finding]:
    out = []
    for c in _containers(spec) + list(spec.get("initContainers") or []):
        image = str(c.get("image") or "")
        if "@" in image:
            continue
        last = image.rsplit("/", 1)[-1]
        if ":" not in last or last.endswith(":latest"):
            out.append(("warn", image))
    return out


def _no_pdb(_spec: dict[str, Any], obj: dict[str, Any], ctx: dict[str, Any]) -> list[Finding]:
    if obj["_kind"] not in ("deployments", "statefulsets"):
        return []
    replicas = (obj.get("spec") or {}).get("replicas", 1) or 0
    if replicas < 2:
        return []
    meta = obj.get("metadata") or {}
    labels = ((pod_template(obj["_kind"], obj) or {}).get("metadata") or {}).get("labels") or {}
    for pdb in ctx.get("pdbs", {}).get(meta.get("namespace"), []):
        sel = ((pdb.get("spec") or {}).get("selector") or {}).get("matchLabels") or {}
        if matches(sel, labels):
            return []
    return [("warn", f"replicas {replicas}")]


# key → (이름, 분류, 설명(hover), 판정)
RULES: dict[str, tuple[str, str, str, Callable[[dict[str, Any], dict[str, Any], dict[str, Any]], list[Finding]]]] = {
    "run_as_root": ("root 실행", "보안", "runAsNonRoot 가 없거나 runAsUser 0 입니다", _run_as_root),
    "privileged": ("특권 컨테이너", "보안", "securityContext.privileged: true", _privileged),
    "host_namespace": ("호스트 네임스페이스", "보안", "hostNetwork·hostPID·hostIPC 사용", _host_namespace),
    "host_path_write": ("hostPath 쓰기", "보안", "hostPath 볼륨을 readOnly 없이 마운트합니다", _host_path_write),
    "no_limits": ("limits 없음", "자원", "CPU·메모리 limits 가 없는 컨테이너", _missing("limits")),
    "no_requests": ("requests 없음", "자원", "CPU·메모리 requests 가 없는 컨테이너 — 스케줄링·QoS 에 영향", _missing("requests")),
    "no_readiness": ("readiness 없음", "안정성", "readinessProbe 가 없어 준비 전에 트래픽을 받습니다", _no_readiness),
    "latest_tag": ("latest 태그", "안정성", "이미지 태그가 없거나 latest — 재시작마다 다른 이미지가 뜰 수 있습니다", _latest_tag),
    "no_pdb": ("PDB 없음", "안정성", "replicas 2 이상인데 PodDisruptionBudget 이 없습니다 — 노드 드레인 때 한꺼번에 내려갈 수 있습니다", _no_pdb),
}
RULE_KEYS = frozenset(RULES)


def rule_list() -> list[dict[str, str]]:
    return [{"key": k, "label": v[0], "category": v[1], "help": v[2]} for k, v in RULES.items()]


def audit(objects: list[dict[str, Any]], pdbs: list[dict[str, Any]], settings: dict[str, Any]) -> dict[str, Any]:
    """``objects`` 는 ``_kind``(plural)가 붙은 워크로드 dict. 위험(crit)·주의(warn) 순으로 정렬한 결과와 통과 대상."""
    excluded = set(settings.get("excluded_namespaces") or [])
    active = [k for k in RULES if k not in set(settings.get("disabled_rules") or [])]
    by_ns: dict[str, list[dict[str, Any]]] = {}
    for p in pdbs:
        by_ns.setdefault((p.get("metadata") or {}).get("namespace") or "", []).append(p)
    ctx = {"pdbs": by_ns}
    findings: list[dict[str, Any]] = []
    passed: list[dict[str, Any]] = []
    for obj in objects:
        meta = obj.get("metadata") or {}
        ns = meta.get("namespace") or ""
        if ns in excluded:
            continue
        spec = (pod_template(obj["_kind"], obj) or {}).get("spec") or {}
        target = {"kind": obj["_kind"], "kind_label": KINDS[obj["_kind"]][0], "namespace": ns, "name": meta.get("name") or ""}
        hit = 0
        for key in active:
            label, category, _help, check = RULES[key]
            res = check(spec, obj, ctx)
            if not res:
                continue
            hit += 1
            level = "crit" if any(lv == "crit" for lv, _ in res) else "warn"
            findings.append({**target, "rule": key, "label": label, "category": category, "level": level,
                             "evidence": "; ".join(e for _, e in res)[:300]})
        if not hit:
            passed.append({**target, "rules": len(active)})
    rank = {"crit": 0, "warn": 1}
    findings.sort(key=lambda f: (rank[f["level"]], f["namespace"], f["name"], f["rule"]))
    passed.sort(key=lambda p: (p["namespace"], p["name"]))
    return {"findings": findings, "passed": passed, "rules": rule_list(), "active_rules": len(active)}


def _list(fn: Any) -> list[dict[str, Any]]:
    resp = fn(limit=_LIMIT, _preload_content=False, _request_timeout=_TIMEOUT)
    return json.loads(resp.data).get("items") or []


def load(api_client: Any) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[str]]:
    """(워크로드, PDB, 종류별 조회 실패 사유) — 한 종류가 실패해도 나머지는 판정한다."""
    objects: list[dict[str, Any]] = []
    errors: list[str] = []
    for kind, (label, cls, method) in KINDS.items():
        try:
            for o in _list(getattr(getattr(k8s, cls)(api_client), method)):
                o["_kind"] = kind
                objects.append(o)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{label} 조회 실패: {str(exc)[:200]}")
    pdbs: Optional[list[dict[str, Any]]] = None
    try:
        pdbs = _list(k8s.PolicyV1Api(api_client).list_pod_disruption_budget_for_all_namespaces)
    except Exception as exc:  # noqa: BLE001
        errors.append(f"PodDisruptionBudget 조회 실패: {str(exc)[:200]}")
    return objects, pdbs or [], errors
