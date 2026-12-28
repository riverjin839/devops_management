"""노드 메트릭 — 정의 관리·보고 처리·조회."""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Iterable, Mapping, Optional
from uuid import UUID

from sqlalchemy.orm import Query, Session

from app.models.node_metric import NodeMetricDef, NodeMetricSample, NodeMetricSource, NodeMetricState
from app.models.node_param_watch import NodeParamAgent
from app.services import cluster_defs as CD
from app.services.node_health import view as health_view
from app.services.node_health.settings import get_settings as health_settings
from app.services.node_metrics import catalog as K
from app.services.node_metrics import commands as C
from app.services.node_metrics import engine as E
from app.services.node_metrics import formula as F
from app.services.node_metrics.settings import get_settings
from app.services.node_param_watch.settings import get_settings as agent_settings
from app.services.node_param_watch.settings import version_tuple

logger = logging.getLogger(__name__)

KEY_RE = re.compile(r"^[a-z][a-z0-9_]{1,63}$")
_FIELD_RE = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
RAW_MAX = 32 * 1024
# 초당 값은 이만큼 떨어진 두 보고로 계산한다 — 설정 파일 변경으로 앞당긴 보고끼리 비교하면 값이 튄다.
MIN_RATE_SECONDS = 10.0
METRIC_COLUMNS = ("name", "area", "source_key", "per_line", "fields", "formula", "unit", "direction", "warn", "crit", "alert", "in_table", "enabled",
                  "description")
SOURCE_COLUMNS = ("name", "command", "description")
# 서로 맞아야 하는 값은 하나만 달라도 함께 저장한다 — 공통 정의가 나중에 바뀌어도 클러스터 값끼리 어긋나지 않는다
_TOGETHER = (("source_key", "per_line", "fields", "formula"), ("direction", "warn", "crit"))


# ── 정의 ─────────────────────────────────────────────────────────────────────

def seed(db: Session) -> int:
    """기본 정의 중 DB 에 없는 것만 넣는다. 기본 정의는 지울 수 없고 끄기만 되므로 되살아나는 일은 없다."""
    added = 0
    have = {k for (k,) in db.query(NodeMetricSource.key)}
    for s in K.SOURCES:
        if s["key"] not in have:
            db.add(NodeMetricSource(**s, builtin=True))
            added += 1
    db.flush()
    have = {k for (k,) in db.query(NodeMetricDef.key)}
    for key, m in K.METRIC_DEFAULTS.items():
        if key not in have:
            db.add(NodeMetricDef(**m, builtin=True))
            added += 1
    db.commit()
    return added


def metric_dict(m: NodeMetricDef) -> dict[str, Any]:
    default = K.METRIC_DEFAULTS.get(m.key)
    out = {"key": m.key, **{c: getattr(m, c) for c in METRIC_COLUMNS}, "builtin": m.builtin, "updated_by": m.updated_by,
           "updated_at": m.updated_at.isoformat() if m.updated_at else None}
    out["changed"] = bool(m.builtin and default and any(out[c] != default[c] for c in METRIC_COLUMNS))
    return out


def source_dict(s: NodeMetricSource, used: int) -> dict[str, Any]:
    default = K.SOURCE_DEFAULTS.get(s.key)
    out = {"key": s.key, **{c: getattr(s, c) for c in SOURCE_COLUMNS}, "builtin": s.builtin, "used": used, "updated_by": s.updated_by,
           "updated_at": s.updated_at.isoformat() if s.updated_at else None}
    out["changed"] = bool(s.builtin and default and any((out[c] or "") != default[c] for c in SOURCE_COLUMNS))
    return out


def metric_query(db: Session, enabled_only: bool = False) -> Query:
    q = db.query(NodeMetricDef)
    if enabled_only:
        q = q.filter(NodeMetricDef.enabled.is_(True))
    return q.order_by(NodeMetricDef.seq.asc(), NodeMetricDef.name.asc())


