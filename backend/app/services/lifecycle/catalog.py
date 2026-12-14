"""라이프사이클 체크 항목 카탈로그 — 단계·기본 항목 시드·로드·편집.

기본 항목은 부팅 시 **없는 key 만** 넣는다(관리자가 고친 필수 여부·기준 값·켜기/끄기는 건드리지 않는다).
판정기(``probe``)는 ``probes.py`` 레지스트리 키이고, 기준 값은 ``params`` 로 화면에서 편집한다(UI-First).
노드 검사 중 노드 인스펙터 검사를 그대로 쓰는 항목은 ``params.inspector_checks`` 에 검사 id 를 둔다.
"""
from __future__ import annotations

from typing import Any, Optional

from sqlalchemy.orm import Session

STAGES = ("day0", "day1", "day2", "day3")
STAGE_LABEL = {"day0": "Day 0 설계", "day1": "Day 1 구축", "day2": "Day 2 운영", "day3": "Day 3 고도화"}
NODE_MODES = ("design", "prejoin", "regular", "preupgrade", "tuning")
NODE_MODE_LABEL = {"design": "설계 일치", "prejoin": "노드 추가 전", "regular": "정기 점검",
                   "preupgrade": "업그레이드 전", "tuning": "성능 튜닝"}
STATUSES = ("pass", "warn", "fail", "pending", "na")
# 단계 미지정 클러스터는 운영 중(Day 2)으로 본다 — 이 도구가 들어오기 전부터 운영하던 클러스터가 대부분이다.
DEFAULT_STAGE = "day2"
SEEDED_KEY = "lifecycle.seeded"


