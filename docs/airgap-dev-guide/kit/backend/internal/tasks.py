from internal.core import SessionLocal, celery_app
from internal.models import AssetNote


@celery_app.task(name="internal.tasks.count_asset_notes")
def count_asset_notes() -> int:
    with SessionLocal() as db:
        return db.query(AssetNote).count()
