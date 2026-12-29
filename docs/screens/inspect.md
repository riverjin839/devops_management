# K8S 점검 (`/inspect` · `/inspect/clusters/:clusterId/:view?`, 옛 `/check-heatmap`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] 인스펙터가 첫 화면(D-313)** — 「점검 현황 | 히트맵 | 점검 항목」 탭과 지역 표를 없앴다. `/inspect` 는 **실패가 가장 많은 클러스터의 K8S 인스펙터**로 바로 가고, 그 실패가 든 현재 DAY 그룹이 골라져 있다(D-353).
> 히트맵(`/check-heatmap`)은 지웠고 옛 주소는 여기로 온다. 주기는 인스펙터 「정기 실행」(D-319), 옛 자동 점검 화면(제거)은 [`checks.md`](checks.md), 알림 채널은 설정 ▸ 연동 ▸ 알림 채널.

- **파일**: `frontend/src/pages/InspectPage.tsx`(+ `components/manager/LevelHeadRow.tsx`). 본문은 [`manager-clusters-inspector.md`](manager-clusters-inspector.md), 틀은 운영과 같은 `pages/ManagerClusterPage.tsx`([`manager-clusters.md`](manager-clusters.md)).
- **목적 / UX**: K8S 를 점검하러 들어오는 곳(DevOps 홈·레일 「K8S 점검」). 가운데는 K8S 인스펙터 하나다. 상태를 보고 조치하는 일은 K8S 운영([`manager.md`](manager.md)).
- **UI 구성**:
  - 클러스터 화면 탭: 인스펙터 · AI 진단 · 장애 분석 · TCPDUMP. 클러스터는 상단바 셀렉트나 레일에서 바꾼다.
  - 클러스터 목록(`?zone=<지역>` · 전체 `?zone=all` — 레일의 지역, 상단바 셀렉트의 「<지역> 클러스터」·「전체 클러스터」) — 운영 레벨별 묶음, 실패 많은 순. 클러스터(→ 인스펙터) · 단계(DAY) · 통과 n/m · 실패 · 경고 · AI 진단(닫히지 않은 이슈 수 → AI 진단) · 최근 점검.
  - 숫자는 클러스터의 **지금 단계** 그룹에 대한 인스펙터 저장 결과다. 「해당 없음」은 통과로 센다. 다시 읽기는 저장된 결과를 다시 읽을 뿐 점검을 실행하지 않는다.
- **Frontend**: `useInspectOverview()`(`lifecycleApi.overview`), `useZones()`.
- **Backend**: `GET /api/v1/lifecycle/overview`(`lifecycle.py` — `region`·`open_findings` 포함, 볼 수 있는 클러스터만).
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
