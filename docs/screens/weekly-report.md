# 주간보고 (`/weekly-report`)

> 화면 명세 — 그룹 「업무 관리 그룹 — 업무 관리 게시판 / 스프린트 / 워크플로우」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

> **2026-10-15 (D-136) → 2026-12-14 D-261 로 대체**: "다시 생성"과 Confluence 게시는 결과만 보이고 오류는 토스트로 알린다. 게시 후 페이지 링크를 보여준다.

- **파일**: `frontend/src/pages/WeeklyReportPage.tsx`
- **목적 / UX**: 한 주(월~금)의 업무를 자동 집계해 **정해진 3개 표**로 보여주고, 그대로 Confluence 에 게시하는 화면. 게시 위치(스페이스/상위 페이지/제목)를 매번 바꿀 수 있고, 관리자는 cron 으로 자동 생성·게시를 켤 수 있다.
- **UI 구성**:
  - 헤더: 기간 표시 + 주차 선택(`<input type="date">` — 그 날짜가 속한 주) + "다시 생성".
  - `MacCard` 3개 = 요청 사양의 표 3종. ① 전체 요약(전체 task 수/진행중/완료/지연/비고) ② 구분별 상세(구분·task·sub task·시작일·종료 예정일·종료일·상태·이슈·비고, task 는 Jira 링크) ③ 담당자별(task·담당자·주요 추진업무·issue 요약). 상태는 완료=emerald / 지연=red / 진행=blue.
  - `Confluence 게시` 카드: 스페이스 키·상위 페이지 ID·문서 제목 입력 + "Confluence 에 게시"(같은 제목이면 새 버전으로 갱신).
  - `자동 생성 설정` 카드(admin 전용): 기본 스페이스/상위 페이지/제목 형식(`{start}`·`{end}` 치환)/cron/사용 여부.
  - ClusterSidebar 미사용(클러스터 단위 화면 아님).
- **Frontend**: `useWeeklyReportPreview()` / `useWeeklyReportPublish()` / `useWeeklyReportSettings()` / `useUpdateWeeklyReportSettings()` (`hooks/useJira.ts`) · 표 상태는 로컬 `useState`.
- **Backend**: `POST /api/v1/jira/weekly-report/preview` · `POST /api/v1/jira/weekly-report/publish` · `POST /api/v1/jira/weekly-report/publish/stream`(SSE — 단계 `build`·`target`·`session`·`render`·`upsert`·`audit`, 마지막 `result` 는 동기 응답과 같은 본문, 스페이스 미지정·제목 형식 오류는 스트림 전 422) · `GET/PUT /api/v1/jira/weekly-report/settings` (`routers/jira.py`) — 집계는 `services/weekly_report_service.py`(`build_report()` 순수 집계 + `render_storage_html()` Confluence storage format), 게시는 `services/confluence_service.py` `upsert_page()`(제목 일치 시 버전 up, 없으면 생성). 자동 생성은 Celery `dispatch_weekly_report`(매분 cron 평가, Confluence 세션이 저장된 사용자 권한으로 게시).
- **핵심 기능**:
  - 월~금 기간 자동 산출(주차 선택 가능), 주와 겹치는 업무 집계(미완료 + 해당 주 완료분)
  - 상태 판정: 완료 우선 → 기한 초과 시 지연 → 나머지 진행
  - 3개 표를 화면과 Confluence 문서에 동일 구성으로 렌더(HTML 이스케이프로 주입 방지)
  - 같은 제목 페이지 갱신 / 신규 생성 자동 판별, 저장 위치 매 게시마다 변경 가능
  - cron 기반 자동 생성·게시(기본 금 17:00)
- **게시(2026-10-20, 로그 표시는 D-261)**: "Confluence 에 게시"는 `streamLogged`(`jiraApi.weeklyPublishStreamUrl`)로 서버 단계를 따라가고 "중지"로 끊을 수 있다. 오류·경고는 토스트. 버튼은 `useCanOperate` 로 viewer 에게 사유와 함께 비활성.
- **주차 정합(2026-10-20, D-157)**: 주차를 바꾸면 미리보기를 무효로 하고(표 자리 "다시 생성" 안내) 다시 생성할 때까지 게시 버튼을 비활성 + 사유로 둔다. 게시 전 `ConfirmDialog` 에 주차·제목·스페이스·상위 페이지, 직접 입력한 제목에 주 시작일이 없으면 덮어쓰기 경고. 게시 요청은 미리보기 `periodStart` 로 고정, 제목은 직접 고치기 전까지 미리보기 주차를 따른다. 서버는 형식이 틀린 `week_of` 를 422.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
