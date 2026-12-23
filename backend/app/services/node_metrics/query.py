"""노드 메트릭 조회식 — 차트메이커가 Prometheus 자리에 쓴다. 응답 모양도 Prometheus 와 같다.

``node_metric{metric="cpu_percent", node=~"w1|w2.*", instance="sda"}`` 와
``avg|max|min|sum [by (node)] (…)`` 만 받는다. 값은 노드가 보고할 때 저장한 이력(``node_metric_samples``)이다.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from itertools import groupby
from typing import Any, Iterable, Iterator, NamedTuple, Optional
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services import cluster_defs as CD
from app.services.node_param_watch.settings import get_settings as agent_settings

NAME = "node_metric"
LABELS = ("metric", "node", "instance")
MAX_READ = 3_000_000        # 묶기 전 값 수 — 노드 500 × 디스크 8 × 6시간(1분 간격)이 144만
MAX_RESULT = 500_000        # 화면으로 보내는 값 수
# 보고를 한두 번 놓쳐도 선이 끊기지 않게 마지막 값을 잇는 길이(보고 주기의 배수)
_STALE_REPORTS = 3
_AGG = {"avg": lambda c: c[0] / c[1], "sum": lambda c: c[0], "min": lambda c: c[2], "max": lambda c: c[3]}
_Points = Iterable[tuple[int, float]]

_SELECTOR = NAME + r"\s*\{(?P<labels>.*)\}"
_QUERY = re.compile(rf"\s*(?:(?P<agg>avg|max|min|sum)\s*(?:by\s*\((?P<by>[^()]*)\)\s*)?\(\s*{_SELECTOR}\s*\)|{_SELECTOR.replace('labels', 'plain')})\s*", re.S)
_MATCHER = re.compile(r'\s*(\w+)\s*(=~|!~|!=|=)\s*"([^"\\]*)"\s*(?:,|$)')


class QueryError(ValueError):
    pass


class Query(NamedTuple):
    metric: str
    matchers: list[tuple[str, bool, re.Pattern[str]]]
    agg: Optional[str]
    by: tuple[str, ...]


def _pattern(op: str, value: str) -> re.Pattern[str]:
    """``=~`` 는 ``|`` 와 ``.*`` 만 — 임의 정규식은 되짚기로 서버를 붙잡을 수 있다."""
    if "~" not in op:
        return re.compile(re.escape(value))
    if re.search(r"[()\[\]{}+?^$]|(?<!\.)\*", value):
        raise QueryError(f'=~ 에는 | 와 .* 만 쓸 수 있습니다: "{value}"')
    return re.compile("|".join(".*".join(re.escape(p) for p in re.split(r"(?:\.\*)+", alt)) for alt in value.split("|")))


def parse(expr: str) -> Query:
    m = _QUERY.fullmatch(expr)
    if not m:
        raise QueryError(f'{NAME}{{metric="cpu_percent"}} 또는 avg|max|min|sum by (node) ({NAME}{{…}}) 모양이어야 합니다')
    body, pos, metric = m["labels"] if m["agg"] else m["plain"], 0, None
    matchers = []
    while body[pos:].strip():
        part = _MATCHER.match(body, pos)
        if not part:
            raise QueryError(f'라벨 조건을 읽지 못했습니다: {body[pos:].strip()[:60]} — 이름="값" 을 쉼표로 나눕니다')
        name, op, value = part.groups()
        if name not in LABELS:
            raise QueryError(f"쓸 수 없는 라벨입니다: {name} ({'·'.join(LABELS)})")
        if name == "metric":
            if op != "=":
                raise QueryError("metric 은 = 로 하나만 고릅니다")
            metric = value
        else:
            matchers.append((name, not op.startswith("!"), _pattern(op, value)))
        pos = part.end()
    if not metric:
        raise QueryError('메트릭을 고르세요: metric="cpu_percent"')
    by = tuple(b.strip() for b in (m["by"] or "").split(",") if b.strip())
    if bad := [b for b in by if b not in LABELS]:
        raise QueryError(f"묶을 수 없는 라벨입니다: {', '.join(bad)} ({'·'.join(LABELS)})")
    return Query(metric, matchers, m["agg"], by)


def _matches(q: Query, labels: dict[str, str]) -> bool:
    return all(bool(p.fullmatch(labels[name])) is want for name, want, p in q.matchers)


def _too_many(count: str) -> QueryError:
    return QueryError(f"값이 너무 많습니다({count}) — 기간을 줄이거나 노드를 고르세요")


def _collect(q: Query, series: Iterable[tuple[dict[str, str], _Points]]) -> list[tuple[dict[str, str], list[tuple[int, float]]]]:
    """계열을 하나씩 읽어 묶음별 합·개수·최소·최대만 남긴다 — 노드 × 디스크 원본을 한꺼번에 들지 않는다."""
    by = q.by if q.agg else LABELS
    groups: dict[tuple[str, ...], dict[int, list[float]]] = {}
    read = 0
    for labels, points in series:
        if not _matches(q, labels):
            continue
        cells = groups.setdefault(tuple(labels[b] for b in by), {})
        for t, v in points:
            read += 1
            if c := cells.get(t):
                c[0] += v
                c[1] += 1
                c[2] = min(c[2], v)
                c[3] = max(c[3], v)
            else:
                cells[t] = [v, 1, v, v]
        if read > MAX_READ:
            raise _too_many(f"{MAX_READ:,}개 넘게 읽음")
    if (size := sum(map(len, groups.values()))) > MAX_RESULT:
        raise _too_many(f"계열 {len(groups):,}개, 값 {size:,}개")
    value = _AGG[q.agg or "avg"]
    return [(dict(zip(by, key)), [(t, value(c)) for t, c in sorted(cells.items())]) for key, cells in sorted(groups.items()) if cells]


def _hold(cells: list[tuple[int, float]], hold: int, n: int) -> Iterator[tuple[int, float]]:
    for (slot, value), nxt in zip(cells, [c[0] for c in cells[1:]] + [n]):
        for t in range(max(slot, 0), min(nxt, slot + hold, n)):
            yield t, value


def _check_metric(db: Session, cluster_id: UUID, key: str) -> None:
    from app.models.node_metric import NodeMetricDef

    if db.get(NodeMetricDef, key) is None and not CD.get(db, cluster_id, "metric", key):
        raise QueryError(f"없는 메트릭입니다: {key}")


def _utc(ts: float) -> datetime:
    return datetime.fromtimestamp(ts, timezone.utc).replace(tzinfo=None)


def _stale(db: Session) -> int:
    return agent_settings(db)["interval_sec"] * _STALE_REPORTS


def query_range(db: Session, cluster_id: UUID, expr: str, start: float, end: float, step: float) -> dict[str, Any]:
    """간격마다 그 안에 받은 값의 평균. 빈 간격은 보고 세 번까지 마지막 값을 잇는다."""
    q = parse(expr)
    _check_metric(db, cluster_id, q.metric)
    n, stale = int((end - start) // step) + 1, _stale(db)
    rows = db.execute(text("""
        SELECT s.node, i.key, floor(extract(epoch FROM s.at - :start) / :step)::int AS slot, avg(i.value::float8)
        FROM node_metric_samples s, jsonb_each_text(s.values -> :metric) i
        WHERE s.cluster_id = :cluster AND s.at >= :since AND s.at <= :until
        GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
    """), {"metric": q.metric, "cluster": cluster_id, "start": _utc(start), "step": step,
           "since": _utc(start - stale), "until": _utc(end)}, execution_options={"stream_results": True})
    hold = max(1, int(-(-stale // step)))
    series = (({"metric": q.metric, "node": node, "instance": instance}, _hold([(r[2], r[3]) for r in group], hold, n))
              for (node, instance), group in groupby(rows, key=lambda r: (r[0], r[1])))
    return {"resultType": "matrix", "result": [
        {"metric": labels, "values": [[start + t * step, repr(v)] for t, v in points]} for labels, points in _collect(q, series)]}


def query_instant(db: Session, cluster_id: UUID, expr: str, at: Optional[float]) -> dict[str, Any]:
    """그 시각에 마지막으로 받은 값."""
    q = parse(expr)
    _check_metric(db, cluster_id, q.metric)
    until = _utc(at) if at else datetime.utcnow()
    rows = db.execute(text("""
        SELECT s.node, i.key, i.value::float8
        FROM (SELECT DISTINCT ON (node) node, values FROM node_metric_samples
              WHERE cluster_id = :cluster AND at > :since AND at <= :until ORDER BY node, at DESC) s,
             jsonb_each_text(s.values -> :metric) i
        ORDER BY 1, 2
    """), {"metric": q.metric, "cluster": cluster_id, "since": until - timedelta(seconds=_stale(db)), "until": until}).all()
    series = (({"metric": q.metric, "node": node, "instance": instance}, [(0, value)]) for node, instance, value in rows)
    ts = until.replace(tzinfo=timezone.utc).timestamp()
    return {"resultType": "vector", "result": [{"metric": labels, "value": [ts, repr(points[0][1])]} for labels, points in _collect(q, series)]}
