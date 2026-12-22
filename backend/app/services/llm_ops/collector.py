"""분석 입력 수집 — 흩어진 점검 결과를 정규화된 signal 목록으로 (DB 읽기만, 노드 명령 없음).

signal = {source, group, severity, title, message, ref, at, evidence, checks[]}
- ``group``: 같은 원인 후보를 묶는 결정적 키(``deep:etcd_defrag`` · ``node:os.thp`` …).
  이슈 fingerprint 는 이 group 에서 나온다 — LLM 이 같은 문제를 다른 말로 써도 이슈가 중복되지 않는다.
- ``checks``: 그 signal 을 확인하는 읽기 전용 명령(런북·노드 인스펙터 정의) — LLM 없이 만드는 규칙 가이드의 원천.
- 증거 문자열은 ``mask_secrets`` 로 가리고 길이를 자른다.
"""
from __future__ import annotations

import hashlib
import json
import shlex
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

SEV_RANK = {"info": 1, "warning": 2, "critical": 3}
SOURCES = ("matrix", "deep", "node", "inspector")
SOURCE_LABELS = {"matrix": "점검 매트릭스", "deep": "심층 점검", "node": "노드 인스펙터", "inspector": "K8S 인스펙터"}
MAX_EVIDENCE = 600


@dataclass
class Snapshot:
    cluster_id: Any
    cluster_name: str
    window_hours: int
    signals: list[dict[str, Any]] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)      # 소스별 읽은 행 수
    dropped: int = 0                                           # max_signals 초과로 뺀 수


def fingerprint(cluster_id: Any, group: str) -> str:
    return hashlib.sha256(f"{cluster_id}|{group}".encode()).hexdigest()[:40]


def _sev(status: Any) -> Optional[str]:
    v = getattr(status, "value", status)
    v = str(v or "").lower()
    if v in ("critical", "fail", "failed", "error"):
        return "critical"
    if v in ("warning", "warn"):
        return "warning"
    if v == "info":
        return "info"
    return None


def _evidence(obj: Any) -> str:
    from app.services.check_matrix_runbook import mask_secrets

    if obj in (None, "", {}, []):
        return ""
    try:
        if isinstance(obj, (dict, list)):
            obj = {k: v for k, v in obj.items() if not str(k).startswith("_")} if isinstance(obj, dict) else obj
            text = json.dumps(mask_secrets(obj), ensure_ascii=False, default=str)
        else:
            text = str(obj)
    except Exception:  # noqa: BLE001
        text = str(obj)
    return text[:MAX_EVIDENCE]


def _iso(v: Optional[datetime]) -> Optional[str]:
    return v.isoformat() + "Z" if v else None


def _matrix(db: Session, cluster_id, since: datetime, snap: Snapshot) -> None:
    from app.models.check_matrix import CheckMatrixItem, CheckMatrixResult
    from app.services import check_matrix_runbook as RB

    rows = (db.query(CheckMatrixResult, CheckMatrixItem)
            .join(CheckMatrixItem, CheckMatrixItem.id == CheckMatrixResult.item_id)
            .filter(CheckMatrixResult.cluster_id == cluster_id, CheckMatrixResult.checked_at >= since).all())
    snap.counts["matrix"] = len(rows)
    for res, item in rows:
        sev = _sev(res.status)
        if not sev:
            continue
        stype = getattr(item.source_type, "value", str(item.source_type))
        checks: list[dict[str, Any]] = []
        if stype == "deep_check" and item.source_ref:
            try:
                checks = [c for c in RB._deep_check_commands(item.source_ref, {}) if c.get("readonly")][:3]
            except Exception:  # noqa: BLE001
                checks = []
        group = f"deep:{item.source_ref}" if stype == "deep_check" and item.source_ref else f"matrix:{item.name}"
        snap.signals.append({
            "source": "matrix", "group": group, "severity": sev, "title": item.name,
            "message": (res.message or "")[:400], "ref": str(item.id), "at": _iso(res.checked_at),
            "evidence": _evidence(res.details), "value": res.value, "checks": checks,
        })


def _deep(db: Session, cluster_id, since: datetime, snap: Snapshot) -> None:
    from app.models.check_definitions import DeepCheckResult
    from app.services import check_matrix_runbook as RB

    rows = (db.query(DeepCheckResult).filter(DeepCheckResult.cluster_id == cluster_id,
                                              DeepCheckResult.checked_at >= since)
            .order_by(DeepCheckResult.checked_at.desc()).limit(500).all())
    snap.counts["deep"] = len(rows)
    seen: set[str] = set()
    for r in rows:   # check_type 별 최신 1건
        if r.check_type in seen:
            continue
        seen.add(r.check_type)
        sev = _sev(r.status)
        if not sev:
            continue
        try:
            checks = [c for c in RB._deep_check_commands(r.check_type, {}) if c.get("readonly")][:3]
        except Exception:  # noqa: BLE001
            checks = []
        snap.signals.append({
            "source": "deep", "group": f"deep:{r.check_type}", "severity": sev, "title": r.check_type,
            "message": (r.message or "")[:400], "ref": str(r.id), "at": _iso(r.checked_at),
            "evidence": _evidence(r.details), "checks": checks,
        })


