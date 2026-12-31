"""실행 클러스터에서 잠깐 도는 확인 Job — 준비 확인과 설치할 노드의 SSH 포트 확인.

PEP 에서 되는 접속이 실행 클러스터에서도 된다는 보장이 없어, 설치 때와 같은 곳에서 보고기를 띄워 본다.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models.cluster_build import ClusterBuildProbe
from app.services.cluster_build import BuildError, job
from app.services.cluster_build import settings as ST

_log = logging.getLogger(__name__)
# 준비 확인은 Kubespray 이미지(1GB 안팎)를 처음 받는 시간까지 기다린다
DEADLINE = {"prepare": 900, "ssh": 180}
STEPS = ("권한", "이미지 받기", "PEP 로 보고")


def start(db: Session, cfg: dict[str, Any], runner: dict[str, Any], kind: str, targets: list[str], actor: str, base_url: str) -> ClusterBuildProbe:
    db.query(ClusterBuildProbe).filter(ClusterBuildProbe.created_at < datetime.utcnow() - timedelta(days=1)).delete(synchronize_session=False)
    token = secrets.token_urlsafe(32)
    p = ClusterBuildProbe(kind=kind, runner=runner, requested_by=actor, token_hash=hashlib.sha256(token.encode()).hexdigest())
    db.add(p)
    db.flush()
    client = job.api_client(db, runner)
    if why := job.denied(client, runner["namespace"]):
        if not runner["cluster_id"] and "권한" in why:
            why += " — 「PEP 가 있는 클러스터」는 kubeconfig 가 아니라 PEP 의 ServiceAccount 로 접속합니다"
        _done(db, p, why)
        return p
    live = ST.effective(cfg, runner)
    image = live["image"].replace("{version}", cfg["versions"][0]["kubespray"]) if kind == "prepare" else live["reporter_image"]
    plan = {"report_url": f"{(runner['report_url'] or base_url).rstrip('/')}/api/v1/cluster-build-report/probe/{p.id}", "token_file": "/in/plan/token",
            "ca_cert": cfg["ca_cert"] or None, "targets": targets}
    p.step = STEPS[1]
    # Job 이 뜨자마자 보고할 수 있어 먼저 저장한다
    db.commit()
    try:
        job.start(client, *job.probe_manifests(live, name=_name(p), image=image, plan=plan, token=token, deadline=DEADLINE[kind]))
    except BuildError as e:
        _done(db, p, e.message)
    return p


def _name(p: ClusterBuildProbe) -> str:
    return f"probe-{str(p.id)[:8]}"


def _done(db: Session, p: ClusterBuildProbe, error: str | None) -> None:
    p.status, p.error, p.token_hash = "failed" if error else "done", error, None
    if p.kind == "prepare":
        ST.set_ready(db, p.runner, {"ok": not error, "at": datetime.utcnow().isoformat() + "Z", "error": error})
    db.commit()


def report(db: Session, probe_id: Any, token: str, results: list[dict[str, Any]]) -> None:
    p = db.get(ClusterBuildProbe, probe_id, with_for_update=True)
    if p is None or not p.token_hash or not hmac.compare_digest(p.token_hash, hashlib.sha256(token.encode()).hexdigest()):
        raise BuildError(401, "보고 토큰이 맞지 않습니다")
    p.results, p.step = results, STEPS[2]
    _done(db, p, None)


def refresh(db: Session, p: ClusterBuildProbe) -> ClusterBuildProbe:
    """보고가 오지 않은 확인은 Job 상태를 읽어 사유를 정한다."""
    if p.status != "running":
        return p
    try:
        state, why = job.state(job.api_client(db, p.runner), p.runner["namespace"], _name(p))
    except Exception as e:  # noqa: BLE001
        state, why = "unknown", f"실행 클러스터를 읽을 수 없음 — {str(e)[:200]}"
    db.refresh(p, with_for_update=True)
    late = p.created_at < datetime.utcnow() - timedelta(seconds=DEADLINE[p.kind] + 30)
    if p.status == "running":
        p.step = STEPS[2] if state in ("running", "succeeded") else STEPS[1]
        if state in ("failed", "gone") or late or "ImagePullBackOff" in why or "InvalidImageName" in why:
            _done(db, p, why or "제한 시간 안에 끝나지 않음")
            return p
    db.commit()
    return p


def sweep(db: Session) -> None:
    """화면을 닫아 아무도 묻지 않는 확인을 끝낸다."""
    for p in db.query(ClusterBuildProbe).filter(ClusterBuildProbe.status == "running").all():
        refresh(db, p)


def out(p: ClusterBuildProbe) -> dict[str, Any]:
    return {"id": str(p.id), "kind": p.kind, "status": p.status, "step": p.step, "steps": list(STEPS), "error": p.error, "results": p.results}
