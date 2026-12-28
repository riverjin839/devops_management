from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field

_KIND = "^(안내|점검|장애)$"


class NoticeCreate(BaseModel):
    kind: str = Field(default="안내", pattern=_KIND)
    title: str = Field(..., min_length=1, max_length=200)
    content: Optional[str] = None
    target: Optional[str] = Field(None, max_length=60)
    pinned: bool = False


class NoticeUpdate(BaseModel):
    kind: Optional[str] = Field(None, pattern=_KIND)
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    content: Optional[str] = None
    target: Optional[str] = Field(None, max_length=60)
    pinned: Optional[bool] = None


class NoticeResponse(BaseModel):
    id: str
    kind: str
    title: str
    content: Optional[str] = None
    target: Optional[str] = None
    pinned: bool
    author: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
