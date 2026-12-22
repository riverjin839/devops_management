# 점검 히트맵 (`/inspect?tab=heatmap`, 옛 `/check-heatmap`)

> 화면 명세 — 그룹 「클러스터 — 운영 점검 / 로그·분석 / 파드 병목」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **[2026-12-22] K8S 점검의 탭(D-303)** — `/inspect?tab=heatmap`. 옛 `/check-heatmap` 은 이 탭으로 넘어가고, 접근 제어 키는 `/check-heatmap` 그대로. 제목 줄 대신 마지막 점검 시각과 「설정」 한 줄.

- **파일**: `frontend/src/pages/CheckHeatmapPage.tsx` (+ `components/check-heatmap/{CheckHeatmapGrid,CheckHeatmapSettingsPane,heatmapModel}`, `stores/checkHeatmapStore.ts`)
- **목적 / UX**: 점검 매트릭스와 같은 결과를 **클러스터(X) × 점검 항목(Y)** 정사각형 셀 히트맵으로 한눈에 본다. 데스크톱 전용(마우스·Ctrl+휠 조작).
- **UI 구성**:
  - `PageHeader` — 제목·마지막 점검 시각(그리드 셀 `checkedAt` 최댓값)·「설정」 버튼. 그 아래 `MacCard` 하나에 히트맵.
  - 히트맵 — 열 머리글(클러스터명 세로, → `/clusters/:id`) / 영역(category) 그룹 제목 줄 / 행(항목명 → `/checks/:itemId` + 단위 또는 「상태」) / 오른쪽 끝 「이상」 건수. 비활성 항목은 뺀다. 머리글·항목명 열은 sticky.
  - 셀 색 — 정상(초록)·경고(주황, 지표형)·위험(빨강, 지표형)·비정상(빨강+빗금, 상태형 = 단위·값 없는 항목)·판정 보류(muted+점선 테두리, 수동 입력 `pending`)·결과 없음(muted). 기본은 테마 상태 토큰 `--status-*`.
  - 최근 실행 표식 — 표시 값보다 새로운 실행이 실패/건너뜀이면 셀 오른쪽 위에 점(결과 색은 유지, 툴팁에 「최근 실행 실패 — 표시 값은 이전 결과」). 판정은 점검 매트릭스와 같다(`heatmapModel.lastRunProblem`). 「이상」 건수 = 경고·위험·비정상 + 최근 실행 실패.
  - 60초 자동 갱신이 실패하면 카드 위에 「새로고침 실패 — 표시 중인 결과는 … 기준」 한 줄을 띄운다(캐시된 히트맵은 그대로).
  - 셀 크기(항상 정사각형) — 기본은 가로·세로 모두 스크롤 없이 한 화면에 들어오는 가장 큰 크기(창 크기 변경 시 재계산). 셀 범위를 드래그하면 그 범위가 꽉 차게 확대(최대 120px)·그 위치로 스크롤, 더블클릭 = 기본 크기, Ctrl(⌘)+휠 = 확대/축소(축소 하한 = 기본 크기). 셀 크기·행 높이·색은 컨테이너 CSS 변수(`--hm-*`)로만 바꾼다(인라인 style 없음).
  - 셀 hover = 툴팁(클러스터·항목·값·메시지·판정·마지막 점검 상대시각) + 같은 행·열 강조, 클릭 = 점검 매트릭스와 같은 `CheckMatrixCellDetailModal`(더블클릭과 겹치지 않게 250ms 늦게 연다).
  - 「설정」 = 우측 `SidePane` — 상태 색 4종 color picker(개인·이 브라우저 localStorage `pep:checkHeatmapColors`, 「기본값 복원」) + 지표형 항목 목록(임계치는 점검 정의에 저장되므로 `/checks/:itemId` 로 이동해 편집).
- **Frontend**: `useCheckMatrixGrid()`(점검 매트릭스와 같은 쿼리키 — 캐시 공유, 60초 갱신), `useCheckHeatmapStore`.
- **Backend**: 새 API 없음 — `GET /api/v1/check-matrix/grid`(`check_matrix.py`) 재사용.
- **요청사항 (수정 요청)**:
