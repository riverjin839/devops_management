"""Jira 연동 라우터 (prefix `/jira`).

- 공통 설정(base_url 등)은 AppSetting key=`jira_integration` (관리자 전용 쓰기).
- 사용자별 PAT 는 `user_jira_credentials` 에 암호화 저장 (secret_box).
- 가져오기는 서버사이드에서 현재 사용자 PAT 로 실행 → work_items upsert (dedup by jira_issue_id).
"""
from __future__ import annotations

import asyncio
import html
import json
import logging
import re
from datetime import datetime
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from typing import Any, Optional
from uuid import UUID

import openpyxl
import xlrd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import PlainTextResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.app_setting import AppSetting
from app.models.tenant import Tenant
from app.models.sprint import Sprint
from app.models.user import User
from app.models.user_jira_credential import UserJiraCredential
from app.models.work_item import WorkItem
from app.schemas.work_item import WorkItemResponse
from app.auth.deps import get_current_user, get_tenant_scope, require_admin, require_operator
from app.services.tenant_scope import TenantScope, work_item_visibility, work_item_visible
from app.services import secret_box
from app.services import audit_logger
from app.services.jira_service import (
    ISSUE_FIELDS, JiraService, map_jira_issue, map_issue_type, parse_jira_dt, KANBAN_TO_CATEGORY,
    PEP_PRIORITY_TO_JIRA, strip_issue_key_prefix, extract_epic_parts,
)
from app.services.confluence_service import ConfluenceService
from app.services.jira_sso_http import (
    CONFLUENCE_VERIFY_PATH, JIRA_VERIFY_PATH, diagnose_products, outbound_client_info,
    sso_login_products,
)
from app.services.jira_sso_service import capture_sso_session
from app.services.sse import Emit, log_evt, noop_emit, step_evt, stream_async_job
from app.schemas.jira import (
    JiraConfig,
    JiraConfigUpdate,
    JiraCredentialStatus,
    JiraCredentialUpdate,
    JiraTestResult,
    JiraSsoLoginRequest,
    JiraSsoLoginResult,
    ConfluenceSearchItem,
    ConfluenceSearchResult,
    ConfluenceLinkRequest,
    ConfluenceSyncResult,
    ConfluencePageInfo,
    ConfluenceChildPage,
    ConfluenceChildPagesResult,
    SsoDiagnoseEntry,
    SsoDiagnoseResult,
    JiraImportRequest,
    JiraImportResult,
    JiraImportItemPreview,
    JiraFieldChange,
    JiraExcelRow,
    JiraExcelImportResult,
    JiraExcelPasteRequest,
    JiraExcelSaveRequest,
    JiraExcelFieldChange,
    JiraExcelSaveItem,
    JiraExcelSaveResult,
    JiraPushRequest,
    JiraPushResult,
    JiraCreateRequest,
    JiraCreateResult,
    JiraDeleteResult,
    JiraUnlinkRequest,
    JiraUnlinkResult,
    JiraRelinkRequest,
    JiraRelinkResult,
    JiraMissingLink,
    JiraVerifyLinksResult,
    WeeklyReport,
    WeeklyReportRequest,
    WeeklyPublishRequest,
    WeeklyPublishResult,
    WeeklyReportSettings,
    ProvisionDefaults,
    ProvisionRequest,
    ProvisionResult,
    JiraIssueLookupItem,
    JiraIssueLookupResult,
    AssignableUser,
)
from app.services import weekly_report_service
from app.services.user_settings import get_user_setting, set_user_setting
# 업무 삭제 권한 규칙(등록자/담당자/admin)을 게시판과 동일하게 적용하기 위해 재사용.
from app.routers.work_items import _assert_ownership as _assert_work_item_ownership
from app.services.number_format import fmt_num

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/jira", tags=["jira"])

JIRA_SETTINGS_KEY = "jira_integration"
DEFAULT_JIRA_SETTINGS = {
    "base_url": "",
    "enabled": False,
    "verify_tls": True,
    "default_project_key": None,
    # 같은 IdP 로 SSO 연동되는 Confluence Base URL (선택) — 설정 시 SSO 폼 로그인이
    # Jira 와 Confluence 세션을 한 번에 캡처한다.
    "confluence_base_url": "",
    # IdP 로그인 페이지 URL (선택) — 자동 탐색 실패 시 지정. 예:
    # https://login.example.com/sso/am/jira/login.jsp
    "sso_login_url": "",
    # IdP 로그인 폼의 계정 필드명 (선택) — 자동 추정 실패 시 지정 (예: empnum).
    "sso_username_field": "",
    # Jira Epic Link 커스텀 필드 ID (선택, 예: customfield_10008) — 주간보고 진척률의
    # Epic 축을 채운다. Server/DC 는 Epic Link 가 커스텀 필드라 인스턴스마다 ID 가 다르다.
    "jira_epic_field": "",
    # Jira Sprint 커스텀 필드 ID (선택, 예: customfield_10007) — 가져오기 시 work_item.sprint_id
    # 를 이름으로 매칭한다. Epic Link 와 마찬가지로 Server/DC 는 인스턴스마다 필드 ID 가 다르다.
    "jira_sprint_field": "",
    # Jira "Epic Name" 커스텀 필드 ID (선택, 예: customfield_10011) — Epic Link 와는 별개로,
    # Server/DC classic 프로젝트가 Epic 이슈 **생성** 시 필수로 요구하는 짧은 이름 필드.
    # 미설정이면 Epic 생성 시 이 필드를 보내지 않는다(프로젝트가 요구하면 400 으로 실패).
    "jira_epic_name_field": "",
}


_ITEM_NOT_FOUND = "업무를 찾을 수 없습니다."


def _get_visible_item(db: Session, scope: TenantScope, item_id) -> WorkItem:
    """업무 1건 조회 + 테넌트 가시성 — 안 보이는 업무는 없는 업무와 **같은 404** 로 숨긴다
    (존재 여부가 새지 않게 메시지도 동일)."""
    item = db.query(WorkItem).filter(WorkItem.id == item_id).first()
    if not item or not work_item_visible(scope, db, item):
        raise HTTPException(status_code=404, detail=_ITEM_NOT_FOUND)
    return item


def _get_config(db: Session) -> dict:
    row = db.query(AppSetting).filter(AppSetting.key == JIRA_SETTINGS_KEY).first()
    value = dict(DEFAULT_JIRA_SETTINGS)
    if row and isinstance(row.value, dict):
        value.update(row.value)
    return value


def _build_assignee_resolver(db: Session, *, self_name: Optional[str] = None):
    """Jira 담당자(assignee 필드 dict) → PEP 담당자 이름 해석기.

    매칭 우선순위:
      1. `self_name` — 호출부가 "이 검색은 로그인 사용자 자신"(scope=me,
         `assignee = currentUser()`)임을 이미 알 때 넘긴다. Jira 쪽 표시명이 어떻게
         생겼든(회사명 접미사 등) 신원이 이미 확정돼 있으므로 문자열 매칭을 아예
         건너뛰고 그대로 쓴다.
      2. Jira `emailAddress` ↔ 담당자 명부(users 테이블) `email` — 이름은 동명이인이 있을
         수 있지만 이메일은 고유하므로, Jira 가 이메일을 노출하는 인스턴스에서는 표시명
         표기와 무관하게 안전하게 매칭된다.
      3. displayName 전체 문자열 정확 매칭(대소문자 무시) — 회사명이 안 붙는 인스턴스 호환.
      4. 첫 토큰(공백 앞부분) 매칭 — Jira 표시명이 "이름 회사명" 형태인 가장 흔한 케이스
         (Excel 가져오기 `_match_excel_assignee` 와 동일 전략).
      5. 전부 실패하면 Jira 원본 표시명 그대로.
    """
    try:
        registry = db.query(User.display_name, User.email).filter(
            User.display_name.isnot(None),
        ).all()
    except Exception:  # noqa: BLE001
        registry = []
    by_lower: dict[str, str] = {}
    by_email: dict[str, str] = {}
    for display_name, email in registry:
        name = str(display_name or "").strip()
        if not name:
            continue
        by_lower[name.lower()] = name
        email_s = str(email or "").strip().lower()
        if email_s:
            by_email[email_s] = name

    def _resolve(assignee_obj: dict) -> str:
        if self_name:
            return self_name
        jira_name = str(assignee_obj.get("displayName") or assignee_obj.get("name") or "").strip()
        email = str(assignee_obj.get("emailAddress") or "").strip().lower()
        if email and email in by_email:
            return by_email[email]
        if not jira_name:
            return jira_name
        if jira_name.lower() in by_lower:
            return by_lower[jira_name.lower()]
        first_token = jira_name.split()[0]
        return by_lower.get(first_token.lower(), jira_name)

    return _resolve


def _resolve_self_assignee_name(actor: User, db: Session) -> str:
    """로그인 사용자 자신의 PEP 담당자 표시 이름.

    담당자 명부(users 테이블) 와 로그인 계정이 한 행이므로 `actor.display_name` 이
    곧 담당자 이름이다 — 예전엔 명부(JSON)를 고쳐도 이미 생성된 로그인 계정의
    display_name 은 갱신되지 않아 두 값이 어긋날 수 있었고, 그래서 사번으로 명부를
    다시 조회해 "진짜" 이름을 가져오는 역참조가 필요했다. 지금은 같은 행이라 그 드리프트
    자체가 불가능하다. display_name 이 비어 있으면 username 으로 폴백."""
    return (actor.display_name or "").strip() or (actor.username or "").strip()


def _resolve_jira_username(db: Session, pep_username: str) -> Optional[str]:
    """PEP 사용자명 → Jira **원본 로그인 계정**(`UserJiraCredential.jira_username`).

    이슈 생성 시 담당자(assignee) 필드에 그대로 쓸 수 있는 값만 반환한다 — 그 PEP 사용자가
    본인 Jira 계정을 한 번도 연동하지 않았으면 매핑할 수 없어 None(호출부는 담당자 없이
    생성을 계속 진행, 생성 자체를 막지 않는다). 구버전 데이터 호환을 위해 `jira_username`
    이 비어 있으면 `jira_account`(표시명 우선 컬럼)로 한 번 더 시도한다."""
    name = (pep_username or "").strip()
    if not name:
        return None
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == name).first()
    if not cred:
        return None
    return (cred.jira_username or "").strip() or (cred.jira_account or "").strip() or None


def _list_assignable_users(db: Session, actor: User) -> list[AssignableUser]:
    """담당자 드롭다운 후보 — 본인 Jira 계정을 연동해 매핑 가능한 PEP 사용자만 나온다.

    "다른 PEP 유저를 선택 가능"한 범위가 여기서 정해진다 — Jira 담당자는 계정 단위라
    PEP 표시 이름을 문자열로 대충 맞출 수 없고(동명이인·회사명 접미사 등으로 불안정),
    본인이 직접 연동해 검증된 계정만 신뢰할 수 있다."""
    rows = (
        db.query(UserJiraCredential, User)
        .join(User, User.username == UserJiraCredential.username)
        .filter(
            (UserJiraCredential.jira_username.isnot(None))
            | (UserJiraCredential.jira_account.isnot(None)),
        )
        .all()
    )
    out = [
        AssignableUser(
            username=u.username,
            display_name=(u.display_name or u.username or ""),
            is_self=(u.username == actor.username),
        )
        for _cred, u in rows
    ]
    out.sort(key=lambda a: (not a.is_self, a.display_name.lower()))
    return out


async def _resolve_epic_chain(
    svc: JiraService, issues: list[dict], epic_field: str,
) -> dict[str, tuple[str, str]]:
    """Epic→Task→Sub-task 3단 체인 해석 — Sub-task 자신에게 Epic Link 값이 없고 상위(Task)
    가 있으면, 그 상위 이슈를 조회해 **상위의** Epic 값을 가져온다(1단 더 위로).

    형제 Sub-task 들이 같은 상위 Task 를 공유하는 경우가 흔해 상위 키로 중복 제거 후 1회씩만
    조회한다(N+1 방지 — 배치당 조회 수는 "고유 상위 개수" 로 상한). `epic_field` 미설정이면
    애초에 시도하지 않고 빈 dict — 상위(parent) 만 표시되는 기존 동작 그대로 유지."""
    if not epic_field:
        return {}
    parent_keys: set[str] = set()
    for issue in issues:
        fields = issue.get("fields", {}) or {}
        raw = fields.get(epic_field)
        has_own_epic = bool(
            (isinstance(raw, str) and raw.strip())
            or (isinstance(raw, dict) and (raw.get("key") or (raw.get("fields") or {}).get("summary")))
        )
        if has_own_epic:
            continue
        parent = fields.get("parent") or {}
        parent_key = (parent.get("key") or "").strip() if isinstance(parent, dict) else ""
        if parent_key:
            parent_keys.add(parent_key)
    chain: dict[str, tuple[str, str]] = {}
    for parent_key in parent_keys:
        got = await svc.get_issue(parent_key, fields=[epic_field])
        if got.get("status") != "ok":
            continue
        parent_fields = (got.get("issue") or {}).get("fields", {}) or {}
        epic_key, epic_summary = extract_epic_parts(parent_fields, epic_field)
        if epic_key or epic_summary:
            chain[parent_key] = (epic_key, epic_summary)
    return chain


def _resolve_sprint_id(db: Session, cache: dict[str, Optional[str]], sprint_name: str) -> Optional[str]:
    """스프린트 이름 → PEP `Sprint.id` (대소문자 무시 매칭). 매칭 실패 시 자동 생성하지
    않고 None(스킵) — 스프린트 생성은 PEP 기획 행위(UI-First 원칙). import 배치 내
    이름별 캐시로 같은 이름 반복 조회를 피한다."""
    name = (sprint_name or "").strip()
    if not name:
        return None
    key = name.lower()
    if key in cache:
        return cache[key]
    row = db.query(Sprint).filter(func.lower(Sprint.name) == key).first()
    result = str(row.id) if row else None
    cache[key] = result
    return result


def _build_assignee_roster(db: Session) -> dict[str, str]:
    """등록된 담당자 name → name (대소문자 무시 매칭용 조회 테이블)."""
    rows = db.query(User.display_name).filter(User.display_name.isnot(None)).all()
    return {
        name.strip().lower(): name.strip()
        for (name,) in rows if name and name.strip()
    }


def _match_excel_assignee(raw: str, roster_by_lower: dict[str, str]) -> tuple[Optional[str], bool]:
    """Jira Excel 의 담당자 셀("이름 회사")에서 이름을 추출해 담당자 레지스트리와 매칭.

    한글 이름은 공백 없는 한 토큰이 일반적이므로 첫 토큰을 이름 후보로 본다.
    실패하면 전체 문자열(회사명 없는 경우 대비)로 한 번 더 시도."""
    s = (raw or "").strip()
    if not s:
        return None, False
    first_token = s.split()[0]
    name = roster_by_lower.get(first_token.lower())
    if name:
        return name, True
    name = roster_by_lower.get(s.lower())
    if name:
        return name, True
    return first_token, False


_EXCEL_HEADER_ALIASES: dict[str, list[str]] = {
    "key": ["key", "issue key", "issue id"],
    "summary": ["summary"],
    "issue_type": ["issue type", "issuetype", "type"],
    "status": ["status"],
    "assignee": ["assignee"],
    "created": ["created"],
    "resolved": ["resolved"],
    "due_date": ["due date", "duedate"],
    "environment": ["environment"],
    "description": ["description"],
}


def _norm_excel_header(h) -> str:
    return re.sub(r"\s+", " ", str(h or "").strip().lower())


def _excel_cell_str(v) -> str:
    if v is None:
        return ""
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M") if (v.hour or v.minute) else v.strftime("%Y-%m-%d")
    return str(v).strip()


_INLINE_TAG_RE = re.compile(r"<[^>]+>")


def _strip_inline_html(s: str) -> str:
    """Jira 의 HTML 기반 내보내기는 Description/Environment 같은 rich-text 필드 안에
    이스케이프된 HTML(예: `&lt;p dir="auto"&gt;...&lt;/p&gt;`)이 들어있는 경우가 있다 —
    html.parser 가 엔티티를 이미 복원해버려 `<p dir="auto">...` 처럼 태그가 그대로 텍스트로
    노출된다. 태그를 제거하고 남은 텍스트만 정리해 돌려준다."""
    if not s:
        return s
    text = html.unescape(s)
    text = _INLINE_TAG_RE.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip()


# Jira 날짜 표시 포맷 후보 — HTML 기반 내보내기는 날짜를 문자열로 담고(예: "11/Jun/26 10:31 AM"),
# xlsx/xls 는 네이티브 datetime 셀일 수 있어(이미 _excel_cell_str 이 "YYYY-MM-DD[ HH:MM]" 로
# 정규화) 두 경우 모두 커버한다.
_EXCEL_DATE_FORMATS = (
    "%Y-%m-%d %H:%M",
    "%Y-%m-%d",
    "%d/%b/%y %I:%M %p",
    "%d/%b/%Y %I:%M %p",
    "%d/%b/%y",
    "%d/%b/%Y",
    "%m/%d/%Y %I:%M %p",
    "%m/%d/%y %I:%M %p",
    "%m/%d/%Y",
)


def _parse_excel_date(v) -> Optional[datetime]:
    if v is None:
        return None
    if isinstance(v, datetime):
        return v
    s = str(v).strip()
    if not s:
        return None
    for fmt in _EXCEL_DATE_FORMATS:
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def _excel_date_only(v) -> str:
    """날짜 셀을 시간 없이 "YYYY-MM-DD" 로만 표시(Created 등은 시간까지는 불필요하다는
    요청). 알려진 포맷으로 파싱되면 그 날짜를, 실패하면 첫 공백 앞부분만 보수적으로 남긴다."""
    dt = _parse_excel_date(v)
    if dt:
        return dt.strftime("%Y-%m-%d")
    s = str(v or "").strip()
    return s.split(" ")[0] if s else ""


_DONE_STATUS_WORDS = ("done", "closed", "resolved", "complete", "완료", "해결", "종료", "닫힘")
_INPROGRESS_STATUS_WORDS = ("progress", "review", "진행", "검토", "처리중", "처리 중")


def _map_excel_status_to_kanban(status_name: str) -> str:
    """엑셀에는 Jira 의 statusCategory(new/indeterminate/done) 가 없고 상태명 문자열만
    있으므로, 흔한 표기를 텍스트 매칭으로 추정한다(라이브 JQL 가져오기의
    `map_status_category` 보다 느슨함 — 커스텀 워크플로 상태명은 기본값 todo 로 떨어진다)."""
    s = (status_name or "").strip().lower()
    if any(w in s for w in _DONE_STATUS_WORDS):
        return "done"
    if any(w in s for w in _INPROGRESS_STATUS_WORDS):
        return "in_progress"
    return "todo"


def _read_xls_rows(raw: bytes):
    """.xls(레거시 바이너리) 워크북의 첫 시트를 openpyxl 의 iter_rows(values_only=True) 와
    동일한 형태(행마다 값 튜플, 날짜 셀은 datetime)로 반환. 워크북을 여는 단계(가장 흔한 실패
    지점)는 이 함수 호출 시점에 즉시 실행돼 호출부의 try/except 로 잡힌다 — 아래 _rows() 의
    행 순회만 지연 평가된다."""
    wb = xlrd.open_workbook(file_contents=raw)
    sheet = wb.sheet_by_index(0)

    def _rows():
        for row_idx in range(sheet.nrows):
            values = []
            for c in sheet.row(row_idx):
                if c.ctype == xlrd.XL_CELL_DATE:
                    try:
                        values.append(xlrd.xldate_as_datetime(c.value, wb.datemode))
                    except Exception:  # noqa: BLE001
                        values.append(c.value)
                elif c.ctype == xlrd.XL_CELL_EMPTY:
                    values.append(None)
                else:
                    values.append(c.value)
            yield tuple(values)

    return _rows()


