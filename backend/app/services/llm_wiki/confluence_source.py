"""LLM 위키 Confluence 소스 — 스페이스·상위 페이지·라벨(또는 CQL) 범위의 페이지를 Markdown 문서로 읽는다.

증분: 먼저 본문 없이 페이지 목록(id·버전)만 받고, 지난 동기화와 버전이 같은 페이지는 본문을 받지 않는다
(``kept``). 바뀐·새 페이지만 ``GET /rest/api/content/{id}?expand=body.storage`` 로 받아 storage XML →
에디터 HTML(``confluence_storage``) → Markdown 으로 바꾼다. 청크·임베딩·삭제 판정은 ``sync.py`` 가 한다.

접속: Settings ▸ 연동의 Confluence 주소 + 사용자 SSO 세션(``routers.jira._confluence_service_verified`` —
쿠키 → Jira 세션 승격 → 저장된 SSO 로그인으로 재로그인). 화면에서 누른 동기화는 누른 사람, 주기 동기화는
``config.run_as``(비우면 소스 등록자)의 세션을 쓴다. 자격 증명은 소스에 저장하지 않는다.
보이는 페이지 범위는 그 사용자의 Confluence 권한을 따른다 — 위키에 들어온 문서는 PEP 사용자 모두가 검색한다.
"""
from __future__ import annotations

import html as html_mod
import re
from html.parser import HTMLParser
from typing import Any, Callable, Optional

from sqlalchemy.orm import Session

from app.services import command_trace
from app.services.llm_wiki.sources import SourceError

DEFAULT_MAX_PAGES = 500
HARD_MAX_PAGES = 3000
PAGE_SIZE = 100

Log = Callable[[str, str], None]


def _q(v: str) -> str:
    return '"' + str(v).replace("\\", "\\\\").replace('"', '\\"') + '"'


def _labels(config: dict) -> list[str]:
    raw = config.get("labels") or []
    if isinstance(raw, str):
        raw = raw.split(",")
    return [str(x).strip() for x in raw if str(x).strip()]


def build_cql(config: dict) -> str:
    """범위 → CQL. ``cql`` 을 직접 주면 그 식에 ``type = page`` 만 덧붙인다."""
    custom = str(config.get("cql") or "").strip()
    if custom:
        return f"({custom}) AND type = page"
    space = str(config.get("space_key") or "").strip()
    parent = str(config.get("parent_page_id") or "").strip()
    labels = _labels(config)
    if not (space or parent):
        raise SourceError("Confluence 소스에는 스페이스 키 또는 상위 페이지 ID 가 필요합니다(또는 CQL).")
    if parent and not parent.isdigit():
        raise SourceError("상위 페이지 ID 는 숫자입니다(페이지 URL 의 pageId).")
    parts = ["type = page"]
    if space:
        parts.append(f"space = {_q(space)}")
    if parent:
        parts.append(f"ancestor = {parent}")
    if labels:
        parts.append("label in (" + ", ".join(_q(x) for x in labels) + ")")
    return " AND ".join(parts) + " ORDER BY id"


def max_pages(config: dict) -> int:
    try:
        n = int(config.get("max_pages") or DEFAULT_MAX_PAGES)
    except (TypeError, ValueError):
        n = DEFAULT_MAX_PAGES
    return max(1, min(n, HARD_MAX_PAGES))


def page_path(space_key: str, page_id: str) -> str:
    """문서 경로 — 제목이 바뀌어도 같은 문서로 남도록 페이지 ID 로 정한다."""
    return f"{space_key or 'confluence'}/{page_id}"


# ── HTML → Markdown ──────────────────────────────────────────────────────────

