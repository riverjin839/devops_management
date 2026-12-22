"""클러스터 종합 상태(``Cluster.status``) 단일 기록 — K8S 인스펙터 정기 실행 결과가 원천이다.

상태 반영을 켠 그룹의 최신 결과 중 가장 나쁜 값(실패 → critical, 경고 → warning)을 쓴다. K8S API 항목이 전부
수집 실패면 클러스터에 붙지 못한 것이라 ``pending``(미연결)이다. 결과가 아직 없으면 지금 상태를 그대로 둔다.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import Cluster, StatusEnum
from app.services.inspector import health


def recompute(db: Session, cluster_id: Any) -> dict[str, Any]:
    """최신 결과로 ``Cluster.status`` 를 기록하고 원인 목록을 돌려준다.

    ``{"cluster_id", "status", "contributors": [{source_ref, name, status, message, checked_at}]}``.
    """
    # FOR NO KEY UPDATE(key_share=True) — 호출자가 같은 트랜잭션에서 clusters 를 FK 로 참조하는 행을 넣어 KEY SHARE 를
    # 쥐고 있을 수 있다. 일반 FOR UPDATE 는 그것과 충돌해 동시 실행 워커끼리 데드락이 난다.
    cluster = db.query(Cluster).filter(Cluster.id == cluster_id).with_for_update(key_share=True).first()
    if cluster is None:
        return {"cluster_id": str(cluster_id), "status": None, "contributors": []}
    done = [(it, r) for it, r in health.monitored(db, cluster_id) if r is not None]
    api = [r.status for it, r in done if it.executor == "k8s_api"]
    levels = [health.LEVEL.get(r.status, "none") for _, r in done]
    if api and all(s == "error" for s in api):
        cluster.status = StatusEnum.pending
    else:
        worst = next((s for s in ("critical", "warning", "healthy") if s in levels), None)
        if worst:
            cluster.status = StatusEnum(worst)
    status = cluster.status.value if cluster.status else None
    db.commit()
    order = {"critical": 0, "warning": 1, "none": 2, "healthy": 3}
    rows = sorted(zip(levels, done), key=lambda x: order[x[0]])
    return {"cluster_id": str(cluster_id), "status": status, "contributors": [
        {"source_ref": it.key, "name": it.title, "status": "pending" if lv == "none" else lv, "message": r.value,
         "checked_at": r.checked_at.isoformat() if r.checked_at else None} for lv, (it, r) in rows]}
