"""LlmOpsRun 실행 로그 — 단계·로그 줄을 DB 에 남기면서 같은 내용을 SSE 로 흘린다.

- 줄 모양 ``[ts, level, message]`` (level: info | warn | error | cmd | llm). ``cmd`` 줄은 관리자에게만
  보인다(``command_trace.filter_log_lines`` · SSE 는 ``stream_async_job`` 이 거른다).
- Celery 처럼 보는 사람이 없는 실행은 ``emit=noop_emit`` — DB 기록만 남는다.
- 이 기록기 안에서 ``command_trace.record`` 로 기록되는 명령(git 등)은 ``cmd`` 줄로 남는다.
"""
from __future__ import annotations

import contextlib
import time
from datetime import datetime
from typing import Any, Iterator, Optional

from sqlalchemy.orm import Session

from app.models.llm_ops import LlmOpsRun
from app.services import command_trace
from app.services.number_format import fmt_num
from app.services.sse import Emit, noop_emit, now_iso

MAX_LINES = 2000
TERMINAL = ("succeeded", "failed", "partial")


def create_run(db: Session, kind: str, *, cluster_id=None, source_id=None, trigger: str = "manual",
               requested_by: Optional[str] = None, options: Optional[dict] = None) -> LlmOpsRun:
    run = LlmOpsRun(kind=kind, cluster_id=cluster_id, source_id=source_id, trigger=trigger,
                    requested_by=requested_by, options=options or {}, status="running",
                    steps=[], log_lines=[])
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


class RunLog:
    """run 하나의 단계·로그 기록기. 어떤 예외도 본 작업으로 올리지 않는다."""

    def __init__(self, db: Session, run: LlmOpsRun, emit: Emit = noop_emit):
        self.db = db
        self.run = run
        self.emit = emit or noop_emit
        self._t0 = time.monotonic()

    def _flush(self) -> None:
        try:
            self.db.commit()
        except Exception:  # noqa: BLE001
            self.db.rollback()

    def log(self, level: str, message: str) -> None:
        ts = now_iso()
        lines = list(self.run.log_lines or [])
        if len(lines) < MAX_LINES:
            lines.append([ts, level, message[:2000]])
            self.run.log_lines = lines
            self._flush()
        try:
            self.emit({"type": "log", "level": level, "ts": ts, "message": message[:2000]})
        except Exception:  # noqa: BLE001
            pass

    def info(self, message: str) -> None:
        self.log("info", message)

    def warn(self, message: str) -> None:
        self.log("warn", message)

    def error(self, message: str) -> None:
        self.log("error", message)

    def step(self, name: str, label: str, status: str, detail: Optional[str] = None) -> None:
        steps = [dict(s) for s in (self.run.steps or [])]
        found = next((s for s in steps if s.get("name") == name), None)
        if found is None:
            found = {"name": name, "label": label}
            steps.append(found)
        found["status"] = status
        found["label"] = label
        if detail is not None:
            found["detail"] = detail[:500]
        self.run.steps = steps
        self._flush()
        try:
            self.emit({"type": "step", "name": name, "label": label, "status": status})
        except Exception:  # noqa: BLE001
            pass

    @contextlib.contextmanager
    def stage(self, name: str, label: str) -> Iterator[None]:
        """단계 하나 — 들어가며 running, 정상 종료 done, 예외면 failed 로 표시하고 예외는 다시 올린다."""
        self.step(name, label, "running")
        try:
            yield
        except Exception as e:  # noqa: BLE001
            self.step(name, label, "failed", detail=str(e)[:300])
            raise
        self.step(name, label, "done")

    @contextlib.contextmanager
    def trace_commands(self) -> Iterator[None]:
        """이 안에서 ``command_trace.record`` 된 명령을 ``cmd`` 줄로 남긴다(DB 에는 항상, 화면은 관리자만)."""
        with command_trace.bind(lambda msg: self.log(command_trace.CMD_LEVEL, msg)):
            yield

    def finish(self, status: str, *, summary: Optional[dict[str, Any]] = None, error: Optional[str] = None,
               llm: Optional[dict] = None) -> LlmOpsRun:
        self.run.status = status
        self.run.finished_at = datetime.utcnow()
        self.run.duration_ms = int((time.monotonic() - self._t0) * 1000)
        if summary is not None:
            self.run.summary = summary
        if llm is not None:
            self.run.llm = llm
        if error:
            self.run.error = error[:2000]
        self._flush()
        return self.run


def run_out(run: Optional[LlmOpsRun], *, is_admin: bool, detail: bool = True) -> Optional[dict[str, Any]]:
    if run is None:
        return None
    out = {
        "id": str(run.id), "kind": run.kind, "cluster_id": str(run.cluster_id) if run.cluster_id else None,
        "source_id": str(run.source_id) if run.source_id else None, "trigger": run.trigger, "status": run.status,
        "requested_by": run.requested_by, "summary": run.summary or {}, "llm": run.llm or {},
        "error": run.error, "started_at": run.started_at.isoformat() + "Z" if run.started_at else None,
        "finished_at": run.finished_at.isoformat() + "Z" if run.finished_at else None,
        "duration_ms": run.duration_ms,
    }
    if detail:
        out["steps"] = run.steps or []
        out["log_lines"] = command_trace.filter_log_lines(run.log_lines or [], is_admin)
    return out


def llm_meta(result: Any) -> dict[str, Any]:
    """LLMResult → 실행 기록용 요약(프롬프트·응답 원문은 남기지 않는다)."""
    if result is None:
        return {}
    return {
        "status": getattr(result, "status", None), "profile": getattr(result, "profile", None),
        "model": getattr(result, "model", None), "latency_ms": getattr(result, "latency_ms", None),
        "prompt_tokens": getattr(result, "prompt_tokens", None),
        "completion_tokens": getattr(result, "completion_tokens", None),
        "error": (getattr(result, "error", None) or None),
    }


def fmt_llm_line(purpose: str, result: Any) -> str:
    meta = llm_meta(result)
    tok = ""
    if meta.get("prompt_tokens") is not None:
        tok = f" · 입력 {fmt_num(meta['prompt_tokens'])} / 출력 {fmt_num(meta.get('completion_tokens') or 0)} tok"
    base = f"{purpose} → {meta.get('profile') or '-'} / {meta.get('model') or '-'} · {meta.get('status')}"
    base += f" · {fmt_num(meta.get('latency_ms') or 0)}ms{tok}"
    if meta.get("error"):
        base += f" · {str(meta['error'])[:200]}"
    return base


def utcnow() -> datetime:
    return datetime.utcnow()
