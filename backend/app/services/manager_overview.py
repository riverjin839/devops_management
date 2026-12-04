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

from sqlalchemy import func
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
                "offline_nodes": len(s["offline_nodes"]),
            })
        except Exception as exc:  # noqa: BLE001 — 한 서비스 실패가 나머지를 막지 않게
            db.rollback()
            rows.append({"key": key, "label": label, "level": "unknown", "reasons": [f"상태 판정 실패: {str(exc)[:120]}"],
                         "drift_nodes": 0, "alerts": 0, "offline_nodes": 0})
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


def _alarms(db: Session, cluster: Cluster) -> dict[str, int]:
    from app.models.alert_event import AlertEvent

    out = {"critical": 0, "warning": 0}
    try:
        rows = (db.query(AlertEvent.severity, func.count(AlertEvent.id))
                .filter(AlertEvent.cluster_id == cluster.id, AlertEvent.status == "firing", AlertEvent.acked.is_(False))
                .group_by(AlertEvent.severity).all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return out
    for sev, n in rows:
        out["critical" if sev == "critical" else "warning"] += int(n)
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


def cluster_overview(db: Session, cluster: Cluster) -> dict[str, Any]:
    has_kubeconfig = bool(cluster.kubeconfig_content or cluster.kubeconfig_path)
    k8s = _service_rows(db, cluster, K8S_SERVICES)
    os_rows = _service_rows(db, cluster, OS_SERVICES)
    insp = _inspector(db, cluster)
    os_reasons = [r for row in os_rows if row["level"] != "ok" for r in row["reasons"]]
    if insp and insp["level"] != "ok":
        os_reasons.append(f"노드 인스펙터 #{insp['seq']} 실패 {insp['fail']} · 경고 {insp['warn']}")
    os_level = worst([r["level"] for r in os_rows] + ([insp["level"]] if insp else []))
    checks = _checks(db, cluster)
    alarms = _alarms(db, cluster)
    alarm_level = "critical" if alarms["critical"] else "warning" if alarms["warning"] else "ok"
    level = worst([r["level"] for r in k8s] + [os_level, checks["level"], alarm_level])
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
        "os": {"level": os_level, "reasons": os_reasons, "services": os_rows, "inspector": insp},
        "checks": checks, "alarms": alarms,
        "config_issues": sum(r["drift_nodes"] for r in k8s + os_rows),
    }


def overview(db: Session, visible) -> dict[str, Any]:
    """볼 수 있는 클러스터 전부 — ``visible(cluster_id) -> bool``."""
    now = time.monotonic()
    out: list[dict[str, Any]] = []
    for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all():
        if not visible(c.id):
            continue
        key = str(c.id)
        with _cache_lock:
            hit = _cache.get(key)
        if hit and hit[0] > now:
            out.append(hit[1])
            continue
        try:
            row = cluster_overview(db, c)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            _log.warning("manager overview 실패 cluster=%s: %s", c.id, exc)
            row = {"id": key, "name": c.name, "operation_level": c.operation_level, "k8s_version": c.k8s_version,
                   "cilium_version": c.cilium_version, "node_count": c.node_count, "has_kubeconfig": False,
                   "prometheus_enabled": False, "level": "unknown", "problems": [f"집계 실패: {str(exc)[:160]}"],
                   "k8s": {"level": "unknown", "services": []},
                   "os": {"level": "unknown", "reasons": [], "services": [], "inspector": None},
                   "checks": {"level": "ok", "status": "none", "critical": 0, "warning": 0, "total": 0, "problems": []},
                   "alarms": {"critical": 0, "warning": 0}, "config_issues": 0}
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

def _clean_chart(raw: Any) -> Optional[dict[str, Any]]:
    if not isinstance(raw, dict):
        return None
    title = str(raw.get("title") or "").strip()[:60]
    promql = str(raw.get("promql") or "").strip()[:2000]
    if not title or not promql:
        return None
    key = str(raw.get("key") or title).strip()[:40]
    try:
        mx = float(raw["max"]) if raw.get("max") not in (None, "") else None
    except (TypeError, ValueError):
        mx = None
    return {"key": key, "title": title, "unit": str(raw.get("unit") or "").strip()[:16], "max": mx, "promql": promql}


def get_charts(db: Session) -> list[dict[str, Any]]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == CHARTS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        row = None
    items = (row.value or {}).get("charts") if row and isinstance(row.value, dict) else None
    if not isinstance(items, list):
        return [dict(c) for c in DEFAULT_CHARTS]
    return [c for c in (_clean_chart(x) for x in items) if c][:MAX_CHARTS]


def set_charts(db: Session, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from app.models.app_setting import AppSetting

    charts = [c for c in (_clean_chart(x) for x in items) if c][:MAX_CHARTS]
    keys = [c["key"] for c in charts]
    if len(set(keys)) != len(keys):
        raise ValueError("차트 키가 겹칩니다.")
    row = db.query(AppSetting).filter(AppSetting.key == CHARTS_KEY).first()
    if row is None:
        db.add(AppSetting(key=CHARTS_KEY, value={"charts": charts}))
    else:
        row.value = {"charts": charts}
    db.commit()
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


async def charts(db: Session, visible, rng: str) -> dict[str, Any]:
    """클러스터별 차트 시계열 — Prometheus 연동이 꺼진 클러스터는 ``offline`` 목록으로."""
    from app.services.k8s_efficiency.prometheus import service_for_cluster

    duration, step, window = _range(rng)
    defs = get_charts(db)
    clusters = [c for c in db.query(Cluster).order_by(Cluster.seq.asc(), Cluster.name.asc()).all() if visible(c.id)]
    end = time.time()
    start = end - duration
    deadline = time.monotonic() + _CHART_BUDGET_SECONDS
    offline: list[dict[str, str]] = []
    jobs: list[tuple[int, Cluster, Any]] = []
    for c in clusters:
        svc = service_for_cluster(c)
        if svc is None:
            offline.append({"cluster_id": str(c.id), "name": c.name, "reason": "Prometheus 연동 꺼짐"})
            continue
        for i, d in enumerate(defs):
            q = d["promql"].replace("$cluster", c.name).replace("$w", window)
            jobs.append((i, c, _one(svc, q, start, end, step, deadline)))
    results = await asyncio.gather(*(j[2] for j in jobs)) if jobs else []
    out = [{**{k: d[k] for k in ("key", "title", "unit", "max")}, "series": [], "errors": []} for d in defs]
    for (i, c, _), res in zip(jobs, results):
        chart = out[i]
        if res.get("status") != "ok":
            chart["errors"].append({"cluster_id": str(c.id), "name": c.name, "error": res.get("error") or res.get("status")})
            continue
        series = res.get("series") or []
        if not series:
            continue
        pts = []
        for ts, v in series[0].get("values") or []:
            try:
                fv = float(v)
            except (TypeError, ValueError):
                continue
            if fv != fv or fv in (float("inf"), float("-inf")):  # NaN·Inf 제외
                continue
            pts.append([float(ts), round(fv, 3)])
        chart["series"].append({"cluster_id": str(c.id), "name": c.name, "points": pts,
                                "last": pts[-1][1] if pts else None})
    return {"range": rng, "step": step, "charts": out, "offline": offline}
