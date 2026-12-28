# DevOps 관리 서비스 상세 (`/manager/devops/:kind/:id`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ManagerDevopsPage.tsx` · `components/manager/{ManagerDevopsList,ManagerDevopsDialog}.tsx`·`devopsIcons.ts`, 훅 `useManagerDevops`·`useManagerDevopsDetail`·`useSaveManagerDevops`·`useDeleteManagerDevops`·`useSaveManagerDevopsSettings`. Backend `routers/manager.py` `/manager/devops*` + `services/manager_devops.py`, 모델 `ManagerDevopsMeta`.
- **목적 / UX**: (2026-12-04) 여러 클러스터가 함께 쓰는 CI·배포·인증·저장소 서비스 하나. 위치 표시(DevOps Manager › DevOps 관리 서비스 › 종류) · 제목 옆 상태 · 종류·버전 칩 · 호스팅·담당. 문제면 사유 띠(수집 실패·연속 실패·쿼터 초과).
- **UI 구성**: 공통 서비스(Jenkins·ArgoCD·Keycloak·Nexus) — 수집한 설정(컴포넌트 선택 + 키·값 찾기, 24시간 안 변경 표시) · 변경 이력(최근 30건). Isilon — 쿼터 표(경로·한도·사용·사용률 막대, 임계치 판정) · NFS 내보내기 · 명령 결과. 오른쪽 — 연결(주소·호스팅·접속 정보 저장 여부·사용 클러스터 링크·마지막 수집·변경 감지) · 수집 이력. actions: **지금 수집**(`POST /manager/devops/{kind}/{id}/collect/stream` SSE — 공통 서비스 수집(실행 이력·변경 감지) | Isilon 읽기 전용 isi 명령을 명령마다 로그, 결과는 Isilon NFS 화면과 같은 캐시, 오류·경고는 토스트(D-261)) · 공통 서비스 / Isilon NFS 화면 · 편집 · 삭제(danger 확인 — 등록·이력·접속 정보만).
