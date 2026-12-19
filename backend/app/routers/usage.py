"""화면 사용량 — 방문 기록(누구나)과 화면별 집계(admin)."""
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.screen_visit import ScreenVisit
from app.models.user import User

router = APIRouter(prefix="/usage", tags=["usage"])


class VisitIn(BaseModel):
    screen: str = Field(min_length=1, max_length=200, pattern=r"^/")


class ScreenUsage(BaseModel):
    screen: str
    visits: int
    users: int
    last_visited_at: datetime


class UsageReport(BaseModel):
    # 첫 기록 시각 — 기간보다 늦게 시작했으면 「방문 0」 이 아직 판정 근거가 못 된다(화면이 「측정 중」 으로 보인다).
    since: Optional[datetime]
    screens: list[ScreenUsage]


@router.post("/visits", status_code=204)
def record_visit(payload: VisitIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.add(ScreenVisit(user_id=user.id, screen=payload.screen))
    db.commit()


@router.get("/screens", response_model=UsageReport)
def screen_usage(
    days: int = Query(14, ge=1, le=365),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    since = datetime.utcnow() - timedelta(days=days)
    rows = (
        db.query(
            ScreenVisit.screen,
            func.count(ScreenVisit.id),
            func.count(func.distinct(ScreenVisit.user_id)),
            func.max(ScreenVisit.visited_at),
        )
        .filter(ScreenVisit.visited_at >= since)
        .group_by(ScreenVisit.screen)
        .order_by(func.count(ScreenVisit.id).desc())
        .all()
    )
    return UsageReport(
        since=db.query(func.min(ScreenVisit.visited_at)).scalar(),
        screens=[ScreenUsage(screen=s, visits=v, users=u, last_visited_at=t) for s, v, u, t in rows],
    )
