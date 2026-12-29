"""제거되는 API 점검 — 목표 버전까지 올리면 사라지는 API 를 아직 쓰는 리소스·Helm 릴리스(조회 전용).

제거 API 표와 스캔은 ``services/k8s_audit/upgrade.py`` 를 MCP 도구 ``upgrade_impact`` 와 같이 쓴다.
"""
from __future__ import annotations

from typing import Any

from app.models import StatusEnum
from app.services.k8s_audit import upgrade as U
from app.services.registered_checks.base import DeepCheckContext, DeepCheckOutcome, DeepCheckerBase


class RemovedApiChecker(DeepCheckerBase):
    check_type = "removed_api"
    display_name = "제거되는 API"

    def run(self, ctx: DeepCheckContext) -> DeepCheckOutcome:
        raw = str(ctx.params.get("target_version") or "").strip()
        wanted = U.minor_of(raw)
        if raw and wanted is None:
            return DeepCheckOutcome(StatusEnum.pending, f"목표 버전 「{raw}」 을 읽지 못했습니다 — 1.33 처럼 적습니다")

        api = self._v1(ctx).api_client
        with self._step("version", "API 서버 버전 조회"):
            current, git_version = U.server_minor(api)
        if current is None:
            return DeepCheckOutcome(StatusEnum.pending, f"API 서버 버전을 해석하지 못했습니다: {git_version}")
        target = wanted or current + 1

        with self._step("scan", "리소스·Helm 매니페스트 스캔"):
            findings, errors = U.scan(api, current, target)
        path = f"1.{current} → 1.{target}"
        details: dict[str, Any] = {"current": f"1.{current}", "target": f"1.{target}", "scan_errors": errors,
                                   "removed_apis": [_target(f) for f in findings]}
        tail = f" · 확인 못 함: {'; '.join(errors)}" if errors else ""
        if findings:
            return DeepCheckOutcome(StatusEnum.warning, f"{path} 제거 API 사용 {len(findings):,}건{tail}", details)
        if errors:
            return DeepCheckOutcome(StatusEnum.pending, f"{path}{tail}", details)
        return DeepCheckOutcome(StatusEnum.healthy, f"{path} 제거 API 사용 없음", details)


def _target(f: dict[str, Any]) -> dict[str, str]:
    where = f"Helm {f['release']} · " if f["release"] else ""
    to = f["replacement"] or "대체 없음"
    return {"namespace": f["namespace"], "name": f"{f['kind']}/{f['name']}",
            "reason": f"{where}{f['api_version']} → {to} ({f['removed_in']} 제거)"}
