"""인스펙터 실행·결과·그룹 통과·단계 전환.

실행 1회 = ``InspectorRun`` 1행. 실행기 순서(K8S API → Python → Bash → Ansible)대로 항목을 묶어 실행하고 항목마다
``InspectorResult`` 를 덮어쓴다. 실시간 SSE 이벤트:
- ``log``  : {level: info|warn|error|cmd, ts, message} — cmd 줄은 관리자에게만(라우터가 거른다)
- ``step`` : {name: prepare|k8s_api|python|bash|ansible|result, label, status, done, total}
- ``run``  : {id, seq} — 첫 이벤트. 화면이 이 id 로 중지를 요청한다
- ``item`` : {key, status: running|pass|warn|fail|error|na, value, nodes, ms}

단계(DAY)·담당자는 ``LifecycleClusterState`` 를 그대로 쓴다. 전환 관문 = 현재 단계 그룹의 실패 심각도 항목이 모두
통과(또는 해당 없음). 경고는 확인 후 진행.
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from types import SimpleNamespace
from typing import Any, Callable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.inspector import InspectorResult, InspectorRun
from app.services import command_trace, run_control
from app.services.cluster_status_service import recompute
from app.services.inspector import catalog as CAT
from app.services.inspector import evaluate as EV
from app.services.inspector import executors as EX
from app.services.inspector.settings import get_settings
from app.services.lifecycle import service as LS

Emit = Callable[[dict], None]
LOG_LIMIT = 3000
ORDER = ("k8s_api", "python", "bash", "ansible")
PASSING = ("pass", "na")


class InspectorError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ── 결과·그룹·관문 ────────────────────────────────────────────────────────────

def results_of(db: Session, cluster_id: Any) -> dict[str, InspectorResult]:
    return {r.item_key: r for r in db.query(InspectorResult).filter(InspectorResult.cluster_id == cluster_id).all()}


def results_map(db: Session, cluster_ids: list[Any]) -> dict[Any, dict[str, InspectorResult]]:
    out: dict[Any, dict[str, InspectorResult]] = {c: {} for c in cluster_ids}
    if cluster_ids:
        for r in db.query(InspectorResult).filter(InspectorResult.cluster_id.in_(cluster_ids)).all():
            out.setdefault(r.cluster_id, {})[r.item_key] = r
    return out


def result_out(key: str, r: Optional[InspectorResult]) -> dict[str, Any]:
    if r is None:
        return {"key": key, "status": "pending", "value": "", "nodes": [], "checked_at": None}
    return {"key": key, "status": r.status, "value": r.value, "nodes": list(r.nodes or []),
            "checked_at": _iso(r.checked_at)}


def group_stats(group_key: str, items: list[Any], results: dict[str, InspectorResult]) -> dict[str, Any]:
    mine = [it for it in items if it.enabled and group_key in (it.groups or [])]
    counts = {s: 0 for s in (*CAT.STATUSES, "pending")}
    blockers, warns = [], []
    for it in mine:
        r = results.get(it.key)
        st = r.status if r else "pending"
        counts[st] += 1
        if st in PASSING:
            continue
        entry = {"key": it.key, "title": it.title, "status": st}
        if it.severity == "fail" and st != "warn":
            blockers.append(entry)
        else:
            warns.append(entry)
    return {"key": group_key, "total": len(mine), "passed": counts["pass"] + counts["na"], "counts": counts,
            "blockers": blockers, "warns": warns}


def cluster_detail(db: Session, cluster: Cluster) -> dict[str, Any]:
    items, groups = CAT.cluster_view(db, cluster.id)
    res = results_of(db, cluster.id)
    state = LS.state_out(LS.state_of(db, cluster.id))
    last = db.query(InspectorRun).filter(InspectorRun.cluster_id == cluster.id) \
        .order_by(InspectorRun.started_at.desc()).first()
    return {
        "cluster": {"id": str(cluster.id), "name": cluster.name},
        "state": state,
        "next_stage": CAT.STAGE_GROUPS[CAT.STAGE_GROUPS.index(state["stage"]) + 1]
        if state["stage"] in CAT.STAGE_GROUPS[:-1] else None,
        # 목록으로 — 프론트 axios 인터셉터가 객체 키를 camelCase 로 바꾸므로 항목 key 를 값으로 둔다.
        "results": [result_out(it.key, res.get(it.key)) for it in items],
        "groups": [{**CAT.group_out(g, items), **group_stats(g.key, items, res)} for g in groups],
        "last_run": run_out(last, is_admin=False, detail=False) if last else None,
    }


def advance(db: Session, cluster: Cluster, actor: str, *, ack_warns: bool, note: Optional[str]) -> dict[str, Any]:
    st = LS.ensure_state(db, cluster)
    if st.stage not in CAT.STAGE_GROUPS[:-1]:
        raise InspectorError(409, "마지막 단계입니다.")
    nxt = CAT.STAGE_GROUPS[CAT.STAGE_GROUPS.index(st.stage) + 1]
    g = group_stats(st.stage, CAT.cluster_view(db, cluster.id).items, results_of(db, cluster.id))
    if g["total"] == 0:
        raise InspectorError(409, f"{st.stage.upper()} 그룹에 항목이 없습니다 — 항목 탭에서 그룹을 지정하세요.")
    if g["blockers"]:
        raise InspectorError(409, f"실패 항목 {len(g['blockers']):,}건 — "
                                  + ", ".join(b["title"] for b in g["blockers"][:5]))
    if g["warns"] and not ack_warns:
        raise InspectorError(409, f"경고 {len(g['warns']):,}건 확인이 필요합니다.")
    LS.move(st, nxt, actor, note, warns=[w["key"] for w in g["warns"]], kind="advance")
    db.commit()
    return LS.state_out(st)


# ── 선택·실행 ─────────────────────────────────────────────────────────────────

def resolve(db: Session, cluster: Cluster, group_keys: list[str], item_keys: Optional[list[str]]) -> list[Any]:
    view = CAT.cluster_view(db, cluster.id)
    items = [it for it in view.items if it.enabled]
    known = {g.key for g in view.groups}
    bad = [g for g in group_keys if g not in known]
    if bad:
        raise InspectorError(422, f"알 수 없는 그룹: {', '.join(bad[:5])}")
    pool = [it for it in items if set(group_keys) & set(it.groups or [])] if group_keys else items
    if item_keys is not None:
        want = set(item_keys)
        pool = [it for it in (items if not group_keys else pool) if it.key in want]
    if not pool:
        raise InspectorError(422, "실행할 항목이 없습니다.")
    cfg = get_settings(db)
    off = sorted({it.executor for it in pool if not cfg[it.executor]["enabled"]})
    if off:
        pool = [it for it in pool if cfg[it.executor]["enabled"]]
        if not pool:
            raise InspectorError(422, f"꺼진 실행기만 남았습니다: {', '.join(CAT.EXECUTOR_LABEL[e] for e in off)}")
    return pool


def needs_ssh(pool: list[Any]) -> bool:
    return any(it.executor in ("bash", "ansible") for it in pool)


def create_run(db: Session, cluster: Cluster, group_keys: list[str], pool: list[Any],
               requested_by: Optional[str], options: dict[str, Any], *, trigger: str = "manual",
               status: str = "running") -> InspectorRun:
    """클러스터마다 한 번에 하나 — 결과가 항목마다 한 행이라 함께 돌면 서로 덮어쓴다. ``queued`` 는 앞 실행이 끝나면 시작한다."""
    seq = run_control.next_seq(db, InspectorRun, cluster.id)
    run_control.close_stale(db, InspectorRun, cluster.id)
    if status == "running" and (busy := run_control.running(db, InspectorRun, cluster.id)):
        raise InspectorError(409, f"이 클러스터에서 인스펙터 #{busy.seq} 이 실행 중입니다.")
    run = InspectorRun(cluster_id=cluster.id, seq=seq, group_keys=list(group_keys),
                       item_keys=[it.key for it in pool], options=options, trigger=trigger, status=status, summary={},
                       results=[], steps=[], log_lines=[], requested_by=requested_by)
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def judge_item(it: Any, got: Any) -> dict[str, Any]:
    if isinstance(got, dict) and "verdict" in got:
        return got["verdict"]
    return EV.judge(got or [], parse_kind=it.parse, parse_arg=it.parse_arg, op=it.op, expected=it.expected,
                    severity=it.severity)


def _upsert(db: Session, cluster_id: Any, key: str, res: dict[str, Any], run_id: Any) -> None:
    r = db.query(InspectorResult).filter(InspectorResult.cluster_id == cluster_id,
                                         InspectorResult.item_key == key).first()
    if r is None:
        r = InspectorResult(cluster_id=cluster_id, item_key=key)
        db.add(r)
    r.status = res["status"]
    r.value = (res.get("value") or "")[:1000]
    r.nodes = list(res.get("nodes") or [])[:200]
    r.run_id = run_id
    r.checked_at = datetime.utcnow()


def _execute(db: Session, run: InspectorRun, cluster: Cluster, pool: list[Any], creds: Any,
             emit: Emit, watch: run_control.RunWatch) -> None:
    lines: list[list[str]] = []
    steps: list[dict[str, Any]] = []

    def log(level: str, message: str) -> None:
        ts = _now_iso()
        if len(lines) < LOG_LIMIT:
            lines.append([ts, level, message])
        emit({"type": "log", "level": level, "ts": ts, "message": message})

    def step(name: str, label: str, status: str, done: int = 0, total: int = 0, **extra: Any) -> None:
        ev = {"name": name, "label": label, "status": status, "done": done, "total": total, **extra}
        for i, s in enumerate(steps):
            if s["name"] == name:
                steps[i] = ev
                break
        else:
            steps.append(ev)
        emit({"type": "step", **ev})

    by_ex = {ex: [it for it in pool if it.executor == ex] for ex in ORDER}
    plan = [ex for ex in ORDER if by_ex[ex]]
    for ex in plan:
        step(ex, CAT.EXECUTOR_LABEL[ex], "pending", 0, len(by_ex[ex]))
    results: list[dict[str, Any]] = []
    status = "done"
    with command_trace.bind(lambda line: log(command_trace.CMD_LEVEL, line)):
        log("info", f"실행 #{run.seq} 시작 — {cluster.name} · 그룹 {', '.join(run.group_keys) or '선택 항목'}"
                    f" · 항목 {len(pool):,}개 · 요청 {run.requested_by or 'system'}")
        judged: dict[str, dict[str, Any]] = {}

        def finish(it: Any, got: Any) -> None:
            """항목 하나의 판정 — 화면에 바로 보낸다. 저장은 실행기가 끝까지 돌았을 때만 한다."""
            res = judge_item(it, got)
            row = {"key": it.key, "status": res["status"], "value": res.get("value") or "", "nodes": res.get("nodes") or []}
            judged[it.key] = row
            values = EV.readings(got, it.parse, it.parse_arg) if isinstance(got, list) else []
            # 항목 판정은 결과 표에 보이는 결과다 — 오류 토스트로 올리지 않도록 info 로 남긴다.
            log("info", f"{res['status'].upper()} {it.key} {it.title} — {row['value'][:200]}")
            emit({"type": "item", **row, "readings": values})
            group = by_ex[it.executor]
            step(it.executor, CAT.EXECUTOR_LABEL[it.executor], "running", sum(x.key in judged for x in group), len(group))

        ctx = EX.RunCtx(db, cluster, get_settings(db), log, creds, watch, run.options, emit=emit, finish=finish)
        for ex in plan:
            group = by_ex[ex]
            step(ex, CAT.EXECUTOR_LABEL[ex], "running", 0, len(group))
            t0 = time.monotonic()
            try:
                watch.check()
                got = EX.RUNNERS[ex](ctx, group)
            except run_control.RunCancelled:
                # 일부 노드만 본 결과로 판정하지 않는다 — 이 실행기의 항목은 직전 결과를 그대로 둔다
                step(ex, CAT.EXECUTOR_LABEL[ex], "pending", 0, len(group))
                status = "cancelled"
                break
            except Exception as e:  # noqa: BLE001 — 실행기 하나가 죽어도 나머지 실행기는 돈다
                db.rollback()
                log("error", f"{CAT.EXECUTOR_LABEL[ex]} 실행기 오류: {str(e)[:300]}")
                got = {it.key: [{"name": "-", "error": f"실행기 오류: {str(e)[:200]}"}] for it in group}
            ms = int((time.monotonic() - t0) * 1000)
            for it in group:
                if it.key not in judged:
                    finish(it, got.get(it.key))
                row = judged[it.key]
                if not (run.options or {}).get("nodes"):  # 일부 서버만 본 구축 점검은 클러스터 전체의 최신 판정이 아니다
                    _upsert(db, cluster.id, it.key, row, run.id)
                results.append({**row, "ms": ms})
            bad = any(judged[it.key]["status"] in ("fail", "error") for it in group)
            step(ex, CAT.EXECUTOR_LABEL[ex], "failed" if bad else "done", len(group), len(group), ms=ms)
            run.results = list(results)
            run.steps = list(steps)
            run.log_lines = list(lines)
            db.commit()
    summary = {s: 0 for s in CAT.STATUSES}
    for r in results:
        summary[r["status"]] = summary.get(r["status"], 0) + 1
    log("info", ("중지 — " if status == "cancelled" else "완료 — ") + " · ".join(f"{k} {v:,}" for k, v in summary.items() if v))
    run.summary = summary
    run.results = results
    run.steps = list(steps)
    run.log_lines = list(lines)
    run.status = status
    run.error = None
    run.finished_at = datetime.utcnow()
    db.commit()
    recompute(db, cluster.id)


def run_sync(db: Session, run_id: Any, creds: Any, emit: Emit) -> InspectorRun:
    """실행 — 실패해도 run 행은 ``failed`` 로 남긴다."""
    run = db.get(InspectorRun, run_id)
    cluster = db.get(Cluster, run.cluster_id)
    by_key = {it.key: it for it in CAT.cluster_view(db, cluster.id).items}
    pool = [by_key[k] for k in run.item_keys or [] if k in by_key]
    emit({"type": "run", "id": str(run.id), "seq": run.seq})
    try:
        with run_control.RunWatch(InspectorRun, run_id) as watch:
            _execute(db, run, cluster, pool, creds, emit, watch)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        run = db.get(InspectorRun, run_id)
        msg = f"실행 실패: {str(e)[:300]}"
        emit({"type": "log", "level": "error", "ts": _now_iso(), "message": msg})
        run.log_lines = list(run.log_lines or []) + [[_now_iso(), "error", msg]]
        run.status = "failed"
        run.error = str(e)[:1000]
        run.finished_at = datetime.utcnow()
        db.commit()
    return run


async def run_inspector(db: Session, run_id: Any, creds: Any, emit: Emit) -> InspectorRun:
    """화면 실행(SSE) — SSH·K8S 조회가 있어 스레드에서 돈다."""
    return await asyncio.to_thread(run_sync, db, run_id, creds, emit)


def test_item(db: Session, cluster: Cluster, draft: dict[str, Any], creds: Any) -> dict[str, Any]:
    """저장 전 시험 실행 — 결과·원래 출력 일부만 돌려주고 저장하지 않는다."""
    it = SimpleNamespace(key="__test__", title=draft.get("title") or "시험", executor=draft["executor"],
                         spec=draft.get("spec") or {}, target=draft.get("target") or "node",
                         node_glob=draft.get("node_glob"), parse=draft.get("parse") or "first_line",
                         parse_arg=draft.get("parse_arg"), op=draft.get("op") or "eq",
                         expected=draft.get("expected"), severity=draft.get("severity") or "fail")
    errs = EX.validate_spec(it.executor, it.spec)
    if errs:
        raise InspectorError(422, "; ".join(errs)[:500])
    lines: list[str] = []
    with command_trace.bind(lambda line: None):
        ctx = EX.RunCtx(db, cluster, get_settings(db), lambda lvl, m: lines.append(f"{lvl} {m}"), creds)
        got = EX.RUNNERS[it.executor](ctx, [it]).get(it.key)
    res = judge_item(it, got)
    samples = []
    for ob in (got if isinstance(got, list) else [])[:5]:
        raw = ob.get("raw")
        text = raw if isinstance(raw, str) else EV._scalar(raw)
        samples.append({"name": ob.get("name"), "output": (text or "")[:2000], "rc": ob.get("rc"),
                        "error": ob.get("error")})
    return {**res, "samples": samples}


def job_status(run: InspectorRun) -> str:
    """JOB 이 제대로 돌았는가 — 점검 판정(통과·실패)과 별개다. 결과를 못 모은 항목이 있으면 partial, 하나도 못 모으면 failed."""
    if run.status != "done":
        return run.status
    counts = run.summary or {}
    errors = counts.get("error") or 0
    if not errors:
        return "done"
    return "partial" if sum(counts.values()) > errors else "failed"


def run_level(run: InspectorRun) -> str:
    """실행 1회의 심각도 — 알림 채널·자동 AI 진단의 기준 수준과 비교한다."""
    job, counts = job_status(run), run.summary or {}
    if job == "failed" or counts.get("fail"):
        return "critical"
    return "warning" if job == "partial" or counts.get("warn") else "healthy"


def run_out(run: InspectorRun, *, is_admin: bool, detail: bool = True) -> dict[str, Any]:
    out = {"id": str(run.id), "seq": run.seq, "group_keys": list(run.group_keys or []), "status": run.status,
           "trigger": run.trigger, "job_status": job_status(run),
           "skipped_ssh": (run.options or {}).get("skipped_ssh", 0),
           "summary": dict(run.summary or {}),
           "requested_by": run.requested_by, "started_at": _iso(run.started_at),
           "finished_at": _iso(run.finished_at), "item_count": len(run.item_keys or []), "error": run.error}
    if detail:
        out["item_keys"] = list(run.item_keys or [])
        out["results"] = list(run.results or [])
        out["steps"] = list(run.steps or [])
        out["log_lines"] = command_trace.filter_log_lines(list(run.log_lines or []), is_admin)
    return out
