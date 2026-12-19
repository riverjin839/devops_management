# 일일 자원 리포트 (`/daily-report`) — 로그인 불필요(공개)

> 화면 명세 — 그룹 「클러스터 — 모니터링 / 리소스 관리」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/DailyReportPage.tsx` + `frontend/src/components/daily-report/`(`DailyReportTable`(NS 비효율 랭킹 표), `DailyReportSettingsDialog`(admin 설정), `format.ts`) · `hooks/useDailyReport.ts`. 라우팅은 `App.tsx` 의 `PublicOrAuthed` 가 **AuthGate 바깥**에서 분기한다(사이드바·셸 없음, `PUBLIC_ROUTES`). 헤더 우측 `PublicPageLinks` 로 외부 서비스 화면과 오간다.
- **목적 / UX**: K8S 자원 관리의 NS 자원(request·limit·사용량)을 **하루 단위**로 정리해 로그인 없이 공유하는 리포트. 클러스터·날짜·랭킹 기준이 URL 쿼리(`c`·`d`·`r`)에 담겨 링크 그대로 공유된다. K8s 자원 관리 화면 헤더의 **일일 리포트** 링크(새 창)로도 연다.
- **UI 구성**:
  - `PageHeader` + 클러스터 칩 행(공개 대상 클러스터만) + 날짜 이동(전날/날짜 입력/다음날/오늘, `min`=오늘−보관 일수, `max`=오늘) + 다시 불러오기.
  - 요약 `MacCard` — NS 수·평균 파드·CPU/메모리 request·limit·평균 사용(사용률). 오늘은 "실시간 집계(진행 중)", 지난 날짜는 "일 단위 롤업".
  - **네임스페이스 비효율 TOP N** `MacCard` — 랭킹 기준 칩(CPU 사용률·메모리 사용률 = 사용량÷request 낮은 순 / CPU 유휴량·메모리 유휴량 = request−평균 사용 큰 순). 표: 순위·NS·평균 파드 · CPU·메모리 각각 Request/Limit/평균·최소·최대 사용/평균 사용률/사용률 범위/유휴량 · **GPU Request/Limit(예정 — 항상 "—")**. 사용률 30% 미만은 `status-warning` 강조.
  - **검색(본인 업무 모듈 찾기)** — 네임스페이스·워크로드·파드 이름 부분 일치(2자 이상, URL `q`). TOP N 밖 NS 까지 당일 전체에서 찾고, 결과 표에 현재 랭킹 기준 순위(대상 아니면 "—")와 걸린 워크로드/파드 이름을 NS 아래 표시. 파드 매치는 `k8s_workload_samples`(보존 8일) 기준이라 그보다 오래된 날짜는 NS 이름으로만 찾힌다.
  - **기간 토글 일/주/월**(URL `p`) — 주(7일)·월(30일)이면 선택 날짜까지의 `PeriodTrendChart`(일자별 CPU·메모리 사용률, `--chart-1/2`) + **기간 평균 비효율 TOP N**(같은 `DailyReportTable` — request·평균 사용은 일 평균의 평균, 최소·최대는 기간 전체, `days`=데이터 있던 일수). 만성 낭비 NS 를 하루 변동과 구분해 본다.
  - **NS 담당자** — 표의 NS 아래 `OwnerLine`(담당·연락처, 출처 규칙/NS 라벨 툴팁). 검색이 담당자 이름도 찾는다.
  - 공개 방식이 "공유 링크만"이면 토큰 없이 열 때 `Lock` 빈 상태(필요/무효/만료/범위 사유), 링크로 열면 "공유 링크로 열람 중 — 만료 시각" 안내. 화면 간 링크(`PublicPageLinks`)는 `t` 를 유지한다.
  - admin 으로 로그인한 상태면 헤더에 **담당자**(`NsOwnersDialog` — 규칙 NS 패턴→담당자·연락처·클러스터, 위에서부터 첫 일치 + 라벨 키 + 연락처 공개 여부 + **라벨 다시 읽기**(SSE, 오류·경고는 토스트(D-261))) · **공유 링크**(`ShareLinksDialog` — 이름·화면 범위·유효 일수·클러스터 제한으로 발급, 토큰은 발급 직후 한 번만 보임, 목록·폐기) · **설정** 버튼 → `DailyReportSettingsDialog`(공개 여부·**공개 방식(누구나/공유 링크만)**·보관/조회 일수·랭킹 개수·최소 request 컷·시스템 NS 제외·공개 클러스터 allowlist).
- **Backend**: `routers/daily_report.py` — `public_router`(**비인증**, `GET /public/daily-report/clusters` · `GET /public/daily-report/report?cluster_id&date&rank_by` · `GET /public/daily-report/search?cluster_id&date&q&rank_by` · `GET /public/daily-report/period?cluster_id&end&period=week|month&rank_by` — 모두 공개 방식 link 면 `t` 필요) + JWT `GET|PUT /daily-report/owners` · `POST /daily-report/owners/refresh/stream`(admin, SSE) + `router`(JWT, `GET|PUT /daily-report/settings`, 변경은 require_admin+감사). 서비스 `services/k8s_efficiency/daily_report.py` — `k8s_ns_samples` 를 현지 자정 경계(`BATCH_JOBS_TIMEZONE`)로 묶어 `k8s_ns_daily_reports`(`K8sNsDailyReport`)에 NS 일 1행 롤업. 오늘은 저장 없이 실시간 집계, 지난 날짜는 롤업(없으면 조회 시 계산·저장). Celery Beat `daily-report-rollup`(00:20, 어제·그제 재계산 + 보관 일수 밖 롤업 삭제). 설정은 AppSetting `daily_report.settings`.
- **노출 범위**: 공개 API 는 테넌트 바인딩이 없는 클러스터(또는 설정 allowlist)만, 응답은 클러스터 id/이름과 NS 자원 수치뿐(엔드포인트·자격증명 없음). `public_enabled=false` 면 404.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
  - **[2026-10-20] 일단위 리포트 신설** — 별도 페이지 + 해당 페이지만 로그인 없이 접근, K8S 자원 관리 리포트, 날짜 이동(과거 누적은 보관 일수로 조절), NS 비효율 랭킹 TOP10(NS별 당일 CPU·메모리·GPU(예정) request·limit, 당일 평균·최소·최대 사용량/사용률). 반영 완료.
  - **[2026-10-20] 본인 업무 모듈 단위 namespace·pod 검색 필터** — 반영 완료(검색 카드).
  - **[2026-10-21] 주간·월간 추이 · NS 담당자 · 만료 공유 링크** — 반영 완료(일/주/월 토글, 담당자 규칙·라벨, 공개 방식·공유 링크).
