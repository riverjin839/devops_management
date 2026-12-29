"""어시스턴트 도구 레지스트리 — 전부 읽기.

기능(스킬)의 ``tools`` 는 이 목록의 이름만 가질 수 있다. 쓰기 도구는 등록 자체를 막는다
(``_assert_read_only`` — import 시점에 실패하므로 쓰기 도구가 섞인 채로는 앱이 뜨지 않는다).
도구 실행기는 ``executors.py``, 조사 루프는 ``runner.py``.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class ToolSpec:
    name: str
    group: str        # K8S | PEP | 지식 | 메타
    target: str       # 무엇을 읽나(화면 표시용)
    description: str  # 모델에 주는 한 줄 설명
    access: str = "read"


TOOLS: tuple[ToolSpec, ...] = (
    ToolSpec("k8s_list", "K8S", "pods·deploy·sts·ds·svc·nodes·events·jobs·pvc·hpa", "리소스 목록 조회 (kubectl get 상당)"),
    ToolSpec("k8s_describe", "K8S", "모든 kind (secret·configmap 값 제외)", "리소스 상세 + 관련 이벤트 (kubectl describe 상당)"),
    ToolSpec("k8s_logs", "K8S", "pods/log · tail ≤ 500", "컨테이너 현재/직전 로그 (마스킹 후)"),
    ToolSpec("k8s_top", "K8S", "metrics.k8s.io", "노드·파드 CPU·메모리 사용량"),
    ToolSpec("k8s_rollout_history", "K8S", "ReplicaSet 이력", "디플로이먼트 롤아웃 이력"),
    ToolSpec("check_results", "PEP", "K8S 인스펙터", "점검 결과"),
    ToolSpec("node_inspector", "PEP", "노드 검사", "K8S 인스펙터 노드 보기 — 노드 OS 기준·일관성 판정 결과"),
    ToolSpec("changes", "PEP", "서비스 구성·공통 서비스 변경 이력 · 감사 로그", "최근 변경"),
    ToolSpec("promql", "PEP", "Prometheus", "PromQL 조회"),
    ToolSpec("cilium_flows", "PEP", "Hubble 흐름", "Cilium 흐름·정책 판정"),
    ToolSpec("aistor_mc", "PEP", "AIStor(MinIO) · mc 조회 명령만",
             "AIStor 버킷 목록·용량·객체 목록·버킷 정보·서버 상태 (mc ls·du·stat·admin info 상당)"),
    ToolSpec("wiki_search", "지식", "LLM 위키", "위키 페이지·문서 검색"),
    ToolSpec("work_items_search", "지식", "업무 관리", "작업 항목 검색"),
    ToolSpec("docs_search", "지식", "문서 허브", "가이드·위키·리포트 통합 검색 — 종류·서비스 필터"),
    ToolSpec("doc_get", "지식", "문서 허브", "문서 본문 일부(절·줄 범위) 읽기"),
)

TOOL_NAMES: frozenset[str] = frozenset(t.name for t in TOOLS)


def _assert_read_only(tools: tuple[ToolSpec, ...]) -> None:
    bad = [t.name for t in tools if t.access != "read"]
    if bad:
        raise RuntimeError(f"어시스턴트 도구 레지스트리는 읽기 도구만 받는다: {bad}")


_assert_read_only(TOOLS)


def list_tools() -> list[dict]:
    return [asdict(t) for t in TOOLS]
