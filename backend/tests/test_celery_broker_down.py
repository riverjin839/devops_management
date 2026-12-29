"""Redis(브로커·결과 백엔드)가 죽어 있을 때 큐잉이 요청을 오래 붙잡지 않는다.

예전엔 결과 백엔드가 결과 채널 구독을 20회·1초 간격으로 재시도해 문서·업무 저장이 약 19초 멈췄다.
"""
import time

import pytest
from celery import Celery

from app.celery_app import celery_app

_FAIL_FAST_KEYS = (
    "broker_connection_timeout", "broker_transport_options", "task_publish_retry_policy",
    "result_backend_transport_options", "redis_socket_timeout", "redis_socket_connect_timeout",
)


def test_enqueue_fails_fast_when_redis_is_down(monkeypatch):
    # 포트 1 은 아무것도 듣지 않아 즉시 연결 거부된다 — 앱 설정은 그대로 복사해 쓴다.
    # Celery 는 환경 변수 주소를 생성자 인자보다 먼저 쓰므로 비운다.
    monkeypatch.delenv("CELERY_BROKER_URL", raising=False)
    monkeypatch.delenv("CELERY_RESULT_BACKEND", raising=False)
    app = Celery("broker-down", broker="redis://127.0.0.1:1/0", backend="redis://127.0.0.1:1/0")
    app.conf.update({k: celery_app.conf[k] for k in _FAIL_FAST_KEYS})

    @app.task(name="broker_down.noop")
    def noop():
        return None

    started = time.monotonic()
    with pytest.raises(Exception):
        noop.delay()
    assert time.monotonic() - started < 5
