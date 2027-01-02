"""제거되는 API 를 실제로 부른 기록 — API 서버 지표 ``apiserver_requested_deprecated_apis`` (조회 전용).

저장된 리소스만 보면 스크립트·컨트롤러가 옛 API 를 부르는 것을 알 수 없다. 이 지표는 API 서버마다 따로 쌓이고
재시작하면 지워지며, 누가 불렀는지는 담지 않는다(그것은 감사 로그의 ``k8s.io/deprecated`` 표시로 찾는다).
클러스터 접속 주소로 ``/metrics`` 를 읽으면 여러 대 중 한 대만 보이므로, Prometheus 가 모든 대를 모으고 있으면 그쪽을 쓴다.
"""
from __future__ import annotations

import json
import re
import time
from collections import Counter
from typing import Any, Iterable, Iterator, Optional

from kubernetes import client as k8s

from app.services.chart_maker import ChartSourceError, prom_call

_TIMEOUT = (5, 30)
_READ_SECONDS = 30
_GAUGE = "apiserver_requested_deprecated_apis"
_COUNTER = "apiserver_request_total"
_LABEL_RE = re.compile(r'(\w+)="((?:[^"\\]|\\.)*)"')

Key = tuple[str, str, str]  # group, version, resource


def parse_metrics(lines: Iterable[str]) -> tuple[dict[Key, str], dict[Key, Counter]]:
    """(부른 API → 제거 버전, API → 동작별 횟수). 제거 버전이 정해지지 않은 API 는 뺀다."""
    removed: dict[Key, str] = {}
    counts: dict[Key, Counter] = {}
    for line in lines:
        if not line.startswith((_GAUGE + "{", _COUNTER + "{")):
            continue
        body, _, value = line.rpartition("} ")
        labels = dict(_LABEL_RE.findall(body))
        key = (labels.get("group", ""), labels.get("version", ""), labels.get("resource", ""))
        if line.startswith(_COUNTER):
            counts.setdefault(key, Counter())[labels.get("verb", "")] += int(float(value.split()[0]))
        elif labels.get("removed_release"):
            removed[key] = labels["removed_release"]
    return removed, {k: c for k, c in counts.items() if k in removed}


def _lines(resp: Any) -> Iterator[str]:
    deadline, tail = time.monotonic() + _READ_SECONDS, b""
    for chunk in resp.stream(1 << 16):
        if time.monotonic() > deadline:
            raise TimeoutError(f"지표가 커서 {_READ_SECONDS}초 안에 다 읽지 못함")
        *full, tail = (tail + chunk).split(b"\n")
        yield from (ln.decode("utf-8", "replace") for ln in full)
    yield tail.decode("utf-8", "replace")


def _from_api_server(api_client: Any) -> tuple[dict[Key, str], dict[Key, Counter]]:
    resp = api_client.call_api("/metrics", "GET", auth_settings=["BearerToken"], _preload_content=False,
                               _return_http_data_only=True, _request_timeout=_TIMEOUT)
    try:
        return parse_metrics(_lines(resp))
    finally:
        resp.close()


def _server_addresses(api_client: Any) -> list[str]:
    resp = k8s.DiscoveryV1Api(api_client).list_namespaced_endpoint_slice(
        "default", label_selector="kubernetes.io/service-name=kubernetes", _preload_content=False, _request_timeout=_TIMEOUT)
    return sorted({a for s in json.loads(resp.data).get("items") or [] for e in s.get("endpoints") or []
                   for a in e.get("addresses") or []})


def _from_prometheus(url: str, servers: list[str]) -> tuple[dict[Key, str], dict[Key, Counter], int]:
    """(부른 API → 제거 버전, 최근 24시간 횟수, 수집된 서버 수). 여러 클러스터를 모은 Prometheus 일 수 있어 서버 주소로 거른다."""
    hosts = "|".join(f"[[]{a}[]]" if ":" in a else a.replace(".", "[.]") for a in servers)
    inst = f'instance=~"({hosts}):[0-9]+"'

    def rows(promql: str) -> list[dict[str, Any]]:
        return prom_call(url, "api/v1/query", {"query": promql})["result"]

    def key(m: dict[str, str]) -> Key:
        return m.get("group", ""), m.get("version", ""), m.get("resource", "")

    seen = len(rows(f"count by (instance) (apiserver_current_inflight_requests{{{inst}}})"))
    if not seen:
        return {}, {}, 0
    gauge = f'{_GAUGE}{{removed_release!="",{inst}}}'
    removed = {key(r["metric"]): r["metric"]["removed_release"] for r in rows(gauge)}
    counts: dict[Key, Counter] = {k: Counter() for k in removed}
    if removed:
        on, total = "instance, group, version, resource", f"{_COUNTER}{{{inst}}}"
        # increase() 는 24시간 안에 처음 생긴 계수의 첫 값을 세지 않으므로 그런 계수는 지금 값을 쓴다
        for r in rows(f"sum by (group, version, resource, verb) ((({total} unless {total} offset 24h) or increase({total}[24h])) "
                      f"* on ({on}) group_left () max by ({on}) ({gauge}))"):
            n = round(float(r["value"][1]))
            if n and key(r["metric"]) in counts:
                counts[key(r["metric"])][r["metric"].get("verb", "")] += n
    return removed, counts, seen


def _reason(exc: Exception, what: str) -> str:
    if isinstance(exc, k8s.ApiException):
        return f"kubeconfig 계정에 {what} 조회 권한 없음" if exc.status == 403 else f"{exc.status} {exc.reason}"
    return str(exc)[:200]


def load(api_client: Any, prometheus_url: Optional[str]) -> dict[str, Any]:
    """``{calls: [{group, version, resource, removed_release, window, verbs}], servers, seen, errors}`` — 실패는 errors 에만 남긴다."""
    errors: list[str] = []
    servers: list[str] = []
    try:
        servers = _server_addresses(api_client)
    except Exception as exc:  # noqa: BLE001
        errors.append(f"API 서버 수 조회 실패: {_reason(exc, 'EndpointSlice')}")

    removed: dict[Key, str] = {}
    counts: dict[Key, Counter] = {}
    seen, recent = 0, set()
    if prometheus_url and servers:
        try:
            removed, counts, seen = _from_prometheus(prometheus_url, servers)
            recent = set(removed)
        except ChartSourceError as exc:
            errors.append(f"Prometheus 에서 API 호출 조회 실패: {str(exc)[:200]}")
    if not servers or seen < len(servers):
        try:
            more, more_counts = _from_api_server(api_client)
            removed, counts, seen = {**more, **removed}, {**more_counts, **counts}, max(seen, 1)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"API 호출 지표 조회 실패: {_reason(exc, '/metrics')}")
    calls = [{"group": k[0], "version": k[1], "resource": k[2], "removed_release": rel, "window": "24h" if k in recent else "start",
              "verbs": [{"verb": v.lower(), "count": n} for v, n in counts.get(k, Counter()).most_common()]}
             for k, rel in sorted(removed.items())]
    return {"calls": calls, "servers": len(servers) or None, "seen": seen, "errors": errors}
