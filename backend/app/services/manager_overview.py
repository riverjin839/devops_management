"""DevOps Manager 홈(`/manager`) — 여러 클러스터를 한 화면에서 보는 집계.

새로 수집하지 않는다. 이미 저장된 판정을 클러스터마다 모은다:

- K8S 서비스 = 서비스 구성 상태(``service_config.status.service_status``) — 드리프트·알람·적용 실패·무응답 노드.
- 노드 OS = 서비스 구성의 LINUX(OS)·NIC 상태 + 최근 노드 인스펙터 실행 판정.
- 점검 = 운영 점검 요약(``OpsCheckService.summarize``).
- 알람 = 열린(firing·미확인) 알람 수.

한 클러스터·한 서비스가 실패해도 나머지는 돌려준다(그 칸은 ``unknown`` + 사유). 결과는 클러스터별로
잠깐(``_TTL``) 기억해 화면 여러 개가 같은 집계를 반복하지 않게 한다.

차트는 클러스터마다 Prometheus 범위 질의를 병렬로 보낸다. 질의는 코드가 아니라 AppSetting
``manager.charts`` 에 있고 화면(관리자)에서 고친다 — ``$cluster`` 는 클러스터 이름, ``$w`` 는 rate 창.
"""
from __future__ import annotations

import asyncio
import logging
import threading
import time
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import case, func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster

_log = logging.getLogger(__name__)

K8S_SERVICES = ("kube-apiserver", "etcd", "kube-controller-manager", "kube-scheduler", "kubelet", "containerd", "cilium")
OS_SERVICES = ("linux", "nic")
LEVEL_RANK = {"critical": 0, "unknown": 1, "warning": 2, "ok": 3}

CHARTS_KEY = "manager.charts"
DEFAULT_CHARTS: list[dict[str, Any]] = [
    {"key": "cpu", "title": "클러스터 CPU", "unit": "%", "max": 100,
     "promql": '100 - avg(rate(node_cpu_seconds_total{mode="idle"}[$w])) * 100'},
    {"key": "memory", "title": "클러스터 메모리", "unit": "%", "max": 100,
     "promql": "100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))"},
    {"key": "apiserver", "title": "API 요청", "unit": "req/s", "max": None,
     "promql": "sum(rate(apiserver_request_total[$w]))"},
    {"key": "etcd-fsync", "title": "etcd fsync p99", "unit": "ms", "max": None,
     "promql": "histogram_quantile(0.99, sum by (le) (rate(etcd_disk_wal_fsync_duration_seconds_bucket[$w]))) * 1000"},
]
MAX_CHARTS = 12
_CHART_BUDGET_SECONDS = 20.0

_TTL = 20.0
_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_cache_lock = threading.Lock()


def worst(levels: list[str]) -> str:
    return min(levels, key=lambda lv: LEVEL_RANK.get(lv, 1)) if levels else "ok"


def _check_level(status: str) -> str:
    return {"critical": "critical", "warning": "warning", "healthy": "ok"}.get(status, "ok")


# ── 클러스터 한 개 ─────────────────────────────────────────────────────────────

def _service_rows(db: Session, cluster: Cluster, keys: tuple[str, ...]) -> list[dict[str, Any]]:
    from app.services.service_config import status as S
    from app.services.service_config import view as V

    rows: list[dict[str, Any]] = []
    for key in keys:
        try:
            label = V.service_meta(key)["label"]
        except Exception:  # noqa: BLE001
            label = key
        try:
            s = S.service_status(db, cluster, key, full=False)
            rows.append({
                "key": key, "label": label, "level": s["level"], "reasons": s["reasons"],
                "drift_nodes": len(s["drift"]["nodes"]),
                "alerts": s["alert_counts"]["critical"] + s["alert_counts"]["warning"],
                "alert_counts": dict(s["alert_counts"]),
                "offline_nodes": len(s["offline_nodes"]),
            })
        except Exception as exc:  # noqa: BLE001 — 한 서비스 실패가 나머지를 막지 않게
            db.rollback()
            rows.append({"key": key, "label": label, "level": "unknown", "reasons": [f"상태 판정 실패: {str(exc)[:120]}"],
                         "drift_nodes": 0, "alerts": 0, "alert_counts": {"critical": 0, "warning": 0}, "offline_nodes": 0})
    return rows


