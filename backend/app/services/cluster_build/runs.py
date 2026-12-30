"""구축 작업의 상태 — 만들기, 점검, 시작, 중지, 보고, 사후 점검, 완료.

큰 단계: 구성 확인(config) → 작업 전 점검(check → blocked | ready) → 실행(queued → running → failed | cancelled)
→ 사후 점검(post → review) → 완료(done). 노드 삭제만 MR 병합이 실행 뒤다.
"""
from __future__ import annotations

import gzip
import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from types import SimpleNamespace
from typing import Any, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster, StatusEnum
from app.models.cluster_build import ClusterBuild, ClusterBuildLog, ClusterBuildRun
from app.models.inspector import InspectorRun
from app.services import run_control
from app.services.cluster_build import BuildError, job, source
from app.services.cluster_build import plan as PLAN
from app.services.cluster_build import inventory as INV
from app.services.cluster_build import versions as V
from app.services.cluster_build.settings import get_settings, runner, runner_name
from app.services.gitlab_sync.client import Gitlab, GitlabError
from app.services.inspector import catalog as CAT
from app.services.inspector import service as INS
from app.services.inspector.evaluate import OPS

_log = logging.getLogger(__name__)

KINDS = {"install": "신규 구축", "add_node": "노드 추가", "upgrade": "업그레이드", "remove_node": "노드 삭제"}
GROUPS = {"install": ["build_install"], "add_node": ["build_install"], "upgrade": ["build_upgrade"], "remove_node": ["build_remove"]}
CLOSED = ("done", "closed")
ACTIVE = ("queued", "running")
BAD = ("fail", "error")
STALE_SECONDS = 90
WATCH_SECONDS = 20
MAX_LOG = 40_000_000
MAX_ADD = 50


def _now() -> datetime:
    return datetime.utcnow()


def open_run(db: Session, cluster_id: Any) -> Optional[ClusterBuildRun]:
    return db.query(ClusterBuildRun).filter(ClusterBuildRun.cluster_id == cluster_id, ClusterBuildRun.status.notin_(CLOSED)) \
        .order_by(ClusterBuildRun.seq.desc()).first()


def locked(db: Session, run: ClusterBuildRun, *allowed: str) -> ClusterBuildRun:
    """다른 요청이 그새 상태를 바꾸지 않게 행을 잠그고 다시 읽는다."""
    db.refresh(run, with_for_update=True)
    if run.status not in allowed:
        raise BuildError(409, f"지금은 할 수 없습니다 — 작업 #{run.seq} 의 상태가 바뀌었습니다")
    return run


def real_version(db: Session, cluster: Cluster) -> str:
    from app.routers import k8s_resources as KR
    from app.services.inspector.executors import k8s_fetch

    try:
        return V.clean(k8s_fetch(KR._api_client(cluster), cluster.name, "/version", 10)["gitVersion"])
    except Exception as e:  # noqa: BLE001
        raise BuildError(502, f"클러스터 버전을 읽을 수 없음 — {str(getattr(e, 'detail', e))[:200]}") from e


def create(db: Session, b: ClusterBuild, cluster: Cluster, kind: str, params: dict[str, Any], actor: str, note: Optional[str]) -> ClusterBuildRun:
    seq = run_control.next_seq(db, ClusterBuildRun, cluster.id)
    if cur := open_run(db, cluster.id):
        raise BuildError(409, f"작업 #{cur.seq} {KINDS[cur.kind]} 이 끝나지 않았습니다")
    if (kind == "install") != b.preparing:
        raise BuildError(409, "이미 구축한 클러스터입니다 — 노드 추가·업그레이드·노드 삭제만 할 수 있습니다" if kind == "install" else "먼저 신규 구축을 마치세요")
    cfg = get_settings(db)
    p: dict[str, Any] = {"kubespray_version": b.kubespray_version}
    if kind != "install":
        p |= {"from_kubespray": b.kubespray_version, "from_k8s": real_version(db, cluster)}
    if kind in ("add_node", "remove_node"):
        nodes = list(dict.fromkeys(params.get("nodes") or []))
        if not nodes:
            raise BuildError(422, "노드를 고르세요")
        if kind == "remove_node" and len(nodes) != 1:
            raise BuildError(422, "노드는 한 번에 1대만 삭제합니다")
        if len(nodes) > MAX_ADD:
            raise BuildError(422, f"노드는 한 번에 {MAX_ADD}대까지 추가합니다")
        p |= {"nodes": nodes, "ungraceful": bool(kind == "remove_node" and params.get("ungraceful"))}
    if kind == "upgrade":
        p |= {"kubespray_version": params.get("kubespray_version") or "", "k8s_version": V.clean(params.get("k8s_version")), "serial": int(params.get("serial") or 1)}
        if why := V.check_step(cfg["versions"], p["from_kubespray"], p["from_k8s"], p["kubespray_version"], p["k8s_version"]):
            raise BuildError(422, why)
    run = ClusterBuildRun(cluster_id=cluster.id, cluster_name=cluster.name, seq=seq, kind=kind, params=p, branch=b.branch, requested_by=actor, note=note)
    db.add(run)
    db.commit()
    return run