def _looks_like_html(raw: bytes) -> bool:
    """Jira '엑셀(전체 필드)' 내보내기는 확장자가 `.xls` 지만 실제 내용은 HTML 테이블이다
    (구버전 Excel 이 확장자만 보고 열어주던 호환 방식). xlrd 는 진짜 OLE2 바이너리만 지원해
    이런 파일에 'Expected BOF record' 로 실패하므로, 업로드 시점에 먼저 감지한다."""
    head = raw[:1024].lstrip().lower()
    return head.startswith((b"<html", b"<!doctype", b"<?xml")) or b"<table" in raw[:4096].lower()


class _JiraHtmlTableExtractor(HTMLParser):
    """HTML 문서 안의 모든 <table>(중첩 포함) 을 각각 독립된 행 목록으로 추출.
    표준 라이브러리만 사용하는 최소 파서.

    과거에는 "첫 번째 <table> 만" 사용했는데, Jira 내보내기가 요약/메타 정보를 담은 작은
    표를 실제 이슈 목록 표보다 앞에 두거나(형제 테이블), 레이아웃용 바깥 테이블 <td> 안에
    실제 이슈 표를 중첩시키는 경우 모두 있어 — 첫 테이블만 보면 진짜 데이터 표를 통째로
    놓치고 "필수 컬럼을 찾을 수 없음" 오류가 났다. 테이블 스택으로 중첩을 추적해 발견되는
    모든 <table> 을 순서대로 `self.tables` 에 쌓고, 호출부가 각 표를 순회하며 Key/Summary
    헤더를 가진 표를 찾는다(아래 `_find_header` 참고)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[list[list[str]]] = []
        self._table_stack: list[list[list[str]]] = []  # 진행 중인 표(중첩 가능) 스택
        self._row_stack: list[list[str]] = []           # 스택 위치별 현재 행 버퍼
        self._in_cell = False
        self._cell_buf: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:  # noqa: ARG002
        if tag == "table":
            self._table_stack.append([])
            self._row_stack.append([])
        elif tag == "tr" and self._table_stack:
            self._row_stack[-1] = []
        elif tag in ("td", "th") and self._table_stack:
            self._in_cell = True
            self._cell_buf = []
        elif self._in_cell and tag == "br":
            self._cell_buf.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("td", "th") and self._in_cell:
            self._in_cell = False
            self._row_stack[-1].append("".join(self._cell_buf).strip())
        elif tag == "tr" and self._table_stack:
            self._table_stack[-1].append(self._row_stack[-1])
        elif tag == "table" and self._table_stack:
            rows = self._table_stack.pop()
            self._row_stack.pop()
            self.tables.append(rows)

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._cell_buf.append(data)


def _read_html_tables(raw: bytes) -> list[list[tuple]]:
    """Jira 의 HTML 기반 '가짜 .xls' 내보내기를 파싱해 문서 안의 모든 표를 반환한다
    (표 하나 = 행 튜플 리스트, 완전히 빈 행은 제거). 인코딩은 UTF-8 우선, 실패 시
    한글 환경에서 흔한 CP949/EUC-KR 로 재시도."""
    text: Optional[str] = None
    for enc in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            text = raw.decode(enc)
            break
        except (UnicodeDecodeError, LookupError):
            continue
    if text is None:
        text = raw.decode("utf-8", errors="replace")
    parser = _JiraHtmlTableExtractor()
    parser.feed(text)
    return [
        [tuple(r) for r in table if any(v for v in r)]
        for table in parser.tables
    ]


def _normalize_cookie_header(raw: str) -> str:
    """수동 등록 세션 쿠키 입력 정규화.

    사용자가 자주 틀리는 두 가지를 흡수한다:
     - DevTools 에서 헤더째 복사해 앞에 `Cookie:` 가 붙은 경우 → 제거
     - **값만** 붙여넣은 경우(예: `A1B2C3...`) → `Cookie: A1B2C3` 는 이름이 없어 서버가
       무시하므로 익명 취급되어 401 이 된다. `name=value` 쌍이 하나도 없으면 Jira/Confluence
       의 세션 쿠키 이름인 `JSESSIONID=` 를 붙여준다."""
    s = (raw or "").strip()
    if s.lower().startswith("cookie:"):
        s = s.split(":", 1)[1].strip()
    if "=" not in s:
        return f"JSESSIONID={s}" if s else s
    return s


def _user_credential(db: Session, username: str) -> tuple[Optional[str], str]:
    """사용자별 Jira 자격 (복호화된 secret, auth_type) 반환. 미등록/복호화 실패 시 (None, 'pat')."""
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == username).first()
    if not cred:
        return None, "pat"
    auth_type = (getattr(cred, "auth_type", None) or "pat").strip().lower()
    try:
        return secret_box.decrypt(cred.token_encrypted), auth_type
    except ValueError:
        return None, auth_type


# ── 공통 설정 ──────────────────────────────────────────────────────────────────
@router.get("/config", response_model=JiraConfig)
def get_config(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return JiraConfig(**_get_config(db))


@router.put("/config", response_model=JiraConfig)
def update_config(
    payload: JiraConfigUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    row = db.query(AppSetting).filter(AppSetting.key == JIRA_SETTINGS_KEY).first()
    current = dict(DEFAULT_JIRA_SETTINGS)
    if row and isinstance(row.value, dict):
        current.update(row.value)
    data = payload.model_dump(exclude_unset=True)
    if "base_url" in data and data["base_url"] is not None:
        current["base_url"] = data["base_url"].rstrip("/")
    if "confluence_base_url" in data and data["confluence_base_url"] is not None:
        current["confluence_base_url"] = data["confluence_base_url"].strip().rstrip("/")
    if "sso_login_url" in data and data["sso_login_url"] is not None:
        # IdP 로그인 URL 은 쿼리스트링(goto 등)을 포함할 수 있어 rstrip('/') 하지 않는다.
        current["sso_login_url"] = data["sso_login_url"].strip()
    if "sso_username_field" in data and data["sso_username_field"] is not None:
        current["sso_username_field"] = data["sso_username_field"].strip()
    if "jira_epic_field" in data and data["jira_epic_field"] is not None:
        current["jira_epic_field"] = data["jira_epic_field"].strip()
    if "jira_sprint_field" in data and data["jira_sprint_field"] is not None:
        current["jira_sprint_field"] = data["jira_sprint_field"].strip()
    if "jira_epic_name_field" in data and data["jira_epic_name_field"] is not None:
        current["jira_epic_name_field"] = data["jira_epic_name_field"].strip()
    for k in ("enabled", "verify_tls", "default_project_key"):
        if k in data and data[k] is not None:
            current[k] = data[k]
    if row:
        row.value = current
    else:
        db.add(AppSetting(key=JIRA_SETTINGS_KEY, value=current))
    db.commit()
    return JiraConfig(**current)


# ── 사용자별 자격증명 ──────────────────────────────────────────────────────────
@router.get("/credential", response_model=JiraCredentialStatus)
def get_credential(db: Session = Depends(get_db), actor: User = Depends(get_current_user)):
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    if not cred:
        return JiraCredentialStatus(configured=False)
    return JiraCredentialStatus(
        configured=True,
        auth_type=(getattr(cred, "auth_type", None) or "pat"),
        jira_account=cred.jira_account,
        last_verified_at=cred.last_verified_at,
        has_sso_login=bool(getattr(cred, "sso_login_encrypted", None)),
        has_confluence=bool(getattr(cred, "confluence_cookie_encrypted", None)),
    )


@router.put("/credential", response_model=JiraCredentialStatus)
def save_credential(
    payload: JiraCredentialUpdate,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    token = (payload.token or "").strip()
    if not token:
        raise HTTPException(status_code=422, detail="인증 값을 입력하세요 (PAT 또는 세션 쿠키).")
    auth_type = (payload.auth_type or "pat").strip().lower()
    # 'sso' 는 로컬 도우미(jira_sso_helper.py)가 본인 PC 에서 캡처한 세션 쿠키를 등록하는 경로 —
    # REST 처리(JiraService)는 cookie 와 동일하고, UI 배지만 SSO 로 구분 표시된다.
    if auth_type not in ("pat", "cookie", "sso"):
        raise HTTPException(status_code=422, detail="auth_type 은 'pat'/'cookie'/'sso' 여야 합니다.")
    if auth_type in ("cookie", "sso"):
        token = _normalize_cookie_header(token)
    enc = secret_box.encrypt(token)
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    if cred:
        cred.token_encrypted = enc
        cred.auth_type = auth_type
        # 인증 값을 새로 저장하면 이전 검증 시각은 무의미 — 초기화해 재검증을 유도.
        cred.last_verified_at = None
        if payload.jira_account is not None:
            cred.jira_account = payload.jira_account
    else:
        cred = UserJiraCredential(
            username=actor.username, token_encrypted=enc, auth_type=auth_type,
            jira_account=payload.jira_account,
        )
        db.add(cred)
    db.commit()
    db.refresh(cred)
    return JiraCredentialStatus(
        configured=True, auth_type=cred.auth_type,
        jira_account=cred.jira_account, last_verified_at=cred.last_verified_at,
    )


@router.delete("/credential", status_code=status.HTTP_204_NO_CONTENT)
def delete_credential(db: Session = Depends(get_db), actor: User = Depends(get_current_user)):
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    if cred:
        db.delete(cred)
        db.commit()
    return None


@router.post("/test", response_model=JiraTestResult)
async def test_connection(db: Session = Depends(get_db), actor: User = Depends(get_current_user)):
    cfg = _get_config(db)
    if not cfg.get("base_url"):
        return JiraTestResult(ok=False, detail="관리자가 Jira URL 을 설정하지 않았습니다.")
    # 세션 만료(401) 시 저장된 SSO 로그인 정보로 자동 재로그인 포함.
    svc, res = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraTestResult(ok=False, detail="내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다.")
    if res.get("status") == "ok":
        cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
        if cred:
            cred.last_verified_at = datetime.utcnow()
            if res.get("account") and not cred.jira_account:
                cred.jira_account = res.get("display_name") or res.get("account")
            # jira_username(원본 로그인 계정)은 표시명과 달리 assignee 매핑에 그대로 쓰이므로
            # 검증할 때마다 최신값으로 갱신한다(jira_account 와 달리 "비어있을 때만" 이 아님).
            if res.get("account"):
                cred.jira_username = res.get("account")
            db.commit()
        return JiraTestResult(ok=True, detail="연결 정상", display_name=res.get("display_name"))
    return JiraTestResult(ok=False, detail=res.get("detail", "연결 실패"))


# ── SSO 자동 로그인 ────────────────────────────────────────────────────────────
# 두 가지 실행 모드:
#  - ID/PW 폼 로그인 (기본, K8s 배포용) — 파드 안에서 httpx 로 SSO 리다이렉트 체인을 따라가
#    폼을 제출하고 쿠키를 캡처한다. 브라우저 불필요 (jira_sso_http.sso_login_products).
#    관리자가 Confluence URL 을 설정했으면 같은 IdP 세션으로 Confluence 세션까지 한 번에
#    캡처한다. save_login 옵트인 시 로그인 정보를 암호화 저장해 원클릭/자동 재로그인 지원.
#  - Playwright 헤디드 로그인 (레거시) — 백엔드 호스트에 화면이 있는 소스 실행 배포 전용.


def _sso_products(cfg: dict) -> list[dict]:
    """SSO 폼 로그인 대상 제품 목록 — 첫 항목(Jira)이 주 제품, Confluence 는 설정 시에만.

    관리자가 IdP 로그인 URL 을 지정했으면 Jira 진입점 맨 앞에 놓는다(자동 탐색 실패 대비).
    Confluence 는 Jira 로그인으로 이미 IdP 세션이 생긴 뒤라 제품 진입만으로 통과한다."""
    products = [{
        "key": "jira", "label": "Jira",
        "base_url": cfg.get("base_url", ""), "verify_path": JIRA_VERIFY_PATH,
        "sso_login_url": (cfg.get("sso_login_url") or "").strip(),
        "username_field": (cfg.get("sso_username_field") or "").strip(),
    }]
    conf_url = (cfg.get("confluence_base_url") or "").strip()
    if conf_url:
        products.append({
            "key": "confluence", "label": "Confluence",
            "base_url": conf_url, "verify_path": CONFLUENCE_VERIFY_PATH,
            "username_field": (cfg.get("sso_username_field") or "").strip(),
        })
    return products


async def _sso_relogin(db: Session, actor: User, cfg: dict) -> Optional[str]:
    """저장된 SSO 로그인 정보(옵트인)로 파드 내 폼 재로그인 → 새 세션 쿠키 저장(커밋 포함).

    Jira 세션이 만료된 API 호출 경로에서 자동으로 불린다. Confluence 가 설정돼 있으면
    그 세션도 함께 갱신된다. 성공 시 새 Jira Cookie 헤더, 실패/저장정보 없음이면 None."""
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    if not (cred and getattr(cred, "sso_login_encrypted", None)):
        return None
    try:
        saved = json.loads(secret_box.decrypt(cred.sso_login_encrypted))
    except Exception:  # noqa: BLE001 - SECRET_KEY 교체 등으로 복호 실패
        return None
    sso_username, sso_password = saved.get("username"), saved.get("password")
    if not (sso_username and sso_password):
        return None
    result = await sso_login_products(
        _sso_products(cfg), sso_username, sso_password,
        verify_tls=bool(cfg.get("verify_tls", True)),
    )
    if result.get("status") != "ok":
        logger.info("Jira SSO auto re-login failed for %s: %s",
                    actor.username, result.get("detail"))
        return None
    cred.token_encrypted = secret_box.encrypt(result["cookie_header"])
    cred.auth_type = "sso"
    cred.last_verified_at = datetime.utcnow()
    if result.get("display_name") and not cred.jira_account:
        cred.jira_account = result["display_name"]
    if result.get("account"):
        cred.jira_username = result["account"]
    conf = (result.get("products") or {}).get("confluence")
    if conf and conf.get("status") == "ok":
        cred.confluence_cookie_encrypted = secret_box.encrypt(conf["cookie_header"])
    db.commit()
    audit_logger.record(
        db, action="work_item.jira_sso_relogin", actor=actor,
        target_type="user_jira_credential", target_id=None,
        details={"auto": True, "confluence": bool(conf and conf.get("status") == "ok")},
    )
    logger.info("Jira SSO auto re-login ok for %s", actor.username)
    return result["cookie_header"]


async def _jira_service_verified(db: Session, actor: User, cfg: dict) -> tuple[Optional[JiraService], dict]:
    """사용자 자격으로 JiraService 생성 + myself 1회 검증.

    세션 만료(401)이고 저장된 SSO 로그인 정보가 있으면 자동 재로그인 후 새 세션으로 재시도 —
    사용자는 최초 1회만 로그인하면 세션이 끊겨도 무중단으로 이어진다.
    반환 (svc, myself 결과). 인증 미등록이면 (None, error dict)."""
    token, auth_type = _user_credential(db, actor.username)
    if not token:
        return None, {"status": "error",
                      "detail": "내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다."}
    verify = bool(cfg.get("verify_tls", True))
    svc = JiraService(cfg["base_url"], token, auth_type=auth_type, verify=verify)
    res = await svc.myself()
    if res.get("auth_failed") and auth_type in ("cookie", "sso"):
        new_cookie = await _sso_relogin(db, actor, cfg)
        if new_cookie:
            svc = JiraService(cfg["base_url"], new_cookie, auth_type="sso", verify=verify)
            res = await svc.myself()
    return svc, res


def _user_confluence_cookie(db: Session, username: str) -> Optional[str]:
    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == username).first()
    if not (cred and getattr(cred, "confluence_cookie_encrypted", None)):
        return None
    try:
        return secret_box.decrypt(cred.confluence_cookie_encrypted)
    except ValueError:
        return None


async def _confluence_service_verified(
    db: Session, actor: User, cfg: dict, *, emit: Emit = noop_emit,
) -> tuple[Optional[ConfluenceService], dict]:
    """Confluence 세션으로 서비스 생성 + current_user 검증.

    세션이 없거나 만료됐으면 저장된 SSO 로그인 정보로 자동 (재)로그인해 확보한다
    (Jira 세션도 함께 갱신됨). 반환 (svc, current_user 결과) — 확보 실패 시 (None, error).
    ``emit`` 을 넘기면(주간보고 게시 SSE) 어느 경로로 세션을 확인했는지 사람이 읽는 줄을 흘린다
    — 쿠키·자격증명 값은 싣지 않는다. 기본값(noop)이면 기존 동작과 같다."""
    conf_url = (cfg.get("confluence_base_url") or "").strip()
    if not conf_url:
        return None, {"status": "error", "detail": "관리자가 Confluence URL 을 설정하지 않았습니다."}
    verify = bool(cfg.get("verify_tls", True))
    cookie = _user_confluence_cookie(db, actor.username)
    if cookie:
        log_evt(emit, "info", "저장된 Confluence 세션으로 확인 중")
        svc = ConfluenceService(conf_url, cookie, auth_type="sso", verify=verify)
        res = await svc.current_user()
        if not res.get("auth_failed"):
            return svc, res
        log_evt(emit, "warn", f"저장된 Confluence 세션이 만료됐습니다 — {res.get('detail', '')}")
    else:
        log_evt(emit, "info", "저장된 Confluence 세션 없음")
    # Confluence 전용 세션이 없으면 **Jira 자격으로 폴백**한다 — SiteMinder 류 SSO 는
    # SMSESSION 을 상위 도메인에 발급하므로 같은 쿠키로 Confluence 도 통하는 경우가 많다.
    # (수동으로 세션 쿠키만 등록한 사용자는 Confluence 쿠키가 아예 없다.)
    jira_token, jira_auth = _user_credential(db, actor.username)
    if jira_token and jira_auth in ("cookie", "sso"):
        log_evt(emit, "info", "Jira SSO 세션으로 Confluence 접근 시도")
        svc = ConfluenceService(conf_url, jira_token, auth_type="sso", verify=verify)
        res = await svc.current_user()
        if res.get("status") == "ok":
            # 통했으면 Confluence 세션으로 승격 저장 — 다음부터 바로 쓰인다.
            cred = db.query(UserJiraCredential).filter(
                UserJiraCredential.username == actor.username).first()
            if cred:
                cred.confluence_cookie_encrypted = secret_box.encrypt(jira_token)
                db.commit()
            log_evt(emit, "info", "Jira SSO 세션으로 통과 — Confluence 세션으로 저장했습니다")
            return svc, res
        log_evt(emit, "warn", f"Jira SSO 세션으로는 통과하지 못했습니다 — {res.get('detail', '')}")
    log_evt(emit, "info", "저장된 SSO 로그인 정보로 자동 재로그인 시도")
    if await _sso_relogin(db, actor, cfg):
        cookie = _user_confluence_cookie(db, actor.username)
        if cookie:
            log_evt(emit, "info", "자동 재로그인 성공 — 새 Confluence 세션으로 확인 중")
            svc = ConfluenceService(conf_url, cookie, auth_type="sso", verify=verify)
            return svc, await svc.current_user()
        log_evt(emit, "warn", "자동 재로그인은 됐지만 Confluence 세션이 캡처되지 않았습니다")
    else:
        log_evt(emit, "warn", "자동 재로그인 불가 — 저장된 SSO 로그인 정보가 없거나 로그인에 실패했습니다")
    return None, {"status": "error",
                  "detail": "Confluence 세션이 없습니다 — 'SSO 자동 로그인'으로 세션을 캡처하세요."}


@router.post("/sso/login", response_model=JiraSsoLoginResult)
async def sso_login(
    payload: Optional[JiraSsoLoginRequest] = None,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """SSO 로그인을 서버가 대신 수행하고 세션 쿠키를 자동 저장한다 (docstring 위 주석 참고)."""
    cfg = _get_config(db)
    base_url = cfg.get("base_url", "")
    if not base_url:
        return JiraSsoLoginResult(ok=False, detail="관리자가 Jira URL 을 설정하지 않았습니다.")
    verify_tls = bool(cfg.get("verify_tls", True))

    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    sso_username: Optional[str] = None
    sso_password: Optional[str] = None

    if payload and payload.use_saved:
        if not (cred and cred.sso_login_encrypted):
            return JiraSsoLoginResult(ok=False, detail="저장된 SSO 로그인 정보가 없습니다. 아이디/비밀번호를 입력하세요.")
        try:
            saved = json.loads(secret_box.decrypt(cred.sso_login_encrypted))
            sso_username, sso_password = saved.get("username"), saved.get("password")
        except Exception:  # noqa: BLE001 - SECRET_KEY 교체 등으로 복호 실패
            return JiraSsoLoginResult(ok=False, detail="저장된 로그인 정보를 복호화할 수 없습니다. 다시 입력해 저장하세요.")
    elif payload and (payload.username or payload.password):
        if not (payload.username and payload.password):
            return JiraSsoLoginResult(ok=False, detail="SSO 아이디와 비밀번호를 모두 입력하세요.")
        sso_username, sso_password = payload.username.strip(), payload.password

    if sso_username and sso_password:
        # Jira(주 제품) + Confluence(설정 시) 를 한 IdP 세션으로 연속 로그인.
        result = await sso_login_products(
            _sso_products(cfg), sso_username, sso_password, verify_tls=verify_tls,
        )
    else:
        # 레거시 — 블로킹 Playwright 헤디드 로그인(사용자가 서버 브라우저에서 완료할 때까지 대기).
        result = await asyncio.to_thread(capture_sso_session, base_url, verify_tls=verify_tls)
    if result.get("status") != "ok":
        return JiraSsoLoginResult(ok=False, detail=result.get("detail", "SSO 로그인 실패"))

    cookie_header = result["cookie_header"]
    # 캡처한 쿠키로 실제 REST 접근이 되는지 검증(사용자 권한 확인).
    svc = JiraService(base_url, cookie_header, auth_type="sso", verify=verify_tls)
    verified = await svc.myself()
    if verified.get("status") != "ok":
        return JiraSsoLoginResult(
            ok=False,
            detail=f"로그인은 감지됐으나 백엔드에서 세션 검증에 실패했습니다: {verified.get('detail', '')} "
                   "(자체서명 인증서면 공통설정 'TLS 인증서 검증' 해제, 백엔드→Jira 네트워크 확인).",
        )

    display = verified.get("display_name") or result.get("display_name")
    account = result.get("account") or verified.get("account")
    enc = secret_box.encrypt(cookie_header)
    now = datetime.utcnow()
    if cred:
        cred.token_encrypted = enc
        cred.auth_type = "sso"
        cred.jira_account = display or account or cred.jira_account
        cred.jira_username = account or cred.jira_username
        cred.last_verified_at = now
    else:
        cred = UserJiraCredential(
            username=actor.username, token_encrypted=enc, auth_type="sso",
            jira_account=display or account, jira_username=account, last_verified_at=now,
        )
        db.add(cred)
    # 옵트인 — 로그인 정보 저장(원클릭/자동 재로그인용). 저장 없이 성공한 로그인은 기존 값을 유지.
    if payload and payload.save_login and sso_username and sso_password:
        cred.sso_login_encrypted = secret_box.encrypt(
            json.dumps({"username": sso_username, "password": sso_password})
        )
    # Confluence 동시 로그인 결과 — 설정된 경우에만 존재. 실패해도 Jira 로그인은 유효.
    conf = (result.get("products") or {}).get("confluence")
    confluence_ok: Optional[bool] = None
    confluence_detail = ""
    if conf is not None:
        confluence_ok = conf.get("status") == "ok"
        if confluence_ok:
            cred.confluence_cookie_encrypted = secret_box.encrypt(conf["cookie_header"])
        else:
            confluence_detail = conf.get("detail", "Confluence 로그인 실패")
    db.commit()
    audit_logger.record(
        db, action="work_item.jira_sso_login", actor=actor,
        target_type="user_jira_credential", target_id=None,
        details={"account": account, "method": "form" if sso_username else "browser",
                 "confluence": confluence_ok},
    )
    return JiraSsoLoginResult(
        ok=True,
        detail="SSO 로그인 완료 — 세션이 저장되었습니다."
               + (" (Confluence 포함)" if confluence_ok else ""),
        jira_account=account, display_name=display,
        confluence_ok=confluence_ok, confluence_detail=confluence_detail,
    )


@router.post("/sso/diagnose", response_model=SsoDiagnoseResult)
async def sso_diagnose(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """SSO 진단 — 자격 없이 각 진입 경로를 GET 해 **파드가 보는 로그인 페이지**를 보고한다.

    폐쇄망 IdP 는 밖에서 열어볼 수 없어 로그인 실패 원인을 추측하기 어렵다. 최종 URL(IdP 로
    넘어갔는지), 폼/password 입력 개수(폼이 정말 없는지), client_redirect(JS·meta 중계인지),
    www_authenticate(Negotiate/Basic 인지)를 보면 어디서 끊겼는지 바로 판별된다."""
    cfg = _get_config(db)
    if not cfg.get("base_url"):
        return SsoDiagnoseResult(ok=False, detail="관리자가 Jira URL 을 설정하지 않았습니다.")
    rows = await diagnose_products(_sso_products(cfg), verify_tls=bool(cfg.get("verify_tls", True)))
    entries = [SsoDiagnoseEntry(**r) for r in rows]
    found = next((e for e in entries if e.password_inputs > 0), None)
    hints = sorted({h for e in entries for h in e.crypto_hints})
    if found and hints:
        # 클라이언트에서 자격을 가공하는 페이지는 평문 POST 로 절대 인증되지 않는다.
        detail = (
            f"로그인 폼은 찾았지만({found.final_url}) 이 페이지는 **브라우저에서 자격을 가공**하는 "
            f"것으로 보입니다: {', '.join(hints)}. 이 경우 서버측 폼 로그인은 원리상 실패하므로 "
            "'로컬 도우미'(내 PC 브라우저) 방식이나 PAT/세션 쿠키 등록을 사용하세요."
        )
    elif found:
        detail = f"로그인 폼 발견 — {found.final_url} (password 입력 {found.password_inputs:,}개). SSO 로그인을 시도해도 됩니다."
    else:
        detail = ("어느 진입 경로에서도 password 입력을 찾지 못했습니다. 아래 표의 final_url 이 "
                  "IdP 주소가 아니면 리다이렉트가 안 걸린 것이고, IdP 인데도 폼이 0 이면 JS 렌더링입니다. "
                  "브라우저에서 확인한 IdP 로그인 페이지 주소를 공통 설정의 'IdP 로그인 URL' 에 넣어보세요.")
    who = outbound_client_info(cfg.get("base_url", ""))
    return SsoDiagnoseResult(
        ok=bool(found) and not hints, detail=detail, entries=entries,
        pod_hostname=who.get("hostname", ""), pod_source_ip=who.get("source_ip", ""),
    )


# 백엔드가 K8s/컨테이너 배포라 파드에서 브라우저를 못 띄우는 환경용 — 사용자가 본인 PC 에서
# 실행해 SSO 세션을 캡처·등록하는 도우미 스크립트(이미지에 동봉)를 내려준다.
_SSO_HELPER_PATH = Path(__file__).resolve().parent.parent / "resources" / "jira_sso_helper.py"


@router.get("/sso/helper")
def download_sso_helper(_: User = Depends(get_current_user)):
    try:
        content = _SSO_HELPER_PATH.read_text(encoding="utf-8")
    except OSError:
        raise HTTPException(status_code=404, detail="도우미 스크립트가 이 배포 이미지에 포함되지 않았습니다.")
    return PlainTextResponse(
        content,
        media_type="text/x-python",
        headers={"Content-Disposition": 'attachment; filename="jira_sso_helper.py"'},
    )


def _jql_quote(v: str) -> str:
    """JQL 문자열 리터럴 — 역슬래시/따옴표 이스케이프."""
    return (v or "").replace("\\", "\\\\").replace('"', '\\"')


def _build_filter_jql(payload: JiraImportRequest) -> tuple[str, str]:
    """프로젝트/라벨/컴포넌트/상태/담당자/변경일 조건을 AND 로 묶어 JQL 을 조립한다.

    빈 항목은 무시하며, 여러 값은 `IN (...)` 으로 OR 처리한다.
    반환 (jql, error) — 조건이 하나도 없으면 error 를 채운다."""
    clauses: list[str] = []
    # 프로젝트도 쉼표로 여러 개 지정 가능 — 컴포넌트/라벨과 동일하게 개별·조합 모두 지원.
    projects = [x.strip() for x in (payload.project_key or "").split(",") if x.strip()]
    if len(projects) == 1:
        clauses.append(f'project = "{_jql_quote(projects[0])}"')
    elif projects:
        joined = ", ".join(f'"{_jql_quote(x)}"' for x in projects)
        clauses.append(f"project IN ({joined})")
    labels = [x.strip() for x in payload.labels if x and x.strip()]
    if labels:
        joined = ", ".join(f'"{_jql_quote(x)}"' for x in labels)
        clauses.append(f"labels IN ({joined})")
    comps = [x.strip() for x in payload.components if x and x.strip()]
    if comps:
        joined = ", ".join(f'"{_jql_quote(x)}"' for x in comps)
        clauses.append(f"component IN ({joined})")
    statuses = [x.strip() for x in payload.statuses if x and x.strip()]
    if statuses:
        joined = ", ".join(f'"{_jql_quote(x)}"' for x in statuses)
        clauses.append(f"status IN ({joined})")
    assignee = (payload.assignee or "").strip()
    if assignee:
        clauses.append(
            "assignee = currentUser()" if assignee.lower() == "currentuser()"
            else f'assignee = "{_jql_quote(assignee)}"'
        )
    days = payload.updated_since_days
    if days and days > 0:
        clauses.append(f"updated >= -{int(days)}d")
    if not clauses:
        return "", "조건을 하나 이상 지정하세요 (프로젝트/라벨/컴포넌트/상태/담당자)."
    return " AND ".join(clauses) + " ORDER BY updated DESC", ""


# 재가져오기 시 비교할 Jira 소유 필드 — (WorkItem 속성, 표시 라벨).
_SYNC_FIELDS: tuple[tuple[str, str], ...] = (
    ("title", "제목"),
    ("content", "내용"),
    ("kanban_status", "진행 상태"),
    ("priority", "우선순위"),
    ("primary_assignee", "담당자"),
    ("due_date", "마감일"),
    ("jira_status", "Jira 상태"),
    ("category", "업무 분류"),
    ("jira_issue_type", "이슈 종류"),
    ("jira_epic", "Epic"),
    ("jira_parent_key", "상위 이슈"),
    ("jira_components", "컴포넌트"),
    ("jira_labels", "라벨"),
    ("confluence_url", "Confluence 링크"),
)


# Jira 가 소유하는 필드 — 가져올 때마다 무조건 덮어쓴다. 담당자(primary_assignee)/마감일
# (due_date) 은 과거엔 "비어있을 때만 채움" 으로 보호했지만, PEP 담당자 이름 매핑이
# 이제 정확하므로 title/content 와 동일하게 Jira 를 단일 소스로 승격했다 — 매 동기화마다
# 미리보기 diff 로 변경 사항을 보여주고(그대로) 반영한다.
_JIRA_OWNED_ATTRS: tuple[str, ...] = (
    "title", "content", "kanban_status", "priority", "primary_assignee", "due_date",
    "jira_issue_key", "jira_url", "jira_status", "jira_status_category",
    "jira_updated_at", "jira_issue_type", "jira_parent_key", "jira_parent_summary",
    "jira_components", "jira_labels",
)


def _jira_sync_values(existing: Optional[WorkItem], fields: dict) -> dict:
    """Jira 최신값 → **실제로 업무에 쓸 값** 만 추린 dict.

    보존 규칙(비었으면 기존 값 유지 / 로컬 편집 존중)을 이 함수 한 곳에만 두고
    변경 diff(`_diff_existing`)와 적용(`_apply_jira_fields`)이 똑같은 결과를 보게 한다.
    두 쪽이 어긋나면 "덮어쓰지 않는 필드"가 매번 변경으로 잡혀 `unchanged` 판정이
    영원히 나오지 않는다(재가져오기 때마다 update 로 집계되는 버그)."""
    out: dict[str, Any] = {a: fields[a] for a in _JIRA_OWNED_ATTRS if a in fields}
    # Epic 은 값이 있을 때만 — `jira_epic_field` 미설정 배포에서 기존 Epic 이 날아가지 않게.
    for attr in ("jira_epic", "jira_epic_key", "jira_epic_summary"):
        if fields.get(attr):
            out[attr] = fields[attr]
    # 업무 분류는 Jira component 를 찾았을 때만 갱신 — component 없는 이슈가 사용자가
    # 정해둔 분류를 폴백값("Jira")으로 되돌리지 않도록 한다.
    if fields.get("jira_components") and fields.get("category"):
        out["category"] = fields["category"]
    # Confluence 대표 링크는 **비어 있을 때만** 채운다 — 사용자가 직접 넣은 링크를 덮지 않는다.
    if fields.get("confluence_url") and not (getattr(existing, "confluence_url", "") or "").strip():
        out["confluence_url"] = fields["confluence_url"]
    # Confluence 전체 링크 목록은 이번 호출에서 원격 링크 조회를 시도했을 때만(키 존재)
    # 최신 전체 목록으로 통째 교체한다 — remote_links 는 매번 authoritative 한 전체 목록을
    # 돌려주므로 append/merge 가 아니라 replace.
    if "confluence_links" in fields:
        out["confluence_links"] = fields["confluence_links"]
    return out


def _diff_existing(existing: WorkItem, fields: dict) -> list[JiraFieldChange]:
    """기존 업무와 Jira 최신값의 차이 — 확인 팝업에 그대로 보여준다."""
    values = _jira_sync_values(existing, fields)
    out: list[JiraFieldChange] = []
    for attr, label in _SYNC_FIELDS:
        if attr not in values:
            continue
        old = getattr(existing, attr, None)
        new = values[attr]
        old_s = "" if old is None else str(old)
        new_s = "" if new is None else str(new)
        if old_s != new_s:
            out.append(JiraFieldChange(
                field=attr, label=label, old=old_s[:300], new=new_s[:300],
            ))
    return out


# 연결 해제 시 비워야 할 Jira 유래 컬럼 전부. 하나라도 빠뜨리면 Epic/컴포넌트 같은 잔재가
# 남아 "연결을 끊었는데 Jira 값이 보이는" 상태가 된다.
_JIRA_LINK_ATTRS: tuple[str, ...] = (
    "jira_issue_id", "jira_issue_key", "jira_url", "jira_status", "jira_status_category",
    "jira_updated_at", "jira_synced_at", "jira_epic", "jira_epic_key", "jira_epic_summary",
    "jira_issue_type", "jira_parent_key", "jira_parent_summary",
    "jira_components", "jira_labels",
)

_ISSUE_KEY_RE = re.compile(r"([A-Za-z][A-Za-z0-9_]*-\d+)")


def _clear_jira_link(item: WorkItem) -> None:
    """업무에서 Jira 연결 흔적을 모두 지운다 (Jira 쪽은 건드리지 않는다).

    `jira_issue_key` 가 비면 프로비저닝이 다시 열리므로, 잘못된 프로젝트에 만들어진 이슈를
    지우고 올바른 곳에 재생성하는 복구 경로가 성립한다."""
    for attr in _JIRA_LINK_ATTRS:
        setattr(item, attr, None)


def _parse_issue_key(raw: str) -> str:
    """`DL-42` · `https://jira/browse/DL-42?x=1` · 공백/소문자 입력에서 이슈 키를 뽑는다.

    사용자가 브라우저 주소창을 그대로 붙여넣는 경우가 대부분이라 URL 을 먼저 받아준다.
    키 형태가 아니면 빈 문자열 — 호출부가 거절한다."""
    text = (raw or "").strip()
    if not text:
        return ""
    # URL 이면 `/browse/<key>` 뒤쪽을 우선 본다(쿼리스트링에 다른 키가 섞여도 오인하지 않게).
    browse = re.search(r"/browse/([A-Za-z][A-Za-z0-9_]*-\d+)", text)
    if browse:
        return browse.group(1).upper()
    m = _ISSUE_KEY_RE.fullmatch(text) or _ISSUE_KEY_RE.search(text)
    return m.group(1).upper() if m else ""


def _apply_jira_fields(item: WorkItem, fields: dict, *, now: datetime) -> None:
    """`_jira_sync_values` 결과를 업무에 반영. 담당자는 이제 title/content 와 동일하게
    Jira 가 무조건 소유(매 동기화마다 갱신) — 완료일(closed_at)만 비어 있을 때 채운다."""
    for attr, val in _jira_sync_values(item, fields).items():
        setattr(item, attr, val)
    # assignee 는 primary_assignee 의 미러 컬럼 — 위 루프가 primary_assignee 를 갱신했으면
    # 같이 맞춘다(둘 다 Jira-owned 로 승격돼 fields 에 항상 존재).
    if "primary_assignee" in fields:
        item.assignee = fields["primary_assignee"]
    item.jira_synced_at = now
    if fields.get("closed_at") and not item.closed_at:
        item.closed_at = fields["closed_at"]


# ── Confluence (Jira 와 같은 IdP 세션으로 연동) ─────────────────────────────────
@router.post("/confluence/test", response_model=JiraTestResult)
async def confluence_test(db: Session = Depends(get_db), actor: User = Depends(get_current_user)):
    """Confluence 연결 테스트 — 세션 만료 시 저장된 SSO 로그인으로 자동 재로그인 포함."""
    cfg = _get_config(db)
    svc, res = await _confluence_service_verified(db, actor, cfg)
    if svc is None or res.get("status") != "ok":
        return JiraTestResult(ok=False, detail=res.get("detail", "Confluence 연결 실패"))
    return JiraTestResult(ok=True, detail="연결 정상", display_name=res.get("display_name"))


@router.get("/confluence/search", response_model=ConfluenceSearchResult)
async def confluence_search(
    cql: str,
    limit: int = 25,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """CQL 콘텐츠 검색 — SSO 로 캡처한 본인 세션(본인 권한)으로 실행."""
    cfg = _get_config(db)
    svc, res = await _confluence_service_verified(db, actor, cfg)
    if svc is None or res.get("status") != "ok":
        return ConfluenceSearchResult(status="error", detail=res.get("detail", "Confluence 세션 없음"))
    found = await svc.search(cql, limit=limit)
    return ConfluenceSearchResult(
        status=found.get("status", "error"),
        detail=found.get("detail", ""),
        total=found.get("total", 0),
        items=[ConfluenceSearchItem(**i) for i in found.get("items", [])],
    )


@router.get("/confluence/page-info", response_model=ConfluencePageInfo)
async def confluence_page_info(
    page_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """페이지 ID → 제목 — 상위 페이지 ID 입력칸에서 mouseover 시 제목을 보여주는 용도의
    가벼운 단건 조회. 프론트가 입력이 멈춘 뒤 디바운스로 호출한다."""
    pid = (page_id or "").strip()
    if not pid:
        return ConfluencePageInfo(status="error", detail="페이지 ID 를 입력하세요.")
    cfg = _get_config(db)
    svc, res = await _confluence_service_verified(db, actor, cfg)
    if svc is None or res.get("status") != "ok":
        return ConfluencePageInfo(status="error", detail=res.get("detail", "Confluence 세션 없음"))
    got = await svc.get_page(pid)
    if got.get("status") != "ok":
        return ConfluencePageInfo(status=got.get("status", "error"), detail=got.get("detail", "페이지 조회 실패"))
    page = got.get("page") or {}
    return ConfluencePageInfo(
        status="ok", id=page.get("id", pid), title=page.get("title", ""), url=page.get("url", ""),
    )


@router.get("/confluence/children", response_model=ConfluenceChildPagesResult)
async def confluence_children(
    page_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """상위 페이지 ID 아래 하위 페이지 목록 — "가져오기" 버튼으로 조회해 그중 하나를
    새 상위 페이지로 선택하면 그 페이지 밑에 문서가 생성된다."""
    pid = (page_id or "").strip()
    if not pid:
        return ConfluenceChildPagesResult(status="error", detail="페이지 ID 를 입력하세요.")
    cfg = _get_config(db)
    svc, res = await _confluence_service_verified(db, actor, cfg)
    if svc is None or res.get("status") != "ok":
        return ConfluenceChildPagesResult(status="error", detail=res.get("detail", "Confluence 세션 없음"))
    found = await svc.get_children(pid)
    return ConfluenceChildPagesResult(
        status=found.get("status", "error"),
        detail=found.get("detail", ""),
        items=[ConfluenceChildPage(**i) for i in found.get("items", [])],
    )


@router.post("/confluence/link", response_model=WorkItemResponse)
async def link_confluence_page(
    payload: ConfluenceLinkRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """검색에서 고른 Confluence 페이지 1건을 새 work item 으로 가져온다 — "Jira 가져오기"
    와 동일한 검색→선택→반영 패턴(여러 건 선택 시 프론트가 항목별로 반복 호출한다)."""
    title = (payload.title or "").strip() or "제목 없음"
    who = (actor.display_name or actor.username or "").strip() or "(미할당)"
    item = WorkItem(
        type="etc",
        assignee=who,
        primary_assignee=who,
        category="Confluence",
        title=title[:200],
        content=title,
        started_at=datetime.utcnow(),
        confluence_page_id=payload.page_id,
        confluence_url=payload.url,
        created_by=actor.username,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    audit_logger.record(
        db, action="work_item.confluence_link", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"page_id": payload.page_id, "title": title},
    )
    return item


@router.post("/confluence/sync/{item_id}", response_model=ConfluenceSyncResult)
async def sync_confluence_page(
    item_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """업무의 현재 내용을 이미 연결된 Confluence 문서에 재게시한다 — Jira 의 "반영"
    (push) 버튼과 동일한 역할. page_id 기준으로 갱신하므로 제목이 바뀌어도 같은 문서를
    유지한다(upsert_page 의 제목 기반 매칭과 달리 새 페이지가 생기지 않음)."""
    item = _get_visible_item(db, scope, item_id)
    if not item.confluence_page_id:
        return ConfluenceSyncResult(status="not_linked", detail="Confluence 문서와 연결되지 않은 업무입니다.")

    cfg = _get_config(db)
    svc, res = await _confluence_service_verified(db, actor, cfg)
    if svc is None or res.get("status") != "ok":
        return ConfluenceSyncResult(status=res.get("status", "error"), detail=res.get("detail", "Confluence 세션 없음"))

    got = await svc.get_page(item.confluence_page_id)
    if got.get("status") != "ok":
        return ConfluenceSyncResult(status="error", detail=got.get("detail", "페이지 조회 실패"))
    page = got["page"]
    title = (item.title or item.category or "").strip() or page.get("title") or "제목 없음"
    body = _default_page_body(item, item.jira_issue_key or "", item.jira_url or "")
    next_version = int(page.get("version") or 1) + 1
    upd = await svc.update_page(item.confluence_page_id, title, body, version=next_version)
    if upd.get("status") != "ok":
        return ConfluenceSyncResult(status="error", detail=upd.get("detail", "반영 실패"))

    now = datetime.utcnow()
    item.confluence_synced_at = now
    if upd.get("url"):
        item.confluence_url = upd.get("url")
    db.commit()
    audit_logger.record(
        db, action="work_item.confluence_sync", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"page_id": item.confluence_page_id},
    )
    return ConfluenceSyncResult(status="ok", detail="Confluence 문서에 반영했습니다.",
                                confluence_url=item.confluence_url, synced_at=now)


@router.post("/refresh/{item_id}", response_model=JiraImportResult)
async def refresh_work_item_from_jira(
    item_id: str,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """업무 1건을 연결된 Jira 이슈 기준으로 다시 가져온다 (게시판 행 단위 동기화).

    전체 가져오기와 동일한 매핑/보존 규칙을 쓰고, 변경 내역을 `items[0].changes` 로 돌려준다."""
    item = _get_visible_item(db, scope, item_id)
    if not item.jira_issue_key:
        return JiraImportResult(status="error", detail="Jira 와 연결되지 않은 업무입니다.")

    cfg = _get_config(db)
    base_url = cfg.get("base_url", "")
    if not base_url:
        return JiraImportResult(status="error", detail="Jira URL 미설정.")
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraImportResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다.")

    epic_field = (cfg.get("jira_epic_field") or "").strip()
    sprint_field = (cfg.get("jira_sprint_field") or "").strip()
    extra_fields = [f for f in (epic_field, sprint_field) if f]
    got = await svc.get_issue(item.jira_issue_key, fields=ISSUE_FIELDS + extra_fields)
    if got.get("missing"):
        # 삭제됐거나 내 권한으로 안 보이거나 — 서버는 구분할 수 없다. 연결을 자동으로
        # 끊지 않고 상태만 알려, 화면에서 사용자가 해제/삭제를 고르게 한다.
        return JiraImportResult(
            status="missing", total=1,
            detail=(f"Jira 에서 {item.jira_issue_key} 를 찾을 수 없습니다 — "
                    "삭제됐거나 조회 권한이 없습니다. 연결을 해제하거나 다른 이슈로 바꿀 수 있습니다."),
        )
    if got.get("status") != "ok":
        return JiraImportResult(status=got.get("status", "error"),
                                detail=got.get("detail", "Jira 이슈 조회 실패"))
    confluence_base = (cfg.get("confluence_base_url") or "").strip()
    # 행 단위라 이슈 1건 — 상위(Task) 를 한 번 더 조회해 Epic→Task→Sub-task 체인을 완성한다.
    epic_chain = await _resolve_epic_chain(svc, [got["issue"]], epic_field)
    issue_fields_raw = got["issue"].get("fields", {}) or {}
    parent_raw = issue_fields_raw.get("parent")
    parent_key_raw = (parent_raw.get("key") or "").strip() if isinstance(parent_raw, dict) else ""
    epic_override = epic_chain.get(parent_key_raw) if parent_key_raw else None
    # 원격 링크에 붙은 Confluence 문서 전체를 찾아본다(조회 실패는 기존 값 보존을 위해 None).
    remote_confluence_links = None
    if confluence_base:
        rl = await svc.remote_links(item.jira_issue_key)
        if rl.get("status") == "ok":
            remote_confluence_links = rl.get("links", [])
    fields = map_jira_issue(
        got["issue"], base_url, assignee_resolver=_build_assignee_resolver(db),
        epic_field=epic_field, confluence_base_url=confluence_base, sprint_field=sprint_field,
        epic_override=epic_override, remote_confluence_links=remote_confluence_links,
    )
    sprint_id = _resolve_sprint_id(db, {}, fields.get("sprint_name") or "")
    changes = _diff_existing(item, fields)
    if not changes:
        if sprint_id and item.sprint_id != sprint_id:
            item.sprint_id = sprint_id
        item.jira_synced_at = datetime.utcnow()
        db.commit()
        return JiraImportResult(
            status="ok", detail="변경 사항이 없습니다.", total=1, skipped=1,
            items=[JiraImportItemPreview(
                jira_key=item.jira_issue_key, title=fields["title"],
                kanban_status=fields["kanban_status"], action="unchanged")],
        )

    _apply_jira_fields(item, fields, now=datetime.utcnow())
    if sprint_id:
        item.sprint_id = sprint_id
    db.commit()
    audit_logger.record(
        db, action="work_item.jira_refresh", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"jira_key": item.jira_issue_key, "changed": [c.field for c in changes]},
    )
    return JiraImportResult(
        status="ok", detail=f"{len(changes):,}개 필드가 갱신되었습니다.", total=1, updated=1,
        items=[JiraImportItemPreview(
            jira_key=item.jira_issue_key, title=fields["title"],
            kanban_status=fields["kanban_status"], action="update", changes=changes)],
    )


# ── PEP → Jira 신규 생성 / 삭제 ────────────────────────────────────────────────
@router.post("/create", response_model=JiraCreateResult)
async def create_jira_issue(
    payload: JiraCreateRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """PEP 에서 Jira 이슈를 새로 만든다. work_item_id 를 주면 그 업무 내용으로 만들고
    생성된 키/URL 을 업무에 연결해 이후 push/가져오기가 이어지게 한다."""
    cfg = _get_config(db)
    if not cfg.get("base_url") or not cfg.get("enabled", False):
        return JiraCreateResult(status="error", detail="Jira 연동이 비활성화되었거나 URL 미설정.")

    item: Optional[WorkItem] = None
    if payload.work_item_id:
        item = _get_visible_item(db, scope, payload.work_item_id)
        if item.jira_issue_key:
            return JiraCreateResult(status="error",
                                    detail=f"이미 Jira({item.jira_issue_key})와 연결된 업무입니다.")

    project_key = (payload.project_key or cfg.get("default_project_key") or "").strip()
    if not project_key:
        return JiraCreateResult(status="error", detail="프로젝트 키를 지정하세요 (또는 공통 설정의 기본 프로젝트).")
    summary = (payload.summary or (item.title if item else "") or "").strip()
    if not summary:
        return JiraCreateResult(status="error", detail="제목(summary)을 입력하세요.")
    description = payload.description if payload.description is not None else (item.content if item else "")
    priority = payload.priority or (PEP_PRIORITY_TO_JIRA.get(item.priority) if item else None)

    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraCreateResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다 (설정 > 연동).")
    assignee_pep_user = (payload.assignee_username or "").strip() or actor.username
    assignee = _resolve_jira_username(db, assignee_pep_user)
    # Epic 은 Server/DC classic 프로젝트에서 "Epic Name" 커스텀 필드를 별도로 요구한다 —
    # 미지정 시 summary 로 채운다(관리자가 필드 ID 를 설정하지 않았으면 아예 보내지 않음).
    is_epic = (payload.issue_type or "").strip().lower() == "epic"
    epic_name = (payload.epic_name or summary).strip() if is_epic else ""
    res = await svc.create_issue(
        project_key, summary, description=description or "", issue_type=payload.issue_type,
        priority=priority, labels=payload.labels, components=payload.components,
        epic_name=epic_name, epic_name_field=(cfg.get("jira_epic_name_field") or "").strip(),
        assignee=assignee or "",
    )
    if res.get("status") != "ok":
        return JiraCreateResult(status=res.get("status", "error"),
                                detail=res.get("detail", "이슈 생성 실패"))

    linked_id = None
    if item:
        item.jira_issue_key = res.get("key")
        item.jira_url = res.get("url")
        item.jira_issue_id = res.get("id") or None
        item.jira_synced_at = datetime.utcnow()
        db.commit()
        linked_id = str(item.id)
    audit_logger.record(
        db, action="work_item.jira_create", actor=actor,
        target_type="jira_issue", target_id=res.get("key"),
        details={"project": project_key, "work_item_id": linked_id},
    )
    return JiraCreateResult(status="ok", detail="Jira 이슈가 생성되었습니다.",
                            jira_key=res.get("key"), jira_url=res.get("url"),
                            linked_work_item_id=linked_id)


@router.delete("/issue/{key}", response_model=JiraDeleteResult)
async def delete_jira_issue(
    key: str,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """Jira 이슈 삭제 — 연결된 PEP 업무가 있으면 연결만 해제한다(업무는 보존)."""
    cfg = _get_config(db)
    if not cfg.get("base_url"):
        return JiraDeleteResult(status="error", detail="Jira URL 미설정.")
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraDeleteResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다.")
    res = await svc.delete_issue(key)
    if res.get("status") != "ok":
        return JiraDeleteResult(status=res.get("status", "error"),
                                detail=res.get("detail", "이슈 삭제 실패"))
    unlinked = None
    # 연결 해제는 호출자에게 보이는 업무만 — 다른 테넌트 업무는 건드리지도, 응답에 드러내지도
    # 않는다(그 업무는 다음 새로고침/연결 점검에서 "missing" 으로 드러난다).
    item = work_item_visibility(
        scope, db.query(WorkItem).filter(WorkItem.jira_issue_key == key), db,
    ).first()
    if item:
        _clear_jira_link(item)
        db.commit()
        unlinked = str(item.id)
    audit_logger.record(
        db, action="work_item.jira_delete", actor=actor,
        target_type="jira_issue", target_id=key, details={"unlinked_work_item_id": unlinked},
    )
    return JiraDeleteResult(status="ok", detail=f"Jira {key} 삭제됨", unlinked_work_item_id=unlinked)


# ── 연결 복구 (Jira 쪽은 건드리지 않고 PEP 연결만 정리/교체) ─────────────────────
@router.post("/unlink/{item_id}", response_model=JiraUnlinkResult)
def unlink_work_item(
    item_id: str,
    payload: JiraUnlinkRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """업무의 Jira 연결을 끊는다 (선택적으로 업무 행까지 삭제).

    Jira 에서 이슈를 **이미 직접 지운** 뒤 PEP 에 남은 죽은 링크를 정리하는 경로다.
    `DELETE /jira/issue/{key}` 는 Jira 에서 먼저 지우는 흐름이라, 이미 없는 이슈에는
    Jira 가 404 를 돌려줘 해제까지 도달하지 못한다 — 그래서 별도 엔드포인트가 필요하다.

    연결을 끊으면 `jira_issue_key` 가 비어 프로비저닝이 다시 열리므로, 잘못된 프로젝트에
    만들어진 이슈를 지우고 올바른 곳에 재생성하는 복구가 가능해진다."""
    item = _get_visible_item(db, scope, item_id)

    prev_key = item.jira_issue_key or ""
    if payload.delete_work_item:
        # 업무 삭제 권한은 업무 관리와 동일 규칙(등록자/담당자/admin)을 그대로 쓴다.
        _assert_work_item_ownership(item, actor, op="삭제", db=db)
        wid = str(item.id)
        db.delete(item)
        db.commit()
        audit_logger.record(
            db, action="work_item.jira_unlink", actor=actor,
            target_type="work_item", target_id=wid,
            details={"jira_key": prev_key or None, "deleted": True},
        )
        return JiraUnlinkResult(
            status="ok", work_item_id=wid, work_item_deleted=True,
            detail=(f"{prev_key} 연결을 끊고 업무를 삭제했습니다." if prev_key
                    else "업무를 삭제했습니다."),
        )

    if not prev_key:
        return JiraUnlinkResult(status="ok", work_item_id=str(item.id),
                                detail="이미 Jira 와 연결돼 있지 않습니다.")
    _clear_jira_link(item)
    db.commit()
    audit_logger.record(
        db, action="work_item.jira_unlink", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"jira_key": prev_key, "deleted": False},
    )
    return JiraUnlinkResult(
        status="ok", work_item_id=str(item.id),
        detail=f"{prev_key} 연결을 해제했습니다 — 이제 Jira·Confluence 자동 생성을 다시 할 수 있습니다.",
    )


@router.post("/relink/{item_id}", response_model=JiraRelinkResult)
async def relink_work_item(
    item_id: str,
    payload: JiraRelinkRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """연결을 다른 Jira 이슈로 갈아끼운다 (이슈 키 또는 브라우저 URL 입력).

    **Jira 에서 실제로 조회해 존재를 확인한 뒤에만** 연결한다 — 검증 없이 키를 받으면
    또 다른 죽은 링크가 생기고, 그게 애초에 이 기능이 필요해진 이유다."""
    item = _get_visible_item(db, scope, item_id)

    key = _parse_issue_key(payload.key_or_url)
    if not key:
        return JiraRelinkResult(status="error",
                                detail="이슈 키를 찾을 수 없습니다 (예: DL-42 또는 .../browse/DL-42).")

    dup = (
        db.query(WorkItem)
        .filter(WorkItem.jira_issue_key == key, WorkItem.id != item.id)
        .first()
    )
    if dup:
        # 키 중복은 공유 범위와 무관하게 막되(라이브 가져오기 키 매칭 보호), 안 보이는 업무의
        # 제목은 드러내지 않는다.
        dup_label = (dup.title or dup.category) if work_item_visible(scope, db, dup) else None
        return JiraRelinkResult(
            status="error",
            detail=(f"{key} 는 이미 다른 업무({dup_label})에 연결돼 있습니다." if dup_label
                    else f"{key} 는 이미 다른 업무에 연결돼 있습니다."),
        )

    cfg = _get_config(db)
    base_url = cfg.get("base_url", "")
    if not base_url:
        return JiraRelinkResult(status="error", detail="Jira URL 미설정.")
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraRelinkResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다.")

    epic_field = (cfg.get("jira_epic_field") or "").strip()
    sprint_field = (cfg.get("jira_sprint_field") or "").strip()
    extra_fields = [f for f in (epic_field, sprint_field) if f]
    got = await svc.get_issue(key, fields=ISSUE_FIELDS + extra_fields)
    if got.get("missing"):
        return JiraRelinkResult(
            status="missing",
            detail=f"Jira 에서 {key} 를 찾을 수 없습니다 (삭제됐거나 조회 권한이 없습니다).",
        )
    if got.get("status") != "ok":
        return JiraRelinkResult(status=got.get("status", "error"),
                                detail=got.get("detail", "Jira 이슈 조회 실패"))

    confluence_base = (cfg.get("confluence_base_url") or "").strip()
    epic_chain = await _resolve_epic_chain(svc, [got["issue"]], epic_field)
    issue_fields_raw = got["issue"].get("fields", {}) or {}
    parent_raw = issue_fields_raw.get("parent")
    parent_key_raw = (parent_raw.get("key") or "").strip() if isinstance(parent_raw, dict) else ""
    epic_override = epic_chain.get(parent_key_raw) if parent_key_raw else None
    remote_confluence_links = None
    if confluence_base:
        rl = await svc.remote_links(key)
        if rl.get("status") == "ok":
            remote_confluence_links = rl.get("links", [])

    prev_key = item.jira_issue_key or ""
    # 이전 연결의 잔재(Epic/컴포넌트 등)를 먼저 비우고 새 이슈 값으로 채운다.
    _clear_jira_link(item)
    fields = map_jira_issue(
        got["issue"], base_url, assignee_resolver=_build_assignee_resolver(db),
        epic_field=epic_field, confluence_base_url=confluence_base, sprint_field=sprint_field,
        epic_override=epic_override, remote_confluence_links=remote_confluence_links,
    )
    item.jira_issue_id = fields.get("jira_issue_id") or None
    _apply_jira_fields(item, fields, now=datetime.utcnow())
    sprint_id = _resolve_sprint_id(db, {}, fields.get("sprint_name") or "")
    if sprint_id:
        item.sprint_id = sprint_id
    db.commit()
    audit_logger.record(
        db, action="work_item.jira_relink", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"from": prev_key or None, "to": key},
    )
    return JiraRelinkResult(status="ok", jira_key=key, jira_url=item.jira_url,
                            detail=f"{key} 로 연결했습니다.")


# 고아 점검 상한 — 키마다 1콜이라 무한정 돌지 않게 자른다(초과분은 truncated 로 알림).
_VERIFY_LINKS_MAX = 200


@router.post("/verify-links", response_model=JiraVerifyLinksResult)
async def verify_links(
    all_users: bool = False,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """연결된 업무들의 Jira 이슈가 아직 살아 있는지 확인해 **죽은 링크 목록**을 돌려준다.

    확인은 키마다 `GET /issue/{key}` 개별 호출로 한다. `issuekey in (...)` 벌크 JQL 은
    존재하지 않는 키가 하나만 섞여도 Jira 가 쿼리 전체를 400 으로 거절해서 — 정확히
    우리가 찾으려는 그 상황에서 — 쓸 수 없다.

    삭제와 권한없음을 구분할 수 없으므로 여기서 정리하지 않는다. 사용자가 목록에서
    골라 `POST /jira/unlink/{item_id}` 로 처리한다."""
    cfg = _get_config(db)
    if not cfg.get("base_url"):
        return JiraVerifyLinksResult(status="error", detail="Jira URL 미설정.")
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraVerifyLinksResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다.")

    q = work_item_visibility(scope, db.query(WorkItem).filter(WorkItem.jira_issue_key.isnot(None)), db)
    if not all_users:
        # 기본은 내가 담당이거나 내가 가져온(watcher) 업무만 — 남의 업무까지 훑지 않는다.
        name = (actor.display_name or actor.username or "").strip()
        q = q.filter(
            WorkItem.jira_watchers.contains([actor.username])
            | WorkItem.primary_assignee.ilike(f"%{name}%")
            | WorkItem.secondary_assignee.ilike(f"%{name}%")
        )
    rows = q.order_by(WorkItem.updated_at.desc()).limit(_VERIFY_LINKS_MAX + 1).all()
    truncated = len(rows) > _VERIFY_LINKS_MAX
    rows = rows[:_VERIFY_LINKS_MAX]
    if not rows:
        return JiraVerifyLinksResult(status="ok", detail="확인할 Jira 연결이 없습니다.")

    sem = asyncio.Semaphore(5)

    async def _check(item: WorkItem):
        async with sem:
            return item, await svc.get_issue(item.jira_issue_key, fields=["summary"])

    missing: list[JiraMissingLink] = []
    for item, res in await asyncio.gather(*(_check(r) for r in rows)):
        if res.get("missing"):
            missing.append(JiraMissingLink(
                work_item_id=str(item.id), jira_key=item.jira_issue_key or "",
                title=item.title or item.category or "",
                detail=res.get("detail", ""),
            ))

    detail = (f"{len(rows):,}건 중 {len(missing):,}건이 Jira 에서 확인되지 않습니다."
              if missing else f"{len(rows):,}건 모두 정상입니다.")
    return JiraVerifyLinksResult(status="ok", detail=detail, checked=len(rows),
                                 missing=missing, truncated=truncated)


# ── 업무 등록 시 Jira + Confluence 동시 생성 (프로비저닝) ────────────────────────
# 사용자별 "기준 조건" 프리셋 (user_settings). 매 등록마다 프로젝트/컴포넌트/라벨/Epic/
# 스페이스를 다시 입력하지 않도록, 마지막에 성공한 조건을 이 키에 저장해 다음 등록의
# 기본값으로 쓴다. 관리자 공통 설정보다 우선하되 화면에서 언제든 수정 가능하다.
PROVISION_PRESET_KEY = "jira_provision_preset"
_PRESET_FIELDS = (
    "project_key", "issue_type", "priority", "labels", "components",
    "epic_key", "parent_key", "space_key", "parent_page_id",
)


def _load_provision_preset(db: Session, user_id: str) -> dict:
    """저장된 프리셋 — 형식이 깨진 값은 무시하고 빈 dict 로 폴백(개인 설정은 best-effort)."""
    return normalize_provision_preset(get_user_setting(db, user_id, PROVISION_PRESET_KEY, {}) or {})


def normalize_provision_preset(raw) -> dict:
    """프리셋 값 정규화 — 알려진 필드만, 빈 값 제거. 개인 설정 가져오기도 같은 규칙을 쓴다."""
    if not isinstance(raw, dict):
        return {}
    out: dict = {}
    for key in _PRESET_FIELDS:
        val = raw.get(key)
        if key in ("labels", "components"):
            if isinstance(val, list):
                cleaned = [str(v).strip() for v in val if str(v).strip()]
                if cleaned:
                    out[key] = cleaned
        elif isinstance(val, str) and val.strip():
            out[key] = val.strip()
    return out


def _save_provision_preset(db: Session, user_id: str, payload: "ProvisionRequest") -> None:
    """이번에 쓴 조건을 프리셋으로 저장. 저장 실패가 생성 결과를 뒤집지 않도록 예외를 삼킨다."""
    preset = {
        "project_key": (payload.project_key or "").strip(),
        "issue_type": (payload.issue_type or "").strip(),
        "priority": (payload.priority or "").strip(),
        "labels": [x.strip() for x in payload.labels if x.strip()],
        "components": [x.strip() for x in payload.components if x.strip()],
        "epic_key": (payload.epic_key or "").strip(),
        "parent_key": (payload.parent_key or "").strip(),
        "space_key": (payload.space_key or "").strip(),
        "parent_page_id": (payload.parent_page_id or "").strip(),
    }
    try:
        set_user_setting(db, user_id, PROVISION_PRESET_KEY, preset)
    except Exception as exc:  # noqa: BLE001 — 개인 기본값 저장은 부가 기능
        db.rollback()
        logger.warning("프로비저닝 프리셋 저장 실패 (%s): %s", user_id, exc)


def _default_page_body(
    item: WorkItem, jira_key: str = "", jira_url: str = "", contributor: str = "",
) -> str:
    """업무 내용을 담은 기본 Confluence 문서(storage format).

    사용자가 본문을 따로 주지 않으면 이 골격으로 만든다 — 담당자/일정/Jira 링크가 들어간
    한 장짜리 작업 문서."""
    rows = [
        ("담당자", (item.primary_assignee or item.assignee or "")),
        ("시작일", item.started_at.strftime("%Y-%m-%d") if item.started_at else ""),
        ("구분", item.category or ""),
        ("우선순위", item.priority or ""),
    ]
    if contributor:
        rows.append(("작성자", contributor))
    if jira_key:
        link = f'<a href="{html.escape(jira_url)}">{html.escape(jira_key)}</a>' if jira_url else html.escape(jira_key)
        rows.append(("Jira", link))
    meta = "".join(
        f"<tr><th>{html.escape(k)}</th><td>{v if k == 'Jira' else html.escape(str(v))}</td></tr>"
        for k, v in rows
    )
    content = html.escape((item.content or "").strip()) or "(내용 없음)"
    return (
        f"<table><tbody>{meta}</tbody></table>"
        f"<h2>작업 내용</h2><p>{content}</p>"
        "<h2>진행 경과</h2><p></p>"
        "<h2>이슈 / 리스크</h2><p></p>"
        "<h2>결과 / 후속 조치</h2><p></p>"
    )


@router.get("/lookup/issues", response_model=JiraIssueLookupResult)
async def lookup_issues(
    project_key: str,
    issue_type: str,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """프로젝트 내 특정 이슈 종류(Epic/Task 등) 목록 — 프로비저닝 화면의 Epic 링크·상위
    이슈 선택 버튼이 "수동 입력 대신 골라 넣기"를 하기 위해 호출한다."""
    cfg = _get_config(db)
    if not cfg.get("base_url"):
        return JiraIssueLookupResult(status="offline", detail="Jira URL 미설정.")
    project_key = (project_key or "").strip()
    issue_type = (issue_type or "").strip()
    if not project_key:
        return JiraIssueLookupResult(status="error", detail="프로젝트 키를 지정하세요.")
    if not issue_type:
        return JiraIssueLookupResult(status="error", detail="이슈 종류를 지정하세요.")
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraIssueLookupResult(status="error", detail="내 Jira 인증이 등록되지 않았습니다.")
    jql = (f'project = "{_jql_quote(project_key)}" AND issuetype = "{_jql_quote(issue_type)}" '
           "ORDER BY updated DESC")
    res = await svc.search(jql, max_results=50, hard_cap=50)
    if res.get("status") != "ok":
        status_out = res.get("status") if res.get("status") in ("offline", "error") else "error"
        return JiraIssueLookupResult(status=status_out, detail=res.get("detail", "조회 실패"))
    items = [
        JiraIssueLookupItem(key=i.get("key", ""), summary=((i.get("fields") or {}).get("summary") or ""))
        for i in res.get("issues", [])
    ]
    return JiraIssueLookupResult(status="ok", items=items)


@router.get("/provision/defaults", response_model=ProvisionDefaults)
async def provision_defaults(
    work_item_id: Optional[str] = None,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """업무 → Jira/Confluence 생성 화면의 **기본값**.

    관리자 공통 설정 + 주간보고 저장 위치 + 사용자의 업무 내용에서 최대한 채워 돌려주고,
    화면에서는 그대로 수정 가능하게 한다(강제하지 않는다)."""
    cfg = _get_config(db)
    weekly = _get_weekly_settings(db)
    item = db.query(WorkItem).filter(WorkItem.id == work_item_id).first() if work_item_id else None
    if item is not None and not work_item_visible(scope, db, item):
        item = None  # 안 보이는 업무는 없는 업무와 같게 — 내용이 기본값으로 새지 않게

    cred = db.query(UserJiraCredential).filter(UserJiraCredential.username == actor.username).first()
    missing: list[str] = []
    if not cfg.get("base_url"):
        missing.append("Jira URL(관리자 설정)")
    if not cred:
        missing.append("내 Jira 인증")
    if not (cfg.get("confluence_base_url") or "").strip():
        missing.append("Confluence URL(관리자 설정)")

    title = (item.title if item else "") or ""
    # 공통 설정/업무 내용에서 만든 기본값 위에 **내 프리셋**을 덮어쓴다 —
    # "처음 입력한 조건을 다음부터 재사용" 이 여기서 성립한다.
    base = {
        "project_key": (cfg.get("default_project_key") or ""),
        "issue_type": "Task",
        "priority": PEP_PRIORITY_TO_JIRA.get((item.priority if item else "") or "", ""),
        "labels": [],
        "components": [c for c in [(item.category if item else "")] if c],
        "epic_key": "",
        "parent_key": "",
        "epic_name": title,
        "space_key": (weekly.get("space_key") or ""),
        "parent_page_id": (weekly.get("parent_page_id") or ""),
    }
    preset = _load_provision_preset(db, actor.id)
    base.update(preset)
    # 가져온 업무라면 Jira 가 알려준 실제 계층/컴포넌트가 프리셋보다 정확하다.
    if item is not None:
        if item.jira_epic_key:
            base["epic_key"] = item.jira_epic_key
        if item.jira_components:
            base["components"] = list(item.jira_components)

    # 담당자 기본값 = 로그인 사용자 자신(본인 Jira 계정이 연동돼 있을 때만 채워짐) —
    # 화면에서 assignable_users 목록으로 다른 PEP 사용자로 바꿀 수 있다.
    self_jira_username = _resolve_jira_username(db, actor.username)
    assignable_users = _list_assignable_users(db, actor)

    return ProvisionDefaults(
        jira_enabled=bool(cfg.get("base_url") and cfg.get("enabled", False) and cred),
        confluence_enabled=bool((cfg.get("confluence_base_url") or "").strip() and cred),
        summary=title,
        description=(item.content if item else "") or "",
        page_title=title,
        reporter=(cred.jira_account if cred and cred.jira_account else actor.username),
        contributor=(actor.display_name or actor.username or ""),
        assignee_username=(actor.username if self_jira_username else ""),
        assignable_users=assignable_users,
        preset_source="user" if preset else "settings",
        detail=("바로 생성할 수 있습니다." if not missing
                else "미설정: " + ", ".join(missing)),
        **base,
    )


@router.post("/provision", response_model=ProvisionResult)
async def provision_work_item(
    payload: ProvisionRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """업무 1건을 Jira 이슈 + Confluence 문서로 만들고 둘 다 업무에 연결한다.

    한쪽이 실패해도 다른 쪽 결과는 유지하고 `partial` 로 알린다(둘 다 실패면 error).
    Confluence 문서에는 생성된 Jira 키 링크가 함께 들어간다."""
    item = _get_visible_item(db, scope, payload.work_item_id)
    cfg = _get_config(db)

    jira_key = jira_url = ""
    jira_detail = confluence_detail = ""
    conf_id = conf_url = ""
    # Confluence 문서 제목 — 아래 두 분기(신규 생성 / 이미 연결돼 건너뜀) 어디서든 채워질 수
    # 있고, 마지막 "Jira ↔ Confluence 상호 링크" 블록이 이 값을 읽는다. 여기서 미리 초기화하지
    # 않으면 건너뛰기 분기를 탄 호출에서 UnboundLocalError 가 난다.
    page_title = ""
    jira_ok = conf_ok = False
    # conf_ok 는 "이미 연결돼 있어 skip" 도 True 가 되므로, 상호 링크는 이번 호출에서
    # 실제로 새 페이지를 만든 경우(conf_created)에만 건다 — skip 경로엔 page_title 이 없다.
    conf_created = False
    # 실패가 "내 인증(토큰/세션)" 문제인지 — 프론트가 재시도 전에 연결 설정 카드를
    # 보여줄지 판단하는 신호. 빈 필드 같은 입력값 문제와는 구분한다.
    jira_auth_issue = confluence_auth_issue = False
    # 이번 호출에서 Jira 를 새로 생성했을 때만 채워짐 — Confluence 생성 성공 후 그 제목/링크를
    # Jira Description 에 덧붙이는 후속 PUT 에 재사용한다(이미 연결된 Jira 는 건드리지 않음).
    jira_svc = None
    jira_description_base = ""
    # 이번 호출에서 Confluence 문서를 **실제로 만들었는지**. conf_ok 와 구분해야 한다 —
    # conf_ok 는 "이미 연결돼 있어 건너뜀"도 True 라서, 그걸 상호 링크 조건으로 쓰면 이번에
    # 만들지도 않은 문서 때문에 Jira Description 을 덮어쓰는 PUT 이 나간다(멱등성 위반).
    conf_created_now = False

    # ── Jira ─────────────────────────────────────────────────────────────────
    if payload.create_jira:
        if item.jira_issue_key:
            jira_detail = (f"이미 {item.jira_issue_key} 와 연결돼 있어 생성을 건너뛰었습니다 — "
                           "다른 프로젝트로 다시 만들려면 먼저 Jira 연결을 해제하세요.")
            jira_key, jira_url = item.jira_issue_key, item.jira_url or ""
            jira_ok = True
        elif not cfg.get("base_url"):
            jira_detail = "Jira URL 미설정."
        else:
            svc, _myself = await _jira_service_verified(db, actor, cfg)
            project_key = (payload.project_key or cfg.get("default_project_key") or "").strip()
            summary = (payload.summary or item.title or "").strip()
            if svc is None:
                jira_detail = "내 Jira 인증이 등록되지 않았습니다."
                jira_auth_issue = True
            elif not project_key:
                jira_detail = "프로젝트 키를 지정하세요."
            elif not summary:
                jira_detail = "제목(summary)이 비어 있습니다."
            else:
                epic_key = (payload.epic_key or "").strip()
                parent_key = (payload.parent_key or "").strip()
                jira_description_base = (payload.description if payload.description is not None else item.content) or ""
                # 담당자 — 지정한 PEP 사용자(미지정 시 로그인 사용자 자신)의 Jira 계정으로
                # 매핑한다. 매핑할 계정이 없으면(그 사용자가 Jira 연동을 안 함) 담당자 없이
                # 생성만 진행한다 — 매핑 실패가 이슈 생성 자체를 막지 않는다.
                assignee_pep_user = (payload.assignee_username or "").strip() or actor.username
                assignee = _resolve_jira_username(db, assignee_pep_user)
                # Epic 은 Server/DC classic 프로젝트에서 "Epic Name" 커스텀 필드를 별도로
                # 요구한다 — 미지정 시 summary 로 채운다.
                is_epic = (payload.issue_type or "").strip().lower() == "epic"
                epic_name = (payload.epic_name or summary).strip() if is_epic else ""
                res = await svc.create_issue(
                    project_key, summary,
                    description=jira_description_base,
                    issue_type=payload.issue_type,
                    priority=payload.priority or PEP_PRIORITY_TO_JIRA.get(item.priority or ""),
                    labels=payload.labels, components=payload.components,
                    epic_key=epic_key, epic_field=(cfg.get("jira_epic_field") or "").strip(),
                    epic_name=epic_name, epic_name_field=(cfg.get("jira_epic_name_field") or "").strip(),
                    parent_key=parent_key, assignee=assignee or "",
                )
                if res.get("status") == "ok":
                    jira_ok = True
                    jira_svc = svc
                    jira_key, jira_url = res.get("key", ""), res.get("url", "")
                    item.jira_issue_key = jira_key
                    item.jira_issue_id = res.get("id") or None
                    item.jira_url = jira_url
                    item.jira_issue_type = payload.issue_type or None
                    item.jira_components = payload.components or None
                    item.jira_labels = payload.labels or None
                    if epic_key:
                        if res.get("epic_link_applied"):
                            item.jira_epic_key = epic_key
                            item.jira_epic = (item.jira_epic or epic_key)
                        else:
                            # 이슈 자체는 생성됐지만 Epic Link 는 실제로 안 붙었다 — PEP DB 에
                            # 붙은 것처럼 기록하면 "PEP 에선 Epic 하위인데 실제 Jira 는 아니다"
                            # 라는 불일치가 생긴다. jira_epic_key 를 비워두고 사유를 알린다.
                            epic_field_cfg = (cfg.get("jira_epic_field") or "").strip()
                            warn = (
                                "이슈는 생성됐지만 Epic 연결에 실패했습니다 — 설정 > Jira 연동에 "
                                "Epic Link 커스텀 필드 ID 가 등록돼 있지 않습니다."
                                if not epic_field_cfg else
                                "이슈는 생성됐지만 Epic 연결에 실패했습니다 — Jira 가 Epic Link "
                                "필드를 거부했습니다 (필드 ID/프로젝트 스킴을 확인하세요)."
                            )
                            jira_detail = f"{jira_detail} {warn}".strip() if jira_detail else warn
                    if parent_key:
                        item.jira_parent_key = parent_key
                    item.jira_synced_at = datetime.utcnow()
                else:
                    jira_detail = res.get("detail", "Jira 이슈 생성 실패")
                    jira_auth_issue = bool(res.get("auth_failed"))

    # ── Confluence ───────────────────────────────────────────────────────────
    conf_svc = None
    if payload.create_confluence:
        if item.confluence_page_id:
            # Jira 와 동일하게 이미 연결된 쪽은 건너뛴다 — 나머지 한쪽만 재시도하는
            # 호출(둘 다 True 로 다시 보내도)이 이미 성공한 페이지를 불필요하게
            # 새 버전으로 갱신하지 않도록 한다.
            confluence_detail = "이미 연결된 Confluence 문서가 있어 생성을 건너뛰었습니다."
            conf_id, conf_url = item.confluence_page_id, item.confluence_url or ""
            conf_ok = True
        else:
            explicit_page_id = (payload.page_id or "").strip()
            space_key = (payload.space_key or "").strip() or (_get_weekly_settings(db).get("space_key") or "").strip()
            page_title = (payload.page_title or item.title or "").strip()
            contributor = (payload.contributor or "").strip() or (actor.display_name or actor.username or "")
            if not explicit_page_id and not space_key:
                confluence_detail = "Confluence 스페이스 키 또는 문서 ID 를 지정하세요."
            elif not page_title:
                confluence_detail = "문서 제목이 비어 있습니다."
            else:
                svc, res = await _confluence_service_verified(db, actor, cfg)
                if svc is None or res.get("status") != "ok":
                    confluence_detail = res.get("detail", "Confluence 세션 없음")
                    confluence_auth_issue = True
                else:
                    conf_svc = svc
                    body = payload.page_body or _default_page_body(item, jira_key, jira_url, contributor)
                    if explicit_page_id:
                        # 제목 검색 없이 지정한 문서 ID 를 그대로 갱신 — 대상을 확정해
                        # 들어온 경우(다른 화면에서 이미 검색해 골랐거나, 알고 있는 ID).
                        got = await svc.get_page(explicit_page_id)
                        if got.get("status") != "ok":
                            confluence_detail = got.get("detail", "문서를 찾을 수 없습니다.")
                            confluence_auth_issue = bool(got.get("auth_failed"))
                        else:
                            version = int((got.get("page") or {}).get("version") or 1) + 1
                            out = await svc.update_page(explicit_page_id, page_title, body, version=version)
                            if out.get("status") == "ok":
                                conf_ok = True
                                conf_created_now = True
                                conf_id = out.get("id") or explicit_page_id
                                conf_url = out.get("url", "")
                                item.confluence_page_id = conf_id or None
                                item.confluence_url = conf_url or None
                            else:
                                confluence_detail = out.get("detail", "Confluence 문서 갱신 실패")
                                confluence_auth_issue = bool(out.get("auth_failed"))
                    else:
                        out = await svc.upsert_page(
                            space_key, page_title, body,
                            parent_id=(payload.parent_page_id or "").strip()
                            or (_get_weekly_settings(db).get("parent_page_id") or ""),
                        )
                        if out.get("status") == "ok":
                            conf_ok = True
                            conf_created_now = True
                            conf_id, conf_url = out.get("id", ""), out.get("url", "")
                            item.confluence_page_id = conf_id or None
                            item.confluence_url = conf_url or None
                        else:
                            confluence_detail = out.get("detail", "Confluence 문서 생성 실패")
                            confluence_auth_issue = bool(out.get("auth_failed"))

    # Confluence 라벨 — 이번에 실제로 문서를 만들었거나 갱신했을 때만 적용한다(기존에
    # 연결돼 skip 된 문서는 건드리지 않음, 상호 링크 블록과 동일한 conf_created_now 기준).
    if conf_svc is not None and conf_created_now and conf_id and payload.confluence_labels:
        label_res = await conf_svc.add_labels(conf_id, payload.confluence_labels)
        if label_res.get("status") not in ("ok",):
            note = f"라벨 반영 실패: {label_res.get('detail', '')}"
            confluence_detail = f"{confluence_detail} {note}".strip() if confluence_detail else note

    # ── Jira ↔ Confluence 상호 링크 ─────────────────────────────────────────────
    # 이번 호출에서 Jira 를 새로 생성했고(jira_svc 존재) Confluence 도 함께 만들어졌으면,
    # Confluence 쪽엔 이미 Jira 링크가 들어가 있으므로(_default_page_body) 반대 방향으로
    # Jira Description 끝에 Confluence 제목·링크를 덧붙인다. 기존에 이미 연결된 Jira
    # 이슈(jira_svc=None, 위에서 skip 된 경우)는 건드리지 않는다.
    # Confluence 쪽도 마찬가지로 **이번에 새로 만든 경우에만** 덧붙인다(conf_ok 가 아니라
    # conf_created_now) — 이미 연결돼 있던 문서는 이 Jira 링크를 담고 있지 않으므로 반대 방향
    # 링크를 넣을 근거가 없고, 재시도가 기존 Description 을 건드리면 멱등성이 깨진다.
    if jira_svc is not None and conf_created_now and jira_key:
        conf_note = f"\n\nConfluence 문서: [{page_title}|{conf_url}]"
        new_description = (jira_description_base + conf_note).strip()
        upd = await jira_svc.update_issue(jira_key, {"description": new_description})
        if upd.get("status") != "ok":
            note = f"Confluence 링크를 Jira Description 에 반영하지 못했습니다: {upd.get('detail', '')}"
            jira_detail = f"{jira_detail} {note}".strip() if jira_detail else note

    wanted = [payload.create_jira, payload.create_confluence]
    succeeded = [payload.create_jira and jira_ok, payload.create_confluence and conf_ok]
    if not any(wanted):
        return ProvisionResult(status="error", detail="생성할 대상을 하나 이상 선택하세요.")
    if all(s for s, w in zip(succeeded, wanted) if w):
        status, detail = "ok", "생성이 완료되었습니다."
    elif any(succeeded):
        status, detail = "partial", "일부만 생성되었습니다 — 아래 사유를 확인하세요."
    else:
        status, detail = "error", "생성에 실패했습니다 — 아래 사유를 확인하세요."

    # 다음 시도(재시도 버튼/게시판 재반영)가 무엇이 왜 막혔는지 알 수 있도록 결과를
    # 업무에 영속화한다 — null 이면 프로비저닝을 시도한 적 없다는 뜻(가져오기/수동
    # 등록과 구분).
    item.provision_status = status
    item.provision_jira_error = jira_detail if (payload.create_jira and not jira_ok) else None
    item.provision_confluence_error = confluence_detail if (payload.create_confluence and not conf_ok) else None
    db.commit()

    audit_logger.record(
        db, action="work_item.provision", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={"jira": jira_key or None, "confluence": conf_id or None},
    )
    # 하나라도 성공했으면 이번 조건을 내 기본값으로 기억한다(다음 등록에서 자동 채움).
    if payload.remember_preset and (jira_ok or conf_ok):
        _save_provision_preset(db, actor.id, payload)

    return ProvisionResult(
        status=status, detail=detail,
        jira_key=jira_key or None, jira_url=jira_url or None, jira_detail=jira_detail,
        confluence_page_id=conf_id or None, confluence_url=conf_url or None,
        confluence_detail=confluence_detail,
        jira_auth_issue=jira_auth_issue, confluence_auth_issue=confluence_auth_issue,
    )


# ── 주간보고 (월~금 집계 → 3개 표 → Confluence 게시) ────────────────────────────
WEEKLY_SETTINGS_KEY = "jira_weekly_report"
DEFAULT_WEEKLY_SETTINGS = {
    # Jira WBS/간트 차트 링크 — 진척률 표 위에 노출한다(플러그인/보드마다 URL 이 달라 설정값).
    "gantt_url": "",
    "space_key": "",
    "parent_page_id": "",
    "title_template": "주간보고 {start} ~ {end}",
    "auto_enabled": False,
    "auto_cron": "0 17 * * 5",
    "project_filter": "",
}


def _get_weekly_settings(db: Session) -> dict:
    row = db.query(AppSetting).filter(AppSetting.key == WEEKLY_SETTINGS_KEY).first()
    value = dict(DEFAULT_WEEKLY_SETTINGS)
    if row and isinstance(row.value, dict):
        value.update(row.value)
    return value


def _parse_week_of(value: Optional[str]):
    if not value:
        return None
    try:
        return datetime.strptime(value.strip(), "%Y-%m-%d").date()
    except ValueError:
        return None


def _require_valid_week_of(value: Optional[str]) -> None:
    """주차 인자 검증 — 형식이 틀린 week_of 를 조용히 '이번 주' 로 바꾸면 화면에서 고른 주와
    다른 주가 집계·게시된다(D-157). 비어 있으면 이번 주, 값이 있는데 YYYY-MM-DD 가 아니면 422."""
    if value and value.strip() and _parse_week_of(value) is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=f"주차 날짜 형식이 잘못되었습니다 ({value[:20]!r}) — YYYY-MM-DD 로 지정하세요.")


@router.get("/weekly-report/settings", response_model=WeeklyReportSettings)
def get_weekly_settings(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    return WeeklyReportSettings(**_get_weekly_settings(db))


@router.put("/weekly-report/settings", response_model=WeeklyReportSettings)
def update_weekly_settings(
    payload: WeeklyReportSettings,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
):
    row = db.query(AppSetting).filter(AppSetting.key == WEEKLY_SETTINGS_KEY).first()
    value = payload.model_dump()
    if row:
        row.value = value
    else:
        db.add(AppSetting(key=WEEKLY_SETTINGS_KEY, value=value))
    db.commit()
    return WeeklyReportSettings(**value)


@router.post("/weekly-report/preview", response_model=WeeklyReport)
def weekly_report_preview(
    payload: Optional[WeeklyReportRequest] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """주간보고 미리보기 — 게시하지 않고 표 데이터만 만든다."""
    payload = payload or WeeklyReportRequest()
    _require_valid_week_of(payload.week_of)
    settings = _get_weekly_settings(db)
    report = weekly_report_service.build_report(
        db, anchor=_parse_week_of(payload.week_of),
        project_filter=payload.project_filter or settings.get("project_filter", ""),
        base_url=_get_config(db).get("base_url", ""),
    )
    return WeeklyReport(**report)


# ── 주간보고 게시 — 동기·SSE·Celery 자동 게시 공용 본체 ─────────────────────────
# 단계(step name): build(보고서 빌드) → target(스페이스·부모·제목) → session(Confluence 세션 확인)
# → render(본문 렌더) → upsert(기존 페이지 조회 → 생성/갱신) → audit(감사 기록).
# 동기 엔드포인트는 emit=noop_emit 으로 같은 본체를 부른다(응답 동일). 쿠키·자격증명 값은 싣지 않는다.
DEFAULT_WEEKLY_TITLE_TEMPLATE = DEFAULT_WEEKLY_SETTINGS["title_template"]


def _weekly_title_template_error(template: str) -> Optional[str]:
    """제목 템플릿을 시험 포맷해 오류 사유를 돌려준다(정상이면 None).

    `str.format` 은 모르는 자리표시자(KeyError)·위치 자리표시자(IndexError)·짝 안 맞는 중괄호
    (ValueError)에서 터지므로 게시 전에 걸러 422 / 구조화 오류로 바꾼다(빈 500 금지)."""
    try:
        template.format(start="2026-01-05", end="2026-01-09")
    except KeyError as exc:
        reason = f"알 수 없는 자리표시자 {{{exc.args[0] if exc.args else ''}}}"
    except IndexError:
        reason = "위치 자리표시자 {} 는 쓸 수 없습니다"
    except (ValueError, AttributeError, TypeError) as exc:
        reason = f"형식 오류 ({str(exc)[:120]})"
    else:
        return None
    return f"제목 템플릿이 잘못되었습니다 — {reason}. {{start}}·{{end}} 만 쓸 수 있습니다 (주간보고 설정)."


def _validate_weekly_publish(db: Session, payload: WeeklyPublishRequest, *, require_space: bool) -> None:
    """게시 사전 검증 — 잘못된 요청은 실행(스트림)을 열기 전에 422 로 거절한다.

    - 제목을 직접 입력하지 않았으면 설정의 제목 템플릿 자리표시자를 검사한다(동기·스트림 공통).
    - ``require_space`` 면 스페이스 키 미지정도 422(스트림). 동기 경로는 기존처럼 status=error 결과."""
    _require_valid_week_of(payload.week_of)
    settings = _get_weekly_settings(db)
    if require_space and not (payload.space_key or settings.get("space_key") or "").strip():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="Confluence 스페이스 키를 지정하세요 (주간보고 설정).")
    if not (payload.title or "").strip():
        err = _weekly_title_template_error(settings.get("title_template") or DEFAULT_WEEKLY_TITLE_TEMPLATE)
        if err:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=err)


async def _publish_weekly_steps(
    db: Session,
    actor: User,
    payload: WeeklyPublishRequest,
    emit: Emit = noop_emit,
    *,
    cfg: Optional[dict] = None,
    settings: Optional[dict] = None,
    audit: bool = True,
) -> tuple[WeeklyPublishResult, Optional[str]]:
    """게시 본체 — (결과, 실패한 단계 이름 또는 None).

    실패 단계는 step failed + error 줄을 남기고 status error/offline 결과를 돌려준다(예외를 올리지 않음).
    Celery 디스패처는 실패 단계로 기존 사유 코드(confluence_unavailable 등)를 고른다."""
    cfg = cfg if cfg is not None else _get_config(db)
    settings = settings if settings is not None else _get_weekly_settings(db)

    def fail(step: str, label: str, detail: str, st: str = "error") -> tuple[WeeklyPublishResult, str]:
        log_evt(emit, "error", f"{label} 실패 — {detail}")
        step_evt(emit, step, label, "failed")
        return WeeklyPublishResult(status=st if st in ("error", "offline") else "error", detail=detail), step

    # 1) 보고서 빌드
    step_evt(emit, "build", "보고서 빌드", "running")
    project_filter = payload.project_filter or settings.get("project_filter", "") or ""
    log_evt(emit, "info",
            f"보고서 빌드 — {payload.week_of + ' 가 속한 주' if payload.week_of else '이번 주'}"
            f"{f' · 프로젝트 필터 {project_filter!r}' if project_filter else ''}")
    try:
        report = weekly_report_service.build_report(
            db, anchor=_parse_week_of(payload.week_of),
            project_filter=project_filter,
            base_url=cfg.get("base_url", ""),
        )
    except Exception as exc:  # noqa: BLE001 - 빌드 실패도 구조화 결과로(빈 500 금지)
        db.rollback()
        logger.exception("weekly report build failed: %s", exc)
        return fail("build", "보고서 빌드", f"보고서 빌드 실패: {str(exc)[:200]}")
    summary = report.get("summary") or {}
    log_evt(emit, "info",
            f"기간 {report['period_start']} ~ {report['period_end']} · 전체 {fmt_num(summary.get('total', 0))}"
            f" (진행 {fmt_num(summary.get('in_progress', 0))} · 완료 {fmt_num(summary.get('done', 0))}"
            f" · 지연 {summary.get('delayed', 0)})")
    log_evt(emit, "info",
            f"진척 {len(report.get('progress') or []):,}행 · 구분별 상세 {len(report.get('details') or []):,}행"
            f" · 담당자별 {len(report.get('owners') or []):,}행")
    if not summary.get("total"):
        log_evt(emit, "warn", "해당 주에 집계된 업무가 없습니다 — 빈 표로 게시됩니다.")
    step_evt(emit, "build", "보고서 빌드", "done")

    # 2) 게시 대상 — 스페이스·부모·제목
    step_evt(emit, "target", "게시 대상", "running")
    space_key = (payload.space_key or settings.get("space_key") or "").strip()
    if not space_key:
        return fail("target", "게시 대상", "Confluence 스페이스 키를 지정하세요 (주간보고 설정).")
    parent_id = (payload.parent_page_id or settings.get("parent_page_id") or "").strip()
    custom_title = (payload.title or "").strip()
    if custom_title:
        title = custom_title
    else:
        template = settings.get("title_template") or DEFAULT_WEEKLY_TITLE_TEMPLATE
        err = _weekly_title_template_error(template)
        if err:
            return fail("target", "게시 대상", err)
        title = template.format(start=report["period_start"], end=report["period_end"])
    log_evt(emit, "info",
            f"스페이스 {space_key} · 상위 페이지 {parent_id or '(없음 — 스페이스 최상위)'}"
            f" · 제목 \"{title}\" ({'직접 입력' if custom_title else '설정 템플릿'})")
    step_evt(emit, "target", "게시 대상", "done")

    # 3) Confluence 세션 확인 — 저장 세션 → Jira SSO 세션 폴백 → 저장된 로그인 정보로 재로그인
    step_evt(emit, "session", "Confluence 세션 확인", "running")
    conf_url = (cfg.get("confluence_base_url") or "").strip()
    log_evt(emit, "info", f"Confluence {conf_url or '(URL 미설정)'} · 사용자 {actor.username}")
    svc, res = await _confluence_service_verified(db, actor, cfg, emit=emit)
    if svc is None or res.get("status") != "ok":
        return fail("session", "Confluence 세션 확인", res.get("detail", "Confluence 세션 없음"))
    who = res.get("display_name") or res.get("account") or ""
    log_evt(emit, "info", f"세션 확인 완료{f' — {who}' if who else ''}")
    step_evt(emit, "session", "Confluence 세션 확인", "done")

    # 4) 본문 렌더 — 표 4개(전체 요약·진척률·구분별 상세·담당자별)
    step_evt(emit, "render", "본문 렌더", "running")
    try:
        body = weekly_report_service.render_storage_html(report)
    except Exception as exc:  # noqa: BLE001
        logger.exception("weekly report render failed: %s", exc)
        return fail("render", "본문 렌더", f"본문 렌더 실패: {str(exc)[:200]}")
    log_evt(emit, "info",
            f"표 4개 — 전체 요약 1행 · 진척률 {len(report.get('progress') or []):,}행"
            f" · 구분별 상세 {len(report.get('details') or []):,}행 · 담당자별 {len(report.get('owners') or []):,}행"
            f" · 본문 {len(body.encode('utf-8')) / 1024:,.1f} KB")
    step_evt(emit, "render", "본문 렌더", "done")

    # 5) 기존 페이지 조회 → 생성/갱신
    step_evt(emit, "upsert", "페이지 게시", "running")
    found = await svc.find_page(space_key, title)
    if found.get("status") == "ok":
        if found.get("found"):
            ver = int(found.get("version") or 1)
            log_evt(emit, "info", f"같은 제목의 기존 페이지 {found.get('id')} (v{ver}) — v{ver + 1} 로 갱신합니다")
        else:
            log_evt(emit, "info", "같은 제목의 페이지가 없습니다 — 새로 생성합니다")
    else:
        log_evt(emit, "warn", f"기존 페이지 조회 실패 — {found.get('detail', '')}")
    out = await svc.upsert_page(space_key, title, body, parent_id=parent_id)
    if out.get("status") != "ok":
        return fail("upsert", "페이지 게시", out.get("detail", "Confluence 게시 실패"),
                    st=out.get("status", "error"))
    action = out.get("action", "")
    log_evt(emit, "info",
            f"페이지 {'생성' if action == 'created' else '갱신(새 버전)' if action == 'updated' else action or '처리'}"
            f" 완료 · 페이지 {out.get('id') or '-'}")
    if out.get("url"):
        log_evt(emit, "info", f"페이지 URL — {out['url']}")
    step_evt(emit, "upsert", "페이지 게시", "done")

    # 6) 감사 기록 (Celery 자동 게시는 기존처럼 남기지 않는다)
    if audit:
        step_evt(emit, "audit", "감사 기록", "running")
        audit_logger.record(
            db, action="work_item.weekly_report_publish", actor=actor,
            target_type="confluence_page", target_id=out.get("id"),
            details={"space": space_key, "title": title, "action": action},
        )
        log_evt(emit, "info", "감사 로그 기록 — work_item.weekly_report_publish")
        step_evt(emit, "audit", "감사 기록", "done")

    return WeeklyPublishResult(
        status="ok", detail=f"Confluence 에 {('생성' if action == 'created' else '갱신')}되었습니다.",
        action=action, page_url=out.get("url"), page_id=out.get("id"),
    ), None


async def _publish_weekly(
    db: Session, user: User, payload: WeeklyPublishRequest, emit: Emit = noop_emit,
) -> WeeklyPublishResult:
    """주간보고 게시 본체(동기·SSE 공용) — 결과만 돌려준다."""
    result, _failed = await _publish_weekly_steps(db, user, payload, emit)
    return result


@router.post("/weekly-report/publish", response_model=WeeklyPublishResult)
async def weekly_report_publish(
    payload: Optional[WeeklyPublishRequest] = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """주간보고를 만들어 Confluence 에 게시한다(같은 제목이면 새 버전으로 갱신).

    저장 위치(스페이스/부모/제목)는 요청에서 덮어쓸 수 있고, 미지정 시 설정값을 쓴다.
    제목 템플릿 자리표시자 오류는 422, 그 밖의 실패는 status error/offline 결과다."""
    payload = payload or WeeklyPublishRequest()
    _validate_weekly_publish(db, payload, require_space=False)
    return await _publish_weekly(db, actor, payload, noop_emit)


@router.post("/weekly-report/publish/stream")
async def weekly_report_publish_stream(
    payload: Optional[WeeklyPublishRequest] = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
):
    """``weekly-report/publish`` 의 SSE 버전 — 단계(build·target·session·render·upsert·audit)를
    실시간으로 흘리고 마지막에 동기 응답과 같은 본문을 ``result`` 로 보낸다.
    스페이스 키 미지정·제목 템플릿 오류는 스트림을 열기 전에 422."""
    payload = payload or WeeklyPublishRequest()
    _validate_weekly_publish(db, payload, require_space=True)
    actor_id = actor.id

    async def job(sdb: Session, emit: Emit) -> WeeklyPublishResult:
        # 요청 세션(get_db)은 스트리밍 전에 닫히므로 작업 세션에서 사용자를 다시 읽는다.
        user = sdb.query(User).filter(User.id == actor_id).first() or actor
        return await _publish_weekly(sdb, user, payload, emit)

    return stream_async_job(job, name="weekly-report-publish")


# ── 가져오기 (단방향, upsert by jira_issue_id) ──────────────────────────────────
# ── 가져오기 공통: 테넌트 공유 범위 ─────────────────────────────────────────────
_TENANT_CONFLICT_MSG = "다른 공유 범위의 항목과 키가 겹칩니다"


def _resolve_import_tenant(
    db: Session, scope: TenantScope, requested: Optional[UUID], *, require_choice: bool,
    explicit: bool = False,
) -> Optional[UUID]:
    """가져오기로 **새로 만드는** 업무의 tenant_id.

    - 지정값이 있으면 ``ensure_assignable``(속하지 않은 테넌트면 403) 후 그대로 쓴다.
    - ``explicit``(요청 본문에 ``tenant_id`` 가 null 로 **명시**됨) 이면 사용자가 "전체 공유"를 고른 것 — None.
    - 보내지 않았으면 소속 테넌트가 1개일 때 그 테넌트, 0개면 전체 공유(None).
    - 여러 개인데 보내지 않았으면 ``require_choice`` 일 때 422("공유 범위를 선택하세요"), 아니면 전체 공유.
    """
    if requested is None and explicit:
        return None
    if requested is not None:
        scope.ensure_assignable(requested)
        if db.query(Tenant.id).filter(Tenant.id == requested).first() is None:
            raise HTTPException(status_code=422, detail="존재하지 않는 테넌트입니다.")
        return requested
    ids = scope.tenant_ids
    if len(ids) == 1:
        return next(iter(ids))
    if len(ids) > 1 and require_choice:
        raise HTTPException(status_code=422, detail="공유 범위를 선택하세요")
    return None


def _pick_visible(scope: TenantScope, db: Session, candidates: list[WorkItem]) -> tuple[Optional[WorkItem], bool]:
    """같은 키를 가진 기존 업무들 중 호출자에게 보이는 첫 항목.

    반환 (항목, 충돌) — 후보가 있는데 하나도 안 보이면 (None, True). 이때 호출부는 갱신도
    새로 만들기도 하지 않는다(같은 키 중복 생성은 라이브 가져오기의 키 매칭을 꼬이게 한다)."""
    for c in candidates:
        if work_item_visible(scope, db, c):
            return c, False
    return None, bool(candidates)


@router.post("/import", response_model=JiraImportResult)
async def import_issues(
    payload: JiraImportRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    cfg = _get_config(db)
    # 새 업무의 공유 범위 — 엑셀 저장과 같은 규칙: 여러 테넌트 소속인데 비우면 실제 가져오기는
    # 422("공유 범위를 선택하세요"), 미리보기(dry_run)는 아무것도 만들지 않으므로 통과시킨다.
    # 소속 1개면 그 테넌트, 0개면 전체 공유. 지정하면 ensure_assignable 로 검증한다.
    new_tenant_id = _resolve_import_tenant(
        db, scope, payload.tenant_id, require_choice=not payload.dry_run,
        explicit="tenant_id" in payload.model_fields_set,
    )
    base_url = cfg.get("base_url", "")
    if not base_url or not cfg.get("enabled", False):
        return JiraImportResult(status="error", detail="Jira 연동이 비활성화되었거나 URL 미설정 (설정에서 활성화하세요).")
    token, _auth_type = _user_credential(db, actor.username)
    if not token:
        return JiraImportResult(status="error", detail="내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다 (설정 > 연동에서 등록).")

    # JQL 구성 — updated_since_days 는 scope 무관하게(me/project 포함) 적용한다. 프론트가
    # 모달을 열 때 기본값으로 "이번주 월요일부터"에 해당하는 일수를 채워 보내므로(옵션 수정
    # 가능), 매번 전체 이력을 긁어오지 않고 최근 변경분만 가져오는 것이 기본 동작이 된다.
    days = payload.updated_since_days
    date_clause = f" AND updated >= -{int(days)}d" if days and days > 0 else ""
    if payload.scope == "me":
        jql = f"assignee = currentUser(){date_clause} ORDER BY updated DESC"
    elif payload.scope == "project":
        pk = (payload.project_key or "").strip()
        if not pk:
            return JiraImportResult(status="error", detail="프로젝트 키를 입력하세요.")
        jql = f'project = "{_jql_quote(pk)}"{date_clause} ORDER BY updated DESC'
    elif payload.scope == "filter":
        jql, err = _build_filter_jql(payload)
        if err:
            return JiraImportResult(status="error", detail=err)
    else:  # jql
        jql = (payload.jql or "").strip()
        if not jql:
            return JiraImportResult(status="error", detail="JQL 을 입력하세요.")

    # 세션 만료(401) 시 저장된 SSO 로그인 정보로 자동 재로그인 포함.
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraImportResult(status="error", detail="내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다 (설정 > 연동에서 등록).")
    epic_field = (cfg.get("jira_epic_field") or "").strip()
    sprint_field = (cfg.get("jira_sprint_field") or "").strip()
    extra_fields = [f for f in (epic_field, sprint_field) if f]
    search = await svc.search(jql, extra_fields=extra_fields or None)
    if search.get("status") != "ok":
        return JiraImportResult(
            status=search.get("status", "error"),
            detail=search.get("detail", "Jira 검색 실패"),
            total=search.get("total", 0),
            applied_jql=jql,
        )

    resolver = _build_assignee_resolver(
        db, self_name=_resolve_self_assignee_name(actor, db) if payload.scope == "me" else None,
    )
    confluence_base = (cfg.get("confluence_base_url") or "").strip()
    issues = search.get("issues", [])
    # Epic→Task→Sub-task 체인 — 형제 Sub-task 가 공유하는 상위 Task 는 배치당 1회만 조회.
    epic_chain = await _resolve_epic_chain(svc, issues, epic_field)
    sprint_cache: dict[str, Optional[str]] = {}
    created = updated = skipped = 0
    errors: list[str] = []
    preview: list[JiraImportItemPreview] = []
    now = datetime.utcnow()

    for issue in issues:
        try:
            issue_fields_raw = issue.get("fields", {}) or {}
            parent_raw = issue_fields_raw.get("parent")
            parent_key_raw = (parent_raw.get("key") or "").strip() if isinstance(parent_raw, dict) else ""
            epic_override = epic_chain.get(parent_key_raw) if parent_key_raw else None
            # Confluence 원격 링크 전체 수집 — 설정 시에만(옵트인, 이슈당 1콜 N+1 수용).
            # 조회 실패는 "이번엔 못 봤음"(None) 으로 남겨 기존 confluence_links 를 보존한다.
            remote_confluence_links = None
            if confluence_base and issue.get("key"):
                rl = await svc.remote_links(issue["key"])
                if rl.get("status") == "ok":
                    remote_confluence_links = rl.get("links", [])
            fields = map_jira_issue(
                issue, base_url, assignee_resolver=resolver,
                epic_field=epic_field, confluence_base_url=confluence_base,
                sprint_field=sprint_field, epic_override=epic_override,
                remote_confluence_links=remote_confluence_links,
            )
            sprint_id = _resolve_sprint_id(db, sprint_cache, fields.get("sprint_name") or "")
            jid = fields.get("jira_issue_id")
            if not jid:
                skipped += 1
                continue
            # 다른 공유 범위(테넌트·비공개 프로젝트)의 항목은 덮지도, 같은 키로 새로 만들지도 않는다.
            existing, conflict = _pick_visible(
                scope, db, db.query(WorkItem).filter(WorkItem.jira_issue_id == jid).all(),
            )
            if existing is None and not conflict and fields.get("jira_issue_key"):
                # id 가 없던(Excel 로 들어왔거나 잘못 저장된) 기존 행은 **키(DL-#) 기준**으로
                # 찾아 덮어쓴다 — 중복 생성 대신 정정이 되게 한다.
                existing, conflict = _pick_visible(
                    scope, db,
                    db.query(WorkItem)
                    .filter(WorkItem.jira_issue_key == fields["jira_issue_key"])
                    .order_by(WorkItem.created_at)
                    .all(),
                )
                if existing is not None:
                    existing.jira_issue_id = jid
            if conflict:
                errors.append(f"{fields.get('jira_issue_key') or issue.get('key', '?')}: {_TENANT_CONFLICT_MSG}")
                continue
            changes = _diff_existing(existing, fields) if existing else []
            if not existing:
                action = "create"
            elif changes:
                action = "update"
            else:
                action = "unchanged"
            preview.append(JiraImportItemPreview(
                jira_key=fields["jira_issue_key"], title=fields["title"],
                kanban_status=fields["kanban_status"], action=action, changes=changes,
            ))
            if payload.dry_run:
                if action == "create":
                    created += 1
                elif action == "update":
                    updated += 1
                else:
                    skipped += 1
                continue

            # 사용자가 미리보기에서 고른 항목만 적용 (비우면 전체).
            if payload.only_keys and fields["jira_issue_key"] not in payload.only_keys:
                skipped += 1
                continue
            if action == "unchanged":
                # 변경 없음 — 동기화 시각만 갱신하고 넘어간다.
                existing.jira_synced_at = now
                skipped += 1
                continue

            if existing:
                # Jira-소유 필드 갱신 (PEP 로컬 편집 보존 — content/제목/담당자/마감일 등은
                # 이제 Jira 가 소유해 무조건 반영됨, 자세한 보존 규칙은 _jira_sync_values 참고).
                _apply_jira_fields(existing, fields, now=now)
                if sprint_id:
                    existing.sprint_id = sprint_id
                watchers = list(existing.jira_watchers or [])
                if actor.username not in watchers:
                    watchers.append(actor.username)
                existing.jira_watchers = watchers
                updated += 1
            else:
                item = WorkItem(
                    type=fields["type"],
                    type_label=fields["type_label"],
                    assignee=fields["primary_assignee"],
                    primary_assignee=fields["primary_assignee"],
                    category=fields["category"],
                    title=fields["title"],
                    content=fields["content"],
                    kanban_status=fields["kanban_status"],
                    priority=fields["priority"],
                    started_at=fields["started_at"],
                    closed_at=fields["closed_at"],
                    due_date=fields.get("due_date"),
                    sprint_id=sprint_id,
                    jira_issue_id=fields["jira_issue_id"],
                    jira_issue_key=fields["jira_issue_key"],
                    jira_url=fields["jira_url"],
                    jira_status=fields["jira_status"],
                    jira_status_category=fields.get("jira_status_category"),
                    jira_updated_at=fields["jira_updated_at"],
                    jira_epic=fields.get("jira_epic"),
                    jira_epic_key=fields.get("jira_epic_key"),
                    jira_epic_summary=fields.get("jira_epic_summary"),
                    jira_issue_type=fields.get("jira_issue_type"),
                    jira_parent_key=fields.get("jira_parent_key"),
                    jira_parent_summary=fields.get("jira_parent_summary"),
                    jira_components=fields.get("jira_components"),
                    jira_labels=fields.get("jira_labels"),
                    confluence_url=fields.get("confluence_url"),
                    confluence_links=fields.get("confluence_links"),
                    jira_synced_at=now,
                    jira_watchers=[actor.username],
                    created_by=actor.username,
                    tenant_id=new_tenant_id,
                )
                db.add(item)
                created += 1
        except Exception as exc:  # noqa: BLE001 - 한 이슈 실패가 전체를 막지 않도록
            logger.warning("Jira import 항목 실패 (%s): %s", issue.get("key"), exc)
            errors.append(f"{issue.get('key', '?')}: {str(exc)[:120]}")

    if not payload.dry_run:
        try:
            db.commit()
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            return JiraImportResult(status="error", detail=f"저장 실패: {str(exc)[:200]}")
        audit_logger.record(
            db, action="work_item.jira_import", actor=actor,
            target_type="work_item", target_id=None,
            details={
                "scope": payload.scope, "created": created, "updated": updated, "skipped": skipped,
                "tenant_id": str(new_tenant_id) if new_tenant_id else None,
            },
        )

    return JiraImportResult(
        status="ok",
        applied_jql=jql,
        imported=created,
        updated=updated,
        skipped=skipped,
        total=search.get("total", len(issues)),
        truncated=bool(search.get("truncated")),
        dry_run=payload.dry_run,
        errors=errors,
        items=preview[:200],
    )


# ── Jira 에서 추출한 Excel(.xlsx/.xls) / 복사·붙여넣기 가져오기 (미리보기 전용, 저장 없음) ──
_EXCEL_MAX_ROWS = 2000  # 과도한 업로드로부터의 안전장치
_EXCEL_FILE_MAX_BYTES = 10 * 1024 * 1024  # 업로드 파일 상한 10MB
_PASTE_MAX_BYTES = 2 * 1024 * 1024  # 붙여넣기 텍스트 상한 2MB
_EXCEL_SAVE_ITEMS_MAX = 200  # 저장 응답의 행별 상세 상한(라이브 가져오기와 동일)
_EXCEL_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]+-\d+$")
_EXCEL_KEY_MAX = 50       # work_items.jira_issue_key String(50)
_EXCEL_STATUS_MAX = 100   # work_items.jira_status String(100)
_EXCEL_ASSIGNEE_MAX = 100  # work_items.primary_assignee String(100)
_EXCEL_HEADER_SCAN_ROWS = 5  # 헤더가 1행이 아닐 수 있어(제목행 등) 최대 이 행수까지 탐색


def _find_header_in_rows(rows: list[tuple]) -> tuple[Optional[tuple], int, dict[str, int], list[tuple]]:
    """rows 앞부분(최대 _EXCEL_HEADER_SCAN_ROWS 행)에서 key/summary 를 모두 가진 헤더 행을
    찾는다. 반환: (헤더 행 또는 None, 헤더의 rows 내 인덱스, 컬럼 인덱스 맵, 스캔한 후보 행들)."""
    scanned = rows[:_EXCEL_HEADER_SCAN_ROWS]
    for ridx, candidate in enumerate(scanned):
        normalized = [_norm_excel_header(h) for h in candidate]
        candidate_idx: dict[str, int] = {}
        for field, aliases in _EXCEL_HEADER_ALIASES.items():
            for i, h in enumerate(normalized):
                if h in aliases:
                    candidate_idx[field] = i
                    break
        if "key" in candidate_idx and "summary" in candidate_idx:
            return candidate, ridx, candidate_idx, scanned
    return None, -1, {}, scanned


def _extract_jira_rows(tables: list[list[tuple]], db: Session) -> JiraExcelImportResult:
    """표(시트/HTML 표/붙여넣은 TSV) 목록을 순서대로 살펴 key/summary 헤더를 가진 첫 표를
    찾아 JiraExcelRow 목록으로 변환한다. 파일 업로드(import_excel)와 복사·붙여넣기
    (import_paste) 가 공유하는 핵심 로직 — 표가 여러 개(예: Jira 요약 표 + 실제 이슈 표)
    있어도 순서대로 확인해 첫 번째로 헤더를 찾은 표를 사용한다."""
    tables = [t for t in tables if t]
    if not tables:
        return JiraExcelImportResult(status="error", detail="빈 파일입니다.")

    header_row: Optional[tuple] = None
    header_row_idx = -1
    col_idx: dict[str, int] = {}
    data_rows: list[tuple] = []
    scan_report: list[str] = []
    for t_idx, table_rows in enumerate(tables):
        h, hidx, cidx, scanned = _find_header_in_rows(table_rows)
        if h is not None:
            header_row, header_row_idx, col_idx = h, hidx, cidx
            data_rows = table_rows[hidx + 1:]
            break
        scanned_desc = "; ".join(
            f"{i + 1}행: {', '.join(str(v) for v in r if v) or '(빈 행)'}"
            for i, r in enumerate(scanned)
        )
        scan_report.append(f"[표 {t_idx + 1}] {scanned_desc}")

    if header_row is None:
        table_note = f"표 {len(tables):,}개 확인 — " if len(tables) > 1 else ""
        return JiraExcelImportResult(
            status="error",
            detail=(
                f"필수 컬럼(key, summary)을 찾을 수 없습니다 (표마다 최대 "
                f"{_EXCEL_HEADER_SCAN_ROWS}행까지 확인, {table_note}각 표의 첫 행들: "
                + " / ".join(scan_report) + ")"
            ),
        )

    cfg = _get_config(db)
    base_url = (cfg.get("base_url") or "").rstrip("/")
    roster_by_lower = _build_assignee_roster(db)

    def cell(r: tuple, field: str) -> str:
        idx = col_idx.get(field)
        return _excel_cell_str(r[idx]) if idx is not None and idx < len(r) else ""

    out_rows: list[JiraExcelRow] = []
    matched = 0
    truncated = False
    seen_keys: set[str] = set()
    duplicates: list[str] = []
    for r in data_rows:
        if r is None or all(v is None or v == "" for v in r):
            continue
        key = cell(r, "key")
        if not key:
            continue
        if len(out_rows) >= _EXCEL_MAX_ROWS:
            # 상한을 넘는 유효 행이 더 있다 — 조용히 자르지 않고 truncated 로 알린다.
            truncated = True
            break
        if key in seen_keys:
            if key not in duplicates:
                duplicates.append(key)
        else:
            seen_keys.add(key)
        assignee_raw = cell(r, "assignee")
        assignee_name, is_matched = _match_excel_assignee(assignee_raw, roster_by_lower)
        if is_matched:
            matched += 1
        out_rows.append(JiraExcelRow(
            key=key,
            jira_url=f"{base_url}/browse/{key}" if base_url else None,
            summary=cell(r, "summary"),
            issue_type=cell(r, "issue_type"),
            status=cell(r, "status"),
            assignee_raw=assignee_raw,
            assignee_name=assignee_name,
            assignee_matched=is_matched,
            created=_excel_date_only(cell(r, "created")),
            resolved=cell(r, "resolved"),
            due_date=cell(r, "due_date"),
            environment=_strip_inline_html(cell(r, "environment")),
            description=_strip_inline_html(cell(r, "description")),
        ))

    return JiraExcelImportResult(
        status="ok", total=len(out_rows), matched=matched, rows=out_rows,
        truncated=truncated, duplicates=duplicates,
    )


@router.post("/import/excel", response_model=JiraExcelImportResult)
def import_excel(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Jira 에서 내려받은 이슈 목록 Excel(.xlsx/.xls) 을 파싱해 테이블로 보여준다.

    WorkItem 으로 저장하지 않는 순수 미리보기 기능 — 담당자 셀("이름 회사")에서
    이름을 추출해 등록된 담당자(Settings ▸ 담당자) 레지스트리와 매칭한다.

    동기 핸들러(`def`)라 스레드풀에서 돈다 — openpyxl/xlrd 파싱이 이벤트 루프(SSE 하트비트 등)를
    막지 않는다. 파일은 상한+1 바이트까지만 읽어 10MB 를 넘으면 413 으로 거절한다.
    """
    fname = (file.filename or "").lower()
    if not fname.endswith((".xlsx", ".xlsm", ".xls")):
        return JiraExcelImportResult(status="error", detail=".xlsx/.xls 파일만 업로드할 수 있습니다.")

    raw = file.file.read(_EXCEL_FILE_MAX_BYTES + 1)
    if len(raw) > _EXCEL_FILE_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="파일이 너무 큽니다 — 최대 10MB 까지 올릴 수 있습니다. 필요한 열·행만 남겨 다시 내보내세요.",
        )
    try:
        if fname.endswith(".xls"):
            if _looks_like_html(raw):
                # Jira '엑셀(전체 필드)' 내보내기 — 확장자만 .xls, 실제로는 HTML 표(여러 개일 수 있음).
                tables = _read_html_tables(raw)
            else:
                tables = [list(_read_xls_rows(raw))]
        else:
            wb = openpyxl.load_workbook(BytesIO(raw), data_only=True, read_only=True)
            ws = wb.active
            if ws is None:
                return JiraExcelImportResult(status="error", detail="시트를 찾을 수 없습니다.")
            tables = [list(ws.iter_rows(values_only=True))]
    except Exception as exc:  # noqa: BLE001
        return JiraExcelImportResult(status="error", detail=f"엑셀 파일을 읽을 수 없습니다: {str(exc)[:150]}")

    return _extract_jira_rows(tables, db)


