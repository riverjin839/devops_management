"""DevOps Manager — 「DevOps 관리 서비스」: 여러 클러스터가 함께 쓰는 CI·배포·인증·저장소 서비스.

본체는 이미 있는 두 기능을 그대로 쓴다(새 수집기를 만들지 않는다):

- **JENKINS · ARGOCD · KEYCLOAK · NEXUS** = 공통 서비스 인스턴스(``common_service_instances``). 수집·변경 감지·
  도달 불가 알람은 ``services/common_services`` 가 하고, 여기서는 상태·버전·열린 알람·24시간 변경 수를 모은다.
- **ISILON NAS** = Isilon 서버(``isilon_servers``). 수집은 ``isilon_service`` 의 읽기 전용 ``isi`` 명령(SSH 세션 1개,
  직렬)이고, 쿼터 사용률을 임계치(AppSetting ``manager.devops``)와 비교해 판정한다. 수집 결과는 메모리 캐시라
  재시작 뒤에는 「지금 수집」 전까지 연결 상태만 보인다.

DevOps Manager 가 덧붙이는 담당자·(Isilon) 사용 클러스터는 ``manager_devops_meta`` 에 둔다.
"""
from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.common_service import (
    CommonServiceChange, CommonServiceInstance, CommonServiceLink, CommonServiceSnapshot,
)
from app.models.isilon_server import IsilonServer
from app.models.manager_service import ManagerDevopsMeta

logger = logging.getLogger(__name__)

# 화면 순서 — (종류, 이름). isilon 외에는 공통 서비스 service_type 과 같다.
KINDS: list[tuple[str, str]] = [
    ("jenkins", "Jenkins"), ("argocd", "ArgoCD"), ("keycloak", "Keycloak"),
    ("isilon", "Isilon NAS"), ("nexus", "Nexus Private Registry"),
]
KIND_LABEL = dict(KINDS)
COMMON_KINDS = ("jenkins", "argocd", "keycloak", "nexus")
SETTINGS_KEY = "manager.devops"
DEFAULT_SETTINGS = {"quota_warn": 85, "quota_crit": 95}
ISILON_CACHE_TTL = 7 * 24 * 3600   # 화면 판정은 마지막 수집 결과를 쓴다(새 수집은 「지금 수집」·Isilon 화면에서만)

_LEVEL = {"ok": "ok", "partial": "warning", "error": "critical", "unknown": "unknown"}
_ISILON_LEVEL = {"online": "ok", "offline": "critical"}
_RANK = {"critical": 0, "unknown": 1, "warning": 2, "ok": 3}


class DevopsError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.replace(tzinfo=timezone.utc).isoformat() if dt else None


def worst(levels: list[str]) -> str:
    return min(levels, key=lambda lv: _RANK.get(lv, 3)) if levels else "ok"


# ── 설정(임계치) ──────────────────────────────────────────────────────────────

def get_settings(db: Session) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    try:
        row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    except Exception:  # noqa: BLE001
        db.rollback()
        row = None
    raw = row.value if row and isinstance(row.value, dict) else {}
    out = dict(DEFAULT_SETTINGS)
    for k in out:
        try:
            out[k] = max(1, min(100, int(raw.get(k, out[k]))))
        except (TypeError, ValueError):
            pass
    if out["quota_crit"] < out["quota_warn"]:
        out["quota_crit"] = out["quota_warn"]
    return out


def set_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    from app.models.app_setting import AppSetting

    cur = get_settings(db)
    for k in DEFAULT_SETTINGS:
        if patch.get(k) is not None:
            cur[k] = int(patch[k])
    if cur["quota_crit"] < cur["quota_warn"]:
        raise DevopsError(422, "위험 임계치는 경고 임계치보다 작을 수 없습니다.")
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=cur))
    else:
        row.value = cur
    db.commit()
    return cur


# ── 메타(담당자·Isilon 사용 클러스터) ────────────────────────────────────────

def _meta_map(db: Session) -> dict[tuple[str, str], ManagerDevopsMeta]:
    return {(m.service_kind, str(m.service_id)): m for m in db.query(ManagerDevopsMeta).all()}