# ── 구성 확인 ────────────────────────────────────────────────────────────────

def config_state(gl: Gitlab, b: ClusterBuild, run: ClusterBuildRun) -> dict[str, Any]:
    """구성 확인 단계에 보일 것 — 브랜치 끝, 열린 MR, 아직 Git 에 없는 것(``todo``)."""
    mrs = source.open_mrs(gl, b.branch)
    try:
        conf, _ = source.load(gl, b)
    except source.NoConfig as e:
        return {"head": None, "mrs": mrs, "merged": None, "todo": e.message, "nodes": 0, "k8s_version": ""}
    nodes = conf.nodes()
    todo = None
    if run.kind == "add_node" and (miss := [n for n in run.params["nodes"] if n not in nodes]):
        todo = f"인벤토리에 없음 — {', '.join(miss)}"
    if run.kind == "upgrade" and V.clean(conf.vars.get("kube_version")) != run.params["k8s_version"]:
        todo = f"kube_version 이 {V.clean(conf.vars.get('kube_version')) or '없음'} — {run.params['k8s_version']} 로 고쳐야 함"
    if run.kind == "remove_node" and not mrs:
        todo = f"{run.params['nodes'][0]} 을 지우는 MR 이 없음"
    return {"head": conf.sha, "mrs": mrs, "merged": source.merged_mr(gl, b.branch, conf.sha), "todo": todo, "nodes": len(nodes),
            "k8s_version": V.clean(conf.vars.get("kube_version"))}


def _removal_mr(gl: Gitlab, b: ClusterBuild, run: ClusterBuildRun, conf: INV.Config) -> dict[str, Any]:
    want = set(run.params["nodes"])
    for m in source.open_mrs(gl, b.branch):
        try:
            after, _ = source.load(gl, b, m["sha"])
        except BuildError:
            continue
        if set(conf.nodes()) - set(after.nodes()) == want:
            return m
    raise BuildError(409, f"{', '.join(sorted(want))} 만 지우는 열린 MR 이 없습니다 — 먼저 MR 을 만드세요")


def begin_check(db: Session, gl: Gitlab, b: ClusterBuild, cluster: Cluster, run: ClusterBuildRun, actor: str) -> InspectorRun:
    """브랜치 끝을 이 작업의 커밋으로 정하고 인스펙터 실행을 만든다. 실행은 부른 쪽이 접속 정보와 함께 시작한다."""
    conf, _ = source.load(gl, b)
    mr = _removal_mr(gl, b, run, conf) if run.kind == "remove_node" else source.merged_mr(gl, b.branch, conf.sha)
    if run.kind == "add_node" and (miss := [n for n in run.params["nodes"] if n not in conf.nodes()]):
        raise BuildError(409, f"인벤토리에 없음 — {', '.join(miss)}")
    locked(db, run, "config", "blocked", "ready", "failed", "cancelled")
    run.commit_sha, run.mr, run.status, run.issue, run.error = conf.sha, mr, "check", None, None
    tried = run.params.get("tried") or {}
    run.params = {**run.params, "again": [h for h, n in conf.nodes().items() if tried.get(h) == n["internal_ip"]]}
    if run.kind == "install":
        run.params = {**run.params, "k8s_version": V.clean(conf.vars.get("kube_version"))}
        PLAN.claim(cluster, conf)
    return _inspect(db, cluster, run, GROUPS[run.kind], actor, "precheck", conf.sha)


