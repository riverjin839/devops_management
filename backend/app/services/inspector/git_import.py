"""클러스터 브랜치의 내용을 PEP 에 적용한다 — 이 클러스터의 값만 바꾼다(``overrides``).

고른 것을 전부 검사한 뒤 한 번에 적용하고, 결과가 파일과 같은지 다시 확인한다. 하나라도 틀리면 아무것도 바꾸지 않는다.
"""
from __future__ import annotations

from typing import Any, Optional

import httpx
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.inspector import InspectorGroup, InspectorItem, InspectorSchedule
from app.models.user import User
from app.services.cluster_status_service import recompute
from app.services.inspector import catalog as CAT
from app.services.inspector import git_compare as GC
from app.services.inspector import git_files as F
from app.services.inspector import overrides as OV
from app.services.inspector import schedule as SCH
from app.services.inspector.item_input import KEY_RE, MAX_CODE, SPEC_KEYS, ItemBody, changes_code, fields_of, validate_item
from app.services.operation_levels import is_operation_level_guarded

_ORDER = {"group": 0, "item": 1, "schedule": 2, "cluster": 3}


class _Group(BaseModel):
    key: str = Field(max_length=64, pattern=KEY_RE)
    name: str = Field(min_length=1, max_length=64)
    hint: str = Field(default="", max_length=300)
    order: int = Field(ge=-1_000_000, le=1_000_000)


class _Cluster(BaseModel):
    name: str
    region: Optional[str] = Field(default=None, max_length=100)
    operation_level: Optional[str] = Field(default=None, max_length=50)


class _Schedule(BaseModel):
    cron: str = Field(max_length=120)
    enabled: bool
    affects_status: bool


def _key(path: str) -> str:
    return path.partition("/")[2].removesuffix(".yaml")


def _read(model: type[BaseModel], data: dict[str, Any]) -> Any:
    try:
        return model.model_validate(data)
    except ValidationError as e:
        err = e.errors()[0]
        name = str(err["loc"][0]) if err["loc"] else ""
        raise GC.RejectedError(f"{F.FIELD_LABEL.get(name, name)} 값이 올바르지 않음 — {err['msg']}") from None


# ── 검사 ──────────────────────────────────────────────────────────────────────

class _Check:
    """파일 하나를 적용할 수 있는지. 못 하면 ``RejectedError``."""

    def __init__(self, db: Session, cluster: Cluster, user: User, groups: set[str]):
        self.db, self.cluster, self.user, self.groups = db, cluster, user, groups
        self.items = {it.key: it for it in OV.cluster_items(db, cluster.id)}
        self.stages = {g.key for g in CAT.load_groups(db) if g.stage}
        self.with_ssh = {s.group_key for s in db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster.id)
                         if s.encrypted_password or s.encrypted_private_key}

    def run(self, path: str, doc: Optional[F.Doc]) -> None:
        getattr(self, f"_{F.kind_of(path)}")(_key(path), doc)

    def _item(self, key: str, doc: Optional[F.Doc]) -> None:
        prev = self.items.get(key)
        body = _read(ItemBody, doc.data) if doc else None
        if body:
            errs = validate_item(body, self.groups)
            if errs:
                raise GC.RejectedError("; ".join(errs[:3]))
            unknown = set(body.spec) - set(SPEC_KEYS[body.executor]) | set(body.spec) & {"cluster_params"}
            if unknown:
                raise GC.RejectedError(f"{CAT.EXECUTOR_LABEL[body.executor]} 에 없는 칸: {', '.join(sorted(unknown)[:5])}")
            if any(isinstance(v, str) and len(v) > MAX_CODE for v in body.spec.values()):
                raise GC.RejectedError(f"명령이 {MAX_CODE}자를 넘음")
        if self.user.role != "admin" and changes_code(body.executor if body else "", body.spec if body else {}, prev):
            raise GC.RejectedError("Python 코드 항목은 관리자만 고칠 수 있음")

    def _group(self, key: str, doc: Optional[F.Doc]) -> None:
        if doc:
            _read(_Group, doc.data)
        elif key in self.stages:
            raise GC.RejectedError("DAY 단계 그룹은 지울 수 없음")

    def _schedule(self, _key: str, doc: Optional[F.Doc]) -> None:
        for group, row in (doc.data if doc else {}).items():
            if group not in self.groups:
                raise GC.RejectedError(f"알 수 없는 그룹: {group}")
            try:
                SCH.validate_cron(_read(_Schedule, row).cron)
            except ValueError as e:
                raise GC.RejectedError(f"{group}: {e}") from None

    def _cluster(self, _key: str, doc: Optional[F.Doc]) -> None:
        if doc is None:
            raise GC.RejectedError("클러스터 정보는 지울 수 없음")
        body = _read(_Cluster, doc.data)
        if body.name != self.cluster.name:
            raise GC.RejectedError("클러스터 이름은 GitLab 에서 바꿀 수 없음")
        old, new = self.cluster.operation_level or "", body.operation_level or ""
        if old != new and self.user.role != "admin" and any(is_operation_level_guarded(self.db, v) for v in (old, new)):
            raise GC.RejectedError("보호 운영레벨은 관리자만 바꿀 수 있음")

    def lost_ssh(self, path: str, doc: Optional[F.Doc]) -> bool:
        return F.kind_of(path) == "schedule" and bool(self.with_ssh - set(doc.data if doc else {}))


