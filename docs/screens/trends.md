# 기술 동향 다이제스트 (`/trends`)

> 화면 명세 — 그룹 「지식 허브」. 전체 목록은 [`docs/SCREENS.md`](../SCREENS.md), 앱 셸(레일·상단바·flyout) 공통 설명은 [`shell.md`](shell.md).

- **파일**: `frontend/src/pages/TrendDigestPage.tsx` (하위 컴포넌트 없이 페이지 내부에 `DigestPanel`/`TrendItemCard`/`SourcesPanel`/`SourceRow`/`AddSourceForm`/`TrendSettingsDialog` 정의)
- **목적 / UX**: Kubernetes/Cilium/Linux/CNCF 관련 릴리즈·블로그·뉴스를 RSS/GitHub Releases 소스에서 자동 수집하고 AI로 한국어 요약해 날짜별 다이제스트로 제공하는 화면. 수집 소스 등록/편집/활성화 관리도 같은 화면에서 수행한다.
- **UI 구성**:
  - 좌측: lookback 기간 select(백필용 — 자동·기본 수집은 소스별 마지막 성공 이후분) + "지금 수집" 버튼(`useCanOperate` 비활성 + 사유) + 중지(소스별 실패 사유는 토스트, D-261), 날짜별 다이제스트 목록(상태 아이콘: 대기/수집중/요약중/완료/일부 실패/실패 — 진행 중이면 5초 폴링), 하단 "소스 관리" 탭 토글
  - 우측(다이제스트 탭): 상태 + 종합 AI 요약(일부 실패 안내), 카테고리 칩(소스 카테고리에서 동적 생성, `aria-pressed`)/타입(릴리즈/블로그/뉴스) 필터, 접이식 아이템 카드(`aria-expanded` — 개별 AI 요약 또는 "요약 실패 — 사유"/"요약 대기" + 원문 링크)
  - 우측(소스 관리 탭): 카테고리별로 그룹핑된 소스 목록, 소스별 활성 스위치(`role="switch"` + `aria-checked`, "{이름} 수집 사용")/수정/비활성화(하드 삭제는 admin — 둘 다 `ConfirmDialog`), 새 소스 추가 폼(GitHub Releases owner/repo 또는 RSS URL + 항목 종류 `item_type` 선택, 입력 라벨), "수집 설정"(`TrendSettingsDialog` — GitHub API 주소·허용 호스트·토큰(쓰기 전용), 저장은 admin)
  - 조회 3종(다이제스트·항목·소스) 실패는 각각 `ErrorState`(다시 시도)
- **Frontend**: `frontend/src/hooks/useTrends.ts`의 `useTrendDigests(30)`(진행 중 다이제스트가 있으면 5초 `refetchInterval`), `useTrendItems(date, category, itemType, live)`, `useTrendSources`, `useTriggerCollect`(구 동기 엔드포인트 폴백), `useInvalidateTrends`, `useToggleSource`, `useCreateSource`, `useUpdateSource`, `useDeleteSource`(`hard`), `useTrendSettings`/`useUpdateTrendSettings` — 모두 TanStack Query. "지금 수집"은 `streamLogged`(SSE `trendsApi.collectStreamUrl`)로 실행하고, 서버가 스트림 엔드포인트를 모르면(404/405) 기존 `POST /trends/collect` 로 폴백한다.
- **Backend**: `POST /api/v1/trends/collect/stream`(SSE — 소스·요약 진행 줄 + 최종 다이제스트), `POST /api/v1/trends/collect`(`target_date`, `lookback_days` — 구 동기 경로, 폴백용), `GET /api/v1/trends/digests`, `GET /api/v1/trends/digests/{date}`, `GET /api/v1/trends/items/{date}`, `GET/POST/PUT/PATCH/DELETE /api/v1/trends/sources[/{id}]`(DELETE 는 비활성화, `?hard=true` 는 admin), `GET/PUT /api/v1/trends/settings`(PUT 은 admin) — `backend/app/routers/trends.py`. 수집·소스 쓰기는 operator + 감사(`trends.collect`·`trends.source.*`·`trends.settings.update`). 서비스는 `backend/app/services/trends/`:
  - `trend_service.py`(`TrendService`): 증분 수집(소스 `last_success_at` 이후), URL 전역 중복 제거, 항목 요약 재시도 ≤3(실패는 `summary_ko=None` + `summary_status=failed`·`summary_error`), 다이제스트 `partial`(일부 소스·요약 실패), 오래 멈춘 `collecting`/`summarizing` 복구.
  - `collect_lock.py`: 다이제스트 날짜 단위 Redis 락 — 수동·beat 공통, 진행 중이면 409 "이미 수집 중입니다".
  - `url_guard.py`: SSRF 가드 — http(s)만, 공인 IP 만, redirect 최종 주소 재검사, AppSetting `allowed_hosts`(호스트·`*.도메인`·IP·CIDR) 예외. GitHub slug 정규식 검증.
  - `trend_settings.py`: AppSetting `trends.settings`(`github_api_url`·`allowed_hosts`·`github_token_encrypted` — 응답에 싣지 않고 백업 `SENSITIVE_JSON_KEYS` 로 마스킹). 비면 env `TRENDS_GITHUB_API_URL`/`TRENDS_GITHUB_TOKEN` 폴백.
  - 수집기(`rss_collector`·`github_collector`)는 실패를 사유가 담긴 예외로 올린다(빈 결과와 구분).
  모델은 `backend/app/models/trend.py`(`TrendSource` — `item_type`·`last_success_at`·`last_status`/`last_message`/`last_item_count`, `TrendDigest`, `TrendItem` — `summary_status`·`summary_error`·`summary_attempts`, URL 전역 unique `uq_trend_items_url`). 테스트 `test_trends_round15.py`.
- **핵심 기능**:
  - 수동 "지금 수집"(SSE 실시간 로그 + 중지, lookback 7~365일은 백필용) — 다이제스트는 "그날 새로 발견된 항목"
  - 다이제스트 상태 실시간 표시(대기/수집중/요약중/완료/일부 실패/실패) 및 실패 사유 노출
  - 카테고리/타입 교차 필터로 아이템 탐색, 항목별 한국어 AI 요약 펼쳐보기
  - 소스 CRUD + 활성/비활성 토글, 소스별 마지막 수집 결과(성공/빈 결과/실패 + 사유) 상태 배지
- **15차 감사(2026-10-22, D-198~D-201·D-203·D-210·D-215·D-216)**: 역할 판정·SSRF 가드를 넣었다. 수집·요약 실패를 "없음"과 구분한다. 수집은 SSE 와 중복 방지 락으로 돈다. URL 전역 중복 제거(**마이그레이션이 기존 URL 중복 행을 1회 삭제** — 가장 먼저 수집된 행 유지)와 증분 수집을 넣었다. GitHub API 주소·허용 호스트·토큰은 화면에서 설정한다(UI-First). 동적 카테고리, 스위치 접근성도 고쳤다.
- **요청사항 (수정 요청)**:
  - _(여기에 개선/수정 요청을 직접 적어주세요)_
