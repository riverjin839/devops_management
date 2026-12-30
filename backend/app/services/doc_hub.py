"""문서 허브 고도화 서비스 — 버전 스냅샷(D-291)·AI 정리 제안(D-293)·메신저 알림·묶음 내보내기/가져오기(D-294)."""
from __future__ import annotations

import html as html_mod
import io
import json
import logging
import re
import zipfile
from datetime import datetime
from typing import Optional
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.doc_hub import DocProposal, WorkGuideVersion
from app.models.work_guide import WorkGuide
from app.services.guide_access import DOC_TYPES, filter_visible
from app.services.tenant_scope import TenantScope

logger = logging.getLogger(__name__)

MAX_VERSIONS = 50          # 문서 1건당 보관하는 스냅샷 상한 — 넘으면 오래된 것부터 지운다
MAX_SOURCES = 12           # AI 정리에 한 번에 넣는 문서 수
_SOURCE_CHARS = 6000       # 문서 1건당 LLM 에 넣는 글자 수


# ── 버전(D-291) ────────────────────────────────────────────────────────────────

def snapshot_version(db: Session, guide: WorkGuide, editor: Optional[str]) -> None:
    """저장 직전 제목·본문을 스냅샷으로 남긴다(커밋은 호출부)."""
    last = db.query(func.max(WorkGuideVersion.version)).filter(WorkGuideVersion.guide_id == guide.id).scalar() or 0
    db.add(WorkGuideVersion(guide_id=guide.id, version=last + 1, title=guide.title,
                            content=guide.content, edited_by=editor))
    stale = (db.query(WorkGuideVersion.id).filter(WorkGuideVersion.guide_id == guide.id)
             .order_by(WorkGuideVersion.version.desc()).offset(MAX_VERSIONS - 1).all())
    if stale:
        db.query(WorkGuideVersion).filter(WorkGuideVersion.id.in_([s.id for s in stale])) \
            .delete(synchronize_session=False)


# ── 메신저 알림 ────────────────────────────────────────────────────────────────

def notify(db: Session, event: str, subject: str, body: str) -> Optional[str]:
    """문서 허브 설정의 알림 채널로 보낸다. 보내지 않았거나 실패하면 사유를, 보냈으면 None 을 돌려준다."""
    from app.models.notification_channel import NotificationChannel
    from app.routers.doc_hub import load_settings
    from app.services.notifier import send_via_channel

    cfg = load_settings(db)
    if not cfg.notify_channel_id:
        return "알림 채널이 없습니다"
    if (event == "approve" and not cfg.notify_on_approve) or (event == "incident" and not cfg.notify_on_incident):
        return "이 알림은 꺼져 있습니다"
    channel = db.query(NotificationChannel).filter(NotificationChannel.id == cfg.notify_channel_id).first()
    if channel is None or not channel.enabled:
        return "알림 채널이 없거나 꺼져 있습니다"
    try:
        log = send_via_channel(db, channel, subject, body)
        return None if log.status == "sent" else (log.error or log.status)
    except Exception as e:  # noqa: BLE001 — 메신저가 죽어도 문서 작업은 끝난다
        logger.warning("doc_hub notify failed: %s", e)
        db.rollback()
        return str(e)[:300]


# ── 작업·장애 기록 → 문서(D-292) ─────────────────────────────────────────────

def _text_html(text: Optional[str]) -> str:
    """업무 본문은 HTML 이거나 평문이다 — 평문이면 문단으로 감싼다."""
    t = (text or "").strip()
    if not t:
        return "<p>-</p>"
    if re.search(r"</(p|li|h[1-6]|div|table)>", t):
        return t
    return "".join(f"<p>{html_mod.escape(line)}</p>" for line in t.split("\n") if line.strip())