def _inspector(db: Session, cluster: Cluster) -> Optional[dict[str, Any]]:
    from app.models.node_inspector import NodeInspectRun

    try:
        run = (db.query(NodeInspectRun)
               .filter(NodeInspectRun.cluster_id == cluster.id, NodeInspectRun.status == "done")
               .order_by(NodeInspectRun.started_at.desc()).first())
    except Exception:  # noqa: BLE001
        db.rollback()
        return None
    if run is None:
        return None
    s = run.summary or {}
    fail, warn = int(s.get("fail") or 0), int(s.get("warn") or 0) + int(s.get("error") or 0)
    return {"run_id": str(run.id), "seq": run.seq, "fail": fail, "warn": warn,
            "level": "critical" if fail else "warning" if warn else "ok",
            "finished_at": run.finished_at.isoformat() if run.finished_at else None}


ALARM_ITEMS_LIMIT = 20


def _alarm_owner(ev, app_by_alert: dict[str, dict[str, Any]]) -> Optional[dict[str, Any]]:
    """알람이 어느 서비스·앱에서 났는가 — 서비스 구성 감시(labels.service)·노드 파라미터 에이전트(LINUX)·앱 서비스(리소스 일치)."""
    from app.services.service_config.status import AGENT_SOURCE, WATCH_SOURCE

    app = app_by_alert.get(str(ev.id))
    if app:
        return {"kind": "app", "id": app["id"], "name": app["name"]}
    key = "linux" if ev.source == AGENT_SOURCE else str((ev.labels or {}).get("service") or "") if ev.source == WATCH_SOURCE else ""
    if key and key in K8S_SERVICES + OS_SERVICES:
        return {"kind": "service", "key": key}
    return None