def _inspect(db: Session, cluster: Cluster, run: ClusterBuildRun, groups: list[str], actor: Optional[str], field: str, sha: str) -> InspectorRun:
    options: dict[str, Any] = {"build_run": str(run.id)}
    if run.kind in ("add_node", "remove_node") and field == "precheck":
        options["nodes"] = run.params["nodes"]
    try:
        pool = INS.resolve(db, cluster, groups, None)
        ins = INS.create_run(db, cluster, groups, pool, actor, options, trigger="build")
    except INS.InspectorError as e:
        db.rollback()
        raise BuildError(e.status, e.message) from e
    setattr(run, field, {"run_id": str(ins.id), "seq": ins.seq, "sha": sha, "at": _now().isoformat(), "items": []})
    db.commit()
    return ins


# 중간에 멈춘 작업을 다시 실행할 때, 이 작업이 그 서버에 남긴 것은 막지 않는다
OWN_TRACES = ("build.leftover", "build.ports")


def _copy_items(db: Session, run: ClusterBuildRun, ins: InspectorRun) -> list[dict[str, Any]]:
    defs = {it.key: it for it in CAT.cluster_view(db, run.cluster_id).items}
    again = set(run.params.get("again") or [])
    out = []
    for r in ins.results or []:
        it = defs.get(r["key"])
        if r["key"] in OWN_TRACES and r["status"] == "fail" and {n["name"] for n in r["nodes"]} <= again:
            r = {**r, "status": "pass", "value": "이 작업의 앞 시도가 남김", "nodes": []}
        out.append({"key": r["key"], "title": it.title if it else r["key"], "severity": it.severity if it else "fail",
                    "want": f"{OPS[it.op]} {it.expected}" if it and it.executor != "python" and it.expected else None, "fix": it.remediation if it else None,
                    "status": r["status"], "value": r["value"], "nodes": r["nodes"][:50]})
    return out


def blockers(check: Optional[dict[str, Any]]) -> list[dict[str, Any]]:
    """넘어가지 못하게 막는 항목 — 실패와 수집 오류. 경고 항목과 관리자가 넘긴 항목은 뺀다."""
    return [i for i in (check or {}).get("items") or [] if i["status"] in BAD and i["severity"] == "fail" and not i.get("waived")]


def settle(db: Session, run: ClusterBuildRun) -> None:
    """끝난 인스펙터 실행의 결과를 작업에 옮기고 다음 상태로 넘긴다."""
    field = {"check": "precheck", "post": "postcheck"}.get(run.status)
    check = getattr(run, field) if field else None
    if not check:
        return
    ins = db.get(InspectorRun, check["run_id"])
    if ins is not None and ins.status in ("queued", "running"):
        run_control.close_stale(db, InspectorRun, run.cluster_id)
        db.refresh(ins)
        if ins.status in ("queued", "running"):
            return
    locked(db, run, "check", "post")
    if ins is None or ins.status != "done":
        run.error = f"점검이 끝나지 않음 — {(ins.error if ins else None) or '중지됨'}"
        run.status = "blocked" if field == "precheck" else "review"
        db.commit()
        return
    done = {**check, "at": _now().isoformat(), "items": _copy_items(db, run, ins)}
    setattr(run, field, done)
    bad = blockers(done)
    if field == "precheck":
        run.status = "blocked" if bad else "ready"
        db.commit()
    elif bad and run.finished_at and run.finished_at > _now() - timedelta(minutes=get_settings(db)["after_wait_min"]):
        # 막 끝난 클러스터는 파드가 아직 뜨는 중 — 결과를 비워 두면 watch 가 1분마다 다시 점검한다
        run.postcheck, run.error = None, f"아직 준비되지 않음: {', '.join(i['title'] for i in bad)} — 1분마다 다시 점검합니다"
        db.commit()
    elif bad or not run.saved_sha:
        run.status, run.error = "review", None
        db.commit()
    else:
        finish(db, run)