def work_item_html(item, comments) -> str:
    e = html_mod.escape
    when = f"{item.started_at:%Y-%m-%d %H:%M}" + (f" ~ {item.closed_at:%Y-%m-%d %H:%M}" if item.closed_at else "")
    rows = [("담당", item.assignee), ("서비스", item.service or "-"), ("분류", item.category or "-"), ("기간", when)]
    out = ["<table><tbody>" + "".join(f"<tr><th>{k}</th><td>{e(str(v))}</td></tr>" for k, v in rows) + "</tbody></table>"]
    if item.type == "issue":
        out += ["<h2>현상</h2>", _text_html(item.content)]
        if item.detail_content:
            out += ["<h2>상세</h2>", _text_html(item.detail_content)]
        out += ["<h2>조치</h2>", _text_html(item.resolution)]
    else:
        out += ["<h2>작업 내용</h2>", _text_html(item.content), "<h2>결과</h2>", _text_html(item.resolution)]
    if comments:
        out.append("<h2>경과</h2><ul>")
        out += [f"<li><strong>{c.created_at:%m-%d %H:%M} {e(c.author_name or c.author or '')}</strong> "
                f"{e(c.body)}</li>" for c in comments]
        out.append("</ul>")
    return "\n".join(out)


# ── AI 정리 제안(D-293) ────────────────────────────────────────────────────────

PROPOSAL_KINDS = {
    "summary": "여러 문서를 하나로 묶은 요약 페이지",
    "sop": "반복 작업을 단계별 표준 절차(SOP)로 정리한 페이지 — 사전 점검·절차·검증·롤백",
    "faq": "자주 묻는 질문과 답(FAQ) 페이지",
    "incident": "장애 대응 이력을 정리한 회고 페이지 — 현상·원인·조치·재발 방지",
}

_SYSTEM = (
    "너는 DevOps 파트의 문서 정리 담당이다. 주어진 문서 조각만 근거로 한국어 문서를 쓴다. "
    "근거에 없는 사실은 만들지 않는다. 결과는 HTML 조각으로만 답한다 — 허용 태그: "
    "h2 h3 p ul ol li table thead tbody tr th td pre code strong em blockquote a. "
    "맨 끝에 <h2>출처</h2> 로 근거 문서 제목 목록을 단다."
)


def _strip_html(value: Optional[str]) -> str:
    text = re.sub(r"<[^>]+>", " ", value or "")
    return re.sub(r"\s+", " ", html_mod.unescape(text)).strip()


def _as_html(text: str) -> str:
    t = (text or "").strip()
    m = re.match(r"^```(?:html)?\s*\n(.*)\n```\s*$", t, re.S)
    t = (m.group(1) if m else t).strip()
    if "<" in t and re.search(r"</(p|h2|h3|li|td|pre)>", t):
        return t
    return markdown_to_html(t)


async def generate_proposal(db: Session, scope: TenantScope, kind: str, source_ids: list[UUID],
                            title: str) -> DocProposal:
    """선택 문서로 LLM 초안을 만들어 제안으로 남긴다. LLM 이 없거나 실패해도 raise 하지 않고 failed 로 남긴다."""
    from app.services.llm import llm_service
    from app.services.llm.prompts import wrap_untrusted

    guides = (filter_visible(scope, db.query(WorkGuide))
              .filter(WorkGuide.id.in_(source_ids[:MAX_SOURCES])).all())
    prop = DocProposal(kind=kind, title=title, source_ids=[str(g.id) for g in guides],
                       created_by=scope.username, status="pending")
    db.add(prop)
    if not guides:
        prop.status, prop.error = "failed", "볼 수 있는 원본 문서가 없습니다"
        db.commit()
        return prop
    excerpts = "\n\n".join(f"[{i}] {g.title}\n{_strip_html(g.content)[:_SOURCE_CHARS]}"
                           for i, g in enumerate(guides, 1))
    prompt = (f"만들 문서: {PROPOSAL_KINDS[kind]}\n제목: {title}\n\n" + wrap_untrusted("원본 문서", excerpts))
    try:
        result = await llm_service.chat_for_purpose("wiki_compile", prompt, system=_SYSTEM,
                                                    options={"temperature": 0.2}, db=db)
        if result.status != "ok" or not (result.text or "").strip():
            prop.status, prop.error = "failed", f"LLM 응답 없음 — {result.error or result.status}"
        else:
            prop.content = _as_html(result.text)
    except Exception as e:  # noqa: BLE001 — fail-safe: LLM 장애는 제안 실패로 기록
        logger.warning("doc proposal LLM failed: %s", e)
        prop.status, prop.error = "failed", f"LLM 호출 실패 — {str(e)[:200]}"
    db.commit()
    db.refresh(prop)
    return prop


# ── 마크다운 → HTML (가져오기용 최소 변환 — 폐쇄망이라 외부 패키지 없이) ────────

