"""옛 자동 점검(점검 매트릭스·심층 점검)의 설정을 인스펙터로 한 번 옮긴다 — 기준값·켜짐·사용자 점검·주기.

옛 모델이 없어져도 돌 수 있게 표를 직접 읽는다. 결과·이력은 옮기지 않는다(2026-12-22 결정 — 옛 표와 함께 삭제).
"""
from __future__ import annotations

import logging
from collections import Counter
from datetime import datetime
from typing import Any

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.models.app_setting import AppSetting
from app.models.inspector import InspectorItem, InspectorSchedule
from app.services.inspector import catalog as CAT
from app.services.inspector import checks as CHK
from app.services.inspector import schedule as SCH
from app.services.registered_checks.registry import REGISTRY

_log = logging.getLogger(__name__)

DONE_KEY = "inspector.checks_migrated"
# 주소를 직접 넣어 쓰던 애드온 점검 → HTTP 점검. (애드온 종류 → 확인 경로)
_ADDON_PATHS = {"nexus": "/service/rest/v1/status", "keycloak": "/health/ready", "jenkins": "/login"}


def migrate(db: Session) -> bool:
    if db.query(AppSetting.id).filter(AppSetting.key == DONE_KEY).first():
        return False
    tables = set(inspect(db.get_bind()).get_table_names())
    CAT.ensure_seeded(db)
    if "deep_check_definitions" in tables:
        # 원본 정의 열이 생기기 전 버전에서 바로 올라온 DB.
        db.execute(text("ALTER TABLE deep_check_definitions ADD COLUMN IF NOT EXISTS parent_id UUID"))
        _definitions(db)
    if "addons" in tables:
        _addons(db)
    if "check_matrix_schedules" in tables:
        _schedules(db)
    db.add(AppSetting(key=DONE_KEY, value={"at": datetime.utcnow().isoformat()}))
    db.commit()
    return True


def _new_item(db: Session, key: str, check_type: str, title: str, params: dict[str, Any], *, enabled: bool,
              cluster_ids: list[str], hint: str = "", area: str = "core") -> InspectorItem:
    it = InspectorItem(
        key=key, title=title[:200], area=area, executor="python", target="cluster", parse="text", op="not_empty",
        spec={"builtin": CHK.PREFIX + check_type, "params": {**CHK.default_params(check_type), **params}},
        severity="fail", groups=["regular"], hint=hint[:500], enabled=enabled, cluster_ids=cluster_ids,
        origin="user", sort_order=9000)
    db.add(it)
    return it


def _definitions(db: Session) -> None:
    rows = db.execute(text(
        "SELECT id, cluster_id, parent_id, check_type, name, description, enabled, thresholds, params "
        "FROM deep_check_definitions ORDER BY cluster_id NULLS FIRST, created_at")).mappings().all()
    items = {it.key: it for it in db.query(InspectorItem)}
    by_def: dict[Any, InspectorItem] = {}
    taken: set[str] = set()
    for r in rows:
        ctype = r["check_type"]
        if ctype not in REGISTRY:
            continue
        values = {**(r["thresholds"] or {}), **(r["params"] or {})}
        base = by_def.get(r["parent_id"]) or (items.get(CHK.PREFIX + ctype) if r["cluster_id"] else None)
        if r["cluster_id"] and base is not None:
            if not r["enabled"]:
                _log.warning("%s 는 클러스터 %s 에서 꺼져 있었음 — 항목의 대상 클러스터에서 직접 빼야 함", base.key, r["cluster_id"])
            base.spec = {**base.spec, "cluster_params": [
                *(base.spec.get("cluster_params") or []), {"cluster_id": str(r["cluster_id"]), "params": values}]}
            flag_modified(base, "spec")
            continue
        builtin = items.get(CHK.PREFIX + ctype)
        if builtin is not None and ctype not in taken and not r["cluster_id"]:
            taken.add(ctype)
            builtin.spec = {**builtin.spec, "params": {**(builtin.spec.get("params") or {}), **values}}
            builtin.enabled = bool(r["enabled"])
            by_def[r["id"]] = builtin
            continue
        by_def[r["id"]] = _new_item(
            db, f"{CHK.PREFIX}{ctype}.{str(r['id'])[:8]}", ctype, r["name"], values, enabled=bool(r["enabled"]),
            cluster_ids=[str(r["cluster_id"])] if r["cluster_id"] else [], hint=r["description"] or "")
    db.flush()


def _addons(db: Session) -> None:
    rows = db.execute(text("SELECT id, cluster_id, name, type, config FROM addons")).mappings().all()
    for r in rows:
        url = str((r["config"] or {}).get("url") or "").rstrip("/")
        if r["type"] in _ADDON_PATHS and url:
            _new_item(db, f"addon.{str(r['id'])[:8]}", "custom_http", r["name"],
                      {"endpoints": [url + _ADDON_PATHS[r["type"]]]}, enabled=True, cluster_ids=[str(r["cluster_id"])])
    db.flush()


def _schedules(db: Session) -> None:
    """클러스터마다 가장 많이 쓰던 주기를 「정기 점검」 그룹에. 점검마다 다르던 주기는 하나로 합쳐진다."""
    crons: dict[Any, Counter] = {}
    for cid, cron in db.execute(text(
            "SELECT s.cluster_id, s.cron_expr FROM check_matrix_schedules s JOIN check_matrix_items i ON i.id = s.item_id "
            "WHERE s.enabled AND i.enabled AND s.cron_expr IS NOT NULL")):
        crons.setdefault(cid, Counter())[cron.strip()] += 1
    cols = {c["name"] for c in inspect(db.get_bind()).get_columns("clusters")}
    for cid, cron, on in db.execute(text("SELECT id, check_cron_expr, check_cron_enabled FROM clusters")
                                    ) if {"check_cron_expr", "check_cron_enabled"} <= cols else ():
        if cron and on:
            crons.setdefault(cid, Counter())[cron.strip()] += 1
    have = {c for (c,) in db.query(InspectorSchedule.cluster_id)}
    now = datetime.utcnow()
    for (cid,) in db.execute(text("SELECT id FROM clusters")):
        if cid in have:
            continue
        counts = crons.get(cid) or Counter()
        picked = next((c for c, _ in counts.most_common() if _valid(c)), None)
        if len(counts) > 1:
            _log.warning("클러스터 %s 의 점검 주기 %s → %s 하나로 합침", cid, dict(counts), picked)
        # 자동 실행을 꺼 두었던 클러스터는 꺼진 채로 옮긴다.
        db.add(InspectorSchedule(cluster_id=cid, group_key="regular", cron=picked or SCH.DEFAULT_CRON,
                                 enabled=picked is not None, last_run_at=now))
    db.flush()


def _valid(cron: str) -> bool:
    try:
        SCH.validate_cron(cron)
    except ValueError:
        return False
    return True
