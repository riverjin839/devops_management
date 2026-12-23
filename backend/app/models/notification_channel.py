"""알림 채널(Slack·Email·Webhook·K8sEvent)과 발송 이력."""
import enum
import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class NotificationChannelType(str, enum.Enum):
    slack = "slack"
    email = "email"
    webhook = "webhook"
    k8s_event = "k8s_event"


class NotificationChannel(Base):
    """Slack/Email/Webhook/K8sEvent 알림 채널 정의."""

    __tablename__ = "notification_channels"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    channel_type = Column(Enum(NotificationChannelType), nullable=False)

    enabled = Column(Boolean, default=True, nullable=False)

    # 필터 — 어떤 클러스터/심각도일 때 발송할지.
    cluster_id = Column(UUID(as_uuid=True), ForeignKey("clusters.id"), nullable=True)
    min_severity = Column(String(20), default="warning")  # warning | critical

    config = Column(JSONB, nullable=True)
    # slack: {"webhook_url": "..."}
    # email: {"smtp_host": "...", "to": ["..."]}
    # webhook: {"url": "...", "headers": {...}}
    # k8s_event: {"namespace": "k8s-monitor"}

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def __repr__(self) -> str:
        return f"<NotificationChannel(name={self.name}, type={self.channel_type})>"


class NotificationLog(Base):
    """알림 발송 이력."""

    __tablename__ = "notification_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    channel_id = Column(
        UUID(as_uuid=True),
        ForeignKey("notification_channels.id"),
        nullable=True,
    )
    status = Column(String(20), nullable=False)  # sent | failed | skipped
    subject = Column(String(500), nullable=True)
    body = Column(Text, nullable=True)
    error = Column(Text, nullable=True)
    sent_at = Column(DateTime, default=datetime.utcnow)

    def __repr__(self) -> str:
        return f"<NotificationLog(channel_id={self.channel_id}, status={self.status})>"
