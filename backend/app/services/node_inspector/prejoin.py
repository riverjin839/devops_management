"""노드 추가 전(prejoin) — 호스트 지정 전개·이름 해석·SSH 포트 응답, 게이트(D10), 노드 그룹 일치.

- 호스트 패턴: 줄·쉼표·공백으로 여러 개, ``wk-[01-10].dc1.example.com`` · ``10.20.4.[11-14]`` 처럼 숫자 범위 1개 이상
  (자릿수는 시작 값을 따른다). 전개 상한 ``MAX_HOSTS``.
- 확인(resolve)은 PEP 백엔드에서 이름 해석(getaddrinfo)과 TCP 접속(포트만 열어 보고 바로 닫음)뿐 — 노드에 로그인하지 않는다.
  보낸 확인은 ``command_trace.record`` 로 남긴다(관리자만 실행 로그에서 본다).
- 게이트: 실패가 있으면 계속 불가, 경고·수집 실패만 있으면 「N건 확인」 후 계속(확인자 기록). 업그레이드 전 게이트도 같은
  규칙에 실행 시각 제한(``gate_max_age_hours``)을 더한다.
"""
from __future__ import annotations

import ipaddress
import re
import socket
import time
from concurrent.futures import as_completed
from datetime import datetime, timedelta
from typing import Any, Callable, Iterable, Optional

from app.services import command_trace
from app.services.command_trace import ContextThreadPoolExecutor
from app.services.node_param_watch.rules import node_matches
from app.services.number_format import fmt_num

MAX_HOSTS = 200
_RANGE = re.compile(r"\[(\d+)-(\d+)\]")
_HOST_OK = re.compile(r"^[A-Za-z0-9._:-]+$")


class PatternError(ValueError):
    pass


def _expand_one(pat: str) -> list[str]:
    m = _RANGE.search(pat)
    if not m:
        return [pat]
    a, b = m.group(1), m.group(2)
    lo, hi = int(a), int(b)
    if hi < lo:
        raise PatternError(f"범위가 거꾸로입니다: {m.group(0)}")
    if hi - lo + 1 > MAX_HOSTS:
        raise PatternError(f"범위가 너무 큽니다: {m.group(0)} (최대 {MAX_HOSTS}대)")
    width = len(a) if a.startswith("0") and len(a) > 1 else 0
    out: list[str] = []
    for i in range(lo, hi + 1):
        num = str(i).zfill(width) if width else str(i)
        out.extend(_expand_one(pat[: m.start()] + num + pat[m.end():]))
        if len(out) > MAX_HOSTS:
            raise PatternError(f"전개 결과가 {MAX_HOSTS}대를 넘습니다")
    return out


def expand_hosts(text: str) -> list[str]:
    """호스트 지정 → 중복 없는 이름 목록(입력 순서). 잘못된 패턴은 ``PatternError``."""
    seen: dict[str, None] = {}
    for raw in re.split(r"[\s,]+", text or ""):
        pat = raw.strip()
        if not pat:
            continue
        for h in _expand_one(pat):
            h = h.strip().rstrip(".").lower()
            if not h or not _HOST_OK.match(h):
                raise PatternError(f"호스트 이름으로 쓸 수 없는 값: {raw}")
            seen.setdefault(h, None)
            if len(seen) > MAX_HOSTS:
                raise PatternError(f"호스트가 {MAX_HOSTS}대를 넘습니다")
    if not seen:
        raise PatternError("호스트를 하나 이상 넣으세요")
    return list(seen)


def _is_ip(v: str) -> bool:
    try:
        ipaddress.ip_address(v)
        return True
    except ValueError:
        return False


def probe_host(host: str, port: int, timeout: float) -> dict[str, Any]:
    """호스트 1개 — 이름 해석(+IP 면 역방향) · TCP 포트 응답. 예외는 행 사유로(fail-safe)."""
    row: dict[str, Any] = {"host": host, "address": None, "resolved": False, "reverse": None,
                           "port_open": False, "latency_ms": None, "error": None}
    try:
        if _is_ip(host):
            row["address"], row["resolved"] = host, True
            command_trace.record("dns", host, f"getnameinfo {host}  # 역방향 이름")
            try:
                row["reverse"] = socket.gethostbyaddr(host)[0].rstrip(".").lower()
            except OSError:
                row["reverse"] = None
        else:
            command_trace.record("dns", host, f"getaddrinfo {host}")
            infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            v4 = [i[4][0] for i in infos if i[0] == socket.AF_INET]
            row["address"] = (v4 or [infos[0][4][0]])[0] if infos else None
            row["resolved"] = bool(row["address"])
    except socket.gaierror as e:
        row["error"] = f"이름 해석 실패: {e.strerror or e}"
        return row
    except Exception as e:  # noqa: BLE001
        row["error"] = f"이름 해석 오류: {str(e)[:120]}"
        return row
    command_trace.record("tcp", f"{row['address']}:{port}", f"connect {row['address']}:{port}  # 포트 응답만 보고 닫음")
    t0 = time.monotonic()
    try:
        with socket.create_connection((row["address"], port), timeout=timeout):
            row["port_open"] = True
            row["latency_ms"] = int((time.monotonic() - t0) * 1000)
    except (socket.timeout, TimeoutError):
        row["error"] = f"{port} 포트 응답 없음 (시간 초과 {timeout:,g}초)"
    except OSError as e:
        row["error"] = f"{port} 포트 접속 실패: {e.strerror or str(e)[:80]}"
    return row


