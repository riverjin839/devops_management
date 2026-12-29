#!/usr/bin/env python3
"""표(시트) 머리글·칸 클래스는 공용 상수로만 — D-267 회귀 방지 검사.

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

# 표 머리글 칸을 화면에서 직접 조립한 경우(`<th className="…">`·`` className={`…`} `` 에 공용 상수가 없음) — R-4 17차 D-285.
INLINE_TH = re.compile(r"<th\b(?:[^>{]|\{(?:[^{}]|\{[^{}]*\})*\})*?\bclassName=(\"[^\"]*\"|\{(?:[^{}]|\{[^{}]*\})*\})")
# 식(`{…}`)은 공용 시트 상수(`SHEET_TH`·`TH` 별칭, 행 머리글은 `SHEET_TD*`)에서 출발해야 한다.
SHARED_REF = re.compile(r"\b(?:SHEET_T[HD]\w*|TH)\b")
LOCAL_CELL = re.compile(r"^(?:export )?const (?:TH|TD|SHEET_TH|SHEET_TD\w*|TH_CLS|TD_CLS|thCls|tdCls)\s*=\s*['`]", re.M)

# 경로(SRC 기준) → 사유.
ALLOWED: dict[str, str] = {
    "components/ui/sheet.ts": "공용 상수 자체",
    "components/k8s-allocation/SummaryStrip.tsx": "칸마다 테두리를 두른 한 줄 요약 띠(py-px) — 머리글 면만 SHEET_HEAD",
    "components/daily-report/DailyReportTable.tsx": "공개 일일 리포트 — 인쇄·외부 공유용 촘촘한 숫자 표(px-2)",
    "components/service-config/RegistryHostsPanel.tsx": "좁은 패널 안 text-xs 표 — 촘촘한 변형이 생기면 옮긴다",
}

# 인라인 `<th className>` 예외(INLINE_TH 만) — 경로 → 사유.
ALLOWED_TH: dict[str, str] = {
    **ALLOWED,
    "pages/WbsFlowPage.tsx": "간트 타임라인 — 날짜 칸마다 오늘·주말 색을 입히는 격자 머리글이지 시트가 아니다",
    "components/k8s-allocation/primitives.tsx": "할당 화면 촘촘한 칸막이 격자(border·px-1.5·py-0.5) 머리글",
    "components/k8s-allocation/NamespacesView.tsx": "같은 칸막이 격자의 펼치기 칸",
    "components/notifications/NotificationPrefsPanel.tsx": "본문 안 묶음 제목 행·행 머리글(scope=row) — 열 머리글이 아니다",
    "components/manager/LevelHeadRow.tsx": "영역 묶음 제목 행 — 영역마다 색(`sec.header`)을 입힌다",
}


def _uses_shared(expr: str, text: str) -> bool:
    """`cn(SHEET_TH, …)`·`` `${TH} w-8` `` 처럼 공용 상수에서 출발하거나, 그런 값을 담은 지역 상수(`th`)면 통과."""
    if SHARED_REF.search(expr):
        return True
    return bool(re.fullmatch(r"\w+", expr)) and bool(
        re.search(rf"\b(?:const|let)\s+{expr}\s*=[^;\n]*{SHARED_REF.pattern}", text))


def main() -> int:
    bad: list[str] = []
    for p in sorted(list(SRC.rglob("*.ts")) + list(SRC.rglob("*.tsx"))):
        rel = p.relative_to(SRC).as_posix()
        text = p.read_text(encoding="utf-8")
        if rel not in ALLOWED:
            for m in LOCAL_CELL.finditer(text):
                bad.append(f"frontend/src/{rel}:{text.count(chr(10), 0, m.start()) + 1}")
        if rel not in ALLOWED_TH:
            for m in INLINE_TH.finditer(text):
                cls = m.group(1)
                if cls.startswith("{") and _uses_shared(cls[1:-1].strip(), text):
                    continue
                bad.append(f"frontend/src/{rel}:{text.count(chr(10), 0, m.start()) + 1} (인라인 <th>)")
    if bad:
        print("[check-sheets] 실패 — 화면에서 따로 정의한 표 머리글·칸 클래스:")
        for b in bad:
            print(f"  - {b}")
        print("해결: `import { SHEET_TH as TH, SHEET_TD as TD } from '@/components/ui/sheet'` "
              "(게시판형은 SHEET_TD_TOP), 머리글 칸은 `className={SHEET_TH}`·`cn(SHEET_TH, '배치 클래스')` "
              "— DESIGN_SYSTEM §12.12.4·D-267·D-285.")
        return 1
    print("[check-sheets] OK — 표 머리글·칸이 공용 시트 상수를 쓴다")
    return 0


if __name__ == "__main__":
    sys.exit(main())
