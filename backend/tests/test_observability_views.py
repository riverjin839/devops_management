"""Observability 단위 테스트 (DB·Prometheus 불필요 — 순수 로직).

커버 범위
 - 스냅샷 수신 토큰 fail-closed (미설정 503 / 불일치 401 / 일치 통과)
 - 지표 임계값 판정(invert 포함) + 대표값 선택
 - Prometheus rules/targets/alerts 페이로드 → dense 행 변환
"""
import os

os.environ.setdefault(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/k8s_monitor_test"
)
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")

import pytest
from fastapi import HTTPException

from app.config import settings
from app.routers.observability import (
    _alerts_from_prometheus,
    _evaluate_state,
    _parse_thresholds,
    _pick_representative,
    _rules_from_payload,
    _targets_from_payload,
    _verify_alert_token,
)


# ── 스냅샷 수신 토큰 fail-closed ───────────────────────────────────────────────────

def test_ingest_disabled_when_token_unset(monkeypatch):
    monkeypatch.setattr(settings, "alert_ingest_token", "", raising=False)
    with pytest.raises(HTTPException) as exc:
        _verify_alert_token(authorization="Bearer anything")
    assert exc.value.status_code == 503


def test_ingest_rejects_wrong_token(monkeypatch):
    monkeypatch.setattr(settings, "alert_ingest_token", "s3cret", raising=False)
    with pytest.raises(HTTPException) as exc:
        _verify_alert_token(authorization="Bearer nope")
    assert exc.value.status_code == 401
    with pytest.raises(HTTPException) as exc2:
        _verify_alert_token(authorization="")
    assert exc2.value.status_code == 401


def test_ingest_accepts_correct_token(monkeypatch):
    monkeypatch.setattr(settings, "alert_ingest_token", "s3cret", raising=False)
    assert _verify_alert_token(authorization="Bearer s3cret") is None


# ── 지표 임계값 판정 ──────────────────────────────────────────────────────────

def test_parse_thresholds():
    assert _parse_thresholds("warning:70,critical:90") == {"warning": 70.0, "critical": 90.0}
    assert _parse_thresholds(None) == {}
    assert _parse_thresholds("garbage") == {}


def test_evaluate_state_normal_direction():
    assert _evaluate_state(95, "warning:70,critical:90", False) == "critical"
    assert _evaluate_state(75, "warning:70,critical:90", False) == "warning"
    assert _evaluate_state(10, "warning:70,critical:90", False) == "ok"
    assert _evaluate_state(None, "warning:70", False) == "unknown"
    # 임계 미설정 = 정보성 지표라 항상 ok
    assert _evaluate_state(12345, None, False) == "ok"


def test_evaluate_state_inverted():
    """up 처럼 값이 낮을수록 나쁜 지표 — critical:1 이면 1 미만이 critical."""
    assert _evaluate_state(0, "critical:1", True) == "critical"
    assert _evaluate_state(1, "critical:1", True) == "ok"


def test_pick_representative_takes_worst_series():
    result = {
        "value": None,
        "results": [
            {"value": 10.0, "labels": {"instance": "a"}},
            {"value": 91.0, "labels": {"instance": "b"}},
        ],
    }
    value, labels, count = _pick_representative(result, invert=False)
    assert (value, labels["instance"], count) == (91.0, "b", 2)

    value, labels, count = _pick_representative(result, invert=True)
    assert (value, labels["instance"], count) == (10.0, "a", 2)


def test_pick_representative_handles_empty():
    assert _pick_representative({"value": None, "results": []}, False) == (None, {}, 0)


# ── Prometheus 페이로드 → dense 행 ────────────────────────────────────────────

RULES_PAYLOAD = {
    "groups": [{
        "name": "kubernetes-apps",
        "file": "/etc/prometheus/rules/x.yaml",
        "rules": [
            {
                "name": "KubePodCrashLooping", "type": "alerting", "state": "firing",
                "query": "rate(kube_pod_container_status_restarts_total[5m]) > 0",
                "duration": 900, "health": "ok", "evaluationTime": 0.002,
                "labels": {"severity": "warning"},
                "annotations": {"summary": "crash looping"},
                "alerts": [{"state": "firing"}, {"state": "firing"}],
            },
            {"name": "RecordRule", "type": "recording", "query": "sum(x)", "health": "ok"},
        ],
    }],
}


def test_rules_payload_to_rows_and_filters():
    rows = _rules_from_payload(RULES_PAYLOAD, state=None, q=None)
    assert len(rows) == 2
    alerting = next(r for r in rows if r.type == "alerting")
    assert alerting.group == "kubernetes-apps"
    assert alerting.severity == "warning"
    assert alerting.active_alerts == 2
    assert {kv.k for kv in alerting.labels} == {"severity"}

    assert len(_rules_from_payload(RULES_PAYLOAD, state="firing", q=None)) == 1
    assert len(_rules_from_payload(RULES_PAYLOAD, state=None, q="record")) == 1
    assert _rules_from_payload({}, None, None) == []


def test_targets_payload_to_rows_and_health_filter():
    payload = {"activeTargets": [
        {"labels": {"job": "node-exporter", "instance": "10.0.0.1:9100"}, "health": "up",
         "scrapeUrl": "http://10.0.0.1:9100/metrics", "lastScrapeDuration": 0.01},
        {"labels": {"job": "kubelet", "instance": "10.0.0.2:10250"}, "health": "down",
         "lastError": "connection refused"},
    ]}
    rows = _targets_from_payload(payload, health=None)
    assert len(rows) == 2
    down = _targets_from_payload(payload, health="down")
    assert len(down) == 1 and down[0].last_error == "connection refused"


def test_prometheus_active_alerts_rows():
    payload = {"alerts": [{
        "labels": {"alertname": "TargetDown", "severity": "critical", "namespace": "monitoring",
                   "instance": "10.0.0.2:10250"},
        "annotations": {"summary": "target down"},
        "state": "firing", "activeAt": "2026-07-28T00:00:00Z", "value": "1e+00",
    }]}
    rows = _alerts_from_prometheus(payload)
    assert len(rows) == 1
    assert rows[0].alertname == "TargetDown"
    assert rows[0].resource == "10.0.0.2:10250"
    assert rows[0].origin == "prometheus"