def load_metrics(db: Session, enabled_only: bool = False) -> list[NodeMetricDef]:
    return metric_query(db, enabled_only).all()


# ── 클러스터별 정의(D-321) ─────────────────────────────────────────────────────

def cluster_metrics(db: Session, cluster_id: Any, enabled_only: bool = False) -> list[dict[str, Any]]:
    """이 클러스터가 쓰는 메트릭 — 공통 정의에 이 클러스터의 차이를 합친 값."""
    over = CD.rows(db, [cluster_id], ("metric",))[cluster_id]["metric"]
    merged = CD.apply({m.key: {**metric_dict(m), "seq": m.seq} for m in load_metrics(db)}, over)
    rows = [{"changed": False, **m} for m in merged.values() if m["enabled"] or not enabled_only]
    for m in rows:
        if isinstance(m["updated_at"], datetime):
            m["updated_at"] = m["updated_at"].isoformat()
    return sorted(rows, key=lambda m: (m["seq"], m["name"]))


def cluster_sources(db: Session, cluster_id: Any) -> dict[str, dict[str, Any]]:
    over = CD.rows(db, [cluster_id], ("source",))[cluster_id]["source"] if cluster_id else {}
    return CD.apply({s.key: {"key": s.key, **{c: getattr(s, c) for c in SOURCE_COLUMNS}, "builtin": s.builtin, "updated_by": s.updated_by,
                             "updated_at": s.updated_at} for s in db.query(NodeMetricSource)}, over)


def save_cluster_metric(db: Session, cluster_id: Any, key: str, value: Optional[dict[str, Any]], user: str) -> None:
    """``value`` 는 ``METRIC_COLUMNS``·``seq`` 전체, None 이면 이 클러스터에서 뺀다. commit 은 부르는 쪽이 한다."""
    common = db.get(NodeMetricDef, key)
    if value is None:
        _remove(db, cluster_id, "metric", key, common is not None, user)
        return
    check_metric(db, value, cluster_id)
    if common is None:
        CD.put(db, cluster_id, "metric", key, "own", value, user)
        return
    patch = CD.diff({**{c: getattr(common, c) for c in (*METRIC_COLUMNS, "seq")}, "description": common.description or ""}, value)
    for group in _TOGETHER:
        if any(c in patch for c in group):
            patch.update({c: value[c] for c in group})
    CD.put(db, cluster_id, "metric", key, "patch", patch, user)


def save_cluster_source(db: Session, cluster_id: Any, key: str, value: Optional[dict[str, Any]], user: str) -> None:
    common = db.get(NodeMetricSource, key)
    if value is None:
        _remove(db, cluster_id, "source", key, common is not None, user)
        return
    C.parse(value["command"])
    if common is None:
        CD.put(db, cluster_id, "source", key, "own", value, user)
    else:
        CD.put(db, cluster_id, "source", key, "patch", CD.diff({c: getattr(common, c) or "" for c in SOURCE_COLUMNS}, value), user)


def _remove(db: Session, cluster_id: Any, kind: str, key: str, has_common: bool, user: str) -> None:
    if has_common:
        CD.put(db, cluster_id, kind, key, "off", {}, user)
    else:
        CD.drop(db, cluster_id, kind, key)


def check_cluster(db: Session, cluster_id: Any) -> None:
    """뺀 읽기 명령을 쓰는 메트릭이 남지 않았는지."""
    sources = cluster_sources(db, cluster_id)
    lost = [m["name"] for m in cluster_metrics(db, cluster_id) if m["source_key"] not in sources]
    if lost:
        raise ValueError(f"읽기 명령이 없는 메트릭이 있습니다: {', '.join(lost[:3])}{' 외' if len(lost) > 3 else ''}")


