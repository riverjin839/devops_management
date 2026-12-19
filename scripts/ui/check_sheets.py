#!/usr/bin/env python3
"""표(시트) 머리글·칸 클래스는 공용 상수로만 — D-265 회귀 방지 검사.

화면마다 `const TH = '…'`·`const TD = '…'` 를 따로 적으면 행 높이·머리글 색·정렬이 화면마다 갈린다
(2026-12-18 기준 26쌍·6변형). 머리글·칸은 `components/ui/sheet.ts` 의 `SHEET_TH`·`SHEET_TD`(엑셀형)·
`SHEET_TD_TOP`(게시판형)을 import 한다(DESIGN_SYSTEM §12.12.4). 예외는 아래 ALLOWED 에 사유와 함께 등록한다.

사용: python3 scripts/ui/check_sheets.py  (CI frontend job 에서 실행)
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "frontend" / "src"

LOCAL_CELL = re.compile(r"^(?:export )?const (?:TH|TD|SHEET_TH|SHEET_TD\w*|TH_CLS|TD_CLS|thCls|tdCls)\s*=\s*['`]", re.M)

# 경로(SRC 기준) → 사유.
ALLOWED: dict[str, str] = {
    "components/ui/sheet.ts": "공용 상수 자체",
    "components/k8s-allocation/SummaryStrip.tsx": "칸마다 테두리를 두른 한 줄 요약 띠(py-px) — 시트가 아니다",
    "components/daily-report/DailyReportTable.tsx": "공개 일일 리포트 — 인쇄·외부 공유용 촘촘한 숫자 표(px-2)",
    "components/service-config/RegistryHostsPanel.tsx": "좁은 패널 안 text-xs 표 — 촘촘한 변형이 생기면 옮긴다",
}


def main() -> int:
    bad: list[str] = []
    for p in sorted(list(SRC.rglob("*.ts")) + list(SRC.rglob("*.tsx"))):
        rel = p.relative_to(SRC).as_posix()
        if rel in ALLOWED:
            continue
        text = p.read_text(encoding="utf-8")
        for m in LOCAL_CELL.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            bad.append(f"frontend/src/{rel}:{line}")
    if bad:
        print("[check-sheets] 실패 — 화면에서 따로 정의한 표 머리글·칸 클래스:")
        for b in bad:
            print(f"  - {b}")
        print("해결: `import { SHEET_TH as TH, SHEET_TD as TD } from '@/components/ui/sheet'` "
              "(게시판형은 SHEET_TD_TOP) — DESIGN_SYSTEM §12.12.4·D-265.")
        return 1
    print("[check-sheets] OK — 표 머리글·칸이 공용 시트 상수를 쓴다")
    return 0


if __name__ == "__main__":
    sys.exit(main())
