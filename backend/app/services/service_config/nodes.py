"""서비스 구성 — 노드 탭(Cloudera Manager 의 Instances/Hosts 처럼): 노드별 적용 버전·재시작 필요·드리프트·현재 값 출처.

- **적용된 버전**: 그 노드가 마지막으로 성공(ok)한 적용 실행의 (그룹, 버전). 적용 이력이 없으면 None.
- **재시작 필요**: 마지막 성공 적용이 '재시작 안 함'(``restart_pending``)으로 파일만 바꿨고, 그 뒤 재시작 실행(``action=restart``)이
  그 노드에서 성공하지 않았다. CONTAINERD·KUBELET(노드), CILIUM(클러스터 하나 = DaemonSet) 만 해당.
- **드리프트**: ``status.drift`` 의 노드별 다른 키.
읽기 전용 — 노드에는 아무것도 하지 않는다.
"""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.service_config import ServiceConfigApplyRun
from app.services.service_config import current as C
from app.services.service_config import status as S
from app.services.service_config import view as V
from app.services.service_config import version_label as VL

# 적용과 재시작을 나눌 수 있는 서비스(설정 파일/ConfigMap 기록 → 프로세스 재시작이 따로인 것).
RESTARTABLE_SERVICES = ("containerd", "kubelet", "cilium")
RUN_SCAN_LIMIT = 300  # 노드 상태 계산에 보는 최근 실행 수


def is_restart_run(run: Any) -> bool:
    return str((run.options or {}).get("action") or "") == "restart"


def node_states_from_runs(runs: list[Any]) -> dict[str, dict[str, Any]]:
    """순수 계산 — 실행(오래된 것부터) → 노드별 {applied_version_no, applied_group_id, applied_at, restart_pending,
    last_restart_at, last_run_status}."""
    out: dict[str, dict[str, Any]] = {}
    for run in runs:
        restart = is_restart_run(run)
        at = run.finished_at or run.started_at
        for r in run.node_results or []:
            node = r.get("node")
            if not node:
                continue
            st = out.setdefault(node, {"applied_version_no": None, "applied_version_label": None, "applied_group_id": None, "applied_at": None,
                                       "restart_pending": False, "last_restart_at": None, "last_result": None})
            st["last_result"] = {"status": r.get("status"), "error": r.get("error"),
                                 "action": "restart" if restart else "apply", "at": at.isoformat() if at else None}
            if r.get("status") != "ok":
                continue
            if restart:
                st["restart_pending"] = False
                st["last_restart_at"] = at.isoformat() if at else None
            else:
                st["applied_version_no"] = run.version_no
                st["applied_version_label"] = VL.label_of(run)
                st["applied_group_id"] = str(run.group_id) if run.group_id else None
                st["applied_at"] = at.isoformat() if at else None
                pending = bool(r.get("restart_pending"))
                if pending:
                    st["restart_pending"] = True
                elif r.get("after") != r.get("before"):  # 실제로 바꾸고 재시작까지 한 적용
                    st["restart_pending"] = False
                    st["last_restart_at"] = at.isoformat() if at else None
    return out


