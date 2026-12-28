"""서비스 구성 — 수집 이력(날짜 단위) · 그날 값 ↔ 현재 값 diff · 그날 값으로 원복(새 버전).

수집 스냅샷(``cluster_config_snapshots``)은 컴포넌트별로 **내용이 바뀔 때만** 새 행이 쌓이므로(에이전트·K8S API 감시·SSH 수집·
적용 후 다시 읽기 모두 같은 표), "그날 끝 시점의 노드 값" = 컴포넌트마다 그날이 끝나기 전 마지막 스냅샷이다.
날짜는 화면의 시간대(``tz_offset_min`` — 브라우저 ``-getTimezoneOffset()``)로 나눈다.
노드에는 아무것도 하지 않는다 — 원복은 그날 값으로 **새 버전(저장됨·미적용)** 을 만들 뿐이고 적용은 노드 탭에서 한다.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models import ClusterConfigSnapshot
from app.models.cluster import Cluster
from app.services.service_config import current as C
from app.services.service_config import view as V

HISTORY_DAYS = 90          # 날짜 목록을 만드는 기간
MAX_SNAPSHOTS = 20000      # 한 서비스에서 읽는 스냅샷 상한(대형 클러스터 보호)


def _conds(service: str):
    spec = C.SERVICE_COMPONENTS[service]
    conds = [ClusterConfigSnapshot.component == c for c in spec["exact"]]
    conds += [ClusterConfigSnapshot.component.like(f"{p}%") for p in spec["prefix"]]
    return conds


def _load(db: Session, cluster_id, service: str, since: datetime) -> list[ClusterConfigSnapshot]:
    """기간 안 스냅샷 전부 + 기간 시작 전 컴포넌트별 마지막 1개(그 시점 값의 바탕)."""
    conds = _conds(service)
    if not conds:
        return []
    base = (db.query(ClusterConfigSnapshot)
            .filter(ClusterConfigSnapshot.cluster_id == cluster_id, or_(*conds), ClusterConfigSnapshot.collected_at < since)
            .order_by(ClusterConfigSnapshot.component.asc(), ClusterConfigSnapshot.collected_at.desc())
            .distinct(ClusterConfigSnapshot.component).all())
    recent = (db.query(ClusterConfigSnapshot)
              .filter(ClusterConfigSnapshot.cluster_id == cluster_id, or_(*conds), ClusterConfigSnapshot.collected_at >= since)
              .order_by(ClusterConfigSnapshot.collected_at.asc()).limit(MAX_SNAPSHOTS).all())
    return base + recent


def as_of(snaps: list[Any], until: Optional[datetime]) -> list[Any]:
    """컴포넌트별로 ``until`` 이전(포함하지 않음) 마지막 스냅샷. ``until`` 이 없으면 최신."""
    latest: dict[str, Any] = {}
    for s in snaps:
        if s.collected_at is None or (until is not None and s.collected_at >= until):
            continue
        cur = latest.get(s.component)
        if cur is None or s.collected_at > cur.collected_at:
            latest[s.component] = s
    return list(latest.values())


def _local_day(ts: datetime, tz: int) -> date:
    return (ts + timedelta(minutes=tz)).date()


def _day_end_utc(day: date, tz: int) -> datetime:
    """화면 시간대 기준 그날이 끝나는 순간(다음 날 0시)을 UTC naive 로."""
    return datetime(day.year, day.month, day.day) + timedelta(days=1) - timedelta(minutes=tz)


def _scope_nodes(db: Session, cluster: Cluster, service: str, group_id: Optional[UUID], nodes: set[str]) -> set[str]:
    meta = V.service_meta(service)
    groups = V.list_groups(db, cluster.id, service) if meta["group_supported"] else []
    membership = V.node_group_map(sorted(nodes), groups)
    gid = str(group_id) if group_id else None
    return {n for n in nodes if membership.get(n) == gid}


def _diff_rows(items: list[Any], then: dict[str, Any], now: dict[str, Any], scope: set[str]) -> list[dict[str, Any]]:
    """키·노드별 그날 값 → 현재 값. 같은 (키, 전, 후) 는 노드를 묶는다."""
    rows: dict[tuple[str, Optional[str], Optional[str]], dict[str, Any]] = {}
    for it in items:
        tv = {n: v for n, v in (then["values"].get(it.key) or {}).items() if n in scope}
        nv = {n: v for n, v in (now["values"].get(it.key) or {}).items() if n in scope}
        for node in sorted(set(tv) | set(nv)):
            a, b = tv.get(node), nv.get(node)
            if a == b or (a is not None and b is not None and C.same_value(a, b) and C.same_value(b, a)):
                continue
            k = (it.key, a, b)
            if k not in rows:
                rows[k] = {"key": it.key, "label": it.label, "section": it.section, "then": a, "now": b,
                           "change": "added" if a is None else ("removed" if b is None else "changed"), "nodes": []}
            rows[k]["nodes"].append(node)
    return sorted(rows.values(), key=lambda r: (r["section"] or "", r["key"], r["then"] or "", r["now"] or ""))


def _source_kinds(sources: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for s in sources:
        label = str(s.get("source") or "").split(" · ")[0].strip() or "수집"
        if label not in out:
            out.append(label)
    return out


def history_days(db: Session, cluster: Cluster, service: str, group_id: Optional[UUID] = None,
                 tz_offset_min: int = 0, days: int = HISTORY_DAYS) -> dict[str, Any]:
    """날짜별 수집 목록 — 그날 들어온 스냅샷 수·출처와, 그날 끝 시점 값이 지금과 다른 키 수."""
    V.service_meta(service)
    group = V._get_group(db, cluster, service, group_id)  # noqa: SLF001
    tz = max(-14 * 60, min(14 * 60, int(tz_offset_min or 0)))
    since = datetime.utcnow() - timedelta(days=days)
    snaps = _load(db, cluster.id, service, since)
    items = V.load_items(db, service)
    now = C.current_values(service, as_of(snaps, None), items)
    by_day: dict[date, list[Any]] = {}
    for s in snaps:
        if s.collected_at and s.collected_at >= since:
            by_day.setdefault(_local_day(s.collected_at, tz), []).append(s)
    gid = group.id if group else None
    out = []
    for day in sorted(by_day, reverse=True):
        day_snaps = by_day[day]
        then = C.current_values(service, as_of(snaps, _day_end_utc(day, tz)), items)
        nodes = {s["node"] for s in then["sources"]} | {s["node"] for s in now["sources"]}
        scope = _scope_nodes(db, cluster, service, gid, nodes)
        rows = _diff_rows(items, then, now, scope)
        day_sources = C.current_values(service, day_snaps, items)["sources"]
        last = max(s.collected_at for s in day_snaps)
        out.append({
            "day": day.isoformat(),
            "last_collected_at": last.isoformat(),
            "snapshots": len(day_snaps),
            "nodes": len({s["node"] for s in day_sources}),
            "sources": _source_kinds(day_sources),
            "changed_keys": len({r["key"] for r in rows}),
        })
    return {"days": out, "window_days": days, "truncated": len(snaps) >= MAX_SNAPSHOTS}


def history_diff(db: Session, cluster: Cluster, service: str, day: date, group_id: Optional[UUID] = None,
                 tz_offset_min: int = 0) -> dict[str, Any]:
    """그날 끝 시점 값 ↔ 현재 값. 바뀌지 않은 키는 ``unchanged`` 로 따로(화면의 '바뀐 것만' 끄기용)."""
    V.service_meta(service)
    group = V._get_group(db, cluster, service, group_id)  # noqa: SLF001
    tz = max(-14 * 60, min(14 * 60, int(tz_offset_min or 0)))
    end = _day_end_utc(day, tz)
    since = min(end - timedelta(days=1), datetime.utcnow() - timedelta(days=HISTORY_DAYS))
    snaps = _load(db, cluster.id, service, since)
    items = V.load_items(db, service)
    then = C.current_values(service, as_of(snaps, end), items)
    now = C.current_values(service, as_of(snaps, None), items)
    nodes = {s["node"] for s in then["sources"]} | {s["node"] for s in now["sources"]}
    scope = _scope_nodes(db, cluster, service, group.id if group else None, nodes)
    rows = _diff_rows(items, then, now, scope)
    changed = {r["key"] for r in rows}
    unchanged = []
    for it in items:
        if it.key in changed:
            continue
        summary = C.summarize({n: v for n, v in (now["values"].get(it.key) or {}).items() if n in scope})
        if summary["value"] is not None:
            unchanged.append({"key": it.key, "label": it.label, "section": it.section, "value": summary["value"],
                              "uniform": summary["uniform"], "node_count": summary["node_count"]})
    then_at = max((s.collected_at for s in as_of(snaps, end)), default=None)
    return {
        "day": day.isoformat(), "then_collected_at": then_at.isoformat() if then_at else None,
        "nodes": sorted(scope), "rows": rows, "unchanged": unchanged,
    }


def restore_day(db: Session, cluster: Cluster, service: str, day: date, group_id: Optional[UUID],
                username: Optional[str], tz_offset_min: int = 0) -> dict[str, Any]:
    """그날 값으로 새 버전(저장됨·미적용)을 만든다 — 바뀐 키만 그날 값(노드 간 다르면 다수 값)으로 되돌린다."""
    diff = history_diff(db, cluster, service, day, group_id, tz_offset_min)
    if not diff["rows"]:
        raise V.ServiceConfigError(422, f"{day.isoformat()} 값이 지금과 같아 되돌릴 것이 없습니다.")
    gid = group_id
    versions = V.list_versions(db, cluster.id, service, gid)
    if gid is None and not versions:
        raise V.ServiceConfigError(422, "기준 버전이 아직 없습니다. 먼저 현재 값을 수집하세요.")
    values = dict(versions[0].values or {}) if versions else {}
    then_by_key: dict[str, dict[str, int]] = {}
    removed: set[str] = set()
    for r in diff["rows"]:
        if r["then"] is None:
            removed.add(r["key"])
            continue
        then_by_key.setdefault(r["key"], {})
        then_by_key[r["key"]][r["then"]] = then_by_key[r["key"]].get(r["then"], 0) + len(r["nodes"])
    for key, counts in then_by_key.items():
        best = max(sorted(counts), key=lambda v: counts[v])
        values[key] = C.to_version_value(best) or best
    for key in removed - set(then_by_key):
        values.pop(key, None)
    base_no = versions[0].version_no if versions else 0
    if not V.diff_values(dict(versions[0].values or {}) if versions else {}, values):
        # 버전은 이미 그날 값이다 — 노드 값만 바뀐 것(드리프트)이라 새 버전 없이 다시 적용하면 된다.
        name = V.VL.label_of(versions[0]) if versions else "최신 버전"
        raise V.ServiceConfigError(422, f"최신 {name} 이(가) 이미 {day.isoformat()} 값과 같습니다 — 노드 값만 바뀌었으니 "
                                        f"노드 탭에서 {name} 을(를) 다시 적용하세요.")
    return V.save_version(db, cluster, service, gid, base_no, values,
                          f"{day.isoformat()} 수집 값으로 원복", username)


def ensure_baseline(db: Session, cluster: Cluster, service: str) -> bool:
    """기본 그룹 버전이 하나도 없고 수집 값이 있으면 V1(가져옴)을 자동으로 만든다. 만들었으면 True.

    여러 replica 가 동시에 화면을 열어도 V1 이 둘 생기지 않게 트랜잭션 advisory lock 으로 직렬화한다
    (``group_id`` NULL 은 유니크 제약이 막지 못한다)."""
    from sqlalchemy import text

    if V.list_versions(db, cluster.id, service):
        return False
    try:
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"svc-cfg-baseline:{cluster.id}:{service}"})
        if V.list_versions(db, cluster.id, service):
            db.rollback()
            return False
        V.import_v1(db, cluster, service, "자동 (첫 수집)")  # 내부에서 commit — 락도 풀린다
        return True
    except V.ServiceConfigError:
        db.rollback()  # 수집 값 없음(422) — 빈 상태로 둔다
        return False
