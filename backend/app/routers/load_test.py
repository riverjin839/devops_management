"""K8S 부하 테스트 라우터 — 테스트(실행·묶음·중지·결과·로그·AI 분석·내보내기), 합격 기준 항목, 설정.

대상은 설치를 마친 구축 클러스터만. 실행·중지는 operator, 보호(guarded) 운영레벨이거나 운영레벨이 비어 있는 클러스터는 admin 만이다.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild, ClusterBuildRun
from app.models.load_test import BenchAnalysis, BenchCriterion, BenchRun
from app.models.user import User
from app.services import audit_logger
from app.services.cluster_access import ClusterScope
from app.services.k8s_client_pool import get_api_client
from app.services.load_test import LoadTestError
from app.services.load_test import ai as AI
from app.services.load_test import catalog as CAT
from app.services.load_test import criteria as CR
from app.services.load_test import kube as K
from app.services.load_test import plan as PLAN
from app.services.load_test import report as REPORT
from app.services.load_test import runner as R
from app.services.load_test import settings as ST
from app.services.operation_levels import is_operation_level_guarded

router = APIRouter(prefix="/load-test", tags=["Load Test"])
_NAME = r"^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$"
Kind = Literal["etcd_disk", "storage", "network", "etcd_perf", "storage_check", "cluster_load"]


def _http(e: LoadTestError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.message)


def _audit(db: Session, request: Request, user: User, action: str, target: Any, details: dict[str, Any], kind: str = "cluster") -> None:
    audit_logger.record(db, action=f"load_test.{action}", actor=user, target_type=kind, target_id=str(target), details=details, request=request)


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    b = db.get(ClusterBuild, cluster_id)
    if b is None or b.preparing:
        raise HTTPException(status_code=404, detail="설치를 마친 구축 클러스터만 테스트할 수 있습니다")
    return db.get(Cluster, cluster_id)


def _admin_only(db: Session, cluster: Cluster) -> bool:
    # 막 구축한 클러스터는 운영레벨이 비어 있기 쉽다 — 정하기 전에는 운영으로 본다
    return not (cluster.operation_level or "").strip() or is_operation_level_guarded(db, cluster.operation_level)


def _may_run(db: Session, cluster: Cluster, user: User) -> None:
    if user.role != "admin" and _admin_only(db, cluster):
        raise HTTPException(status_code=403, detail="운영 클러스터의 부하 테스트는 관리자만 할 수 있습니다")


def _run(db: Session, cluster_id: UUID, run_id: UUID) -> BenchRun:
    run = db.get(BenchRun, run_id)
    if run is None or run.cluster_id != cluster_id:
        raise HTTPException(status_code=404, detail="테스트를 찾을 수 없습니다")
    return run


def _params_out(kind: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    # 딕셔너리 키는 프론트의 키 변환이 바꾼다 — 목록으로 보낸다
    return [{"key": k, "label": CAT.PARAM_LABELS[kind][k], "value": str(params[k])} for k in CAT.PARAM_LABELS[kind]]


def _run_out(run: BenchRun, detail: bool = True, analysis: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    end = run.finished_at
    bad = [r for r in run.results if r.get("verdict") == "fail"]
    out = {"id": str(run.id), "suite_id": str(run.suite_id) if run.suite_id else None, "seq": run.seq, "kind": run.kind, "title": CAT.KINDS[run.kind]["title"], "tool": CAT.KINDS[run.kind]["tool"], "level": run.level, "k8s_version": run.k8s_version,
           "status": run.status, "verdict": run.verdict, "error": run.error, "requested_by": run.requested_by, "created_at": run.created_at, "started_at": run.started_at,
           "finished_at": end, "seconds": round((end - run.started_at).total_seconds()) if end and run.started_at else None,
           "target": run.target.get("storage_class") or ", ".join(run.target.get("nodes") or []) or f"파드 {run.params.get('pods')}개", "headline": (bad or [r for r in run.results if r.get("verdict")] or run.results or [None])[0]}
    if detail:
        out |= {"cluster_id": str(run.cluster_id), "params": _params_out(run.kind, run.params), "previous_k8s_version": run.previous_k8s_version, "results": run.results, "analysis": analysis, "leftovers": run.leftovers,
                "steps": [{"no": s["no"], "title": s["title"], "command": PLAN.shown(s), "status": s["status"], "seconds": s["seconds"], "error": s["error"]} for s in run.steps]}
    return out


# ── 합격 기준 ────────────────────────────────────────────────────────────────

class CriterionInput(BaseModel):
    kind: Kind
    metric: str = Field(max_length=64)
    label: str = Field(min_length=1, max_length=100)
    op: str = Field(max_length=2)
    value: Optional[float] = Field(default=None, allow_inf_nan=False)
    unit: str = Field(default="", max_length=20)
    step: Optional[str] = Field(default=None, max_length=32)
    extract: Optional[str] = Field(default=None, max_length=300)
    k8s_min: Optional[str] = Field(default=None, pattern=r"^1\.\d{1,3}$")
    k8s_max: Optional[str] = Field(default=None, pattern=r"^1\.\d{1,3}$")
    enabled: bool = True
    source: str = Field(default="", max_length=60)
    source_url: str = Field(default="", max_length=300, pattern=r"^(https?://\S+)?$")
    note: str = Field(default="", max_length=500)


@router.get("/criteria")
def list_criteria(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    CR.seed(db)
    order = {k: i for i, k in enumerate(CAT.KINDS)}
    rows = sorted(db.query(BenchCriterion).order_by(BenchCriterion.created_at, BenchCriterion.label), key=lambda c: order.get(c.kind, 99))
    steps = {"storage": [{"key": k, "label": label} for k, _rw, _bs, label in CAT.FIO_PATTERNS]}
    return {"items": [CR.out(c) for c in rows],
            "kinds": [{"kind": k, "title": v["title"], "tool": v["tool"], "text_output": k in CAT.TEXT_OUTPUT, "steps": steps.get(k, []),
                       "metrics": [{"metric": m, "label": label, "unit": unit} for m, (label, unit) in CAT.METRICS[k].items()]} for k, v in CAT.KINDS.items()]}


def _checked(body: CriterionInput) -> dict[str, Any]:
    try:
        return CR.check(body.model_dump())
    except LoadTestError as e:
        raise _http(e) from e


@router.post("/criteria", status_code=201)
def add_criterion(body: CriterionInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    c = BenchCriterion(**_checked(body))
    db.add(c)
    db.commit()
    _audit(db, request, user, "criterion.add", c.id, {"label": c.label, "op": c.op, "value": c.value}, "bench_criterion")
    return CR.out(c)


@router.post("/criteria/restore")
def restore_criteria(request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, int]:
    """지운 기본 항목을 되살린다. 고친 항목은 그대로 둔다."""
    n = CR.seed(db, restore=True)
    _audit(db, request, user, "criterion.restore", "templates", {"added": n}, "bench_criterion")
    return {"added": n}


def _criterion(db: Session, criterion_id: UUID) -> BenchCriterion:
    c = db.get(BenchCriterion, criterion_id)
    if c is None:
        raise HTTPException(status_code=404, detail="항목을 찾을 수 없습니다")
    return c


@router.put("/criteria/{criterion_id}")
def update_criterion(criterion_id: UUID, body: CriterionInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    c = _criterion(db, criterion_id)
    before = {"op": c.op, "value": c.value, "enabled": c.enabled}
    for k, v in _checked(body).items():
        setattr(c, k, v)
    db.commit()
    _audit(db, request, user, "criterion.update", c.id, {"label": c.label, "before": before, "op": c.op, "value": c.value, "enabled": c.enabled}, "bench_criterion")
    return CR.out(c)


@router.delete("/criteria/{criterion_id}", status_code=204, response_model=None)
def delete_criterion(criterion_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> None:
    c = _criterion(db, criterion_id)
    label = c.label
    db.delete(c)
    db.commit()
    _audit(db, request, user, "criterion.delete", criterion_id, {"label": label}, "bench_criterion")


# ── 설정 ─────────────────────────────────────────────────────────────────────

class LevelValue(BaseModel):
    kind: str = Field(max_length=16)
    level: str = Field(max_length=8)
    key: str = Field(max_length=30)
    value: str = Field(max_length=20)


class ToolVersion(BaseModel):
    k8s_min: str = Field(max_length=8)
    etcd: str = Field(max_length=16)
    pause: str = Field(max_length=16)


class SettingsInput(BaseModel):
    namespace: str = Field(max_length=63)
    image_pull_secret: str = Field(default="", max_length=253)
    step_timeout_min: int = Field(ge=1, le=120)
    start_timeout_min: int = Field(ge=1, le=60)
    fio_image: str = Field(max_length=300)
    iperf_image: str = Field(max_length=300)
    etcd_image: str = Field(max_length=300)
    kubestr_image: str = Field(max_length=300)
    burner_image: str = Field(max_length=300)
    load_pod_image: str = Field(max_length=300)
    load_max_percent: int = Field(ge=1, le=100)
    tool_versions: list[ToolVersion] = Field(max_length=30)
    etcd_disk_dir: str = Field(max_length=300)
    etcd_layout: str = Field(max_length=16)
    etcd_endpoint: str = Field(max_length=300, pattern=r"^https?://[^\s,]+$")
    kubeadm_cert_dir: str = Field(max_length=300)
    kubeadm_cacert: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    kubeadm_cert: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    kubeadm_key: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    kubespray_cert_dir: str = Field(max_length=300)
    kubespray_cacert: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    kubespray_cert: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    kubespray_key: str = Field(max_length=200, pattern=r"^[A-Za-z0-9._{}-]+$")
    levels: list[LevelValue] = Field(max_length=100)


def _settings_out(cfg: dict[str, Any]) -> dict[str, Any]:
    levels = [{"kind": kind, "title": CAT.KINDS[kind]["title"], "level": level, **p} for kind, by in cfg["levels"].items() for level, params in by.items() for p in _params_out(kind, params)]
    return {**{k: v for k, v in cfg.items() if k != "levels"}, "levels": levels}


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _settings_out(ST.get_settings(db))


@router.put("/settings")
def put_settings(body: SettingsInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict[str, Any]:
    data = body.model_dump()
    levels = data.pop("levels")
    try:
        cfg = ST.set_settings(db, data, levels)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(e)) from e
    _audit(db, request, user, "settings", ST.SETTINGS_KEY, {k: v for k, v in data.items() if k == "namespace" or k.endswith("_image")}, "app_setting")
    return _settings_out(cfg)


# ── 전체 현황 ────────────────────────────────────────────────────────────────

@router.get("/overview")
def all_clusters(db: Session = Depends(get_db), user: User = Depends(get_current_user), scope: ClusterScope = Depends(get_cluster_scope)) -> dict[str, Any]:
    """설치를 마친 구축 클러스터마다 테스트 종류별 마지막 결과."""
    rows = [c for c in db.query(Cluster).join(ClusterBuild, ClusterBuild.cluster_id == Cluster.id).filter(ClusterBuild.preparing.is_(False))
            .order_by(Cluster.seq, Cluster.name) if scope.visible(c.id)]
    last: dict[Any, dict[str, BenchRun]] = {}
    for run in db.query(BenchRun).filter(BenchRun.cluster_id.in_([c.id for c in rows])).distinct(BenchRun.cluster_id, BenchRun.kind) \
            .order_by(BenchRun.cluster_id, BenchRun.kind, BenchRun.seq.desc()):
        last.setdefault(run.cluster_id, {})[run.kind] = run
    built = dict(db.query(ClusterBuildRun.cluster_id, func.max(ClusterBuildRun.finished_at)).filter(ClusterBuildRun.kind == "install", ClusterBuildRun.status == "done")
                 .group_by(ClusterBuildRun.cluster_id))
    items = []
    for c in rows:
        admin_only, mine = _admin_only(db, c), last.get(c.id, {})
        items.append({"cluster_id": str(c.id), "name": c.name, "operation_level": c.operation_level or "", "can_run": user.role == "admin" or not admin_only, "built_at": built.get(c.id),
                      "tests": [{"kind": k, "last": _run_out(mine[k], False) if k in mine else None} for k in CAT.KINDS]})
    return {"kinds": [{"kind": k, "title": v["title"], "what": v["what"]} for k, v in CAT.KINDS.items()], "items": items}


# ── 테스트 ─────────────────────────────────────────────────────────────────────

@router.get("/clusters/{cluster_id}")
def overview(cluster_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    last = {r.kind: r for r in db.query(BenchRun).filter(BenchRun.cluster_id == cluster_id).distinct(BenchRun.kind).order_by(BenchRun.kind, BenchRun.seq.desc())}
    live = R.live_run(db, cluster_id)
    suite = db.query(BenchRun.suite_id).filter(BenchRun.cluster_id == cluster_id, BenchRun.suite_id.isnot(None)).order_by(BenchRun.seq.desc()).first()
    runs = db.query(BenchRun).filter(BenchRun.suite_id == suite[0]).all() if suite else []
    admin_only = _admin_only(db, cluster)
    return {"name": cluster.name, "operation_level": cluster.operation_level or "", "admin_only": admin_only, "can_run": user.role == "admin" or not admin_only, "live_run_id": str(live.id) if live else None, 
            "last_suite": {"id": str(suite[0]), "created_at": min(r.created_at for r in runs), "total": len(runs), "live": any(r.status in R.LIVE for r in runs),
                           "done": sum(r.finished_at is not None for r in runs), "bad": sum(r.status == "failed" or r.verdict == "fail" for r in runs)} if suite else None,
            "kinds": [{"kind": k, "title": v["title"], "tool": v["tool"], "target": v["target"], "last": _run_out(last[k], False) if k in last else None}
                      for k, v in CAT.KINDS.items()]}


@router.get("/clusters/{cluster_id}/options")
def options(cluster_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    """실행 창에서 고를 노드와 StorageClass — 클러스터에서 바로 읽는다."""
    cluster = _cluster(db, cluster_id)
    try:
        client = get_api_client(cluster)
        return {"nodes": K.nodes(client), "storage_classes": K.storage_classes(client)}
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"클러스터를 읽을 수 없음 — {K.reason(e)}") from e


class ParamInput(BaseModel):
    key: str = Field(max_length=30)
    value: str = Field(max_length=20)


class PlanInput(BaseModel):
    kind: Kind
    level: Literal["light", "standard", "heavy"]
    storage_class: Optional[str] = Field(default=None, max_length=253, pattern=_NAME)
    nodes: list[Annotated[str, Field(max_length=253, pattern=_NAME)]] = Field(default_factory=list, max_length=50)
    params: list[ParamInput] = Field(default_factory=list, max_length=10)

    def target(self) -> dict[str, Any]:
        if self.kind == "cluster_load":
            return {}
        return {"storage_class": self.storage_class} if CAT.KINDS[self.kind]["target"] == "storage_class" else {"nodes": list(dict.fromkeys(self.nodes))}

    def patch(self) -> dict[str, Any]:
        return {p.key: p.value for p in self.params}


class RunInput(PlanInput):
    confirm: str = Field(max_length=100)


@router.post("/clusters/{cluster_id}/preview")
def preview(cluster_id: UUID, body: PlanInput, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """실행하지 않고 단계·명령·예상 시간만 만든다."""
    cluster = _cluster(db, cluster_id)
    try:
        params, steps = R.prepare(db, cluster, body.kind, body.level, body.target(), body.patch(), R.k8s_version(cluster))
    except LoadTestError as e:
        raise _http(e) from e
    return {"steps": [{"title": s["title"], "command": PLAN.shown(s)} for s in steps], "seconds": PLAN.estimate_seconds(body.kind, params, len(steps)),
            "impact": PLAN.impact(body.kind, params, body.target())}


def _enqueue(db: Session, runs: list[BenchRun]) -> None:
    from app.celery_app import run_load_test

    try:
        run_load_test.delay(str(runs[0].id))
    except Exception as e:  # noqa: BLE001
        for run in runs:
            R.finish(db, run, "failed", f"작업 대기열에 넣을 수 없음 — {str(e)[:200]}", [], [])


def _ready_to_start(db: Session, cluster_id: UUID, user: User, confirm: str) -> Cluster:
    cluster = _cluster(db, cluster_id)
    _may_run(db, cluster, user)
    if confirm != cluster.name:
        raise HTTPException(status_code=422, detail=f"{cluster.name} 을(를) 그대로 입력하세요")
    return cluster


@router.post("/clusters/{cluster_id}/runs", status_code=202)
def start(cluster_id: UUID, body: RunInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    cluster = _ready_to_start(db, cluster_id, user, body.confirm)
    try:
        [run] = R.create(db, cluster, [(body.kind, body.target(), body.patch())], body.level, user.username)
    except LoadTestError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.start", cluster_id, {"seq": run.seq, "kind": run.kind, "level": run.level, "target": run.target, "params": run.params})
    _enqueue(db, [run])
    return _run_out(run)


# ── 한 번에 테스트 ─────────────────────────────────────────────────────────────

class SuitePlanInput(BaseModel):
    level: Literal["light", "standard", "heavy"] = "light"
    storage_class: Optional[str] = Field(default=None, max_length=253, pattern=_NAME)


class SuiteInput(SuitePlanInput):
    kinds: list[Kind] = Field(min_length=1, max_length=len(CAT.KINDS))
    confirm: str = Field(max_length=100)


def _suite(db: Session, cluster_id: UUID, suite_id: UUID) -> list[BenchRun]:
    runs = db.query(BenchRun).filter(BenchRun.suite_id == suite_id, BenchRun.cluster_id == cluster_id).order_by(BenchRun.seq).all()
    if not runs:
        raise HTTPException(status_code=404, detail="묶음을 찾을 수 없습니다")
    return runs


def _suite_out(db: Session, runs: list[BenchRun]) -> dict[str, Any]:
    live = next((r for r in runs if r.status in R.ACTIVE), None) or next((r for r in runs if r.status in R.LIVE), None)
    return {"id": str(runs[0].suite_id), "requested_by": runs[0].requested_by, "created_at": runs[0].created_at, "live_run_id": str(live.id) if live else None,
            "runs": [_run_out(r, False) for r in runs], "analysis": AI.out(db.get(BenchAnalysis, runs[0].suite_id))}


@router.post("/clusters/{cluster_id}/suites/preview")
def preview_suite(cluster_id: UUID, body: SuitePlanInput, db: Session = Depends(get_db), _: User = Depends(require_operator)) -> dict[str, Any]:
    cluster = _cluster(db, cluster_id)
    try:
        k8s = R.k8s_version(cluster)
        items = R.suite_plan(db, cluster, body.level, body.storage_class, k8s)
    except LoadTestError as e:
        raise _http(e) from e
    return {"k8s_version": k8s, "items": [{**i, "target": i["target"].get("storage_class") or ", ".join(i["target"].get("nodes") or []) or "클러스터 전체"} for i in items]}


@router.post("/clusters/{cluster_id}/suites", status_code=202)
def start_suite(cluster_id: UUID, body: SuiteInput, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    """고른 테스트를 하나씩 차례로 돌린다. 하나가 실패해도 다음으로 간다."""
    cluster = _ready_to_start(db, cluster_id, user, body.confirm)
    try:
        plan = [i for i in R.suite_plan(db, cluster, body.level, body.storage_class, R.k8s_version(cluster)) if i["kind"] in body.kinds]
        if bad := next((i for i in plan if i["error"]), None):
            raise LoadTestError(422, f"{bad['title']}: {bad['error']}")
        runs = R.create(db, cluster, [(i["kind"], i["target"], {}) for i in plan], body.level, user.username, suite=True)
    except LoadTestError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "suite.start", cluster_id, {"seq": [r.seq for r in runs], "kinds": [r.kind for r in runs], "level": body.level})
    _enqueue(db, runs)
    return _suite_out(db, runs)


@router.get("/clusters/{cluster_id}/suites/{suite_id}")
def get_suite(cluster_id: UUID, suite_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _suite_out(db, _suite(db, cluster_id, suite_id))


# ── AI 분석 · 내보내기 — ``subject`` 는 runs(테스트 1번) 또는 suites(묶음) ───────

Subject = Literal["runs", "suites"]


def _subject(db: Session, cluster_id: UUID, subject: Subject, subject_id: UUID) -> list[BenchRun]:
    return [_run(db, cluster_id, subject_id)] if subject == "runs" else _suite(db, cluster_id, subject_id)


@router.post("/clusters/{cluster_id}/{subject}/{subject_id}/analysis", status_code=202)
def analyze(cluster_id: UUID, subject: Subject, subject_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    from app.celery_app import run_load_test_analysis

    _subject(db, cluster_id, subject, subject_id)
    try:
        a = AI.request(db, subject_id, user.username)
    except LoadTestError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "analysis", cluster_id, {"subject": subject, "id": str(subject_id)})
    try:
        run_load_test_analysis.delay(str(subject_id))
    except Exception as e:  # noqa: BLE001
        a.status, a.error = "error", f"작업 대기열에 넣을 수 없음 — {str(e)[:200]}"
        db.commit()
    return AI.out(a)


@router.get("/clusters/{cluster_id}/{subject}/{subject_id}/export")
def export(cluster_id: UUID, subject: Subject, subject_id: UUID, format: Literal["html", "csv"] = "html", db: Session = Depends(get_db),
           _: User = Depends(get_current_user)) -> Response:
    runs = _subject(db, cluster_id, subject, subject_id)
    if any(r.finished_at is None for r in runs):
        raise HTTPException(status_code=409, detail="테스트가 끝난 뒤에 내보낼 수 있습니다")
    if format == "csv":
        return Response(REPORT.to_csv(runs), media_type="text/csv; charset=utf-8")
    return Response(REPORT.to_html(db, runs, AI.out(db.get(BenchAnalysis, subject_id))), media_type="text/html; charset=utf-8")


@router.get("/clusters/{cluster_id}/runs")
def list_runs(cluster_id: UUID, limit: int = Query(default=50, ge=1, le=200), offset: int = Query(default=0, ge=0), db: Session = Depends(get_db),
              _: User = Depends(get_current_user)) -> dict[str, Any]:
    q = db.query(BenchRun).filter(BenchRun.cluster_id == cluster_id)
    return {"total": q.count(), "items": [_run_out(r, False) for r in q.order_by(BenchRun.seq.desc()).offset(offset).limit(limit)]}


@router.get("/clusters/{cluster_id}/runs/{run_id}")
def get_run(cluster_id: UUID, run_id: UUID, db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return _run_out(_run(db, cluster_id, run_id), analysis=AI.out(db.get(BenchAnalysis, run_id)))


@router.get("/clusters/{cluster_id}/runs/{run_id}/log")
def get_log(cluster_id: UUID, run_id: UUID, step: int = Query(ge=1, le=1000), db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, str]:
    return {"text": R.read_log(db, _run(db, cluster_id, run_id), step)}


@router.post("/clusters/{cluster_id}/runs/{run_id}/stop")
def stop(cluster_id: UUID, run_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(require_operator)) -> dict[str, Any]:
    _may_run(db, db.get(Cluster, cluster_id), user)
    run = _run(db, cluster_id, run_id)
    try:
        R.stop(db, run)
    except LoadTestError as e:
        db.rollback()
        raise _http(e) from e
    _audit(db, request, user, "run.stop", cluster_id, {"seq": run.seq})
    return _run_out(run)
