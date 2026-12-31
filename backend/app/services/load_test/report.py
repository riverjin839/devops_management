"""부하 테스트 보고서 — 테스트 1번이나 묶음을 파일 하나(HTML·CSV)로. HTML 은 외부 자원 없이 열리고 그대로 인쇄된다."""
from __future__ import annotations

import csv
import gzip
import io
from datetime import datetime
from html import escape
from typing import Any, Optional
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models.load_test import BenchLog, BenchRun
from app.services.load_test import catalog as CAT
from app.services.load_test import plan as PLAN

LEVEL = {"light": "가벼움", "standard": "표준", "heavy": "강함"}
STATUS = {"done": "완료", "failed": "실패", "cancelled": "중지됨"}
OP = {"<=": "이하", ">=": "이상", "==": ""}
LOG_LINES = 300
_CSS = """body{font:14px/1.6 Pretendard,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;color:#111;max-width:960px;margin:32px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px;border-bottom:1px solid #ccc;padding-bottom:4px}h3{font-size:14px;margin:16px 0 4px}
.m{color:#555}.b{color:#b3261e;font-weight:600}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
th{background:#eee}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}pre{background:#f5f5f7;padding:8px;font-size:11px;white-space:pre-wrap;word-break:break-all}
.ai{border:1px solid #ccc;border-radius:6px;padding:4px 16px 12px}section{break-inside:auto}h2,h3{break-after:avoid}tr{break-inside:avoid}@media print{body{margin:0;max-width:none}details{display:none}}"""


def _num(v: Any) -> str:
    return "—" if v is None else f"{v:,.3f}".rstrip("0").rstrip(".") if isinstance(v, float) else f"{v:,}"


def _value(v: Any, unit: str) -> str:
    return "—" if v is None else f"{_num(v)} {unit}".strip()


def _limit(r: dict[str, Any]) -> str:
    return "—" if r.get("limit") is None else f"{_value(r['limit'], r['unit'])} {OP[r['op']]}".strip()


def _change(r: dict[str, Any]) -> str:
    prev = r.get("previous")
    return "—" if not prev or r["value"] is None else f"{(r['value'] - prev) / prev * 100:+.1f}%"


def verdict(run: BenchRun) -> str:
    return STATUS.get(run.status, run.status) if run.status != "done" else {"pass": "정상", "fail": "미달"}.get(run.verdict or "", "기준 없음")


def target(run: BenchRun) -> str:
    return run.target.get("storage_class") or ", ".join(run.target.get("nodes") or []) or "클러스터 전체"


def _local(at: Optional[datetime]) -> str:
    return at.replace(tzinfo=ZoneInfo("UTC")).astimezone(ZoneInfo("Asia/Seoul")).strftime("%Y-%m-%d %H:%M") if at else "—"


def _safe_cell(v: Any) -> Any:
    # 엑셀이 수식으로 읽지 않게 한다
    return f"'{v}" if isinstance(v, str) and v.startswith(("=", "+", "-", "@", "\t")) else v


def to_csv(runs: list[BenchRun]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["클러스터", "K8S", "테스트", "번호", "도구", "강도", "시각", "대상", "항목", "값", "단위", "비교", "기준", "이전", "판정"])
    for run in runs:
        meta = CAT.KINDS[run.kind]
        head = [run.cluster_name, run.k8s_version, meta["title"], run.seq, meta["tool"], LEVEL[run.level], _local(run.started_at)]
        for r in run.results:
            w.writerow([_safe_cell(c) for c in [*head, r["target"], r["label"], r["value"], r["unit"], OP.get(r.get("op") or "", ""), r.get("limit"), r.get("previous"),
                                                {"pass": "정상", "fail": "미달"}.get(r.get("verdict") or "", "")]])
        if not run.results:
            w.writerow([_safe_cell(c) for c in [*head, target(run), run.error or verdict(run), None, "", "", None, None, verdict(run)]])
    return "\ufeff" + buf.getvalue()


def _table(head: list[tuple[str, bool]], rows: list[list[tuple[str, bool]]]) -> str:
    """칸 = (글, 강조). 머리글의 두 번째 값은 숫자 열인지."""
    ths = "".join(f'<th class="{"n" if n else ""}">{escape(h)}</th>' for h, n in head)
    trs = "".join("<tr>" + "".join(f'<td class="{"n" if head[i][1] else ""}{" b" if bad else ""}">{escape(t)}</td>' for i, (t, bad) in enumerate(row)) + "</tr>" for row in rows)
    return f"<table><thead><tr>{ths}</tr></thead><tbody>{trs}</tbody></table>"