async def status(db: Session, cluster: Cluster, user: User, *, transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    """비교 결과에 가져올 수 없는 사유(``blocked``)와 함께 없어지는 것(``warning``)을 붙인다."""
    cluster_id = cluster.id
    now = await GC.load(db, cluster, transport=transport)
    rows = [e for e in now.out["entries"] if e["side"] != "export" and not e["error"]]
    if rows:
        groups = {_key(p) for p in (*now.docs, *now.remote) if F.kind_of(p) == "group"}
        check = _Check(db, db.get(Cluster, cluster_id), user, groups)
    for e in now.out["entries"]:
        e |= {"blocked": e["error"] if e["side"] != "export" else None, "warning": None}
    for e in rows:
        doc = now.remote.get(e["path"])
        try:
            check.run(e["path"], doc)
        except GC.RejectedError as err:
            e["blocked"] = str(err)
        if check.lost_ssh(e["path"], doc):
            e["warning"] = "지워지는 정기 실행의 SSH 접속 정보도 함께 지워집니다."
    return now.out


# ── 적용 ──────────────────────────────────────────────────────────────────────

def _apply_item(db: Session, cluster_id: Any, key: str, doc: Optional[F.Doc], own: OV.Own, by: str) -> None:
    it = db.query(InspectorItem).filter(InspectorItem.key == key).first()
    if doc is None:
        OV.remove(db, cluster_id, "item", it, own, by)
        return
    data = fields_of(ItemBody.model_validate(doc.data))
    if it is None:
        top = max((x.sort_order for x in CAT.load_items(db)), default=0)
        db.add(InspectorItem(key=key, origin="custom", sort_order=top + 10, updated_by=by, **data | {"cluster_ids": [str(cluster_id)]}))
    else:
        OV.set_item(db, cluster_id, it, data, own, by)


def _apply_group(db: Session, cluster_id: Any, key: str, doc: Optional[F.Doc], own: OV.Own, by: str) -> None:
    g = db.get(InspectorGroup, key)
    if doc is None:
        OV.remove(db, cluster_id, "group", g, own, by)
        return
    data = {"name": doc.data["name"], "hint": doc.data.get("hint", ""), "sort_order": doc.data["order"]}
    if g is None:
        db.add(InspectorGroup(key=key, cluster_ids=[str(cluster_id)], created_by=by, **data))
    else:
        OV.set_group(db, cluster_id, g, data, own, by)


def _apply_schedules(db: Session, cluster_id: Any, doc: Optional[F.Doc], by: str) -> None:
    rows = doc.data if doc else {}
    for sch in db.query(InspectorSchedule).filter(InspectorSchedule.cluster_id == cluster_id):
        if sch.group_key not in rows:
            db.delete(sch)
    for group, row in rows.items():
        SCH.save(db, cluster_id, group, **row, by=by)


def _dangling(docs: dict[str, F.Doc]) -> set[tuple[str, str]]:
    """없는 그룹을 쓰는 항목·정기 실행."""
    groups = {_key(p) for p, d in docs.items() if d.kind == "group"}
    uses = {(d.name, g) for d in docs.values()
            for g in (d.data.get("groups", []) if d.kind == "item" else d.data if d.kind == "schedule" else [])}
    return {u for u in uses if u[1] not in groups}


def _write(db: Session, cluster: Cluster, user: User, docs: dict[str, F.Doc], picked: dict[str, Optional[F.Doc]]) -> None:
    after = {p: d for p, d in {**docs, **picked}.items() if d}
    broken = sorted(_dangling(after) - _dangling(docs))
    if broken:
        raise GC.RejectedError(f"「{broken[0][0]}」 이 쓰는 그룹 {broken[0][1]} 이 없습니다 — 그룹 변경도 함께 고르세요.")
    check = _Check(db, cluster, user, {_key(p) for p, d in after.items() if d.kind == "group"})
    for path, doc in picked.items():
        try:
            check.run(path, doc)
        except GC.RejectedError as e:
            raise GC.RejectedError(f"「{(doc or docs[path]).name}」 {e}") from None
    own = OV.load(db, cluster.id)
    # 그룹을 먼저 만들고 항목을 넣는다.
    for path, doc in sorted(picked.items(), key=lambda p: _ORDER[F.kind_of(p[0])]):
        kind = F.kind_of(path)
        if kind == "item":
            _apply_item(db, cluster.id, _key(path), doc, own, user.username)
        elif kind == "group":
            _apply_group(db, cluster.id, _key(path), doc, own, user.username)
        elif kind == "schedule":
            _apply_schedules(db, cluster.id, doc, user.username)
        else:
            cluster.region, cluster.operation_level = doc.data.get("region"), doc.data.get("operation_level")
    db.flush()
    db.expire_all()
    result = F.local_docs(db, cluster)
    wrong = next((p for p, d in picked.items() if GC.text_of(result.get(p)) != GC.text_of(d)), None)
    if wrong:
        raise GC.RejectedError(f"적용한 결과가 GitLab 파일과 달라 취소했습니다: {wrong}")


async def apply(db: Session, cluster: Cluster, user: User, *, head: str, revs: dict[str, str],
                transport: Optional[httpx.AsyncBaseTransport] = None) -> dict[str, Any]:
    """고른 변경을 GitLab 값으로 맞춘다."""
    cluster_id = cluster.id
    now = await GC.load(db, cluster, transport=transport)
    entries = now.pick(head, revs)
    if any(e["side"] == "export" for e in entries):
        raise GC.RejectedError("PEP 에서만 바뀐 것은 가져올 수 없습니다.")
    bad = next((e for e in entries if e["error"]), None)
    if bad:
        raise GC.RejectedError(f"「{bad['name']}」 {bad['error']}")
    picked = {p: now.remote.get(p) for p in revs}
    db.rollback()
    cluster = db.get(Cluster, cluster_id)
    target = GC.target_of(now.cfg, cluster.name)
    try:
        docs = F.local_docs(db, cluster)
        if any(GC.text_of(docs.get(p)) != GC.text_of(now.docs.get(p)) for p in revs):
            raise GC.StaleError("그 사이 설정이 바뀌었습니다 — 다시 읽은 뒤 고르세요.")
        _write(db, cluster, user, docs, picked)
    except Exception:
        db.rollback()
        raise
    GC.save_sync(db, cluster_id, target, GC.Sync(learned={p: GC.text_of(d) for p, d in picked.items()}))
    recompute(db, cluster_id)
    return {"commit": head[:8], "files": len(picked)}