@router.post("/import/paste", response_model=JiraExcelImportResult)
def import_paste(
    payload: JiraExcelPasteRequest,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """엑셀/Jira 표를 복사해 그대로 붙여넣은 텍스트를 파싱한다(파일 업로드 없이).
    브라우저에서 표를 드래그로 복사하면 클립보드에 탭(TSV) 구분 텍스트가 담기는 것을
    이용 — 파일 업로드(import_excel)와 동일한 헤더 탐색/매칭 로직을 공유한다.
    붙여넣기는 2MB(UTF-8) 를 넘으면 413 으로 거절한다."""
    if len(payload.text.encode("utf-8")) > _PASTE_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="붙여넣은 내용이 너무 큽니다 — 최대 2MB 까지 붙여넣을 수 있습니다. 나눠서 붙여넣거나 파일로 올리세요.",
        )
    text = payload.text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln for ln in text.split("\n") if ln.strip() != ""]
    if not lines:
        return JiraExcelImportResult(status="error", detail="붙여넣은 내용이 비어 있습니다.")
    rows: list[tuple] = [tuple(cell.strip() for cell in ln.split("\t")) for ln in lines]
    return _extract_jira_rows([rows], db)


# 엑셀 저장이 기존 업무에서 바꿀 수 있는 필드(표시 순서 = 변경 diff 순서).
_EXCEL_SAVE_FIELDS: tuple[tuple[str, str], ...] = (
    ("title", "제목"),
    ("content", "내용"),
    ("kanban_status", "진행 상태"),
    ("jira_status", "Jira 상태"),
    ("due_date", "마감일"),
    ("closed_at", "완료일"),
    ("primary_assignee", "담당자"),
    ("jira_url", "Jira 링크"),
)
_EXCEL_SAVE_LABELS = dict(_EXCEL_SAVE_FIELDS)
_EXCEL_DUP_MSG = "요청 안에서 중복된 키입니다 — 첫 행만 반영합니다."


