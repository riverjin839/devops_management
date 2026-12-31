"""ServiceAccount 실효 권한 — 직접 바인딩과 그룹 상속을 합쳐 영향 반경을 판정한다(조회 전용).

규칙을 읽어 계산한 값이다. 웹훅 같은 다른 인가 모듈은 반영되지 않으므로, 한 동작의 실제 허용 여부는
「권한 점검」(SubjectAccessReview)이 답한다.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from app.services.k8s_paging import iter_all
from app.services.k8s_rbac_service import PROTECTED_NAMESPACES, SYSTEM_NAME_PREFIXES, RbacService, rule_to_dict

RBAC_GROUP = "rbac.authorization.k8s.io"
SA_USER_PREFIX = "system:serviceaccount:"
POD_NAMES_MAX = 20
_LEVEL_RANK = {"critical": 0, "warning": 1, "ok": 2}
_WORKLOADS = (
    ("", ("pods", "replicationcontrollers")),
    ("apps", ("deployments", "daemonsets", "statefulsets", "replicasets")),
    ("batch", ("jobs", "cronjobs")),
)

# (API 그룹, 리소스, 동작) — 셋 다 맞으면 해당.
Match = tuple[str, tuple[str, ...], tuple[str, ...]]


@dataclass(frozen=True)
class Risk:
    key: str
    label: str
    help: str
    cluster_level: str
    namespace_level: Optional[str]  # None = RoleBinding 으로는 해당 없음
    cluster: tuple[Match, ...] = ()
    namespace: tuple[Match, ...] = ()


_IMPERSONATE = ("impersonate",)
_ROLE_VERBS = ("escalate", "bind")
_ESCALATE_NS: tuple[Match, ...] = (
    (RBAC_GROUP, ("roles",), _ROLE_VERBS),
    ("", ("serviceaccounts",), _IMPERSONATE),
)
_ESCALATE: tuple[Match, ...] = (
    (RBAC_GROUP, ("roles", "clusterroles"), _ROLE_VERBS),
    ("", ("users", "groups", "serviceaccounts"), _IMPERSONATE),
)
_TOKEN: Match = ("", ("serviceaccounts/token",), ("create",))
_SECRETS: tuple[Match, ...] = (("", ("secrets",), ("get", "list", "watch")),)

RISKS: tuple[Risk, ...] = (
    Risk("admin", "전체 권한", "모든 리소스에 모든 동작(*)을 할 수 있습니다.", "critical", "warning"),
    Risk("escalate", "권한 상승", "escalate·bind·impersonate 또는 토큰 발급으로 더 큰 권한을 얻을 수 있습니다.",
         "critical", "warning", (*_ESCALATE, _TOKEN), (*_ESCALATE_NS, _TOKEN)),
    # 이름을 지정한 규칙은 그 대상까지만 열리므로 한 단계 낮춘다.
    Risk("escalate_named", "권한 상승(지정 대상)", "이름을 지정한 롤·계정에 한해 escalate·bind·impersonate 를 할 수 있습니다.",
         "warning", "warning", _ESCALATE, _ESCALATE_NS),
    Risk("secrets", "Secret 조회", "범위 안의 토큰·비밀번호를 읽을 수 있습니다.", "warning", "warning", _SECRETS, _SECRETS),
    Risk("create_pods", "파드 생성", "모든 네임스페이스에 파드를 띄워 그곳의 ServiceAccount·Secret 을 쓸 수 있습니다.",
         "warning", None, tuple((g, r, ("create",)) for g, r in _WORKLOADS)),
    Risk("exec", "파드 접속", "모든 파드에 exec·attach 로 들어가 명령을 실행할 수 있습니다.",
         "warning", None, (("", ("pods/exec", "pods/attach"), ("create", "get")),)),
    Risk("node_proxy", "노드 프록시", "kubelet API 로 노드의 파드에 접근할 수 있습니다.",
         "warning", None, (("", ("nodes/proxy",), ("create", "get")),)),
)
_RISK = {r.key: r for r in RISKS}


def _resource_in(have: Iterable[str], want: str) -> bool:
    sub = want.partition("/")[2]
    return any(r in ("*", want) or (sub and r == f"*/{sub}") for r in have)


def _hits(rule: dict, matches: Iterable[Match]) -> bool:
    groups, verbs = rule["api_groups"], rule["verbs"]
    return any(
        ("*" in groups or g in groups)
        and ("*" in verbs or any(v in verbs for v in wanted))
        and any(_resource_in(rule["resources"], r) for r in resources)
        for g, resources, wanted in matches
    )


def rule_risks(rule: dict, cluster_wide: bool) -> list[str]:
    """이 규칙이 이 범위에서 만드는 위험 키. 전체 권한이면 나머지는 그 안에 포함되므로 하나만 돌려준다."""
    if rule["resource_names"]:
        candidates = [_RISK["escalate_named"]]
    elif all("*" in rule[k] for k in ("api_groups", "resources", "verbs")):
        return ["admin"]
    else:
        candidates = [r for r in RISKS if r.key != "escalate_named"]
    return [r.key for r in candidates if _hits(rule, r.cluster if cluster_wide else r.namespace)]


def _subject_keys(subject: dict) -> Optional[tuple[str, str]]:
    """바인딩 대상 → 색인 키. 사람 계정은 이 화면의 대상이 아니라 None."""
    kind, name = subject["kind"], subject["name"]
    if kind == "ServiceAccount":
        return "sa", f"{subject['namespace']}:{name}"
    if kind == "User" and name.startswith(SA_USER_PREFIX):
        return "sa", name[len(SA_USER_PREFIX):]
    return ("group", name) if kind == "Group" else None


def _groups_of(namespace: str) -> tuple[str, ...]:
    return "system:serviceaccounts", f"system:serviceaccounts:{namespace}", "system:authenticated"


def build(
    accounts: list[tuple[str, str]],
    roles: dict[tuple[Optional[str], str], list[dict]],
    bindings: list[dict],
    pods: Optional[dict[tuple[str, str], list[str]]],
) -> dict[str, Any]:
    """accounts=(네임스페이스, 이름) · roles=(네임스페이스|None, 이름)→규칙 · pods=None 이면 파드 수를 모른다."""
    by_subject: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for b in bindings:
        for key in {k for s in b["subjects"] if (k := _subject_keys(s))}:
            by_subject[key].append(b)

    used: dict[str, dict] = {}

    def grant(b: dict, via: Optional[str]) -> dict:
        role_ns = None if b["role_kind"] == "ClusterRole" else b["namespace"]
        ref = f"{b['role_kind']}/{role_ns or ''}/{b['role_name']}"
        if ref not in used:
            rules = roles.get((role_ns, b["role_name"]))
            used[ref] = {
                "ref": ref, "kind": b["role_kind"], "name": b["role_name"], "namespace": role_ns, "missing": rules is None,
                "rules": [{**r, "cluster_risks": rule_risks(r, True), "namespace_risks": rule_risks(r, False)} for r in rules or []],
            }
        return {"role": ref, "binding_kind": b["kind"], "binding_name": b["name"], "namespace": b["namespace"], "via": via}

    rows = []
    for ns, name in accounts:
        direct = by_subject[("sa", f"{ns}:{name}")]
        grants = [grant(b, None) for b in direct]
        grants += [grant(b, g) for g in _groups_of(ns) for b in by_subject[("group", g)]]
        scopes: dict[str, set[Optional[str]]] = defaultdict(set)
        for g in grants:
            field = "namespace_risks" if g["namespace"] else "cluster_risks"
            for rule in used[g["role"]]["rules"]:
                for key in rule[field]:
                    scopes[key].add(g["namespace"])
        risks = [
            {"key": r.key, "cluster": None in scopes[r.key], "namespaces": sorted(s for s in scopes[r.key] if s),
             "level": r.cluster_level if None in scopes[r.key] else r.namespace_level}
            for r in RISKS if r.key in scopes
        ]
        risks.sort(key=lambda r: _LEVEL_RANK[r["level"]])
        names = (pods or {}).get((ns, name), [])
        rows.append({
            "namespace": ns, "name": name, "level": risks[0]["level"] if risks else "ok", "risks": risks,
            # 쿠버네티스가 만든 바인딩만 가진 컨트롤러 계정 — 직접 붙인 바인딩이 하나라도 있으면 시스템으로 숨기지 않는다.
            "system": ns in PROTECTED_NAMESPACES and all(b["name"].startswith(SYSTEM_NAME_PREFIXES) for b in direct),
            "binding_count": len(direct), "grants": grants,
            "pod_count": None if pods is None else len(names), "pods": names[:POD_NAMES_MAX],
        })
    rows.sort(key=lambda r: (_LEVEL_RANK[r["level"]], r["namespace"], r["name"]))
    return {
        "service_accounts": rows,
        "roles": list(used.values()),
        "risk_types": [{"key": r.key, "label": r.label, "help": r.help, "cluster_level": r.cluster_level,
                        "namespace_level": r.namespace_level} for r in RISKS],
    }


def _read(label: str, list_fn: Any) -> list[Any]:
    """RBAC 오브젝트는 일부만 읽고 판정하면 위험한 계정이 정상으로 보이므로, 잘리면 실패로 올린다."""
    cut: list[bool] = []
    items = list(iter_all(list_fn, raw=True, report=cut))
    if cut:
        raise ValueError(f"{label} 목록을 끝까지 읽지 못했습니다 — 잠시 뒤 다시 시도하세요.")
    return items


def effective(svc: RbacService) -> dict[str, Any]:
    rbac, core = svc.rbac, svc.core
    accounts = [(o.metadata.namespace, o.metadata.name)
                for o in _read("ServiceAccount", core.list_service_account_for_all_namespaces)]
    roles = {(o.metadata.namespace, o.metadata.name): [rule_to_dict(r) for r in o.rules or []]
             for label, fn in (("Role", rbac.list_role_for_all_namespaces), ("ClusterRole", rbac.list_cluster_role))
             for o in _read(label, fn)}
    bindings = [svc._binding_row(o, kind)
                for kind, fn in (("RoleBinding", rbac.list_role_binding_for_all_namespaces),
                                 ("ClusterRoleBinding", rbac.list_cluster_role_binding))
                for o in _read(kind, fn)]

    errors: list[str] = []
    pods: Optional[dict[tuple[str, str], list[str]]] = defaultdict(list)
    cut: list[bool] = []
    try:
        for p in iter_all(core.list_pod_for_all_namespaces, raw=True, report=cut):
            pods[(p.metadata.namespace, p.spec.service_account_name or "default")].append(p.metadata.name)
    except Exception as exc:  # noqa: BLE001 — 파드 수가 없어도 권한 판정은 그대로다
        errors.append(f"파드 조회 실패: {str(exc)[:200]}")
        pods = None
    if cut:
        errors.append("파드 목록을 끝까지 읽지 못해 파드 수를 표시하지 않습니다")
        pods = None
    return {**build(accounts, roles, bindings, pods), "errors": errors,
            "scanned_at": datetime.now(timezone.utc).isoformat()}
