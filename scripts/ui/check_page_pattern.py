#!/usr/bin/env python3
"""기본 화면 패턴(D-311) 검사 — 머리글·머리 줄·행 hover 색을 화면이 따로 정하면 막는다.

카드 그림자·표 행 바탕은 `index.css` 가 자동으로 입히므로 검사하지 않는다. 규칙·고치는 법은 DESIGN_SYSTEM §12.0.
사용: python3 scripts/ui/check_page_pattern.py  (CI frontend job 에서 실행)
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "frontend" / "src"

TINT = r"bg-(?:secondary|muted)(?:/\d+)?(?![\w/-])"
SOFT_HOVER = re.compile(r"(?<![\w:-])hover:bg-(?:secondary|muted)/\d+(?![\w-])")
SOLID_HOVER = re.compile(r"(?<![\w:-])hover:bg-(?:secondary|muted)(?![\w/-])")
BASE_TINT = re.compile(rf"(?<![\w:-]){TINT}")
BORDER_ROW = re.compile(r"(?<![\w-])border-[bt] border-border(?![\w-])")
ROUNDED = re.compile(r"(?<![\w-])rounded(?:-\w+)?(?![\w-])")  # 둥근 항목(메뉴·칩·옆 메뉴)은 행이 아니다
ROW = re.compile(r"<tr\b|(?<![\w-])(?:w-full|grid|flex-1 min-w-0)(?![\w-])")
HEAD_EDGE = re.compile(r"(?<![\w-])border-b(?![\w-])")
STRIP = re.compile(r"(?<![\w-])px-\d[\d.]* py-\d[\d.]*(?![\w-])")
CELL = re.compile(r"<(?:td|th|tr|p|label)\b")
GRID_HEAD = re.compile(r"(?<![\w-])grid(?![\w-]).*(?:text-xs|font-semibold).*text-muted-foreground")
SHARED_HEAD = re.compile(r"\b(?:SHEET_TH|SHEET_HEAD|SortableTh)\b|import \{[^}]*\bTH\b[^}]*\} from")

# 표 머리글 예외 — 경로 → 사유.
ALLOWED_HEAD: dict[str, str] = {
    "pages/WbsFlowPage.tsx": "간트 타임라인 — 날짜 칸마다 오늘·주말 색을 입히고, 고정 칸이라 불투명한 면이 필요하다",
}


def check_line(line: str) -> list[str]:
    found = []
    soft_row = SOFT_HOVER.search(line) and (
        BORDER_ROW.search(line)
        or (ROW.search(line) and not ROUNDED.search(line) and not BASE_TINT.search(line)))
    if soft_row or (SOLID_HOVER.search(line) and "<tr" in line):
        found.append("행 hover 는 `hover:bg-row-hover`")
    if HEAD_EDGE.search(line) and STRIP.search(line) and BASE_TINT.search(line) and not CELL.search(line) \
            and "hover:" not in line:
        found.append("격자 목록 머리글은 `SHEET_HEAD`(components/ui/sheet.ts)" if GRID_HEAD.search(line)
                     else "영역 머리 줄 바탕은 `bg-surface-container-high`(MacCard 헤더와 같다)")
    return found


def main() -> int:
    bad = []
    for p in sorted(SRC.rglob("*.tsx")):
        rel = p.relative_to(SRC).as_posix()
        text = p.read_text(encoding="utf-8")
        if "<thead" in text and rel not in ALLOWED_HEAD and not SHARED_HEAD.search(text):
            bad.append(f"frontend/src/{rel} — 표 머리글은 `SHEET_TH`·`SHEET_HEAD`(components/ui/sheet.ts)")
        bad += [f"frontend/src/{rel}:{no} — {msg}"
                for no, line in enumerate(text.splitlines(), 1) for msg in check_line(line)]
    if bad:
        print(f"[check-page-pattern] 실패 {len(bad)}건 — 기본 화면 패턴(DESIGN_SYSTEM §12.0)을 벗어난 곳:")
        print("\n".join(f"  - {b}" for b in bad))
        return 1
    print("[check-page-pattern] OK — 머리글·머리 줄·행 hover 가 공용 패턴을 쓴다")
    return 0


if __name__ == "__main__":
    sys.exit(main())