def _excel_str(v) -> str:
    return "" if v is None else str(v)


def _excel_row_error(key: str, row: JiraExcelRow) -> Optional[str]:
    """DB 에 쓰기 전에 거를 수 있는 행 오류 — 길이 초과는 flush 에서 터지기 전에 막는다."""
    if len(key) > _EXCEL_KEY_MAX:
        return f"이슈 키가 {_EXCEL_KEY_MAX}자를 넘습니다."
    if not _EXCEL_KEY_RE.match(key):
        return "이슈 키 형식이 아닙니다 (예: PROJ-123)."
    if len((row.status or "").strip()) > _EXCEL_STATUS_MAX:
        return f"Jira 상태가 {_EXCEL_STATUS_MAX}자를 넘습니다."
    return None


def _excel_row_values(row: JiraExcelRow) -> dict:
    """엑셀 행 → 정규화한 값. 빈 셀은 빈 문자열/None 으로 남겨 '기존 값 유지' 를 판단하게 한다."""
    status_name = (row.status or "").strip()
    kanban = _map_excel_status_to_kanban(status_name) if status_name else None
    due_dt = _parse_excel_date(row.due_date)
    resolved_dt = _parse_excel_date(row.resolved)
    # assignee_name 은 미리보기 단계(_match_excel_assignee)에서 이미 담당자 레지스트리와
    # 매칭 시도된 값 — 매칭 실패해도 원본 첫 토큰이 담겨 있어 빈 문자열이 아닌 한 그대로 쓴다.
    assignee = (row.assignee_name or "").strip()[:_EXCEL_ASSIGNEE_MAX]
    return {
        "summary": (row.summary or "").strip(),
        "description": (row.description or "").strip(),
        "status": status_name,
        "kanban": kanban,
        "due_date": due_dt.date() if due_dt else None,
        "closed_at": resolved_dt if kanban == "done" else None,
        "started_at": _parse_excel_date(row.created),
        "assignee": assignee,
        "issue_type": row.issue_type,
    }