def check_metric(db: Session, m: Mapping[str, Any], cluster_id: Any = None) -> C.Read:
    """저장·시험 전 검사 — 문제가 있으면 화면에 그대로 보일 ValueError."""
    if m["area"] not in K.AREAS:
        raise ValueError("영역을 고르세요")
    source = cluster_sources(db, cluster_id).get(m["source_key"])
    if source is None:
        raise ValueError(f"없는 읽기 명령입니다: {m['source_key']}" if m["source_key"] else "읽기 명령을 고르세요")
    names: list[str] = []
    for f in m["fields"]:
        if not _FIELD_RE.match(f["name"]) or f["name"] in F.FUNCTIONS:
            raise ValueError(f"값 이름은 영문 소문자·숫자·밑줄이고 함수 이름과 달라야 합니다: {f['name'] or '(빈 이름)'}")
        if m["per_line"] and (f["line"] or f["word"] == 0):
            raise ValueError("줄마다 값을 낼 때는 줄 머리를 비우고 1번째부터 꺼내세요")
        names.append(f["name"])
    if len(names) != len(set(names)):
        raise ValueError("값 이름이 겹칩니다")
    missing = F.names(F.parse(m["formula"])) - set(names)
    if missing:
        raise ValueError(f"계산식에 쓴 값을 꺼내지 않았습니다: {', '.join(sorted(missing))}")
    warn, crit = m.get("warn"), m.get("crit")
    if warn is not None and crit is not None and (warn > crit if m["direction"] == "gte" else warn < crit):
        raise ValueError("경고 기준이 위험 기준보다 느슨해야 합니다")
    return C.parse(source["command"])


def save_metric(db: Session, key: str, data: dict[str, Any], user: str, create: bool) -> NodeMetricDef:
    row = db.get(NodeMetricDef, key)
    if create:
        if not KEY_RE.match(key):
            raise ValueError("키는 영문 소문자로 시작하고 소문자·숫자·밑줄만 쓸 수 있습니다")
        if row is not None:
            raise ValueError(f"이미 있는 키입니다: {key}")
        row = NodeMetricDef(key=key, builtin=False)
    elif row is None:
        raise LookupError("메트릭을 찾을 수 없습니다")
    check_metric(db, data)
    for c in METRIC_COLUMNS:
        setattr(row, c, data[c])
    row.updated_by = user
    db.add(row)
    db.commit()
    return row


def save_source(db: Session, key: str, data: dict[str, Any], user: str, create: bool) -> NodeMetricSource:
    row = db.get(NodeMetricSource, key)
    if create:
        if not KEY_RE.match(key):
            raise ValueError("키는 영문 소문자로 시작하고 소문자·숫자·밑줄만 쓸 수 있습니다")
        if row is not None:
            raise ValueError(f"이미 있는 키입니다: {key}")
        row = NodeMetricSource(key=key, builtin=False)
    elif row is None:
        raise LookupError("읽기 명령을 찾을 수 없습니다")
    C.parse(data["command"])
    for c in SOURCE_COLUMNS:
        setattr(row, c, data[c])
    row.command = row.command.strip()
    row.updated_by = user
    db.add(row)
    db.commit()
    return row


def delete_metric(db: Session, key: str) -> None:
    row = db.get(NodeMetricDef, key)
    if row is None:
        raise LookupError("메트릭을 찾을 수 없습니다")
    if row.builtin:
        raise ValueError("기본 메트릭은 지울 수 없습니다 — 끄면 수집하지 않습니다")
    CD.forget(db, "metric", key)
    db.delete(row)
    db.commit()


def delete_source(db: Session, key: str) -> None:
    row = db.get(NodeMetricSource, key)
    if row is None:
        raise LookupError("읽기 명령을 찾을 수 없습니다")
    if row.builtin:
        raise ValueError("기본 읽기 명령은 지울 수 없습니다")
    used = [n for (n,) in db.query(NodeMetricDef.name).filter(NodeMetricDef.source_key == key)]
    used += [f"{o.key}(클러스터별)" for o in db.query(CD.Override).filter(CD.Override.kind == "metric", CD.Override.patch["source_key"].astext == key)]
    if used:
        raise ValueError(f"쓰는 메트릭이 있어 지울 수 없습니다: {', '.join(used[:3])}{' 외' if len(used) > 3 else ''}")
    CD.forget(db, "source", key)
    db.delete(row)
    db.commit()


