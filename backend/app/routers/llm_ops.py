"""K8S LLM OPS — AI 진단(이슈·조치 가이드)·운영 점검 리포트·설정.

- 분석 전용: 이 라우터의 어떤 경로도 클러스터를 바꾸지 않는다(가이드의 변경 단계는 화면에서 콘솔 이동만).
- 조회는 사용자의 클러스터 가시 범위로 거른다(``get_cluster_scope``). 분석 실행은 그 클러스터 operate 권한,
  전체 리포트 생성·설정 저장은 관리자.
- 실행 로그의 ``cmd`` 줄은 관리자에게만 보인다.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import get_cluster_scope, get_current_user, require_admin, require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.llm_ops import LlmOpsFinding, LlmOpsReport, LlmOpsRun
from app.models.user import User
from app.services import audit_logger, command_trace
from app.services.cluster_access import require_cluster_access
from app.services.llm_ops import settings as S
from app.services.llm_ops.analyzer import execute_analysis
from app.services.llm_ops.collector import SOURCES
from app.services.llm_ops.report import execute_report
from app.services.llm_ops.runlog import create_run, run_out
from app.services.sse import Emit, stream_async_job

router = APIRouter(prefix="/llm-ops", tags=["LLM OPS"])

STALE_RUN = timedelta(minutes=30)
FINDING_STATES = ("open", "acked", "resolved", "dismissed")


def _iso(v: Optional[datetime]) -> Optional[str]:
    return v.isoformat() + "Z" if v else None


def finding_out(f: LlmOpsFinding, cluster_name: Optional[str] = None) -> dict[str, Any]:
    return {"id": str(f.id), "cluster_id": str(f.cluster_id), "cluster_name": cluster_name,
            "fingerprint": f.fingerprint, "severity": f.severity, "title": f.title, "summary": f.summary,
            "root_cause": f.root_cause, "evidence": f.evidence or [], "guide_steps": f.guide_steps or [],
            "citations": f.citations or [], "confidence": f.confidence, "degraded": f.degraded, "state": f.state,
            "occurrences": f.occurrences, "feedback": f.feedback, "first_seen": _iso(f.first_seen),
            "last_seen": _iso(f.last_seen), "resolved_at": _iso(f.resolved_at),
            "last_run_id": str(f.last_run_id) if f.last_run_id else None, "state_by": f.state_by}


def report_out(r: LlmOpsReport, *, body: bool = True) -> dict[str, Any]:
    out = {"id": str(r.id), "scope_key": r.scope_key, "cluster_id": str(r.cluster_id) if r.cluster_id else None,
           "report_date": r.report_date.isoformat(), "overall_status": r.overall_status, "degraded": r.degraded,
           "trigger": r.trigger, "run_id": str(r.run_id) if r.run_id else None, "created_at": _iso(r.created_at),
           "updated_at": _iso(r.updated_at),
           "issues": (r.stats or {}).get("issues", {})}
    if body:
        out.update({"stats": r.stats or {}, "narrative": r.narrative or {}, "markdown": r.markdown})
    return out


def _cluster(db: Session, cluster_id: UUID) -> Cluster:
    c = db.get(Cluster, cluster_id)
    if c is None:
        raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
    return c


def _close_stale(db: Session, q) -> Optional[LlmOpsRun]:
    running = q.filter(LlmOpsRun.status == "running").first()
    if running is None:
        return None
    if running.started_at and datetime.utcnow() - running.started_at > STALE_RUN:
        running.status = "failed"
        running.error = "응답 없이 30분이 지나 실패로 정리했습니다."
        db.commit()
        return None
    return running


# ── 개요 (Manager AI 운영 탭) ────────────────────────────────────────────────

@router.get("/overview")
def overview(db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    clusters = [c for c in db.query(Cluster).order_by(Cluster.name).all() if scope.visible(c.id)]
    ids = [c.id for c in clusters]
    findings = (db.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id.in_(ids),
                                               LlmOpsFinding.state.in_(("open", "acked"))).all()) if ids else []
    last_runs: dict[str, LlmOpsRun] = {}
    if ids:
        for r in (db.query(LlmOpsRun).filter(LlmOpsRun.kind == "analysis", LlmOpsRun.cluster_id.in_(ids))
                  .order_by(LlmOpsRun.started_at.desc()).limit(500).all()):
            last_runs.setdefault(str(r.cluster_id), r)
    rows = []
    for c in clusters:
        mine = [f for f in findings if f.cluster_id == c.id]
        mine.sort(key=lambda f: (0 if f.severity == "critical" else 1, -(f.occurrences or 0)))
        lr = last_runs.get(str(c.id))
        rows.append({
            "cluster_id": str(c.id), "cluster_name": c.name, "status": getattr(c.status, "value", c.status),
            "open": len(mine), "critical": sum(1 for f in mine if f.severity == "critical"),
            "warning": sum(1 for f in mine if f.severity == "warning"),
            "top_titles": [f.title for f in mine[:3]],
            "last_analysis": {"id": str(lr.id), "status": lr.status, "trigger": lr.trigger,
                              "started_at": _iso(lr.started_at)} if lr else None,
        })
    latest = (db.query(LlmOpsReport).filter(LlmOpsReport.scope_key == "all")
              .order_by(LlmOpsReport.report_date.desc()).first())
    cfg = S.get_settings(db)
    return {"clusters": rows, "latest_report": report_out(latest, body=False) if latest else None,
            "settings": {"auto_analyze": cfg["auto_analyze"], "report_enabled": cfg["report_enabled"],
                         "report_cron": cfg["report_cron"], "report_timezone": cfg["report_timezone"]}}


# ── 이슈 ─────────────────────────────────────────────────────────────────────

@router.get("/findings")
def list_findings(cluster_id: Optional[UUID] = None, state: Optional[str] = Query(default="active"),
                  severity: Optional[str] = None, limit: int = Query(default=200, ge=1, le=1000),
                  db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    q = db.query(LlmOpsFinding)
    if cluster_id:
        if not scope.visible(cluster_id):
            raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
        q = q.filter(LlmOpsFinding.cluster_id == cluster_id)
    else:
        q = scope.apply(q, LlmOpsFinding.cluster_id)
    if state == "active":
        q = q.filter(LlmOpsFinding.state.in_(("open", "acked")))
    elif state and state != "all":
        q = q.filter(LlmOpsFinding.state == state)
    if severity:
        q = q.filter(LlmOpsFinding.severity == severity)
    rows = q.order_by(LlmOpsFinding.last_seen.desc()).limit(limit).all()
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    rank = {"critical": 0, "warning": 1, "info": 2}
    rows.sort(key=lambda f: (rank.get(f.severity, 3), -(f.last_seen.timestamp() if f.last_seen else 0)))
    return {"items": [finding_out(f, names.get(f.cluster_id)) for f in rows]}


class FindingPatch(BaseModel):
    state: Optional[Literal["open", "acked", "resolved", "dismissed"]] = None
    feedback: Optional[Literal["up", "down", "none"]] = None


@router.patch("/findings/{finding_id}")
def patch_finding(finding_id: UUID, body: FindingPatch, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_operator)) -> dict[str, Any]:
    f = db.get(LlmOpsFinding, finding_id)
    if f is None:
        raise HTTPException(status_code=404, detail="이슈를 찾을 수 없습니다.")
    require_cluster_access(db, user, f.cluster_id, "operate")
    before = f.state
    proposal_id = None
    if body.state and body.state != f.state:
        f.state = body.state
        f.state_by = user.username
        f.resolved_at = datetime.utcnow() if body.state == "resolved" else None
    if body.feedback:
        f.feedback = None if body.feedback == "none" else body.feedback
    db.commit()
    if body.state == "resolved" and before != "resolved" and S.get_settings(db)["wiki_feedback_on_resolve"]:
        try:
            from app.services.llm_wiki.compiler import feedback_proposal

            c = db.get(Cluster, f.cluster_id)
            prop = feedback_proposal(db, f, c.name if c else "-")
            proposal_id = str(prop.id) if prop else None
        except Exception:  # noqa: BLE001
            db.rollback()
    audit_logger.record(db, action="llm_ops.finding_update", actor=user, target_type="cluster",
                        target_id=str(f.cluster_id),
                        details={"finding_id": str(f.id), "title": f.title, "from": before, "to": f.state,
                                 "feedback": f.feedback, "wiki_proposal": proposal_id}, request=request)
    out = finding_out(f)
    out["wiki_proposal_id"] = proposal_id
    return out


# ── 분석 실행 ────────────────────────────────────────────────────────────────

class AnalyzeIn(BaseModel):
    window_hours: Optional[int] = Field(default=None, ge=1, le=168)
    min_severity: Optional[Literal["critical", "warning", "info"]] = None
    sources: Optional[list[Literal["matrix", "deep", "node", "inspector"]]] = None
    use_wiki: Optional[bool] = None


@router.get("/sources")
def list_sources(_: User = Depends(get_current_user)) -> dict[str, Any]:
    from app.services.llm_ops.collector import SOURCE_LABELS

    return {"items": [{"key": k, "label": SOURCE_LABELS[k]} for k in SOURCES]}


@router.post("/analyze/{cluster_id}/stream")
async def analyze_stream(cluster_id: UUID, body: AnalyzeIn, request: Request, db: Session = Depends(get_db),
                         user: User = Depends(require_operator)):
    """AI 진단 — 단계·로그를 SSE 로 흘리고 마지막 ``result`` 에 실행 기록과 이슈 목록."""
    c = _cluster(db, cluster_id)
    require_cluster_access(db, user, c.id, "operate")
    busy = _close_stale(db, db.query(LlmOpsRun).filter(LlmOpsRun.kind == "analysis", LlmOpsRun.cluster_id == c.id))
    if busy is not None:
        raise HTTPException(status_code=409, detail="이 클러스터는 이미 분석 중입니다.")
    opts = body.model_dump(exclude_none=True)
    run = create_run(db, "analysis", cluster_id=c.id, trigger="manual", requested_by=user.username, options=opts)
    audit_logger.record(db, action="llm_ops.analyze", actor=user, target_type="cluster", target_id=str(c.id),
                        details={"run_id": str(run.id), **opts}, request=request)
    run_id, cid, is_admin = run.id, c.id, command_trace.is_admin_user(user)

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await execute_analysis(sdb, cid, run_id, emit, opts=opts)
        rows = (sdb.query(LlmOpsFinding).filter(LlmOpsFinding.cluster_id == cid,
                                                LlmOpsFinding.state.in_(("open", "acked")))
                .order_by(LlmOpsFinding.last_seen.desc()).all())
        return {"run": run_out(r, is_admin=is_admin), "findings": [finding_out(f) for f in rows]}

    return stream_async_job(job, name="llm-ops-analyze")


@router.get("/runs")
def list_runs(cluster_id: Optional[UUID] = None, kind: Optional[str] = None,
              limit: int = Query(default=20, ge=1, le=200), db: Session = Depends(get_db),
              user: User = Depends(get_current_user), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    q = db.query(LlmOpsRun).filter(LlmOpsRun.kind.in_((kind,) if kind else ("analysis", "report")))
    if cluster_id:
        if not scope.visible(cluster_id):
            raise HTTPException(status_code=404, detail="클러스터를 찾을 수 없습니다.")
        q = q.filter(LlmOpsRun.cluster_id == cluster_id)
    else:
        q = scope.apply(q, LlmOpsRun.cluster_id, nullable=True)
    rows = q.order_by(LlmOpsRun.started_at.desc()).limit(limit).all()
    is_admin = command_trace.is_admin_user(user)
    return {"items": [run_out(r, is_admin=is_admin, detail=False) for r in rows]}


@router.get("/runs/{run_id}")
def get_run(run_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user),
            scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    r = db.get(LlmOpsRun, run_id)
    if r is None or r.kind not in ("analysis", "report") or not scope.visible(r.cluster_id):
        raise HTTPException(status_code=404, detail="실행 기록을 찾을 수 없습니다.")
    return run_out(r, is_admin=command_trace.is_admin_user(user))


# ── 리포트 ───────────────────────────────────────────────────────────────────

def _visible_report(r: Optional[LlmOpsReport], scope) -> LlmOpsReport:
    if r is None or (r.cluster_id is None and not scope.unrestricted) or not scope.visible(r.cluster_id):
        raise HTTPException(status_code=404, detail="리포트를 찾을 수 없습니다.")
    return r


@router.get("/reports")
def list_reports(cluster_id: Optional[UUID] = None, scope_key: Optional[str] = None,
                 date_from: Optional[date] = None, date_to: Optional[date] = None,
                 limit: int = Query(default=60, ge=1, le=400), db: Session = Depends(get_db),
                 scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    q = db.query(LlmOpsReport)
    if cluster_id:
        q = q.filter(LlmOpsReport.cluster_id == cluster_id)
    elif scope_key:
        q = q.filter(LlmOpsReport.scope_key == scope_key)
    if date_from:
        q = q.filter(LlmOpsReport.report_date >= date_from)
    if date_to:
        q = q.filter(LlmOpsReport.report_date <= date_to)
    rows = q.order_by(LlmOpsReport.report_date.desc(), LlmOpsReport.scope_key).limit(limit).all()
    # 전체 리포트는 다른 사람 클러스터 집계를 담으므로 가려진 클러스터가 있는 사용자에게는 보이지 않는다.
    rows = [r for r in rows if scope.visible(r.cluster_id) and (r.cluster_id is not None or scope.unrestricted)]
    return {"items": [report_out(r, body=False) for r in rows]}


@router.get("/reports/{report_id}")
def get_report(report_id: UUID, db: Session = Depends(get_db), scope=Depends(get_cluster_scope)) -> dict[str, Any]:
    return report_out(_visible_report(db.get(LlmOpsReport, report_id), scope))


@router.get("/reports/{report_id}/markdown", response_class=PlainTextResponse)
def get_report_markdown(report_id: UUID, db: Session = Depends(get_db), scope=Depends(get_cluster_scope)):
    r = _visible_report(db.get(LlmOpsReport, report_id), scope)
    name = f"ops-report-{r.report_date.isoformat()}-{r.scope_key[:8]}.md"
    return PlainTextResponse(r.markdown or "", media_type="text/markdown; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


class GenerateIn(BaseModel):
    cluster_id: Optional[UUID] = None          # 없으면 전체(관리자)
    report_date: Optional[date] = None
    analyze_first: Optional[bool] = None


@router.post("/reports/generate/stream")
async def generate_stream(body: GenerateIn, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(require_operator)):
    """리포트 생성 — 클러스터 하나면 그 클러스터 operate 권한, 전체면 관리자."""
    if body.cluster_id:
        _cluster(db, body.cluster_id)
        require_cluster_access(db, user, body.cluster_id, "operate")
    elif not command_trace.is_admin_user(user):
        raise HTTPException(status_code=403, detail="전체 리포트 생성은 관리자만 할 수 있습니다.")
    busy = _close_stale(db, db.query(LlmOpsRun).filter(LlmOpsRun.kind == "report"))
    if busy is not None:
        raise HTTPException(status_code=409, detail="리포트를 이미 만들고 있습니다.")
    opts = {k: (str(v) if v is not None else None) for k, v in body.model_dump().items()}
    run = create_run(db, "report", cluster_id=body.cluster_id, trigger="manual", requested_by=user.username,
                     options=opts)
    audit_logger.record(db, action="llm_ops.report_generate", actor=user, target_type="cluster",
                        target_id=str(body.cluster_id) if body.cluster_id else "all",
                        details={"run_id": str(run.id), **opts}, request=request)
    run_id, is_admin = run.id, command_trace.is_admin_user(user)
    ids = [body.cluster_id] if body.cluster_id else None

    async def job(sdb: Session, emit: Emit) -> dict[str, Any]:
        r = await execute_report(sdb, run_id, emit, day=body.report_date, cluster_ids=ids,
                                 analyze_first=body.analyze_first)
        return {"run": run_out(r, is_admin=is_admin)}

    return stream_async_job(job, name="llm-ops-report")


# ── 설정 ─────────────────────────────────────────────────────────────────────

@router.get("/settings")
def read_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)) -> dict[str, Any]:
    return {"settings": S.get_settings(db), "defaults": S.DEFAULTS, "state": S.get_state(db)}


@router.put("/settings")
def update_settings(body: dict[str, Any], request: Request, db: Session = Depends(get_db),
                    user: User = Depends(require_admin)) -> dict[str, Any]:
    errors = S.validate_patch(body)
    if errors:
        raise HTTPException(status_code=422, detail=" ".join(errors))
    value = S.set_settings(db, body)
    audit_logger.record(db, action="llm_ops.settings_update", actor=user, target_type="app_setting",
                        target_id=S.SETTINGS_KEY, details={"keys": sorted(k for k in body if k in S.DEFAULTS)},
                        request=request)
    return {"settings": value, "defaults": S.DEFAULTS, "state": S.get_state(db)}
