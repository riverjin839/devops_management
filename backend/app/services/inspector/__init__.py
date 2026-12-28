"""K8S 인스펙터 — 실행기(Bash·Ansible·Python·K8S API) 기반 점검 항목·그룹(DAY0~3) 실행·판정.

- ``catalog.py``   : 영역·실행기·기본 그룹·기본 항목 시드·로드
- ``evaluate.py``  : 통과 조건(출력 해석 → 연산자 → 기준값) — 순수 함수
- ``executors.py`` : 실행기 4종(조회 전용·fail-safe)과 저장 전 검사
- ``cilium.py``    : Cilium 내장 판정기(Python 실행기 ``cilium.*``)
- ``settings.py``  : 실행기 설정(AppSetting ``inspector.executors``)
- ``service.py``   : 실행(SSE)·결과·그룹 통과·DAY 전환
"""
