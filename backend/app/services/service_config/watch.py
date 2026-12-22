"""서비스 구성 — 변경 감지(ETCD·CONTAINERD·CILIUM·정적 파드·KUBELET). LINUX 는 노드 파라미터 에이전트(``node_param_watch``)가 맡는다.

흐름
1. 스냅샷이 저장되면 ``after_store`` 가 같은 컴포넌트의 직전 스냅샷과 관리 대상 키를 비교해 ``ServiceConfigChange`` 로 남긴다
   (같은 스냅샷은 두 번 기록하지 않음). 드리프트(기준 버전과 다른 노드 값)는 ``status.drift`` 가 화면에서 그때그때 계산한다.
2. 값이 들어오는 경로: 주기 K8S API 수집(``collect_cluster`` — 정적 파드·cilium-config, Celery Beat 디스패처) ·
   노드 파라미터 에이전트 파일 보고(``ingest_agent_files`` — containerd·kubelet 설정 파일) · 수동 수집(K8S API·SSH) · 적용.

설정(AppSetting ``service_config.watch``, admin): 켜기 · 주기(분). 실패는 fail-safe(로그·errors).
"""
from __future__ import annotations

import hashlib
import logging
from datetime import datetime
from types import SimpleNamespace
from typing import Any, Iterable, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import ClusterConfigSnapshot
from app.models.cluster import Cluster
from app.models.service_config import ServiceConfigChange, ServiceConfigVersion
from app.services.service_config import current as C
from app.services.service_config import registry_hosts as RH
from app.services.service_config import view as V
from app.services.service_config.catalog_seed import SERVICE_KEYS

logger = logging.getLogger(__name__)

SETTINGS_KEY = "service_config.watch"
SETTINGS_DEFAULTS: dict[str, Any] = {
    "enabled": True,
    "interval_min": 5,
}
WATCHED_SERVICES = tuple(s for s in SERVICE_KEYS if s != "linux")
# 노드별로 저장되는 컴포넌트만 변경을 비교한다(버전 수집의 대표 파드 1개 — ``etcd``·``kube_apiserver`` 등은 노드가 바뀔 수 있어 제외).
_NODE_PREFIXES = ("static_pod:", "containerd_config:", "kubelet_config:", "etcd_systemd:", "nic:")
_CLUSTER_COMPONENTS = ("cilium_config",)
AGENT_FILE_IDS = {"containerd": "containerd_config", "kubelet": "kubelet_config"}  # 파일 id → 적용 설정 경로 키
AGENT_FILE_MAX = 256 * 1024


# ── 설정 ─────────────────────────────────────────────────────────────────────

def _normalize(stored: Any) -> dict[str, Any]:
    out = {**SETTINGS_DEFAULTS, **(stored if isinstance(stored, dict) else {})}
    out["enabled"] = bool(out["enabled"])
    try:
        out["interval_min"] = max(1, min(int(out["interval_min"]), 1440))
    except (TypeError, ValueError):
        out["interval_min"] = SETTINGS_DEFAULTS["interval_min"]
    return {k: out[k] for k in SETTINGS_DEFAULTS}


