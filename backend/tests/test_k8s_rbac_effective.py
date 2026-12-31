"""ServiceAccount 실효 권한 계산 — 클러스터 없이 규칙 판정과 상속을 검증한다."""
import json
from types import SimpleNamespace as NS

import pytest

from app.services import k8s_rbac_effective as E
from app.services.k8s_rbac_service import RbacService


def rule(resources, verbs, groups=("",), names=()):
    return {"api_groups": list(groups), "resources": list(resources), "verbs": list(verbs),
            "resource_names": list(names), "non_resource_urls": []}


def binding(name, role, *subjects, ns=None, role_kind="ClusterRole"):
    return {"kind": "RoleBinding" if ns else "ClusterRoleBinding", "name": name, "namespace": ns,
            "role_kind": role_kind, "role_name": role, "subjects": list(subjects)}


def subject(kind, name, ns=None):
    return {"kind": kind, "name": name, "namespace": ns}


ADMIN = rule(["*"], ["*"], ["*"])
RBAC = (E.RBAC_GROUP,)


@pytest.mark.parametrize("r,cluster,namespace", [
    (ADMIN, ["admin"], ["admin"]),
    (rule(["secrets"], ["get"]), ["secrets"], ["secrets"]),
    (rule(["secrets"], ["get"], names=["db"]), [], []),
    (rule(["*"], ["get", "list"]), ["secrets", "exec", "node_proxy"], ["secrets"]),
    (rule(["pods"], ["create"]), ["create_pods"], []),
    (rule(["deployments"], ["*"], ["apps"]), ["create_pods"], []),
    (rule(["deployments"], ["create"]), [], []),  # core 그룹에는 deployments 가 없다
    (rule(["*/exec"], ["create"]), ["exec"], []),
    (rule(["clusterroles"], ["bind"], RBAC), ["escalate"], []),  # RoleBinding 으로는 ClusterRole 을 못 다룬다
    (rule(["roles"], ["escalate"], RBAC), ["escalate"], ["escalate"]),
    (rule(["clusterroles"], ["bind"], RBAC, ["view"]), ["escalate_named"], []),
    (rule(["serviceaccounts/token"], ["create"]), ["escalate"], ["escalate"]),
    (rule(["serviceaccounts/token"], ["create"], names=["me"]), [], []),
    (rule(["pods", "pods/log"], ["get", "list"]), [], []),
])
def test_rule_risks(r, cluster, namespace):
    assert E.rule_risks(r, True) == cluster
    assert E.rule_risks(r, False) == namespace


def _by_name(out):
    return {f"{a['namespace']}/{a['name']}": a for a in out["service_accounts"]}


def test_build_merges_direct_and_inherited_grants():
    out = E.build(
        [("app", "web"), ("ci", "deployer"), ("ops", "agent")],
        {(None, "cluster-admin"): [ADMIN], (None, "secret-reader"): [rule(["secrets"], ["get"])]},
        [binding("deployer-admin", "cluster-admin", subject("User", "system:serviceaccount:ci:deployer")),
         binding("ops-secrets", "secret-reader", subject("Group", "system:serviceaccounts:ops"), ns="vault"),
         binding("humans", "cluster-admin", subject("User", "alice"), subject("Group", "admins")),
         binding("broken", "gone", subject("ServiceAccount", "web", "app"), ns="app", role_kind="Role")],
        {("ci", "deployer"): ["runner-1"]},
    )
    assert [a["name"] for a in out["service_accounts"]] == ["deployer", "agent", "web"]  # 위험한 순
    rows = _by_name(out)
    admin = rows["ci/deployer"]
    assert (admin["level"], admin["pod_count"], admin["risks"][0]["cluster"]) == ("critical", 1, True)
    agent = rows["ops/agent"]
    assert (agent["level"], agent["binding_count"]) == ("warning", 0)
    assert agent["risks"][0]["namespaces"] == ["vault"]
    assert agent["grants"][0]["via"] == "system:serviceaccounts:ops"
    assert rows["app/web"]["level"] == "ok"
    assert {r["name"]: r["missing"] for r in out["roles"]} == {"cluster-admin": False, "secret-reader": False, "gone": True}


def test_system_accounts_with_custom_bindings_stay_visible():
    out = E.build(
        [("kube-system", "gc"), ("kube-system", "tiller"), ("app", "web")],
        {(None, "cluster-admin"): [ADMIN]},
        [binding("system:controller:gc", "cluster-admin", subject("ServiceAccount", "gc", "kube-system")),
         binding("tiller", "cluster-admin", subject("ServiceAccount", "tiller", "kube-system"))],
        None,
    )
    rows = _by_name(out)
    assert {k: v["system"] for k, v in rows.items()} == {"kube-system/gc": True, "kube-system/tiller": False, "app/web": False}
    assert rows["app/web"]["pod_count"] is None


def _svc(**overrides):
    """raw LIST 응답(JSON 바이트)을 돌려주는 대역 — 실제 읽기 경로를 그대로 탄다."""
    def lister(*items):
        return lambda **_: NS(data=json.dumps({"metadata": {}, "items": list(items)}), release_conn=lambda: None)

    meta = {"namespace": "ci", "name": "deployer"}
    fns = {
        "list_service_account_for_all_namespaces": lister({"metadata": meta}),
        "list_role_for_all_namespaces": lister(),
        "list_cluster_role": lister({"metadata": {"name": "root"}, "rules": [
            {"apiGroups": ["*"], "resources": ["*"], "verbs": ["*"]}, {"nonResourceURLs": ["*"], "verbs": ["*"]}]}),
        "list_role_binding_for_all_namespaces": lister(),
        "list_cluster_role_binding": lister({
            "metadata": {"name": "deployer-root"}, "roleRef": {"kind": "ClusterRole", "name": "root"},
            "subjects": [{"kind": "ServiceAccount", "namespace": "ci", "name": "deployer"}]}),
        "list_pod_for_all_namespaces": lister(
            {"metadata": {"namespace": "ci", "name": "p1"}, "spec": {"serviceAccountName": "deployer"}}),
        **overrides,
    }
    return NS(rbac=NS(**fns), core=NS(**fns), _binding_row=RbacService._binding_row)


def test_effective_reads_raw_lists():
    out = E.effective(_svc())
    [row] = out["service_accounts"]
    assert (row["level"], row["pods"], out["errors"]) == ("critical", ["p1"], [])
    assert out["roles"][0]["rules"][1]["non_resource_urls"] == ["*"]


def _timeout(**_):
    raise TimeoutError("timed out")


def test_effective_keeps_result_without_pods():
    out = E.effective(_svc(list_pod_for_all_namespaces=_timeout))
    assert out["service_accounts"][0]["pod_count"] is None and out["errors"]


def test_effective_fails_when_bindings_are_cut():
    """바인딩을 못 읽었는데 「정상」으로 보이면 안 된다."""
    with pytest.raises(ValueError, match="ClusterRoleBinding"):
        E.effective(_svc(list_cluster_role_binding=_timeout))
