"""사내 Celery 진입점 — celery -A internal.celery_app worker|beat"""
from celery.schedules import crontab

from internal import tasks  # noqa: F401 — 태스크 등록
from internal.core import celery_app

celery_app.conf.beat_schedule["internal-asset-note-count"] = {
    "task": "internal.tasks.count_asset_notes",
    "schedule": crontab(hour=6, minute=17),
}