def reset(db: Session, kind: str, key: str, user: str) -> dict[str, Any]:
    """기본값으로 되돌린다."""
    default = (K.METRIC_DEFAULTS if kind == "metric" else K.SOURCE_DEFAULTS).get(key)
    if default is None:
        raise LookupError("기본값이 없는 항목입니다")
    save = save_metric if kind == "metric" else save_source
    save(db, key, default, user, create=False)
    return default


# ── 보고 처리 ────────────────────────────────────────────────────────────────

def _reads(sources: Iterable[Mapping[str, Any]]) -> dict[str, C.Read]:
    out = {}
    for s in sources:
        try:
            out[s["key"]] = C.parse(s["command"])
        except C.CommandError as exc:  # 저장 때 막지만, 백업 복원 등으로 들어온 값에 보고 전체가 죽지 않게 한다
            logger.warning("node metric source %s 해석 실패: %s", s["key"], exc)
    return out


@dataclass(frozen=True)
class Definitions:
    """보고 1건을 처리하는 데 쓰는 정의 — 한 번만 읽어 계산과 에이전트 응답에 함께 쓴다."""
    settings: dict[str, Any]
    metrics: list[dict[str, Any]]     # 켜진 것만
    reads: dict[str, C.Read]
    active: dict[str, C.Read]         # 켜진 메트릭이 쓰는 읽기와, 새로 만들어 원문을 확인하려는 사용자 읽기


# 보고마다 읽으므로 계산에 쓰는 열만 읽는다
_CALC_COLUMNS = [getattr(NodeMetricDef, c) for c in ("key", "name", "source_key", "per_line", "fields", "formula", "unit",
                                                     "direction", "warn", "crit", "alert", "enabled")]


def definitions(db: Session, cluster_id: Any = None) -> Definitions:
    """``cluster_id`` 를 주면 그 클러스터의 차이(D-321)를 합친 정의."""
    cfg = get_settings(db)
    metrics = {m.key: dict(m._mapping) for m in metric_query(db).with_entities(*_CALC_COLUMNS)}
    sources = {s.key: dict(s._mapping) for s in db.query(NodeMetricSource.key, NodeMetricSource.command, NodeMetricSource.builtin)}
    if cluster_id:
        over = CD.rows(db, [cluster_id], ("metric", "source"))[cluster_id]
        metrics, sources = CD.apply(metrics, over["metric"]), CD.apply(sources, over["source"])
    metrics = [m for m in metrics.values() if m["enabled"]]
    reads = _reads(sources.values())
    used = {m["source_key"] for m in metrics} | {k for k, s in sources.items() if not s["builtin"]}
    return Definitions(cfg, metrics, reads, {k: r for k, r in sorted(reads.items()) if k in used} if cfg["enabled"] else {})


def _supports(agent_version: Optional[str], read: C.Read) -> bool:
    return version_tuple(agent_version) >= C.MIN_AGENT.get(read.kind, (0,))


def agent_sources(defs: Definitions, agent_version: Optional[str]) -> list[dict[str, Any]]:
    return [r.as_agent(k) for k, r in defs.active.items() if r.kind != C.SERVER_KIND and _supports(agent_version, r)]


def reads_pods(db: Session, cluster_id: UUID) -> bool:
    """켜진 메트릭이 파드를 읽는가 — 설치 매니페스트에 쿠버네티스 조회 권한을 넣을지 정한다."""
    return any(r.kind == "pods" for r in definitions(db, cluster_id).active.values())


