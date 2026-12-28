#!/usr/bin/env python3
"""PreToolUse(Edit|Write|MultiEdit) — 화면 파일(frontend/src/pages·components *.tsx)을 처음 고칠 때
세션당 한 번 디자인 문서 확인을 모델 컨텍스트에 붙인다. 막지 않는다(항상 exit 0)."""
import json, os, re, sys, tempfile

try:
    data = json.load(sys.stdin)
except Exception:
    sys.exit(0)

path = (data.get("tool_input") or {}).get("file_path") or ""
if not re.search(r"frontend/src/(pages|components)/.+\.tsx$", path):
    sys.exit(0)

marker = os.path.join(tempfile.gettempdir(), f"pep-design-reminder-{data.get('session_id', 'none')}")
if os.path.exists(marker):
    sys.exit(0)
open(marker, "w").close()

context = (
    "화면 파일 수정 전 확인(세션 1회 안내): "
    "① DESIGN_SYSTEM.md §12 — 특히 §12.0 기본 화면 패턴(회색 바탕·흰 카드·SHEET_HEAD·hover:bg-row-hover)·§12.12 조합 규칙·§12.6.1 실행→결과(실행 로그 화면 없음, 오류는 useToast 토스트)·§12.9 권한 UX. "
    "② DESIGN.md §2 백로그의 열린 항목과 해당 화면 관련 D-ID(grep 로 화면 경로·컴포넌트명 검색). "
    "③ docs/screens/<slug>.md 해당 화면 파일(색인 docs/SCREENS.md, 또는 grep -rln '/route' docs/screens/). "
    "④ 새 화면·탭·재구성이면 pep-ui-design 스킬, 새 페이지면 frontend-page 스킬. "
    "모두 통째로 읽지 말고 필요한 절만 읽는다."
)
print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": context}}, ensure_ascii=False))