def _excel_update_plan(existing: WorkItem, vals: dict, jira_url: Optional[str]) -> dict[str, Any]:
    """기존 업무에 실제로 쓸 값(바뀌는 필드만).

    보존 규칙(정책 ②): 빈 셀은 기존 값 유지 · 제목/Jira 상태/마감일은 엑셀이 소유 ·
    본문(content)/칸반 상태는 기존 값이 비었을 때만 채움 · jira_url 은 서버 base_url 로만.
    diff(dry_run)와 적용이 이 한 함수만 보므로 둘이 어긋나지 않는다."""
    plan: dict[str, Any] = {}
    if vals["summary"]:
        plan["title"] = vals["summary"][:200]
    if vals["status"]:
        plan["jira_status"] = vals["status"]
    if vals["due_date"]:
        plan["due_date"] = vals["due_date"]
    body = vals["description"] or vals["summary"]
    if body and not (existing.content or "").strip():
        plan["content"] = body
    if vals["kanban"] and not (existing.kanban_status or "").strip():
        plan["kanban_status"] = vals["kanban"]
    if jira_url:
        plan["jira_url"] = jira_url
    if vals["closed_at"] and not existing.closed_at:
        plan["closed_at"] = vals["closed_at"]
    cur_assignee = (existing.primary_assignee or "").strip()
    if vals["assignee"] and (not cur_assignee or cur_assignee == "(미할당)"):
        plan["primary_assignee"] = vals["assignee"]
    return {a: v for a, v in plan.items() if _excel_str(getattr(existing, a, None)) != _excel_str(v)}


