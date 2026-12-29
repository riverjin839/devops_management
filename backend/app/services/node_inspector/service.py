"""노드 인스펙터 실행 — 대상 확인 → 사실 읽기 → (SSH 수집) → 판정 → 결과.

실행 1회 = ``NodeInspectRun`` 1행. 단계마다 커밋해 화면을 다시 열어도 진행이 보이고, 실시간으로는
``emit`` 으로 SSE 이벤트를 흘린다.

SSE 이벤트(``services/sse.py`` 규약)
- ``log``  : {level: info|warn|error|cmd, ts, message} — cmd = 실제로 나간 명령(관리자에게만)
- ``run``  : {id, seq} — 첫 이벤트. 화면이 이 id 로 중지를 요청한다
- ``step`` : {name: target|facts|ssh|judge|result, label, status: running|done|failed, detail}
  → 화면의 실행 단계 레일은 로그 문장을 읽지 않고 이 이벤트만 본다.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.node_inspector import NodeInspectRun
from app.services import command_trace, run_control
from app.services import maintenance as MAINT
from app.services.node_inspector import checks as C
from app.services.node_inspector import collect as COL
from app.services.node_inspector import cross
from app.services.node_inspector import evaluate as E
from app.services.node_inspector import ssh_collect as SSH
from app.services.node_inspector.settings import get_settings
from app.services.node_param_watch.rules import node_matches
from app.services.number_format import fmt_num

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


def create_run(db: Session, cluster: Cluster, *, mode: str, options: dict[str, Any], requested_by: Optional[str],
               source: str = "manual") -> NodeInspectRun:
    run = NodeInspectRun(
        cluster_id=cluster.id, seq=run_control.next_seq(db, NodeInspectRun, cluster.id), mode=mode, status="running", source=source,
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


def _ctx(cfg: dict[str, Any], facts: dict[str, dict], targets: list[str], skipped: dict[str, str],
         ssh: bool = False, prejoin: bool = False) -> dict[str, Any]:
    groups = {n: ((facts.get(n) or {}).get("api") or {}).get("group")
              or cross.group_of(None, cfg["compare_by"]) for n in facts}
    return {"compare_by": cfg["compare_by"], "min_group_size": cfg["min_group_size"],
            "agent_ok_states": cfg["agent_ok_states"], "groups": groups, "targets": targets, "skipped": skipped,
            "ssh": ssh, "prejoin": prejoin}


def judge(db: Session, run: NodeInspectRun, cluster: Cluster, rec: Optional[_Recorder] = None) -> None:
    """저장된 사실(run.facts)을 현재 정의로 판정해 run 에 쓴다(커밋은 호출자)."""
    cfg = get_settings(db)
    opts = run.options or {}
    defs = C.select_for_run(C.load_checks(db, cluster.id), run.mode, opts.get("groups"), opts.get("check_ids"))
    facts = run.facts or {}
    targets = list(opts.get("_targets") or sorted(facts))
    skipped = dict(opts.get("_skipped") or {})
    ctx = _ctx(cfg, facts, targets, skipped, bool((opts.get("_ssh") or {}).get("used")), run.mode == "prejoin")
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
        rec.log("info", f"판정 — 검사 {len(defs):,}개 (노드 단독 {local:,} · 노드 간 {len(defs) - local:,}) · "
                        f"비교 묶음: {', '.join(sorted(set(ctx['groups'].get(n) for n in targets if ctx['groups'].get(n)))) or '없음'}")
        for f in findings:
            if f["status"] in ("warn", "fail", "error") and f["check_id"] != "inspector.ran":
                lvl = {"fail": "error", "error": "error", "warn": "warn"}[f["status"]]
                tag = {"fail": "실패", "error": "수집 실패", "warn": "경고"}[f["status"]]
                nodes = f" — {', '.join(f['nodes'][:8])}" if f.get("nodes") else ""
                rec.log(lvl, f"{tag} {f['check_id']}: {f['message']}{nodes}")


def _ssh_step(db: Session, run: NodeInspectRun, cluster: Cluster, rec: _Recorder, cfg: dict[str, Any],
              facts: dict[str, dict], targets: list[str], creds: Optional[SSH.SshCreds],
              watch: run_control.RunWatch) -> None:
    """SSH 묶음 수집 — 접속 정보가 없으면 '사용 안 함'(SSH 검사는 해당 없음). 자격증명은 어디에도 쓰지 않는다."""
    opts = dict(run.options or {})
    if creds is None:
        rec.step("ssh", "done", "사용 안 함")
        rec.log("info", "SSH 접속 정보 없이 실행 — SSH 검사(이름 해석·시간·스왑·디스크 …)는 해당 없음")
        opts["_ssh"] = {"used": False}
        run.options = opts
        return
    defs = C.select_for_run(C.load_checks(db, cluster.id), run.mode, opts.get("groups"), opts.get("check_ids"))
    ssh_defs = SSH.ssh_checks(defs)
    if not ssh_defs:
        rec.step("ssh", "done", "SSH 검사 없음")
        rec.log("info", "고른 검사에 SSH 검사가 없어 접속하지 않음")
        opts["_ssh"] = {"used": False}
        run.options = opts
        return
    rec.step("ssh", "running")
    rec.flush(db)
    nodes: dict[str, str] = {}
    for n in targets:
        addr = SSH.address_of(facts.get(n) or {}, n, cfg["ssh_address"])
        if addr:
            nodes[n] = addr
        else:
            facts[n].setdefault("errors", {})["ssh"] = "접속 주소 없음 (K8S InternalIP·에이전트 host_ip 모두 없음)"
            rec.log("warn", f"{n} 접속 주소 없음 — SSH 검사에서 수집 실패로 셉니다")
    peer_max = int(cfg["ssh_peer_max"])
    peer_nodes = list(targets) + [n for n in (opts.get("_peer_extra") or []) if n not in targets]
    peers = cross.pair_sample(peer_nodes, full_max=peer_max, k=int(cfg["pair_sample"]))
    sampled = len(peer_nodes) - 1 > peer_max
    sudo = creds.use_sudo and creds.username != "root"
    rec.log("info", f"SSH 수집 — {len(nodes):,}대 · 검사 {len(ssh_defs):,}개 · {creds.username}@:{creds.port}"
                    f"{' · sudo' if sudo else ''} · 동시 {cfg['ssh_parallel']}"
                    + (f" · 이름 해석은 노드마다 이웃 {cfg['pair_sample']}대(이름순 고리 표본)" if sampled else ""))
    done = {"n": 0}

    def on_node(node: str, res: dict[str, Any]) -> None:
        done["n"] += 1
        prefix = f"[{done['n']}/{len(nodes)}] {node}"
        if res.get("error"):
            rec.log("error", f"{prefix} — {res['error']}")
            return
        errs = res.get("ssh_errors") or {}
        bad = f" · 읽지 못한 검사 {len(errs):,} ({', '.join(sorted(errs)[:4])})" if errs else ""
        rec.log("warn" if errs else "info", f"{prefix} — 검사 {len(res.get('ssh') or {}):,}개 읽음{bad}")

    results = SSH.collect(nodes, defs, creds, cfg, peers=peers, log=rec.log, on_node=on_node, watch=watch)
    ok_n = 0
    for n, res in results.items():
        if res.get("error"):
            facts[n].setdefault("errors", {})["ssh"] = res["error"]
            continue
        ok_n += 1
        facts[n]["ssh"] = res.get("ssh") or {}
        facts[n]["ssh_errors"] = res.get("ssh_errors") or {}
    # 실행 기록에는 '썼는가'와 접속 방식만 — 계정·비밀번호·키는 남기지 않는다.
    opts["_ssh"] = {"used": True, "port": creds.port, "sudo": sudo,
                    "auth": "key" if creds.private_key else "password", "ok": ok_n, "total": len(targets)}
    run.options = opts
    rec.step("ssh", "failed" if ok_n == 0 else "done", f"{ok_n:,}/{len(targets):,}대")


def _judge_and_finish(db: Session, run: NodeInspectRun, cluster: Cluster, rec: _Recorder) -> None:
    # 4) 판정
    rec.step("judge", "running")
    judge(db, run, cluster, rec)
    local = sum(1 for d in run.checks_snapshot if d["scope"] == "local")
    rec.step("judge", "done", f"노드 단독 {local:,} · 노드 간 {len(run.checks_snapshot) - local:,}")
    rec.flush(db)
    # 5) 결과
    s = run.summary or {}
    detail = f"실패 {fmt_num(s.get('fail', 0))} · 경고 {fmt_num(s.get('warn', 0))} · 수집 실패 {fmt_num(s.get('error', 0))}"
    prev = f" · 직전 #{s['previous_seq']} 대비 새로 {s.get('new', 0)} · 해소 {s.get('resolved', 0)}" if s.get("previous_seq") else ""
    rec.log("info", f"완료 — {detail} · 통과 {s.get('pass', 0)} · 해당 없음 {s.get('skip', 0)}{prev}")
    rec.step("result", "done", detail)
    run.status = "done"
    run.error = None
    run.finished_at = datetime.utcnow()
    rec.flush(db)


async def _prejoin_steps(db: Session, run: NodeInspectRun, cluster: Cluster, rec: _Recorder, cfg: dict[str, Any],
                         ssh: Optional[SSH.SshCreds], watch: run_control.RunWatch) -> None:
    """노드 추가 전 — 아직 클러스터 노드가 아닌 호스트를 SSH 로만 읽는다. 기존 노드는 이름 해석 상대로만 쓴다."""
    opts = dict(run.options or {})
    hosts = [h for h in ((opts.get("_prejoin") or {}).get("hosts") or []) if h.get("name")]
    if ssh is None:
        rec.step("target", "failed", "SSH 접속 정보 없음")
        raise RuntimeError("노드 추가 전 검사는 SSH 접속 정보가 필요합니다")
    if not hosts:
        rec.step("target", "failed", "대상 호스트 없음")
        raise RuntimeError("대상 호스트가 없습니다 — 1단계에서 호스트를 지정하세요")
    facts: dict[str, dict] = {h["name"]: {"address": h.get("address") or h["name"]} for h in hosts}
    targets = [h["name"] for h in hosts]
    api, api_err = await asyncio.to_thread(COL.fetch_api_nodes, cluster, cfg["compare_by"])
    if api_err:
        rec.log("warn", f"기존 노드 목록을 읽지 못함 — 이름 해석은 새 호스트끼리만 확인: {api_err}")
    existing = sorted(api or {})
    clash = [t for t in targets if t in (api or {})]
    if clash:
        rec.log("warn", f"이미 클러스터 노드인 호스트: {', '.join(clash)}")
    opts["_targets"], opts["_skipped"], opts["_peer_extra"] = targets, {}, existing
    run.options = opts
    run.node_count = len(targets)
    rec.log("info", f"노드 추가 전 — 새 호스트 {len(targets):,}대 · 기존 노드 {len(existing):,}대(이름 해석 상대)")
    rec.step("target", "done", f"새 호스트 {len(targets):,}대")
    rec.flush(db)
    rec.step("facts", "done", "K8S·에이전트 사실 없음 (SSH 로만 읽음)")
    rec.log("info", "아직 클러스터 노드가 아니어서 K8S API·에이전트 검사는 해당 없음")
    rec.flush(db)
    await asyncio.to_thread(_ssh_step, db, run, cluster, rec, cfg, facts, targets, ssh, watch)
    run.facts = {n: facts[n] for n in targets}
    run.inspected_count = sum(1 for n in targets if facts[n].get("ssh") is not None)
    rec.flush(db)
    _judge_and_finish(db, run, cluster, rec)


async def run_inspection(db: Session, run_id, emit: Emit, ssh: Optional[SSH.SshCreds] = None) -> NodeInspectRun:
    """수집 → 판정 → 저장. 실패해도 run 행은 ``failed`` 로 남긴다. ``ssh`` 는 이 호출 동안만 쓴다(저장 안 함)."""
    run = db.get(NodeInspectRun, run_id)
    cluster = db.get(Cluster, run.cluster_id)
    rec = _Recorder(run, emit)
    cfg = get_settings(db)
    opts = dict(run.options or {})
    emit({"type": "run", "id": str(run.id), "seq": run.seq})
    try:
        with (run_control.RunWatch(NodeInspectRun, run_id) as watch,
              command_trace.bind(lambda line: rec.log(command_trace.CMD_LEVEL, line))):
            # 1) 대상 확인 — K8S 노드 목록 + 에이전트 보고 노드, 대상 glob, 유지보수 제외
            rec.log("info", f"실행 #{run.seq} 시작 — {cluster.name} · {_mode_label(run.mode)} · 요청 {run.requested_by or 'system'}")
            rec.step("target", "running")
            rec.flush(db)
            if run.mode == "prejoin":
                await _prejoin_steps(db, run, cluster, rec, cfg, ssh, watch)
                return run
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
            rec.log("info", f"대상 {len(targets):,}대" + (f" · 유지보수 제외 {len(skipped):,}대 ({', '.join(sorted(skipped))})" if skipped else "")
                    + (f" · 대상 패턴 {glob}" if glob else ""))
            if not targets:
                rec.step("target", "failed", "대상 노드 없음")
                raise RuntimeError("대상 노드가 없습니다 (K8S 노드·에이전트 보고 모두 없음 또는 패턴 불일치)")
            rec.step("target", "done", f"{len(targets):,}대" + (f" · 유지보수 제외 {len(skipped):,}" if skipped else ""))
            rec.flush(db)

            # 2) 사실 읽기 — 이미 읽은 K8S·에이전트 사실을 대상 노드로 정리
            rec.step("facts", "running")
            api_n = sum(1 for n in targets if facts[n].get("api"))
            ok_states = set(cfg["agent_ok_states"])
            agent_n = sum(1 for n in targets if (facts[n].get("agent") or {}).get("state") in ok_states)
            rec.log("info", f"K8S API 노드 정보 {api_n:,}/{len(targets):,} · 에이전트 보고 {agent_n:,}/{len(targets):,}")
            for n in targets:
                ag = facts[n].get("agent")
                if ag is None:
                    rec.log("warn", f"{n} 에이전트 보고 없음")
                elif ag.get("state") not in ok_states:
                    rec.log("warn", f"{n} 에이전트 {ag.get('state')} — 에이전트 검사에서 수집 실패로 셉니다")
            bad_facts = api_n == 0 and agent_n == 0
            rec.step("facts", "failed" if bad_facts else "done", f"K8S API {api_n:,}/{len(targets):,} · 에이전트 {agent_n:,}/{len(targets):,}")
            rec.flush(db)

            # 3) SSH 수집 — 접속 정보가 있을 때만(노드당 접속 1번, 묶음 스크립트 1번)
            watch.check()
            await asyncio.to_thread(_ssh_step, db, run, cluster, rec, cfg, facts, targets, ssh, watch)
            run.facts = {n: facts[n] for n in targets}
            run.inspected_count = sum(1 for n in targets
                                      if facts[n].get("api") or facts[n].get("agent") or facts[n].get("ssh") is not None)
            rec.flush(db)

            _judge_and_finish(db, run, cluster, rec)
    except Exception as e:  # noqa: BLE001
        db.rollback()
        run = db.get(NodeInspectRun, run_id)
        rec.run = run
        stopped = isinstance(e, run_control.RunCancelled)
        rec.log(*(("info", "중지") if stopped else ("error", f"실행 실패: {str(e)[:300]}")))
        for st in rec.steps:
            if st.get("status") == "running":
                st["status"] = "pending" if stopped else "failed"
        run.status = "cancelled" if stopped else "failed"
        run.error = None if stopped else str(e)[:1000]
        run.finished_at = datetime.utcnow()
        rec.flush(db)
    return run


async def test_check(db: Session, cluster: Cluster, defn: dict[str, Any], node: Optional[str],
                     creds: Optional[SSH.SshCreds], emit: Emit) -> dict[str, Any]:
    """검사 1개 시험 실행 — 저장하지 않는다(실행 기록·이력 없음). 노드 단독 검사는 노드 1대, 노드 간 검사는 비교할
    노드 전부(다수결에 필요)를 대상으로 한다. 반환 {finding, nodes[{node, value, error}], raw[{node, out, rc, stderr}]}."""
    cfg = get_settings(db)

    def log(level: str, message: str) -> None:
        emit({"type": "log", "level": level, "ts": _now_iso(), "message": message})

    log("info", f"시험 실행 — {defn['check_id']} · {cluster.name} (저장하지 않음)")
    api, api_err = await asyncio.to_thread(COL.fetch_api_nodes, cluster, cfg["compare_by"])
    if api_err:
        log("error", api_err)
    agent, agent_err = COL.agent_facts(db, cluster)
    facts = COL.merge_facts(api, api_err, agent, agent_err)
    candidates = [n for n in sorted(facts) if node_matches(defn.get("node_glob"), n)]
    if defn.get("scope") == "cross":
        targets = [n for n in candidates if not MAINT.is_under_maintenance(db, cluster.id, n)]
        log("info", f"노드 간 검사 — 비교할 노드 {len(targets):,}대 전부")
    else:
        pick = node or (candidates[0] if candidates else None)
        if pick and pick not in facts:
            raise ValueError(f"노드 {pick} 를 찾을 수 없습니다 (K8S 노드·에이전트 보고에 없음)")
        targets = [pick] if pick else []
        if pick:
            log("info", f"대상 노드 {pick}" + ("" if node else " (자동 선택 — 대상 패턴에 맞는 첫 노드)"))
    if not targets:
        raise ValueError("시험할 노드가 없습니다 (대상 노드 패턴 확인)")
    # 목록으로 돌려준다 — 노드·검사 id 를 키로 쓰면 화면 응답 변환(camelCase)이 키를 바꾼다.
    raw: list[dict[str, Any]] = []
    use_ssh = "ssh" in (defn.get("sources") or [])
    if use_ssh and creds is not None:
        nodes = {n: a for n in targets if (a := SSH.address_of(facts[n], n, cfg["ssh_address"]))}
        for n in targets:
            if n not in nodes:
                facts[n].setdefault("errors", {})["ssh"] = "접속 주소 없음"
        res = await asyncio.to_thread(SSH.collect, nodes, [defn], creds, cfg, peers=cross.pair_sample(facts, full_max=int(cfg["ssh_peer_max"]),
                                                                                k=int(cfg["pair_sample"])),
                                      log=log, keep_raw=True)
        for n, r in res.items():
            if r.get("error"):
                facts[n].setdefault("errors", {})["ssh"] = r["error"]
                log("error", f"{n} — {r['error']}")
                continue
            facts[n]["ssh"], facts[n]["ssh_errors"] = r.get("ssh") or {}, r.get("ssh_errors") or {}
            sec = (r.get("raw") or {}).get(defn["check_id"]) or {}
            raw.append({"node": n, "out": sec.get("out"), "rc": sec.get("rc"), "stderr": r.get("stderr") or ""})
    elif use_ssh:
        log("warn", "SSH 접속 정보 없이 시험 — SSH 검사는 해당 없음으로 나옵니다")
    ctx = _ctx(cfg, facts, targets, {}, use_ssh and creds is not None)
    finding = next(f for f in E.evaluate(facts, [defn], ctx) if f["check_id"] == defn["check_id"])
    rows = []
    for n in targets:
        try:
            v = E.read_fact(facts.get(n) or {}, defn["fact"], ctx)
            val = v.get("runtime") if defn["fact"].startswith("sysctl:") and isinstance(v, dict) else E.split_display(v)[1]
            rows.append({"node": n, "value": val, "error": None})
        except E.FactError as e:
            rows.append({"node": n, "value": None, "error": str(e)})
    lvl = {"fail": "error", "error": "error", "warn": "warn"}.get(finding["status"], "info")
    log(lvl, f"결과 {finding['status']} — {finding.get('message')}")
    return {"finding": finding, "nodes": rows, "raw": raw}


def reevaluate(db: Session, run: NodeInspectRun, cluster: Cluster, actor: Optional[str]) -> NodeInspectRun:
    """저장된 사실을 현재 정의·설정으로 다시 판정한다(수집 없음)."""
    rec = _Recorder(run, lambda _e: None)
    rec.log("info", f"재판정 — 현재 검사 정의 기준 · 요청 {actor or 'system'}")
    judge(db, run, cluster, rec)
    rec.flush(db)
    return run


def acknowledge(db: Session, run: NodeInspectRun, actor: str, note: Optional[str]) -> NodeInspectRun:
    s = run.summary or {}
    # 확인 수 = 경고 + 수집 실패 — 게이트(``prejoin.gate``)가 이 수 이상이면 통과로 본다.
    run.ack = {"by": actor, "at": datetime.utcnow().isoformat(), "count": int(s.get("warn", 0)) + int(s.get("error", 0)),
               "note": (note or "")[:500]}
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
        "ssh": (run.options or {}).get("_ssh") or {"used": False},
        # 노드 추가 전 — 지정한 호스트·마법사 완료 결정(확인자). 접속 정보는 애초에 없다.
        "prejoin": (run.options or {}).get("_prejoin"),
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
        srcs = [s for s, ok in (("K8S API", bool(f.get("api"))), ("에이전트", bool(f.get("agent"))),
                                ("SSH", f.get("ssh") is not None)) if ok]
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