def _server_raw(db: Session, defs: Definitions, cluster_id: UUID, node: str, now: datetime) -> dict[str, Any]:
    """PEP 서버가 읽는 원문 — 에이전트가 보낸 것과 같은 모양으로 넣어 이후 계산이 같다."""
    out = {}
    for key, read in defs.active.items():
        if read.kind == C.SERVER_KIND:
            text = health_view.raw_text(db, cluster_id, node, int(read.targets[0]), now)
            out[key] = {"rev": read.rev, "items": [{"target": "", **({"raw": text} if text else {"error": "상태 판정 기록이 아직 없습니다"})}]}
    return out


def filesystem_mounts(db: Session, cluster_id: UUID) -> list[str]:
    """설치 매니페스트가 읽기 전용으로 연결할 경로. ``/`` 는 기본 마운트로 잰다(``agent-rs`` ``mounted_path``)."""
    return sorted({t for r in _reads(cluster_sources(db, cluster_id).values()).values() if r.kind == "statfs" for t in r.targets} - {"/"})


def _clean_raw(sources: Any) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if not isinstance(sources, dict):
        return out
    for key, entry in list(sources.items())[:100]:
        if not KEY_RE.match(str(key)) or not isinstance(entry, dict):
            continue
        items = []
        for i in (entry.get("items") or [])[:64]:
            if not isinstance(i, dict):
                continue
            item: dict[str, Any] = {"target": str(i.get("target") or "")[:300]}
            if isinstance(i.get("raw"), str):
                item["raw"] = i["raw"][:RAW_MAX].replace("\x00", "")
            else:
                item["error"] = str(i.get("error") or "값이 없습니다")[:300]
            items.append(item)
        out[key] = {"rev": str(entry.get("rev") or "")[:64], "items": items}
    return out


def _settle_http(raw: dict[str, Any], before: Mapping[str, Any], reads: Mapping[str, C.Read]) -> None:
    """연결되지 않은 주소 — 응답한 적이 있는 노드면 끊긴 것(``up 0``)으로 두고, 없으면 그 프로그램이 없는 노드로 보고 비운다."""
    for key, entry in raw.items():
        if key not in reads or reads[key].kind != "http":
            continue
        for item in entry["items"]:
            text = item.get("raw") or ""
            if not text.startswith("up 0"):
                continue
            reason = next((ln[6:] for ln in text.splitlines() if ln.startswith("error ")), "")
            item["error"] = f"응답이 없습니다: {reason}"[:300]
            if not (before.get(key) or {}).get("items"):
                entry["items"], entry["absent"] = [], item["error"]
                break