@router.post("/import/excel/save", response_model=JiraExcelSaveResult)
def import_excel_save(
    payload: JiraExcelSaveRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    """import_excel/import_paste 로 미리 확인한 행을 실제 업무 관리 게시판(work_items)에
    저장한다. 파일을 다시 읽지 않고 프론트가 들고 있던 미리보기 rows 를 그대로 받는다.

    라이브 JQL 가져오기(POST /import)는 `jira_issue_id`(Jira 내부 불변 ID)로 dedup 하지만,
    엑셀에는 그 값이 없으므로 여기서는 `jira_issue_key`(예: PROJ-123)로 dedup 한다.

    - ``dry_run`` 이면 아무것도 바꾸지 않고 행별 action(create/update/skip/error)과 변경 필드만 돌려준다.
    - 적용은 ``only_keys`` 의 키만(None 이면 전체). 행마다 savepoint + flush 라 한 행의 DB 오류는
      그 행만 되돌리고 ``action="error"`` 로 보고한다(부분 성공, 정책 ③).
    - 호출자에게 보이지 않는 업무(다른 테넌트·비공개 프로젝트)와 키가 겹치면 갱신도 생성도 하지 않는다.
    - 같은 요청 안의 중복 키는 첫 행만 쓰고 나머지는 skip + warnings.
    - 동기 핸들러(`def`) — 스레드풀에서 돌아 이벤트 루프를 막지 않는다.
    """
    if len(payload.rows) > _EXCEL_MAX_ROWS:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"한 번에 저장할 수 있는 행은 최대 {_EXCEL_MAX_ROWS:,}개입니다. 나눠서 저장하세요.",
        )
    new_tenant_id = _resolve_import_tenant(
        db, scope, payload.tenant_id, require_choice=not payload.dry_run,
        explicit="tenant_id" in payload.model_fields_set,
    )

    cfg = _get_config(db)
    base_url = (cfg.get("base_url") or "").strip().rstrip("/")
    only: Optional[set[str]] = None
    if payload.only_keys is not None and not payload.dry_run:
        only = {(k or "").strip() for k in payload.only_keys}
    now = datetime.utcnow()

    keys = [(row.key or "").strip() for row in payload.rows]
    # 기존 업무를 키 한 번에 미리 조회(행마다 SELECT 하던 N+1 제거).
    lookup = {k for k in keys if k and len(k) <= _EXCEL_KEY_MAX and _EXCEL_KEY_RE.match(k)}
    existing_by_key: dict[str, list[WorkItem]] = {}
    if lookup:
        for wi in (
            db.query(WorkItem)
            .filter(WorkItem.jira_issue_key.in_(lookup))
            .order_by(WorkItem.created_at)
            .all()
        ):
            existing_by_key.setdefault(wi.jira_issue_key, []).append(wi)

    created = updated = skipped = 0
    errors: list[str] = []
    warnings: list[str] = []
    items: list[JiraExcelSaveItem] = []
    applied_keys: list[str] = []
    seen: set[str] = set()

    def _fail(item: JiraExcelSaveItem, msg: str) -> None:
        item.action = "error"
        item.error = msg
        item.changes = []
        errors.append(f"{item.jira_key or '(키 없음)'}: {msg}")
        items.append(item)

    for row, key in zip(payload.rows, keys):
        if not key:
            skipped += 1
            items.append(JiraExcelSaveItem(
                jira_key="", title=(row.summary or "")[:200], action="skip", error="이슈 키가 비어 있습니다.",
            ))
            continue
        if key in seen:
            skipped += 1
            warnings.append(f"{key}: {_EXCEL_DUP_MSG}")
            items.append(JiraExcelSaveItem(
                jira_key=key, title=(row.summary or "")[:200], action="skip", error=_EXCEL_DUP_MSG,
            ))
            continue
        seen.add(key)

        item = JiraExcelSaveItem(jira_key=key, title=(row.summary or key)[:200], action="skip")
        if only is not None and key not in only:
            skipped += 1
            items.append(item)
            continue
        row_err = _excel_row_error(key, row)
        if row_err:
            _fail(item, row_err)
            continue
        existing, conflict = _pick_visible(scope, db, existing_by_key.get(key, []))
        if conflict:
            _fail(item, _TENANT_CONFLICT_MSG)
            continue

        vals = _excel_row_values(row)
        # 클라이언트가 보낸 row.jira_url 은 쓰지 않는다(javascript: 링크 방지) — 서버 설정으로 다시 만든다.
        jira_url = f"{base_url}/browse/{key}" if base_url else None
        plan: dict[str, Any] = {}
        if existing is not None:
            plan = _excel_update_plan(existing, vals, jira_url)
            item.action = "update" if plan else "skip"
            item.title = _excel_str(plan.get("title", existing.title))
            item.kanban_status = _excel_str(plan.get("kanban_status", existing.kanban_status))
            item.changes = [
                JiraExcelFieldChange(
                    field=attr, label=_EXCEL_SAVE_LABELS.get(attr, attr),
                    before=_excel_str(getattr(existing, attr, None))[:300],
                    after=_excel_str(plan[attr])[:300],
                )
                for attr, _label in _EXCEL_SAVE_FIELDS if attr in plan
            ]
        else:
            item.action = "create"
            item.title = (vals["summary"] or key)[:200]
            item.kanban_status = vals["kanban"] or "todo"

        if item.action == "skip":
            skipped += 1
            items.append(item)
            continue
        if payload.dry_run:
            if item.action == "create":
                created += 1
            else:
                updated += 1
            items.append(item)
            continue

        try:
            with db.begin_nested():
                if existing is not None:
                    for attr, val in plan.items():
                        setattr(existing, attr, val)
                    if "primary_assignee" in plan:
                        existing.assignee = plan["primary_assignee"]
                    existing.jira_synced_at = now
                    watchers = list(existing.jira_watchers or [])
                    if actor.username not in watchers:
                        watchers.append(actor.username)
                    existing.jira_watchers = watchers
                else:
                    wtype, type_label = map_issue_type(vals["issue_type"])
                    assignee_name = vals["assignee"] or "(미할당)"
                    db.add(WorkItem(
                        type=wtype,
                        type_label=type_label,
                        assignee=assignee_name,
                        primary_assignee=assignee_name,
                        category="Jira",
                        title=item.title,
                        content=vals["description"] or vals["summary"] or key,
                        kanban_status=item.kanban_status,
                        started_at=vals["started_at"] or now,
                        closed_at=vals["closed_at"],
                        due_date=vals["due_date"],
                        jira_issue_key=key,
                        jira_url=jira_url,
                        jira_status=vals["status"] or None,
                        jira_synced_at=now,
                        jira_watchers=[actor.username],
                        created_by=actor.username,
                        tenant_id=new_tenant_id,
                    ))
                db.flush()
        except Exception as exc:  # noqa: BLE001 - 한 행 실패는 그 행만 되돌린다(savepoint)
            logger.warning("Jira Excel 저장 항목 실패 (%s): %s", key, exc)
            _fail(item, f"저장 실패: {str(exc).splitlines()[0][:160] if str(exc) else type(exc).__name__}")
            continue

        if item.action == "create":
            created += 1
        else:
            updated += 1
        applied_keys.append(key)
        items.append(item)

    if payload.dry_run:
        db.rollback()
    else:
        try:
            db.commit()
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            return JiraExcelSaveResult(status="error", detail=f"저장 실패: {str(exc)[:200]}")
        audit_logger.record(
            db, action="work_item.jira_excel_import", actor=actor,
            target_type="work_item", target_id=None,
            details={
                "created": created, "updated": updated, "skipped": skipped, "failed": len(errors),
                "tenant_id": str(new_tenant_id) if new_tenant_id else None,
                "keys": applied_keys[:200],
            },
        )

    return JiraExcelSaveResult(
        status="ok",
        imported=created,
        updated=updated,
        skipped=skipped,
        total=len(payload.rows),
        truncated=len(items) > _EXCEL_SAVE_ITEMS_MAX,
        dry_run=payload.dry_run,
        errors=errors,
        warnings=warnings,
        tenant_id=new_tenant_id,
        items=items[:_EXCEL_SAVE_ITEMS_MAX],
    )


