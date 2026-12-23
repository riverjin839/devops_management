"""클러스터별 값 — 공용 항목·그룹 위에 이 클러스터만 다른 칸을 덮는다.

공용 행을 그대로 두고 다른 칸만 ``InspectorOverride.patch`` 에 둔다. 덮지 않은 칸은 공용 값을 따라간다.
내장 점검의 기준값만 다를 때는 원래 자리(``spec.cluster_params``)를 쓴다. 이 클러스터에만 있는 항목·그룹은
덮어쓰기가 아니라 공용 행의 ``cluster_ids`` 로 나타낸다.
"""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any, Iterable, Optional

from sqlalchemy.orm import Session

from app.models.inspector import InspectorGroup, InspectorItem, InspectorOverride, InspectorResult
from app.services.inspector import catalog as CAT

ITEM_FIELDS = ("title", "area", "executor", "spec", "target", "node_glob", "parse", "parse_arg", "op", "expected", "severity",
               "groups", "hint", "remediation", "enabled")
GROUP_FIELDS = ("name", "hint", "sort_order")
_JUDGE = ("parse", "parse_arg", "op", "expected")
Own = dict[tuple[str, str], InspectorOverride]      # {(item|group, key): 덮어쓰기}


# ── 읽기 ──────────────────────────────────────────────────────────────────────

def load(db: Session, cluster_id: Any) -> Own:
    return load_all(db, [cluster_id]).get(cluster_id, {})


def load_all(db: Session, cluster_ids: Iterable[Any]) -> dict[Any, Own]:
    out: dict[Any, Own] = {}
    for o in db.query(InspectorOverride).filter(InspectorOverride.cluster_id.in_(list(cluster_ids))):
        out.setdefault(o.cluster_id, {})[o.kind, o.key] = o
    return out


def _merged(row: Any, own: Optional[InspectorOverride]) -> Any:
    if own is None or not own.patch:
        return row
    data = {c.key: getattr(row, c.key) for c in row.__table__.columns} | own.patch
    if own.updated_at > row.updated_at:
        data |= {"updated_at": own.updated_at, "updated_by": own.updated_by}
    return SimpleNamespace(**data)


def view(kind: str, rows: Iterable[Any], cluster_id: Any, own: Own) -> list[Any]:
    """이 클러스터에서 실제로 쓰는 항목·그룹."""
    return [_merged(r, own.get((kind, r.key))) for r in rows if CAT.applies_to(r, cluster_id)
            and not ((o := own.get((kind, r.key))) and o.removed)]


def cluster_items(db: Session, cluster_id: Any) -> list[Any]:
    return view("item", CAT.load_items(db), cluster_id, load(db, cluster_id))


def cluster_groups(db: Session, cluster_id: Any) -> list[Any]:
    groups = view("group", CAT.load_groups(db), cluster_id, load(db, cluster_id))
    return sorted(groups, key=lambda g: (g.sort_order, g.key))


# ── 쓰기 (commit 은 호출한 쪽) ────────────────────────────────────────────────

def _same(field: str, a: Any, b: Any) -> bool:
    if field == "groups":
        return set(a or []) == set(b or [])
    return (a or None) == (b or None) if not isinstance(a, (bool, int)) else a == b


def _store(db: Session, cluster_id: Any, kind: str, key: str, own: Own, *, patch: dict[str, Any], removed: bool, by: str) -> None:
    row = own.get((kind, key))
    if not patch and not removed:
        if row is not None:
            db.delete(row)
        return
    if row is None:
        row = InspectorOverride(cluster_id=cluster_id, kind=kind, key=key)
        db.add(row)
    row.patch, row.removed, row.updated_by = patch, removed, by


def _own_params(it: InspectorItem, cluster_id: Any, spec: dict[str, Any]) -> bool:
    """내장 점검의 기준값만 다르면 ``cluster_params`` 에 넣는다. 못 넣으면 이 클러스터 몫을 비우고 ``False``."""
    shared = it.spec or {}
    params, common = spec.get("params") or {}, shared.get("params") or {}
    fits = CAT.is_builtin_spec(it.executor, shared) and spec.get("builtin") == shared["builtin"] and set(common) <= set(params)
    rest = [c for c in shared.get("cluster_params") or [] if str(c.get("cluster_id")) != str(cluster_id)]
    diff = {k: v for k, v in params.items() if k not in common or common[k] != v} if fits else {}
    if diff:
        rest.append({"cluster_id": str(cluster_id), "params": diff})
    new = {k: v for k, v in shared.items() if k != "cluster_params"} | ({"cluster_params": rest} if rest else {})
    if new != shared:
        it.spec = new
    return fits


def set_item(db: Session, cluster_id: Any, it: InspectorItem, data: dict[str, Any], own: Own, by: str) -> None:
    """이 클러스터에서 ``it`` 이 ``data`` 가 되게 한다. 다른 클러스터의 값은 그대로다."""
    _include(it, cluster_id)
    builtin = CAT.is_builtin_spec(data["executor"], data["spec"])
    patch = {f: data[f] for f in ITEM_FIELDS if not _same(f, data[f], getattr(it, f)) and not (builtin and f in _JUDGE)}
    if data["executor"] == it.executor and _own_params(it, cluster_id, data["spec"]):
        patch.pop("spec", None)
    _store(db, cluster_id, "item", it.key, own, patch=patch, removed=False, by=by)


def set_group(db: Session, cluster_id: Any, g: InspectorGroup, data: dict[str, Any], own: Own, by: str) -> None:
    _include(g, cluster_id)
    patch = {f: data[f] for f in GROUP_FIELDS if not _same(f, data[f], getattr(g, f))}
    _store(db, cluster_id, "group", g.key, own, patch=patch, removed=False, by=by)


def _include(row: Any, cluster_id: Any) -> None:
    if not CAT.applies_to(row, cluster_id):
        row.cluster_ids = [*row.cluster_ids, str(cluster_id)]


def remove(db: Session, cluster_id: Any, kind: str, row: Any, own: Own, by: str) -> None:
    """이 클러스터에서만 뺀다 — 이 클러스터에만 있던 것이면 지운다."""
    ids = [c for c in row.cluster_ids or [] if c != str(cluster_id)]
    if ids:
        row.cluster_ids = ids
    elif row.cluster_ids:
        db.delete(row)
    _store(db, cluster_id, kind, row.key, own, patch={}, removed=not row.cluster_ids, by=by)
    if kind == "item":
        db.query(InspectorResult).filter(InspectorResult.cluster_id == cluster_id, InspectorResult.item_key == row.key).delete()


def drop(db: Session, kind: str, key: str) -> None:
    """공용 항목·그룹을 지울 때 남는 덮어쓰기를 정리한다."""
    db.query(InspectorOverride).filter(InspectorOverride.kind == kind, InspectorOverride.key == key).delete()
    if kind == "group":
        for o in db.query(InspectorOverride).filter(InspectorOverride.kind == "item"):
            if key in o.patch.get("groups", ()):
                o.patch = {**o.patch, "groups": [g for g in o.patch["groups"] if g != key]}