def ingest(db: Session, defs: Definitions, cluster_id: UUID, node: str, report: Mapping[str, Any]) -> int:
    """보고 1건 저장 — 계산한 메트릭 수를 돌려준다. 이 함수가 commit 한다."""
    raw = _clean_raw(report.get("sources"))
    boot = float(report.get("boot_sec") or 0)
    now = datetime.utcnow()
    raw.update(_server_raw(db, defs, cluster_id, node, now))
    state = db.query(NodeMetricState).filter(NodeMetricState.cluster_id == cluster_id, NodeMetricState.node == node).first()
    _settle_http(raw, state.raw if state else {}, defs.reads)
    if state is None:
        state = NodeMetricState(cluster_id=cluster_id, node=node, issues=[])
        db.add(state)
    elif boot < state.boot_sec:
        state.prev_raw, state.prev_boot_sec = None, None  # 재부팅 — 누적값이 0 부터 다시 시작한다
    elif boot - state.boot_sec >= MIN_RATE_SECONDS:
        state.prev_raw, state.prev_boot_sec = state.raw, state.boot_sec
    state.raw, state.boot_sec, state.received_at = raw, boot, now

    seconds = _seconds(state)
    reads = defs.reads
    splits: dict = {}
    values: dict[str, list[dict[str, Any]]] = {}
    sample: dict[str, dict[str, float]] = {}
    judged = []
    unread: set[str] = set()
    for m in defs.metrics:
        if m["source_key"] not in reads:
            continue
        rows = E.compute(m, reads[m["source_key"]], raw, state.prev_raw, seconds, splits)
        # 상태 집계 메트릭은 노드 상태를 정하지 않는다 — 넣으면 제 판정이 저를 다시 나쁘게 만든다
        if m["alert"] and (m["warn"] is not None or m["crit"] is not None) and reads[m["source_key"]].kind != C.SERVER_KIND:
            judged.append(m)
        if rows:
            values[m["key"]] = [{k: r[k] for k in ("instance", "value", "error")} for r in rows]
            sample[m["key"]] = {r["instance"]: r["value"] for r in rows if r["value"] is not None}
            if not sample[m["key"]] and reads[m["source_key"]].kind in C.SERVICE_KINDS:
                unread.add(m["key"])
    state.values = values
    repeat = health_settings(db)["repeat"]
    state.issues = _issues(db, state, judged, sample, repeat, unread)
    db.add(NodeMetricSample(cluster_id=cluster_id, node=node, at=now, values={k: v for k, v in sample.items() if v}))
    # 주기를 길게 잡아도 연속 판정에 쓸 보고는 남긴다
    keep = now - max(timedelta(hours=defs.settings["history_hours"]), timedelta(seconds=agent_settings(db)["interval_sec"] * (repeat + 1)))
    db.query(NodeMetricSample).filter(NodeMetricSample.cluster_id == cluster_id, NodeMetricSample.node == node,
                                      NodeMetricSample.at < keep).delete(synchronize_session=False)
    db.commit()
    return len(values)


def _issues(db: Session, state: NodeMetricState, metrics: list[dict[str, Any]], sample: Mapping[str, Mapping[str, float]],
            repeat: int, unread: set[str]) -> list[dict[str, Any]]:
    """기준을 연속으로 넘은 것. 지금 값(``sample``)과 앞선 보고 ``repeat - 1`` 번을 지금 기준으로 다시 본다.

    ``unread`` 는 이번에 읽지 못한 메트릭 — API 서버나 etcd 가 멈춘 것을 「복구」로 잘못 알리지 않게 앞 판정을 지킨다.
    """
    past = [v for (v,) in db.query(NodeMetricSample.values).filter(NodeMetricSample.cluster_id == state.cluster_id, NodeMetricSample.node == state.node)
            .order_by(NodeMetricSample.at.desc()).limit(repeat - 1)]
    before = {(i["key"], i["instance"]): i for i in state.issues}
    out = []
    for m in metrics:
        if m["key"] in unread:
            out += [i for i in state.issues if i["key"] == m["key"]]
            continue
        seen = [s.get(m["key"]) or {} for s in (sample, *past)]
        for instance in sorted(set().union(*seen)):
            values = [s.get(instance) for s in seen]
            old = before.get((m["key"], instance))
            level = E.confirm(old and old["level"], [None if v is None else E.level(v, m) for v in values], repeat)
            if level:
                value = next(v for v in values if v is not None)
                out.append({"key": m["key"], "name": m["name"], "unit": m["unit"], "instance": instance, "value": value, "level": level})
    return out


def _seconds(state: NodeMetricState) -> Optional[float]:
    if state.prev_boot_sec is None:
        return None
    gap = state.boot_sec - state.prev_boot_sec
    return gap if gap >= 1 else None


def remove_node(db: Session, cluster_id: UUID, node: str) -> None:
    for model in (NodeMetricState, NodeMetricSample):
        db.query(model).filter(model.cluster_id == cluster_id, model.node == node).delete(synchronize_session=False)
    db.commit()


# ── 조회 ─────────────────────────────────────────────────────────────────────

_RANK = {lv: i for i, lv in enumerate(E.LEVELS)}


