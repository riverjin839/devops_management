"""노드 인스펙터 점검 — ``node_inspector``.

K8S 인스펙터 「노드」 탭과 **같은 엔진**을 인스펙터 항목 ``check.node_inspector`` 로 돌린다. SSH 접속 정보는 저장하지 않으므로 여기선 **K8S API·노드 에이전트 사실만** 읽고 SSH 검사는
「해당 없음」이 된다(노드를 바꾸지 않는 조회형).

실행 1회는 노드 인스펙터 실행 기록(``NodeInspectRun``, source ``matrix``)으로도 남아 인스펙터 탭 이력·직전 대비에
그대로 보인다. 판정: 실패 > 0 → critical, 경고 > 0 → warning, 수집 실패만 있으면 ``error_status``(기본 warning).
"""
from __future__ import annotations

import asyncio
import threading
from typing import Any

from app.models import StatusEnum
from app.services.number_format import fmt_num
from app.services.registered_checks.base import DeepCheckContext, DeepCheckOutcome, DeepCheckerBase

MODES = ("regular", "preupgrade")
_STATUS = {"healthy": StatusEnum.healthy, "warning": StatusEnum.warning, "critical": StatusEnum.critical}


def _in_fresh_loop(coro_factory):
    """이벤트 루프 안(비동기 라우트)에서 불려도 되게 별도 스레드의 새 루프에서 돌린다."""
    box: dict[str, Any] = {}

    def target():
        loop = asyncio.new_event_loop()
        try:
            box["value"] = loop.run_until_complete(coro_factory())
        except BaseException as e:  # noqa: BLE001
            box["error"] = e
        finally:
            loop.close()

    th = threading.Thread(target=target, name="node-inspector-check", daemon=True)
    th.start()
    th.join()
    if "error" in box:
        raise box["error"]
    return box.get("value")


def verdict(summary: dict[str, Any], error_status: str = "warning") -> StatusEnum:
    if int(summary.get("fail") or 0) > 0:
        return StatusEnum.critical
    if int(summary.get("warn") or 0) > 0:
        return StatusEnum.warning
    if int(summary.get("error") or 0) > 0:
        return _STATUS.get(error_status, StatusEnum.warning)
    return StatusEnum.healthy


class NodeInspectorChecker(DeepCheckerBase):
    check_type = "node_inspector"
    display_name = "노드 인스펙터"

    def run(self, ctx: DeepCheckContext) -> DeepCheckOutcome:
        if ctx.cluster is None:
            return DeepCheckOutcome(status=StatusEnum.pending,
                                    message="cluster 컨텍스트가 없어 노드 인스펙터를 실행할 수 없습니다.")
        mode = str(ctx.params.get("mode") or "regular")
        if mode not in MODES:
            mode = "regular"
        groups = [str(g) for g in (ctx.params.get("groups") or []) if str(g).strip()]
        options = {"groups": groups or None, "check_ids": None,
                   "node_glob": str(ctx.params.get("node_glob") or "").strip() or None,
                   "include_maintenance": bool(ctx.params.get("include_maintenance", False))}
        error_status = str(ctx.thresholds.get("error_status") or "warning")

        from app.database import SessionLocal
        from app.models import Cluster
        from app.services.node_inspector import service as SVC

        db = SessionLocal()
        try:
            cluster = db.get(Cluster, ctx.cluster.id)
            if cluster is None:
                return DeepCheckOutcome(status=StatusEnum.pending, message="클러스터를 찾을 수 없습니다.")
            run = SVC.create_run(db, cluster, mode=mode, options=options, requested_by="인스펙터",
                                 source="matrix")
            run_id = run.id
            with self._step("inspect", "노드 인스펙터 실행 (K8S API·에이전트 사실)") as st:
                run = _in_fresh_loop(lambda: SVC.run_inspection(db, run_id, lambda _evt: None))
                st.detail = f"#{run.seq} · {run.status}"
            if run.status == "cancelled":
                return DeepCheckOutcome(status=StatusEnum.pending, message=f"노드 인스펙터를 중지함 (#{run.seq})",
                                        details={"run_id": str(run.id), "seq": run.seq, "problem_count": None})
            if run.status != "done":
                return DeepCheckOutcome(status=StatusEnum.critical,
                                        message=f"노드 인스펙터 실행 실패 (#{run.seq}): {run.error or '사유 없음'}",
                                        details={"run_id": str(run.id), "seq": run.seq, "problem_count": None,
                                                 "error": run.error or run.status})
            s = dict(run.summary or {})
            problems = [
                {"check_id": f.get("check_id"), "status": f.get("status"), "message": f.get("message"),
                 "nodes": (f.get("nodes") or f.get("error_nodes") or [])[:20]}
                for f in (run.findings or []) if f.get("status") in ("fail", "warn", "error")
            ]
            status = verdict(s, error_status)
            head = (f"노드 {fmt_num(run.inspected_count or 0)}/{fmt_num(run.node_count or 0)}대 · 실패 {fmt_num(s.get('fail', 0))} · "
                    f"경고 {fmt_num(s.get('warn', 0))} · 수집 실패 {fmt_num(s.get('error', 0))} · 통과 {fmt_num(s.get('pass', 0))}")
            if s.get("previous_seq"):
                head += f" · 직전 #{s['previous_seq']} 대비 새로 {s.get('new', 0)} · 해소 {s.get('resolved', 0)}"
            top = "; ".join(f"{p['check_id']}: {p['message']}" for p in problems[:3])
            return DeepCheckOutcome(
                status=status,
                message=f"#{run.seq} {head}" + (f" — {top}" if top else ""),
                details={
                    "run_id": str(run.id), "seq": run.seq, "mode": mode,
                    "node_count": run.node_count, "inspected_count": run.inspected_count,
                    "summary": {k: s.get(k, 0) for k in ("pass", "warn", "fail", "error", "skip", "new", "resolved")},
                    "problem_count": int(s.get("fail", 0)) + int(s.get("warn", 0)) + int(s.get("error", 0)),
                    "problems": problems[:50],
                    "view": "inspector?scope=node",
                },
            )
        finally:
            db.close()