def save_meta(db: Session, kind: str, service_id: UUID | str, owner: Optional[str], cluster_ids: Optional[list[str]],
              actor: str) -> None:
    m = (db.query(ManagerDevopsMeta)
         .filter(ManagerDevopsMeta.service_kind == kind, ManagerDevopsMeta.service_id == str(service_id)).first())
    if m is None:
        m = ManagerDevopsMeta(service_kind=kind, service_id=str(service_id), cluster_ids=[])
        db.add(m)
    m.owner = (owner or "").strip()[:120] or None
    if cluster_ids is not None:
        known = {str(c[0]) for c in db.query(Cluster.id).all()}
        m.cluster_ids = [c for c in dict.fromkeys(str(x) for x in cluster_ids) if c in known]
    m.updated_by = actor


def delete_meta(db: Session, kind: str, service_id: UUID | str) -> None:
    db.query(ManagerDevopsMeta).filter(ManagerDevopsMeta.service_kind == kind,
                                       ManagerDevopsMeta.service_id == str(service_id)).delete()


# ── 공통 서비스 행 ────────────────────────────────────────────────────────────

def _versions(db: Session, ids: list[UUID]) -> dict[str, str]:
    """인스턴스별 버전 — 앱 API 가 알려준 버전(meta.version), 없으면 워크로드·컨테이너 이미지 태그."""
    if not ids:
        return {}
    rows = (db.query(CommonServiceSnapshot.instance_id, CommonServiceSnapshot.component, CommonServiceSnapshot.data)
            .filter(CommonServiceSnapshot.instance_id.in_(ids),
                    CommonServiceSnapshot.component.in_(("app:system", "deploy", "podman:inspect")))
            .order_by(CommonServiceSnapshot.instance_id, CommonServiceSnapshot.component,
                      CommonServiceSnapshot.collected_at.desc())
            .distinct(CommonServiceSnapshot.instance_id, CommonServiceSnapshot.component).all())
    out: dict[str, str] = {}
    for iid, comp, data in sorted(rows, key=lambda r: r[1] != "app:system"):
        meta = (data or {}).get("meta") or {}
        v = meta.get("version")
        if not v and meta.get("image"):
            img = str(meta["image"]).split("@")[0]
            v = img.rsplit(":", 1)[1] if ":" in img.rsplit("/", 1)[-1] else None
        if v and str(iid) not in out:
            out[str(iid)] = str(v)[:40]
    return out


def _open_alerts(db: Session) -> dict[tuple[str, str], dict[str, int]]:
    """공통 서비스가 낸 열린 알람 — (service_type, 인스턴스 이름) 별 위험·경고 수."""
    from app.models.alert_event import AlertEvent

    out: dict[tuple[str, str], dict[str, int]] = {}
    try:
        rows = (db.query(AlertEvent.labels, AlertEvent.severity)
                .filter(AlertEvent.source == "common-service", AlertEvent.status == "firing").all())
    except Exception:  # noqa: BLE001
        db.rollback()
        return out
    for labels, sev in rows:
        lb = labels or {}
        k = (str(lb.get("service") or ""), str(lb.get("instance") or ""))
        d = out.setdefault(k, {"critical": 0, "warning": 0})
        d["critical" if sev == "critical" else "warning"] += 1
    return out


def _hosting(inst: CommonServiceInstance, names: dict[UUID, str]) -> str:
    if inst.host_kind == "k8s":
        return f"K8S · {names.get(inst.cluster_id, '?')}/{inst.namespace or '?'}"
    if inst.host_kind == "podman":
        return f"Podman · {inst.ssh_host or '?'}"
    return "외부"


def _common_row(inst: CommonServiceInstance, names: dict[UUID, str], links: dict[str, list[str]], versions: dict[str, str],
                alerts: dict[tuple[str, str], dict[str, int]], changes: dict[str, int],
                meta: dict[tuple[str, str], ManagerDevopsMeta], hidden: frozenset[UUID]) -> dict[str, Any]:
    level = _LEVEL.get(inst.status or "unknown", "unknown")
    reasons: list[str] = []
    if inst.status == "unknown" or inst.last_collected_at is None:
        reasons.append("아직 수집 안 됨")
    elif inst.status in ("error", "partial"):
        reasons.append(("수집 실패" if inst.status == "error" else "일부 수집 실패")
                       + (f" — {inst.last_error[:160]}" if inst.last_error else ""))
    if inst.fail_count and inst.fail_count > 1:
        reasons.append(f"연속 실패 {inst.fail_count}회")
    al = alerts.get((inst.service_type, inst.name), {"critical": 0, "warning": 0})
    if al["critical"]:
        level = worst([level, "critical"])
    elif al["warning"]:
        level = worst([level, "warning"])
    m = meta.get((inst.service_type, str(inst.id)))
    return {
        "kind": inst.service_type, "id": str(inst.id), "name": inst.name, "level": level, "reasons": reasons,
        "version": versions.get(str(inst.id)), "endpoint": inst.endpoint_url, "hosting": _hosting(inst, names),
        "clusters": [{"id": c, "name": names.get(UUID(c), c)} for c in links.get(str(inst.id), [])
                     if UUID(c) not in hidden],
        "alerts": al, "changes24h": changes.get(str(inst.id), 0), "owner": m.owner if m else None,
        "watch": bool(inst.watch_enabled), "last_collected_at": _iso(inst.last_collected_at),
    }


