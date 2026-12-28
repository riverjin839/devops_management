"""메트릭·읽기 명령 입력값 — 화면 저장과 GitLab 가져오기가 함께 쓴다."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from app.services.node_metrics import commands as C
from app.services.node_metrics import formula as F


class MetricField(BaseModel):
    name: str = Field(..., max_length=32)
    line: str = Field(default="", max_length=200)
    word: int = Field(default=1, ge=0, le=500)
    sep: str = Field(default="", max_length=8)


class MetricInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    area: str
    source_key: str = Field(..., max_length=64)
    per_line: Optional[int] = Field(default=None, ge=1, le=500)
    fields: list[MetricField] = Field(..., min_length=1, max_length=20)
    formula: str = Field(..., max_length=F.FORMULA_MAX)
    unit: str = Field(default="", max_length=16)
    direction: Literal["gte", "lte"] = "gte"
    warn: Optional[float] = Field(default=None, allow_inf_nan=False)
    crit: Optional[float] = Field(default=None, allow_inf_nan=False)
    alert: bool = True
    in_table: bool = False
    enabled: bool = True
    description: str = Field(default="", max_length=1000)


class SourceInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    command: str = Field(..., max_length=C.COMMAND_MAX)
    description: str = Field(default="", max_length=1000)
