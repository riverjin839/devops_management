"""노드 인스펙터 실행 — 대상 확인 → 사실 읽기 → (SSH 수집) → 판정 → 결과.

실행 1회 = ``NodeInspectRun`` 1행. 단계마다 커밋해 화면을 다시 열어도 진행이 보이고, 실시간으로는
``emit`` 으로 SSE 이벤트를 흘린다.

SSE 이벤트(``services/sse.py`` 규약)
- ``log``  : {level: info|warn|error|cmd, ts, message} — cmd = 실제로 나간 명령(관리자에게만)
- ``step`` : {name: target|facts|ssh|judge|result, label, status: running|done|failed, detail}
  → 화면의 실행 단계 레일은 로그 문장을 읽지 않고 이 이벤트만 본다.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.node_inspector import NodeInspectRun
from app.services import command_trace
from app.services import maintenance as MAINT
from app.services.node_inspector import checks as C
from app.services.node_inspector import collect as COL
from app.services.node_inspector import cross
from app.services.node_inspector import evaluate as E
from app.services.node_inspector.settings import get_settings
from app.services.node_param_watch.rules import node_matches

Emit = Callable[[dict], None]

RUN_MODES = ("regular", "preupgrade")      # prejoin 은 마법사(다음 단계)
STEPS: list[tuple[str, str]] = [
    ("target", "대상 확인"), ("facts", "사실 읽기"), ("ssh", "SSH 수집"), ("judge", "판정"), ("result", "결과"),
]
LOG_LIMIT = 2000
_STEP_LABEL = dict(STEPS)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class _Recorder:
    """실행 로그·단계 — 메모리에 모았다가 커밋 때 행에 쓴다(스레드에서 불러도 안전하게 list append 만)."""

    def __init__(self, run: NodeInspectRun, emit: Emit) -> None:
        self.run = run
        self.emit = emit
        self.lines: list[list[str]] = list(run.log_lines or [])
        self.steps: list[dict[str, Any]] = [dict(s) for s in (run.steps or [])]

    def log(self, level: str, message: str) -> None:
        ts = _now_iso()
        if len(self.lines) < LOG_LIMIT:
            self.lines.append([ts, level, message])
        self.emit({"type": "log", "level": level, "ts": ts, "message": message})

    def step(self, name: str, status: str, detail: str = "") -> None:
        evt = {"name": name, "label": _STEP_LABEL.get(name, name), "status": status, "detail": detail}
        for s in self.steps:
            if s["name"] == name:
                s.update(evt)
                break
        else:
            self.steps.append(evt)
        self.emit({"type": "step", **evt})

    def flush(self, db: Session) -> None:
        self.run.log_lines = list(self.lines)
        self.run.steps = [dict(s) for s in self.steps]
        db.commit()


def _next_seq(db: Session, cluster_id) -> int:
    cur = db.query(func.max(NodeInspectRun.seq)).filter(NodeInspectRun.cluster_id == cluster_id).scalar()
    return int(cur or 0) + 1


def create_run(db: Session, cluster: Cluster, *, mode: str, options: dict[str, Any], requested_by: Optional[str],
               source: str = "manual") -> NodeInspectRun:
    run = NodeInspectRun(
        cluster_id=cluster.id, seq=_next_seq(db, cluster.id), mode=mode, status="running", source=source,
        requested_by=requested_by, options=options, steps=[{"name": n, "label": lbl, "status": "pending", "detail": ""}
                                                         for n, lbl in STEPS],
        log_lines=[],
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def _previous(db: Session, run: NodeInspectRun) -> Optional[NodeInspectRun]:
    return (
        db.query(NodeInspectRun)
        .filter(NodeInspectRun.cluster_id == run.cluster_id, NodeInspectRun.mode == run.mode,
                NodeInspectRun.status == "done", NodeInspectRun.id != run.id,
                NodeInspectRun.started_at <= (run.started_at or datetime.utcnow()))
        .order_by(NodeInspectRun.started_at.desc())
        .first()
    )


def _ctx(cfg: dict[str, Any], facts: dict[str, dict], targets: list[str], skipped: dict[str, str]) -> dict[str, Any]:
    groups = {n: ((facts.get(n) or {}).get("api") or {}).get("group")
              or cross.group_of(None, cfg["compare_by"]) for n in facts}
    return {"compare_by": cfg["compare_by"], "min_group_size": cfg["min_group_size"],
            "agent_ok_states": cfg["agent_ok_states"], "groups": groups, "targets": targets, "skipped": skipped}


def judge(db: Session, run: NodeInspectRun, cluster: Cluster, rec: Optional[_Recorder] = None) -> None:
    """저장된 사실(run.facts)을 현재 정의로 판정해 run 에 쓴다(커밋은 호출자)."""
    cfg = get_settings(db)
    opts = run.options or {}
    defs = C.select_for_run(C.load_checks(db, cluster.id), run.mode, opts.get("groups"), opts.get("check_ids"))
    facts = run.facts or {}
    targets = list(opts.get("_targets") or sorted(facts))
    skipped = dict(opts.get("_skipped") or {})
    ctx = _ctx(cfg, facts, targets, skipped)
    findings = E.evaluate(facts, defs, ctx)
    prev = _previous(db, run)
    delta = E.diff_previous(findings, prev.findings if prev else None)
    summary = E.summarize(findings)
    summary.update(delta)
    summary["previous_seq"] = prev.seq if prev else None
    run.findings = findings
    run.summary = summary
    run.checks_snapshot = defs
    run.version_matrix = cross.version_matrix({n: facts[n] for n in targets if n in facts})
    if rec is not None:
        local = sum(1 for d in defs if d["scope"] == "local")
        rec.log("info", f"판정 — 검사 {len(defs)}개 (노드 단독 {local} · 노드 간 {len(defs) - local}) · "
                        f"비교 묶음: {', '.join(sorted(set(ctx['groups'].get(n) for n in targets if ctx['groups'].get(n)))) or '없음'}")
        for f in findings:
            if f["status"] in ("warn", "fail", "error") and f["check_id"] != "inspector.ran":
                lvl = {"fail": "error", "error": "error", "warn": "warn"}[f["status"]]
                tag = {"fail": "실패", "error": "수집 실패", "warn": "경고"}[f["status"]]
                nodes = f" — {', '.join(f['nodes'][:8])}" if f.get("nodes") else ""
                rec.log(lvl, f"{tag} {f['check_id']}: {f['message']}{nodes}")


async def run_inspection(db: Session, run_id, emit: Emit) -> NodeInspectRun:
    """수집 → 판정 → 저장. 실패해도 run 행은 ``failed`` 로 남긴다."""
    run = db.get(NodeInspectRun, run_id)
    cluster = db.get(Cluster, run.cluster_id)
    rec = _Recorder(run, emit)
    cfg = get_settings(db)
    opts = dict(run.options or {})
    try:
        with command_trace.bind(lambda line: rec.log(command_trace.CMD_LEVEL, line)):
            # 1) 대상 확인 — K8S 노드 목록 + 에이전트 보고 노드, 대상 glob, 유지보수 제외
            rec.log("info", f"실행 #{run.seq} 시작 — {cluster.name} · {_mode_label(run.mode)} · 요청 {run.requested_by or 'system'}")
            rec.step("target", "running")
            rec.flush(db)
            api, api_err = await asyncio.to_thread(COL.fetch_api_nodes, cluster, cfg["compare_by"])
            if api_err:
                rec.log("error", api_err)
            agent, agent_err = COL.agent_facts(db, cluster)
            if agent_err:
                rec.log("error", agent_err)
            facts = COL.merge_facts(api, api_err, agent, agent_err)
            glob = (opts.get("node_glob") or "").strip()
            candidates = [n for n in sorted(facts) if node_matches(glob, n)]
            skipped: dict[str, str] = {}
            if not opts.get("include_maintenance"):
                for n in candidates:
                    if MAINT.is_under_maintenance(db, cluster.id, n):
                        skipped[n] = "유지보수 중"
            targets = [n for n in candidates if n not in skipped]
            opts["_targets"], opts["_skipped"] = targets, skipped
            run.options = opts
            run.node_count = len(targets)
            rec.log("info", f"대상 {len(targets)}대" + (f" · 유지보수 제외 {len(skipped)}대 ({', '.join(sorted(skipped))})" if skipped else "")
                    + (f" · 대상 패턴 {glob}" if glob else ""))
            if not targets:
                rec.step("target", "failed", "대상 노드 없음")
                raise RuntimeError("대상 노드가 없습니다 (K8S 노드·에이전트 보고 모두 없음 또는 패턴 불일치)")
            rec.step("target", "done", f"{len(targets)}대" + (f" · 유지보수 제외 {len(skipped)}" if skipped else ""))
            rec.flush(db)

            # 2) 사실 읽기 — 이미 읽은 K8S·에이전트 사실을 대상 노드로 정리
            rec.step("facts", "running")
            api_n = sum(1 for n in targets if facts[n].get("api"))
            ok_states = set(cfg["agent_ok_states"])
            agent_n = sum(1 for n in targets if (facts[n].get("agent") or {}).get("state") in ok_states)
            rec.log("info", f"K8S API 노드 정보 {api_n}/{len(targets)} · 에이전트 보고 {agent_n}/{len(targets)}")
            for n in targets:
                ag = facts[n].get("agent")
                if ag is None:
                    rec.log("warn", f"{n} 에이전트 보고 없음")
                elif ag.get("state") not in ok_states:
                    rec.log("warn", f"{n} 에이전트 {ag.get('state')} — 에이전트 검사에서 수집 실패로 셉니다")
            run.facts = {n: facts[n] for n in targets}
            run.inspected_count = sum(1 for n in targets if facts[n].get("api") or facts[n].get("agent"))
            bad_facts = api_n == 0 and agent_n == 0
            rec.step("facts", "failed" if bad_facts else "done", f"K8S API {api_n}/{len(targets)} · 에이전트 {agent_n}/{len(targets)}")
            rec.flush(db)

            # 3) SSH 수집 — 이 단계(PR 1)는 K8S API·에이전트만 쓴다
            rec.step("ssh", "done", "사용 안 함")

            # 4) 판정
            rec.step("judge", "running")
            judge(db, run, cluster, rec)
            local = sum(1 for d in run.checks_snapshot if d["scope"] == "local")
            rec.step("judge", "done", f"노드 단독 {local} · 노드 간 {len(run.checks_snapshot) - local}")
            rec.flush(db)

            # 5) 결과
            s = run.summary or {}
            detail = f"실패 {s.get('fail', 0)} · 경고 {s.get('warn', 0)} · 수집 실패 {s.get('error', 0)}"
            prev = f" · 직전 #{s['previous_seq']} 대비 새로 {s.get('new', 0)} · 해소 {s.get('resolved', 0)}" if s.get("previous_seq") else ""
            rec.log("info", f"완료 — {detail} · 통과 {s.get('pass', 0)} · 해당 없음 {s.get('skip', 0)}{prev}")
            rec.step("result", "done", detail)
            run.status = "done"
            run.finished_at = datetime.utcnow()
            rec.flush(db)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        run = db.get(NodeInspectRun, run_id)
        rec.run = run
        rec.log("error", f"실행 실패: {str(e)[:300]}")
        for st in rec.steps:
            if st.get("status") in ("pending", "running"):
                st["status"] = "failed" if st.get("status") == "running" else "pending"
        run.status = "failed"
        run.error = str(e)[:1000]
        run.finished_at = datetime.utcnow()
        rec.flush(db)
    return run


def reevaluate(db: Session, run: NodeInspectRun, cluster: Cluster, actor: Optional[str]) -> NodeInspectRun:
    """저장된 사실을 현재 정의·설정으로 다시 판정한다(수집 없음)."""
    rec = _Recorder(run, lambda _e: None)
    rec.log("info", f"재판정 — 현재 검사 정의 기준 · 요청 {actor or 'system'}")
    judge(db, run, cluster, rec)
    rec.flush(db)
    return run


def acknowledge(db: Session, run: NodeInspectRun, actor: str, note: Optional[str]) -> NodeInspectRun:
    s = run.summary or {}
    run.ack = {"by": actor, "at": datetime.utcnow().isoformat(), "count": int(s.get("warn", 0)), "note": (note or "")[:500]}
    db.commit()
    return run


def _mode_label(mode: str) -> str:
    return {"regular": "정기 점검", "preupgrade": "업그레이드 전", "prejoin": "노드 추가 전"}.get(mode, mode)


def run_out(run: NodeInspectRun, *, is_admin: bool, detail: bool = True) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": str(run.id), "seq": run.seq, "cluster_id": str(run.cluster_id), "mode": run.mode, "status": run.status,
        "source": run.source, "requested_by": run.requested_by,
        "options": {k: v for k, v in (run.options or {}).items() if not k.startswith("_")},
        "node_count": run.node_count, "inspected_count": run.inspected_count, "summary": run.summary or {},
        "steps": run.steps or [], "ack": run.ack, "error": run.error,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        "skipped_nodes": (run.options or {}).get("_skipped") or {},
    }
    if detail:
        out["findings"] = run.findings or []
        out["version_matrix"] = run.version_matrix or {}
        out["log_lines"] = command_trace.filter_log_lines(run.log_lines or [], is_admin)
        out["nodes"] = node_rows(run)
    return out


def node_rows(run: NodeInspectRun) -> list[dict[str, Any]]:
    """노드별 탭 — 노드 × (실패·경고 수, 걸린 검사, 사실 출처)."""
    facts = run.facts or {}
    rows: dict[str, dict[str, Any]] = {}
    for n, f in facts.items():
        api = f.get("api") or {}
        srcs = [s for s, ok in (("K8S API", bool(f.get("api"))), ("에이전트", bool(f.get("agent")))) if ok]
        rows[n] = {"node": n, "group": api.get("group"), "fail": 0, "warn": 0, "error": 0, "checks": [],
                   "sources": srcs}
    for fd in run.findings or []:
        if fd["check_id"] == "inspector.ran":
            continue
        for n in fd.get("nodes") or []:
            if n in rows and fd["status"] in ("warn", "fail"):
                rows[n][fd["status"]] += 1
                rows[n]["checks"].append(fd["check_id"])
        for n in fd.get("error_nodes") or []:
            if n in rows:
                rows[n]["error"] += 1
    for n, why in ((run.options or {}).get("_skipped") or {}).items():
        rows[n] = {"node": n, "group": None, "fail": None, "warn": None, "error": None, "checks": [], "sources": [],
                   "skipped": why}
    return sorted(rows.values(), key=lambda r: (-(r["fail"] or 0), -(r["warn"] or 0), r["node"]))
