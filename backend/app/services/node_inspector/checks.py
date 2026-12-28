"""검사 정의 로드 — 공통 행 + 클러스터 재정의 병합, 직렬화.

같은 ``check_id`` 에 클러스터 행이 있으면 그 클러스터에서는 클러스터 행만 쓴다(OS 파라미터 감시 규칙과 같은 규칙).
"""
from __future__ import annotations

import json
import re as _re
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.node_inspector import NodeInspectCheck
from app.services.cdp_checks import GROUP as CDP_GROUP
from app.services.node_param_watch.rules import valid_param_name

MODES = ("regular", "prejoin", "preupgrade")


def serialize(c: NodeInspectCheck, *, overridden: bool = False) -> dict[str, Any]:
    return {
        "id": str(c.id), "check_id": c.check_id, "cluster_id": str(c.cluster_id) if c.cluster_id else None,
        "origin": c.origin, "group": c.group, "scope": c.scope, "sources": list(c.sources or []), "fact": c.fact,
        "command": c.command, "extract": c.extract, "op": c.op, "expected": c.expected, "params": dict(c.params or {}),
        "severity": c.severity, "node_glob": c.node_glob, "modes": list(c.modes or []), "enabled": bool(c.enabled),
        "title": c.title, "msg_pass": c.msg_pass, "msg_fail": c.msg_fail, "remediation": dict(c.remediation or {}),
        "sort_order": c.sort_order or 0, "overrides_common": overridden,
        "updated_by": c.updated_by, "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


def load_checks(db: Session, cluster_id: UUID) -> list[dict[str, Any]]:
    """이 클러스터에 적용되는 정의 전부(꺼진 것 포함) — 정렬 순."""
    rows = (
        db.query(NodeInspectCheck)
        .filter((NodeInspectCheck.cluster_id.is_(None)) | (NodeInspectCheck.cluster_id == cluster_id))
        .all()
    )
    common = {r.check_id: r for r in rows if r.cluster_id is None}
    scoped = {r.check_id: r for r in rows if r.cluster_id is not None}
    out = [serialize(r) for cid, r in common.items() if cid not in scoped]
    out += [serialize(r, overridden=cid in common) for cid, r in scoped.items()]
    out.sort(key=lambda c: (c["sort_order"], c["check_id"]))
    return out


def select_for_run(checks: list[dict[str, Any]], mode: str, groups: Optional[list[str]] = None,
                   check_ids: Optional[list[str]] = None) -> list[dict[str, Any]]:
    """실행에 쓸 정의 — 켜져 있고, 모드에 해당하고, 고른 그룹·검사에 드는 것. CDP 그룹은 고를 때만 든다(D-341)."""
    out = []
    for c in checks:
        if not c["enabled"]:
            continue
        if c["modes"] and mode not in c["modes"]:
            continue
        if groups and c["group"] not in groups:
            continue
        if c["group"] == CDP_GROUP and not groups and not check_ids:
            continue
        if check_ids and c["check_id"] not in check_ids:
            continue
        out.append(c)
    return out


# ── 검사 관리(정의 검증·저장) ────────────────────────────────────────────────
#
# 권한: 공통 행 = admin, 클러스터 행(재정의·클러스터 전용 검사) = 그 클러스터 operate.
# SSH 명령(``command``)을 정하거나 보는 것은 관리자만 — 실제로 노드에 나가는 명령이라 실행 로그의 cmd 줄과 같은 규칙.
# 기본 검사(builtin·sysctl_rule)는 무엇을 어떻게 읽는지(사실 경로·명령·파서·범위·연산자)가 고정이고,
# 기준값·심각도·대상·모드·문장·조치·켜기/끄기만 바꾼다. 다르게 읽어야 하면 직접 추가 검사를 만들고 기본 검사를 끈다.


SCOPES = ("local", "cross")
SEVERITIES = ("warn", "fail")
OPS = ("eq", "ne", "gte", "lte", "in", "regex", "empty", "nonempty", "majority", "glob_deny")
OPS_NEED_EXPECTED = ("eq", "ne", "gte", "lte", "in", "regex")
FAIL_OPS = ("eq", "ne", "gte", "lte")
API_KEYS = ("kubelet", "runtime", "kernel", "os_image", "kube_proxy", "arch", "internal_ip", "ready", "group")
AGENT_KEYS = ("version", "state", "host_ip")
LOCKED_FIELDS = ("fact", "command", "extract", "scope", "op", "group")
EDITABLE_FIELDS = ("group", "scope", "fact", "command", "extract", "op", "expected", "params", "severity", "node_glob",
                   "modes", "enabled", "title", "msg_pass", "msg_fail", "remediation", "sort_order")
CHECK_ID_RE = _re.compile(r"^[a-z0-9_]+(\.[a-z0-9_]+){1,3}$")
GROUP_RE = _re.compile(r"^[a-z0-9_]{1,32}$")
RESERVED_IDS = ("inspector.ran",)


class CheckError(Exception):
    """저장할 수 없는 정의 — ``errors`` = {필드: 사유}."""

    def __init__(self, errors: dict[str, str], status: int = 422) -> None:
        super().__init__("; ".join(f"{k}: {v}" for k, v in errors.items()))
        self.errors = errors
        self.status = status


def sources_of(fact: str) -> list[str]:
    head = (fact or "").split(":", 1)[0].split(".", 1)[0]
    return {"api": ["api"], "agent": ["agent"], "sysctl": ["agent"], "ssh": ["ssh"]}.get(head, [])


def is_builtin(defn: dict[str, Any]) -> bool:
    return defn.get("origin") in ("builtin", "sysctl_rule")


def _str_list(v: Any, field: str, errors: dict[str, str], *, max_items: int = 50, max_len: int = 1000) -> list[str]:
    if v is None:
        return []
    if not isinstance(v, list) or not all(isinstance(x, str) for x in v):
        errors[field] = "문자열 목록이어야 합니다"
        return []
    if len(v) > max_items or any(len(x) > max_len for x in v):
        errors[field] = f"최대 {max_items:,}개, 항목당 {max_len:,}자"
    return [x for x in v if x.strip()]


def validate(defn: dict[str, Any]) -> dict[str, str]:
    """완성된 정의(병합 뒤) 검증 → {필드: 사유}. 비면 저장할 수 있다. 쓰기·변경 명령은 여기서 거부한다."""
    from app.services.node_inspector import script as S
    from app.services.node_inspector import ssh_parse as P

    errors: dict[str, str] = {}
    cid = defn.get("check_id") or ""
    if not CHECK_ID_RE.match(cid) or len(cid) > 64:
        errors["check_id"] = "소문자·숫자·밑줄을 점으로 이은 형식 (예: os.my_check, 64자 이내)"
    elif cid in RESERVED_IDS:
        errors["check_id"] = "예약된 id 입니다"
    if not GROUP_RE.match(defn.get("group") or ""):
        errors["group"] = "소문자·숫자·밑줄 32자 이내 (예: os, disk, name)"
    scope, op = defn.get("scope"), defn.get("op")
    if scope not in SCOPES:
        errors["scope"] = "local(노드 단독) 또는 cross(노드 간) 중 하나"
    if op not in OPS:
        errors["op"] = f"{' · '.join(OPS)} 중 하나"
    elif (op == "majority") != (scope == "cross"):
        errors["op"] = "노드 간(cross) 검사는 그룹 다수결(majority)만, 다수결은 노드 간 검사에서만 씁니다"
    expected = defn.get("expected")
    if op in OPS_NEED_EXPECTED and not (expected or "").strip():
        errors["expected"] = "기준값을 넣으세요"
    elif op == "regex":
        try:
            _re.compile(expected or "")
        except _re.error as e:
            errors["expected"] = f"정규식 오류: {e}"
    elif op in ("gte", "lte"):
        try:
            float(str(expected).split()[0])
        except (ValueError, IndexError):
            errors["expected"] = "숫자 기준값이어야 합니다"
    if expected is not None and len(str(expected)) > 500:
        errors["expected"] = "500자 이내"
    if defn.get("severity") not in SEVERITIES:
        errors["severity"] = "warn(경고) 또는 fail(실패)"
    modes = defn.get("modes") or []
    if not isinstance(modes, list) or any(m not in MODES for m in modes):
        errors["modes"] = f"{' · '.join(MODES)} 중에서"
    glob = defn.get("node_glob")
    if glob is not None and len(str(glob)) > 500:
        errors["node_glob"] = "500자 이내"
    for f, mx in (("title", 300), ("msg_pass", 500), ("msg_fail", 500)):
        v = defn.get(f)
        if not isinstance(v, str) or not v.strip():
            errors[f] = "비울 수 없습니다"
        elif len(v) > mx:
            errors[f] = f"{mx:,}자 이내"

    # 사실 경로 · 명령
    fact = defn.get("fact") or ""
    src = sources_of(fact)
    command = defn.get("command")
    extract = defn.get("extract")
    if not src:
        errors["fact"] = "api.<키> · agent.<키> · sysctl:<파라미터> · ssh.<검사 id> 중 하나"
    elif fact.startswith("api."):
        if fact[4:] not in API_KEYS:
            errors["fact"] = f"K8S API 사실은 {', '.join(API_KEYS)} 중 하나"
    elif fact.startswith("agent."):
        if fact[6:] not in AGENT_KEYS:
            errors["fact"] = f"에이전트 사실은 {', '.join(AGENT_KEYS)} 중 하나"
    elif fact.startswith("sysctl:"):
        if not valid_param_name(fact[7:]):
            errors["fact"] = "sysctl 파라미터 이름이 올바르지 않습니다"
    elif fact != f"ssh.{cid}":
        errors["fact"] = f"SSH 검사의 사실 경로는 ssh.{cid or '<검사 id>'} 입니다"
    if src == ["ssh"]:
        if extract == "clock_offset":
            if command:
                errors["command"] = "시계 차이 검사는 명령 없이 수집기가 직접 잽니다"
        else:
            if not (command or "").strip():
                errors["command"] = "SSH 검사는 조회 명령이 필요합니다"
            elif len(command) > 4000:
                errors["command"] = "4000자 이내"
            else:
                why = S.validate_command(command)
                if why:
                    errors["command"] = "쓰기 명령 포함 — 저장 불가: " + ", ".join(why)
            if extract not in P.PARSERS:
                errors["extract"] = f"출력 해석 방식은 {', '.join(P.PARSERS)} 중 하나"
    else:
        if (command or "").strip():
            errors["command"] = "명령은 SSH 검사(ssh.*)에서만 씁니다"
        if extract:
            errors["extract"] = "출력 해석은 SSH 검사에서만 씁니다"

    params = defn.get("params")
    if params is None:
        params = {}
    if not isinstance(params, dict):
        errors["params"] = "객체여야 합니다"
    else:
        if len(json_dumps(params)) > 8000:
            errors["params"] = "8000자 이내"
        if params.get("fail_op") is not None:
            if params["fail_op"] not in FAIL_OPS:
                errors["params"] = f"실패 기준 연산자는 {' · '.join(FAIL_OPS)} 중 하나"
            elif not str(params.get("fail_expected") or "").strip():
                errors["params"] = "실패 기준값(fail_expected)을 넣으세요"
        for key in S.PARAM_PLACEHOLDERS:
            if key in params:
                _str_list(params[key], "params", errors, max_items=200, max_len=500)
    rem = defn.get("remediation") or {}
    if not isinstance(rem, dict):
        errors["remediation"] = "객체여야 합니다"
    else:
        if rem.get("inline") is not None and (not isinstance(rem["inline"], str) or len(rem["inline"]) > 1000):
            errors["remediation"] = "한 줄 조치는 1000자 이내 문자열"
        for key in ("commands", "persist"):
            _str_list(rem.get(key), "remediation", errors, max_items=20, max_len=2000)
    return errors


def json_dumps(v: Any) -> str:
    return json.dumps(v, ensure_ascii=False, default=str)


def visible(defn: dict[str, Any], *, is_admin: bool) -> dict[str, Any]:
    """화면 응답 — SSH 명령 원문은 관리자만(실행 로그 cmd 줄과 같은 규칙)."""
    out = dict(defn)
    out["has_command"] = bool(defn.get("command"))
    out["locked_fields"] = list(LOCKED_FIELDS) if is_builtin(defn) else []
    if not is_admin:
        out["command"] = None
    return out


def _row(db: Session, check_id: str, cluster_id: Optional[UUID]) -> Optional[NodeInspectCheck]:
    q = db.query(NodeInspectCheck).filter(NodeInspectCheck.check_id == check_id)
    q = q.filter(NodeInspectCheck.cluster_id.is_(None)) if cluster_id is None else q.filter(
        NodeInspectCheck.cluster_id == cluster_id)
    return q.first()


def _clean_patch(patch: dict[str, Any]) -> dict[str, Any]:
    out = {k: v for k, v in patch.items() if k in EDITABLE_FIELDS}
    for k in ("expected", "node_glob", "command"):
        if k in out and isinstance(out[k], str):
            out[k] = out[k].strip() or None
    return out


def _guard_locked(base: dict[str, Any], patch: dict[str, Any]) -> None:
    if not is_builtin(base):
        return
    changed = [f for f in LOCKED_FIELDS if f in patch and patch[f] != base.get(f)]
    if changed:
        raise CheckError({f: "기본 검사에서는 바꿀 수 없습니다 — 직접 추가 검사를 만들고 기본 검사를 끄세요" for f in changed})


def _guard_command(base: Optional[dict[str, Any]], patch: dict[str, Any], is_admin: bool) -> None:
    if is_admin or "command" not in patch:
        return
    if (patch.get("command") or None) != ((base or {}).get("command") or None):
        raise CheckError({"command": "SSH 명령은 관리자만 정할 수 있습니다"}, status=403)


def _finalize(defn: dict[str, Any]) -> dict[str, Any]:
    defn = dict(defn)
    defn["sources"] = sources_of(defn.get("fact") or "")
    defn["params"] = dict(defn.get("params") or {})
    defn["remediation"] = dict(defn.get("remediation") or {})
    defn["modes"] = list(defn.get("modes") or MODES)
    errors = validate(defn)
    if errors:
        raise CheckError(errors)
    return defn


def _apply(row: NodeInspectCheck, defn: dict[str, Any], actor: str) -> None:
    for k in EDITABLE_FIELDS + ("sources",):
        if k in defn:
            setattr(row, k, defn[k])
    row.updated_by = actor


def create(db: Session, payload: dict[str, Any], *, cluster_id: Optional[UUID], actor: str,
           is_admin: bool) -> dict[str, Any]:
    """직접 추가 검사(origin custom). 공통이면 같은 id 가 없어야 하고, 클러스터 전용이면 공통·클러스터 모두에 없어야 한다."""
    cid = (payload.get("check_id") or "").strip()
    if _row(db, cid, None) is not None or (cluster_id and _row(db, cid, cluster_id) is not None):
        raise CheckError({"check_id": "이미 있는 검사 id 입니다"}, status=409)
    if cluster_id is None and _row_any_cluster(db, cid):
        raise CheckError({"check_id": "클러스터 전용 검사에서 쓰는 id 입니다 — 다른 id 를 쓰세요"}, status=409)
    patch = _clean_patch(payload)
    _guard_command(None, patch, is_admin)
    defn = _finalize({"check_id": cid, "origin": "custom", "enabled": True, "params": {}, "remediation": {},
                      "sort_order": 1000, **patch})
    row = NodeInspectCheck(check_id=cid, cluster_id=cluster_id, origin="custom", updated_by=actor)
    _apply(row, defn, actor)
    db.add(row)
    db.commit()
    db.refresh(row)
    return serialize(row)


def _row_any_cluster(db: Session, check_id: str) -> bool:
    return db.query(NodeInspectCheck.id).filter(NodeInspectCheck.check_id == check_id,
                                                NodeInspectCheck.cluster_id.isnot(None)).first() is not None


def update(db: Session, check_id: str, patch: dict[str, Any], *, cluster_id: Optional[UUID], actor: str,
           is_admin: bool) -> tuple[dict[str, Any], dict[str, Any]]:
    """(저장 뒤 정의, 바뀐 필드 {필드: [이전, 이후]}).

    ``cluster_id`` 가 있으면 그 클러스터 행을 고친다 — 없고 공통 행이 있으면 공통 행을 복사해 재정의 행을 만든다.
    """
    patch = _clean_patch(patch)
    common = _row(db, check_id, None)
    row = _row(db, check_id, cluster_id) if cluster_id else common
    if row is None and cluster_id and common is not None:
        base = serialize(common)
        row = NodeInspectCheck(check_id=check_id, cluster_id=cluster_id, origin=common.origin)
        db.add(row)
    elif row is None:
        raise CheckError({"check_id": "검사를 찾을 수 없습니다"}, status=404)
    else:
        base = serialize(row)
    _guard_locked(base, patch)
    _guard_command(base, patch, is_admin)
    defn = _finalize({**base, **patch})
    changes = {k: [base.get(k), defn.get(k)] for k in EDITABLE_FIELDS if base.get(k) != defn.get(k)}
    _apply(row, defn, actor)
    db.commit()
    db.refresh(row)
    return serialize(row, overridden=cluster_id is not None and common is not None), changes


def delete(db: Session, check_id: str, *, cluster_id: Optional[UUID]) -> dict[str, Any]:
    """클러스터 행 삭제 = 재정의 해제(공통으로 되돌림) 또는 클러스터 전용 검사 삭제.
    공통 행은 직접 추가 검사만 지울 수 있다(기본 검사는 끄기만) — 같은 id 의 클러스터 행도 함께 지운다."""
    if cluster_id is not None:
        row = _row(db, check_id, cluster_id)
        if row is None:
            raise CheckError({"check_id": "이 클러스터에 재정의·전용 검사가 없습니다"}, status=404)
        kind = "override" if _row(db, check_id, None) is not None else "custom"
        db.delete(row)
        db.commit()
        return {"deleted": 1, "kind": kind}
    row = _row(db, check_id, None)
    if row is None:
        raise CheckError({"check_id": "검사를 찾을 수 없습니다"}, status=404)
    if is_builtin(serialize(row)):
        raise CheckError({"check_id": "기본 검사는 지울 수 없습니다 — 끄세요"}, status=409)
    n = db.query(NodeInspectCheck).filter(NodeInspectCheck.check_id == check_id).delete(synchronize_session=False)
    db.commit()
    return {"deleted": n, "kind": "custom"}


def reset(db: Session, check_id: str, actor: str) -> dict[str, Any]:
    """기본 검사를 시드 값으로 되돌린다(공통 행). 클러스터 재정의는 그대로 둔다."""
    from app.services.node_inspector.seed import default_spec

    spec = default_spec(check_id)
    row = _row(db, check_id, None)
    if spec is None or row is None:
        raise CheckError({"check_id": "기본 검사가 아닙니다"}, status=404)
    for k, v in spec.items():
        if k not in ("check_id", "cluster_id"):
            setattr(row, k, v)
    row.updated_by = actor
    db.commit()
    db.refresh(row)
    return serialize(row)