def _with_level(rows: list[dict[str, Any]], metric: Mapping[str, Any]) -> list[dict[str, Any]]:
    return [{**r, "level": E.level(r["value"], metric) if r["value"] is not None else None} for r in rows]


def worst(rows: list[dict[str, Any]], metric: Mapping[str, Any]) -> Optional[dict[str, Any]]:
    """대상이 여럿이면 가장 나쁜 하나 — 표 한 칸에 보인다."""
    known = [r for r in rows if r["value"] is not None]
    if not known:
        return rows[0] if rows else None
    sign = 1 if metric["direction"] == "lte" else -1
    return min(known, key=lambda r: (_RANK[r["level"]], sign * r["value"]))


def table_values(db: Session, cluster_id: UUID) -> dict[str, Any]:
    """노드 표용 — 열(표에 보이는 메트릭)과 노드별 가장 나쁜 값, 기준을 넘은 메트릭."""
    metrics = cluster_metrics(db, cluster_id, enabled_only=True)
    nodes: dict[str, Any] = {}
    offline = agent_settings(db)["offline_minutes"]
    stale_before = datetime.utcnow() - timedelta(minutes=offline) if offline else None
    for st in db.query(NodeMetricState.node, NodeMetricState.values, NodeMetricState.received_at).filter(
            NodeMetricState.cluster_id == cluster_id):
        cells: list[dict[str, Any]] = []
        issues: list[dict[str, Any]] = []
        for m in metrics:
            rows = _with_level(st.values.get(m["key"]) or [], m)
            if m["in_table"] and (w := worst(rows, m)):
                cells.append({"key": m["key"], **w})
            issues += [{"key": m["key"], "name": m["name"], "unit": m["unit"], **r} for r in rows if r["level"] in ("critical", "warning")]
        issues.sort(key=lambda r: _RANK[r["level"]])
        nodes[st.node] = {"received_at": st.received_at.isoformat(), "stale": bool(stale_before and st.received_at < stale_before),
                          "cells": cells, "issues": issues}
    columns = [{k: m[k] for k in ("key", "name", "unit", "description")} for m in metrics if m["in_table"]]
    return {"columns": columns, "nodes": nodes}


def overview(db: Session, cluster_id: UUID) -> dict[str, Any]:
    out = table_values(db, cluster_id)
    agents = db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster_id).order_by(NodeParamAgent.node).all()
    rows = [{"node": a.node, "agent_version": a.agent_version,
             "last_seen_at": a.last_seen_at.isoformat() if a.last_seen_at else None,
             **(out["nodes"].get(a.node) or {"received_at": None, "stale": False, "cells": [], "issues": []})} for a in agents]
    rank = {"critical": 0, "warning": 1}
    rows.sort(key=lambda r: (rank[r["issues"][0]["level"]] if r["issues"] else 2 if r["received_at"] else 3, r["node"]))
    return {"enabled": get_settings(db)["enabled"], "columns": out["columns"], "nodes": rows}


def _state(db: Session, cluster_id: UUID, node: str) -> NodeMetricState:
    st = db.query(NodeMetricState).filter(NodeMetricState.cluster_id == cluster_id, NodeMetricState.node == node).first()
    if st is None:
        raise LookupError("이 노드는 아직 메트릭을 보고하지 않았습니다")
    return st


def node_detail(db: Session, cluster_id: UUID, node: str) -> dict[str, Any]:
    st = _state(db, cluster_id, node)
    items = []
    for m in cluster_metrics(db, cluster_id, enabled_only=True):
        items.append({**{k: m[k] for k in ("key", "name", "area", "unit", "description")},
                      "values": _with_level(st.values.get(m["key"]) or [], m)})
    version = _agent_version(db, cluster_id, node)
    old = any(not _supports(version, r) for r in definitions(db, cluster_id).active.values())
    return {"node": node, "received_at": st.received_at.isoformat(), "items": items, "notice": _old_agent(version) if old else None}


