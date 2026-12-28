"""MCP 도구 공통 — 도구 정의·오류·클러스터 해석."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Cluster
from app.models.user import User
from app.services.cluster_access import has_cluster_access

AREAS = {"inspect": "운영 점검", "monitor": "운영 모니터링", "respond": "운영 대응", "work": "운영 작업"}
CLUSTER = {"type": "string", "description": "클러스터 이름 또는 ID (list_clusters 결과)"}


class ToolError(Exception):
    pass


@dataclass(frozen=True)
class Tool:
    area: str
    description: str
    schema: dict[str, Any]
    run: Callable[[Session, User, dict[str, Any]], Any]
    write: bool = False


def schema(required: tuple[str, ...] = (), **props: dict[str, Any]) -> dict[str, Any]:
    return {"type": "object", "properties": props, **({"required": list(required)} if required else {})}


def visible_clusters(db: Session, user: User) -> list[Cluster]:
    return [c for c in db.query(Cluster).order_by(Cluster.name).all() if has_cluster_access(db, user, c.id, "read")]


def cluster_of(db: Session, user: User, ref: Any, level: str = "read") -> Cluster:
    ref = str(ref or "").strip()
    if not ref:
        raise ToolError("cluster 가 필요합니다")
    try:
        c = db.query(Cluster).filter(Cluster.id == UUID(ref)).first()
    except ValueError:
        c = db.query(Cluster).filter(Cluster.name == ref).first()
    if c is None or not has_cluster_access(db, user, c.id, "read"):
        raise ToolError(f"클러스터 {ref} 를 찾을 수 없거나 볼 권한이 없습니다")
    if level != "read" and not has_cluster_access(db, user, c.id, level):
        raise ToolError(f"클러스터 {c.name} 에서 실행할 권한이 없습니다")
    return c


def text_arg(args: dict[str, Any], key: str) -> str:
    v = str(args.get(key) or "").strip()
    if not v:
        raise ToolError(f"{key} 가 필요합니다")
    return v


def int_arg(args: dict[str, Any], key: str, default: int, lo: int, hi: int) -> int:
    v = args.get(key)
    return min(max(int(default if v is None else v), lo), hi)
