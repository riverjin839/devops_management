"""SSH 구간 출력 → 판정할 사실 값 — DB·네트워크 없는 순수 함수(단위 테스트 대상).

검사 정의의 ``extract`` 가 파서 이름이다. 값은 문자열이거나 ``{"value": 비교 값, "display": 화면 값}``
— 비교는 ``value`` 로, 근거 표에는 ``display`` 를 보인다(예: 디스크 여유 12 → "/var/lib/etcd 12% 남음 (/var)").
파싱할 수 없으면 ``ParseError`` — 그 노드는 그 검사에서 '수집 실패'(실패로 세지 않음).
"""
from __future__ import annotations

from typing import Any, Callable

INFINITY = 2 ** 63 - 1


class ParseError(Exception):
    pass


def _lines(out: str) -> list[str]:
    return [ln.strip() for ln in (out or "").splitlines() if ln.strip()]


def first_line(out: str, params: dict[str, Any]) -> Any:
    ls = _lines(out)
    return ls[0] if ls else ""


def words(out: str, params: dict[str, Any]) -> Any:
    """줄마다 한 항목 → 공백으로 이은 값(비어 있으면 '')."""
    return " ".join(ls.split()[0] for ls in _lines(out))


def bracket(out: str, params: dict[str, Any]) -> Any:
    """``always [madvise] never`` → ``madvise``."""
    line = first_line(out, params)
    for w in line.split():
        if w.startswith("[") and w.endswith("]"):
            return w[1:-1]
    if not line:
        raise ParseError("출력 없음")
    return line


def self_fqdn(out: str, params: dict[str, Any]) -> Any:
    """``<fqdn> <ip>`` — 자기 FQDN 이 IP 로 풀리는가."""
    parts = first_line(out, params).split()
    if not parts:
        raise ParseError("hostname 출력 없음")
    fqdn, ip = parts[0], (parts[1] if len(parts) > 1 else "")
    return {"value": ip, "display": f"{fqdn} → {ip}" if ip else f"{fqdn} 풀리지 않음"}


def _short(name: str) -> str:
    return name.rstrip(".").split(".")[0].lower()


def reverse(out: str, params: dict[str, Any]) -> Any:
    """``<fqdn> <ip> <역방향 이름>`` — IP 를 거꾸로 풀면 자기 이름이 나오는가."""
    parts = first_line(out, params).split()
    if not parts:
        raise ParseError("hostname 출력 없음")
    fqdn = parts[0]
    ip = parts[1] if len(parts) > 1 and parts[1] != "-" else ""
    rname = parts[2] if len(parts) > 2 and parts[2] != "-" else ""
    if not ip:
        return {"value": "no", "display": f"{fqdn} 정방향부터 풀리지 않음"}
    if not rname:
        return {"value": "no", "display": f"{ip} 역방향 조회 결과 없음"}
    ok = rname.rstrip(".").lower() == fqdn.rstrip(".").lower() or _short(rname) == _short(fqdn)
    return {"value": "yes" if ok else "no", "display": f"{ip} → {rname}" + ("" if ok else f" (자기 이름 {fqdn})")}


def etc_hosts(out: str, params: dict[str, Any]) -> Any:
    """``names <host> <fqdn>`` · ``ips <ip …>`` · ``entry <ip>``… — /etc/hosts 의 자기 항목이 노드 IP 를 가리키는가."""
    names: list[str] = []
    ips: set[str] = set()
    entries: list[str] = []
    for ln in _lines(out):
        key, _, rest = ln.partition(" ")
        if key == "names":
            names = rest.split()
        elif key == "ips":
            ips = set(rest.split())
        elif key == "entry" and rest.strip():
            entries.append(rest.split()[0])
    if not names:
        raise ParseError("hostname 출력 없음")
    if not entries:
        return {"value": "ok", "display": "/etc/hosts 에 자기 항목 없음 (DNS 사용)"}
    loop = [e for e in entries if e.startswith("127.") or e == "::1"]
    other = [e for e in entries if e not in loop and ips and e not in ips]
    if loop:
        return {"value": "bad", "display": f"{names[0]} → {loop[0]} (루프백)"}
    if other:
        return {"value": "bad", "display": f"{names[0]} → {other[0]} (노드 IP 아님)"}
    return {"value": "ok", "display": f"{names[0]} → {', '.join(dict.fromkeys(entries))}"}


def peer_resolve(out: str, params: dict[str, Any]) -> Any:
    """``<peer> <ip|-> <ms>`` 줄들 — 다른 노드 이름이 모두, 느리지 않게 풀리는가."""
    slow_ms = int(params.get("slow_ms") or 2000)
    rows = [ln.split() for ln in _lines(out)]
    rows = [r for r in rows if len(r) >= 2]
    if not rows:
        return {"value": "ok", "display": "비교할 다른 노드 없음"}
    failed = [r[0] for r in rows if r[1] == "-"]
    slow = []
    worst = 0
    for r in rows:
        try:
            ms = int(r[2]) if len(r) > 2 else 0
        except ValueError:
            ms = 0
        worst = max(worst, ms)
        if r[1] != "-" and ms > slow_ms:
            slow.append(f"{r[0]}({ms:,}ms)")
    if failed or slow:
        parts = []
        if failed:
            parts.append(f"못 풂 {len(failed):,}: {', '.join(failed[:5])}" + (" …" if len(failed) > 5 else ""))
        if slow:
            parts.append(f"느림 {len(slow):,}: {', '.join(slow[:3])}" + (" …" if len(slow) > 3 else ""))
        return {"value": "bad", "display": " · ".join(parts)}
    return {"value": "ok", "display": f"{len(rows):,}대 모두 풀림 (최대 {worst:,}ms)"}