def _inline(s: str) -> str:
    s = html_mod.escape(s, quote=False)
    s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<![*\w])\*([^*]+)\*(?!\w)", r"<em>\1</em>", s)
    return re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', s)


def markdown_to_html(md: str) -> str:
    out: list[str] = []
    para: list[str] = []
    lst: Optional[str] = None
    lines = (md or "").replace("\r\n", "\n").split("\n")
    i = 0

    def flush() -> None:
        nonlocal lst
        if para:
            out.append(f"<p>{_inline(' '.join(para))}</p>")
            para.clear()
        if lst:
            out.append(f"</{lst}>")
            lst = None

    while i < len(lines):
        line = lines[i]
        if line.startswith("```"):
            flush()
            body = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                body.append(lines[i])
                i += 1
            out.append(f"<pre><code>{html_mod.escape(chr(10).join(body), quote=False)}</code></pre>")
        elif m := re.match(r"^(#{1,6})\s+(.*)$", line):
            flush()
            level = min(max(len(m.group(1)), 1), 3)
            out.append(f"<h{level}>{_inline(m.group(2))}</h{level}>")
        elif m := re.match(r"^\s*([-*]|\d+\.)\s+(.*)$", line):
            kind = "ol" if m.group(1)[0].isdigit() else "ul"
            if para:
                out.append(f"<p>{_inline(' '.join(para))}</p>")
                para.clear()
            if lst != kind:
                if lst:
                    out.append(f"</{lst}>")
                out.append(f"<{kind}>")
                lst = kind
            out.append(f"<li>{_inline(m.group(2))}</li>")
        elif not line.strip():
            flush()
        else:
            if lst:
                flush()
            para.append(line.strip())
        i += 1
    flush()
    return "\n".join(out)


# ── 묶음 내보내기 / 가져오기(D-294) ──────────────────────────────────────────

def _safe_name(title: str) -> str:
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", title or "untitled").strip(" .")
    return name[:80] or "untitled"


def export_zip(db: Session, scope: TenantScope, root_id: Optional[UUID] = None) -> bytes:
    """볼 수 있는 문서를 위계 그대로 폴더로 묶는다 — 하위가 있는 문서는 `제목/` 폴더 + `제목.html`.

    manifest.json 에 축(유형·서비스·공개 범위)을 남겨 다른 PEP 로 옮겨도 다시 가져올 수 있다.
    """
    guides = filter_visible(scope, db.query(WorkGuide)).order_by(WorkGuide.sort_order, WorkGuide.title).all()
    by_parent: dict[Optional[UUID], list[WorkGuide]] = {}
    ids = {g.id for g in guides}
    for g in guides:
        by_parent.setdefault(g.parent_id if g.parent_id in ids else None, []).append(g)
    roots = [g for g in guides if g.id == root_id] if root_id else by_parent.get(None, [])

    buf = io.BytesIO()
    manifest = []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        def walk(g: WorkGuide, folder: str, used: set[str]) -> None:
            base = _safe_name(g.title)
            name, n = base, 2
            while name in used:
                name, n = f"{base} ({n})", n + 1
            used.add(name)
            path = f"{folder}{name}.html"
            doc = (f"<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>{html_mod.escape(g.title)}</title>"
                   f"</head><body><h1>{html_mod.escape(g.title)}</h1>\n{g.content or ''}</body></html>")
            zf.writestr(path, doc)
            manifest.append({"path": path, "id": str(g.id), "parent_id": str(g.parent_id) if g.parent_id else None,
                             "title": g.title, "doc_type": g.doc_type, "service_key": g.service_key,
                             "status": g.status, "tags": g.tags})
            children = by_parent.get(g.id, [])
            child_used: set[str] = set()
            for c in children:
                walk(c, f"{folder}{name}/", child_used)

        used: set[str] = set()
        for g in roots:
            walk(g, "", used)
        zf.writestr("manifest.json", json.dumps({"exported_at": datetime.utcnow().isoformat(),
                                                 "pages": manifest}, ensure_ascii=False, indent=2))
    return buf.getvalue()


_TITLE_RE = re.compile(r"<title>(.*?)</title>", re.I | re.S)
_BODY_RE = re.compile(r"<body[^>]*>(.*)</body>", re.I | re.S)
_H1_RE = re.compile(r"^\s*<h1>.*?</h1>\s*", re.S)
MAX_IMPORT_FILES = 500
MAX_IMPORT_FILE_BYTES = 10 << 20
MAX_IMPORT_TOTAL_BYTES = 100 << 20


