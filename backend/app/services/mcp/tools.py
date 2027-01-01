"""MCP 도구 목록. 토큰 소유자가 볼 수 있는 클러스터만 다루고, 실행 도구는 따로 허용해야 쓸 수 있다.

여기에는 K8S 리소스 조회 도구가 있고 운영 점검·모니터링·대응·작업 도구는 ``ops.py`` 에 있다.
결과는 화면과 같은 서비스에서 나온다. Secret 값은 해시로만 나간다.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.models.k8s_change import K8sResourceChange
from app.models.user import User
from app.services.k8s_audit import service as A
from app.services.k8s_audit.investigate import KINDS as INVESTIGATE_KINDS
from app.services.k8s_changes.compare import read_normalized
from app.services.k8s_changes.relations import SUPPORTED as RESOURCE_KINDS
from app.services.k8s_client_pool import K8sClientError, get_api_client
from app.services.llm.masking import mask_secrets
from app.services.mcp.base import CLUSTER, Tool, ToolError, cluster_of, schema, text_arg, visible_clusters
from app.services.mcp.ops import OPS_TOOLS

_MAX_ACCOUNTS = 200


def list_clusters(db: Session, user: User, _args: dict[str, Any]) -> Any:
    return [{"id": str(c.id), "name": c.name, "status": c.status} for c in visible_clusters(db, user)]


def get_resource(db: Session, user: User, args: dict[str, Any]) -> Any:
    kind = text_arg(args, "kind")
    if kind not in RESOURCE_KINDS:
        raise ToolError(f"kind 는 {', '.join(sorted(RESOURCE_KINDS))} 중 하나입니다")
    c = cluster_of(db, user, args.get("cluster"))
    try:
        body = read_normalized(get_api_client(c), kind, text_arg(args, "namespace"), text_arg(args, "name"))
    except K8sClientError as exc:
        raise ToolError(str(exc)[:300]) from exc
    if body is None:
        raise ToolError("리소스가 없습니다")
    return body


def list_changes(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = cluster_of(db, user, args.get("cluster"))
    hours = min(max(int(args.get("hours") or 24), 1), 24 * 14)
    q = db.query(K8sResourceChange).filter(K8sResourceChange.cluster_id == c.id,
                                           K8sResourceChange.detected_at >= datetime.utcnow() - timedelta(hours=hours))
    if args.get("namespace"):
        q = q.filter(K8sResourceChange.namespace == str(args["namespace"]))
    rows = q.order_by(K8sResourceChange.detected_at.desc()).limit(200).all()
    return [{"kind": r.kind, "namespace": r.namespace, "name": r.name, "action": r.action, "summary": r.summary,
             "manager": r.manager, "detected_at": r.detected_at.isoformat() + "Z"} for r in rows]


def best_practices(db: Session, user: User, args: dict[str, Any]) -> Any:
    out = A.best_practices(db, cluster_of(db, user, args.get("cluster")))
    return {"findings": out["findings"], "passed_count": len(out["passed"]), "errors": out["errors"]}


def upgrade_impact(db: Session, user: User, args: dict[str, Any]) -> Any:
    return A.upgrade(cluster_of(db, user, args.get("cluster")), args.get("target") or None)


def service_path(db: Session, user: User, args: dict[str, Any]) -> Any:
    c = cluster_of(db, user, args.get("cluster"))
    return A.service_path(c, text_arg(args, "kind"), text_arg(args, "namespace"), text_arg(args, "name"))


def relations(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.k8s_changes import resource_relations

    kind = text_arg(args, "kind")
    if kind not in RESOURCE_KINDS:
        raise ToolError(f"kind 는 {', '.join(sorted(RESOURCE_KINDS))} 중 하나입니다")
    c = cluster_of(db, user, args.get("cluster"))
    return resource_relations(c.id, kind, text_arg(args, "namespace"), text_arg(args, "name"), db)["groups"]


def investigate(db: Session, user: User, args: dict[str, Any]) -> Any:
    """근거·발견까지만 준다. 결론은 부르는 쪽 모델이 내므로 PEP 분석기는 부르지 않는다."""
    c = cluster_of(db, user, args.get("cluster"))
    out = A.investigate(db, c, text_arg(args, "kind"), text_arg(args, "namespace"), text_arg(args, "name"))
    # 근거에 로그·이벤트 원문이 들어 있다
    return {"findings": [{**f, "title": mask_secrets(f["title"]), "evidence": mask_secrets(f["evidence"])} for f in out["findings"]],
            "errors": out["material"]["errors"]}


def effective_access(db: Session, user: User, args: dict[str, Any]) -> Any:
    from app.routers.k8s_rbac import get_effective

    c = cluster_of(db, user, args.get("cluster"))
    namespace, name = args.get("namespace"), args.get("name")
    if name and not namespace:
        raise ToolError("name 을 주면 namespace 도 필요합니다")
    out = get_effective(c.id, db)
    labels = {t["key"]: t["label"] for t in out["risk_types"]}

    def row(a: dict[str, Any]) -> dict[str, Any]:
        return {**{k: a[k] for k in ("namespace", "name", "level", "system", "pod_count")},
                "risks": [{"risk": labels[r["key"]], "level": r["level"],
                           "scope": "cluster" if r["cluster"] else r["namespaces"]} for r in a["risks"]]}

    accounts = [a for a in out["service_accounts"] if not namespace or a["namespace"] == namespace]
    if name:
        found = next((a for a in accounts if a["name"] == name), None)
        if found is None:
            raise ToolError(f"ServiceAccount {namespace}/{name} 가 없습니다")
        roles = {r["ref"]: r for r in out["roles"]}
        grants = [{**g, "role_missing": roles[g["role"]]["missing"],
                   "rules": [{k: v for k, v in rule.items() if v and not k.endswith("_risks")} for rule in roles[g["role"]]["rules"]]}
                  for g in found["grants"]]
        return {**row(found), "pods": found["pods"], "grants": grants, "errors": out["errors"]}
    risky = [a for a in accounts if a["level"] != "ok" and not a["system"]]
    return {"accounts": [row(a) for a in risky[:_MAX_ACCOUNTS]], "risky_count": len(risky), "total": len(accounts),
            "system_risky_count": sum(a["level"] != "ok" and a["system"] for a in accounts), "errors": out["errors"]}


_STR = {"type": "string"}
TOOLS: dict[str, Tool] = {
    "list_clusters": Tool("inspect", "볼 수 있는 클러스터 목록", schema(), list_clusters),
    "best_practices": Tool("inspect", "워크로드 권장 설정 점검 결과(위험·주의)", schema(("cluster",), cluster=CLUSTER),
                           best_practices),
    "upgrade_impact": Tool(
        "inspect", "목표 버전까지 올릴 때 제거되는 API 사용(리소스·Helm·실제 호출)·kubelet 버전 차이",
        schema(("cluster",), cluster=CLUSTER,
               target={"type": "string", "description": "예: 1.32 — 비우면 다음 minor"}), upgrade_impact),
    "service_path": Tool(
        "respond", "Ingress·Service 에서 Pod 까지 경로를 구간별로 진단",
        schema(("cluster", "kind", "namespace", "name"), cluster=CLUSTER,
               kind={"type": "string", "enum": ["ingresses", "services"]}, namespace=_STR, name=_STR), service_path),
    "investigate": Tool(
        "respond", "리소스 하나의 이상 근거(파드 상태·Warning 이벤트·로그 오류 줄·경로·최근 7일 변경)를 위험 순으로 모음",
        schema(("cluster", "kind", "namespace", "name"), cluster=CLUSTER,
               kind={"type": "string", "enum": list(INVESTIGATE_KINDS)}, namespace=_STR, name=_STR), investigate),
    "relations": Tool(
        "respond", "리소스와 이어진 리소스(소유자·파드·Service·Ingress·설정·볼륨 등)와 상태",
        schema(("cluster", "kind", "namespace", "name"), cluster=CLUSTER,
               kind={"type": "string", "enum": sorted(RESOURCE_KINDS)}, namespace=_STR, name=_STR), relations),
    "effective_access": Tool(
        "inspect", "ServiceAccount 실효 권한. 위험한 계정 목록, namespace·name 을 주면 그 계정의 바인딩과 규칙",
        schema(("cluster",), cluster=CLUSTER, namespace=_STR, name=_STR), effective_access),
    "get_resource": Tool(
        "work", "리소스 정의(spec). Secret 값은 해시로만 나옵니다",
        schema(("cluster", "kind", "namespace", "name"), cluster=CLUSTER,
               kind={"type": "string", "enum": sorted(RESOURCE_KINDS)}, namespace=_STR, name=_STR), get_resource),
    "list_changes": Tool(
        "work", "최근 리소스 변경 기록(최대 200건)",
        schema(("cluster",), cluster=CLUSTER, namespace=_STR,
               hours={"type": "integer", "minimum": 1, "maximum": 336, "default": 24}), list_changes),
    **OPS_TOOLS,
}
# 이름 → 기본 허용. 실행 도구는 관리자가 켜야 한다.
TOOL_DEFAULTS = {n: not t.write for n, t in TOOLS.items()}


def call(db: Session, user: User, name: str, args: dict[str, Any]) -> Any:
    """도구 실행. 사용자에게 보일 실패는 ``ToolError`` 로 올린다."""
    try:
        return TOOLS[name].run(db, user, args)
    except A.AuditError as exc:
        raise ToolError(str(exc)) from exc
    except HTTPException as exc:
        raise ToolError(str(exc.detail)[:500]) from exc
    except ValidationError as exc:
        raise ToolError("인자가 올바르지 않습니다: " + "; ".join(
            f"{'.'.join(map(str, e['loc']))} {e['msg']}" for e in exc.errors())[:300]) from exc
    except (TypeError, ValueError) as exc:
        raise ToolError(f"인자가 올바르지 않습니다: {str(exc)[:200]}") from exc