def waive(db: Session, run: ClusterBuildRun, key: str, reason: str, actor: str) -> None:
    locked(db, run, "blocked", "review")
    field = "precheck" if run.status == "blocked" else "postcheck"
    check = getattr(run, field) or {}
    items = [dict(i) for i in check.get("items") or []]
    hit = next((i for i in items if i["key"] == key and i["status"] in BAD), None)
    if hit is None:
        raise BuildError(404, "넘길 항목이 없습니다")
    # 구성이 다른 작업이거나 엉뚱한 노드면 예외를 둘 수 없다
    if key in ("build.target", "build.api_empty"):
        raise BuildError(422, f"{hit['title']} 은 예외로 넘길 수 없습니다")
    hit["waived"] = {"by": actor, "reason": reason, "at": _now().isoformat()}
    check = {**check, "items": items}
    setattr(run, field, check)
    if not blockers(check):
        if field == "precheck":
            run.status = "ready"
        elif run.saved_sha:
            finish(db, run)
            return
    db.commit()


def finish(db: Session, run: ClusterBuildRun) -> None:
    run.status, run.finished_at, run.error = "done", _now(), None
    db.commit()


# ── 실행 ─────────────────────────────────────────────────────────────────────

def expired(cfg: dict[str, Any], run: ClusterBuildRun) -> bool:
    at = (run.precheck or {}).get("at")
    return not at or datetime.fromisoformat(at) + timedelta(minutes=cfg["check_ttl_min"]) < _now()


def _place(cfg: dict[str, Any], run: ClusterBuildRun) -> dict[str, Any]:
    """이 작업의 Job 이 있는 곳. 적어 두지 않은 옛 작업은 구축 설정의 우선 선택."""
    return run.runner or runner(cfg)


def start(db: Session, gl: Gitlab, cfg: dict[str, Any], b: ClusterBuild, cluster: Cluster, run: ClusterBuildRun, actor: str, creds: Any,
          vault_password: Optional[str], base_url: str) -> None:
    """설치 Job 을 띄운다. 점검한 커밋과 지금 브랜치가 같을 때만."""
    db.execute(func.pg_advisory_xact_lock(func.hashtextextended("cluster_build:start", 0)).select())
    locked(db, run, "ready")
    from app.services.load_test.runner import live_run

    if bench := live_run(db, cluster.id):
        raise BuildError(409, f"부하 테스트 #{bench.seq} 이 실행 중입니다")
    to = runner(cfg, b.runner)
    if not to["reporter_image"]:
        raise BuildError(422, "구축 설정의 실행 클러스터에 보고기 이미지를 넣으세요")
    if expired(cfg, run):
        raise BuildError(409, f"점검한 지 {cfg['check_ttl_min']}분이 지났습니다 — 다시 점검하세요")
    if gl.head(b.branch) != run.commit_sha:
        raise BuildError(409, "점검한 뒤 브랜치가 바뀌었습니다 — 다시 점검하세요")
    if run.kind == "remove_node" and gl.mr(run.mr["iid"])["sha"] != run.mr["sha"]:
        raise BuildError(409, f"점검한 뒤 MR !{run.mr['iid']} 이 바뀌었습니다 — 다시 점검하세요")
    busy = [r for r in db.query(ClusterBuildRun).filter(ClusterBuildRun.status.in_(ACTIVE)) if _place(cfg, r)["cluster_id"] == to["cluster_id"]]
    if len(busy) >= to["max_parallel"]:
        raise BuildError(409, f"이 실행 클러스터에서 다른 작업이 실행 중입니다 — {busy[0].cluster_name} #{busy[0].seq}")
    client = job.api_client(db, to)
    if not b.preparing and (uid := job.cluster_uid(client)):
        from app.services.k8s_client_pool import K8sClientError, get_api_client
        try:
            if job.cluster_uid(get_api_client(cluster)) == uid:
                raise BuildError(422, "설치 Job 이 도는 클러스터는 작업할 수 없습니다 — 노드를 비우는 동안 Job 도 함께 내려갑니다")
        except K8sClientError:
            pass
    conf, texts = source.load(gl, b, run.commit_sha)
    nodes, theirs = conf.nodes(), job.node_ips(client)
    if own := [h for h, n in nodes.items() if {n["internal_ip"], n["node_ip"]} & theirs]:
        raise BuildError(422, f"실행 클러스터의 노드에는 설치할 수 없습니다 — {', '.join(own[:5])}")
    forks = b.forks or cfg["forks"] or PLAN.forks(len(nodes), to["memory_limit"])
    version = run.params["kubespray_version"]
    token = secrets.token_urlsafe(32)
    run.attempt += 1
    name = f"build-{str(run.id)[:8]}-{run.attempt}"
    run.image = to["image"].replace("{version}", version)
    plan = {
        "report_url": f"{(to['report_url'] or base_url).rstrip('/')}/api/v1/cluster-build-report/{run.id}/{run.attempt}", "token_file": "/in/plan/token",
        "archive": "/in/plan/config.tgz", "config_dir": "/work/config", "log_dir": "/work/log", "cwd": "/kubespray",
        "kubeconfig": "/work/artifacts/admin.conf" if run.kind == "install" else None, "ca_cert": cfg["ca_cert"] or None,
        "secret_files": ["/in/ssh/password", "/in/ssh/vault"],
        "commands": job.commands(run.kind, run.params, b.inventory_path, b.extra_vars_path, user=creds.username, port=creds.port,
                                 password=bool(creds.password), key=bool(creds.private_key), vault=bool(vault_password))}
    secret, spec = job.manifests({**cfg, **to}, forks=forks, name=name, run_id=str(run.id), image=run.image, plan=plan, archive=source.archive(texts), token=token,
                                 ssh_key=creds.private_key, ssh_password=creds.password, vault_password=vault_password)
    job.start(client, secret, spec)
    run.params = {**run.params, "forks": forks, "tried": {**(run.params.get("tried") or {}), **{h: nodes[h]["internal_ip"] for h in run.params.get("nodes") or nodes}}}
    run.runner = {"cluster_id": to["cluster_id"], "name": runner_name(db, to["cluster_id"]), "namespace": to["namespace"]}
    run.job_name, run.token_hash = name, hashlib.sha256(token.encode()).hexdigest()
    run.status, run.started_by, run.started_at, run.finished_at, run.last_report_at = "queued", actor, _now(), None, None
    run.steps, run.hosts, run.issue, run.error, run.report_seq, run.watch_until, run.postcheck, run.saved_sha, run.saved_at = [], [], None, None, 0, None, None, None, None
    try:
        db.commit()
    except Exception:
        job.delete(client, to["namespace"], name)
        raise


