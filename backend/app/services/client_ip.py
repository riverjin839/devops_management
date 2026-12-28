"""요청을 보낸 클라이언트 IP 판정 — 신뢰하는 프록시 단계 수(trusted proxy hops) 기준.

예전에는 ``X-Forwarded-For`` 의 **첫 번째** 값을 그대로 썼다. 그런데 우리 nginx(frontend·Helm)는
``$proxy_add_x_forwarded_for`` 로 요청자가 보낸 값을 남긴 채 맨 뒤에 실제 접속 IP 를 덧붙인다. 그래서
요청자가 헤더를 직접 넣으면 첫 값을 마음대로 바꿀 수 있었다 — IP 단위 로그인·가입 신청 횟수 제한을
피하고, 계정 잠금의 「등록 IP 예외」를 남의 IP 로 통과하고, 감사 로그 IP 를 꾸밀 수 있었다.

지금은 헤더를 **오른쪽 끝에서부터** 읽는다. 앞단 프록시는 각자 자기가 본 접속 IP 를 맨 뒤에 붙이므로,
신뢰하는 프록시가 N 단계면 오른쪽에서 N 번째 값이 마지막 신뢰 프록시가 본 실제 클라이언트다. 그보다
왼쪽 값은 요청자가 보낸 것이라 쓰지 않는다.

- ``trusted_proxy_hops = 0``: 헤더를 무시하고 TCP 접속 IP(``request.client.host``)만 쓴다(백엔드를 프록시 없이
  직접 노출할 때).
- ``1``(기본): Ingress → backend 또는 frontend nginx → backend 처럼 프록시 하나.
- ``2`` 이상: L4/L7 로드밸런서가 앞에 더 있을 때. **실제보다 크게** 잡으면 요청자가 보낸 값이 다시 채택되고,
  **작게** 잡으면 모든 사용자가 앞단 프록시 IP 하나로 묶인다 — Settings ▸ 접근 제어의 진단 표로 맞춘다.

``request.client.host`` 는 TCP 접속 IP 다 — uvicorn 은 기본값(``--forwarded-allow-ips`` 127.0.0.1)대로 루프백에서 온
요청만 X-Forwarded-For 로 바꿔 쓰고, K8S 에서는 앞단 프록시 파드 IP 가 그대로 남는다. 이 기본값을 ``*`` 로 넓히면
접속 IP 자체가 요청자 값이 되니 넓히지 않는다.

설정 원천은 AppSetting ``auth.client_ip``. 요청마다 DB 를 읽지 않게 프로세스별로 짧게(30초) 캐시하고,
관리자가 저장하면 이 프로세스 캐시는 바로 비운다(다른 replica 는 최대 30초 뒤 반영).
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Any

logger = logging.getLogger("k8s_monitor.client_ip")

SETTING_KEY = "auth.client_ip"
DEFAULT_HOPS = 1
MIN_HOPS, MAX_HOPS = 0, 5
_CACHE_TTL = 30.0
_MAX_LEN = 64

_lock = threading.Lock()
_cache: dict[str, Any] = {"hops": None, "at": 0.0}


# ── 설정 ──────────────────────────────────────────────────────────────────


def _clamp(value: Any) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return DEFAULT_HOPS
    return max(MIN_HOPS, min(MAX_HOPS, n))


def load_hops(db) -> int:
    from app.models.app_setting import AppSetting

    row = db.query(AppSetting).filter(AppSetting.key == SETTING_KEY).first()
    if row is None or not isinstance(row.value, dict) or "trusted_proxy_hops" not in row.value:
        return DEFAULT_HOPS
    return _clamp(row.value.get("trusted_proxy_hops"))


def save_hops(db, hops: int) -> int:
    from app.models.app_setting import AppSetting

    if not isinstance(hops, int) or isinstance(hops, bool) or not MIN_HOPS <= hops <= MAX_HOPS:
        raise ValueError(f"신뢰하는 프록시 단계 수는 {MIN_HOPS}~{MAX_HOPS} 사이 정수여야 합니다.")
    row = db.query(AppSetting).filter(AppSetting.key == SETTING_KEY).first()
    value = {"trusted_proxy_hops": hops}
    if row is None:
        db.add(AppSetting(key=SETTING_KEY, value=value))
    else:
        row.value = value
    db.commit()
    invalidate_cache()
    return hops


def invalidate_cache() -> None:
    with _lock:
        _cache["hops"] = None
        _cache["at"] = 0.0


def trusted_hops() -> int:
    """캐시된 설정값. DB 를 못 읽으면 직전 값(없으면 기본 1)으로 계속 판정한다 — 로그인 경로를 막지 않는다."""
    now = time.monotonic()
    with _lock:
        if _cache["hops"] is not None and now - _cache["at"] < _CACHE_TTL:
            return _cache["hops"]
        previous = _cache["hops"]
    try:
        from app.database import SessionLocal

        db = SessionLocal()
        try:
            hops = load_hops(db)
        finally:
            db.close()
    except Exception as exc:  # noqa: BLE001
        logger.warning("client_ip: 설정 조회 실패 — %s 단계로 판정: %s",
                       previous if previous is not None else DEFAULT_HOPS, type(exc).__name__)
        hops = previous if previous is not None else DEFAULT_HOPS
    with _lock:
        _cache["hops"] = hops
        _cache["at"] = now
    return hops


# ── 판정 ──────────────────────────────────────────────────────────────────


def forwarded_chain(request) -> list[str]:
    """``X-Forwarded-For`` 를 왼쪽부터 나눈 값(여러 헤더 줄이면 순서대로 이어 붙인다). 빈 값은 버린다."""
    try:
        raw = request.headers.getlist("x-forwarded-for")
    except AttributeError:
        one = request.headers.get("x-forwarded-for")
        raw = [one] if one else []
    chain: list[str] = []
    for line in raw:
        for part in str(line).split(","):
            v = part.strip()
            if v:
                chain.append(v[:_MAX_LEN])
    return chain


def peer_ip(request) -> str:
    client = getattr(request, "client", None)
    host = getattr(client, "host", None) if client else None
    return (host or "unknown")[:_MAX_LEN]


def pick(chain: list[str], peer: str, hops: int) -> str:
    """신뢰 단계 수 ``hops`` 로 고른 클라이언트 IP.

    헤더가 없거나 ``hops == 0`` 이면 TCP 접속 IP. 헤더 값이 ``hops`` 개보다 적으면 가장 왼쪽 값 — 그 값도
    신뢰 프록시가 붙인 것이다(요청자가 보낸 값이 있었다면 개수가 hops 이상이 된다).
    """
    if hops <= 0 or not chain:
        return peer
    if len(chain) >= hops:
        return chain[-hops]
    return chain[0]


def resolve(request, hops: int | None = None) -> str:
    """요청의 클라이언트 IP — 레이트리밋 키·계정 잠금 IP 예외·감사 로그가 모두 이 값을 쓴다."""
    if request is None:
        return "unknown"
    try:
        return pick(forwarded_chain(request), peer_ip(request), trusted_hops() if hops is None else hops)
    except Exception:  # noqa: BLE001 — IP 판정 실패가 요청 처리를 막지 않게
        return peer_ip(request)


def explain(request, hops: int) -> dict[str, Any]:
    """관리자 진단용 — 지금 이 요청이 각 단계 수에서 어떤 IP 로 판정되는지."""
    chain = forwarded_chain(request)
    peer = peer_ip(request)
    return {
        "trusted_proxy_hops": hops,
        "resolved_ip": pick(chain, peer, hops),
        "peer_ip": peer,
        "forwarded_for": chain,
        "candidates": [{"hops": n, "ip": pick(chain, peer, n)} for n in range(MIN_HOPS, MAX_HOPS + 1)],
    }