def _common_rows(db: Session, hidden: frozenset[UUID], names: dict[UUID, str],
                 meta: dict[tuple[str, str], ManagerDevopsMeta], only: Optional[UUID] = None) -> list[dict[str, Any]]:
    q = db.query(CommonServiceInstance).filter(CommonServiceInstance.service_type.in_(COMMON_KINDS))
    if only is not None:
        q = q.filter(CommonServiceInstance.id == only)
    insts = [i for i in q.order_by(CommonServiceInstance.name).all() if not (i.cluster_id and i.cluster_id in hidden)]
    ids = [i.id for i in insts]
    links: dict[str, list[str]] = {}
    if ids:
        for lk in db.query(CommonServiceLink).filter(CommonServiceLink.instance_id.in_(ids)).all():
            links.setdefault(str(lk.instance_id), []).append(str(lk.cluster_id))
    since = datetime.utcnow() - timedelta(hours=24)
    changes = {str(iid): n for iid, n in (
        db.query(CommonServiceChange.instance_id, func.count(CommonServiceChange.id))
        .filter(CommonServiceChange.instance_id.in_(ids), CommonServiceChange.detected_at >= since)
        .group_by(CommonServiceChange.instance_id).all() if ids else [])}
    versions, alerts = _versions(db, ids), _open_alerts(db)
    return [_common_row(i, names, links, versions, alerts, changes, meta, hidden) for i in insts]


# ── Isilon 행 ────────────────────────────────────────────────────────────────

def _num(v: Any) -> Optional[float]:
    try:
        return float(v) if v is not None and v != "" else None
    except (TypeError, ValueError):
        return None


def _quota_items(parsed: Any) -> list[dict[str, Any]]:
    if isinstance(parsed, dict):
        for k in ("quotas", "items", "results"):
            if isinstance(parsed.get(k), list):
                return parsed[k]
        return []
    return parsed if isinstance(parsed, list) else []


def quota_rows(snapshot: Optional[dict[str, Any]], settings: dict[str, Any]) -> list[dict[str, Any]]:
    """``isi quota quotas list --format json`` 결과 → 경로별 한도·사용량·사용률·판정.

    한도는 hard → soft → advisory 순, 사용량은 fslogical → logical → physical 순으로 쓴다(OneFS 버전별 필드 차이)."""
    out: list[dict[str, Any]] = []
    for r in (snapshot or {}).get("results") or []:
        if r.get("section") != "quotas" or not r.get("ok"):
            continue
        for q in _quota_items(r.get("parsed")):
            if not isinstance(q, dict):
                continue
            th, us = q.get("thresholds") or {}, q.get("usage") or {}
            limit = next((x for x in (_num(th.get("hard")), _num(th.get("soft")), _num(th.get("advisory"))) if x), None)
            used = next((x for x in (_num(us.get("fslogical")), _num(us.get("logical")), _num(us.get("physical")))
                         if x is not None), None)
            pct = round(used / limit * 100, 1) if limit and used is not None else None
            level = ("critical" if pct >= settings["quota_crit"] else "warning" if pct >= settings["quota_warn"] else "ok") \
                if pct is not None else "ok"
            out.append({"path": q.get("path") or "?", "type": q.get("type"), "limit": limit, "used": used,
                        "pct": pct, "level": level})
    return sorted(out, key=lambda x: (_RANK[x["level"]], -(x["pct"] or 0)))