def stop(db: Session, run: ClusterBuildRun, actor: str) -> None:
    locked(db, run, *ACTIVE)
    at = _place(get_settings(db), run)
    job.delete(job.api_client(db, at), at["namespace"], run.job_name)
    run.status, run.finished_at, run.token_hash = "cancelled", _now(), None
    run.error = f"{actor} 이(가) 중지 — 서버가 중간 상태일 수 있어 다시 실행해야 합니다"
    run.steps = [{**s, "status": "failed"} if s["status"] == "running" else s for s in run.steps]
    db.commit()


def close(db: Session, run: ClusterBuildRun, actor: str, reason: str) -> None:
    locked(db, run, "config", "blocked", "ready", "failed", "cancelled", "review")
    run.status, run.finished_at = "closed", _now()
    run.error = f"{actor} 이(가) 그만둠 — {reason}"
    db.commit()


# ── 보고 ─────────────────────────────────────────────────────────────────────

def reporter_run(db: Session, run_id: Any, attempt: int, token: str) -> ClusterBuildRun:
    run = db.get(ClusterBuildRun, run_id, with_for_update=True)
    digest = hashlib.sha256(token.encode()).hexdigest()
    if run is None or run.attempt != attempt or not run.token_hash or not hmac.compare_digest(run.token_hash, digest):
        raise BuildError(401, "보고 토큰이 맞지 않습니다")
    return run


def report(db: Session, run: ClusterBuildRun, body: dict[str, Any]) -> dict[str, Any]:
    """보고기의 상태 보고. 순서가 뒤바뀐 옛 보고는 버린다."""
    if body["seq"] > run.report_seq and run.status in ACTIVE:
        run.report_seq, run.last_report_at, run.status = body["seq"], _now(), "running"
        steps = {s["no"]: s for s in run.steps}
        steps.update({s["no"]: s for s in body["steps"]})
        run.steps = [steps[n] for n in sorted(steps)]
        run.hosts, run.issue = body["hosts"], body.get("issue")
        if body["phase"] == "failed":
            _failed(db, run, body.get("error") or "실행 실패")
        elif body["phase"] == "done":
            run.status, run.finished_at, run.token_hash = "post", _now(), None
        db.commit()
        if body["phase"] != "running":
            clean_up(db, run)
        if body["phase"] == "done":
            _enqueue_after(run)
    return {"watch": bool(run.watch_until and run.watch_until > _now())}


