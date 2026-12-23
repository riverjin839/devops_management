"""공통 정의 + 클러스터별 차이 = 그 클러스터가 쓰는 정의(D-321).

메트릭(``node_metrics``)과 인스펙터(``inspector``)가 함께 쓴다. 저장 함수는 commit 하지 않는다 — GitLab 가져오기가 여러 정의를
한 번에 저장하거나 모두 되돌린다.
"""
from __future__ import annotations

from typing import Any, Iterable, Mapping, Optional

from sqlalchemy.orm import Session

from app.models.cluster_definition import ClusterDefinitionOverride as Override

Rows = dict[str, dict[str, Override]]      # {kind: {key: 행}}


def diff(base: Mapping[str, Any], value: Mapping[str, Any]) -> dict[str, Any]:
    """``merge(base, diff(base, value)) == value``. 중첩된 dict 에서 없앤 키는 None 으로 남긴다."""
    out: dict[str, Any] = {k: None for k in base if k not in value}
    for k, v in value.items():
        if k in base and base[k] == v:
            continue
        out[k] = diff(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


def merge(base: Mapping[str, Any], patch: Mapping[str, Any], nested: bool = False) -> dict[str, Any]:
    out = dict(base)
    for k, v in patch.items():
        if v is None and nested:
            out.pop(k, None)
        elif isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = merge(out[k], v, nested=True)
        else:
            out[k] = v
    return out


def rows(db: Session, cluster_ids: Iterable[Any], kinds: Iterable[str]) -> dict[Any, Rows]:
    ids, kinds = list(cluster_ids), tuple(kinds)
    out: dict[Any, Rows] = {c: {k: {} for k in kinds} for c in ids}
    for r in db.query(Override).filter(Override.cluster_id.in_(ids), Override.kind.in_(kinds)):
        out[r.cluster_id][r.kind][r.key] = r
    return out


def apply(common: Mapping[str, dict[str, Any]], over: Mapping[str, Override]) -> dict[str, dict[str, Any]]:
    """{key: 정의} — ``scope`` 는 common(공통 그대로) | patch | own."""
    out = {}
    for key, base in common.items():
        r = over.get(key)
        if r is None:
            out[key] = {**base, "scope": "common"}
        elif r.mode != "off":
            out[key] = _with(r, merge(base, r.patch) if r.mode == "patch" else {**base, **r.patch})
    for key, r in over.items():
        if r.mode == "own" and key not in common:
            out[key] = _with(r, {"key": key, "builtin": False, **r.patch})
    return out


def _with(r: Override, value: dict[str, Any]) -> dict[str, Any]:
    return {**value, "scope": r.mode, "updated_by": r.updated_by, "updated_at": r.updated_at}


def get(db: Session, cluster_id: Any, kind: str, key: str) -> Optional[Override]:
    return db.query(Override).filter(Override.cluster_id == cluster_id, Override.kind == kind, Override.key == key).first()


def put(db: Session, cluster_id: Any, kind: str, key: str, mode: str, patch: dict[str, Any], user: str) -> None:
    """차이가 없으면 행을 지운다 — 공통 정의를 그대로 쓴다."""
    if mode == "patch" and not patch:
        drop(db, cluster_id, kind, key)
        return
    row = get(db, cluster_id, kind, key)
    if row is None:
        row = Override(cluster_id=cluster_id, kind=kind, key=key)
        db.add(row)
    row.mode, row.patch, row.updated_by = mode, patch, user
    db.flush()


def drop(db: Session, cluster_id: Any, kind: str, key: str) -> bool:
    n = db.query(Override).filter(Override.cluster_id == cluster_id, Override.kind == kind, Override.key == key).delete(synchronize_session="fetch")
    return bool(n)


def forget(db: Session, kind: str, key: str) -> None:
    """공통 정의를 지울 때 — 그 정의에 얹은 차이도 지운다. 클러스터에만 있는 정의(own)는 남긴다."""
    db.query(Override).filter(Override.kind == kind, Override.key == key, Override.mode != "own").delete(synchronize_session="fetch")


def off(over: Mapping[str, Override], names: Mapping[str, str]) -> list[dict[str, Any]]:
    """이 클러스터에서 뺀 정의 — 화면에서 되돌릴 수 있게 목록에 함께 보인다."""
    return [{"key": k, "name": names[k], "updated_by": r.updated_by} for k, r in sorted(over.items()) if r.mode == "off" and k in names]
