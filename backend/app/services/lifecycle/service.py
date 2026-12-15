"""라이프사이클 결과·게이트·단계 전환·실행.

실행 1회 = ``LifecycleRun`` 1행. 항목마다 판정하고 ``LifecycleCheckResult`` 를 덮어쓴다(수동 항목은 판정하지 않고
지금 확인 상태를 그대로 둔다). 실시간으로는 SSE 이벤트를 흘린다:
- ``log``   : {level: info|warn|error|cmd, ts, message} — cmd = K8S 에 보낸 조회(관리자에게만)
- ``step``  : {name: prepare|cluster|node|result, label, status}
- ``check`` : {key, status, evidence, nodes} — 화면이 항목별 진행·결과를 바로 그린다.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Callable, Iterable, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.lifecycle import (
    LifecycleCheck, LifecycleCheckResult, LifecycleClusterState, LifecycleKind, LifecycleRun,
)
from app.services import command_trace
from app.services.lifecycle import catalog as CAT
from app.services.lifecycle import probes as P

Emit = Callable[[dict], None]
LOG_LIMIT = 2000
_ORDER = {"fail": 4, "warn": 3, "pending": 2, "pass": 1, "na": 0}


class LifecycleError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ── 상태·결과 ─────────────────────────────────────────────────────────────────

def state_of(db: Session, cluster_id: Any) -> Optional[LifecycleClusterState]:
    return db.get(LifecycleClusterState, cluster_id)


def state_out(st: Optional[LifecycleClusterState]) -> dict[str, Any]:
    if st is None:
        return {"stage": CAT.DEFAULT_STAGE, "stage_set": False, "since": None, "owner": None, "history": []}
    return {"stage": st.stage, "stage_set": True, "since": _iso(st.since), "owner": st.owner,
            "history": list(st.history or [])[-50:]}


def result_out(r: Optional[LifecycleCheckResult]) -> dict[str, Any]:
    if r is None:
        return {"status": "pending", "evidence": "아직 평가 전", "nodes": [], "confirmed_by": None,
                "confirmed_at": None, "checked_at": None}
    return {"status": r.status, "evidence": r.evidence, "nodes": list(r.nodes or []), "confirmed_by": r.confirmed_by,
            "confirmed_at": _iso(r.confirmed_at), "checked_at": _iso(r.checked_at)}


def results_map(db: Session, cluster_ids: Iterable[Any]) -> dict[Any, dict[str, LifecycleCheckResult]]:
    ids = list(cluster_ids)
    out: dict[Any, dict[str, LifecycleCheckResult]] = {c: {} for c in ids}
    if not ids:
        return out
    for r in db.query(LifecycleCheckResult).filter(LifecycleCheckResult.cluster_id.in_(ids)).all():
        out.setdefault(r.cluster_id, {})[r.check_key] = r
    return out


def _effective(check: LifecycleCheck, r: Optional[LifecycleCheckResult]) -> str:
    return r.status if r is not None else "pending"


def gate(checks: list[LifecycleCheck], results: dict[str, LifecycleCheckResult], stage: str) -> dict[str, Any]:
    """단계 전환 게이트 — 그 단계 항목 기준. 필수 fail·pending 은 차단, warn 은 확인 후 진행."""
    items = [c for c in checks if c.stage == stage]
    counts = {s: 0 for s in CAT.STATUSES}
    blockers, warns = [], []
    for c in items:
        st = _effective(c, results.get(c.key))
        counts[st] += 1
        if c.required and st in ("fail", "pending"):
            blockers.append({"key": c.key, "title": c.title, "status": st})
        elif st == "warn":
            warns.append({"key": c.key, "title": c.title, "status": st})
    return {"stage": stage, "total": len(items), "counts": counts, "pass": counts["pass"] + counts["na"],
            "blockers": blockers, "warns": warns, "next": CAT.next_stage(stage)}


def overview(db: Session, clusters: list[Cluster]) -> dict[str, Any]:
    """전체 클러스터 — 단계·단계별 집계·현재 단계 문제. 판정은 K8S 인스펙터 DAY 그룹 결과(저장된 것만 읽는다)."""
    from app.models.inspector import InspectorRun
    from app.services.inspector import catalog as ICAT
    from app.services.inspector import service as ISVC

    items = ICAT.load_items(db)
    ids = [c.id for c in clusters]
    states = {s.cluster_id: s for s in db.query(LifecycleClusterState).filter(
        LifecycleClusterState.cluster_id.in_(ids)).all()} if clusters else {}
    res = ISVC.results_map(db, ids)
    last_runs = dict(db.query(InspectorRun.cluster_id, func.max(InspectorRun.started_at))
                     .filter(InspectorRun.cluster_id.in_(ids)).group_by(InspectorRun.cluster_id).all()) if clusters else {}

    def stage_of(g: dict[str, Any]) -> dict[str, Any]:
        c = g["counts"]
        counts = {"pass": c["pass"], "warn": c["warn"], "fail": c["fail"], "pending": c["pending"] + c["error"], "na": c["na"]}
        return {"total": g["total"], "counts": counts, "blockers": len(g["blockers"]), "warns": len(g["warns"])}

    out = []
    for c in clusters:
        st = state_out(states.get(c.id))
        rs = res.get(c.id, {})
        groups = {s: ISVC.group_stats(s, items, rs) for s in CAT.STAGES}
        cur = groups[st["stage"]]
        problems = [{**p, "status": "pending" if p["status"] == "error" else p["status"]}
                    for p in cur["blockers"] + cur["warns"]]
        out.append({
            "id": str(c.id), "name": c.name, "operation_level": getattr(c, "operation_level", None), **st,
            "stages": {s: stage_of(g) for s, g in groups.items()},
            "problems": problems[:20], "last_run_at": _iso(last_runs.get(c.id)),
        })
    return {"clusters": out, "checks": [{"key": it.key, "title": it.title} for it in items], "stages": list(CAT.STAGES)}


def cluster_detail(db: Session, cluster: Cluster) -> dict[str, Any]:
    checks = CAT.load_checks(db)
    st = state_out(state_of(db, cluster.id))
    rs = results_map(db, [cluster.id]).get(cluster.id, {})
    return {
        "cluster": {"id": str(cluster.id), "name": cluster.name, "operation_level": getattr(cluster, "operation_level", None)},
        "state": st,
        "checks": [CAT.check_out(c) for c in checks],
        # 목록으로 — 프론트 axios 인터셉터가 객체 키(rbac_apply)를 camelCase 로 바꾸기 때문에 항목 키를 값으로 둔다.
        "results": [{"key": c.key, **result_out(rs.get(c.key))} for c in checks],
        "gates": {s: gate(checks, rs, s) for s in CAT.STAGES},
    }


def _upsert_result(db: Session, cluster_id: Any, key: str, res: dict[str, Any], run_id: Any = None) -> LifecycleCheckResult:
    r = db.query(LifecycleCheckResult).filter(LifecycleCheckResult.cluster_id == cluster_id,
                                              LifecycleCheckResult.check_key == key).first()
    if r is None:
        r = LifecycleCheckResult(cluster_id=cluster_id, check_key=key)
        db.add(r)
    r.status = res["status"]
    r.evidence = (res.get("evidence") or "")[:1000]
    r.nodes = list(res.get("nodes") or [])
    r.run_id = run_id
    r.checked_at = datetime.utcnow()
    return r


# ── 수동 확인·단계 ────────────────────────────────────────────────────────────

def _check(db: Session, key: str) -> LifecycleCheck:
    c = db.query(LifecycleCheck).filter(LifecycleCheck.key == key).first()
    if c is None:
        raise LifecycleError(404, "체크 항목을 찾을 수 없습니다.")
    return c


def confirm(db: Session, cluster: Cluster, key: str, actor: str, note: Optional[str], undo: bool = False) -> dict[str, Any]:
    c = _check(db, key)
    if not c.manual:
        raise LifecycleError(409, "자동 판정 항목은 확인 표시할 수 없습니다 — 실행으로 판정하세요.")
    if undo:
        r = _upsert_result(db, cluster.id, key, {"status": "pending", "evidence": f"확인 취소 — {actor}"})
        r.confirmed_by = None
        r.confirmed_at = None
    else:
        r = _upsert_result(db, cluster.id, key, {"status": "pass", "evidence": (note or "담당자 확인")[:500]})
        r.confirmed_by = actor
        r.confirmed_at = datetime.utcnow()
    db.commit()
    return result_out(r)


def _ensure_state(db: Session, cluster: Cluster) -> LifecycleClusterState:
    st = state_of(db, cluster.id)
    if st is None:
        st = LifecycleClusterState(cluster_id=cluster.id, stage=CAT.DEFAULT_STAGE, since=datetime.utcnow(), history=[])
        db.add(st)
    return st


def advance(db: Session, cluster: Cluster, actor: str, *, ack_warns: bool, note: Optional[str]) -> dict[str, Any]:
    """다음 단계로 — 게이트 통과(필수 실패·대기 0, 경고는 확인)일 때만."""
    st = _ensure_state(db, cluster)
    nxt = CAT.next_stage(st.stage)
    if nxt is None:
        raise LifecycleError(409, "마지막 단계입니다.")
    g = gate(CAT.load_checks(db), results_map(db, [cluster.id]).get(cluster.id, {}), st.stage)
    if g["blockers"]:
        raise LifecycleError(409, f"필수 항목 {len(g['blockers'])}건이 통과하지 않았습니다 — "
                                  + ", ".join(b["title"] for b in g["blockers"][:5]))
    if g["warns"] and not ack_warns:
        raise LifecycleError(409, f"경고 {len(g['warns'])}건 확인이 필요합니다.")
    _move(st, nxt, actor, note, warns=[w["key"] for w in g["warns"]], kind="advance")
    db.commit()
    return state_out(st)


def _move(st: LifecycleClusterState, to: str, actor: str, note: Optional[str], *, warns: list[str], kind: str) -> None:
    hist = list(st.history or [])
    hist.append({"from": st.stage, "to": to, "at": datetime.utcnow().isoformat(), "by": actor, "note": note or "",
                 "warns": warns, "kind": kind})
    st.history = hist[-200:]
    st.stage = to
    st.since = datetime.utcnow()


def set_state(db: Session, cluster: Cluster, actor: str, *, stage: Optional[str], owner: Optional[str],
              note: Optional[str]) -> dict[str, Any]:
    """관리자 — 단계 직접 지정(게이트 무시, 이력에 남김)·담당자 변경."""
    st = _ensure_state(db, cluster)
    if stage is not None:
        if stage not in CAT.STAGES:
            raise LifecycleError(422, "단계는 day0~day3 중 하나여야 합니다.")
        if stage != st.stage:
            _move(st, stage, actor, note, warns=[], kind="set")
    if owner is not None:
        st.owner = owner.strip() or None
    db.commit()
    return state_out(st)


# ── 점검 종류 ─────────────────────────────────────────────────────────────────

def kind_out(k: LifecycleKind) -> dict[str, Any]:
    return {"id": str(k.id), "name": k.name, "label": k.label, "hint": k.hint, "check_keys": list(k.check_keys or []),
            "created_by": k.created_by, "custom": True, "updated_at": _iso(k.updated_at)}


def validate_keys(db: Session, keys: list[str]) -> list[str]:
    known = {c.key for c in CAT.load_checks(db, include_disabled=True)}
    bad = [k for k in keys if k not in known]
    if bad:
        raise LifecycleError(422, f"알 수 없는 항목: {', '.join(bad[:5])}")
    return list(dict.fromkeys(keys))


# ── 실행 ──────────────────────────────────────────────────────────────────────

def _next_seq(db: Session, cluster_id: Any) -> int:
    cur = db.query(func.max(LifecycleRun.seq)).filter(LifecycleRun.cluster_id == cluster_id).scalar()
    return int(cur or 0) + 1


def resolve_selection(db: Session, kind_id: str, check_keys: Optional[list[str]],
                      node_mode: Optional[str]) -> tuple[str, Optional[str], list[LifecycleCheck]]:
    """(종류 표시, 단계, 실행할 항목) — 고른 키가 있으면 그 안에서만."""
    checks = CAT.load_checks(db)
    if kind_id in CAT.STAGES:
        label, stage = CAT.STAGE_LABEL[kind_id], kind_id
        pool = [c for c in checks if c.stage == kind_id]
    else:
        try:
            k = db.get(LifecycleKind, kind_id)
        except Exception:  # noqa: BLE001 — UUID 가 아닌 값
            db.rollback()
            k = None
        if k is None:
            raise LifecycleError(404, "점검 종류를 찾을 수 없습니다.")
        label, stage = k.name, None
        want = set(k.check_keys or [])
        pool = [c for c in checks if c.key in want]
    if node_mode:
        pool = [c for c in pool if c.target == "cluster" or c.node_mode == node_mode]
    if check_keys is not None:
        want = set(check_keys)
        pool = [c for c in pool if c.key in want]
    if not pool:
        raise LifecycleError(422, "실행할 항목이 없습니다.")
    return label, stage, pool


def _scope(pool: list[LifecycleCheck]) -> str:
    parts = []
    if any(c.target == "cluster" for c in pool):
        parts.append("클러스터")
    modes = sorted({c.node_mode for c in pool if c.target == "node" and c.node_mode},
                   key=lambda m: CAT.NODE_MODES.index(m) if m in CAT.NODE_MODES else 9)
    if modes:
        parts.append(f"노드({' · '.join(CAT.NODE_MODE_LABEL.get(m, m) for m in modes)})")
    return " · ".join(parts)


def create_run(db: Session, cluster: Cluster, kind_id: str, label: str, stage: Optional[str],
               pool: list[LifecycleCheck], requested_by: Optional[str]) -> LifecycleRun:
    run = LifecycleRun(cluster_id=cluster.id, seq=_next_seq(db, cluster.id), kind_id=kind_id, kind_label=label,
                       stage=stage, scope=_scope(pool), check_keys=[c.key for c in pool], results={}, summary={},
                       status="running", requested_by=requested_by, log_lines=[])
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def _execute(db: Session, run: LifecycleRun, cluster: Cluster, pool: list[LifecycleCheck], emit: Emit) -> None:
    lines: list[list[str]] = []

    def log(level: str, message: str) -> None:
        ts = _now_iso()
        if len(lines) < LOG_LIMIT:
            lines.append([ts, level, message])
        emit({"type": "log", "level": level, "ts": ts, "message": message})

    def step(name: str, label: str, status: str) -> None:
        emit({"type": "step", "name": name, "label": label, "status": status})

    results: dict[str, dict[str, Any]] = {}
    current = results_map(db, [cluster.id]).get(cluster.id, {})
    with command_trace.bind(lambda line: log(command_trace.CMD_LEVEL, line)):
        log("info", f"실행 #{run.seq} 시작 — {cluster.name} · {run.kind_label} · {run.scope} · 항목 {len(pool)}개"
                    f" · 요청 {run.requested_by or 'system'}")
        ctx = P.Ctx(db, cluster, log)
        for target, sname, slabel in (("cluster", "cluster", "클러스터 항목"), ("node", "node", "노드 항목")):
            group = [c for c in pool if c.target == target]
            if not group:
                continue
            step(sname, slabel, "running")
            for c in group:
                emit({"type": "check", "key": c.key, "status": "running"})
                if c.manual:
                    r = current.get(c.key)
                    res = {"status": r.status if r else "pending",
                           "evidence": (r.evidence if r else "") or "담당자 확인 대기", "nodes": []}
                    log("info", f"수동 {c.key} {c.title} — {'확인됨 ' + (r.confirmed_by or '') if r and r.confirmed_by else '확인 대기'}")
                else:
                    log("info", f"판정 {c.key} {c.title} ← {c.fact}")
                    res = P.run_probe(ctx, c)
                    r = _upsert_result(db, cluster.id, c.key, res, run.id)
                    r.confirmed_by = None
                    r.confirmed_at = None
                    lvl = {"fail": "error", "warn": "warn", "pending": "warn"}.get(res["status"], "info")
                    nodes = res.get("nodes") or []
                    tail = f" — {', '.join(n['name'] for n in nodes[:8])}" if nodes else ""
                    log(lvl, f"  {res['status'].upper()} {res['evidence']}{tail}")
                results[c.key] = {"status": res["status"], "evidence": res.get("evidence") or "",
                                  "nodes": res.get("nodes") or []}
                emit({"type": "check", "key": c.key, **results[c.key]})
                run.results = dict(results)
                run.log_lines = list(lines)
                db.commit()
            worst = max((_ORDER[results[c.key]["status"]] for c in group), default=0)
            step(sname, slabel, "failed" if worst == _ORDER["fail"] else "done")
    summary = {s: 0 for s in CAT.STATUSES}
    for v in results.values():
        summary[v["status"]] += 1
    run.summary = summary
    run.results = results
    log("info", f"완료 — 통과 {summary['pass']} · 경고 {summary['warn']} · 실패 {summary['fail']}"
                f" · 대기 {summary['pending']} · 해당 없음 {summary['na']}")
    step("result", "결과", "done")
    run.log_lines = list(lines)
    run.status = "done"
    run.finished_at = datetime.utcnow()
    db.commit()


async def run_lifecycle(db: Session, run_id: Any, keys: list[str], emit: Emit) -> LifecycleRun:
    """판정 실행 — 실패해도 run 행은 ``failed`` 로 남긴다. K8S 조회가 있어 스레드에서 돈다."""
    run = db.get(LifecycleRun, run_id)
    cluster = db.get(Cluster, run.cluster_id)
    by_key = {c.key: c for c in CAT.load_checks(db)}
    pool = [by_key[k] for k in keys if k in by_key]
    try:
        await asyncio.to_thread(_execute, db, run, cluster, pool, emit)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        run = db.get(LifecycleRun, run_id)
        msg = f"실행 실패: {str(e)[:300]}"
        emit({"type": "log", "level": "error", "ts": _now_iso(), "message": msg})
        run.log_lines = list(run.log_lines or []) + [[_now_iso(), "error", msg]]
        run.status = "failed"
        run.error = str(e)[:1000]
        run.finished_at = datetime.utcnow()
        db.commit()
    return run


def run_out(run: LifecycleRun, *, is_admin: bool, detail: bool = True) -> dict[str, Any]:
    out = {"id": str(run.id), "seq": run.seq, "kind_id": run.kind_id, "kind_label": run.kind_label,
           "stage": run.stage, "scope": run.scope, "status": run.status, "summary": dict(run.summary or {}),
           "requested_by": run.requested_by, "started_at": _iso(run.started_at),
           "finished_at": _iso(run.finished_at), "check_count": len(run.check_keys or []), "error": run.error}
    if detail:
        out["check_keys"] = list(run.check_keys or [])
        out["results"] = [{"key": k, **v} for k, v in (run.results or {}).items()]
        out["log_lines"] = command_trace.filter_log_lines(list(run.log_lines or []), is_admin)
    return out
