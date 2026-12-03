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
