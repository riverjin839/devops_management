"""부하 테스트 AI 분석 — 저장된 결과를 LLM 에 보내 해석을 받는다. 클러스터를 읽거나 바꾸는 코드를 import 하지 않는다.

LLM 은 근거 행의 번호만 고르고 수치는 PEP 가 결과에서 채운다. 합격 판정은 바꾸지 않는다.
"""
from __future__ import annotations

import gzip
import uuid
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.load_test import BenchAnalysis, BenchLog, BenchRun
from app.services.load_test import LoadTestError
from app.services.load_test import catalog as CAT

PENDING_LIMIT = timedelta(minutes=30)
LOG_LINES = 40
SCHEMA: dict[str, Any] = {
    "type": "object", "required": ["summary", "findings", "actions"],
    "properties": {
        "summary": {"type": "string"}, "actions": {"type": "array", "items": {"type": "string"}},
        "findings": {"type": "array", "items": {"type": "object", "required": ["title", "detail", "evidence"], "properties": {
            "title": {"type": "string"}, "detail": {"type": "string"}, "evidence": {"type": "array", "items": {"type": "string"}}}}}},
}


def subject_runs(db: Session, subject_id: Any) -> list[BenchRun]:
    """테스트 1번이면 그 테스트, 묶음이면 묶음의 테스트 전부."""
    return db.query(BenchRun).filter((BenchRun.id == subject_id) | (BenchRun.suite_id == subject_id)).order_by(BenchRun.seq).all()


def out(a: Optional[BenchAnalysis]) -> Optional[dict[str, Any]]:
    if a is None:
        return None
    late = a.status == "pending" and datetime.utcnow() - a.created_at > PENDING_LIMIT
    return {"status": "error" if late else a.status, "error": "LLM 워커가 30분 안에 끝내지 못했습니다" if late else a.error, "model": a.model,
            "requested_by": a.requested_by, "finished_at": a.finished_at, **(a.content or {"summary": "", "findings": [], "actions": []})}


def request(db: Session, subject_id: Any, actor: str) -> BenchAnalysis:
    runs = subject_runs(db, subject_id)
    if any(r.finished_at is None for r in runs):
        raise LoadTestError(409, "테스트가 끝난 뒤에 분석할 수 있습니다")
    if not any(r.results or r.error for r in runs):
        raise LoadTestError(409, "분석할 결과가 없습니다")
    a = db.get(BenchAnalysis, subject_id, with_for_update=True)
    if a is not None and (out(a) or {})["status"] == "pending":
        raise LoadTestError(409, "이미 분석하고 있습니다")
    if a is None:
        a = BenchAnalysis(subject_id=subject_id)
        db.add(a)
    a.status, a.content, a.error, a.model, a.requested_by, a.created_at, a.finished_at = "pending", None, None, None, actor, datetime.utcnow(), None
    db.commit()
    return a


def _rows(runs: list[BenchRun]) -> list[dict[str, Any]]:
    return [{**r, "test": CAT.KINDS[run.kind]["title"]} for run in runs for r in run.results]


def _line(no: int, r: dict[str, Any]) -> str:
    unit = f" {r['unit']}" if r["unit"] else ""
    prev = r.get("previous")
    change = f" ({(r['value'] - prev) / prev * 100:+.1f}%)" if prev and r["value"] is not None else ""
    return " | ".join([f"R{no}", f"{r['test']} · {r['target']}", r["label"], f"값 {'없음' if r['value'] is None else r['value']}{unit}",
                       f"기준 {r['op']} {r['limit']}" if r.get("limit") is not None else "기준 없음", f"이전 {prev}{change}" if prev is not None else "이전 없음",
                       {"pass": "정상", "fail": "미달"}.get(r.get("verdict") or "", "판정 없음")])


