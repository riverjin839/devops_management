from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.playbook import PlaybookRunRequest

# ansible 모듈 FQCN 또는 짧은 이름(ansible.builtin.systemd · systemd). 공백·옵션 문자는 막는다.
MODULE_PATTERN = r"^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$"


class AnsiblePreset(BaseModel):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(min_length=1, max_length=60)
    module: str = Field(max_length=100, pattern=MODULE_PATTERN)
    args: str = Field(default="", max_length=4000)
    become: bool = False


class AnsibleConsoleSettings(BaseModel):
    read_modules: list[str]
    presets: list[AnsiblePreset]
    timeout_seconds: int


class AnsiblePresetsUpdate(BaseModel):
    presets: list[AnsiblePreset] = Field(max_length=100)


class AnsibleConsoleSettingsUpdate(BaseModel):
    """관리자 전용 — 조회 모듈 목록(확인 없이 실행)·제한 시간."""
    read_modules: Optional[list[str]] = Field(default=None, max_length=200)
    timeout_seconds: Optional[int] = Field(default=None, ge=10, le=3600)


class AdhocRunRequest(PlaybookRunRequest):
    """접속 정보(저장 안 함)·limit·check_mode 는 플레이북 실행 요청과 같다(``tags`` 는 쓰지 않는다)."""
    module: str = Field(max_length=100, pattern=MODULE_PATTERN)
    args: str = Field(default="", max_length=4000)


class AdhocRunStartResponse(BaseModel):
    run_id: UUID
    status: str


class AdhocRunEntry(BaseModel):
    id: UUID
    cluster_id: UUID
    module: str
    args: Optional[str] = None
    target: Optional[str] = None
    become: bool = False
    check_mode: bool = False
    inventory_name: Optional[str] = None
    status: str
    triggered_by_username: Optional[str] = None
    message: Optional[str] = None
    stats: Optional[dict[str, Any]] = None
    raw_output: Optional[str] = None
    duration_ms: int = 0
    started_at: datetime
    finished_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class AdhocRunListResponse(BaseModel):
    data: list[AdhocRunEntry]


class AdhocRunProgress(AdhocRunEntry):
    finished: bool
    cancel_requested: bool = False
    cancelled_by: Optional[str] = None
    log_lines: list[list[Any]] = []
    next: int = 0
