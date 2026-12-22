#!/usr/bin/env python3
"""API 목록 HTML 생성기 — FastAPI 앱에 실제로 등록된 라우트에서 뽑는다(손으로 고치지 않는다).

    cd backend
    python ../docs/airgap-dev-guide/build_api_reference.py                       # 코어
    python ../docs/airgap-dev-guide/build_api_reference.py \\
        --app internal.asgi:app --out ../internal/docs/api-reference.html        # 사내 API 포함

앱을 import 만 하고 기동하지 않으므로 DB 없이 돈다. backend 의존성이 설치된 파이썬이 필요하다.
"""
import argparse
import importlib
import inspect
import os
import sys
from html import escape
from pathlib import Path

os.environ.setdefault("DEBUG", "true")  # 운영용 SECRET_KEY 없이 import 하기 위해
sys.path.insert(0, os.getcwd())

from fastapi.routing import APIRoute, APIWebSocketRoute  # noqa: E402

HERE = Path(__file__).resolve().parent
# 에이전트·웹훅 수신 라우터가 쓰는 토큰 확인 함수 이름
TOKEN_CHECKS = {"_verify_token", "_verify_kubewatch_token", "_verify_alert_token"}
METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")


def walk(dependant):
    for d in dependant.dependencies:
        yield d.call
        yield from walk(d)


def auth_label(route) -> str:
    calls = list(walk(route.dependant))
    names = {getattr(c, "__name__", "") for c in calls}
    roles = [
        cell.cell_contents
        for c in calls if getattr(c, "__name__", "") == "_checker"
        for cell in c.__closure__ or () if isinstance(cell.cell_contents, set)
    ]
    if roles:
        allowed = set.intersection(*roles)
        return "admin" if allowed == {"admin"} else "operator" if "viewer" not in allowed else "로그인"
    if "get_current_user" in names:
        return "로그인"
    return "수신 토큰" if names & TOKEN_CHECKS else "코드 확인"


def resolve(schema: dict, spec: dict) -> dict:
    while "$ref" in schema:
        schema = spec["components"]["schemas"][schema["$ref"].rsplit("/", 1)[1]]
    return schema


def type_name(s: dict) -> str:
    if "$ref" in s:
        return s["$ref"].rsplit("/", 1)[1]
    if s.get("anyOf"):
        return " | ".join(type_name(x) for x in s["anyOf"])
    if s.get("type") == "array":
        return f"{type_name(s.get('items', {}))}[]"
    if s.get("enum"):
        return " | ".join(map(str, s["enum"]))
    return s.get("format") or s.get("type") or "any"


def fields_table(title: str, rows: list[tuple[str, str, str, str]]) -> str:
    if not rows:
        return ""
    body = "".join(
        f"<tr><td><code>{escape(n)}</code></td><td>{escape(t)}</td><td>{escape(r)}</td><td>{escape(d)}</td></tr>"
        for n, t, r, d in rows
    )
    return f"<table class=f><caption>{title}</caption><tr><th>이름<th>형식<th>필수<th>설명</tr>{body}</table>"


def op_detail(op: dict, spec: dict) -> str:
    params = [
        (p["name"], f"{type_name(p.get('schema', {}))} · {p['in']}", "예" if p.get("required") else "", p.get("description", ""))
        for p in op.get("parameters", [])
    ]
    out = fields_table("파라미터", params)
    for ctype, media in op.get("requestBody", {}).get("content", {}).items():
        schema = resolve(media.get("schema", {}), spec)
        required = schema.get("required", [])
        out += fields_table(f"본문 ({escape(ctype)})", [
            (n, type_name(p), "예" if n in required else "", p.get("description", ""))
            for n, p in schema.get("properties", {}).items()
        ]) or f"<p>본문 ({escape(ctype)}): {escape(type_name(media.get('schema', {})))}</p>"
    for code, res in op.get("responses", {}).items():
        schema = next(iter(res.get("content", {}).values()), {}).get("schema")
        if code.startswith("2") and schema:
            fields = resolve(schema.get("items", schema), spec).get("properties", {})
            out += f"<p>응답 {code}: <code>{escape(type_name(schema))}</code>"
            out += (" — " + ", ".join(escape(f) for f in fields) if fields else "") + "</p>"
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", default="app.main:app")
    ap.add_argument("--out", default=str(HERE / "api-reference.html"))
    args = ap.parse_args()
    mod, attr = args.app.split(":")
    app = getattr(importlib.import_module(mod), attr)
    spec = app.openapi()
    root = Path.cwd().resolve()

    groups: dict[str, list[str]] = {}
    count = 0
    for r in app.routes:
        if isinstance(r, APIWebSocketRoute):
            methods, tag, op, auth = ["WS"], (r.tags or ["websocket"])[0] if hasattr(r, "tags") else "WebSocket", {}, "코드 확인"
        elif isinstance(r, APIRoute) and r.include_in_schema:
            methods, tag, auth = [m for m in METHODS if m in r.methods], str((r.tags or ["기타"])[0]), auth_label(r)
        else:
            continue
        src = Path(inspect.getsourcefile(inspect.unwrap(r.endpoint))).resolve()
        where = f"{src.relative_to(root) if src.is_relative_to(root) else src.name}:{r.endpoint.__code__.co_firstlineno}"
        doc = inspect.getdoc(r.endpoint) or ""
        summary = getattr(r, "summary", None) or (doc.splitlines()[0] if doc else r.endpoint.__name__.replace("_", " "))
        for m in methods:
            if m != "WS":
                op = spec["paths"][r.path_format][m.lower()]
            detail = f"<p>{escape(where)} · <code>{escape(r.endpoint.__name__)}</code></p>"
            if len(doc.splitlines()) > 1:
                detail += f"<p class=d>{escape(doc)}</p>"
            detail += op_detail(op, spec)
            groups.setdefault(tag, []).append(
                f"<details><summary><b class={m}>{m}</b><code>{escape(r.path)}</code>"
                f"<span>{escape(summary)}</span><i>{auth}</i></summary>{detail}</details>"
            )
            count += 1

    order = sorted(groups, key=lambda t: (t != "internal", t.lower()))
    nav = "".join(f'<a href="#g{i}">{escape(t)}<small>{len(groups[t])}</small></a>' for i, t in enumerate(order))
    body = "".join(f'<section id="g{i}"><h2>{escape(t)}</h2>{"".join(groups[t])}</section>' for i, t in enumerate(order))
    html = (HERE / "api-reference.template.html").read_text(encoding="utf-8")
    for key, value in {"VERSION": escape(spec["info"]["version"]), "COUNT": str(count), "NAV": nav, "BODY": body,
                       "CSS": (HERE / "guide.css").read_text(encoding="utf-8"),
                       "GUIDE": os.path.relpath(HERE / "index.html", Path(args.out).resolve().parent)}.items():
        html = html.replace("{{" + key + "}}", value)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"{out}: API {count}개, 그룹 {len(groups)}개")


if __name__ == "__main__":
    main()