def prompt(db: Session, runs: list[BenchRun]) -> str:
    from app.services.llm.prompts import wrap_untrusted

    tests = [f"- {CAT.KINDS[r.kind]['title']} ({CAT.KINDS[r.kind]['tool']}, 강도 {r.level}): " + CAT.params_text(r.kind, r.params, ", ")
             + (f" → 실패: {r.error}" if r.error else "") for r in runs]
    text = "테스트:\n" + "\n".join(tests) + "\n\n결과표(행 | 테스트 · 대상 | 항목 | 값 | 기준 | 이전 | 판정):\n" + "\n".join(_line(i, r) for i, r in enumerate(_rows(runs), 1))
    for run in runs:
        for s in run.steps:
            row = db.get(BenchLog, (run.id, s["no"])) if s["status"] == "failed" else None
            if row:
                tail = gzip.decompress(row.content).decode().splitlines()[-LOG_LINES:]
                text += f"\n\n실패한 단계 「{s['title']}」의 로그 끝부분:\n" + "\n".join(ln[:300] for ln in tail)
    return f"클러스터 {runs[0].cluster_name}(K8S {runs[0].k8s_version or '버전 모름'}) 의 부하 테스트 결과를 해석하라.\n\n" + wrap_untrusted("부하 테스트 결과", text)


def _clean(obj: dict[str, Any], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """LLM 이 낸 것을 정해진 모양으로 줄인다 — 없는 행을 근거로 든 것은 근거에서 뺀다."""
    def text(v: Any, limit: int) -> str:
        return str(v or "").strip()[:limit]

    by_no = {f"R{i}": r for i, r in enumerate(rows, 1)}
    findings = []
    for f in obj.get("findings") if isinstance(obj.get("findings"), list) else []:
        if isinstance(f, dict) and text(f.get("title"), 200):
            refs = f.get("evidence") if isinstance(f.get("evidence"), list) else []
            found = [by_no[k] for k in dict.fromkeys(str(x).strip().upper() for x in refs) if k in by_no]
            findings.append({"title": text(f["title"], 200), "detail": text(f.get("detail"), 1500), "evidence": found[:8]})
    actions = obj.get("actions") if isinstance(obj.get("actions"), list) else []
    return {"summary": text(obj.get("summary"), 1500), "findings": findings[:10], "actions": [t for t in (text(a, 500) for a in actions) if t][:10]}


async def analyze(db: Session, subject_id: str) -> None:
    from app.services.llm import llm_service
    from app.services.llm.service import llm_tenant_context
    from app.services.llm_ops.analyzer import extract_json
    from app.services.tenant_concurrency import owner_tenant
    from app.services.tenant_scope import llm_tenant_dict

    a = db.get(BenchAnalysis, uuid.UUID(subject_id))
    if a is None or a.status != "pending":
        return
    started = a.created_at
    content, error, model = None, None, None
    try:
        runs = subject_runs(db, a.subject_id)
        rows = _rows(runs)
        with llm_tenant_context(llm_tenant_dict(owner_tenant(db, runs[0].cluster_id))):
            res = await llm_service.chat_for_purpose("load_test_report", prompt(db, runs), options={"temperature": 0.2, "json_schema": SCHEMA}, db=db)
        model = res.model or None
        if res.status != "ok":
            error = f"LLM 호출 실패 — {res.error or res.status}"
        elif (obj := extract_json(res.text)) is None or not (content := _clean(obj, rows))["summary"]:
            content, error = None, "LLM 이 정해진 형식(JSON)으로 답하지 않았습니다. 설정 ▸ AI·LLM 에서 「부하 테스트 분석」에 더 큰 모델을 고르세요"
    except Exception as e:  # noqa: BLE001 — 사유를 화면에 남긴다
        db.rollback()
        error = f"분석 실패 — {str(e)[:300]}"
    db.refresh(a, with_for_update=True)
    if a.created_at != started:                                # 그새 다시 요청한 것이 있다
        db.rollback()
        return
    a.status, a.content, a.error, a.model, a.finished_at = "error" if error else "ok", content, error, model, datetime.utcnow()
    db.commit()