def _enqueue_after(run: ClusterBuildRun) -> None:
    from app.celery_app import run_cluster_build_after

    try:
        run_cluster_build_after.apply_async(args=[str(run.id)], retry=False)
    except Exception as e:  # noqa: BLE001 — 큐가 멈췄으면 1분마다 도는 확인이 이어받는다
        _log.warning("cluster build after-check enqueue failed: %s", str(e)[:200])


def _failed(db: Session, run: ClusterBuildRun, why: str) -> None:
    run.status, run.finished_at, run.error, run.token_hash = "failed", _now(), why[:2000], None
    run.steps = [{**s, "status": "failed"} if s["status"] == "running" else s for s in run.steps]


def clean_up(db: Session, run: ClusterBuildRun) -> None:
    """접속 정보가 든 Secret 을 바로 지운다 — 실패해도 Job 보관 시간이 지나면 함께 지워진다."""
    try:
        at = _place(get_settings(db), run)
        job.delete_secret(job.api_client(db, at), at["namespace"], run.job_name)
    except Exception as e:  # noqa: BLE001
        _log.warning("cluster build secret %s not deleted: %s", run.job_name, str(e)[:200])


def append_log(db: Session, run: ClusterBuildRun, step: int, at: int, lines: int, body: bytes) -> int:
    """단계 로그 덧붙이기 → 지금까지 받은 줄 수. ``at`` 이 어긋나면 넣지 않고 지금 줄 수를 돌려준다(보고기가 거기부터 다시 보냄)."""
    row = db.get(ClusterBuildLog, (run.id, run.attempt, step), with_for_update=True)
    if row is None:
        row = ClusterBuildLog(run_id=run.id, attempt=run.attempt, step_no=step, content=b"", lines=0)
        db.add(row)
    if at == row.lines and len(row.content) + len(body) <= MAX_LOG:
        row.content, row.lines = row.content + body, at + lines
    elif at == row.lines:
        row.lines = at + lines  # 한도를 넘은 로그는 받은 것으로 치고 버린다
    db.commit()
    return row.lines


def read_log(db: Session, run: ClusterBuildRun, attempt: int, step: int, after: int, limit: int) -> dict[str, Any]:
    if run.status in ACTIVE and attempt == run.attempt:
        run.watch_until = _now() + timedelta(seconds=WATCH_SECONDS)
        db.commit()
    row = db.get(ClusterBuildLog, (run.id, attempt, step))
    if row is None:
        return {"lines": [], "total": 0, "start": 0}
    text = gzip.decompress(row.content).decode("utf-8", "replace") if row.content else ""
    rows = text.split("\n")[:-1] if text else []
    first = max(after, len(rows) - limit) if after == 0 else after
    return {"lines": rows[first:first + limit], "total": len(rows), "start": first}


# ── 끝난 뒤 ──────────────────────────────────────────────────────────────────

def register_kubeconfig(db: Session, run: ClusterBuildRun, text: str) -> None:
    """설치가 만든 admin.conf 를 클러스터에 등록한다."""
    from app.routers import clusters as CR
    from app.services.kubeconfig import save_kubeconfig_content

    if run.kind != "install":
        raise BuildError(409, "신규 구축에서만 받습니다")
    try:
        doc = CR._parse_kubeconfig_text(text)
        CR._ensure_kubeconfig_server_allowed(db, doc)
    except Exception as e:  # noqa: BLE001
        raise BuildError(422, f"kubeconfig 를 등록할 수 없음 — {getattr(e, 'detail', str(e))}") from e
    cluster = db.get(Cluster, run.cluster_id)
    cluster.kubeconfig_content = text
    cluster.kubeconfig_path = save_kubeconfig_content(cluster.id, text)
    cluster.api_endpoint = doc["clusters"][0]["cluster"]["server"]
    db.commit()


