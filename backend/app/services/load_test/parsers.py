"""도구 출력 → 지표. 출력 모양은 fio 3.x(``json,normal``) · iperf3 3.x(``-J``) · etcdctl 3.5 ``check perf``."""
from __future__ import annotations

import json
import re
from typing import Any, Optional


def split_json(text: str) -> tuple[Optional[dict[str, Any]], str]:
    """출력에 섞인 JSON 1덩이를 떼어낸다 → (JSON, 나머지 글)."""
    at = text.find("{")
    while at >= 0:
        try:
            doc, end = json.JSONDecoder().raw_decode(text, at)
            if isinstance(doc, dict):
                return doc, (text[:at] + text[end:].lstrip("\n"))
        except ValueError:
            pass
        at = text.find("{", at + 1)
    return None, text


def _p99_ms(lat: dict[str, Any]) -> Optional[float]:
    v = (lat.get("percentile") or {}).get("99.000000")
    return None if v is None else round(v / 1e6, 3)


def fio_storage(doc: dict[str, Any], pattern: str) -> dict[str, Any]:
    job = doc["jobs"][0]
    side = job["read" if pattern.endswith("read") else "write"]
    return {f"{pattern}_iops": round(side["iops"]), f"{pattern}_mbps": round(side["bw_bytes"] / 1e6, 1), f"{pattern}_p99_ms": _p99_ms(side["clat_ns"])}


def fio_fdatasync(doc: dict[str, Any]) -> dict[str, Any]:
    job = doc["jobs"][0]
    lat = job["sync"]["lat_ns"]
    mean = lat.get("mean") or 0
    # 순차 쓰기 1건마다 fdatasync 하므로 쓰기 IOPS 가 곧 동기화 IOPS 다
    return {"fdatasync_p99_ms": _p99_ms(lat), "fdatasync_iops": round(job["write"]["iops"]) if job["write"]["iops"] else (round(1e9 / mean) if mean else None)}


def iperf(doc: dict[str, Any]) -> dict[str, Any]:
    if doc.get("error"):
        raise ValueError(str(doc["error"]))
    end = doc["end"]
    return {"gbps": round(end["sum_received"]["bits_per_second"] / 1e9, 3), "retransmits": end["sum_sent"].get("retransmits")}


def iperf_text(doc: dict[str, Any]) -> str:
    """JSON 출력을 구간별 표로 — iperf3 는 ``-J`` 면 사람이 읽을 출력을 내지 않는다."""
    rows = ["구간(초)        Gbps    재전송"]
    for i in doc.get("intervals", []):
        s = i["sum"]
        rows.append(f"{s['start']:5.1f}-{s['end']:<6.1f} {s['bits_per_second'] / 1e9:8.3f} {s.get('retransmits', '-'):>9}")
    end = doc["end"]
    cpu = end.get("cpu_utilization_percent") or {}
    rows.append(f"보냄 {end['sum_sent']['bits_per_second'] / 1e9:.3f} Gbps · 받음 {end['sum_received']['bits_per_second'] / 1e9:.3f} Gbps")
    if cpu:
        rows.append(f"CPU 보낸 쪽 {cpu.get('host_total', 0):.0f}% · 받은 쪽 {cpu.get('remote_total', 0):.0f}%")
    return "\n".join(rows) + "\n"


def etcd_perf(text: str) -> dict[str, Any]:
    def num(pattern: str) -> Optional[float]:
        m = re.search(pattern, text)
        return float(m.group(1)) if m else None

    verdict = re.search(r"^(PASS|FAIL)\s*$", text, re.M)
    if not verdict:
        raise ValueError("etcdctl 판정 줄(PASS/FAIL)이 없습니다")
    return {"writes_per_s": num(r"Throughput (?:is|too low:) (\d+) writes/s"), "slowest_s": num(r"Slowest request took(?: too long:)? ([\d.]+)s"),
            "stddev_s": num(r"Stddev (?:is|too high:) ([\d.]+)s"), "tool_pass": 1 if verdict.group(1) == "PASS" else 0}


# 도구가 테스트를 해 보지도 못한 경우 — 「안 됨」으로 판정하지 않고 실패로 끝낸다
_TOOL_ERROR = re.compile(r"forbidden|unable to load|failed to load|connection refused|unauthorized", re.I)


