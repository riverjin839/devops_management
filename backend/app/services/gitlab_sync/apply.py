"""Git 에서 온 정의를 이 클러스터 값으로 저장 — 화면 저장과 같은 검사를 거친다. commit 하지 않는다."""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.inspector import InspectorSchedule
from app.services.gitlab_sync import files as F
from app.services.inspector import catalog as CAT
from app.services.inspector import item_input as II
from app.services.inspector import overrides as OV
from app.services.inspector import schedule as SCH
from app.services.node_metrics import service as NM

Changes = dict[str, Optional[dict[str, Any]]]      # None = 이 클러스터에서 뺀다


def has_python(old: Optional[dict[str, Any]], new: Optional[dict[str, Any]]) -> bool:
    """Python 사용자 코드가 바뀌는가 — 화면 편집처럼 관리자만 적용한다."""
    code = lambda o: ((o or {}).get("spec") or {}).get("source") if (o or {}).get("executor") == "python" else None  # noqa: E731
    return code(old) != code(new)


def save(db: Session, cluster_id: Any, changes: Changes, user: str) -> list[str]:
    """오류 목록을 돌려준다. 하나라도 있으면 부르는 쪽이 rollback 한다."""
    errors: list[str] = []
    paths = sorted(changes, key=F.order)
    # 빼는 것은 쓰는 쪽(정기 실행·메트릭)부터
    for path in [p for p in reversed(paths) if changes[p] is None] + [p for p in paths if changes[p] is not None]:
        kind, key = F.split(path)
        try:
            _save_one(db, cluster_id, kind.key, key, changes[path], user)
        except ValueError as exc:
            errors.append(f"{F.name_of(path, changes[path])}: {exc}")
    db.flush()
    if not errors:
        errors = _check(db, cluster_id, {F.split(p)[0].key for p in paths})
    return errors


def _save_one(db: Session, cluster_id: Any, kind: str, key: str, value: Optional[dict[str, Any]], user: str) -> None:
    if kind == "source":
        NM.save_cluster_source(db, cluster_id, key, value, user)
    elif kind == "metric":
        NM.save_cluster_metric(db, cluster_id, key, value, user)
    elif kind == "item":
        if value is not None and (errs := II.validate_item(db, II.ItemBody(**{k: v for k, v in value.items() if v is not None}))):
            raise ValueError("; ".join(errs))
        OV.save_item(db, cluster_id, key, value, user)
    elif kind == "group":
        if value is not None:
            lost = set(value["items"]) - {it.key for it in CAT.cluster_view(db, cluster_id).items}
            if lost:
                raise ValueError(f"없는 항목입니다: {', '.join(sorted(lost)[:5])}")
        OV.save_group(db, cluster_id, key, value, user)
    elif value is None:
        db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id, InspectorSchedule.group_key == key).delete()
    else:
        SCH.save(db, cluster_id, key, value, user)


def _check(db: Session, cluster_id: Any, kinds: set[str]) -> list[str]:
    errors = []
    if kinds & {"metric", "source"}:
        try:
            NM.check_cluster(db, cluster_id)
        except ValueError as exc:
            errors.append(str(exc))
    if kinds & {"group", "schedule"}:
        groups = {g.key for g in CAT.cluster_view(db, cluster_id).groups}
        lost = [k for (k,) in db.query(InspectorSchedule.group_key).filter(InspectorSchedule.cluster_id == cluster_id) if k not in groups]
        if lost:
            errors.append(f"정기 실행이 남은 그룹은 뺄 수 없습니다: {', '.join(lost)}")
    return errors
