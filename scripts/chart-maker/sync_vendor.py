#!/usr/bin/env python3
"""chart-maker 차트 라이브러리(`chart-maker/src`) → PEP 화면 복사본(`frontend/src/vendor/chart-maker`).

PEP 프론트 이미지는 `frontend/` 만 빌드 컨텍스트로 쓰므로(`frontend/Dockerfile`, release.yml) 저장소의
`chart-maker/` 를 직접 import 할 수 없다. 그래서 원본을 그대로 복사해 두고, 복사본을 손으로 고치지 않도록
CI(`ci.yml` frontend job)가 `--check` 로 원본과 같은지 검사한다.

    python3 scripts/chart-maker/sync_vendor.py          # 복사(원본을 고친 뒤 실행)
    python3 scripts/chart-maker/sync_vendor.py --check  # 다르면 종료 코드 1
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "chart-maker" / "src"
DST = ROOT / "frontend" / "src" / "vendor" / "chart-maker"
README = "README.md"
README_TEXT = """# chart-maker 복사본 — 직접 고치지 말 것

원본은 저장소의 `chart-maker/src` 다. 원본을 고친 뒤 `python3 scripts/chart-maker/sync_vendor.py` 로 다시 복사한다.
CI 가 `--check` 로 원본과 같은지 검사한다(PEP 프론트 이미지는 `frontend/` 만 빌드 컨텍스트라 원본을 직접 import 할 수 없다).
"""


def _files(base: Path) -> dict[str, bytes]:
    return {
        str(p.relative_to(base)): p.read_bytes()
        for p in sorted(base.rglob("*"))
        if p.is_file() and p.suffix in (".ts", ".json")
    }


def main(argv: list[str]) -> int:
    want = _files(SRC)
    if "--check" in argv:
        have = _files(DST) if DST.exists() else {}
        readme = DST / README
        bad = sorted(k for k in set(want) | set(have) if want.get(k) != have.get(k))
        if not readme.exists() or readme.read_text(encoding="utf-8") != README_TEXT:
            bad.append(README)
        if bad:
            print("[chart-maker] frontend/src/vendor/chart-maker 가 chart-maker/src 와 다릅니다:", file=sys.stderr)
            for k in bad:
                print(f"  - {k}", file=sys.stderr)
            print("  → python3 scripts/chart-maker/sync_vendor.py 로 다시 복사하세요 (복사본은 직접 고치지 않음)", file=sys.stderr)
            return 1
        print(f"[chart-maker] OK — 복사본 {len(want)}개 파일이 원본과 같음")
        return 0
    if DST.exists():
        shutil.rmtree(DST)
    for rel, data in want.items():
        out = DST / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
    (DST / README).write_text(README_TEXT, encoding="utf-8")
    print(f"[chart-maker] {len(want)}개 파일 복사 → {DST.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