def after(db: Session, run: ClusterBuildRun) -> Optional[InspectorRun]:
    """성공한 실행의 마무리 — 삭제는 MR 병합, 브랜치에 남은 커밋 확인, 등록 정보 갱신, 사후 점검 시작."""
    cfg, b, cluster = get_settings(db), db.get(ClusterBuild, run.cluster_id), db.get(Cluster, run.cluster_id)
    if b is None or cluster is None:
        return None
    b.kubespray_version = run.params["kubespray_version"]
    if run.kind == "install" and b.preparing:
        if not cluster.kubeconfig_content:
            return _review(db, run, "설치는 끝났지만 kubeconfig 를 받지 못함 — 클러스터 정보에서 kubeconfig 를 등록한 뒤 다시 점검하세요")
        b.preparing = False
    db.commit()
    from app.routers import clusters as CR
    try:
        CR._collect_node_basics(cluster, db)
    except Exception as e:  # noqa: BLE001 — 노드 수·IP 는 다음 수집이 채운다
        db.rollback()
        _log.info("cluster build node basics skipped: %s", str(e)[:200])
    try:
        with source.connect(source.for_build(cfg, b)) as gl:
            _confirm_saved(db, gl, run)
    except (GitlabError, BuildError) as e:
        return _review(db, run, e.message)
    if run.kind == "install":
        cluster.status = StatusEnum.healthy
    db.commit()
    return _inspect(db, cluster, run, ["build_after"], run.started_by, "postcheck", run.saved_sha)


def _review(db: Session, run: ClusterBuildRun, why: str) -> None:
    run.status, run.error = "review", why
    db.commit()


def _confirm_saved(db: Session, gl: Gitlab, run: ClusterBuildRun) -> None:
    sha = run.commit_sha
    if run.kind == "remove_node":
        m = gl.mr(run.mr["iid"])
        if m["state"] == "opened":
            m = {**m, **gl.merge(run.mr["iid"], run.mr["sha"])}
        if m["state"] != "merged":
            raise BuildError(409, f"MR !{run.mr['iid']} 이 병합되지 않음 — GitLab 에서 병합한 뒤 다시 점검하세요")
        sha = m.get("merge_commit_sha") or m.get("squash_commit_sha") or m["sha"]
        run.mr = {**run.mr, "state": "merged", "merged_at": m.get("merged_at")}
    if not gl.in_branch(sha, run.branch):
        raise BuildError(409, f"{run.branch} 브랜치에 {sha[:8]} 이 없음 — 실행한 구성이 저장되지 않았습니다")
    run.saved_sha, run.saved_at, run.error = sha, _now(), None


def recheck(db: Session, run: ClusterBuildRun) -> Optional[InspectorRun]:
    locked(db, run, "review")
    run.status, run.error, run.postcheck = "post", None, None
    db.commit()
    return after(db, run)


def execute_after(db: Session, run: ClusterBuildRun) -> None:
    """사후 점검을 끝까지 — 워커에서 돈다. K8S API 만 쓰므로 SSH 접속 정보가 필요 없다."""
    if run.status != "post" or run.postcheck:
        return
    ins = after(db, run)
    if ins is not None:
        INS.run_sync(db, ins.id, None, lambda _ev: None)
        settle(db, run)


# ── 확인(1분마다) ─────────────────────────────────────────────────────────────

def watch(db: Session) -> dict[str, int]:
    """보고가 끊긴 작업은 Job 상태를 직접 읽는다. 끝나지 않은 점검을 옮기고 오래된 로그를 지운다. 자동으로 다시 실행하지 않는다."""
    out = {"checked": 0, "failed": 0}
    cfg = None
    for run in db.query(ClusterBuildRun).filter(ClusterBuildRun.status.in_((*ACTIVE, "check", "post"))).all():
        cfg = cfg or get_settings(db)
        try:
            if run.status in ("check", "post"):
                if run.status == "post" and not run.postcheck:
                    if (run.finished_at or _now()) < _now() - timedelta(minutes=2):
                        _enqueue_after(run)
                else:
                    settle(db, run)
                continue
            last = run.last_report_at or run.started_at
            if last > _now() - timedelta(seconds=STALE_SECONDS):
                continue
            out["checked"] += 1
            at = _place(cfg, run)
            state, why = job.state(job.api_client(db, at), at["namespace"], run.job_name)
            db.refresh(run, with_for_update=True)
            if run.status not in ACTIVE:
                db.rollback()
                continue
            if state in ("gone", "failed", "succeeded"):
                _failed(db, run, {"succeeded": "설치 Job 은 끝났지만 결과 보고를 받지 못함 — 구축 설정의 보고 주소를 확인하고 다시 실행하세요"}.get(state) or why or "설치 Job 실패")
                out["failed"] += 1
                db.commit()
                clean_up(db, run)
            else:
                run.error = why or None
                db.commit()
        except Exception as e:  # noqa: BLE001 — 작업 하나의 오류가 다음 작업을 막지 않는다
            db.rollback()
            _log.warning("cluster build watch %s: %s", run.id, str(e)[:200])
    return out