def _page_from_file(name: str, raw: bytes) -> tuple[str, str]:
    text = raw.decode("utf-8", errors="replace")
    stem = name.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    if name.lower().endswith((".html", ".htm")):
        t = _TITLE_RE.search(text)
        body = _BODY_RE.search(text)
        content = _H1_RE.sub("", body.group(1) if body else text, count=1)
        return (html_mod.unescape(t.group(1)).strip() if t else stem), content.strip()
    first = re.match(r"^#\s+(.+)\n", text)
    if first:
        return first.group(1).strip(), markdown_to_html(text[first.end():])
    return stem, markdown_to_html(text)


def import_zip(db: Session, scope: TenantScope, data: bytes, parent_id: Optional[UUID]) -> dict:
    """zip 안의 .md/.html/.txt 를 폴더 위계 그대로 문서로 만든다. 폴더만 있고 같은 이름 파일이 없으면 빈 상위 문서를 만든다."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as e:
        raise ValueError(f"zip 파일이 아닙니다 — {e}") from e
    meta: dict[str, dict] = {}
    if "manifest.json" in zf.namelist():
        try:
            meta = {p["path"]: p for p in json.loads(zf.read("manifest.json")).get("pages", [])}
        except Exception:  # noqa: BLE001 — manifest 가 깨져도 파일만으로 가져온다
            meta = {}
    files = sorted(n for n in zf.namelist()
                   if not n.endswith("/") and n.lower().endswith((".md", ".markdown", ".html", ".htm", ".txt"))
                   and not n.startswith(("__MACOSX/", ".")))
    if len(files) > MAX_IMPORT_FILES:
        raise ValueError(f"파일이 너무 많습니다 — {len(files):,}개 (최대 {MAX_IMPORT_FILES}개)")
    # 압축 해제 크기는 읽기 전에 본다 — 작은 zip 이 수 GB 로 풀리는 압축 폭탄을 막는다.
    total = 0
    for name in files:
        size = zf.getinfo(name).file_size
        if size > MAX_IMPORT_FILE_BYTES:
            raise ValueError(f"파일이 너무 큽니다 — {name} {size // (1 << 20):,}MB (최대 {MAX_IMPORT_FILE_BYTES >> 20:,}MB)")
        total += size
    if total > MAX_IMPORT_TOTAL_BYTES:
        raise ValueError(f"압축을 푼 크기가 너무 큽니다 — {total >> 20:,}MB (최대 {MAX_IMPORT_TOTAL_BYTES >> 20:,}MB)")

    created: dict[str, UUID] = {}   # 폴더 경로("a/b") → 문서 id
    count = 0

    def make(title: str, content: str, parent: Optional[UUID], m: Optional[dict] = None) -> WorkGuide:
        nonlocal count
        m = m or {}
        g = WorkGuide(title=title[:200], content=content, parent_id=parent, created_by=scope.username,
                      author=scope.username, source="pep",
                      doc_type=m.get("doc_type") if m.get("doc_type") in DOC_TYPES else None,
                      service_key=(m.get("service_key") or None) and str(m["service_key"])[:64],
                      status=m.get("status") if m.get("status") in ("draft", "active", "archived") else "draft",
                      tags=(m.get("tags") or None) and str(m["tags"])[:500])
        db.add(g)
        db.flush()
        count += 1
        return g

    def folder_id(folder: str) -> Optional[UUID]:
        if not folder:
            return parent_id
        if folder not in created:
            up, _, name = folder.rpartition("/")
            created[folder] = make(name, "", folder_id(up)).id
        return created[folder]

    # 상위 파일(`a.html`)을 먼저 만들어 같은 이름 폴더(`a/`)의 부모로 쓴다 — 짧은 경로 먼저.
    for name in sorted(files, key=lambda n: (n.count("/"), n)):
        title, content = _page_from_file(name, zf.read(name))
        folder = name.rsplit("/", 1)[0] if "/" in name else ""
        g = make(title, content, folder_id(folder), meta.get(name))
        own_folder = name.rsplit(".", 1)[0]
        created.setdefault(own_folder, g.id)
    db.commit()
    return {"created": count}
