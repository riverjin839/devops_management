"""TCPDUMP ▸ 드롭 추적 — 실패한 테스트 호출을 다시 보내며 어느 노드의 어느 계층이 버리는지 찾는다(D-327).

- ``settings`` : 명령 틀·pwru 방식(AppSetting ``drop_trace.settings``, 클러스터별)과 검증.
- ``parse``    : tcpdump·cilium monitor·pwru·nstat 출력 해석, 매트릭스 칸, 판정(첫 일치).
- ``kernel``   : pwru 임시 특권 파드(생성·대기·삭제·남은 파드 정리).
- ``runner``   : 실행 1회의 순서.
"""
