"""Kubespray 버전 ↔ K8S 버전 — 신규 구축의 기본 버전과 업그레이드에서 거칠 버전."""
from __future__ import annotations

import re
from typing import Any, Optional

# Kubespray 태그마다 받을 수 있는 K8S 의 가장 낮은·높은 버전(그 태그의 kubelet_checksums). 새 릴리스는 설정 화면에서 더한다.
DEFAULT_VERSIONS: list[dict[str, str]] = [
    {"kubespray": "v2.32.0", "k8s_min": "1.34.0", "k8s_max": "1.36.4"},
    {"kubespray": "v2.31.0", "k8s_min": "1.33.0", "k8s_max": "1.35.4"},
    {"kubespray": "v2.30.0", "k8s_min": "1.32.0", "k8s_max": "1.34.3"},
    {"kubespray": "v2.29.1", "k8s_min": "1.31.0", "k8s_max": "1.33.7"},
    {"kubespray": "v2.28.1", "k8s_min": "1.30.0", "k8s_max": "1.32.8"},
    {"kubespray": "v2.27.1", "k8s_min": "1.29.0", "k8s_max": "1.31.9"},
]
_VER = re.compile(r"v?(\d+)\.(\d+)(?:\.(\d+))?")


def parse(text: Any) -> Optional[tuple[int, int, int]]:
    m = _VER.match(str(text or "").strip())
    return (int(m[1]), int(m[2]), int(m[3] or 0)) if m else None


def clean(text: Any) -> str:
    """``v1.34.3`` · ``1.34.3`` · ``v1.34.3+build`` → ``1.34.3``."""
    v = parse(text)
    return ".".join(map(str, v)) if v else ""


def ordered(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    return sorted(rows, key=lambda r: parse(r["kubespray"]) or (0, 0, 0))


def row_of(rows: list[dict[str, str]], kubespray: str) -> Optional[dict[str, str]]:
    return next((r for r in rows if r["kubespray"] == kubespray), None)


def supports(row: dict[str, str], k8s: Any) -> bool:
    v = parse(k8s)
    return bool(v and parse(row["k8s_min"]) <= v <= parse(row["k8s_max"]))


def path(rows: list[dict[str, str]], kubespray: str, k8s: str) -> list[dict[str, str]]:
    """지금 버전 다음에 거칠 버전 — Kubespray 와 K8S 모두 마이너를 한 단계씩만 올린다. 단계마다 그 Kubespray 의 최신 패치를 쓴다."""
    now_ks, now = parse(kubespray), parse(k8s)
    if not now_ks or not now:
        return []
    latest: dict[int, dict[str, str]] = {}
    for r in ordered(rows):
        v = parse(r["kubespray"])
        if v and v[0] == now_ks[0] and v[1] > now_ks[1]:
            latest[v[1]] = r
    out: list[dict[str, str]] = []
    last = row_of(rows, kubespray)
    minor, ks = now[1], now_ks[1]
    while ks + 1 in latest:
        ks += 1
        lo, hi = parse(latest[ks]["k8s_min"]), parse(latest[ks]["k8s_max"])
        target = minor + 1 if hi[1] > minor else minor
        # 그 마이너의 최신 패치는 가장 높은 마이너일 때만 표로 알 수 있다. 아니면 .0 을 제안하고 사람이 고친다.
        k = clean(f"{hi[0]}.{hi[1]}.{hi[2]}") if target == hi[1] else f"{hi[0]}.{target}.0"
        if target < lo[1]:
            break
        out.append({"kubespray": latest[ks]["kubespray"], "k8s": k})
        last, minor, now = latest[ks], target, parse(k)
    # Kubespray 를 더 올릴 수 없어도 K8S 는 그 버전이 설치하는 데까지 올릴 수 있다
    hi = parse(last["k8s_max"]) if last else now
    while now < hi:
        now = hi if hi[1] - now[1] <= 1 else (hi[0], now[1] + 1, 0)
        out.append({"kubespray": last["kubespray"], "k8s": clean("{}.{}.{}".format(*now))})
    return out


def check_step(rows: list[dict[str, str]], from_ks: str, from_k8s: str, to_ks: str, to_k8s: str) -> Optional[str]:
    """업그레이드 한 번으로 갈 수 없으면 사유."""
    a, b, c, d = parse(from_ks), parse(to_ks), parse(from_k8s), parse(to_k8s)
    if not (a and b and c and d):
        return "버전을 읽을 수 없습니다"
    if (b, d) == (a, c):
        return "지금과 같은 버전입니다"
    if b < a or d < c:
        return "버전을 내릴 수 없습니다"
    if b[0] != a[0] or b[1] - a[1] > 1:
        return f"Kubespray 는 마이너를 한 단계씩만 올립니다 — {from_ks} 다음 버전을 고르세요"
    if d[0] != c[0] or d[1] - c[1] > 1:
        return f"K8S 는 마이너를 한 단계씩만 올립니다 — {clean(from_k8s)} 다음 버전을 고르세요"
    row = row_of(rows, to_ks)
    if row and not supports(row, to_k8s):
        return f"{to_ks} 은 K8S {row['k8s_min']}~{row['k8s_max']} 만 설치합니다"
    return None
