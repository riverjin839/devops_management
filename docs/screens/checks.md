# 자동 점검 항목 (`/checks`, `/checks/:itemId?`, 옛 `/daily-check/settings`) — 제거됨

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **제거됨(2026-12-23, D-319)**: 점검 매트릭스·심층 점검 엔진과 이 화면(`CheckItemDetailPage`)을 지웠다. 기준값·사용자 점검·주기는 배포 때 K8S 인스펙터로 한 번 옮겨지고(`services/inspector/migrate_checks.py`), 옛 결과·이력 테이블은 그 뒤 삭제된다(`main.py` `_drop_check_engine`). 옛 주소는 K8S 점검(`/inspect`)으로 redirect 된다.
- 점검 항목·기준값은 인스펙터 ▸ 그룹, 주기와 JOB 이력은 인스펙터 ▸ 정기 실행 — [`manager-clusters-inspector.md`](manager-clusters-inspector.md).
