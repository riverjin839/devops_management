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