def _ai(a: Optional[dict[str, Any]]) -> str:
    if not a or a["status"] != "ok":
        return ""
    found = "".join(f"<li><b>{escape(f['title'])}</b><br>{escape(f['detail'])}"
                    + (f"<br><span class='m'>근거: {escape(' · '.join(_evidence(e) for e in f['evidence']))}</span>" if f["evidence"] else "<br><span class='m'>근거 없음(추정)</span>") + "</li>"
                    for f in a["findings"])
    todo = "".join(f"<li>{escape(t)}</li>" for t in a["actions"])
    return (f"<h2>AI 분석</h2><div class='ai'><p class='m'>LLM({escape(a['model'] or '')})의 해석입니다. 합격 판정에는 쓰지 않습니다.</p><p>{escape(a['summary'])}</p>"
            + (f"<h3>살펴볼 점</h3><ul>{found}</ul>" if found else "") + (f"<h3>다음에 할 일</h3><ul>{todo}</ul>" if todo else "") + "</div>")


def _evidence(e: dict[str, Any]) -> str:
    return f"{e['test']} {e['label']} {_value(e['value'], e['unit'])}"


def to_html(db: Session, runs: list[BenchRun], analysis: Optional[dict[str, Any]]) -> str:
    title = f"{runs[0].cluster_name} 부하 테스트 보고서"
    bad = sum(run.status == "failed" or run.verdict == "fail" for run in runs)
    parts = [f"<h1>{escape(title)}</h1><p class='m'>{_local(runs[0].started_at or runs[0].created_at)} · K8S {escape(runs[0].k8s_version or '—')} · {escape(runs[0].requested_by)} · 테스트 {len(runs)}개"
             + (f" · <span class='b'>미달·실패 {bad}개</span>" if bad else "") + "</p>"]
    if len(runs) > 1:
        parts.append(_table([("테스트", False), ("도구", False), ("대상", False), ("강도", False), ("판정", False)],
                            [[(CAT.KINDS[r.kind]["title"], False), (CAT.KINDS[r.kind]["tool"], False), (target(r), False), (LEVEL[r.level], False),
                              (verdict(r), r.status == "failed" or r.verdict == "fail")] for r in runs]))
    parts.append(_ai(analysis))
    for run in runs:
        meta = CAT.KINDS[run.kind]
        parts.append(f"<section><h2>{escape(meta['title'])} #{run.seq} <span class='{'b' if run.status == 'failed' or run.verdict == 'fail' else 'm'}'>{verdict(run)}</span></h2>"
                     f"<p class='m'>{escape(meta['tool'])} · {escape(target(run))} · {LEVEL[run.level]} ({escape(CAT.params_text(run.kind, run.params))}) · {_local(run.started_at)}</p>")
        if run.error:
            parts.append(f"<p class='b'>{escape(run.error)}</p>")
        if run.results:
            parts.append(_table([("항목", False), ("대상", False), ("값", True), ("기준", True), ("이전", True), ("변화", True), ("판정", False)],
                                [[(r["label"], False), (r["target"], False), (_value(r["value"], r["unit"]), False), (_limit(r), False), (_num(r.get("previous")), False), (_change(r), False),
                                  ({"pass": "정상", "fail": "미달"}.get(r.get("verdict") or "", "—"), r.get("verdict") == "fail")] for r in run.results]))
        if run.leftovers:
            parts.append(f"<p class='b'>지우지 못한 자원: {escape(' · '.join(run.leftovers))}</p>")
        for s in run.steps:
            log = db.get(BenchLog, (run.id, s["no"]))
            lines = gzip.decompress(log.content).decode().splitlines() if log else [f"$ {PLAN.shown(s)}"]
            cut = f"… 앞 {len(lines) - LOG_LINES:,}줄 생략\n" if len(lines) > LOG_LINES else ""
            parts.append(f"<details><summary>{escape(s['title'])} (명령과 로그)</summary><pre>{escape(cut + chr(10).join(lines[-LOG_LINES:]))}</pre></details>")
        parts.append("</section>")
    return f"<!doctype html><html lang='ko'><head><meta charset='utf-8'><title>{escape(title)}</title><style>{_CSS}</style></head><body>{''.join(parts)}</body></html>"