def purge_logs(db: Session) -> int:
    keep = _now() - timedelta(days=get_settings(db)["log_keep_days"])
    n = db.query(ClusterBuildLog).filter(ClusterBuildLog.updated_at < keep).delete(synchronize_session=False)
    db.commit()
    return n


# ── 화면 ─────────────────────────────────────────────────────────────────────

STAGE = {"config": 0, "check": 1, "blocked": 1, "ready": 1, "queued": 2, "running": 2, "failed": 2, "cancelled": 2, "post": 3, "review": 3, "done": 4}


def expected_seconds(db: Session, run: ClusterBuildRun) -> Optional[int]:
    """같은 종류의 지난 작업이 걸린 시간 — 같은 클러스터를 먼저 본다."""
    rows = db.query(ClusterBuildRun).filter(ClusterBuildRun.kind == run.kind, ClusterBuildRun.status == "done", ClusterBuildRun.id != run.id,
                                            ClusterBuildRun.started_at.isnot(None)).order_by(ClusterBuildRun.finished_at.desc()).limit(20).all()
    best = next((r for r in rows if r.cluster_id == run.cluster_id), rows[0] if rows else None)
    return round(sum(s.get("seconds") or 0 for s in best.steps)) or None if best else None


def check_out(db: Session, run: ClusterBuildRun, field: str) -> Optional[dict[str, Any]]:
    check = getattr(run, field)
    if not check:
        return None
    if check["items"]:
        return {**check, "running": False}
    ins = db.get(InspectorRun, check["run_id"])
    if ins is None:
        return {**check, "running": False}
    view = {it.key: it for it in CAT.cluster_view(db, run.cluster_id).items} if run.cluster_id else {}
    got = {r["key"]: r for r in ins.results or []}
    missing = SimpleNamespace(title=None, severity="fail")
    items = [{"key": k, "title": view.get(k, missing).title or k, "severity": view.get(k, missing).severity, "status": got.get(k, {}).get("status", "pending"),
              "value": got.get(k, {}).get("value", ""), "nodes": (got.get(k, {}).get("nodes") or [])[:50]} for k in ins.item_keys or []]
    return {**check, "items": items, "running": ins.status in ("queued", "running")}


def run_out(db: Session, run: ClusterBuildRun, detail: bool = True) -> dict[str, Any]:
    iso = lambda d: d.isoformat() + "Z" if d else None  # noqa: E731
    out = {"id": str(run.id), "cluster_id": str(run.cluster_id) if run.cluster_id else None, "cluster_name": run.cluster_name, "seq": run.seq,
           "kind": run.kind, "kind_label": KINDS[run.kind], "status": run.status, "stage": STAGE.get(run.status, 4), "params": run.params,
           "branch": run.branch, "commit_sha": run.commit_sha, "mr": run.mr, "saved_sha": run.saved_sha, "saved_at": iso(run.saved_at), "attempt": run.attempt,
           "requested_by": run.requested_by, "started_by": run.started_by, "error": run.error, "issue": run.issue, "note": run.note, "image": run.image,
           "runner": run.runner,
           "started_at": iso(run.started_at), "finished_at": iso(run.finished_at), "last_report_at": iso(run.last_report_at), "created_at": iso(run.created_at),
           "seconds": round(sum(s.get("seconds") or 0 for s in run.steps))}
    if detail:
        out |= {"steps": run.steps, "hosts": run.hosts, "precheck": check_out(db, run, "precheck"), "postcheck": check_out(db, run, "postcheck"),
                "expected_seconds": expected_seconds(db, run), "now": iso(_now()),
                "logs": [{"attempt": a, "step": s, "lines": n} for a, s, n in db.query(ClusterBuildLog.attempt, ClusterBuildLog.step_no, ClusterBuildLog.lines)
                         .filter(ClusterBuildLog.run_id == run.id).order_by(ClusterBuildLog.attempt, ClusterBuildLog.step_no)],
                "check_expired": run.status == "ready" and expired(get_settings(db), run)}
    return out
