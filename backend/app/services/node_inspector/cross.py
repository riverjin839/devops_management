"""노드 간 비교 헬퍼 — 비교 묶음(그룹)·다수결·버전 파싱. 순수 함수."""
from __future__ import annotations

import re
from collections import Counter
from typing import Any, Iterable, Optional

CONTROL_PLANE = "control-plane"
_VER_RE = re.compile(r"v?(\d+)\.(\d+)(?:\.(\d+))?")


def group_of(roles: Optional[Iterable[str]], compare_by: str = "role") -> str:
    """노드의 비교 묶음 이름. 컨트롤 플레인이 가장 우선, 그다음 worker 가 아닌 역할(gpu·storage …), 없으면 worker."""
    if compare_by == "all":
        return "all"
    rs = [r for r in (roles or []) if r]
    if CONTROL_PLANE in rs or "master" in rs:
        return CONTROL_PLANE
    others = sorted(r for r in rs if r != "worker")
    return others[0] if others else "worker"


def parse_minor(version: Optional[str]) -> Optional[tuple[int, int]]:
    """``v1.30.2`` → (1, 30). 못 읽으면 None."""
    if not version:
        return None
    m = _VER_RE.search(str(version))
    if not m:
        return None
    return int(m.group(1)), int(m.group(2))


def majority(values: dict[str, Any]) -> tuple[Optional[Any], bool]:
    """(다수 값, 동률 여부). 값이 하나뿐이면 그 값. 동률이면 (None, True)."""
    if not values:
        return None, False
    counts = Counter(values.values()).most_common()
    if len(counts) > 1 and counts[0][1] == counts[1][1]:
        return None, True
    return counts[0][0], False


def split_groups(nodes: Iterable[str], groups: dict[str, str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for n in nodes:
        out.setdefault(groups.get(n) or "worker", []).append(n)
    return {g: sorted(ns) for g, ns in sorted(out.items())}


def version_matrix(facts: dict[str, dict[str, Any]]) -> dict[str, dict[str, list[str]]]:
    """컴포넌트 × 버전 → 노드 목록(버전 표 탭). 값이 없는 노드는 '보고 없음'."""
    comps = {
        "kubelet": ("api", "kubelet"),
        "containerd": ("api", "runtime"),
        "kernel": ("api", "kernel"),
        "os_image": ("api", "os_image"),
        "pep_agent": ("agent", "version"),
    }
    out: dict[str, dict[str, list[str]]] = {}
    for comp, (src, key) in comps.items():
        cell: dict[str, list[str]] = {}
        for node in sorted(facts):
            block = (facts[node] or {}).get(src) or {}
            val = block.get(key) if isinstance(block, dict) else None
            cell.setdefault(str(val) if val else "보고 없음", []).append(node)
        out[comp] = cell
    return out


def pair_sample(nodes: Iterable[str], *, full_max: int, k: int) -> dict[str, list[str]]:
    """노드마다 상대로 삼을 다른 노드 — 쌍 검사(이름 해석 등)용 결정적 표본.

    대상이 ``full_max + 1`` 대 이하면 모든 쌍, 더 많으면 이름순 고리에서 뒤쪽 이웃 ``k`` 대(앞쪽은 그 이웃이 본다)
    — 같은 노드 목록이면 재실행해도 같은 쌍이 나온다(결과가 실행마다 흔들리지 않게)."""
    names = sorted(set(nodes))
    n = len(names)
    if n <= 1:
        return {x: [] for x in names}
    if n - 1 <= max(0, int(full_max)):
        return {x: [y for y in names if y != x] for x in names}
    k = max(1, min(int(k), n - 1))
    return {x: [names[(i + j) % n] for j in range(1, k + 1)] for i, x in enumerate(names)}
