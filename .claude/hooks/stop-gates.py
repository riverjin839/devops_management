#!/usr/bin/env python3
"""Stop — 브랜치에 변경이 있으면 1초대에 끝나는 CI 정적 검사를 돌리고, 실패하면 한 번 되돌려 고치게 한다.

lint·tsc·build·pytest 는 느리고 의존성이 필요해 넣지 않는다 — 머지 전 게이트(CLAUDE.md)에서 돌린다."""
import json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHECKS = [
    ["scripts/docs/check_docs_sync.py"],
    ["scripts/chart-maker/sync_vendor.py", "--check"],
    ["scripts/release/check_versions.py"],
    ["scripts/ui/check_dialogs.py"],
    ["scripts/ui/check_sheets.py"],
    ["scripts/ui/check_page_pattern.py"],
]


def run(*cmd):
    return subprocess.run(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=20)


# 이미 한 번 되돌린 뒤의 종료면 통과 — 고칠 수 없는 실패로 무한 반복하지 않게 한다.
if json.load(sys.stdin).get("stop_hook_active"):
    sys.exit(0)

merge_base = run("git", "merge-base", "origin/main", "HEAD")
base = merge_base.stdout.strip() if merge_base.returncode == 0 else "HEAD"
changed = run("git", "diff", "--name-only", base).stdout + run("git", "ls-files", "--others", "--exclude-standard").stdout
if not changed.strip():
    sys.exit(0)

failures = []
for check in [*CHECKS, ["scripts/release/check_changelog_sections.py", base]]:
    result = run(sys.executable, *check)
    if result.returncode != 0:
        failures.append(f"$ python3 {' '.join(check)}\n{result.stdout.strip()[-2000:]}")

if failures:
    reason = (
        "CI 정적 검사가 실패한다. 이번 변경 때문이면 고치고 끝낸다. "
        "이번 변경과 무관하거나 작업이 아직 중간이면 고치지 말고 사용자에게 그 사실을 알린다.\n\n"
    ) + "\n\n".join(failures)
    print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False))
