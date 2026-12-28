"""클러스터 간 같은 리소스 비교 — 기준 클러스터의 정규화 본문과 다른 클러스터들의 본문을 경로별로 맞댄다.

정규화는 변경 이력과 같다(``normalize``): 잡음·status 를 버리고 Secret 값은 해시만 — 값은 보이지 않고 「다르다」만 보인다.
클러스터마다 저절로 달라지는 값(Service clusterIP·nodePort 등)은 ``ENV_PATHS`` 로 빼서 진짜 차이만 남긴다.
"""
from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from kubernetes import client as k8s
from kubernetes.client.rest import ApiException

from app.services.k8s_changes.normalize import diff, normalize
from app.services.k8s_changes.relations import READ

SUPPORTED = frozenset(READ)
_TIMEOUT = 15
MAX_TARGETS = 20
# 클러스터가 정하는 값 — 비교에서 뺀다.
ENV_PATHS = re.compile(r"^spec\.(clusterIPs?|healthCheckNodePort|ipFamilies|ipFamilyPolicy)(\[|$)|\.nodePort$")
ENV_PATHS_LABEL = "spec.clusterIP(s) · nodePort · healthCheckNodePort · ipFamilies · ipFamilyPolicy"


def read_normalized(api_client: Any, kind: str, ns: str, name: str) -> dict[str, Any] | None:
    """정규화 본문. 없으면 None."""
    cls, method = READ[kind]
    try:
        resp = getattr(getattr(k8s, cls)(api_client), method)(name, ns, _preload_content=False, _request_timeout=_TIMEOUT)
    except ApiException as e:
        if e.status == 404:
            return None
        raise
    return normalize(kind, json.loads(resp.data))


def compare_one(base: dict[str, Any], other: dict[str, Any] | None) -> dict[str, Any]:
    if other is None:
        return {"state": "missing", "diff": []}
    d = [c for c in diff(base, other) if not ENV_PATHS.search(c["path"])]
    return {"state": "different" if d else "same", "diff": d}


def compare(base: dict[str, Any], readers: dict[str, Callable[[], dict[str, Any] | None]]) -> dict[str, dict[str, Any]]:
    """``readers`` = {클러스터 id: 정규화 본문을 읽는 함수}. 클러스터별로 실패를 가둔다(한 곳이 죽어도 나머지는 본다)."""
    def run(read: Callable[[], dict[str, Any] | None]) -> dict[str, Any]:
        try:
            return compare_one(base, read())
        except Exception as exc:  # noqa: BLE001
            return {"state": "error", "diff": [], "error": str(exc)[:300]}

    with ThreadPoolExecutor(max_workers=min(8, max(1, len(readers)))) as pool:
        futures = {cid: pool.submit(run, fn) for cid, fn in readers.items()}
        return {cid: f.result() for cid, f in futures.items()}
