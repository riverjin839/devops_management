"""클러스터별 항목·그룹 저장 — 공통 정의와 다른 값만 남긴다(D-321). commit 은 부르는 쪽이 한다."""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.inspector import InspectorGroup, InspectorItem, InspectorResult, InspectorSchedule
from app.services import cluster_defs as CD
from app.services.inspector import catalog as CAT


def save_item(db: Session, cluster_id: Any, key: str, value: Optional[dict[str, Any]], user: str) -> None:
    """``value`` 는 ``CAT.ITEM_FIELDS`` 전체, None 이면 이 클러스터에서 뺀다."""
    common = db.query(InspectorItem).filter(InspectorItem.key == key).first()
    if common is not None and not CAT.applies_to(common, cluster_id):
        common = None
    if value is None:
        _remove(db, cluster_id, "item", key, common is not None, user)
        _forget_result(db, cluster_id, key)
    elif common is None:
        CD.put(db, cluster_id, "item", key, "own", value, user)
    else:
        base = CAT.item_values(common, cluster_id)
        CD.put(db, cluster_id, "item", key, "patch", CD.diff({f: base[f] for f in CAT.ITEM_FIELDS}, value), user)


def save_group(db: Session, cluster_id: Any, key: str, value: Optional[dict[str, Any]], user: str) -> None:
    """``value`` 는 {name, hint, sort_order, items}. 소속은 공통 소속과의 차이(add·remove)로 남긴다."""
    common = db.get(InspectorGroup, key)
    if value is None:
        if common is not None and common.stage:
            raise ValueError(f"{common.name} 은 단계 전환 관문이라 뺄 수 없습니다")
        _remove(db, cluster_id, "group", key, common is not None, user)
        return
    want, fields = set(value["items"]), {f: value[f] for f in CAT.GROUP_FIELDS}
    if common is None:
        CD.put(db, cluster_id, "group", key, "own", {**fields, "add": sorted(want)}, user)
        return
    items = CD.rows(db, [cluster_id], ("item",))[cluster_id]["item"]
    base = {it.key for it in CAT.load_items(db) if key in (it.groups or []) and CAT.applies_to(it, cluster_id)
            and not (it.key in items and items[it.key].mode == "off")}
    patch = CD.diff({f: getattr(common, f) for f in CAT.GROUP_FIELDS}, fields)
    if want - base:
        patch["add"] = sorted(want - base)
    if base - want:
        patch["remove"] = sorted(base - want)
    CD.put(db, cluster_id, "group", key, "patch", patch, user)


def _remove(db: Session, cluster_id: Any, kind: str, key: str, has_common: bool, user: str) -> None:
    if has_common:
        CD.put(db, cluster_id, kind, key, "off", {}, user)
    else:
        CD.drop(db, cluster_id, kind, key)


def reset(db: Session, cluster_id: Any, kind: str, key: str) -> None:
    """이 클러스터의 차이를 지운다. 공통에 없어 정의가 사라지면 항목의 마지막 결과·그룹의 정기 실행도 지운다."""
    CD.drop(db, cluster_id, kind, key)
    view = CAT.cluster_view(db, cluster_id)
    if kind == "item" and key not in {it.key for it in view.items}:
        _forget_result(db, cluster_id, key)
    elif kind == "group" and key not in {g.key for g in view.groups}:
        db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id, InspectorSchedule.group_key == key).delete()


def _forget_result(db: Session, cluster_id: Any, key: str) -> None:
    db.query(InspectorResult).filter(InspectorResult.cluster_id == cluster_id, InspectorResult.item_key == key).delete()


def set_item_groups(db: Session, cluster_id: Any, key: str, groups: list[str], user: str) -> None:
    """항목 창에서 고른 그룹 — 바뀐 그룹의 소속만 고친다."""
    view = CAT.cluster_view(db, cluster_id)
    for g in view.groups:
        members = {it.key for it in view.items if g.key in it.groups}
        if (key in members) != (g.key in groups):
            save_group(db, cluster_id, g.key, {**{f: getattr(g, f) for f in CAT.GROUP_FIELDS}, "items": members ^ {key}}, user)