# ── 양방향 push: PEP 상태 → Jira 반영 (Phase 2) ─────────────────────────────────
@router.post("/push/{item_id}", response_model=JiraPushResult)
async def push_to_jira(
    item_id: str,
    payload: JiraPushRequest,
    db: Session = Depends(get_db),
    actor: User = Depends(require_operator),
    scope: TenantScope = Depends(get_tenant_scope),
):
    item = _get_visible_item(db, scope, item_id)
    if not item.jira_issue_key:
        return JiraPushResult(status="not_linked", detail="Jira 와 연결되지 않은 업무입니다.")

    cfg = _get_config(db)
    if not cfg.get("base_url") or not cfg.get("enabled", False):
        return JiraPushResult(status="error", detail="Jira 연동이 비활성화되었거나 URL 미설정.")
    token, _auth_type = _user_credential(db, actor.username)
    if not token:
        return JiraPushResult(status="error", detail="내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다 (설정 > 연동).")

    key = item.jira_issue_key
    # 세션 만료(401) 시 저장된 SSO 로그인 정보로 자동 재로그인 포함.
    svc, _myself = await _jira_service_verified(db, actor, cfg)
    if svc is None:
        return JiraPushResult(status="error", detail="내 Jira 인증(PAT 또는 세션 쿠키)이 등록되지 않았습니다 (설정 > 연동).")

    # 1) 현재 Jira 상태 + updated 조회 (충돌 감지)
    got = await svc.get_issue(key, fields=["status", "updated"])
    if got.get("status") != "ok":
        return JiraPushResult(status=got.get("status", "error"), detail=got.get("detail", "이슈 조회 실패"))
    jfields = (got["issue"].get("fields") or {})
    jira_updated = parse_jira_dt(jfields.get("updated"))
    if (not payload.force) and item.jira_updated_at and jira_updated and jira_updated > item.jira_updated_at:
        return JiraPushResult(
            status="conflict",
            detail="Jira 쪽이 더 최근에 변경되었습니다. 덮어쓰려면 강제 반영을 선택하세요.",
            jira_status=(jfields.get("status") or {}).get("name"),
        )

    # 1.5) 값 필드 편집 반영 (제목/설명/마감일/우선순위). assignee 는 PEP 담당자명 ↔ Jira username
    #      역매핑이 불안정해 제외한다. summary/description/duedate 는 저위험이라 한 번에 PUT 하고,
    #      priority 는 프로젝트별 우선순위 스킴 차이로 실패할 수 있어 별도 best-effort PUT.
    fields_updated: list[str] = []
    field_errors: list[str] = []
    if payload.push_fields:
        core: dict = {}
        summary = strip_issue_key_prefix(item.title, key)
        if summary:
            core["summary"] = summary[:255]
        if item.content is not None:
            core["description"] = item.content or ""
        if item.due_date:
            core["duedate"] = item.due_date.isoformat()
        if core:
            upd = await svc.update_issue(key, core)
            if upd.get("status") == "ok":
                fields_updated.extend(core.keys())
            else:
                field_errors.append(upd.get("detail", "제목/설명 반영 실패"))
        jira_priority = PEP_PRIORITY_TO_JIRA.get((item.priority or "medium").lower())
        if jira_priority:
            pres = await svc.update_issue(key, {"priority": {"name": jira_priority}})
            if pres.get("status") == "ok":
                fields_updated.append("priority")
            else:
                field_errors.append(f"priority({jira_priority}): {pres.get('detail', '반영 실패')}")

    # 2) 상태 transition
    transitioned = False
    desired_cat = KANBAN_TO_CATEGORY.get(item.kanban_status or "todo", "new")
    current_cat = ((jfields.get("status") or {}).get("statusCategory") or {}).get("key", "")
    if current_cat != desired_cat:
        tr = await svc.get_transitions(key)
        if tr.get("status") != "ok":
            return JiraPushResult(status=tr.get("status", "error"), detail=tr.get("detail", "transition 조회 실패"))
        match = next((t for t in tr["transitions"] if t.get("to_category") == desired_cat), None)
        if not match:
            names = [t.get("name", "") for t in tr["transitions"]]
            return JiraPushResult(
                status="error",
                detail=f"'{item.kanban_status}' 에 해당하는 Jira transition 이 없습니다. 가용: {', '.join(names) or '없음'}",
                available_transitions=names,
            )
        res = await svc.do_transition(key, match["id"])
        if res.get("status") != "ok":
            return JiraPushResult(status=res.get("status", "error"), detail=res.get("detail", "transition 실패"))
        transitioned = True

    # 3) 코멘트 (선택)
    comment_added = False
    if payload.comment and payload.comment.strip():
        cres = await svc.add_comment(key, payload.comment.strip())
        comment_added = cres.get("status") == "ok"

    # 4) 로컬 동기화 메타 갱신 (재조회)
    after = await svc.get_issue(key, fields=["status", "updated"])
    now = datetime.utcnow()
    new_status_name = None
    if after.get("status") == "ok":
        af = after["issue"].get("fields") or {}
        new_status_name = (af.get("status") or {}).get("name")
        item.jira_status = new_status_name
        item.jira_updated_at = parse_jira_dt(af.get("updated")) or item.jira_updated_at
    item.jira_synced_at = now
    db.commit()

    audit_logger.record(
        db, action="work_item.jira_push", actor=actor,
        target_type="work_item", target_id=str(item.id),
        details={
            "key": key, "transitioned": transitioned, "comment": comment_added,
            "fields": fields_updated, "force": payload.force,
        },
    )

    changed = transitioned or comment_added or bool(fields_updated)
    if changed:
        parts = []
        if fields_updated:
            _labels = {"summary": "제목", "description": "설명", "duedate": "마감일", "priority": "우선순위"}
            parts.append("필드(" + ", ".join(_labels.get(f, f) for f in fields_updated) + ")")
        if transitioned:
            parts.append("상태")
        if comment_added:
            parts.append("코멘트")
        detail = "Jira 반영 완료: " + " · ".join(parts)
    else:
        detail = "이미 동기화 상태입니다."
    if field_errors:
        detail += " (일부 실패: " + "; ".join(field_errors[:3]) + ")"
    return JiraPushResult(
        status="ok", detail=detail, transitioned=transitioned,
        comment_added=comment_added, fields_updated=fields_updated, field_errors=field_errors,
        jira_status=new_status_name or (jfields.get("status") or {}).get("name"),
    )
