"""문서 허브 고도화(D-283~D-288) 스키마 — 설정·템플릿·버전·댓글·AI 정리·작업."""
from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class DocHubSettings(BaseModel):
    # draw.io 편집기 주소(폐쇄망 자체 호스팅 — 예: https://drawio.corp.local). 비우면 편집 대신 파일 가져오기만.
    drawio_url: str = Field("", max_length=500)
    # 사내 메신저(CUBE 등) 알림 — 알림 채널(Webhook·Slack) id. 비우면 보내지 않는다.
    notify_channel_id: Optional[UUID] = None
    # 어떤 일에 알릴지
    notify_on_approve: bool = True
    notify_on_incident: bool = True