def _alarms(db: Session, cluster: Cluster, app_rows: Optional[list[dict[str, Any]]] = None) -> dict[str, Any]:
    """열린 알람(firing·미확인) — 위험·경고 수 + 위험 먼저·최근 순 상위 ``ALARM_ITEMS_LIMIT`` 건(이름·대상·귀속 서비스/앱)."""
    from app.models.alert_event import AlertEvent

    out: dict[str, Any] = {"critical": 0, "warning": 0, "items": []}
    base = (db.query(AlertEvent)
            .filter(AlertEvent.cluster_id == cluster.id, AlertEvent.status == "firing", AlertEvent.acked.is_(False)))
    try:
        rows = (base.with_entities(AlertEvent.severity, func.count(AlertEvent.id))
                .group_by(AlertEvent.severity).all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return out
    for sev, n in rows:
        out["critical" if sev == "critical" else "warning"] += int(n)
    if not out["critical"] + out["warning"]:
        return out
    try:
        evs = (base.order_by(case((AlertEvent.severity == "critical", 0), else_=1),
                             AlertEvent.starts_at.desc().nullslast())
               .limit(ALARM_ITEMS_LIMIT).all())
    except Exception:  # noqa: BLE001 — 목록 실패는 개수만 남긴다
        db.rollback()
        return out
    app_by_alert = {aid: a for a in (app_rows or []) for aid in a.get("alert_ids") or []}
    out["items"] = [{
        "id": str(ev.id), "alertname": ev.alertname,
        "severity": "critical" if ev.severity == "critical" else "warning",
        "summary": ev.summary, "namespace": ev.namespace, "resource": ev.resource,
        "starts_at": ev.starts_at.isoformat() if ev.starts_at else None,
        "owner": _alarm_owner(ev, app_by_alert),
    } for ev in evs]
    return out


def _checks(db: Session, cluster: Cluster) -> dict[str, Any]:
    from app.services.ops_check_service import OpsCheckService

    try:
        s = OpsCheckService(db).summarize(cluster.id)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        return {"level": "ok", "status": "none", "critical": 0, "warning": 0, "total": 0, "problems": [],
                "error": str(exc)[:160]}
    counts = s.get("counts") or {}
    return {
        "level": _check_level(s.get("status") or "none"), "status": s.get("status") or "none",
        "critical": int(counts.get("critical") or 0), "warning": int(counts.get("warning") or 0),
        "total": int(s.get("total") or 0),
        "problems": [{"name": p.get("name"), "status": p.get("status"), "message": p.get("message"),
                      "last_run_at": p.get("last_run_at")} for p in (s.get("problems") or [])[:10]],
    }


def cluster_overview(db: Session, cluster: Cluster, apps: Optional[list[dict[str, Any]]] = None,
                     nodes: Optional[tuple[Optional[list[dict]], Optional[str]]] = None) -> dict[str, Any]:
    """``apps`` = 앱 서비스 판정(``manager_apps.apps_status_bulk``), ``nodes`` = (노드 목록, 오류) — 개요가 병렬로 미리 읽는다."""
    from app.services import manager_apps as A

    has_kubeconfig = bool(cluster.kubeconfig_content or cluster.kubeconfig_path)
    k8s = _service_rows(db, cluster, K8S_SERVICES)
    os_rows = _service_rows(db, cluster, OS_SERVICES)
    insp = _inspector(db, cluster)
    node_list = nodes[0] if nodes else None
    os_extra = A.os_summary(db, cluster, node_list)
    os_reasons = list(os_extra["reasons"]) + [r for row in os_rows if row["level"] != "ok" for r in row["reasons"]]
    if insp and insp["level"] != "ok":
        os_reasons.append(f"노드 인스펙터 #{insp['seq']} 실패 {insp['fail']} · 경고 {insp['warn']}")
    os_level = worst([r["level"] for r in os_rows] + ([insp["level"]] if insp else []) + [os_extra["level"]])
    app_rows = apps or []
    apps_level = worst([a["level"] for a in app_rows])
    checks = _checks(db, cluster)
    alarms = _alarms(db, cluster, app_rows)
    alarm_level = "critical" if alarms["critical"] else "warning" if alarms["warning"] else "ok"
    level = worst([r["level"] for r in k8s] + [os_level, checks["level"], alarm_level, apps_level])
    problems: list[str] = []
    if not has_kubeconfig:
        level = worst([level, "unknown"])
        problems.append("kubeconfig 미등록 — K8S 조회 불가")
    return {
        "id": str(cluster.id), "name": cluster.name,
        "operation_level": (cluster.operation_level or "").strip() or None,
        "k8s_version": cluster.k8s_version, "cilium_version": cluster.cilium_version,
        "node_count": cluster.node_count, "has_kubeconfig": has_kubeconfig,
        "prometheus_enabled": bool(getattr(cluster, "prometheus_enabled", False)),
        "level": level, "problems": problems,
        "k8s": {"level": worst([r["level"] for r in k8s]), "services": k8s},
        "os": {"level": os_level, "reasons": os_reasons, "services": os_rows, "inspector": insp,
               "os_label": os_extra["os_label"], "registered": os_extra["registered"]},
        "apps": {"level": apps_level, "items": app_rows},
        "checks": checks, "alarms": alarms,
        "config_issues": sum(r["drift_nodes"] for r in k8s + os_rows),
    }


def overview(db: Session, visible) -> dict[str, Any]:
    """볼 수 있는 클러스터 전부 — ``visible(cluster_id) -> bool``."""
    from app.services import manager_apps as A

    now = time.monotonic()
    out: list[dict[str, Any]] = []
    clusters = [c for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all() if visible(c.id)]
    with _cache_lock:
        hits = {str(c.id): _cache[str(c.id)][1] for c in clusters if str(c.id) in _cache and _cache[str(c.id)][0] > now}
    misses = [c for c in clusters if str(c.id) not in hits]
    # K8S 읽기(앱 서비스 워크로드·노드)는 캐시에 없는 클러스터만, 병렬로 먼저
    apps_by = A.apps_status_bulk(db, misses) if misses else {}
    nodes_by = A.os_nodes_bulk(misses) if misses else {}
    for c in clusters:
        key = str(c.id)
        if key in hits:
            out.append(hits[key])
            continue
        try:
            row = cluster_overview(db, c, apps_by.get(key, []), nodes_by.get(key))
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            _log.warning("manager overview 실패 cluster=%s: %s", c.id, exc)
            row = {"id": key, "name": c.name, "operation_level": c.operation_level, "k8s_version": c.k8s_version,
                   "cilium_version": c.cilium_version, "node_count": c.node_count, "has_kubeconfig": False,
                   "prometheus_enabled": False, "level": "unknown", "problems": [f"집계 실패: {str(exc)[:160]}"],
                   "k8s": {"level": "unknown", "services": []},
                   "os": {"level": "unknown", "reasons": [], "services": [], "inspector": None,
                          "os_label": None, "registered": False},
                   "apps": {"level": "ok", "items": []},
                   "checks": {"level": "ok", "status": "none", "critical": 0, "warning": 0, "total": 0, "problems": []},
                   "alarms": {"critical": 0, "warning": 0, "items": []}, "config_issues": 0}
        with _cache_lock:
            _cache[key] = (now + _TTL, row)
        out.append(row)
    return {"clusters": out, "generated_at": datetime.utcnow().isoformat()}


def invalidate(cluster_id: Optional[UUID | str] = None) -> None:
    with _cache_lock:
        if cluster_id is None:
            _cache.clear()
        else:
            _cache.pop(str(cluster_id), None)


# ── 차트 설정 ─────────────────────────────────────────────────────────────────
# 범위(scope)별 차트 — cluster: 홈(클러스터마다 한 선, ``$cluster``) · app: 앱 서비스 상세(``$ns``·``$pods``)
# · os: 노드 OS 상세(``$cluster``). 모두 ``$w`` = rate 창. AppSetting ``manager.charts`` 한 행에 범위별 목록으로.

DEFAULT_APP_CHARTS: list[dict[str, Any]] = [
    {"key": "app-cpu", "title": "CPU", "unit": "코어", "max": None,
     "promql": 'sum(rate(container_cpu_usage_seconds_total{namespace="$ns",pod=~"$pods",container!=""}[$w]))'},
    {"key": "app-memory", "title": "메모리", "unit": "GiB", "max": None,
     "promql": 'sum(container_memory_working_set_bytes{namespace="$ns",pod=~"$pods",container!=""}) / 1073741824'},
    {"key": "app-restarts", "title": "재시작", "unit": "회", "max": None,
     "promql": 'sum(increase(kube_pod_container_status_restarts_total{namespace="$ns",pod=~"$pods"}[$w]))'},
    {"key": "app-net", "title": "수신 트래픽", "unit": "MB/s", "max": None,
     "promql": 'sum(rate(container_network_receive_bytes_total{namespace="$ns",pod=~"$pods"}[$w])) / 1048576'},
]
DEFAULT_OS_CHARTS: list[dict[str, Any]] = [
    {"key": "os-cpu", "title": "노드 CPU 평균", "unit": "%", "max": 100,
     "promql": '100 - avg(rate(node_cpu_seconds_total{mode="idle"}[$w])) * 100'},
    {"key": "os-memory", "title": "노드 메모리 최대", "unit": "%", "max": 100,
     "promql": "max(100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes))"},
    {"key": "os-disk", "title": "루트 디스크 최대", "unit": "%", "max": 100,
     "promql": 'max(100 * (1 - node_filesystem_avail_bytes{mountpoint="/",fstype!~"tmpfs|overlay"} / node_filesystem_size_bytes{mountpoint="/",fstype!~"tmpfs|overlay"}))'},
    {"key": "os-load", "title": "load1 최대", "unit": "", "max": None, "promql": "max(node_load1)"},
]
SCOPES: dict[str, tuple[str, list[dict[str, Any]]]] = {
    "cluster": ("charts", DEFAULT_CHARTS), "app": ("app_charts", DEFAULT_APP_CHARTS), "os": ("os_charts", DEFAULT_OS_CHARTS),
}


def _clean_chart(raw: Any) -> Optional[dict[str, Any]]:
    """차트 정의 정리 — PromQL 차트는 ``promql``, Grafana 패널 차트는 ``source: grafana`` + ``grafana``."""
    if not isinstance(raw, dict):
        return None
    title = str(raw.get("title") or "").strip()[:60]
    if not title:
        return None
    key = str(raw.get("key") or title).strip()[:40]
    try:
        mx = float(raw["max"]) if raw.get("max") not in (None, "") else None
    except (TypeError, ValueError):
        mx = None
    base = {"key": key, "title": title, "unit": str(raw.get("unit") or "").strip()[:16], "max": mx}
    if raw.get("source") == "grafana":
        from app.services.manager_grafana import clean_grafana

        g = clean_grafana(raw.get("grafana"))
        if g is None:
            return None
        return {**base, "source": "grafana", "grafana": g, "follow_range": raw.get("follow_range", True) is not False}
    promql = str(raw.get("promql") or "").strip()[:2000]
    if not promql:
        return None
    return {**base, "promql": promql}


def _settings_row(db: Session):
    from app.models.app_setting import AppSetting

    try:
        return db.query(AppSetting).filter(AppSetting.key == CHARTS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        return None


def get_charts(db: Session, scope: str = "cluster") -> list[dict[str, Any]]:
    field, defaults = SCOPES[scope]
    row = _settings_row(db)
    items = (row.value or {}).get(field) if row and isinstance(row.value, dict) else None
    if not isinstance(items, list):
        return [dict(c) for c in defaults]
    return [c for c in (_clean_chart(x) for x in items) if c][:MAX_CHARTS]


def set_charts(db: Session, items: list[dict[str, Any]], scope: str = "cluster") -> list[dict[str, Any]]:
    from app.models.app_setting import AppSetting

    field, _ = SCOPES[scope]
    charts = [c for c in (_clean_chart(x) for x in items) if c][:MAX_CHARTS]
    keys = [c["key"] for c in charts]
    if len(set(keys)) != len(keys):
        raise ValueError("차트 키가 겹칩니다.")
    row = db.query(AppSetting).filter(AppSetting.key == CHARTS_KEY).first()
    if row is None:
        db.add(AppSetting(key=CHARTS_KEY, value={field: charts}))
    else:
        row.value = {**(row.value if isinstance(row.value, dict) else {}), field: charts}
    db.commit()
    clear_charts_cache()
    return charts


# ── 차트 질의 ─────────────────────────────────────────────────────────────────

def _range(rng: str) -> tuple[int, str, str]:
    from app.routers.cluster_trends import _RANGE_MAP  # 같은 시간창·step 규칙

    if rng not in _RANGE_MAP:
        raise ValueError(f"range 는 {list(_RANGE_MAP)} 중 하나")
    return _RANGE_MAP[rng]


async def _one(svc, promql: str, start: float, end: float, step: str, deadline: float) -> dict[str, Any]:
    left = deadline - time.monotonic()
    if left <= 0:
        return {"status": "error", "series": None, "error": "시간 예산 초과"}
    try:
        return await asyncio.wait_for(svc.query_range(promql, start, end, step), timeout=left)
    except asyncio.TimeoutError:
        return {"status": "error", "series": None, "error": "시간 예산 초과"}
    except Exception as exc:  # noqa: BLE001
        return {"status": "error", "series": None, "error": str(exc)[:160]}


def _points(series: dict[str, Any]) -> list[list[float]]:
    pts = []
    for ts, v in series.get("values") or []:
        try:
            fv = float(v)
        except (TypeError, ValueError):
            continue
        if fv != fv or fv in (float("inf"), float("-inf")):  # NaN·Inf 제외
            continue
        pts.append([float(ts), round(fv, 3)])
    return pts


def _empty_charts(defs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from app.services.manager_grafana import public_view

    out = []
    for d in defs:
        item = {**{k: d[k] for k in ("key", "title", "unit", "max")}, "series": [], "errors": []}
        if d.get("source") == "grafana":
            item.update(source="grafana", grafana=public_view(d["grafana"]), follow_range=d.get("follow_range", True))
        out.append(item)
    return out


# 홈 차트는 화면이 범위마다 주기적으로 다시 부른다(실시간) — 점 간격을 범위에 맞춰 촘촘하게.
LIVE_STEP = {"30m": "15s", "1h": "15s", "6h": "60s", "24h": "5m", "7d": "30m"}
_CHARTS_TTL = 8.0
_charts_cache: dict[tuple[str, tuple[str, ...]], tuple[float, dict[str, Any]]] = {}


def _step_seconds(step: str) -> int:
    n, unit = int(step[:-1]), step[-1]
    return n * {"s": 1, "m": 60, "h": 3600}[unit]


async def charts(db: Session, visible, rng: str) -> dict[str, Any]:
    """클러스터별 차트 시계열 — Prometheus 연동이 꺼진 클러스터는 ``offline`` 목록으로.

    Grafana live 차트는 Grafana 조회 API 로(클러스터 이름을 ``$cluster`` 매핑 변수에), embed 차트는 질의 없이 정의만.
    같은 범위·같은 클러스터 집합 응답은 ``_CHARTS_TTL`` 초 기억해 여러 화면의 주기 조회가 겹쳐도 한 번만 질의한다.
    """
    from app.services import manager_grafana as G
    from app.services.k8s_efficiency.prometheus import service_for_cluster

    duration, _, window = _range(rng)
    step = LIVE_STEP.get(rng, "60s")
    clusters = [c for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all() if visible(c.id)]
    ckey = (rng, tuple(str(c.id) for c in clusters))
    now_m = time.monotonic()
    with _cache_lock:
        hit = _charts_cache.get(ckey)
        if hit and hit[0] > now_m:
            return hit[1]
    defs = get_charts(db)
    end = time.time()
    start = end - duration
    deadline = now_m + _CHART_BUDGET_SECONDS
    offline: list[dict[str, str]] = []
    jobs: list[tuple[int, Cluster, Any]] = []
    gf_token, gf_verify, gf_hosts = G.query_context(db) if any(d.get("source") == "grafana" for d in defs) else (None, True, [])
    out = _empty_charts(defs)
    for i, d in enumerate(defs):
        if d.get("source") != "grafana" or d["grafana"]["mode"] != "live":
            continue
        g = d["grafana"]
        if G.normalize_host(g["base"]) not in gf_hosts:
            out[i]["errors"].append({"cluster_id": "", "name": "Grafana", "error": "허용되지 않은 Grafana 호스트"})
            continue
        fixed = None if d.get("follow_range", True) else G.fixed_duration(g)
        g_start = end - fixed if fixed else start
        g_step = max(_step_seconds(step), int((end - g_start) / 400)) if fixed else _step_seconds(step)
        for c in clusters:
            jobs.append((i, c, _bounded(G.query_series(gf_token, gf_verify, g, c.name, g_start, end,
                                                        g_step, window), deadline)))
    for c in clusters:
        svc = service_for_cluster(c)
        if svc is None:
            offline.append({"cluster_id": str(c.id), "name": c.name, "reason": "Prometheus 연동 꺼짐"})
            continue
        for i, d in enumerate(defs):
            if d.get("source") == "grafana":
                continue
            q = d["promql"].replace("$cluster", c.name).replace("$w", window)
            jobs.append((i, c, _one(svc, q, start, end, step, deadline)))
    results = await asyncio.gather(*(j[2] for j in jobs)) if jobs else []
    for (i, c, _), res in zip(jobs, results):
        chart = out[i]
        if res.get("status") != "ok":
            chart["errors"].append({"cluster_id": str(c.id), "name": c.name, "error": res.get("error") or res.get("status")})
            continue
        if "points" in res:
            pts = res["points"]
        else:
            series = res.get("series") or []
            if not series:
                continue
            pts = _points(series[0])
        if not pts:
            continue
        chart["series"].append({"cluster_id": str(c.id), "name": c.name, "points": pts, "last": pts[-1][1]})
    body = {"range": rng, "step": step, "charts": out, "offline": offline, "generated_at": end}
    with _cache_lock:
        if len(_charts_cache) > 64:
            _charts_cache.clear()
        _charts_cache[ckey] = (time.monotonic() + _CHARTS_TTL, body)
    return body


async def _bounded(coro, deadline: float) -> dict[str, Any]:
    left = deadline - time.monotonic()
    if left <= 0:
        coro.close()
        return {"status": "error", "error": "시간 예산 초과"}
    try:
        return await asyncio.wait_for(coro, timeout=left)
    except asyncio.TimeoutError:
        return {"status": "error", "error": "시간 예산 초과"}


def clear_charts_cache() -> None:
    with _cache_lock:
        _charts_cache.clear()


async def scoped_charts(db: Session, cluster: Cluster, scope: str, rng: str, name: str,
                        repl: dict[str, str]) -> dict[str, Any]:
    """앱 서비스·노드 OS 상세 차트 — 클러스터 하나, 질의마다 한 선(이름 ``name``)."""
    from app.services.k8s_efficiency.prometheus import service_for_cluster

    duration, step, window = _range(rng)
    defs = [d for d in get_charts(db, scope) if d.get("source") != "grafana"]  # Grafana 패널은 홈 차트만
    out = _empty_charts(defs)
    svc = service_for_cluster(cluster)
    if svc is None:
        return {"range": rng, "step": step, "charts": out,
                "offline": [{"cluster_id": str(cluster.id), "name": cluster.name, "reason": "Prometheus 연동 꺼짐"}]}
    end = time.time()
    deadline = time.monotonic() + _CHART_BUDGET_SECONDS
    qs = []
    for d in defs:
        q = d["promql"].replace("$cluster", cluster.name).replace("$w", window)
        for k, v in repl.items():
            q = q.replace(k, v)
        qs.append(_one(svc, q, end - duration, end, step, deadline))
    results = await asyncio.gather(*qs) if qs else []
    for chart, res in zip(out, results):
        if res.get("status") != "ok":
            chart["errors"].append({"cluster_id": str(cluster.id), "name": cluster.name,
                                    "error": res.get("error") or res.get("status")})
            continue
        series = res.get("series") or []
        if series:
            pts = _points(series[0])
            chart["series"].append({"cluster_id": str(cluster.id), "name": name, "points": pts,
                                    "last": pts[-1][1] if pts else None})
    return {"range": rng, "step": step, "charts": out, "offline": []}
