"""K8S 리소스 변경 기록기 — 주기 LIST → 정규화 본문 해시 비교 → 변경 1건 = 1행.

watch 대신 주기 LIST 다(Celery Beat 디스패처, 클러스터당 Redis 없이 AppSetting 시각으로 주기 판정). 두 수집 사이의 중간 상태는
놓치지만 API 서버에 상주 연결을 두지 않고, 수집 실패가 다음 주기에 저절로 회복된다.

- 처음 보는 종류는 기준점만 만든다(변경 없음) — 켜자마자 수천 건의 「생성」이 쌓이지 않게.
- 목록이 잘렸거나(상한 초과) 실패한 종류는 「삭제」를 판정하지 않는다.
- 설정(AppSetting ``k8s_changes.settings``, admin)에서 감시 종류·제외 네임스페이스·대상 클러스터·주기·보관 일수를 고친다(UI-First).
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta
from typing import Any, Callable, Optional

from kubernetes import client as k8s
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.k8s_change import K8sResourceChange, K8sResourceState
from app.services.cluster_build import live_clusters
from app.services.k8s_changes import normalize as N
from app.services.number_format import fmt_num

logger = logging.getLogger(__name__)

SETTINGS_KEY = "k8s_changes.settings"
STATE_KEY = "k8s_changes.state"

# kind(KIND_MAP 키) → (API 팩토리, 전 네임스페이스 LIST 메서드 이름, namespaced)
KINDS: dict[str, tuple[Callable[[Any], Any], str, bool]] = {
    "deployments": (k8s.AppsV1Api, "list_deployment_for_all_namespaces", True),
    "statefulsets": (k8s.AppsV1Api, "list_stateful_set_for_all_namespaces", True),
    "daemonsets": (k8s.AppsV1Api, "list_daemon_set_for_all_namespaces", True),
    "cronjobs": (k8s.BatchV1Api, "list_cron_job_for_all_namespaces", True),
    "services": (k8s.CoreV1Api, "list_service_for_all_namespaces", True),
    "ingresses": (k8s.NetworkingV1Api, "list_ingress_for_all_namespaces", True),
    "configmaps": (k8s.CoreV1Api, "list_config_map_for_all_namespaces", True),
    "secrets": (k8s.CoreV1Api, "list_secret_for_all_namespaces", True),
    "horizontalpodautoscalers": (k8s.AutoscalingV2Api, "list_horizontal_pod_autoscaler_for_all_namespaces", True),
    "poddisruptionbudgets": (k8s.PolicyV1Api, "list_pod_disruption_budget_for_all_namespaces", True),
    "networkpolicies": (k8s.NetworkingV1Api, "list_network_policy_for_all_namespaces", True),
    "persistentvolumeclaims": (k8s.CoreV1Api, "list_persistent_volume_claim_for_all_namespaces", True),
    "serviceaccounts": (k8s.CoreV1Api, "list_service_account_for_all_namespaces", True),
    "roles": (k8s.RbacAuthorizationV1Api, "list_role_for_all_namespaces", True),
    "rolebindings": (k8s.RbacAuthorizationV1Api, "list_role_binding_for_all_namespaces", True),
    "clusterroles": (k8s.RbacAuthorizationV1Api, "list_cluster_role", False),
    "clusterrolebindings": (k8s.RbacAuthorizationV1Api, "list_cluster_role_binding", False),
    "nodes": (k8s.CoreV1Api, "list_node", False),
}

SETTINGS_DEFAULTS: dict[str, Any] = {
    "enabled": True,
    "interval_min": 5,
    "kinds": ["deployments", "statefulsets", "daemonsets", "cronjobs", "services", "ingresses",
              "configmaps", "secrets", "horizontalpodautoscalers", "nodes"],
    "exclude_namespaces": ["kube-node-lease"],
    "cluster_ids": [],          # 비우면 kubeconfig 가 있는 전 클러스터
    "max_objects_per_kind": 5000,
    "retention_days": 30,
}
_PAGE = 500
_LIST_TIMEOUT = (5, 60)


# ── 설정 ─────────────────────────────────────────────────────────────────────

def _int(v: Any, default: int, lo: int, hi: int) -> int:
    try:
        return max(lo, min(int(v), hi))
    except (TypeError, ValueError):
        return default


def _strs(v: Any) -> list[str]:
    return [str(x).strip() for x in v if str(x).strip()] if isinstance(v, list) else []


def normalize_settings(stored: Any) -> dict[str, Any]:
    s = {**SETTINGS_DEFAULTS, **(stored if isinstance(stored, dict) else {})}
    return {
        "enabled": bool(s["enabled"]),
        "interval_min": _int(s["interval_min"], 5, 1, 1440),
        "kinds": [k for k in _strs(s["kinds"]) if k in KINDS],
        "exclude_namespaces": _strs(s["exclude_namespaces"]),
        "cluster_ids": _strs(s["cluster_ids"]),
        "max_objects_per_kind": _int(s["max_objects_per_kind"], 5000, 100, 100000),
        "retention_days": _int(s["retention_days"], 30, 1, 400),
    }


def _setting_row(db: Session, key: str):
    from app.models.app_setting import AppSetting

    return db.query(AppSetting).filter(AppSetting.key == key).first()


def get_settings(db: Session) -> dict[str, Any]:
    try:
        row = _setting_row(db, SETTINGS_KEY)
    except Exception:  # noqa: BLE001 — 설정 읽기 실패는 기본값으로
        db.rollback()
        return normalize_settings(None)
    return normalize_settings(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = _setting_row(db, SETTINGS_KEY)
    prev = row.value if row and isinstance(row.value, dict) else {}
    merged = normalize_settings({**prev, **{k: v for k, v in patch.items() if v is not None}})
    if row:
        row.value = merged
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=merged))
    db.commit()
    return merged


def get_state(db: Session) -> dict[str, float]:
    row = _setting_row(db, STATE_KEY)
    v = row.value if row and isinstance(row.value, dict) else {}
    return {k: float(t) for k, t in v.items() if isinstance(t, (int, float))}


def set_state(db: Session, state: dict[str, float]) -> None:
    from app.models.app_setting import AppSetting

    row = _setting_row(db, STATE_KEY)
    if row:
        row.value = dict(state)
    else:
        db.add(AppSetting(key=STATE_KEY, value=dict(state)))
    db.commit()


def watched(cfg: dict[str, Any], cluster: Cluster) -> bool:
    return (cfg["enabled"] and bool(cfg["kinds"]) and bool(cluster.kubeconfig_content or cluster.kubeconfig_path)
            and (not cfg["cluster_ids"] or str(cluster.id) in cfg["cluster_ids"]))


def due_clusters(db: Session, now: datetime, last_runs: dict[str, float]) -> list[Cluster]:
    cfg = get_settings(db)
    out = []
    for c in live_clusters(db) if cfg["enabled"] else []:
        if not watched(cfg, c):
            continue
        last = last_runs.get(str(c.id))
        if last is None or now.timestamp() - last >= cfg["interval_min"] * 60 - 5:
            out.append(c)
    return out


# ── 수집 ─────────────────────────────────────────────────────────────────────

def _list_raw(api_client: Any, kind: str, cap: int) -> tuple[list[dict[str, Any]], bool]:
    """전 네임스페이스 LIST(원본 JSON, 페이지). (items, 잘렸나) — 상한을 넘으면 잘린 것으로 본다."""
    factory, method, _ = KINDS[kind]
    fn = getattr(factory(api_client), method)
    items: list[dict[str, Any]] = []
    cont: Optional[str] = None
    while True:
        kw: dict[str, Any] = {"limit": _PAGE, "_preload_content": False, "_request_timeout": _LIST_TIMEOUT}
        if cont:
            kw["_continue"] = cont
        resp = fn(**kw)
        page = json.loads(resp.data)
        items.extend(page.get("items") or [])
        cont = (page.get("metadata") or {}).get("continue")
        if not cont:
            return items, False
        if len(items) >= cap:
            return items[:cap], True


def record_kind(db: Session, cluster_id: Any, kind: str, items: list[dict[str, Any]], *, complete: bool,
                exclude_ns: set[str], now: datetime) -> dict[str, int]:
    """한 종류의 현재 목록을 기준점과 비교해 변경을 남긴다(커밋은 호출자). complete=False 면 삭제를 판정하지 않는다."""
    states = {(s.namespace, s.name): s for s in
              db.query(K8sResourceState).filter(K8sResourceState.cluster_id == cluster_id, K8sResourceState.kind == kind)}
    baseline = not states
    seen: set[tuple[str, str]] = set()
    counts = {"created": 0, "updated": 0, "deleted": 0}

    def change(action: str, ns: str, name: str, d: list[dict[str, Any]], manager: Optional[str], summary: str) -> None:
        counts[action] += 1
        db.add(K8sResourceChange(cluster_id=cluster_id, kind=kind, namespace=ns, name=name, action=action,
                                 summary=summary, diff=d, manager=manager, detected_at=now))

    for obj in items:
        meta = obj.get("metadata") or {}
        ns, name = meta.get("namespace") or "", meta.get("name") or ""
        if not name or ns in exclude_ns:
            continue
        seen.add((ns, name))
        body = N.normalize(kind, obj)
        h = N.body_hash(body)
        st = states.get((ns, name))
        if st is None:
            db.add(K8sResourceState(cluster_id=cluster_id, kind=kind, namespace=ns, name=name, body_hash=h, body=body, seen_at=now))
            if not baseline:
                change("created", ns, name, [], N.last_manager(obj), "생성")
        elif st.body_hash != h:
            d = N.diff(st.body, body)
            change("updated", ns, name, d, N.last_manager(obj), N.summarize(d))
            st.body, st.body_hash, st.seen_at = body, h, now
        else:
            st.seen_at = now
    if complete:
        for key, st in states.items():
            if key not in seen and key[0] not in exclude_ns:
                change("deleted", key[0], key[1], [], None, "삭제")
                db.delete(st)
    return counts


def collect_cluster(db: Session, cluster: Cluster, now: Optional[datetime] = None) -> dict[str, Any]:
    """감시 종류를 차례로 수집·비교. 종류별로 커밋·격리 — 한 종류 실패(RBAC 없음 등)가 나머지를 막지 않는다."""
    from app.services.k8s_client_pool import get_api_client

    cfg = get_settings(db)
    now = now or datetime.utcnow()
    out: dict[str, Any] = {"cluster": cluster.name, "kinds": {}, "errors": {}}
    try:
        api_client = get_api_client(cluster)
    except Exception as exc:  # noqa: BLE001
        out["errors"]["*"] = str(exc)[:300]
        return out
    exclude = set(cfg["exclude_namespaces"])
    for kind in cfg["kinds"]:
        try:
            items, truncated = _list_raw(api_client, kind, cfg["max_objects_per_kind"])
            out["kinds"][kind] = record_kind(db, cluster.id, kind, items, complete=not truncated, exclude_ns=exclude, now=now)
            if truncated:
                out["errors"][kind] = f"{fmt_num(cfg['max_objects_per_kind'])}개 초과 — 삭제 판정 생략"
            db.commit()
        except Exception as exc:  # noqa: BLE001 — 다음 종류로
            db.rollback()
            out["errors"][kind] = str(exc)[:300]
            logger.warning("k8s-changes %s/%s 수집 실패: %s", cluster.name, kind, exc)
    # 감시에서 뺀 종류의 기준점은 지운다 — 다시 켜면 새 기준점부터(그 사이 변경이 한꺼번에 쏟아지지 않게).
    try:
        db.query(K8sResourceState).filter(K8sResourceState.cluster_id == cluster.id,
                                          K8sResourceState.kind.notin_(cfg["kinds"])).delete(synchronize_session=False)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
    return out


def purge_old(db: Session, now: Optional[datetime] = None) -> int:
    cut = (now or datetime.utcnow()) - timedelta(days=get_settings(db)["retention_days"])
    n = db.query(K8sResourceChange).filter(K8sResourceChange.detected_at < cut).delete(synchronize_session=False)
    db.commit()
    return n
