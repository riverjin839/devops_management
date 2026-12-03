"""기본 검사 정의 — 부팅 시 **없는 check_id 만** 공통 행으로 넣는다.

운영자가 화면에서 고친 행·끈 행은 건드리지 않는다(UI-First). 지운 기본 검사는 되살리지 않도록
``app_settings`` 의 ``node_inspector.seeded`` 에 넣은 id 를 기록한다.

이 단계(PR 1)는 SSH 없이 판정할 수 있는 검사만 — K8S API nodeInfo · 노드 파라미터 에이전트 보고.
이름 해석·시간·THP·디스크 등 SSH 수집 검사는 다음 단계에서 이 목록에 더한다.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

SEEDED_KEY = "node_inspector.seeded"

ALL_MODES = ["regular", "prejoin", "preupgrade"]

DEFAULT_CHECKS: list[dict[str, Any]] = [
    # ── 버전 일관성 ──
    {"check_id": "ver.kubelet", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.kubelet",
     "op": "majority", "params": {"skew_minor": 3}, "severity": "warn",
     "title": "kubelet 버전이 같은 역할 노드끼리 같고, 컨트롤 플레인과의 차이가 허용 범위 안이다",
     "msg_pass": "kubelet 버전이 그룹마다 일치함 ({majority})",
     "msg_fail": "kubelet 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {"inline": "", "commands": ["kubectl get nodes -o wide"]}},
    {"check_id": "ver.runtime", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.runtime",
     "op": "majority", "severity": "warn",
     "title": "컨테이너 런타임 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "모든 노드가 같은 컨테이너 런타임 버전을 씀 ({majority})",
     "msg_fail": "컨테이너 런타임 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {}},
    {"check_id": "ver.kube_proxy", "group": "version", "scope": "cross", "sources": ["api"], "fact": "api.kube_proxy",
     "op": "majority", "params": {"empty_skip": True, "skip_msg": "kube-proxy 버전 보고가 없음 (kube-proxy 대체 사용 시 정상)"},
     "severity": "warn",
     "title": "kube-proxy 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "kube-proxy 버전이 일치함 ({majority})",
     "msg_fail": "kube-proxy 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {}},
    {"check_id": "ver.agent", "group": "version", "scope": "cross", "sources": ["agent"], "fact": "agent.version",
     "op": "majority", "params": {"missing": "flag"}, "severity": "warn",
     "title": "PEP 노드 에이전트가 모든 노드에 같은 버전으로 떠 있다",
     "msg_pass": "PEP 노드 에이전트가 모든 노드에서 같은 버전으로 보고함 ({majority})",
     "msg_fail": "PEP 노드 에이전트 버전이 다르거나 보고가 없습니다. 설치·동작 상태를 확인하세요.",
     "remediation": {"commands": ["kubectl -n k8s-monitor-agent get pods -o wide"]}},
    # ── 커널·OS ──
    {"check_id": "os.kernel_consistent", "group": "os", "scope": "cross", "sources": ["api"], "fact": "api.kernel",
     "op": "majority", "severity": "warn",
     "title": "커널 버전이 같은 역할 노드끼리 같다",
     "msg_pass": "커널 버전이 그룹마다 일치함 ({majority})",
     "msg_fail": "커널 버전이 그룹 다수({majority})와 다릅니다.",
     "remediation": {"commands": ["uname -r"]}},
    {"check_id": "os.release_consistent", "group": "os", "scope": "cross", "sources": ["api"], "fact": "api.os_image",
     "op": "majority", "severity": "warn",
     "title": "OS 이미지가 같은 역할 노드끼리 같다",
     "msg_pass": "OS 이미지가 그룹마다 일치함 ({majority})",
     "msg_fail": "OS 이미지가 그룹 다수({majority})와 다릅니다.",
     "remediation": {"commands": ["cat /etc/os-release"]}},
    {"check_id": "os.kernel_bad", "group": "os", "scope": "local", "sources": ["api"], "fact": "api.kernel",
     "op": "glob_deny", "expected": "", "severity": "warn",
     "title": "알려진 문제 커널을 쓰는 노드가 없다",
     "msg_pass": "알려진 문제 커널을 쓰는 노드 없음",
     "msg_fail": "알려진 문제 커널을 쓰는 노드가 있습니다. 커널을 올리세요.",
     "remediation": {}},
    {"check_id": "os.ip_forward", "group": "os", "scope": "local", "origin": "sysctl_rule", "sources": ["agent"],
     "fact": "sysctl:net.ipv4.ip_forward", "op": "eq", "expected": "1", "severity": "fail",
     "title": "net.ipv4.ip_forward 가 1 이다 (파드 간 라우팅 전제)",
     "msg_pass": "모든 노드에서 net.ipv4.ip_forward = 1",
     "msg_fail": "net.ipv4.ip_forward 가 꺼져 있습니다. 파드 트래픽이 끊길 수 있습니다.",
     "remediation": {"inline": "sysctl -w net.ipv4.ip_forward=1",
                     "commands": ["sysctl -w net.ipv4.ip_forward=1"],
                     "persist": ["echo 'net.ipv4.ip_forward = 1' > /etc/sysctl.d/90-pep.conf"]}},
    {"check_id": "os.swappiness", "group": "os", "scope": "local", "origin": "sysctl_rule", "sources": ["agent"],
     "fact": "sysctl:vm.swappiness", "op": "lte", "expected": "10", "severity": "warn",
     "title": "vm.swappiness 가 상한 이하다",
     "msg_pass": "vm.swappiness 가 상한({expected}) 이하",
     "msg_fail": "vm.swappiness 가 상한({expected})보다 큽니다. 런타임과 영구 설정을 함께 바꾸세요.",
     "remediation": {"inline": "sysctl -w vm.swappiness=1",
                     "commands": ["sysctl -w vm.swappiness=1"],
                     "persist": ["echo 'vm.swappiness = 1' > /etc/sysctl.d/90-pep.conf"]}},
]


def _row_kwargs(spec: dict[str, Any], order: int) -> dict[str, Any]:
    return {
        "check_id": spec["check_id"], "cluster_id": None, "origin": spec.get("origin", "builtin"),
        "group": spec["group"], "scope": spec["scope"], "sources": list(spec.get("sources") or []),
        "fact": spec["fact"], "command": spec.get("command"), "extract": spec.get("extract"),
        "op": spec["op"], "expected": spec.get("expected"), "params": dict(spec.get("params") or {}),
        "severity": spec["severity"], "node_glob": spec.get("node_glob"), "modes": list(spec.get("modes") or ALL_MODES),
        "enabled": True, "title": spec["title"], "msg_pass": spec["msg_pass"], "msg_fail": spec["msg_fail"],
        "remediation": dict(spec.get("remediation") or {}), "sort_order": order, "updated_by": "system",
    }


def default_spec(check_id: str) -> dict[str, Any] | None:
    for i, spec in enumerate(DEFAULT_CHECKS):
        if spec["check_id"] == check_id:
            return _row_kwargs(spec, (i + 1) * 10)
    return None


def seed_default_checks(db: Session) -> int:
    """없는 기본 검사만 넣는다. 한 번 넣은 id 는 기록해 두어, 운영자가 지운 검사를 되살리지 않는다."""
    from app.models.app_setting import AppSetting
    from app.models.node_inspector import NodeInspectCheck

    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).first()
    seeded = set(row.value or []) if row and isinstance(row.value, list) else set()
    existing = {c for (c,) in db.query(NodeInspectCheck.check_id).filter(NodeInspectCheck.cluster_id.is_(None)).all()}
    added = 0
    for i, spec in enumerate(DEFAULT_CHECKS):
        cid = spec["check_id"]
        if cid in existing or cid in seeded:
            seeded.add(cid)
            continue
        db.add(NodeInspectCheck(**_row_kwargs(spec, (i + 1) * 10)))
        seeded.add(cid)
        added += 1
    if row:
        row.value = sorted(seeded)
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=sorted(seeded)))
    db.commit()
    return added