def export_rows(snapshot: Optional[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for r in (snapshot or {}).get("results") or []:
        if r.get("section") != "exports" or not r.get("ok"):
            continue
        items = r.get("parsed")
        if isinstance(items, dict):
            items = items.get("exports") or items.get("items") or []
        for e in items if isinstance(items, list) else []:
            if not isinstance(e, dict):
                continue
            clients = list(e.get("clients") or []) + list(e.get("root_clients") or []) + list(e.get("read_write_clients") or [])
            out.append({"id": e.get("id"), "paths": e.get("paths") or ([e["path"]] if e.get("path") else []),
                        "clients": clients[:20], "clients_total": len(clients), "read_only": bool(e.get("read_only"))})
    return out


def _isilon_snapshot(server: IsilonServer) -> Optional[dict[str, Any]]:
    from app.services import isilon_service

    try:
        return isilon_service._cache_get(str(server.id), ISILON_CACHE_TTL)
    except Exception:  # noqa: BLE001
        return None


def _isilon_row(s: IsilonServer, names: dict[UUID, str], meta: dict[tuple[str, str], ManagerDevopsMeta],
                hidden: frozenset[UUID], settings: dict[str, Any]) -> dict[str, Any]:
    snap = _isilon_snapshot(s)
    level = _ISILON_LEVEL.get(s.status or "unknown", "unknown")
    reasons: list[str] = []
    if snap and snap.get("connection_error"):
        level = "critical"
        reasons.append(str(snap["connection_error"])[:160])
    elif level == "critical":
        reasons.append("연결 실패")
    elif level == "unknown" and not snap:
        reasons.append("아직 수집 안 됨")
    quotas = quota_rows(snap, settings)
    bad = [q for q in quotas if q["level"] != "ok"]
    if bad:
        level = worst([level] + [q["level"] for q in bad])
        reasons.append(", ".join(f"{q['path']} {q['pct']:g}%" for q in bad[:3]) + (" …" if len(bad) > 3 else ""))
    elif snap and snap.get("connection_ok") and level == "unknown":
        level = "ok"
    if snap and snap.get("errors"):
        level = worst([level, "warning"])
        reasons.append(f"명령 실패 {len(snap['errors'])}개")
    m = meta.get(("isilon", str(s.id)))
    cids = [c for c in (m.cluster_ids if m else []) or [] if UUID(c) not in hidden]
    return {
        "kind": "isilon", "id": str(s.id), "name": s.name, "level": level, "reasons": reasons, "version": None,
        "endpoint": f"{s.host}:{s.port or 22}", "hosting": "외부 장비 · SSH",
        "clusters": [{"id": c, "name": names.get(UUID(c), c)} for c in cids],
        "alerts": {"critical": 0, "warning": 0}, "changes24h": 0, "owner": m.owner if m else None, "watch": False,
        "last_collected_at": (snap or {}).get("collected_at") or _iso(s.last_checked),
    }


# ── 목록·상세 ────────────────────────────────────────────────────────────────

def list_services(db: Session, hidden: frozenset[UUID] = frozenset()) -> dict[str, Any]:
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    meta, settings = _meta_map(db), get_settings(db)
    items = _common_rows(db, hidden, names, meta)
    try:
        items += [_isilon_row(s, names, meta, hidden, settings) for s in db.query(IsilonServer).order_by(IsilonServer.name).all()]
    except Exception as exc:  # noqa: BLE001 — Isilon 테이블 문제로 목록 전체를 죽이지 않는다
        db.rollback()
        logger.warning("manager devops isilon list failed: %s", exc)
    order = [k for k, _ in KINDS]
    items.sort(key=lambda r: (order.index(r["kind"]), _RANK[r["level"]], r["name"]))
    return {"kinds": [{"key": k, "label": v} for k, v in KINDS], "items": items, "settings": settings}


def get_common(db: Session, instance_id: UUID, hidden: frozenset[UUID]) -> CommonServiceInstance:
    inst = db.query(CommonServiceInstance).filter(CommonServiceInstance.id == instance_id).first()
    if inst is None or inst.service_type not in COMMON_KINDS or (inst.cluster_id and inst.cluster_id in hidden):
        raise DevopsError(404, "DevOps 서비스를 찾을 수 없습니다.")
    return inst


def get_isilon(db: Session, server_id: UUID) -> IsilonServer:
    s = db.query(IsilonServer).filter(IsilonServer.id == server_id).first()
    if s is None:
        raise DevopsError(404, "Isilon 서버를 찾을 수 없습니다.")
    return s


def detail(db: Session, kind: str, service_id: UUID, hidden: frozenset[UUID] = frozenset()) -> dict[str, Any]:
    names = {c.id: c.name for c in db.query(Cluster.id, Cluster.name).all()}
    meta, settings = _meta_map(db), get_settings(db)
    if kind == "isilon":
        s = get_isilon(db, service_id)
        row = _isilon_row(s, names, meta, hidden, settings)
        snap = _isilon_snapshot(s)
        m = meta.get(("isilon", str(s.id)))
        return {
            "service": row, "settings": settings,
            "edit": {"host": s.host, "port": s.port or 22, "username": s.username, "description": s.description,
                     "has_secret": bool(s.encrypted_password or s.encrypted_private_key),
                     "cluster_ids": list((m.cluster_ids if m else []) or [])},
            "isilon": {
                "collected_at": (snap or {}).get("collected_at"), "connection_ok": (snap or {}).get("connection_ok"),
                "connection_error": (snap or {}).get("connection_error"), "errors": (snap or {}).get("errors") or [],
                "quotas": quota_rows(snap, settings), "exports": export_rows(snap),
                "commands": [{"label": r.get("label"), "ok": r.get("ok"), "error": r.get("error"),
                              "duration_ms": r.get("duration_ms")} for r in (snap or {}).get("results") or []],
            },
        }
    if kind not in COMMON_KINDS:
        raise DevopsError(404, f"알 수 없는 종류: {kind}")
    from app.services.common_services import service as S

    inst = get_common(db, service_id, hidden)
    if inst.service_type != kind:
        raise DevopsError(404, "DevOps 서비스를 찾을 수 없습니다.")
    row = _common_rows(db, hidden, names, meta, only=inst.id)[0]
    ser = S.serialize(db, inst, names)
    return {
        "service": row, "settings": settings,
        "edit": {"host_kind": inst.host_kind, "endpoint_url": inst.endpoint_url, "tls_verify": inst.tls_verify,
                 "cluster_id": ser["cluster_id"], "namespace": inst.namespace, "workload_kind": inst.workload_kind,
                 "workload_name": inst.workload_name, "ssh_host": inst.ssh_host, "ssh_port": inst.ssh_port,
                 "container_name": inst.container_name, "description": inst.description, "watch_enabled": inst.watch_enabled,
                 "credentials": ser["credentials"], "cluster_ids": [lk["cluster_id"] for lk in ser["links"]]},
        "common": {
            "config": S.latest_config(db, inst)["components"],
            "changes": S.list_changes(db, inst, 30),
            "runs": S.list_runs(db, inst, 10),
            "last_error": inst.last_error,
        },
    }


# ── 등록·수정·삭제 ────────────────────────────────────────────────────────────

def save(db: Session, kind: str, body: dict[str, Any], actor: str, service_id: Optional[UUID] = None) -> str:
    """종류별 본체(공통 서비스 인스턴스 / Isilon 서버) + 메타를 한 번에 저장하고 id 를 돌려준다."""
    if kind == "isilon":
        from app.services.secret_box import encrypt as encrypt_secret

        name, host = (body.get("name") or "").strip(), (body.get("host") or "").strip()
        if not name or not host:
            raise DevopsError(422, "이름과 호스트가 필요합니다.")
        dup = db.query(IsilonServer.id).filter(IsilonServer.name == name,
                                               IsilonServer.id != (service_id or UUID(int=0))).first()
        if dup:
            raise DevopsError(409, "같은 이름의 Isilon 서버가 있습니다.")
        s = get_isilon(db, service_id) if service_id else IsilonServer(status="unknown")
        s.name, s.host = name[:100], host[:255]
        s.port = int(body.get("port") or 22)
        s.username = (body.get("username") or "root").strip()[:100]
        s.description = (body.get("description") or "").strip()[:500] or None
        if body.get("secret"):
            s.encrypted_password = encrypt_secret(body["secret"])
        if service_id is None:
            db.add(s)
        db.flush()
        save_meta(db, "isilon", s.id, body.get("owner"), body.get("cluster_ids") or [], actor)
        db.commit()
        return str(s.id)
    if kind not in COMMON_KINDS:
        raise DevopsError(422, f"알 수 없는 종류: {kind}")
    from app.services.common_services import service as S

    creds = []
    if body.get("username") or body.get("secret"):
        creds.append({"purpose": "app_api", "auth_type": "token" if kind in ("argocd", "jenkins") else "password",
                      "username": body.get("username"), "secret": body.get("secret")})
    if body.get("host_kind") == "podman" and (body.get("ssh_username") or body.get("ssh_secret")):
        creds.append({"purpose": "ssh", "auth_type": "password", "username": body.get("ssh_username"),
                      "secret": body.get("ssh_secret")})
    data = {k: body.get(k) for k in ("name", "description", "endpoint_url", "tls_verify", "host_kind", "cluster_id",
                                     "namespace", "workload_kind", "workload_name", "ssh_host", "ssh_port",
                                     "container_name", "watch_enabled") if k in body}
    data.update(service_type=kind, credentials=creds,
                links=[{"cluster_id": c} for c in body.get("cluster_ids") or []])
    if service_id is not None:
        cur = get_common(db, service_id, frozenset())
        data.setdefault("params", cur.params)
    try:
        inst = S.save_instance(db, data, actor, service_id)
    except S.CommonServiceError as exc:
        db.rollback()
        raise DevopsError(exc.status, exc.detail) from exc
    save_meta(db, kind, inst.id, body.get("owner"), None, actor)
    db.commit()
    return str(inst.id)


def delete(db: Session, kind: str, service_id: UUID, hidden: frozenset[UUID] = frozenset()) -> str:
    if kind == "isilon":
        s = get_isilon(db, service_id)
        name = s.name
        db.delete(s)
    else:
        inst = get_common(db, service_id, hidden)
        name = inst.name
        db.delete(inst)
    delete_meta(db, kind, service_id)
    db.commit()
    return name


# ── Isilon 지금 수집(SSE) ─────────────────────────────────────────────────────

def collect_isilon(db: Session, server: IsilonServer, log: Callable[[str, str], None]) -> dict[str, Any]:
    """``collect_nfs_snapshot`` 과 같은 수집(SSH 세션 1개·직렬·읽기 전용 명령)을 명령마다 로그를 남기며 한다.
    결과는 같은 캐시에 넣어 Isilon NFS 화면과 공유하고 서버 연결 상태를 갱신한다."""
    import paramiko

    from app.services import isilon_service as I
    from app.services import ssh_runner

    commands = I.effective_commands(db, server)
    snap: dict[str, Any] = {
        "server": {"id": str(server.id), "name": server.name, "host": server.host},
        "collected_at": datetime.utcnow().isoformat() + "Z", "from_cache": False,
        "connection_ok": False, "connection_error": None, "results": [], "errors": [],
    }
    target = I.resolve_target(server)
    if not target.password and not target.private_key:
        snap["connection_error"] = "저장된 자격증명이 없습니다. 편집에서 비밀번호를 등록하세요."
        log("error", snap["connection_error"])
    else:
        client = None
        log("info", f"{server.username or 'root'}@{server.host}:{server.port or 22} SSH 연결")
        try:
            client = ssh_runner._build_client(target, I.CONNECT_TIMEOUT)
            snap["connection_ok"] = True
            log("info", f"연결됨 — 명령 {len(commands)}개 차례로 실행(읽기 전용)")
            for cmd in commands:
                t0 = time.monotonic()
                res = I._run_one(client, cmd)
                snap["results"].append(res)
                ms = int((time.monotonic() - t0) * 1000)
                if res.get("error"):
                    snap["errors"].append(f"{cmd.label}: {res['error']}")
                    log("error", f"{cmd.label} 실패 ({ms}ms): {str(res['error'])[:200]}")
                else:
                    log("info", f"{cmd.label} 완료 ({ms}ms)")
        except paramiko.AuthenticationException as e:
            snap["connection_error"] = f"인증 실패: {str(e)[:150]}"
        except Exception as e:  # noqa: BLE001
            snap["connection_error"] = f"연결 실패: {str(e)[:200]}"
        finally:
            if client is not None:
                try:
                    client.close()
                except Exception:  # noqa: BLE001
                    pass
        if snap["connection_error"]:
            log("error", snap["connection_error"])
    I._cache_put(str(server.id), snap)
    server.status = "online" if snap["connection_ok"] else "offline"
    server.last_checked = datetime.utcnow()
    db.commit()
    settings = get_settings(db)
    quotas = quota_rows(snap, settings)
    bad = [q for q in quotas if q["level"] != "ok"]
    if quotas:
        log("warn" if bad else "info", f"쿼터 {len(quotas)}개 — 임계치({settings['quota_warn']}%) 넘은 경로 {len(bad)}개")
    return {"ok": snap["connection_ok"] and not snap["errors"], "connection_ok": snap["connection_ok"],
            "errors": snap["errors"], "quotas": len(quotas), "over": len(bad)}