def nofile(out: str, params: dict[str, Any]) -> Any:
    """``<출처> <값>`` — infinity 는 아주 큰 수로 비교한다."""
    parts = first_line(out, params).split()
    if not parts:
        raise ParseError("출력 없음")
    src, raw = (parts[0], parts[1]) if len(parts) > 1 else ("shell", parts[0])
    label = {"containerd": "containerd LimitNOFILE", "shell": "ulimit -Hn"}.get(src, src)
    if raw.lower() in ("infinity", "unlimited"):
        return {"value": str(INFINITY), "display": f"{label} = {raw}"}
    if not raw.isdigit():
        raise ParseError(f"숫자가 아님: {raw[:40]}")
    return {"value": raw, "display": f"{label} = {raw}"}


def df_free(out: str, params: dict[str, Any]) -> Any:
    """``<경로> <사용%> <마운트>`` 줄들 → 가장 여유가 적은 마운트의 남은 %(같은 마운트는 한 번만)."""
    seen: dict[str, tuple[int, str]] = {}
    for ln in _lines(out):
        parts = ln.split()
        if len(parts) < 3 or not parts[1].rstrip("%").isdigit():
            continue
        path, used, mount = parts[0], int(parts[1].rstrip("%")), parts[2]
        free = 100 - used
        if mount not in seen or free < seen[mount][0]:
            seen[mount] = (free, path)
    if not seen:
        return {"value": "100", "display": "검사할 경로 없음"}
    mount, (free, path) = min(seen.items(), key=lambda kv: kv[1][0])
    where = path if path == mount else f"{path} ({mount})"
    return {"value": str(free), "display": f"{where} {free}% 남음"}


PARSERS: dict[str, Callable[[str, dict[str, Any]], Any]] = {
    "first_line": first_line, "words": words, "bracket": bracket, "self_fqdn": self_fqdn, "reverse": reverse,
    "etc_hosts": etc_hosts, "peer_resolve": peer_resolve, "nofile": nofile, "df_free": df_free,
}


def parse(extract: str | None, out: str, params: dict[str, Any]) -> Any:
    fn = PARSERS.get(extract or "first_line")
    if fn is None:
        raise ParseError(f"모르는 파서: {extract}")
    return fn(out, params or {})


# ── 시간 차 ──────────────────────────────────────────────────────────────────

def clock_sample(node_ns: str, t0: float, t1: float) -> dict[str, float]:
    """``date +%s%N`` 출력 + 보낸·받은 시각(초) → {offset_ms(노드 − 서버), rtt_ms}."""
    raw = (node_ns or "").strip().splitlines()[0] if (node_ns or "").strip() else ""
    if not raw.isdigit():
        raise ParseError(f"date 출력이 숫자가 아님: {raw[:40]}")
    node_ms = int(raw) / 1e6
    mid_ms = (t0 + t1) / 2 * 1000
    return {"offset_ms": round(node_ms - mid_ms, 1), "rtt_ms": round((t1 - t0) * 1000, 1)}


def clock_facts(samples: dict[str, dict[str, float]], params: dict[str, Any]) -> tuple[dict[str, Any], dict[str, str]]:
    """노드별 표본 → ({노드: 사실 값}, {노드: 수집 실패 사유}).

    기준(``params.reference``): ``median`` — 측정한 노드들의 중앙값(PEP 서버 시계가 틀려도 노드끼리 비교, 3대 미만이면
    서버), ``server`` — PEP 서버 시계. 왕복이 길면(± 불확실성 > ``max_uncertainty_ms``) 판정하지 않는다.
    """
    ref_mode = (params.get("reference") or "median").lower()
    max_unc = float(params.get("max_uncertainty_ms") or 1000)
    ok = {n: s for n, s in samples.items() if s["rtt_ms"] / 2 <= max_unc}
    errors = {n: f"왕복 지연이 길어 측정 불확실 (±{s['rtt_ms'] / 2:.0f}ms > {max_unc:.0f}ms)"
              for n, s in samples.items() if n not in ok}
    ref, ref_label = 0.0, "PEP 서버"
    if ref_mode == "median" and len(ok) >= 3:
        offs = sorted(s["offset_ms"] for s in ok.values())
        mid = len(offs) // 2
        ref = offs[mid] if len(offs) % 2 else (offs[mid - 1] + offs[mid]) / 2
        ref_label = "노드 중앙값"
    out: dict[str, Any] = {}
    for n, s in ok.items():
        d = s["offset_ms"] - ref
        out[n] = {"value": f"{abs(d):.0f}",
                  "display": f"{ref_label} 대비 {d:+,.0f}ms (±{s['rtt_ms'] / 2:,.0f}ms)"}
    return out, errors
