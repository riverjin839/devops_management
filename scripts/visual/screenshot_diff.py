#!/usr/bin/env python3
"""화면 스크린샷 회귀 비교 — 같은 환경에서 base·head 프론트를 찍어 바뀐 화면을 보고한다.

기준 이미지를 저장소에 두지 않는다. CI(`.github/workflows/visual.yml`)가 한 러너에서 백엔드 하나와 base·head
프론트(vite) 두 개를 띄우고, 같은 계정·데이터·시각으로 두 번 찍어 비교한다 — 폰트·브라우저 차이로 생기는
가짜 변화가 없다. 결과는 보고만 한다(바뀐 화면이 있어도 종료 코드 0).

    python3 scripts/visual/screenshot_diff.py prepare --password visual-check-only
    python3 scripts/visual/screenshot_diff.py capture --base-url http://localhost:5173 --out /tmp/shots/head
    python3 scripts/visual/screenshot_diff.py capture --base-url http://localhost:5174 --out /tmp/shots/base
    python3 scripts/visual/screenshot_diff.py compare --before /tmp/shots/base --after /tmp/shots/head --out /tmp/visual

prepare
  새 DB 의 ``admin``/``admin`` 을 촬영할 수 있는 상태로 만든다 — 첫 로그인 비밀번호 변경(``--password``)과
  화면을 막는 「내 정보 등록」 프로필 입력. 이미 된 계정이면 아무것도 하지 않는다.

capture
  로그인·테마 적용은 ``scripts/a11y/axe_scan.py`` 와 같다(``/auth/login`` 토큰을 localStorage 에 주입,
  테마마다 ``PUT /me/home-prefs`` 후 원래 값으로 복원). 페이지의 ``Date`` 를 고정 시각에서 흐르게 해
  「n분 전」 같은 상대 시각이 두 번의 촬영에서 같게 나오게 하고, 애니메이션·커서는 끈다.
  산출물: ``<route>-<theme>.png`` + ``capture.json``(라우트별 오류).

compare
  픽셀마다 채널 차이가 ``--tolerance`` 를 넘으면 바뀐 픽셀로 센다. 비율이 ``--threshold`` 를 넘는 화면을
  「바뀜」으로 보고 ``<out>/changed/`` 에 before·after·diff(바뀐 픽셀을 빨갛게) 를 둔다.
  산출물: ``summary.md``(job summary 용) · ``summary.json``.

종료 코드: 0 = 정상(바뀐 화면이 있어도), 2 = 실행 실패(로그인·브라우저·입력 폴더 없음).
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(REPO / "scripts" / "a11y"))
from axe_scan import _UNKNOWN, api_call, get_server_theme, init_script, login, set_server_theme  # noqa: E402

# 두 촬영이 같은 「지금」을 보게 하는 고정 시각. 페이지 안에서는 이 시각부터 실제 속도로 흐른다.
FROZEN_AT_MS = int(datetime(2026, 1, 15, 10, 0, tzinfo=timezone.utc).timestamp() * 1000)

FREEZE_CLOCK_JS = """
(() => {
  const RealDate = Date;
  const offset = %d - RealDate.now();
  class FrozenDate extends RealDate {
    constructor(...args) { if (args.length === 0) { super(RealDate.now() + offset); } else { super(...args); } }
    static now() { return RealDate.now() + offset; }
  }
  window.Date = FrozenDate;
})();
""" % FROZEN_AT_MS


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def prepare(args: argparse.Namespace) -> int:
    """빈 DB 의 초기 admin 을 촬영용으로 만든다 — 비밀번호 변경·「내 정보 등록」 팝업이 모든 화면을 가리지 않게."""
    try:
        d = api_call(args.api_url, "POST", "/auth/login",
                     body={"username": args.username, "password": args.initial_password})
    except urllib.error.HTTPError:  # 이미 준비한 DB — 바꾼 비밀번호로 들어간다
        d = api_call(args.api_url, "POST", "/auth/login", body={"username": args.username, "password": args.password})
    token = d["access_token"]
    if (d.get("user") or {}).get("must_change_password"):
        api_call(args.api_url, "POST", "/auth/me/password", token,
                 {"current_password": args.initial_password, "new_password": args.password})
        token, _ = login(args.api_url, args.username, args.password)
    if not (api_call(args.api_url, "GET", "/ui-settings/assignees/me", token) or {}).get("profileComplete"):
        api_call(args.api_url, "PUT", "/ui-settings/assignees/me", token,
                 {"email": "visual@example.com", "ip": "10.0.0.1", "seatLocation": "visual", "duty": None})
    log("[visual] 촬영 계정 준비 완료")
    return 0


def capture(args: argparse.Namespace) -> int:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        log("[visual] playwright 가 없다 — pip install playwright")
        return 2
    routes = json.loads(Path(args.routes).read_text(encoding="utf-8"))["routes"]
    themes = [t.strip() for t in args.themes.split(",") if t.strip()]
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    token, user = login(args.api_url, args.username, args.password)
    original_theme = get_server_theme(args.api_url, token)
    w, h = (int(x) for x in args.viewport.lower().split("x"))
    errors: dict[str, str] = {}
    launch: dict = {"headless": True}
    if args.chromium:
        launch["executable_path"] = args.chromium
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(**launch)
            for theme in themes:
                set_server_theme(args.api_url, token, theme)
                for auth in (False, True):
                    group = [r for r in routes if bool(r.get("auth", True)) == auth]
                    if not group:
                        continue
                    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                              color_scheme="dark" if theme == "dark" else "light",
                                              locale="ko-KR", timezone_id="Asia/Seoul", reduced_motion="reduce")
                    ctx.add_init_script(FREEZE_CLOCK_JS)
                    ctx.add_init_script(init_script(theme, token if auth else None, user if auth else None))
                    page = ctx.new_page()
                    for r in group:
                        key = f"{r['id']}-{theme}"
                        try:
                            page.goto(args.base_url.rstrip("/") + r["path"], wait_until="load", timeout=args.timeout)
                            try:
                                page.wait_for_load_state("networkidle", timeout=min(args.timeout, 3000))
                            except Exception:  # noqa: BLE001 — 폴링하는 화면은 idle 이 오지 않는다
                                pass
                            page.wait_for_function("() => !document.getElementById('app-loader')", timeout=args.timeout)
                            page.evaluate("() => document.fonts.ready")
                            page.wait_for_timeout(args.settle)
                            page.screenshot(path=str(out / f"{key}.png"), animations="disabled", caret="hide")
                            log(f"  [{theme}] {r['id']}")
                        except Exception as e:  # noqa: BLE001 — 한 화면이 실패해도 나머지는 찍는다
                            errors[key] = str(e).splitlines()[0][:300]
                            log(f"  [{theme}] {r['id']} 실패: {errors[key]}")
                    ctx.close()
            browser.close()
    finally:
        if original_theme is not _UNKNOWN:
            set_server_theme(args.api_url, token, original_theme)
    (out / "capture.json").write_text(json.dumps({"baseUrl": args.base_url, "themes": themes, "errors": errors},
                                                 ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


def _diff(before: Path, after: Path, tolerance: int):
    from PIL import Image, ImageChops

    a = Image.open(before).convert("RGB")
    b = Image.open(after).convert("RGB")
    if a.size != b.size:
        return 1.0, None
    mask = ImageChops.difference(a, b).convert("L").point(lambda v: 255 if v > tolerance else 0)
    changed = mask.histogram()[255]
    ratio = changed / (a.size[0] * a.size[1])
    if not changed:
        return 0.0, None
    faded = Image.blend(b, Image.new("RGB", b.size, (255, 255, 255)), 0.7)
    faded.paste((220, 38, 38), mask=mask)
    return ratio, faded


def compare(args: argparse.Namespace) -> int:
    before, after, out = Path(args.before), Path(args.after), Path(args.out)
    for d in (before, after):
        if not d.is_dir():
            log(f"[visual] 폴더 없음: {d}")
            return 2
    out.mkdir(parents=True, exist_ok=True)
    errors = {}
    for d, label in ((before, "base"), (after, "head")):
        meta = d / "capture.json"
        if meta.exists():
            for k, v in json.loads(meta.read_text(encoding="utf-8")).get("errors", {}).items():
                errors[f"{k} ({label})"] = v
    names = sorted({p.name for p in before.glob("*.png")} | {p.name for p in after.glob("*.png")})
    rows = []
    for name in names:
        b, a = before / name, after / name
        key = name[:-4]
        if not b.exists() or not a.exists():
            rows.append({"screen": key, "status": "head 만" if a.exists() else "base 만", "ratio": None})
            continue
        ratio, diff_img = _diff(b, a, args.tolerance)
        status = "바뀜" if ratio > args.threshold else "같음"
        rows.append({"screen": key, "status": status, "ratio": ratio})
        if status == "바뀜":
            dest = out / "changed"
            dest.mkdir(exist_ok=True)
            shutil.copy(b, dest / f"{key}.base.png")
            shutil.copy(a, dest / f"{key}.head.png")
            if diff_img is not None:
                diff_img.save(dest / f"{key}.diff.png")
    changed = [r for r in rows if r["status"] != "같음"]
    md = ["## 화면 스크린샷 비교 (base → head)", "",
          f"{len(names)}개 화면 중 **{len(changed)}개** 바뀜 — 보고만 한다(실패로 막지 않음). "
          f"바뀐 픽셀 {args.threshold:.2%} 초과를 「바뀜」으로 본다. 이미지는 `visual-diff` 아티팩트의 `changed/`.", ""]
    if changed:
        md += ["| 화면 | 상태 | 바뀐 픽셀 |", "|---|---|---|"]
        for r in changed:
            pct = "" if r["ratio"] is None else f"{r['ratio']:.2%}"
            md.append(f"| `{r['screen']}` | {r['status']} | {pct} |")
        md.append("")
    if errors:
        md += ["### 찍지 못한 화면", "", "| 화면 | 사유 |", "|---|---|"]
        md += [f"| `{k}` | {v.replace('|', '/')} |" for k, v in sorted(errors.items())]
        md.append("")
    (out / "summary.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    (out / "summary.json").write_text(json.dumps({"screens": rows, "errors": errors}, ensure_ascii=False, indent=2),
                                      encoding="utf-8")
    log(f"[visual] {len(names)}개 중 {len(changed)}개 바뀜, 찍지 못함 {len(errors)}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="화면 스크린샷 회귀 비교 (base·head)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    account = argparse.ArgumentParser(add_help=False)
    account.add_argument("--api-url", default=os.getenv("VISUAL_API_URL", "http://localhost:8000/api/v1"))
    account.add_argument("--username", default=os.getenv("VISUAL_USERNAME", "admin"))
    account.add_argument("--password", default=os.getenv("VISUAL_PASSWORD", "admin"))
    p = sub.add_parser("prepare", parents=[account], help="빈 DB 의 초기 admin 을 촬영용으로 준비한다")
    p.add_argument("--initial-password", default=os.getenv("VISUAL_INITIAL_PASSWORD", "admin"))
    c = sub.add_parser("capture", parents=[account], help="실행 중인 프론트의 주요 화면을 찍는다")
    c.add_argument("--base-url", required=True)
    c.add_argument("--themes", default="manager,dark")
    c.add_argument("--routes", default=str(HERE / "routes.json"))
    c.add_argument("--chromium", default=os.getenv("VISUAL_CHROMIUM", ""), help="비우면 Playwright 기본 브라우저")
    c.add_argument("--viewport", default="1440x900")
    c.add_argument("--settle", type=int, default=2500, help="로드 후 대기(ms)")
    c.add_argument("--timeout", type=int, default=30000)
    c.add_argument("--out", required=True)
    m = sub.add_parser("compare", help="두 촬영 폴더를 비교해 바뀐 화면을 보고한다")
    m.add_argument("--before", required=True)
    m.add_argument("--after", required=True)
    m.add_argument("--out", required=True)
    m.add_argument("--tolerance", type=int, default=16, help="픽셀 채널 차이 허용치(0~255)")
    m.add_argument("--threshold", type=float, default=0.001, help="바뀐 픽셀 비율이 이 값을 넘으면 바뀜")
    args = ap.parse_args()
    return {"prepare": prepare, "capture": capture, "compare": compare}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