def _tool_ran(text: str) -> None:
    line = next((ln.strip() for ln in text.splitlines() if _TOOL_ERROR.search(ln)), None)
    if line:
        raise ValueError(line[:300])


def kubestr_provisioner(text: str, storage_class: str) -> dict[str, Any]:
    if "Available Storage Provisioners" not in text:
        raise ValueError("kubestr 결과에 provisioner 목록이 없습니다")
    return {"provisioner_found": 1 if re.search(rf"^\s+\* {re.escape(storage_class)}\s*$", text, re.M) else 0}


def kubestr_fio(text: str) -> dict[str, Any]:
    _tool_ran(text)

    def iops(job: str) -> Optional[int]:
        m = re.search(rf"JobName: {job}\b.*?IOPS=([\d.]+)", text, re.S)
        return round(float(m.group(1))) if m else None

    read, write = iops("read_iops"), iops("write_iops")
    return {"pvc_ok": 1 if read is not None and write is not None else 0, "kubestr_read_iops": read, "kubestr_write_iops": write}


def kubestr_snapshot(text: str) -> dict[str, Any]:
    _tool_ran(text)
    return {"snapshot_ok": 1 if "successfully snapshotted and restored" in text else 0}


def kube_burner(text: str) -> dict[str, Any]:
    m = re.search(r"\bReady 99th: ([\d.]+) ?ms", text)
    return {"pod_ready_p99_s": round(float(m.group(1)) / 1000, 3) if m else None}


_API_LINE = re.compile(r'^apiserver_request_(?:sli_)?duration_seconds_bucket\{(.*)\} ([\d.e+]+)$')
_LABEL = re.compile(r'(\w+)="([^"]*)"')
_NOT_SLO = ("log", "exec", "attach", "portforward", "proxy")
Histogram = dict[str, dict[float, float]]


def api_latency(text: str) -> tuple[str, Histogram]:
    """API 서버 ``/metrics`` → (서버를 알아볼 값, 요청 종류별 누적 히스토그램). SLO 처럼 WATCH 와 연결을 붙드는 요청은 뺀다."""
    metric = "apiserver_request_sli_duration_seconds_bucket"
    if metric not in text:
        metric = "apiserver_request_duration_seconds_bucket"
    out: Histogram = {"api_mutating_p99_s": {}, "api_get_p99_s": {}, "api_list_p99_s": {}}
    server = ""
    for line in text.splitlines():
        if line.startswith("process_start_time_seconds "):
            server = line.split()[1]
        if not line.startswith(metric) or not (m := _API_LINE.match(line)):
            continue
        labels = dict(_LABEL.findall(m.group(1)))
        verb, scope = labels.get("verb"), labels.get("scope")
        if labels.get("subresource") in _NOT_SLO or not scope:
            continue
        key = "api_mutating_p99_s" if verb in ("POST", "PUT", "PATCH", "DELETE") else "api_get_p99_s" if verb == "GET" else "api_list_p99_s" if verb == "LIST" else None
        if key:
            le = float(labels["le"].replace("+Inf", "inf"))
            out[key][le] = out[key].get(le, 0) + float(m.group(2))
    return server, out


def p99(before: dict[float, float], after: dict[float, float]) -> Optional[float]:
    """두 시점 사이에 들어온 요청의 p99(초) — PromQL ``histogram_quantile`` 과 같은 선형 보간."""
    diff = [(le, after[le] - before.get(le, 0)) for le in sorted(after)]
    if not diff or diff[-1][1] <= 0:
        return None
    rank, low, seen = diff[-1][1] * 0.99, 0.0, 0.0
    for le, count in diff:
        if count >= rank:
            return round(low if le == float("inf") else low + (le - low) * (rank - seen) / (count - seen), 3)
        low, seen = le, count
    return None


def custom(extract: str, doc: Optional[dict[str, Any]], text: str) -> Optional[float]:
    """운영자가 직접 지정한 값 — JSON 출력이면 ``a/0/b`` 경로, 글 출력이면 괄호 1개짜리 정규식."""
    try:
        if doc is not None:
            cur: Any = doc
            for part in extract.split("/"):
                cur = cur[int(part)] if isinstance(cur, list) else cur[part]
            return float(cur)
        m = re.search(extract, text)
        return float(m.group(1)) if m else None
    except (KeyError, IndexError, TypeError, ValueError, re.error):
        return None
