"""Markdown → 헤딩 경로 단위 청크 (순수 함수 — DB·네트워크 없음).

- 코드 펜스(```` ``` ````/``~~~``) 안의 ``#`` 은 헤딩으로 보지 않는다.
- 절(헤딩 ~ 다음 같은/상위 헤딩 직전)이 청크 1개다. ``max_chars`` 를 넘으면 빈 줄(문단) 경계에서 나누고,
  문단 하나가 그래도 길면 줄 경계에서 자른다. 코드 펜스 안은 문단 경계로 보지 않는다.
- 본문이 없는(헤딩만 있는) 절은 버리고, 너무 짧은 꼬리 조각은 앞 조각에 붙인다.
- 각 청크는 ``heading_path``("문서 제목 › 2. 설치 › 2.1 준비")와 원문 줄 범위(1부터)를 갖는다 — 인용 링크용.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
FENCE_RE = re.compile(r"^\s*(```|~~~)")
DEFAULT_MAX_CHARS = 2400   # 한국어 기준 대략 800~1000 토큰
MIN_TAIL_CHARS = 200
PATH_SEP = " › "


@dataclass
class Heading:
    level: int
    text: str
    line: int


@dataclass
class Chunk:
    ordinal: int
    heading_path: str
    text: str
    line_from: int
    line_to: int


@dataclass
class ParsedDoc:
    title: str
    headings: list[Heading] = field(default_factory=list)
    chunks: list[Chunk] = field(default_factory=list)
    line_count: int = 0


def sha256(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8", "replace")).hexdigest()


def _clean_heading(text: str) -> str:
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*_]{1,3}([^*_]+)[*_]{1,3}", r"\1", text)
    return text.strip()


def parse_headings(lines: list[str]) -> list[Heading]:
    out: list[Heading] = []
    in_fence = False
    for i, line in enumerate(lines, start=1):
        if FENCE_RE.match(line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        m = HEADING_RE.match(line)
        if m:
            out.append(Heading(level=len(m.group(1)), text=_clean_heading(m.group(2)), line=i))
    return out


def _split_long(body: list[tuple[int, str]], max_chars: int) -> list[list[tuple[int, str]]]:
    """(줄번호, 줄) 목록을 max_chars 이하 조각으로 — 문단 경계 우선, 코드 펜스는 끊지 않는다."""
    paragraphs: list[list[tuple[int, str]]] = []
    cur: list[tuple[int, str]] = []
    in_fence = False
    for ln, text in body:
        if FENCE_RE.match(text):
            in_fence = not in_fence
        cur.append((ln, text))
        if not in_fence and not text.strip():
            paragraphs.append(cur)
            cur = []
    if cur:
        paragraphs.append(cur)

    pieces: list[list[tuple[int, str]]] = []
    buf: list[tuple[int, str]] = []
    size = 0
    for para in paragraphs:
        psize = sum(len(t) + 1 for _, t in para)
        if psize > max_chars:
            if buf:
                pieces.append(buf)
                buf, size = [], 0
            sub: list[tuple[int, str]] = []
            ssize = 0
            for item in para:
                if ssize + len(item[1]) + 1 > max_chars and sub:
                    pieces.append(sub)
                    sub, ssize = [], 0
                sub.append(item)
                ssize += len(item[1]) + 1
            if sub:
                pieces.append(sub)
            continue
        if size + psize > max_chars and buf:
            pieces.append(buf)
            buf, size = [], 0
        buf.extend(para)
        size += psize
    if buf:
        pieces.append(buf)
    # 너무 짧은 꼬리는 앞 조각에 붙인다
    if len(pieces) >= 2 and sum(len(t) for _, t in pieces[-1]) < MIN_TAIL_CHARS:
        tail = pieces.pop()
        pieces[-1].extend(tail)
    return pieces


def chunk_markdown(content: str, *, doc_title: str = "", max_chars: int = DEFAULT_MAX_CHARS) -> ParsedDoc:
    content = (content or "").replace("\r\n", "\n").replace("\r", "\n")
    lines = content.split("\n")
    headings = parse_headings(lines)
    title = doc_title or next((h.text for h in headings if h.level == 1), "") or (headings[0].text if headings else "")
    doc = ParsedDoc(title=title or "문서", headings=headings, line_count=len(lines))

    # 절 경계: 헤딩 줄들. 첫 헤딩 전 본문은 문서 제목 절로 본다.
    bounds = [h.line for h in headings]
    sections: list[tuple[list[Heading], int, int]] = []  # (경로 헤딩들, 본문 시작 줄, 끝 줄)
    stack: list[Heading] = []
    first = bounds[0] if bounds else len(lines) + 1
    if first > 1:
        sections.append(([], 1, first - 1))
    for idx, h in enumerate(headings):
        while stack and stack[-1].level >= h.level:
            stack.pop()
        stack.append(h)
        end = (headings[idx + 1].line - 1) if idx + 1 < len(headings) else len(lines)
        sections.append((list(stack), h.line + 1, end))

    ordinal = 0
    for path_heads, start, end in sections:
        body = [(ln, lines[ln - 1]) for ln in range(start, end + 1) if 1 <= ln <= len(lines)]
        if not any(t.strip() for _, t in body):
            continue
        names = [h.text for h in path_heads]
        if names and names[0] == doc.title:
            names = names[1:]
        heading_path = PATH_SEP.join([doc.title, *names])
        for piece in _split_long(body, max_chars):
            text = "\n".join(t for _, t in piece).strip()
            if not text:
                continue
            doc.chunks.append(Chunk(ordinal=ordinal, heading_path=heading_path[:600], text=text,
                                    line_from=piece[0][0], line_to=piece[-1][0]))
            ordinal += 1
    return doc


def embedding_text(heading_path: str, text: str, limit: int = 6000) -> str:
    """임베딩 입력 — 헤딩 경로를 앞에 붙여 짧은 절도 문맥을 갖게 한다."""
    return f"{heading_path}\n\n{text}"[:limit]