def resolve_hosts(hosts: list[str], *, port: int, timeout: float, parallel: int,
                  existing: dict[str, Optional[str]], log: Callable[[str, str], None]) -> list[dict[str, Any]]:
    """호스트 목록 → 확인 표 행(입력 순서). ``existing`` = 이 클러스터의 노드 {이름: InternalIP}."""
    ex_names = {n.lower() for n in existing}
    ex_short = {n.lower().split(".")[0] for n in existing}
    ex_ips = {ip for ip in existing.values() if ip}
    rows: dict[str, dict[str, Any]] = {}
    with ContextThreadPoolExecutor(max_workers=max(1, min(parallel, len(hosts)))) as pool:
        futs = {pool.submit(probe_host, h, port, timeout): h for h in hosts}
        for fut in as_completed(futs):
            h = futs[fut]
            try:
                r = fut.result()
            except Exception as e:  # noqa: BLE001
                r = {"host": h, "address": None, "resolved": False, "reverse": None, "port_open": False,
                     "latency_ms": None, "error": f"확인 오류: {str(e)[:120]}"}
            r["existing"] = (h in ex_names or h.split(".")[0] in ex_short or (r.get("address") in ex_ips))
            r["ok"] = bool(r["resolved"] and r["port_open"] and not r["existing"])
            tail = []
            if r["existing"]:
                tail.append("이미 클러스터 노드")
            if r.get("error"):
                tail.append(r["error"])
            lvl = "info" if r["ok"] else "warn"
            log(lvl, f"{h} → {r.get('address') or '해석 안 됨'}"
                     + (f" · {port} 응답 {fmt_num(r['latency_ms'])}ms" if r["port_open"] else "")
                     + (f" — {' · '.join(tail)}" if tail else ""))
            rows[h] = r
    return [rows[h] for h in hosts]


# ── 게이트(D10) ───────────────────────────────────────────────────────────────

def gate(run: Any, *, max_age_hours: Optional[int] = None, now: Optional[datetime] = None) -> dict[str, Any]:
    """실행 1건의 통과 여부 — ``state``: blocked(실패) | needs_ack(경고·수집 실패 미확인) | stale | ready | none."""
    if run is None:
        return {"state": "none", "ready": False, "reason": "실행 기록 없음", "fail": 0, "attention": 0}
    s = run.summary or {}
    fail = int(s.get("fail", 0))
    attention = int(s.get("warn", 0)) + int(s.get("error", 0))
    base = {"run_id": str(run.id), "seq": run.seq, "mode": run.mode, "fail": fail, "attention": attention,
            "ack": run.ack, "finished_at": run.finished_at.isoformat() if run.finished_at else None}
    if run.status != "done":
        return {**base, "state": "blocked", "ready": False, "reason": f"실행 #{run.seq} 이 끝나지 않음 ({run.status})"}
    if fail:
        return {**base, "state": "blocked", "ready": False, "reason": f"실패 {fail:,}건 — 고친 뒤 다시 검사하세요"}
    if run.mode == "prejoin" and not int(getattr(run, "inspected_count", 0) or 0):
        # 새 호스트를 한 대도 읽지 못했으면 확인으로 넘길 수 없다(수집 실패만으로 통과 방지).
        return {**base, "state": "blocked", "ready": False, "reason": "검사한 호스트가 없음 — 접속 정보·주소를 확인하고 다시 검사하세요"}
    if max_age_hours and run.finished_at:
        age = (now or datetime.utcnow()) - run.finished_at
        if age > timedelta(hours=max_age_hours):
            return {**base, "state": "stale", "ready": False,
                    "reason": f"마지막 검사가 {int(age.total_seconds() // 3600):,}시간 전 — {max_age_hours:,}시간 안에 다시 검사하세요"}
    if attention and not (run.ack and int(run.ack.get("count", -1)) >= attention):
        return {**base, "state": "needs_ack", "ready": False, "reason": f"경고·수집 실패 {attention:,}건 확인 필요"}
    return {**base, "state": "ready", "ready": True,
            "reason": f"경고 {attention:,}건 확인됨 — {run.ack.get('by')}" if attention else "실패·경고 없음"}


# ── 노드 그룹(마법사 4단계) ───────────────────────────────────────────────────

def match_groups(groups: Iterable[Any], hosts: list[str]) -> list[dict[str, Any]]:
    """서비스 구성 노드 그룹(서비스별 처음 일치 그룹 하나) — 새 호스트가 어느 그룹에 드는지."""
    by_service: dict[str, list[Any]] = {}
    for g in sorted(groups, key=lambda x: (x.service, x.sort_order or 0, x.name)):
        by_service.setdefault(g.service, []).append(g)
    out = []
    for service, gs in sorted(by_service.items()):
        for g in gs:
            hit = []
            for h in hosts:
                first = next((x for x in gs if node_matches(x.node_pattern, h) or node_matches(x.node_pattern, h.split(".")[0])), None)
                if first is not None and first.id == g.id:
                    hit.append(h)
            out.append({"id": str(g.id), "service": service, "name": g.name, "node_pattern": g.node_pattern,
                        "hosts": hit})
    return out