def node_view(db: Session, cluster: Cluster, service: str) -> dict[str, Any]:
    meta = V.service_meta(service)
    items = V.load_items(db, service)
    cur = C.current_values(service, V.latest_snapshots(db, cluster.id, service), items)
    src_by_node: dict[str, dict[str, Any]] = {}
    for s in cur["sources"]:
        prev = src_by_node.get(s["node"])
        if prev is None or (s.get("collected_at") or "") > (prev.get("collected_at") or ""):
            src_by_node[s["node"]] = s
    runs = (db.query(ServiceConfigApplyRun)
            .filter(ServiceConfigApplyRun.cluster_id == cluster.id, ServiceConfigApplyRun.service == service)
            .order_by(ServiceConfigApplyRun.started_at.desc()).limit(RUN_SCAN_LIMIT).all())
    runs.reverse()
    states = node_states_from_runs(runs)
    groups = V.list_groups(db, cluster.id, service) if meta["group_supported"] else []
    group_name = {str(g.id): g.name for g in groups}
    if service in V.GROUPLESS_SERVICES:
        nodes = [C.CLUSTER_NODE]
    else:
        nodes = sorted(set(src_by_node) | {n for n in states if n != C.CLUSTER_NODE})
    membership = V.node_group_map(nodes, groups)
    dr = S.drift(db, cluster, service)
    drift_keys: dict[str, list[str]] = {}
    for r in dr["rows"]:
        drift_keys.setdefault(r["node"], []).append(r["key"])
    active = db.query(ServiceConfigApplyRun.id).filter(
        ServiceConfigApplyRun.cluster_id == cluster.id, ServiceConfigApplyRun.service == service,
        ServiceConfigApplyRun.status == "running").first()
    rows = []
    for n in nodes:
        st = states.get(n) or {}
        gid = membership.get(n)
        src = src_by_node.get(n) or {}
        rows.append({
            "node": n, "group_id": gid, "group_name": group_name.get(gid or "", "기본"),
            "applied_version_no": st.get("applied_version_no"), "applied_version_label": st.get("applied_version_label"),
            "applied_at": st.get("applied_at"),
            "restart_pending": bool(st.get("restart_pending")), "last_restart_at": st.get("last_restart_at"),
            "last_result": st.get("last_result"),
            "drift_keys": sorted(set(drift_keys.get(n, []))),
            "source": src.get("source"), "collected_at": src.get("collected_at"),
        })
    return {
        "service": meta, "restartable": service in RESTARTABLE_SERVICES, "cluster_scoped": service in V.GROUPLESS_SERVICES,
        "baseline_version_no": dr["baseline_version_no"], "baseline_version_label": dr.get("baseline_version_label"),
        "running_run_id": str(active[0]) if active else None,
        "nodes": rows,
        "counts": {"nodes": len(rows), "restart_pending": sum(1 for r in rows if r["restart_pending"]),
                   "drift": sum(1 for r in rows if r["drift_keys"])},
    }


def plan_restart(db: Session, cluster: Cluster, service: str, nodes: Optional[list[str]]) -> dict[str, Any]:
    """재시작 실행 계획 — 대상은 이 서비스의 수집 노드 중 고른 것(없으면 전체). CILIUM 은 DaemonSet 하나."""
    from app.services.service_config import apply as A

    meta = V.service_meta(service)
    if service not in RESTARTABLE_SERVICES:
        raise A.ApplyError(422, f"{meta['label']} 은(는) 재시작만 따로 실행할 수 없습니다(적용이 재시작까지 함께 합니다).")
    versions = V.list_versions(db, cluster.id, service)
    if service in V.GROUPLESS_SERVICES:
        targets = [C.CLUSTER_NODE]
    else:
        items = V.load_items(db, service)
        cur = C.current_values(service, V.latest_snapshots(db, cluster.id, service), items)
        all_nodes = sorted({s["node"] for s in cur["sources"]})
        if nodes:
            unknown = sorted(set(nodes) - set(all_nodes))
            if unknown:
                raise A.ApplyError(422, f"수집된 노드가 아닙니다: {', '.join(unknown[:10])}")
            targets = [n for n in all_nodes if n in set(nodes)]
        else:
            targets = all_nodes
    if not targets:
        raise A.ApplyError(422, "재시작할 노드가 없습니다. 먼저 현재 값을 수집하세요.")
    cfg = A.get_settings(db)
    if service == "cilium":
        commands = [f"K8S API: patch daemonset {cfg['cilium_namespace']}/{cfg['cilium_daemonset']} restartedAt",
                    "K8S API: read daemonset  # 롤아웃 대기"]
    else:
        restart_cmd = cfg["containerd_restart_cmd"] if service == "containerd" else cfg["kubelet_restart_cmd"]
        svc = cfg["containerd_service"] if service == "containerd" else cfg["kubelet_service"]
        commands = ["K8S API: cordon <노드> (옵션) · drain (옵션)", restart_cmd, f"systemctl is-active {svc}",
                    "K8S API: 노드 Ready 대기 → uncordon"]
    return {
        "service": meta, "action": "restart", "group": {"id": None, "name": "기본"},
        "version_no": versions[0].version_no if versions else 0,
        "version_label": VL.label_of(versions[0]) if versions else None,
        "version_status": versions[0].status if versions else None, "baseline_version_no": None,
        "target_mode": "nodes" if nodes else "scope", "scope_nodes": targets,
        "targets": [{"node": n, "host": n} for n in targets], "values": {}, "changes": [], "commands": commands,
    }
