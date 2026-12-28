"""노드 인스펙터 — 노드 OS 기준 준수·노드 간 일관성 검사(Cloudera Host Inspector · Ambari Host Checks 대응).

- ``seed``     : 기본 검사 정의(부팅 시 없는 것만 넣는다 — 운영자가 고친 행은 건드리지 않음)
- ``checks``   : 정의 로드(공통 + 클러스터 재정의 병합)·직렬화·검증·저장(검사 관리 화면)
- ``collect``  : 노드 사실 수집 — K8S API nodeInfo · 노드 파라미터 에이전트 보고(DB)
- ``script`` · ``ssh_collect`` · ``ssh_parse`` : SSH 묶음 수집(조회 전용 명령 검사·노드당 접속 1번·출력 파서)
- ``cross``    : 노드 간 비교(그룹 다수결·버전 skew) 헬퍼
- ``evaluate`` : 판정 — 순수 함수 ``evaluate(facts, checks, ctx)``
- ``messages`` : 판정 → 결과 문장(통과 행도 무엇을 확인했는지 남긴다)
- ``service``  : 실행(수집 → 판정 → Run 행 단계별 커밋, 실행 로그·단계 이벤트)
- ``settings`` : AppSetting ``node_inspector.settings``

인스펙터는 **읽기 전용**이다 — 노드를 바꾸는 명령을 보내지 않고, 조치 명령은 화면에 표시만 한다.
"""