def _agent_version(db: Session, cluster_id: UUID, node: str) -> Optional[str]:
    return db.query(NodeParamAgent.agent_version).filter(NodeParamAgent.cluster_id == cluster_id, NodeParamAgent.node == node).scalar()


def _old_agent(version: Optional[str]) -> str:
    need = ".".join(map(str, max(C.MIN_AGENT.values())))
    return f"파드·etcd 는 에이전트 {need} 이상이 읽습니다(지금 {version or '알 수 없음'}) — 설정에서 매니페스트를 다시 받아 적용하세요"


def history(db: Session, cluster_id: UUID, node: str, key: str, minutes: int) -> dict[str, Any]:
    since = datetime.utcnow() - timedelta(minutes=minutes)
    rows = (db.query(NodeMetricSample.at, NodeMetricSample.values[key])
            .filter(NodeMetricSample.cluster_id == cluster_id, NodeMetricSample.node == node, NodeMetricSample.at >= since)
            .order_by(NodeMetricSample.at.asc()).all())
    return {"points": [{"at": at.isoformat() + "Z", "values": [{"instance": i, "value": x} for i, x in v.items()]} for at, v in rows if v]}


def _waiting(db: Session, st: NodeMetricState, key: str, read: C.Read) -> Optional[str]:
    """이 읽기의 원문이 아직 없는 까닭. 있으면 None."""
    if E.items_of(st.raw, key, read.rev):
        return None
    defs = definitions(db, st.cluster_id)
    if key not in defs.active:
        return "쓰는 메트릭이 꺼져 있어 읽지 않습니다" if defs.settings["enabled"] else "수집이 꺼져 있습니다"
    entry = st.raw.get(key) or {}
    if entry.get("absent") and entry["rev"] == read.rev:
        return f"이 노드에는 없는 것으로 봅니다 — {entry['absent']}"
    version = _agent_version(db, st.cluster_id, st.node)
    if not _supports(version, read):
        return _old_agent(version)
    return "다음 보고부터 읽습니다"


def source_raw(db: Session, cluster_id: UUID, node: str, key: str) -> dict[str, Any]:
    """읽기 명령 1개가 이 노드에서 마지막으로 낸 원문."""
    source = cluster_sources(db, cluster_id).get(key)
    if source is None:
        raise LookupError("읽기 명령을 찾을 수 없습니다")
    st, read = _state(db, cluster_id, node), C.parse(source["command"])
    return {"command": source["command"], "received_at": st.received_at.isoformat(), "waiting": _waiting(db, st, key, read),
            "items": [{"instance": C.instance_name(read, t), "target": t, "raw": i.get("raw"), "error": i.get("error")}
                      for t, i in E.items_of(st.raw, key, read.rev).items()]}


def process(db: Session, cluster_id: UUID, node: str, metric: Mapping[str, Any]) -> dict[str, Any]:
    """메트릭 1개를 이 노드의 마지막 원문으로 처음부터 계산한 과정. 저장 전 정의도 그대로 시험한다."""
    read = check_metric(db, metric, cluster_id)
    command = cluster_sources(db, cluster_id)[metric["source_key"]]["command"]
    st = _state(db, cluster_id, node)
    seconds = _seconds(st)
    rows = _with_level(E.compute(metric, read, st.raw, st.prev_raw, seconds), metric)
    checks = []
    for f in metric["fields"]:
        cmd = C.extract_command(command, read, f.get("line") or "", f["word"], f.get("sep") or "", metric["per_line"])
        if cmd:
            checks.append({"name": f["name"], "command": cmd})
    return {
        "command": command,
        "received_at": st.received_at.isoformat(),
        "seconds": seconds if F.needs_previous(F.parse(metric["formula"])) else None,
        "waiting": _waiting(db, st, metric["source_key"], read),
        "checks": checks, "results": rows,
    }