def get_settings(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return _normalize(None)
    return _normalize(row.value if row else None)


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    prev = row.value if row and isinstance(row.value, dict) else {}
    merged = _normalize({**prev, **{k: v for k, v in patch.items() if v is not None}})
    if row:
        row.value = merged
    else:
        db.add(AppSetting(key=SETTINGS_KEY, value=merged))
    db.commit()
    return merged


# ── 변경 비교 ────────────────────────────────────────────────────────────────

def watchable(component: str) -> bool:
    return component in _CLUSTER_COMPONENTS or component.startswith(_NODE_PREFIXES)


def services_of(component: str) -> list[str]:
    return [s for s in WATCHED_SERVICES if C.wants_component(s, component)]


def diff_snapshots(service: str, items: list[Any], component: str, prev_data: Any, new_data: Any) -> list[dict[str, Any]]:
    """순수 계산 — 같은 컴포넌트의 두 스냅샷에서 관리 대상 키 값이 달라진 것(노드별)."""
    def vals(data: Any) -> dict[str, dict[str, str]]:
        snap = SimpleNamespace(component=component, data=data or {}, collected_at=None)
        return C.current_values(service, [snap], items)["values"]

    before, after = vals(prev_data), vals(new_data)
    out: list[dict[str, Any]] = []
    for it in items:
        b, a = before.get(it.key) or {}, after.get(it.key) or {}
        for node in sorted(set(b) | set(a)):
            if C.norm(b.get(node)) != C.norm(a.get(node)):
                out.append({"key": it.key, "node": node, "old": b.get(node), "new": a.get(node)})
    if service == "containerd" and component.startswith("containerd_config:"):
        node = component.split(":", 1)[1]
        out += [{**ch, "node": node} for ch in RH.diff_registry(prev_data, new_data)]
    return out


def carry_registry(db: Session, cluster_id: Any, component: str, data: dict[str, Any]) -> dict[str, Any]:
    """certs.d 를 읽지 않은 저장(에이전트 config.toml 보고·certs.d 끈 수집)은 직전 스냅샷의 레지스트리 수집 결과를 이어받는다
    — 그러지 않으면 저장 때마다 레지스트리가 사라졌다 생겼다 하는 변경으로 보인다."""
    if "registry_hosts" in data:
        return data
    try:
        last = (db.query(ClusterConfigSnapshot)
                .filter(ClusterConfigSnapshot.cluster_id == cluster_id, ClusterConfigSnapshot.component == component)
                .order_by(ClusterConfigSnapshot.collected_at.desc()).first())
    except Exception:  # noqa: BLE001
        db.rollback()
        return data
    rh = (last.data or {}).get("registry_hosts") if last is not None and isinstance(last.data, dict) else None
    return {**data, "registry_hosts": rh} if rh is not None else data


def after_store(db: Session, cluster: Cluster, component: str, source: str, now: Optional[datetime] = None) -> list[dict[str, Any]]:
    """방금 저장된 스냅샷과 직전 스냅샷을 비교해 변경 이력을 남긴다(같은 스냅샷은 한 번만). 실패는 삼킨다."""
    if not watchable(component):
        return []
    try:
        snaps = (db.query(ClusterConfigSnapshot)
                 .filter(ClusterConfigSnapshot.cluster_id == cluster.id, ClusterConfigSnapshot.component == component)
                 .order_by(ClusterConfigSnapshot.collected_at.desc()).limit(2).all())
        if len(snaps) < 2:
            return []
        new, prev = snaps
        if db.query(ServiceConfigChange.id).filter(ServiceConfigChange.to_snapshot_id == new.id).first():
            return []
        now = now or datetime.utcnow()
        changes: list[dict[str, Any]] = []
        for svc in services_of(component):
            for ch in diff_snapshots(svc, V.load_items(db, svc), component, prev.data, new.data):
                ch["service"] = svc
                changes.append(ch)
                db.add(ServiceConfigChange(
                    cluster_id=cluster.id, service=svc, node=ch["node"], key=ch["key"],
                    old_value=C.norm(ch["old"]), new_value=C.norm(ch["new"]), source=source,
                    component=component, to_snapshot_id=new.id, detected_at=now,
                ))
        return changes
    except Exception as exc:  # noqa: BLE001 — 감지 실패가 수집·적용을 막지 않는다
        db.rollback()
        logger.warning("service-config after_store failed %s: %s", component, exc)
        return []


def store_and_watch(db: Session, cluster: Cluster, component: str, category: Optional[str], version: Optional[str],
                    data: dict[str, Any], now: datetime, source: str) -> bool:
    """스냅샷 저장(내용 같으면 생략) + 저장됐으면 변경 비교. 호출자가 commit 한다."""
    from app.services.config_snapshot import store_if_changed

    stored = store_if_changed(db, cluster.id, component, category, version, data, now)
    if stored:
        db.flush()
        after_store(db, cluster, component, source, now)
    return stored


# ── 주기 수집(K8S API) ───────────────────────────────────────────────────────

def opted_in_cluster_ids(db: Session) -> list[UUID]:
    """V1 을 만든(설정 버전이 있는) 클러스터만 주기 수집한다 — 서비스 구성을 쓰지 않는 클러스터에 부하를 주지 않게."""
    return [cid for (cid,) in db.query(ServiceConfigVersion.cluster_id).distinct().all()]


def collect_cilium_config(db: Session, cluster: Cluster, source: str = "k8s_api") -> dict[str, Any]:
    from app.services.service_config import apply as A

    cfg = A.get_settings(db)
    try:
        core, _apps = A.k8s_apis(cluster)
        cm = core.read_namespaced_config_map(cfg["cilium_configmap"], cfg["cilium_namespace"], _request_timeout=15)
    except Exception as exc:  # noqa: BLE001
        status = getattr(exc, "status", None)
        return {"changed": False, "error": None if status == 404 else f"cilium-config 조회 실패: {str(exc)[:160]}"}
    data = dict(cm.data or {})
    version = data.get("cilium-version") or data.get("cni-version")
    changed = store_and_watch(db, cluster, "cilium_config", "cni", version, {"data": data}, datetime.utcnow(), source)
    return {"changed": changed, "error": None}


def collect_cluster(db: Session, cluster: Cluster) -> dict[str, Any]:
    """한 클러스터 주기 수집 — 정적 파드(노드별) + cilium-config → 변경 이력."""
    from app.services.service_config import collect as CL

    out: dict[str, Any] = {"cluster": cluster.name, "errors": []}
    sp = CL.collect_static_pods(db, cluster, source="k8s_api")
    out["static_pods_changed"] = sp["changed"]
    out["errors"] += sp["errors"]
    cil = collect_cilium_config(db, cluster)
    if cil["error"]:
        out["errors"].append(cil["error"])
    db.commit()
    return out


def due_clusters(db: Session, now: datetime, last_runs: dict[str, float]) -> list[Cluster]:
    """순수 판정에 가까운 선택 — 설정이 켜져 있고 주기가 지난 opt-in 클러스터."""
    cfg = get_settings(db)
    if not cfg["enabled"]:
        return []
    ids = set(opted_in_cluster_ids(db))
    if not ids:
        return []
    out = []
    for c in db.query(Cluster).filter(Cluster.id.in_(ids)).all():
        last = last_runs.get(str(c.id))
        if last is None or now.timestamp() - last >= cfg["interval_min"] * 60 - 5:
            out.append(c)
    return out


# ── 노드 파라미터 에이전트 파일 보고 ─────────────────────────────────────────

def agent_file_targets(db: Session) -> list[dict[str, str]]:
    """에이전트가 읽을 파일 목록 — 적용 설정의 경로를 따른다(UI-First)."""
    from app.services.service_config import apply as A

    cfg = A.get_settings(db)
    return [{"id": fid, "path": cfg[key]} for fid, key in AGENT_FILE_IDS.items()]


def _agent_snapshot(db: Session, cluster_id: Any, fid: str, node: str, host: str, path: Optional[str], content: str,
                    now: datetime) -> tuple[str, Optional[str], dict[str, Any]]:
    """파일 내용 → (카테고리, 버전, 스냅샷 데이터). 해석할 수 없으면 ValueError — 쓰다 만 파일을 변경으로 남기지 않는다."""
    base = {"source": "agent", "host": host, "node": node, "config_file": path,
            "sha256": hashlib.sha256(content.encode("utf-8", errors="replace")).hexdigest()}
    if fid == "containerd":
        flat = C.parse_containerd_toml(content)
        if not flat:
            raise ValueError("내용이 비어 있습니다")
        data = {**base, "source_label": f"노드 에이전트 · {path or 'config.toml'}", "flat": flat}
        return "runtime", str(flat.get("version") or "") or None, carry_registry(db, cluster_id, f"containerd_config:{host}", data)
    if not C.parse_kubelet_yaml(content):
        raise ValueError("KubeletConfiguration YAML 이 아닙니다")
    return "kubelet", None, {**base, "config_content": content, "collected_at": now.isoformat()}


def _save_file_errors(agent: Any, seen: dict[str, Optional[str]]) -> None:
    """파일마다 읽지 못한 사유를 남긴다 — 못 읽는 동안에는 변경을 알 수 없어 화면에 보여야 한다."""
    if agent is None:
        return
    errors = {k: v for k, v in {**(agent.file_errors or {}), **seen}.items() if v} or None
    if errors != agent.file_errors:
        agent.file_errors = errors


def ingest_agent_files(db: Session, cluster: Cluster, node: str, host_ip: Optional[str], files: Any) -> dict[str, Any]:
    """에이전트 보고의 ``files`` — {id: {sha256, content?, path?, error?}}. 내용이 온 파일만 스냅샷·변경 비교. fail-safe."""
    from app.models.node_param_watch import NodeParamAgent
    from app.services.node_health import config_change

    out: dict[str, Any] = {"stored": [], "errors": []}
    if not isinstance(files, dict) or not files:
        return out
    host = host_ip or node
    now = datetime.utcnow()
    seen: dict[str, Optional[str]] = {}
    agent = db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster.id, NodeParamAgent.node == node).first()
    unread = set(agent.file_errors or {}) if agent else set()
    for fid, f in files.items():
        if fid not in AGENT_FILE_IDS or not isinstance(f, dict):
            continue
        if f.get("error"):
            seen[fid] = str(f["error"])[:200]
            continue
        content = f.get("content")
        path = str(f.get("path") or "")[:300] or None
        component = f"{AGENT_FILE_IDS[fid]}:{host}"
        if content is None and fid in unread:
            # 못 읽던 파일이 같은 내용으로 돌아오면 해시만 온다
            before = config_change.previous(db, cluster.id, component, path)
            if before and before.get("sha256") == f.get("sha256"):
                seen[fid] = None
        if not isinstance(content, str) or len(content) > AGENT_FILE_MAX:
            continue
        try:
            category, version, data = _agent_snapshot(db, cluster.id, fid, node, host, path, content, now)
            before = config_change.previous(db, cluster.id, component, path)
            if store_and_watch(db, cluster, component, category, version, data, now, "agent"):
                out["stored"].append(fid)
                if before:
                    config_change.record(db, cluster.id, fid, node, host, before, data, now)
            db.commit()
            seen[fid] = None
        except Exception as exc:  # noqa: BLE001 — 해석 실패는 그 파일만
            db.rollback()
            seen[fid] = f"해석 실패 {str(exc)[:160]}"
    out["errors"] = [f"{fid}: {e}" for fid, e in seen.items() if e]
    _save_file_errors(agent, seen)
    db.commit()
    return out


