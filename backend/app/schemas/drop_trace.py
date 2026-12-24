from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.tcpdump import TcpdumpSshAuth, TcpdumpTestIn


class DropTraceSettings(BaseModel):
    kernel_source: Literal["auto", "pod", "ssh", "off"]
    kernel_nodes: Literal["arrived", "all"]
    max_sec: int = Field(ge=40, le=120)
    pwru_image: str = Field(min_length=1, max_length=300, pattern=r"^[\w][\w./:@-]*$")
    pod_namespace: str = Field(max_length=63, pattern=r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
    cilium_namespace: str = Field(max_length=63, pattern=r"^[a-z0-9]([a-z0-9-]*[a-z0-9])?$")
    cilium_daemonset: str = Field(max_length=253, pattern=r"^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$")
    tcpdump_cmd: str = Field(max_length=500)
    cilium_cmd: str = Field(max_length=500)
    pwru_cmd: str = Field(max_length=500)
    nstat_cmd: str = Field(max_length=500)


class DropTraceNodeIn(BaseModel):
    name: str = Field(min_length=1, max_length=253)
    host: str = Field(min_length=1, max_length=253)
    iface: str = Field(default="any", pattern=r"^[A-Za-z0-9_.:@-]{1,40}$")


class DropTraceRequest(TcpdumpSshAuth):
    """캡처 설정을 이어받는다 — ``sports`` 는 유실로 판정된 호출의 출발 포트."""
    cluster_id: UUID
    test: TcpdumpTestIn
    sender_host: str = Field(min_length=1, max_length=253)
    sports: list[int] = Field(min_length=1, max_length=3)
    nodes: list[DropTraceNodeIn] = Field(default_factory=list, max_length=12)
    max_nodes: int = Field(default=50, ge=1, le=50)


class DropTraceRunSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    status: str
    target: str
    client_ip: str
    verdict: Optional[dict[str, Any]] = None
    error: Optional[str] = None
    actor: Optional[str] = None
    started_at: datetime
    finished_at: Optional[datetime] = None


class DropTraceRunDetail(DropTraceRunSummary):
    result: dict[str, Any]