def _c(key: str, stage: str, title: str, hint: str, probe: Optional[str], *, required: bool = True,
       link: Optional[str] = None, fact: str = "", params: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    return {"key": key, "stage": stage, "target": "cluster", "node_mode": None, "title": title, "hint": hint,
            "probe": probe, "manual": probe is None, "required": required, "link": link,
            "fact": fact or (f"pep.{probe}" if probe else "manual"), "params": params or {}}


def _n(key: str, stage: str, mode: str, title: str, hint: str, probe: str, *, required: bool = True,
       fact: str = "", params: Optional[dict[str, Any]] = None, link: Optional[str] = None) -> dict[str, Any]:
    return {"key": key, "stage": stage, "target": "node", "node_mode": mode, "title": title, "hint": hint,
            "probe": probe, "manual": False, "required": required, "link": link, "fact": fact,
            "params": params or {}}


_NI = "/manager/clusters/{cid}/inspector?scope=node"

DEFAULT_CHECKS: list[dict[str, Any]] = [
    # ── Day 0 설계 ──
    _c("ipam", "day0", "네트워크 대역 IPAM 등록",
       "DC 인벤토리에 이 클러스터 구간과 노드·Pod·Service 대역(Prefix)이 등록돼 있으면 통과.",
       "dc_inventory.prefix", link="/dc-inventory"),
    _c("arch", "day0", "서비스 아키텍처 문서",
       "이 클러스터를 대상으로 한 서비스 아키텍처 문서가 1건 이상 있으면 통과.",
       "architecture_docs.exists", link="/service-architecture"),
    _c("rbac", "day0", "권한·테넌트 설계",
       "테넌트 바인딩 또는 사용자·역할별 클러스터 권한 지정이 있으면 통과.",
       "tenants.binding", link="/manager/clusters/{cid}/rbac"),
    _c("alarm", "day0", "알람·점검 항목 설계",
       "이 클러스터를 대상으로 한 완료된 알람 등록 요청이 기준 건수 이상이면 통과. 진행 중만 있으면 경고.",
       "alarm_requests.done", link="/alarm-requests", params={"min_done": 1}),
    _c("runbook", "day0", "운영 가이드(런북)",
       "클러스터 이름이 태그로 달린 업무 가이드가 있으면 통과.",
       "work_guide.tagged", required=False, link="/work-guides"),
    _c("dr", "day0", "DR·백업 정책 수립",
       "자동 판정할 기능이 아직 없다. 담당자가 정책 문서를 확인하고 확인 표시한다.", None),
    # ── Day 1 구축 ──
    _c("prejoin", "day1", "노드 사전 점검 통과",
       "K8S 인스펙터 노드 보기 「노드 추가 전」 마지막 실행 — 실패 0, 경고는 확인 처리, 기준 시간 안 실행.",
       "node_inspector.prejoin", link=_NI, params={"max_age_hours": 24}),
    _c("svccfg", "day1", "서비스 구성 적용",
       "서비스 구성 설정 버전이 적용(applied) 상태면 통과. 저장만 되고 적용 안 된 서비스가 있으면 경고.",
       "service_config.applied", link="/manager/clusters/{cid}/services"),
    _c("rbac_apply", "day1", "권한 적용",
       "클러스터에 system: 이 아닌 ClusterRoleBinding·RoleBinding 이 있으면 통과(K8S API 조회).",
       "k8s_rbac.applied", link="/manager/clusters/{cid}/rbac"),
    _c("cicd", "day1", "CI/CD 연결(ARGOCD·JENKINS)",
       "공통 서비스 ARGOCD 또는 JENKINS 가 이 클러스터를 사용 클러스터로 연결하면 통과.",
       "common_services.link", required=False, link="/common-services"),
    _c("app", "day1", "최초 앱 서비스 등록",
       "DevOps Manager 에 이 클러스터의 앱 서비스가 1개 이상 등록돼 있으면 통과.",
       "manager.apps", required=False, link="/manager"),
    _c("opscheck", "day1", "오픈 전 운영 점검",
       "운영 점검 최근 결과에 위험이 없으면 통과, 경고는 확인 필요, 결과 없으면 대기.",
       "ops_check.summary", link="/manager/clusters/{cid}/checks"),
    # ── Day 2 운영 ──
    _c("schedule", "day2", "정기 점검 스케줄",
       "코어 점검 cron 또는 점검 매트릭스 스케줄이 설정돼 있으면 통과.",
       "check_matrix.cron", link="/daily-check/settings"),
    _c("routing", "day2", "알람 라우팅 규칙",
       "이 클러스터(또는 전체) 알람을 받는 켜진 알림 규칙이 있으면 통과.",
       "alert_notify_rule.exists", link="/alerts"),
    _c("cert", "day2", "인증서 만료 여유",
       "인증서 만료 체커 마지막 결과 — 경고 기준일 미만이면 경고, 실패 기준일 미만이면 실패.",
       "checker.cert_expiry", link="/manager/clusters/{cid}/checks", params={"warn_days": 30, "fail_days": 7}),
    _c("critical", "day2", "미확인 위험 알람 0건",
       "발생 중이고 확인되지 않은 위험(critical) 알람이 없으면 통과.",
       "alert_event.firing", link="/alerts"),
    _c("drift", "day2", "구성 드리프트 0",
       "서비스 구성 기준과 다른 노드 알람(ServiceConfigDrift)이 없으면 통과.",
       "service_config.drift", required=False, link="/manager?tab=config"),
    _c("backup", "day2", "백업 수행 확인",
       "자동 판정할 기능이 아직 없다. 담당자가 최근 백업·복구 훈련을 확인 표시한다.", None),
    # ── Day 3 고도화 ──
    _c("eff", "day3", "자원 효율화 자동화",
       "자동 rightsizing 또는 쿼터 탄력 조정을 켠 네임스페이스가 있으면 통과.",
       "k8s_efficiency.policy", required=False, link="/manager/clusters/{cid}/allocation"),
    _c("ai", "day3", "AI 진단·운영 리포트",
       "K8S LLM OPS 자동 진단과 운영 점검 리포트가 켜져 있으면 통과.",
       "llm_ops.settings", required=False, link="/manager?tab=ai"),
    _c("daily", "day3", "일일 리포트 롤업",
       "일일 리포트 NS 롤업이 기준 일수 안에 만들어졌으면 통과.",
       "daily_report.enabled", required=False, link="/daily-report", params={"max_age_days": 2}),
    _c("gitops", "day3", "GitOps 동기화", "자동 판정할 기능이 아직 없다. 담당자가 확인 표시한다.", None, required=False),
    _c("finops", "day3", "비용 배부(FinOps)", "자동 판정할 기능이 아직 없다. 담당자가 확인 표시한다.", None, required=False),
    # ── 노드 검사 ──
    _n("n.spec", "day0", "design", "노드 스펙이 설계와 같음",
       "노드 서버 스펙(CPU 스레드·메모리) 설계값과 K8S 노드 용량을 비교. 메모리는 허용 오차(%) 안이면 같다고 본다.",
       "node.spec", fact="pep.node_server_specs ↔ api.capacity", params={"mem_tolerance_pct": 10},
       link="/node-specs"),
    _n("n.ip", "day0", "design", "노드 IP 가 설계 대역 안",
       "노드 InternalIP 가 이 클러스터 DC 구간의 Prefix 안에 있는지.", "node.ip",
       fact="api.internal_ip ∈ pep.dc_prefix", link="/dc-inventory"),
    _n("n.dc", "day0", "design", "DC 인벤토리 장비 등록",
       "노드 서버 스펙·인프라 노드가 DC 인벤토리 장비(랙 위치)와 연결돼 있는지.", "node.dc",
       required=False, fact="pep.dc_devices", link="/dc-inventory"),
    _n("n.time", "day1", "prejoin", "시간 동기",
       "K8S 인스펙터 노드 보기 「노드 추가 전」 결과 — 시간 동기 서비스·기준 시각 오차.", "node.inspector",
       fact="ssh.time", params={"inspector_checks": ["time.sync_service", "time.offset"], "max_age_hours": 168},
       link=_NI),
    _n("n.swap", "day1", "prejoin", "swap 꺼짐 · swappiness",
       "K8S 인스펙터 노드 보기 「노드 추가 전」 결과 — swap 사용 안 함 · vm.swappiness 기준.", "node.inspector",
       fact="ssh.swap · sysctl:vm.swappiness",
       params={"inspector_checks": ["os.swap_off", "os.swappiness"], "max_age_hours": 168}, link=_NI),
    _n("n.dns", "day1", "prejoin", "이름 해석(정·역방향) 일치",
       "K8S 인스펙터 노드 보기 「노드 추가 전」 결과 — FQDN·역방향·노드 간 이름 해석.", "node.inspector",
       fact="ssh.name",
       params={"inspector_checks": ["name.self_fqdn", "name.reverse", "name.peer_resolve"], "max_age_hours": 168},
       link=_NI),
    _n("n.ver", "day1", "prejoin", "kubelet·런타임 버전 일치",
       "같은 역할 노드끼리 다수결과 같은 kubelet·컨테이너 런타임 버전인지(K8S API).", "node.inspector",
       fact="api.kubelet · api.runtime", params={"inspector_checks": ["ver.kubelet", "ver.runtime"], "live": True},
       link=_NI),
    _n("n.thp", "day2", "regular", "THP never",
       "K8S 인스펙터 노드 보기 「정기 점검」 결과 — Transparent Huge Pages 설정.", "node.inspector", required=False,
       fact="ssh.thp", params={"inspector_checks": ["os.thp"], "max_age_hours": 168}, link=_NI),
    _n("n.disk", "day2", "regular", "디스크 여유",
       "K8S 인스펙터 노드 보기 「정기 점검」 결과 — 디스크 여유 기준.", "node.inspector",
       fact="ssh.disk", params={"inspector_checks": ["disk.free"], "max_age_hours": 168}, link=_NI),
    _n("n.agent", "day2", "regular", "노드 에이전트 보고",
       "노드 파라미터 에이전트 버전이 노드 간 같고 보고가 살아 있는지.", "node.inspector", required=False,
       fact="agent.version", params={"inspector_checks": ["ver.agent"], "live": True}, link=_NI),
    _n("n.skew", "day2", "preupgrade", "버전 차이(skew) 허용 범위",
       "kubelet 버전이 컨트롤 플레인과의 마이너 차이 허용 범위 안인지(K8S API) — 업그레이드 전 확인.",
       "node.inspector", fact="api.kubelet", params={"inspector_checks": ["ver.kubelet"], "live": True}, link=_NI),
    _n("n.tune", "day3", "tuning", "성능 sysctl 프로파일",
       "노드 에이전트가 보고한 sysctl 값이 고도화 기준 이상인지.", "node.sysctl_min", required=False,
       fact="agent.sysctl", params={"min": {"net.core.somaxconn": 4096}}, link="/manager/clusters/{cid}/os-param-watch"),
]

DEFAULT_KEYS = [c["key"] for c in DEFAULT_CHECKS]


def seed_default_checks(db: Session) -> int:
    """없는 기본 항목만 넣는다. 넣은 key 는 기록해 두어 관리자가 지운 항목을 되살리지 않는다."""
    from app.models.app_setting import AppSetting
    from app.models.lifecycle import LifecycleCheck

    row = db.query(AppSetting).filter(AppSetting.key == SEEDED_KEY).first()
    seeded = set(row.value or []) if row and isinstance(row.value, list) else set()
    existing = {k for (k,) in db.query(LifecycleCheck.key).all()}
    added = 0
    for i, spec in enumerate(DEFAULT_CHECKS):
        if spec["key"] in existing or spec["key"] in seeded:
            seeded.add(spec["key"])
            continue
        db.add(LifecycleCheck(**spec, origin="builtin", sort_order=(i + 1) * 10, enabled=True))
        seeded.add(spec["key"])
        added += 1
    if row:
        row.value = sorted(seeded)
    else:
        db.add(AppSetting(key=SEEDED_KEY, value=sorted(seeded)))
    db.commit()
    return added


def check_out(c: Any) -> dict[str, Any]:
    return {"key": c.key, "stage": c.stage, "target": c.target, "node_mode": c.node_mode, "title": c.title,
            "hint": c.hint, "fact": c.fact, "probe": c.probe, "manual": bool(c.manual), "required": bool(c.required),
            "enabled": bool(c.enabled), "params": dict(c.params or {}), "link": c.link, "origin": c.origin,
            "sort_order": c.sort_order, "updated_by": c.updated_by}


def load_checks(db: Session, *, include_disabled: bool = False) -> list[Any]:
    """정렬된 항목 행 — 처음 부르는 DB(시드 전 테스트 등)면 시드부터 한다."""
    from app.models.lifecycle import LifecycleCheck

    q = db.query(LifecycleCheck)
    if db.query(LifecycleCheck.id).first() is None:
        seed_default_checks(db)
    if not include_disabled:
        q = q.filter(LifecycleCheck.enabled.is_(True))
    rows = q.all()
    stage_i = {s: i for i, s in enumerate(STAGES)}
    return sorted(rows, key=lambda c: (stage_i.get(c.stage, 9), 0 if c.target == "cluster" else 1, c.sort_order, c.key))


def next_stage(stage: str) -> Optional[str]:
    i = STAGES.index(stage) if stage in STAGES else -1
    return STAGES[i + 1] if 0 <= i < len(STAGES) - 1 else None