class _MdWriter(HTMLParser):
    """에디터 HTML(``storage_to_editor_html`` 결과) → Markdown. 위키 청크용이라 의미 구조(헤딩·목록·코드·표)만 살린다."""

    BLOCK = {"p", "div", "section", "blockquote", "details", "summary", "figure"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.lists: list[list] = []          # [kind, counter]
        self.pre = 0
        self.code_inline = 0
        self.href: list[Optional[str]] = []
        self.link_text: list[list[str]] = []
        self.row: Optional[list[str]] = None
        self.cell: Optional[list[str]] = None
        self.table_rows = 0
        self.heading = 0

    # 출력 도우미
    def _emit(self, text: str) -> None:
        if self.cell is not None:
            self.cell.append(text)
        elif self.link_text:
            self.link_text[-1].append(text)
        else:
            self.out.append(text)

    def _block(self) -> None:
        if self.cell is not None:
            self.cell.append(" ")
            return
        self.out.append("\n\n")

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        a = dict(attrs)
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self._block()
            self.heading = int(tag[1])
            self._emit("#" * self.heading + " ")
        elif tag in self.BLOCK:
            self._block()
            if tag == "summary":
                self._emit("**")
        elif tag == "br":
            self._emit("\n" if self.pre else "  \n")
        elif tag in ("ul", "ol"):
            if not self.lists:
                self._block()
            self.lists.append([tag, 0])
        elif tag == "li":
            depth = max(0, len(self.lists) - 1)
            kind = self.lists[-1] if self.lists else ["ul", 0]
            kind[1] += 1
            bullet = f"{kind[1]}. " if kind[0] == "ol" else "- "
            self._emit("\n" + "  " * depth + bullet)
        elif tag == "pre":
            self._block()
            self.pre += 1
            self._emit("```\n")
        elif tag == "code" and not self.pre:
            self.code_inline += 1
            self._emit("`")
        elif tag in ("strong", "b"):
            self._emit("**")
        elif tag == "a":
            self.href.append(a.get("href"))
            self.link_text.append([])
        elif tag == "table":
            self._block()
            self.table_rows = 0
        elif tag == "tr":
            self.row = []
        elif tag in ("td", "th"):
            self.cell = []
        elif tag == "hr":
            self._block()
            self._emit("---")
        elif tag == "img":
            alt = (a.get("alt") or "").strip()
            if alt:
                self._emit(f"[이미지: {alt}]")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.heading = 0
            self._block()
        elif tag in self.BLOCK:
            if tag == "summary":
                self._emit("**")
            self._block()
        elif tag in ("ul", "ol"):
            if self.lists:
                self.lists.pop()
            if not self.lists:
                self._block()
        elif tag == "pre":
            self._emit("\n```")
            self.pre = max(0, self.pre - 1)
            self._block()
        elif tag == "code" and not self.pre and self.code_inline:
            self.code_inline -= 1
            self._emit("`")
        elif tag in ("strong", "b"):
            self._emit("**")
        elif tag == "a" and self.link_text:
            text = "".join(self.link_text.pop()).strip()
            href = self.href.pop() if self.href else None
            if href and not href.startswith("data:") and href != text:
                self._emit(f"[{text or href}]({href})")
            else:
                self._emit(text)
        elif tag in ("td", "th") and self.cell is not None:
            text = re.sub(r"\s+", " ", "".join(self.cell)).strip().replace("|", "\\|")
            self.cell = None
            if self.row is not None:
                self.row.append(text)
        elif tag == "tr" and self.row is not None:
            row, self.row = self.row, None
            if row:
                self.out.append("| " + " | ".join(row) + " |\n")
                if self.table_rows == 0:
                    self.out.append("|" + "|".join([" --- "] * len(row)) + "|\n")
                self.table_rows += 1
        elif tag == "table":
            self._block()

    def handle_data(self, data: str) -> None:
        if not data:
            return
        if self.pre:
            self._emit(data)
            return
        text = re.sub(r"\s+", " ", data)
        if self.heading:
            text = text.replace("\n", " ")
        self._emit(text)


def html_to_markdown(html: str) -> str:
    if not (html or "").strip():
        return ""
    w = _MdWriter()
    try:
        w.feed(html)
        w.close()
        md = "".join(w.out)
    except Exception:  # noqa: BLE001 — 깨진 HTML 은 평문으로라도
        md = html_mod.unescape(re.sub(r"<[^>]+>", " ", html))
    # 줄 끝 공백(줄바꿈 표시 두 칸 제외)·빈 줄 정리
    lines = [ln.rstrip() if not ln.endswith("  ") else ln for ln in md.split("\n")]
    md = "\n".join(ln if ln.strip() else "" for ln in lines)
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md.strip() + "\n"


def page_markdown(title: str, url: str, storage: str, *, base_url: str = "", page_id: str = "") -> tuple[str, list[str]]:
    """(Markdown, 변환 경고). 첫 줄 ``# 제목`` 은 문서 제목·청크 헤딩 경로가 된다."""
    from app.services.confluence_storage import storage_to_editor_html

    conv = storage_to_editor_html(storage or "", base_url=base_url, page_id=page_id)
    body = html_to_markdown(conv.get("html") or "")
    head = f"# {title.strip() or page_id}\n\n"
    if url:
        head += f"원문: {url}\n\n"
    return head + body, list(conv.get("warnings") or [])


# ── 읽기 ─────────────────────────────────────────────────────────────────────

async def _service_for(db: Session, username: str, log: Log):
    from app.models.user import User
    from app.routers.jira import _confluence_service_verified, _get_config

    if not username:
        raise SourceError("Confluence 세션을 쓸 사용자가 없습니다 — 소스의 「세션 사용자」를 지정하세요.")
    user = db.query(User).filter(User.username == username).first()
    if user is None:
        raise SourceError(f"세션 사용자 '{username}' 을 찾을 수 없습니다.")
    cfg = _get_config(db)

    def emit(evt: dict) -> None:
        msg = str(evt.get("message") or evt.get("text") or "")
        if msg:
            log(str(evt.get("level") or "info"), msg)

    svc, res = await _confluence_service_verified(db, user, cfg, emit=emit)
    if svc is None or res.get("status") != "ok":
        raise SourceError(f"Confluence 세션 확보 실패({username}): {res.get('detail') or res.get('status')} — "
                          "그 사용자로 로그인해 연동 화면에서 「SSO 자동 로그인」으로 세션을 캡처하세요.")
    return svc


async def read_confluence(db: Session, config: dict, username: str, known: dict[str, str],
                          log: Log) -> tuple[list[tuple[str, str]], set[str], dict[str, dict[str, Any]], str]:
    """(바뀐·새 문서 [(path, markdown)], 버전이 같아 본문을 받지 않은 path 집합, path → {rev, url}, revision).

    ``known`` = 지난 동기화의 path → 원본 버전. 목록에서 빠진 path 는 호출부가 삭제로 판정한다.
    """
    cql = build_cql(config)
    limit_total = max_pages(config)
    svc = await _service_for(db, username, log)
    log("info", f"Confluence {svc.base_url} · 세션 사용자 {username}")
    log("info", f"CQL: {cql}")

    listed: list[dict] = []
    start = 0
    while len(listed) < limit_total:
        command_trace.record("http", svc.base_url, ["GET", "/rest/api/content/search", f"cql={cql}",
                                                    f"start={start}", f"limit={PAGE_SIZE}"])
        res = await svc.list_pages(cql, start=start, limit=PAGE_SIZE)
        if res.get("status") != "ok":
            raise SourceError(f"페이지 목록 조회 실패: {res.get('detail') or res.get('status')}")
        items = res.get("items") or []
        listed.extend(items)
        log("info", f"페이지 목록 {len(listed):,}건")
        if not res.get("next") or not items:
            break
        start += PAGE_SIZE
    if len(listed) > limit_total:
        log("warn", f"최대 페이지 수 {limit_total:,} 를 넘어 나머지는 읽지 않았습니다(소스 설정에서 늘릴 수 있음).")
        listed = listed[:limit_total]

    docs: list[tuple[str, str]] = []
    kept: set[str] = set()
    meta: dict[str, dict[str, Any]] = {}
    seen: set[str] = set()
    failed = 0
    for it in listed:
        pid = str(it.get("id") or "")
        if not pid or pid in seen:
            continue
        seen.add(pid)
        path = page_path(str(it.get("space_key") or ""), pid)
        rev = str(it.get("version") or "")
        meta[path] = {"rev": rev, "url": it.get("url") or ""}
        if rev and known.get(path) == rev:
            kept.add(path)
            continue
        command_trace.record("http", svc.base_url, ["GET", f"/rest/api/content/{pid}", "expand=body.storage,version"])
        got = await svc.get_page(pid)
        if got.get("status") != "ok":
            failed += 1
            log("warn", f"건너뜀 '{it.get('title') or pid}': {got.get('detail') or got.get('status')}")
            if path in known:
                kept.add(path)      # 받기 실패는 삭제가 아니다 — 지난 내용을 유지
            if got.get("auth_failed"):
                raise SourceError("Confluence 세션이 중간에 만료됐습니다. 다시 동기화하세요.")
            continue
        page = got.get("page") or {}
        md, warns = page_markdown(page.get("title") or it.get("title") or pid, page.get("url") or it.get("url") or "",
                                  page.get("body_storage") or "", base_url=svc.base_url, page_id=pid)
        for w in warns[:3]:
            log("warn", f"{page.get('title') or pid}: {w}")
        docs.append((path, md))
        meta[path]["rev"] = str(page.get("version") or rev)
    log("info", f"본문 받음 {len(docs):,} · 버전 같음 {len(kept) - min(failed, len(kept)):,} · 실패 {failed:,}")
    revision = f"confluence@{len(seen)}p"
    return docs, kept, meta, revision