# ── 화면 신호(비 LINUX) ──────────────────────────────────────────────────────

def recent_changes(db: Session, cluster: Cluster, service: str, since: datetime, limit: int = 200) -> list[ServiceConfigChange]:
    return (db.query(ServiceConfigChange)
            .filter(ServiceConfigChange.cluster_id == cluster.id, ServiceConfigChange.service == service,
                    ServiceConfigChange.detected_at >= since)
            .order_by(ServiceConfigChange.detected_at.desc()).limit(limit).all())


def after_collect(db: Session, cluster_id: UUID, components: Iterable[str], source: str) -> None:
    """수동 수집(SSH·버전 수집) 뒤 — 저장된 컴포넌트마다 변경 비교."""
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
    if cluster is None:
        return
    for comp in components:
        if watchable(comp):
            after_store(db, cluster, comp, source)
    db.commit()


STATE_KEY = "service_config.watch_state"


def get_state(db: Session) -> dict[str, float]:
    """클러스터별 마지막 주기 수집 시각(epoch) — 디스패처가 주기를 판정한다."""
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == STATE_KEY).first()
    v = row.value if row and isinstance(row.value, dict) else {}
    return {k: float(t) for k, t in v.items() if isinstance(t, (int, float))}


def set_state(db: Session, state: dict[str, float]) -> None:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == STATE_KEY).first()
    if row:
        row.value = dict(state)
    else:
        db.add(AppSetting(key=STATE_KEY, value=dict(state)))
    db.commit()