def _nodes(db: Session, cluster_id, since: datetime, snap: Snapshot) -> None:
    from app.models.node_inspector import NodeInspectRun

    run = (db.query(NodeInspectRun).filter(NodeInspectRun.cluster_id == cluster_id,
                                           NodeInspectRun.started_at >= since,
                                           NodeInspectRun.status == "done")
           .order_by(NodeInspectRun.started_at.desc()).first())
    snap.counts["node"] = len(run.findings or []) if run else 0
    if run is None:
        return
    for f in run.findings or []:
        sev = _sev(f.get("status"))
        if not sev:
            continue
        rem = f.get("remediation") or {}
        checks = [{"kind": "ssh", "command": c, "description": "노드 인스펙터 조치 참고", "readonly": False}
                  for c in (rem.get("commands") or [])[:3] if isinstance(c, str)]
        nodes = f.get("nodes") or []
        snap.signals.append({
            "source": "node", "group": f"node:{f.get('check_id')}", "severity": sev,
            "title": f.get("title") or f.get("check_id"),
            "message": (f.get("message") or "")[:400], "ref": str(run.id), "at": _iso(run.started_at),
            "evidence": _evidence({"nodes": nodes[:20], "node_count": len(nodes)}),
            "checks": checks, "hint": rem.get("inline"),
        })


def _inspector(db: Session, cluster_id, since: datetime, snap: Snapshot) -> None:
    from app.models.inspector import InspectorItem, InspectorResult

    rows = (db.query(InspectorResult, InspectorItem).join(InspectorItem, InspectorItem.key == InspectorResult.item_key)
            .filter(InspectorResult.cluster_id == cluster_id, InspectorResult.checked_at >= since,
                    InspectorItem.enabled.is_(True)).all())
    snap.counts["inspector"] = len(rows)
    for res, item in rows:
        # error 는 어긋난 것이 아니라 값을 못 읽은 것이다(SSH 미입력 등)
        sev = "warning" if res.status == "error" else _sev(res.status)
        if not sev:
            continue
        spec = item.spec or {}
        command = {"bash": spec.get("command"), "k8s_api": f"kubectl get --raw {shlex.quote(str(spec.get('path') or ''))}"}.get(item.executor)
        checks = [{"kind": "ssh" if item.executor == "bash" else "kubectl", "command": command, "description": item.hint,
                   "readonly": True}] if command else []
        nodes = res.nodes or []
        snap.signals.append({
            "source": "inspector", "group": f"inspector:{item.key}", "severity": sev, "title": item.title,
            "message": (res.value or "")[:400], "ref": str(res.id), "at": _iso(res.checked_at),
            "evidence": _evidence({"nodes": nodes[:20], "node_count": len(nodes)}), "checks": checks,
            "hint": item.remediation,
        })


def collect(db: Session, cluster, *, window_hours: int = 24, min_severity: str = "warning",
            max_signals: int = 80, sources: Optional[list[str]] = None, log=None) -> Snapshot:
    since = datetime.utcnow() - timedelta(hours=window_hours)
    snap = Snapshot(cluster_id=cluster.id, cluster_name=cluster.name, window_hours=window_hours)
    wanted = [s for s in (sources or SOURCES) if s in SOURCES]
    fns = {"matrix": _matrix, "deep": _deep, "node": _nodes, "inspector": _inspector}
    for name in wanted:
        try:
            fns[name](db, cluster.id, since, snap)
        except Exception as e:  # noqa: BLE001
            db.rollback()
            snap.counts[name] = -1
            if log:
                log("warn", f"{SOURCE_LABELS[name]} 읽기 실패: {str(e)[:200]}")
            continue
        if log:
            n = sum(1 for s in snap.signals if s["source"] == name)
            log("info", f"{SOURCE_LABELS[name]}: {snap.counts.get(name, 0)}건 읽음 · 이상 {n}건")
    floor = SEV_RANK.get(min_severity, 2)
    sigs = [s for s in snap.signals if SEV_RANK.get(s["severity"], 0) >= floor]
    # 심층 점검과 매트릭스가 같은 check_type 을 가리키면 하나만 남긴다(더 심각한 것).
    best: dict[tuple[str, str], dict[str, Any]] = {}
    out: list[dict[str, Any]] = []
    for s in sigs:
        if s["group"].startswith("deep:"):
            key = ("deep", s["group"])
            cur = best.get(key)
            if cur is None or SEV_RANK[s["severity"]] > SEV_RANK[cur["severity"]]:
                best[key] = s
            continue
        out.append(s)
    out.extend(best.values())
    out.sort(key=lambda s: (-SEV_RANK.get(s["severity"], 0), s["group"]))
    snap.dropped = max(0, len(out) - max_signals)
    snap.signals = out[:max_signals]
    return snap


def groups(signals: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {}
    for s in signals:
        out.setdefault(s["group"], []).append(s)
    return out


def prompt_block(signals: list[dict[str, Any]]) -> str:
    """LLM 입력 — group 별로 묶은 signal 목록(텍스트)."""
    lines: list[str] = []
    for g, items in groups(signals).items():
        top = max(items, key=lambda s: SEV_RANK.get(s["severity"], 0))
        lines.append(f"- group={g} severity={top['severity']} count={len(items)}")
        for s in items[:5]:
            lines.append(f"  · [{SOURCE_LABELS[s['source']]}] {s['title']}: {s['message']}")
            if s.get("evidence"):
                lines.append(f"    evidence: {s['evidence'][:300]}")
            for c in (s.get("checks") or [])[:2]:
                lines.append(f"    runbook: {c.get('command', '')[:200]}")
            if s.get("hint"):
                lines.append(f"    hint: {str(s['hint'])[:200]}")
    return "\n".join(lines)
