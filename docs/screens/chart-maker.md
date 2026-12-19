# 차트메이커 목록 (`/chart-maker`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/ChartMakerPage.tsx`
- **목적 / UX**: Grafana 에 없는 차트 9종(간트·캔들스틱·이중 축·잔차·호라이즌·덴드로그램·아크·코드·카토그램)을 K8S 클러스터 데이터와 지식 허브 문서로 만들어 저장해 두는 목록. 원본 프로젝트는 저장소의 `chart-maker/`.
- **UI 구성**: `PageShell`(허브) + `PageHeader`(새 차트) → 검색(제목·클러스터) + 유형 선택 + 「내 차트」 칩 → 표(제목·유형(hover = 답하는 질문)·클러스터(문서 차트는 「문서」)·버전·수정자·수정일, 행 끝 삭제). 삭제는 `ConfirmDialog`(operator 이상 — `useCanOperate`).
- **Frontend**: `hooks/useChartMaker.ts` `useChartMakerList`·`useDeleteChartMakerChart` → `chartMakerApi`.
- **Backend**: `GET /api/v1/chart-maker/charts?q=`(클러스터 접근 범위 `ClusterScope` 로 거름, 문서 차트는 모두에게), `DELETE /api/v1/chart-maker/charts/{id}`(operator) — `routers/chart_maker.py`.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
