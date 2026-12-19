# 앱 서비스 상세 (`/manager/apps/:appId`)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ManagerAppPage.tsx`(+ 같은 파일의 `ScaleDialog`) · `components/manager/{ManagerAppDialog,ManagerCharts(ChartPanel),LevelFigure}.tsx`, 훅 `useManagerApp`·`useManagerAppCharts`·`useDeleteManagerApp`. Backend `routers/manager.py` `/manager/apps*` + `services/manager_apps.py`, 모델 `models/manager_service.py` `ManagerAppService`.
- **목적 / UX**: (2026-12-04) DevOps Manager 에 등록한 네임스페이스 단위 주요 앱 하나. 위치 표시(DevOps Manager › 클러스터 › 앱 서비스) · 제목 옆 상태 아이콘 · 네임스페이스 칩 · 담당·등록일. 문제면 사유 띠(Ready 부족·CronJob 최근 실패).
- **UI 구성**: 왼쪽 — 리소스 표(종류·이름·상태(Ready n/m·스케줄)·재시작(+마지막 종료 사유 OOMKilled 등)·이미지, 머리에 셀렉터·정상 기준) · 최근 이벤트(앱 리소스·파드). 오른쪽 — 상태 일러스트(`LevelFigure` kind `app` — hairline 등각 선화, 레벨에 따라 반응 세기·자동 재생) · 차트(`ChartPanel` scope `app`, `$ns`·`$pods`). 헤더 actions: **재시작**(danger 확인 → `POST /manager/apps/{id}/restart/stream` SSE — 대상 확인 · rollout restart · Ready 대기 단계, 오류·경고는 토스트(D-261)) · **스케일**(워크로드·레플리카 대화상자, 0 은 경고 → `/scale/stream`) · 로그(→ 허브 파드 로그 `?namespace=`) · 편집(`ManagerAppDialog`) · 등록 해제(danger 확인 — 클러스터 리소스는 그대로). 실행·편집은 operator + 클러스터 편집 권한(`useCanOperate`).
- **Backend**: `GET /manager/apps/{id}`(K8S 를 조회 때 읽어 판정 — 저장 상태 없음, kubeconfig 없거나 K8S 실패면 `unknown` + 사유) · `GET /manager/apps/{id}/charts?range=` · `POST|PUT|DELETE /manager/apps[/{id}]`(감사 `manager.app.*`) · 재시작·스케일 SSE(감사 `manager.app.restart|scale`).
