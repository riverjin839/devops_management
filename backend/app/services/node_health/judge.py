"""노드 상태 판정 — 30초마다 규칙을 대 보고, 바뀐 것만 구간·기록·알림으로 남긴다.

메트릭 기준은 보고를 받을 때 이미 「연속으로 넘었는지」까지 정해져 있다(``node_metrics.service.ingest`` 의 ``issues``).
여기서는 그 결과에 무응답·K8S·커널 기준을 더해 노드 하나의 상태를 정한다.
판정할 자료를 못 받은 규칙은 「풀렸다」로 보지 않고 직전 판정을 그대로 둔다.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.node_health import NodeHealthCluster, NodeHealthEvent, NodeHealthSpan, NodeHealthState
from app.models.node_metric import NodeMetricState
from app.models.node_param_watch import NodeParamAgent
from app.services import maintenance as M
from app.services.node_health.observe import cluster_row
from app.services.node_health.settings import RULES, get_settings, level_of
from app.services.node_metrics.settings import get_settings as metric_settings
from app.services.node_param_watch.settings import get_settings as agent_settings
from app.services.work_alarms import service_tz

logger = logging.getLogger(__name__)

# 판정이 이보다 오래 멈췄으면(배포·장애) 그동안은 「미확인」으로 남기고 무응답을 새로 센다
GAP = timedelta(minutes=5)
K8S_FRESH = timedelta(minutes=5)
_RANK = {None: 0, "warning": 1, "critical": 2}
LEVEL_LABEL = {"critical": "위험", "warning": "경고", "info": "복구"}
_NAMES_SHOWN = 10


def _minutes(since: Optional[str], now: datetime) -> float:
    return (now - datetime.fromisoformat(since)).total_seconds() / 60 if since else 0.0


def _clock(at: datetime) -> str:
    return at.replace(tzinfo=timezone.utc).astimezone(service_tz()).strftime("%m. %d. %H:%M")


def fmt_value(value: float, unit: str) -> str:
    if unit.startswith("bytes"):
        n, units = float(value), ["B", "KiB", "MiB", "GiB", "TiB"]
        while abs(n) >= 1024 and len(units) > 1:
            n, units = n / 1024, units[1:]
        return f"{n:.1f} {units[0]}{unit[5:]}"
    return f"{value:.1f}%" if unit == "%" else f"{value:g} {unit}".strip()


class _Judge:
    """클러스터 하나를 한 번 판정한다."""

    def __init__(self, db: Session, cluster: Cluster, row: NodeHealthCluster, now: datetime):
        self.db, self.cluster, self.row, self.now = db, cluster, row, now
        self.cfg = get_settings(db)
        self.rules = self.cfg["rules"]
        self.interval = agent_settings(db)["interval_sec"]
        self.agents = {a.node: a for a in db.query(NodeParamAgent).filter(NodeParamAgent.cluster_id == cluster.id)}
        self.off = {k for k, r in self.rules.items() if not r["enabled"]} | (set() if metric_settings(db)["enabled"] else {"metric"})
        self.metrics = {n: (at, issues) for n, at, issues in db.query(
            NodeMetricState.node, NodeMetricState.received_at, NodeMetricState.issues)
            .filter(NodeMetricState.cluster_id == cluster.id)} if "metric" not in self.off else {}
        self.k8s: dict[str, Any] = row.k8s_nodes or {}
        self.k8s_fresh = bool(row.k8s_at and now - row.k8s_at < K8S_FRESH)
        self.windows = M.active_windows(db, cluster.id, now)
        self.sent: dict[tuple[str, str, str], list[tuple[str, dict[str, Any]]]] = defaultdict(list)
        self.recovered: dict[tuple[str, str], list[tuple[str, dict[str, Any]]]] = defaultdict(list)

    # ── 규칙 ────────────────────────────────────────────────────────────────

    def missed(self, agent: NodeParamAgent) -> int:
        last = max(agent.last_seen_at or self.row.watch_from, self.row.watch_from)
        return int((self.now - last).total_seconds() // self.interval)

    def silent(self, node: str) -> bool:
        agent = self.agents.get(node)
        return agent is None or self.missed(agent) >= (self.rules["heartbeat"]["warn"] or RULES["heartbeat"]["warn"])

    def nodes(self) -> set[str]:
        """판정할 노드 — K8S 목록과 보고 중인 에이전트. K8S 에서 빠지고 조용해진 노드는 없앤 것으로 본다."""
        if self.row.k8s_nodes is None:
            return set(self.agents)
        return set(self.k8s) | {n for n in self.agents if not self.silent(n)}

    def candidates(self, node: str) -> tuple[list[dict[str, Any]], set[str]]:
        """지금 어긋난 것과, 자료가 없어 판정하지 못한 규칙."""
        found: list[dict[str, Any]] = []
        held: set[str] = set()

        def add(rule: str, level: Optional[str], detail: str, name: Optional[str] = None, metric: Optional[str] = None, instance: str = ""):
            if level:
                found.append({"rule": rule, "metric": metric, "instance": instance, "name": name or RULES[rule]["name"], "detail": detail, "level": level})

        agent, k8s = self.agents.get(node), self.k8s.get(node)
        if agent and self.rules["heartbeat"]["enabled"]:
            seen = f"마지막 보고 {_clock(agent.last_seen_at)}" if agent.last_seen_at else "보고한 적 없음"
            add("heartbeat", level_of(self.rules["heartbeat"], self.missed(agent)), seen)
        if self.rules["k8s"]["enabled"]:
            if not self.k8s_fresh:
                held.add("k8s")
            elif k8s and not k8s["ready"]:
                add("k8s", level_of(self.rules["k8s"], _minutes(k8s["since"], self.now)), k8s["reason"])
        if self.rules["agent"]["enabled"] and agent is None and k8s:
            waited = min(_minutes(k8s["created"], self.now), (self.now - self.row.watch_from).total_seconds() / 60)
            add("agent", level_of(self.rules["agent"], waited), "DaemonSet 의 toleration·이미지 받기를 확인하세요")
        if agent and self.rules["param"]["enabled"]:
            add("param", level_of(self.rules["param"], agent.violation_count, agent.critical_count), f"{agent.violation_count}건")
        if node in self.metrics:
            at, issues = self.metrics[node]
            if self.now - at > timedelta(seconds=self.interval * RULES["heartbeat"]["warn"]):
                held.add("metric")
            else:
                for i in issues:
                    add("metric", i["level"], fmt_value(i["value"], i["unit"]), i["name"], i["key"], i["instance"])
        return found, held

    # ── 반영 ────────────────────────────────────────────────────────────────

    def event(self, node: str, kind: str, level: str, p: dict[str, Any]) -> int:
        ev = NodeHealthEvent(cluster_id=self.cluster.id, node=node, at=self.now, kind=kind, level=level, rule=p["rule"], metric=p["metric"],
                             instance=p["instance"], name=p["name"], detail=p["detail"])
        self.db.add(ev)
        self.db.flush()
        return ev.id

    def problems(self, node: str, old: list[dict[str, Any]], muted: bool) -> list[dict[str, Any]]:
        found, held = self.candidates(node)
        before = {(p["rule"], p["metric"], p["instance"]): p for p in old}
        out: list[dict[str, Any]] = []
        for c in found:
            p = before.pop((c["rule"], c["metric"], c["instance"]), None)
            if p is None:
                p = {**c, "since": self.now.isoformat(), "alerted": None, "event_id": self.event(node, "opened", c["level"], c)}
            elif p["level"] != c["level"]:
                raised = _RANK[c["level"]] > _RANK[p["level"]]
                eid = self.event(node, "raised" if raised else "eased", c["level"] if raised else "info", c)
                # 누그러진 뒤 다시 심해지면 또 알린다
                alerted = p["alerted"] if raised else p["alerted"] and c["level"]
                p = {**p, **c, "alerted": alerted, "event_id": eid}
            elif c["rule"] != "metric":  # 메트릭 값은 보고마다 바뀐다 — 넘은 때의 값을 남긴다
                p = {**p, "detail": c["detail"]}
            if not muted and _RANK[p["level"]] > _RANK[p["alerted"]]:
                self.sent[p["level"], p["rule"], p["name"]].append((node, p))
            out.append(p)
        for p in before.values():
            if p["rule"] in held:
                out.append(p)
                continue
            self.event(node, "closed", "info", p)
            # 규칙을 꺼서 닫힌 것은 고쳐진 것이 아니다 — 「복구」로 알리지 않는다
            if p["alerted"] and not muted and p["rule"] not in self.off:
                self.recovered[p["rule"], p["name"]].append((node, p))
        return sorted(out, key=lambda p: (-_RANK[p["level"]], p["since"]))

    def state(self, node: str, problems: list[dict[str, Any]], maintenance: bool) -> str:
        if maintenance:
            return "disabled"
        worst = max((_RANK[p["level"]] for p in problems), default=0)
        if worst:
            return "bad" if worst == 2 else "concerning"
        return "unknown" if self.silent(node) else "good"

    def close_spans(self, nodes: list[str], at: datetime) -> None:
        self.db.query(NodeHealthSpan).filter(
            NodeHealthSpan.cluster_id == self.cluster.id, NodeHealthSpan.node.in_(nodes), NodeHealthSpan.ended_at.is_(None),
        ).update({"ended_at": at}, synchronize_session=False)

    def span(self, node: str, state: str, start: datetime, end: Optional[datetime] = None) -> None:
        self.db.add(NodeHealthSpan(cluster_id=self.cluster.id, node=node, state=state, started_at=start, ended_at=end))

    def run(self) -> int:
        states = {s.node: s for s in self.db.query(NodeHealthState).filter(NodeHealthState.cluster_id == self.cluster.id)}
        names = self.nodes()
        if gap := self.row.checked_at if self.row.checked_at and self.now - self.row.checked_at > GAP else None:
            self.close_spans(list(states), gap)
            for node in states:
                self.span(node, "unknown", gap, self.now)
        gone = [n for n in states if n not in names]
        for node in gone:
            self.db.delete(states[node])

        changed: list[tuple[str, str]] = []
        for node in sorted(names):
            s = states.get(node)
            maintenance = bool(M.windows_for_node(self.windows, node))
            problems = self.problems(node, s.problems if s else [], maintenance or not self.cfg["alerts_enabled"])
            state = self.state(node, problems, maintenance)
            if s is None:
                s = NodeHealthState(cluster_id=self.cluster.id, node=node, state="", since=self.now, problems=[])
                self.db.add(s)
            if gap or s.state != state:
                s.state, s.since = state, self.now
                changed.append((node, state))
            if s.problems != problems:
                s.problems = problems
        self.close_spans(gone + [n for n, _ in changed], self.now)
        for node, state in changed:
            self.span(node, state, self.now)
        self.config_changes()
        self.db.flush()
        self.alert()
        return len(names)

    # ── 알림 ────────────────────────────────────────────────────────────────

    def config_changes(self) -> None:
        """보고를 받을 때 남긴 설정 변경 중 아직 처리하지 않은 것 — 상태를 바꾸지 않으므로 여기서 보내기만 한다."""
        for e in self.db.query(NodeHealthEvent).filter(NodeHealthEvent.cluster_id == self.cluster.id, NodeHealthEvent.pending.is_(True)):
            if not self.cfg["alerts_enabled"] or e.rule in self.off or M.windows_for_node(self.windows, e.node):
                e.pending = False
            else:
                self.sent[e.level, e.rule, e.name].append((e.node, {"event_id": e.id, "name": e.name, "instance": "", "detail": e.detail}))

    def alert(self) -> None:
        for (level, _rule, name), rows in self.sent.items():
            if self.notify(level, name, rows):
                self.mark(level, rows)
        for (_rule, name), rows in self.recovered.items():
            self.notify("info", name, rows)

    def mark(self, level: str, rows: list[tuple[str, dict[str, Any]]]) -> None:
        """보냈다고 남긴다 — 같은 문제를 다시 보내지 않는다."""
        ids = {p["event_id"] for _, p in rows}
        self.db.query(NodeHealthEvent).filter(NodeHealthEvent.id.in_(ids)).update({"alerted_at": self.now, "pending": False}, synchronize_session=False)
        for s in self.db.query(NodeHealthState).filter(NodeHealthState.cluster_id == self.cluster.id,
                                                       NodeHealthState.node.in_({n for n, _ in rows})):
            s.problems = [{**p, "alerted": level} if p["event_id"] in ids else p for p in s.problems]
        self.db.flush()

    def notify(self, level: str, name: str, rows: list[tuple[str, dict[str, Any]]]) -> bool:
        """노드가 ``group_min`` 대 이상이면 한 건으로 묶는다. 하나라도 못 보내면 다음 판정에서 다시 보낸다."""
        nodes = sorted({n for n, _ in rows})
        head = f"[{LEVEL_LABEL[level]}] {self.cluster.name}"
        if len(nodes) >= self.cfg["group_min"]:
            more = f" 외 {len(nodes) - _NAMES_SHOWN}대" if len(nodes) > _NAMES_SHOWN else ""
            messages = [(f"{head} 노드 {len(nodes)}대 {name}", ", ".join(nodes[:_NAMES_SHOWN]) + more, "")]
        else:
            messages = [(f"{head} {n} {name}" + (f" {p['instance']}" if p["instance"] else ""),
                         f"{_clock(datetime.fromisoformat(p['since']))}부터" if level == "info" else p["detail"], n) for n, p in rows]
        from urllib.parse import quote

        from app.services.user_notify import notify_broadcast

        link = f"/manager/clusters/{self.cluster.id}/node-metrics?scope=health"
        try:
            with self.db.begin_nested():
                for title, body, node in messages:
                    notify_broadcast(self.db, type="node_alert", title=title, body=body, link=link + (f"&node={quote(node)}" if node else ""),
                                     roles=tuple(self.cfg["roles"]), cluster_id=self.cluster.id)
            return True
        except Exception as exc:  # noqa: BLE001 — 알림을 못 만들어도 판정과 기록은 남긴다
            logger.warning("node health: 알림 생성 실패 (%s %s): %s", self.cluster.name, name, exc)
            return False


def judge(db: Session, cluster: Cluster, now: Optional[datetime] = None) -> int:
    """클러스터 하나를 판정하고 commit 한다. 다른 실행이 판정 중이면 건너뛴다. 돌려주는 값은 판정한 노드 수."""
    now = now or datetime.utcnow()
    if not db.execute(text("SELECT pg_try_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"node_health:{cluster.id}"}).scalar():
        db.rollback()
        return 0
    row = cluster_row(db, cluster.id)
    if row.watch_from is None or (row.checked_at and now - row.checked_at > GAP):
        row.watch_from = now
    count = _Judge(db, cluster, row, now).run()
    row.checked_at = now
    db.commit()
    return count


def watched_clusters(db: Session) -> list[Cluster]:
    """에이전트가 한 번이라도 보고한 클러스터 — 설치하지 않은 클러스터를 「에이전트 없음」으로 채우지 않는다."""
    return db.query(Cluster).filter(Cluster.id.in_(db.query(NodeParamAgent.cluster_id).distinct())).order_by(Cluster.name).all()


def judge_all(db: Session) -> dict[str, int]:
    out: dict[str, int] = {}
    for cluster in watched_clusters(db):
        name = cluster.name
        try:
            out[name] = judge(db, cluster)
        except Exception as exc:  # noqa: BLE001 — 한 클러스터의 실패가 나머지를 막지 않는다
            db.rollback()
            logger.exception("node health 판정 실패 (%s): %s", name, exc)
    return out
