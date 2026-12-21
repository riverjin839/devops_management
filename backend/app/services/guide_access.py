"""문서(WorkGuide) 가시 범위 — 테넌트 범위(``tenant_scope``) 위에 공개 범위(D-287)를 더한다.

문서를 읽는 모든 길목(목록·검색·RAG·문서 색인·차트메이커·내보내기)은 ``filter_visible`` 을 거친다.
``visibility='private'`` 은 소유자(``created_by``)와 admin 만 보고, ``show_author=False`` 면 소유자·admin 이 아닌
사람에게 작성자를 가린다.
"""
from __future__ import annotations

from typing import Optional

from app.models.work_guide import WorkGuide
from app.services.tenant_scope import TenantScope

# 문서 유형(D-286) — 화면 라벨은 frontend components/documents/docAxes.ts
DOC_TYPES = ("sop", "history", "incident", "ops", "design", "meeting", "etc")
VISIBILITIES = ("shared", "private")


def filter_visible(scope: TenantScope, query):
    query = scope.apply(query, WorkGuide.tenant_id)
    if scope.is_admin:
        return query
    cond = WorkGuide.visibility != "private"
    if scope.username:
        cond = cond | (WorkGuide.created_by == scope.username)
    return query.filter(cond)


def is_owner(scope: TenantScope, guide) -> bool:
    return scope.is_admin or (bool(scope.username) and guide.created_by == scope.username)


def can_see(scope: TenantScope, guide) -> bool:
    if not scope.visible(guide.tenant_id):
        return False
    return guide.visibility != "private" or is_owner(scope, guide)


def shown_author(scope: TenantScope, guide) -> Optional[str]:
    """보여 줄 작성자 — 가린 경우 None."""
    if guide.show_author is False and not is_owner(scope, guide):
        return None
    return guide.author or guide.created_by
