# DECISIONS.md — 결정 대장

PEP 의 UX/UI·제품 결정(D-번호)이 **지금 유효한지**를 한 곳에서 보는 표다. 결정 내용과 근거의 본문은 원천 문서(대부분
`docs/design/audits/` 의 감사 라운드 파일 — 2026-12-18 `DESIGN.md` 에서 분리)에 있고, 이 표는 **현행 여부와 대체 관계의 원천**이다.

## 쓰는 법

- 문서끼리 결정이 다르면 이 표의 「유효」 행을 따른다. 다른 문서에는 결정 문장을 복사하지 말고 `D-xxx` 로 참조한다.
- 새 결정은 다음 번호로 감사 라운드 파일(`docs/design/audits/R4-NN.md`, 열린 항목이면 `DESIGN.md` §2 에도)과 이 표에 **같은 PR 에서** 함께 등록한다(번호 재사용·행 삭제 금지).
- 결정이 뒤집히면 옛 행을 지우지 않고 상태를 `대체됨→D-xxx` 로 바꾸고, 원천 문서의 옛 서술에도 `→ D-xxx 로 대체` 를 붙인다.

## 상태 기준

| 상태 | 뜻 |
|---|---|
| 유효 | 백로그가 「완료」이고, 이후 이를 뒤집은 결정을 문서·코드에서 찾지 못했다(2026-12-18 grep 기준). |
| 유효 (일부 →D-xxx) | 결정의 일부만 뒤의 결정으로 바뀌었다. 괄호 안이 바뀐 부분이다. |
| 대체됨→D-xxx | 뒤의 결정이 이 결정을 대신한다. 원천 문서의 서술은 이력으로만 읽는다. |
| 폐기 | 대신하는 결정 없이 철회됐다(현재 해당 행 없음). |
| 확인 필요 | 문서·코드만으로 현행 여부를 판단할 수 없다 — 추측하지 않고 사람이 정한다. |
| 결정 · 전환 전 | 정했지만 기존 코드는 아직 옛 규칙이다 — **새 화면·목업은 이 결정을 따른다**, 기존 화면은 전환 PR 에서 바꾼다. |

- 한 줄 요약: 원천 행의 「문제」 칸 첫 구절이다 — 무엇을 정했는지는 원천 행의 「비고」(조치)를 본다.
- 결정일: 행 문구의 날짜 → 백로그 상태 칸의 날짜 → 그 행이 속한 R-4 라운드 머리 날짜 순으로 잡았다. §2 초기 표(D-001~D-010)는 `DESIGN.md` §1 의 1회차 감사일(2026-07-19). `(비고)` 는 비고 칸에서 찾은 날짜다.
- 「유효」는 결정 하나하나를 코드와 대조한 결과가 아니다. 대조한 것은 아래 「검증한 대체 관계」 뿐이다.

## 검증한 대체 관계

| 대체한 결정 | 대체된 결정 | 근거 |
|---|---|---|
| D-277 장식·토큰 규칙 걷어냄 (2026-12-20, 사용자 결정) | D-005 · D-097 · D-120 · D-132 · D-265, D-121·D-149 의 일부 | `frontend/.eslintrc.cjs`(STATUS/DECO_PALETTE·FX·HEX·BW 규칙 삭제) · `DESIGN_SYSTEM.md` §2.4·§7·§9·§12.12-4·7 |
| D-266 설명 hover·상태 점 없음·굵은 라벨·둥근 기본 (2026-12-19) | D-258 의 「각진 기본값」(설정 선택은 유효) · `DESIGN_SYSTEM.md` §12.12.1 ⓘ 배치 · §12.12.3 행 상태 원(2026-12-15) · §12.12 #8 머리글 굵기 | `DESIGN.md` §2 D-266 행 · `docs/design/audits/R4-16.md` · TCPDUMP 목업 캔버스 검토(2026-12-19) · `common/InfoHint.tsx` · `stores/cornerStore.ts` · CHANGELOG Unreleased |
| D-261 실행 로그 패널 제거, 오류는 토스트 (2026-12-14) | D-089 · D-108 · D-128 · D-135 · D-136 (실행 버튼에 실시간 로그 + 「로그 보기」) | `CLAUDE.md` 상단 · `DESIGN_SYSTEM.md` §12.9.1 · `frontend/src/hooks/useRunLog.ts` 머리 주석 · CHANGELOG 1.145.0 |
| D-261 (일부) | D-164 · D-175 · D-200 · D-231 · D-242 · D-245 의 로그 표시 부분 | 같은 근거. 콘솔 배치·SSE·중지·권한 게이팅 부분은 유효 |
| D-384 인스펙터 로그는 화면 안 가운데 칸·기본 켜짐 (2027-01-02, 사용자 결정) | D-371 의 떠 있는 터미널 창 · D-375 의 「기본 꺼짐」·우측 하단 창(인스펙터 실행 탭만) | `frontend/src/components/k8s-inspector/RunSteps.tsx` · `DESIGN_SYSTEM.md` §12.9.1 |
| D-375 상세 로그는 옵션 (2026-12-30, 사용자 결정) | D-261 의 「실행 로그 화면을 붙이지 않는다」 · D-371 의 우측 상단 자동 표시·3초 접기 | `CLAUDE.md` 상단 · `DESIGN_SYSTEM.md` §12.9.1 |
| D-260 Pretendard 번들 (2026-12-17) | D-131 시스템 폰트 스택(대체 글꼴로 남음) | `frontend/src/main.tsx` · `index.css` body · `DESIGN_SYSTEM.md` §3 |
| D-377 라이트 상단바 남색 (2026-12-30, 사용자 결정) | D-309·D-350 의 라이트 상단바 회색 | `frontend/src/index.css` `.topbar-page` |
| D-376 테마 3종 · 라이트 마젠타 (2026-12-30, 사용자 결정) | D-269 의 「테마 2종」 · D-322 의 라이트 액션 보라·링크 색 | `frontend/src/stores/themeStore.ts` `THEME_CLASSES` · `frontend/src/index.css` |
| D-269 테마 2종 (2026-12-19) | D-072 테마 갤러리 · P2 강조색 6종 · 그림 테마 | `frontend/src/stores/themeStore.ts` `THEMES` · `DESIGN_SYSTEM.md` §12.1 |
| D-342 배치잡·스프린트·오늘 할 일 삭제 (2026-12-28) | D-083 · D-146 (배치잡·스크립트 참조 잡), D-163 ① (오늘 할일) | `backend/app/main.py` `_run_migrations` 의 `batch_jobs`·`batch_job_runs`·`sprints` DROP · `work_items.sprint_id` DROP |
| D-286 파드 병목 진단 삭제 (2026-12-21) | D-093 (병목 진단 권한 UX) | `backend/app/main.py` `_run_migrations` 의 `bottleneck_runs` DROP |
| D-280 주요 명령어 삭제 (2026-12-20) | D-148 (명령어 모음 필터·검색) | `backend/app/main.py` `_run_migrations` 의 `command_entries` DROP |
| D-275 마인드맵 삭제 (2026-12-19) | D-197 · D-202 · D-207 · D-213 (마인드맵·캔버스 화면 보강) | `backend/app/main.py` `_run_migrations` 의 `mindmaps`·`mindmap_nodes` DROP |
| D-274 사용 현황 삭제 (2026-12-19) | D-270 (화면 방문 기록) | `backend/app/main.py` `_run_migrations` 의 `screen_visits` DROP |
| D-271 온톨로지·기술 동향 삭제 (2026-12-19) | D-192 · D-193 · D-208 · D-212 (온톨로지 화면 보강) | `backend/app/main.py` `_run_migrations` 의 retired 테이블 DROP · CHANGELOG [Unreleased] |
| D-262 기본 테마 `manager` (2026-12-11) | D-001 · D-134 의 「기본 테마」 서술 | `frontend/src/stores/themeStore.ts` `DEFAULT_THEME` · CHANGELOG 1.136.0 |
| D-313 K8S 점검 = 인스펙터 (2026-12-22) | D-305 의 「점검도 지역 → 클러스터 순서로 들어간다」(점검 쪽만) | `docs/screens/inspect.md` |
| D-319 인스펙터 정기 실행 (2026-12-22) | D-313 의 「자동 점검 엔진(check-matrix)은 남긴다」 · D-062~D-066 · D-084 (점검 매트릭스 화면) | `docs/screens/manager-clusters-inspector.md` |
| D-312 박스 입체감 (2026-12-22, 사용자 결정) | D-262 의 테마 모양 중 모서리 3px·그림자 없음 · D-309 의 「다크는 그림자 없음」 | `frontend/src/index.css` `html.manager` · `DESIGN_SYSTEM.md` §12.17 |
| D-329 고스트 그레이 바탕 (2026-12-25, 사용자 결정) | D-309 의 라이트 바탕 색(무채색 `0 0% 97%`) | `frontend/src/index.css` `html.manager` · `DESIGN_SYSTEM.md` §12.1 |
| D-350 연한 바탕 (2026-12-29, 사용자 결정) | D-329 의 바탕 색 `#F1F1F6`·상단바 색 | `frontend/src/index.css` `html.manager` |
| D-330 버튼 테두리 = 입력칸 테두리 (2026-12-25, 사용자 결정) | D-322 의 기본 버튼 테두리 `#8f9094` | `frontend/src/index.css` `--button-border` · `DESIGN_SYSTEM.md` §12.18 |
| D-331 표 머리글은 값과 같은 정렬 (2026-12-27, 사용자 결정) | D-309·D-311 의 항목명 가운데 정렬 | `frontend/src/index.css` `.sheet-head` · `DESIGN_SYSTEM.md` §12.12.4 |
| D-338 허브 왼쪽 끝선 84px (2026-12-28, 사용자 결정) | D-123 의 허브 좌우 여백 `px-6` | `frontend/src/components/common/PageShell.tsx` |
| D-339 굵기 400·600 두 단계 (2026-12-28, 사용자 결정) | D-309 의 시트 항목명 굵기 700 · D-254 의 `font-medium`(500) | `frontend/tailwind.config.js` · `frontend/src/index.css` |
| D-353 실행 탭 기본 선택 = 현재 DAY 그룹 (2026-12-28, 사용자 결정) | D-314 의 「실행 탭은 내가 만든 그룹만 고른다」 | `frontend/src/components/k8s-inspector/RunTab.tsx` · `docs/screens/manager-clusters-inspector.md` |
| D-366 권장 설정 점검·업그레이드 영향을 옮겨 되살림 (2026-12-29, 사용자 결정) | D-354 의 「두 탭을 없애고 규칙·설정·`best_practices` 를 삭제한다」 | `frontend/src/pages/K8sAuditPage.tsx` · `frontend/src/components/cluster-build/UpgradeTab.tsx` |
| D-305 K8S 운영·점검 분리 (2026-12-22) | D-240 의 「클러스터 화면 하나에 모든 탭」 · D-259 의 홈 카드 5장 | `docs/screens/inspect.md` |
| D-243 허브 레일 제거·k9s/노드 SSH 흡수 (2026-11-23) | D-240 의 「임베드 안 함」 | `DESIGN.md` D-243 행 |

- **로그를 보는 곳(D-375)**: K8S 인스펙터 실행 탭의 단계별 로그(D-384, 기본 켜짐), 저장된 실행 이력 보기 — 인스펙터 실행 이력(`RunHistory`), 적용 이력, K8S 효율화 실행 기록
  (`EfficiencyRunLog` — 저장된 run 을 읽어 단계·결과·롤백을 보인다), 플레이북 실행 기록. 노드·클러스터로 나간 명령은
  `services/command_trace.py` 가 계속 기록한다.

## 결정 표

| D-번호 | 한 줄 요약 | 상태 | 결정일 | 원천 문서 위치 |
|---|---|---|---|---|
| D-001 | CLAUDE.md UI 섹션은 "macOS 라이트 기본"으로, DESIGN_SYSTEM.md 는 "다크 기본(Ops Slate… | 대체됨→D-262 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-002 | `MacCard` 기본 'flat' variant 가 `rounded-md` 렌더 (`MacCard.tsx:66`) | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-003 | 고정 팔레트(`text/bg-white·black·gray-*`) 338건/106파일 | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-004 | 약 20개 페이지가 MacCard 없이 수제 카드 div(`bg-card border rounded-*`) 사용 | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-005 | 차트·다이어그램 raw hex 130건/22파일 (MindMapPage 33 · OntologyPage 15 · Ka… | 대체됨→D-277 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-006 | `button.tsx:22` `sm` variant 가 `rounded-lg` (base 는 `rounded-xl`) | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-007 | 아이콘 전용 버튼이 `title` 위주(718/1084) | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-009 | D-004 잔여 — MacCard 미사용 페이지 2차 트랜치: NodeLabels·KernelParams·McClient·Tr… | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-010 | D-007 잔여 — pages/ 하위 아이콘 전용 버튼 aria-label 미병행 | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-008 | 시각화 외 파일의 색·배경 인라인 하드코딩 혼재 (예: MacCard.tsx:48 style={{ background:'… | 유효 | 2026-07-19 | `docs/design/audits/BASELINE.md` (§2 초기 표) |
| D-011 | 상태색 고정 팔레트(`-400/-500`)가 4화면 전부에 재발 | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-012 | API 실패를 빈 상태로 위장 | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-013 | 인라인 편집/클릭 요소 키보드 접근 불가 | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-014 | OpsCheckConsole SSH(`batch_job`)·Ansible(`playbook`) 실행이 확인 없이 즉시 트리거(… | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-015 | 색 단독 상태 전달 | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-016 | MacCard·ClusterSidebar 표준 이탈 | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-017 | 로딩 비일관 — HomePage `useWorkItems` `isLoading` 미반영해 3필 "0"으로 튐(73), Plat… | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-018 | ~~OpsCheckConsole 상세 모달이 raw `fixed inset-0`(341) | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-019 | 기타: HomePage work 모드 xl 미만 스크롤 중첩(171), OpsCheckConsole 테이블 overflow-… | 유효 | 2026-07-20 | `docs/design/audits/R4-01.md` (R-4 1차) |
| D-020 | 상태색 고정 팔레트가 4화면 전부 재발 | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-021 | API 실패를 정상 빈/점검 상태로 위장 | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-022 | K8sManage 위험 동작이 브라우저 native | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-023 | 클릭 요소 키보드 미접근 | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-024 | 색 단독 상태 — K8sManage 노드 Ready 점(988)·컨테이너 색칸(1103)이 색만(상태 텍스트는 title 툴팁뿐) | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-025 | 다열 테이블 overflow-x 부재(K8sManage Pods/Nodes/Resource grid), K8sAllocatio… | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-026 | 자체 모달 raw `fixed inset-0`+`bg-black/40`+`rounded-2xl` (25파일/67곳) | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-027 | 로딩이 "불러오는 중…" 텍스트뿐 | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-028 | LAKE 인라인 style 그리드(136/158)·`hover:shadow-md`(22)·버튼 `rounded-lg`(222/… | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-029 | 전역 뒤로가기 버튼 부재 | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-030 | 사용자 제보 3건 — ① Settings "LAKE 타입" 탭명이 "LAKE" 라는 비일반적 용어 사용 ② "관리 서비스"(구… | 유효 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-031 | D-030 후속 사용자 제보 | 확인 필요 — 같은 번호 2건 발급 | 2026-07-20 | `docs/design/audits/R4-02.md` (R-4 2차) |
| D-031 | 입력값을 지워서 저장할 수 없음 | 확인 필요 — 같은 번호 2건 발급 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-032 | 로딩 상태 미처리로 입력 유실 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-033 | 저장 실패 사유 은폐 + 입력 검증 부재 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-034 | 고정 팔레트 8곳 — N/W CIDR 탭 3개 섹션(border-sky-500/20 bg-sky-500/5 text-sky-… | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-035 | MacCard 미사용 + 라운딩/버튼 컨벤션 이탈 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-036 | 탭 ARIA 전무 + 에러 미고지 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-037 | 미저장 변경 이탈 경고 없음 + 저장 성공 피드백 없음 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-038 | 활성 탭이 URL 에 없음 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-039 | `hydrated` 가 클러스터 변경에 반응하지 않음 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-040 | SCREENS.md 가 존재하지 않는 기능을 기술 | 유효 | 2026-07-25 | `docs/design/audits/R4-03.md` (R-4 3차) |
| D-041 | 인라인 편집으로 값을 지울 수 없음 (D-031 과 동일 클래스가 목록 화면에 잔존) | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-042 | 셀 저장 실패가 조용히 사라짐 + 낡은 draft 덮어쓰기 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-043 | 로딩·조회실패를 "클러스터 없음" 으로 위장 (D-032·D-021 동일 클래스) | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-044 | 검색/필터 상태에서 드래그하면 숨겨진 클러스터의 순서가 오염됨 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-045 | 정렬 모드와 드래그가 어긋남 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-046 | 이름 표준화 모달이 30초마다 입력을 초기화 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-047 | 동시 auto-update 레이스 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-048 | 되돌릴 수 없는 동작이 표준 게이트를 안 거침 (D-022·D-014 미적용) | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-049 | 고정 팔레트 115곳 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-050 | MacCard 미사용 (D-004 금지 규칙) | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-051 | 표·헤더가 좁은 폭과 리사이즈를 견디지 못함 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-052 | 편집·정렬 진입점이 마우스 전용 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-053 | ① 검색/필터/정렬/그룹/뷰모드가 URL 미저장 | 유효 | 2026-07-29 | `docs/design/audits/R4-04.md` (R-4 4차) |
| D-054 | 홈 모드(work/platform)가 사이드바 네비게이션 전체를 게이팅 | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-055 | 모드 전환 수단이 로고 버튼의 숨은 토글 하나뿐 + 위치 의존 이중 동작 | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-056 | 로그인마다 `setMode('work')` 강제 리셋 (`authStore.ts:66-68`) | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-057 | 지식 도메인 라우트 8개가 사이드바 고아 | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-058 | '클러스터' 그룹 flyout 이 20개 항목 단일 플랫 리스트 (`navConfig.ts:80`) | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-059 | 레일 버튼 동작 비일관 + 서비스 도메인 모드 분산 | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-060 | 랜딩(work 모드) 위 폴드에 플랫폼 상태가 KPI 필 1개뿐 | 유효 | 2026-07-29 | `docs/design/audits/R4-05.md` (R-4 5차) |
| D-061 | 점검 매트릭스가 홈의 탭 하나에 숨어 있고 기본 탭이 "업무 현황" | 유효 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-062 | "자동 점검 (Deep Check)/(Addon)/수동 입력"이라는 구현 세부가 그대로 사용자 언어 | 대체됨→D-319 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-063 | 매트릭스에 클러스터명·항목명 클릭 이동이 없다 | 대체됨→D-319 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-064 | 저장 전 테스트(미리 실행) 수단이 매트릭스에 없다 | 대체됨→D-319 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-065 | cron(운영 적용)이 셀 상세·클러스터 배지·정의 화면 세 곳에 분산되고, 임계값 편집 시 클러스터 전용 정의를 자동 생성하… | 대체됨→D-319 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-066 | 배치잡(SSH bash/python)·플레이북(Ansible)이 매트릭스·운영 점검 콘솔 어디에도 실제 항목으로 없다 | 대체됨→D-319 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) · `docs/screens/checks.md` |
| D-067 | `Cluster.status` writer 가 2곳(DailyChecker·HealthChecker)이라 서로 덮어쓰고, 심층… | 유효 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-068 | 애드온 등록 템플릿(frontend/src/config/addons.config.ts)의 type 값이 core/ne… | 유효 | 2026-09-08 | `docs/design/audits/R4-06.md` (R-4 6차) |
| D-069 | 구 제품명 "DEVOPS MANAGEMENT" 가 첫 두 화면에 남아 있다 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-070 | 매 로드마다 다크→라이트 테마 플래시(FOUC) | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-071 | 주 네비게이션 flyout·툴팁이 10개 테마를 전부 무시하는 고정 라이트 팔레트 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-072 | 테마 11종을 레일 버튼 1개의 순환 클릭으로만 고른다 (`THEME_CYCLE`, `Sidebar.tsx:519`) | 대체됨→D-269 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-073 | 전역 검색/커맨드 팔레트 부재 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-074 | 라벨 언어 혼용 + i18n 레이어 부재 | 유효 (2026-12-18 완료 판정) | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-075 | `document.title` 이 전 라우트에서 동일 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-076 | 최소 폭·태블릿 대응 없음 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-077 | 레일 하단 개인 존 과밀 + 개발 내부 산출물 상시 노출 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-078 | KPI 필 6개가 시각은 같은데 동작이 3종 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-079 | 세션 만료가 무언 로그아웃 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-080 | flyout 이 키보드로 진입 불가 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-081 | 레거시 `Header.tsx` 잔존 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-082 | viewer 에게도 실행·추가·설정 버튼이 동일하게 보인다 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-083 | 배치잡 "즉시 실행"이 `enabled=false` 여도 그대로 실행됐다 | 대체됨→D-342 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-084 | 점검 매트릭스가 항목 수만큼 그대로 세로로 늘어나 admin 이 "지금 어느 영역이 문제인가"를 스크롤 없이 파악할 수 없었다 | 대체됨→D-319 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-085 | 셀 상세 "실행 방식" 탭의 실행 단계 타임라인이 실행 중엔 항상 회색(대기)으로만 보였다 | 유효 | 2026-09-10 | `docs/design/audits/R4-07.md` (R-4 7차) |
| D-086 | 노드 동시 수정 시 인프라 토폴로지 화면이 백지가 된다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-087 | 인프라 토폴로지 변경 동작에 역할 게이팅이 없다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-088 | 인프라 토폴로지 동작 결과가 버려지거나 오인된다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-089 | "실행" 버튼 4종에 상세·실시간 로그와 "로그 보기" 옵션이 없다(CLAUDE.md riverjin839 요청 위반) | 대체됨→D-261 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) · `DESIGN_SYSTEM.md` §12.9.1(제거 전 설명) |
| D-090 | 서비스 토폴로지가 viewer·타 테넌트의 링크/외부 노드 변경을 막지 못한다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-091 | 서비스 토폴로지: 삭제 확인이 없고, 드래그가 클릭으로 처리된다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-092 | 그래프/카드 조작이 키보드·스크린리더로 불가능하다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-093 | Pod 병목 진단 실행·삭제에 권한 UX 가 없고 삭제 실패가 무반응이다 | 대체됨→D-286 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-094 | 화면 상태가 클러스터/조건 변경·재조회에 맞게 리셋·갱신되지 않는다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-095 | 입력·토글의 접근성 이름/상태가 빠져 있다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-096 | 상태를 색으로만 전달하고 모션 설정을 무시한다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-097 | 고정 팔레트·raw hex·인라인 style 이 남아 있다 | 대체됨→D-277 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-098 | 라운딩이 컨벤션과 어긋나고 raw `<pre>`·복사 피드백 없음 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-099 | 핵심 콘텐츠가 부가 UI 에 밀리고 상태 표시가 부정확하다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-100 | 인프라 노드 편집에서 값을 지울 수 없고, 추가 시 중복 hostname 을 만든다 | 유효 | 2026-09-29 | `docs/design/audits/R4-08.md` (R-4 8차) |
| D-101 | K8s 이벤트의 클러스터 필터가 항상 빈 목록이고, 테넌트 격리가 사실상 없다 | 유효 | 2026-10-08 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-102 | K8s 이벤트 삭제에 역할·범위 검사가 없고, 화면은 확인 없이 즉시 삭제한다 | 유효 | 2026-10-08 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-103 | 알람 단건·일괄 조작에 테넌트 범위 검사가 없고, "일괄 확인"은 화면 필터와 다르게 동작한다 | 유효 | 2026-10-08 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-104 | 목록 조회 실패가 "없음"으로 보인다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-105 | 알람 화면이 `useCanOperate` 대신 `hasRole` 로 버튼을 숨기거나 사유 없이 막고, "AI 분석 실행"은 권… | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-106 | 알림 규칙의 담당자를 2명 이상 입력할 수 없고, 라벨 조건은 키보드 입력이 불가하다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-107 | 세 화면의 펼침·편집·필터가 키보드·스크린리더로 조작되지 않는다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-108 | 실행 버튼 4종에 상세·실시간 로그와 "로그 보기"가 없다(CLAUDE.md riverjin839 요청 위반) | 대체됨→D-261 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-109 | AI 장애 분석이 실패하거나 30초를 넘기면 아무 표시 없이 초기 안내로 돌아간다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-110 | 대상(클러스터/NS/Pod)을 바꿔도 이전 로그가 남아 새 Pod 이름으로 분석된다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-111 | 목록이 200건에서 잘리고, 요약 수치가 목록과 다른 기준이다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-112 | AI 장애 분석의 "이슈 있는 항목만"·LIVE 가 의도대로 동작하지 않는다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-113 | AI 장애 분석이 `ClusterSidebar` 대신 페이지 `<select>` 를 쓰고 딥링크가 안 된다 | 유효 | 2026-10-15 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-114 | AI 장애 분석 LLM 호출이 테넌트 LLM 라우팅·감사·제한 밖에 있다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-115 | AI 장애 분석 결과·입력 파싱이 실제와 어긋난다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-116 | 세 화면의 토큰·카드·라운딩·로그 표시가 표준과 다르다 | 유효 | 2026-10-16 | `docs/design/audits/R4-09.md` (R-4 9차) |
| D-117 | 페이지 헤더 공용 컴포넌트가 없다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-118 | KPI 타일 행이 14페이지에 로컬 구현 10종 이상으로 복붙 | 유효 (일부 →D-336: 목록·간트 위 요약은 한 줄) | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-119 | "정상"이 "위험"만큼 채색된다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-120 | 장식 고정 팔레트 329건(7계열)이 lint 사각지대 | 대체됨→D-277 | 2026-10-15 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-121 | 카드 라운딩이 규칙과 역전 | 유효 (일부 →D-277: 그림자·blur·hover-lift·그라디언트·transition-all 제한) | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-122 | 카드가 단일 요소와 카드를 감싼다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-123 | 콘솔과 문서의 밀도가 루트 패딩 한 겹에서만 갈린다 | 유효 (일부 →D-338: 허브 좌우 여백 · →D-367: 문서 관리 화면 폭 제한) | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-124 | 공용 `EmptyState` 를 10/72 페이지만 쓴다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-125 | uppercase 아이브로우 177회/74파일 + 전부 대문자 제목 + StatusBadge 2종 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-126 | 이모지 162줄이 상태·아이콘을 대체(DESIGN_SYSTEM §9 금지) | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-127 | 언어·용어·기호 혼재 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-128 | 실행 버튼 12개에 상세·실시간 로그와 "로그 보기"가 없다(CLAUDE.md riverjin839 요청 위반, D-108 범… | 대체됨→D-261 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-129 | 깨진 CTA 와 낡은 안내 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-130 | Settings 가 템플릿처럼 보인다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-131 | Inter 를 로드하지만 본문에 쓰지 않는다 | 대체됨→D-260 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) · `DESIGN_SYSTEM.md` §3(이전 기록) |
| D-132 | 대비 토큰 우회와 상태 스타일 복붙(D-116 의 AlertInbox 외 나머지) | 대체됨→D-277 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-133 | nav 분류 기준이 섞였다 | 유효 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-134 | 디자인 문서가 코드와 다르다 | 유효 (일부 →D-262: 그 안의 「기본 = `light`」 서술) | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-135 | D-128 12개 밖 실행 버튼에도 실시간 로그가 없다 | 대체됨→D-261 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-136 | 연동 작업(Jira·Confluence·ServiceNow) 실행 로그 미적용 | 대체됨→D-261 | 2026-10-13 | `docs/design/audits/R4-10.md` (R-4 10차) |
| D-137 | 조회 실패를 빈 상태로 위장 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-138 | `/scripts` 는 목록 조회부터 operator 전용인데, viewer 에게 "빈 라이브러리 + 새 스크립트" 로 보인다 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-139 | `/k8s-rbac` 의 클러스터 조회 실패가 "없다" 로 보인다 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-140 | `/members` 가 로딩·실패를 "내 담당 업무가 없습니다" 로 보이고, 업무 행은 키보드로 열 수 없다 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-141 | 확인 없이 실서버에 실행되는 버튼 4종 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-142 | 삭제 확인이 브라우저 native `confirm()`(영어 포함) | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-143 | 쓰기 실패가 무음 — 저장했다고 믿게 된다 — 플레이북 생성·수정·삭제·대시보드 토글 hook 에 `onError` 가 없고(… | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-144 | 지운 값이 저장되지 않는다 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-145 | 서버는 operator 를 요구하는데 화면은 누구에게나 쓰기·실행 버튼을 활성으로 준다(§12.9 미적용) | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-146 | 스크립트 저장·롤백이 운영 배치잡에 즉시 반영되는데 화면이 알리지 않는다 | 대체됨→D-342 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-147 | Isilon 서버를 화면에서 지울 수도, 저장 자격증명을 해제할 수도 없다 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-148 | 명령어 모음의 카테고리 필터가 스스로 좁아지고, 검색이 키 입력마다 표를 비운다 | 대체됨→D-280 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-149 | §12.12 조합 규칙·토큰 잔여(작고 확실) | 유효 (일부 →D-277: 토큰·팔레트 부분) | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-150 | D-127 용어 sweep 잔여 | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-151 | 소형 접근성 누락 — 스크립트 상세 탭(`ScriptDetailPanel:235-245`)에 `role=tablist/tab`… | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-152 | axe 대비 잔여(R-3 기준선 후) | 유효 | 2026-10-20 | `docs/design/audits/R4-11.md` (R-4 11차) |
| D-153 | 업무·지식 화면이 조회 실패를 빈 상태로 보여준다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-154 | K8s 4화면: 클러스터 목록 실패가 "클러스터 없음", 노드 조회 실패에 재시도·권한 구분 없음 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-155 | 노드 라벨 변경 API 에 권한·감사가 없다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-156 | 시스템 담당자에서 아무 행이나 저장하면 사번 없는 계정의 로그인이 해제된다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-157 | 주간보고: 날짜를 바꾸고 게시하면 화면과 다른 주가 게시되고, 제목이 그대로라 지난 주 문서를 덮어쓴다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-158 | 상위 작업 가이드를 지우면 하위 페이지가 트리에서 사라진다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-159 | 쓰기 실패가 무음 — 저장된 줄 알게 된다 — 워크플로우 `WorkflowBoardPage:225-280` mutation 8… | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-160 | 서버는 operator 를 요구하는데 화면은 viewer 에게 쓰기·실행 버튼을 활성으로 준다(§12.9 미적용) | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-161 | native `confirm()` 5곳 + 확인 없는 권한 변경·덮어쓰기 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-162 | 지운 값이 저장되지 않는다 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-163 | 날짜·집계 결함 — ① 오늘 할일의 카드·리스트 뷰는 시작일 없는 미완료 업무를 어느 구역에도 넣지 않는다: TodoToda… | 유효 (① 오늘 할일 부분 →D-342) | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-164 | 실행 로그·콘솔 패턴 잔여 | 유효 (일부 →D-261: 노드 라벨 적용 실행 로그. `/versions` 빈 상태 CTA 수정은 유효) | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-165 | 키보드로 열 수 없는 목록·트리·행 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-166 | 소형 접근성 누락 — 선택 토글에 `aria-pressed` 없음: 노드 라벨 뷰(`NodeLabelsPage:121-142`… | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-167 | §12.12 조합 규칙·토큰 잔여(작고 확실) | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-168 | D-127·D-150 용어 sweep 잔여 | 유효 | 2026-10-20 | `docs/design/audits/R4-12.md` (R-4 12차) |
| D-169 | 실행형 콘솔의 테넌트 판정이 접속 대상 host 를 보지 않는다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-170 | 실행 감사가 비거나 실행 전에 "성공"으로 남고, 남는 명령에 비밀값이 그대로다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-171 | 위험 명령 판정이 빠지거나 반대로 안내된다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-172 | 7화면 모두 `useCanOperate` 미적용 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-173 | 조회 실패를 빈 상태·미설치로 보여준다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-174 | 스트림·대상 상태가 화면과 어긋난다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-175 | §12.6 콘솔 패턴 잔여 | 유효 (일부 →D-261: 실행 로그 영역) | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-176 | SSH 자격증명·비밀값이 브라우저 저장소와 화면에 남는다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-177 | PTY 세션이 확인 없이 끊기고, 1시간 상한이 예고 없이 온다 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-178 | 소형 접근성 누락 — 라벨 없는 비밀번호·개인키 입력(placeholder 만): EtcdCtlPage:352, K9sP… | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-179 | §12.12 조합 규칙·토큰 잔여(작고 확실) | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-180 | D-127·D-150·D-168 용어 sweep 잔여 | 유효 | 2026-10-20 | `docs/design/audits/R4-13.md` (R-4 13차) |
| D-181 | 관측 지표 화면의 Prometheus·Alertmanager 조회에 테넌트 판정이 없다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-182 | 파드 로그 스트림이 끊긴 뒤에도 서버 스레드·동시 스트림 슬롯을 붙잡는다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-183 | Prometheus·Alertmanager 미도달과 조회 실패가 "없음"으로 보인다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-184 | 클러스터 추이가 클러스터 전환·조회 실패·부분 실패를 "데이터 없음"으로 보여준다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-185 | 추이 질의의 노드 라벨이 환경변수 고정이라 맞지 않으면 화면에서 고칠 수 없다 + Prometheus 사용 토글이 화면마다 다르다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-186 | 관측 지표 카탈로그 편집에 막다른 길과 확인 없는 삭제가 있다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-187 | 파드 로그 스트림의 종료·오류·옵션 변경이 화면과 어긋난다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-188 | 클러스터·네임스페이스·파드·컨테이너 목록 조회 실패를 빈 상태로 보여준다 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-189 | 소형 접근성 누락 — 관측 표 4종 행 펼침이 <tr onClick> 뿐(MetricsTable:48-52, Rule… | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-190 | §12.12 조합 규칙·토큰·URL 상태 잔여(작고 확실) | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-191 | D-127·D-168·D-180 용어 sweep 잔여 | 유효 | 2026-10-21 | `docs/design/audits/R4-14.md` (R-4 14차) |
| D-192 | 온톨로지 엔티티·관계 생성과 영향 분석이 테넌트·역할 판정 밖 | 대체됨→D-271 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-193 | 온톨로지 노드 툴팁이 엔티티 `name`·`version` 을 이스케이프 없이 HTML 로 렌더 | 대체됨→D-271 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-194 | 아키텍처 문서 라우터 전체에 테넌트·역할 판정이 없다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-195 | 링크 편집이 서버는 admin 전용인데 화면은 모두에게 열려 있었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-196 | 링크 조회 실패·로딩 중에 저장하면 전체 링크가 지워지고, 동시 편집은 마지막 저장이 이긴다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-197 | 마인드맵 전역 단축키가 모달·버튼까지 가로챘다 | 대체됨→D-275 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-198 | 동향 소스 CRUD·"지금 수집"에 역할 판정이 없고, 사용자 URL 을 서버가 그대로 가져왔다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-199 | 수집 실패·LLM 요약 실패가 "없음"이나 정상 요약으로 보였다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-200 | "지금 수집"이 HTTP 요청 안에서 최대 10분 동기로 돌고, 로그는 마지막 한 줄뿐이었다 | 유효 (일부 →D-261: 로그 줄 표시) | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-201 | 날짜별 다이제스트가 매일 지난 90일치를 다시 담고 다시 요약했다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-202 | 마인드맵 쓰기 실패가 무음이고 지운 값을 저장할 수 없었다 | 대체됨→D-275 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-203 | 지식 5화면 조회 실패가 빈 상태로 보였다(`ErrorState` 0/5) | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-204 | 드래그 배치가 이탈·모듈 전환 직후 사라지거나 다른 모듈에 기록됐다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-205 | 아키텍처 수동 노드·연결·주석 삭제가 확인 없이 실행되고, 쓰던 주석이 노드 전환으로 사라졌다. "정리 동기화"도 확인이 없었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-206 | LLM 실패 사유가 "Ollama 오프라인"으로 뭉개지고, `pending` 이 영구히 남을 수 있었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-207 | 캔버스 3화면(마인드맵·온톨로지·아키텍처)에 키보드·스크린리더 대안이 없었다 | 대체됨→D-275 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-208 | 온톨로지 데이터를 넣을 경로가 화면에 없고, 가정 분석인 영향 분석이 `config_change`/`warning` 이벤트로… | 대체됨→D-271 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-209 | 다른 테넌트 클러스터 링크가 "삭제된 클러스터의 링크"로 보이고, 드래그 순서는 저장되지 않았다. 키보드 정렬이 불가했고, … | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-210 | GitHub API 주소·토큰이 env 전용이고, 카테고리 필터는 4종 고정, 사용자 RSS 종류는 "뉴스" 고정이었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-211 | API 로 순환·교차 `parent_id` 를 넣으면 그 맵을 여는 브라우저가 멈췄다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-212 | 온톨로지 분석 결과가 다른 클러스터에 붙고, 분석할 때마다 그래프가 재배치됐다 | 대체됨→D-271 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-213 | 마인드맵·아키텍처 휠 줌 중 페이지가 함께 스크롤됐다(passive wheel) | 대체됨→D-275 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-214 | 서비스 아키텍처의 클러스터·모듈·뷰가 URL 에 남지 않았다(§12.5·§12.13) | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-215 | §12.12 잔여 — 영어 UI(온톨로지 타입·"Blast Radius Score", 마인드맵 모양·색·테두리·크기, "(st… | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-216 | 폼·토글 a11y — 동향 소스 토글 bg-white 손잡이·role="switch" 없음·같은 이름, 항목 펼침 a… | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-217 | Jira 엑셀 저장이 테넌트 범위를 우회했다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-218 | 엑셀 저장이 PEP 편집분을 확인 없이 덮어쓰고, 빠진 열은 기존 값을 지웠다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-219 | 버전 그래프 툴팁이 클러스터 이름·파드 인자를 이스케이프 없이 HTML 로 렌더했다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-220 | 엑셀 부분 실패 보고가 실제와 달랐다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-221 | 엑셀 파싱·저장이 이벤트 루프를 막고, 업로드 크기 상한이 없었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-222 | 클라이언트가 보낸 `jira_url` 을 그대로 저장했다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-223 | "업무 관리에 저장"에 viewer 게이팅이 없고, 파일 입력이 Tab 으로 도달 불가, 오류 배너에 role="alert"… | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-224 | 버전 그래프 조회 실패가 "스냅샷 없음"으로 보였고, 수집 이력이 없으면 설명 없이 구 1개만 보였다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-225 | 3D 버전 그래프에 키보드·스크린리더 대안이 없었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-226 | 서버가 없는 노드를 가리키는 엣지를 보낼 수 있었고(`configures`), 플래그 6개 절삭이 표시되지 않았다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-227 | 아일랜드 목록 조회 실패가 "아일랜드 없음"으로 보이고, 마지막 아일랜드 기억까지 지웠다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-228 | 패널 변경이 빠르게 이어지면 앞 변경이 사라지고(lost update), 패널 제거는 되돌릴 수 없었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-229 | CIDR "클러스터에 적용"에 권한 표시·실패 사유·덮어쓰기 확인·캐시 갱신이 없었다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-230 | CIDR 겹침 검사가 노드 CIDR 만 보고, 해석 못 한 값·클러스터 목록 실패를 "겹침 없음"처럼 보였다. 적용 필드도 노… | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-231 | 버전 그래프 재수집에 중지·대상별 줄·viewer 게이팅이 없었다 | 유효 (일부 →D-261: 대상별 로그 줄) | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-232 | CIDR 분할 문구·범위 오류 문구·숫자 입력 보정·루프백 판정·비보안 컨텍스트 복사가 틀렸다 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-233 | 아일랜드 탭·레일 정렬 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-234 | Jira 엑셀 화면 잔여 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-235 | CIDR 화면 잔여 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-236 | 아일랜드 잔여 — 레일 툴팁 bg-zinc-700 text-white, 관리 행 bg-card rounded-xl, … | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-237 | 버전 그래프 용어 잔여 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-238 | D-190 잔여: `/alerts` `AlertNotifyRulesPanel` 의 표 밖 `text-[11px]` 3건(필드… | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-239 | `/cluster-overview` "클러스터 현황" 삭제 | 유효 | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-240 | K8s 클러스터 허브 `/k8s/:clusterId/:view` | 유효 (일부 →D-243: 「임베드 안 함」 번복, →D-305: 운영·점검으로 나눔) | 2026-10-22 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-241 | 메인 레일 활성 표시 선택(네비게이션 스타일) | 유효 | 2026-11-19 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-242 | K8s 허브 개요 「전체 점검」 + 점검 항목을 점검 탭으로 | 유효 (일부 →D-261: 진행 카드의 「로그 보기」 실시간 로그) | 2026-11-23 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-243 | K8s 허브 클러스터 레일 제거 + k9s·노드 SSH·노드 라벨 흡수 | 유효 | 2026-11-23 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-244 | 허브 클러스터 전환 시 터미널 세션 확인 복원 | 유효 | 2026-11-23 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-245 | 실행 로그 새 창 기본 크기 = 1사분면 | 유효 (일부 →D-261: `RunLogPanel` 새 창은 없어짐, 점검 매트릭스 수행 로그 창에만 적용) | 2026-11-23 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-246 | 허브 탭 이동 시 터미널 세션 확인 + `[` `]` 단축키 수정 | 유효 | 2026-11-23 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-247 | 서비스 구성 — 수집 단일화 · 수집 이력 · 노드 탭 적용(CM 방식) — "현재 값으로 V1 만들기" 를 따로 눌러야 기준… | 유효 | 2026-11-30 | `docs/design/audits/R4-15.md` (R-4 15차) |
| D-248 | UI/UX 스킬 코드가 옛 기준으로 판정 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-249 | 모달 머리 아이콘 타일 13곳 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-250 | 측면 강조선 `border-l-4`/`border-l-[3px]` 10곳 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-251 | 지표 카드 큰 숫자 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-252 | 애드온 추가 템플릿 이모지 + 영어 설명 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-253 | 장식용 AI 반짝이 `Sparkles` 7곳 + `Bot` `text-primary` | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-254 | `font-bold` 66줄 / 41파일, 모달 제목 `text-2xl font-bold tracking-tight` | 유효 (일부 →D-339: `font-medium` 도 400) | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-255 | hover 때만 보이는 행 버튼 11곳 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-256 | 둥글고 회색으로 채운 입력 상자 | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-257 | 버튼 라운딩 `rounded-xl` | 유효 | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-258 | 모서리 기본값을 각진(square) 패턴으로 | 유효 (일부 →D-266: 기본값이 둥근 모서리로) | 2026-12-04 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-259 | 첫 화면 DevOps 홈의 예외 | 유효 | 2026-12-17 | `docs/design/audits/R4-16.md` (R-4 16차) |
| D-260 | 본문 글꼴 Pretendard 번들 | 유효 | 2026-12-17 | `docs/design/audits/R4-16.md` (R-4 16차) · `DESIGN_SYSTEM.md` §3 |
| D-261 | 실행 로그 패널·「로그 보기」 제거, 오류는 토스트 | 대체됨→D-375 | 2026-12-14 | `docs/design/audits/R4-16.md` (§2 결정 등록) · `CLAUDE.md` 상단 · `DESIGN_SYSTEM.md` §12.9.1 |
| D-262 | 기본 바탕 테마 Manager 클래식 | 유효 (일부 →D-312: 모서리 3px·그림자 없음) | 2026-12-11 | `docs/design/audits/R4-16.md` (§2 결정 등록) · `frontend/CLAUDE.md` §UI Design System · `DESIGN_SYSTEM.md` §12.1 |
| D-263 | 화면·디자인 작업 진입점은 `pep-ui-design` 하나, 범용 디자인 스킬(`impeccable`·`ui-ux-pro-max`) 아카이브 | 유효 | 2026-12-18 | `docs/design/audits/R4-16.md` (§2 결정 등록) · `CLAUDE.md` 화면 작업 진입 순서 · `.claude/skills/README.md` |
| D-264 | 비표준 사내 통합로그인은 「사내 토큰 SSO」 화면 설정으로 붙인다(소스 포크·재빌드 없음) | 유효 | 2026-12-18 | `docs/design/audits/R4-16.md` (§2 결정 등록) · `docs/SCREENS.md` 로그인·SSO 로그인 콜백 절 · `backend/app/services/token_sso_service.py` 머리 주석 |
| D-265 | white·black 고정색 금지 lint(`BW_RE`, 예외는 스크림·유색 배경 위 `text-white`) | 대체됨→D-277 | 2026-12-18 | `docs/design/audits/R4-16.md` · `DESIGN.md` §1.2·§1.3 · `frontend/.eslintrc.cjs` |
| D-266 | 설명 hover 는 라벨 자체 · 상태 점 없음 · 굵은 라벨 · 둥근 모서리 기본 | 결정 · 전환 전 (1차 전환: ⓘ·모서리·머리글·`LevelIcon` 끝, 아이콘 전용 상태 원 남음) | 2026-12-19 | `DESIGN.md` §2 D-266 행 · `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §12.2 · §12.12.1 · §12.12.3 |
| D-267 | 게시판형·엑셀형 표의 머리글·칸 클래스를 공용 `components/ui/sheet.ts` 로 통일 | 유효 | 2026-12-18 | `docs/design/audits/LOG.md` (2026-12-18 공용 시트 규격) · `DESIGN_SYSTEM.md` §12.12.4 · `scripts/ui/check_sheets.py` |
| D-268 | 모션을 최소로 두지 않는다 — web-micro-interactions 패턴(마우스 조명·자석 제외, 타일은 네온 테두리) | 유효 | 2026-12-19 | `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §7 · `.claude/skills/pep-ui-design/SKILL.md` 원칙 4 |
| D-269 | 바탕 테마를 `manager`(라이트)·`dark` 2종으로 — 테마 갤러리·강조색 제거 | 유효 (일부 →D-376: 테마 2종) | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` · `DESIGN_SYSTEM.md` §12.1 |
| D-270 | 화면 방문을 기록해 Settings ▸ 사용 현황에서 화면별 방문·사용자 수를 본다 — v2 정리 범위는 이 데이터로 정한다 | 대체됨→D-274 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` · `docs/screens/settings.md` |
| D-271 | 온톨로지 그래프·기술 동향 화면을 지운다 — 코드·API·테이블(`ontology_*`·`trend_*`) DROP, LLM 위키는 남긴다 | 유효 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` §7 |
| D-272 | 토폴로지 화면 6개(인프라 토폴로지·서비스 토폴로지·서비스 아키텍처·서비스 모듈 관계도·패킷 흐름 분석·Cilium BPF 추적)를 지운다 — 노드 한 곳 tcpdump 는 K8S 허브 「TCPDUMP」 뷰로 옮기고, `infra_nodes` API·테이블은 다른 화면이 읽어 유지 | 유효 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` §7 · `docs/screens/manager-clusters-tcpdump.md` |
| D-273 | Cilium 데이터패스 화면과 Rust 노드 에이전트(`agents/pep-bpf-agent`)를 지운다 — 배포 매니페스트·CI·릴리스 이미지·`CILIUM_BPF_AGENT_TOKEN` 포함, 테이블 DROP | 유효 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` §7 |
| D-274 | 화면 사용 현황(방문 기록)을 지운다 — 남길 화면은 사용자가 화면 목록을 보고 직접 정한다, `screen_visits` DROP | 유효 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` §7 |
| D-275 | 마인드맵을 지운다 — 화면·API·`mindmaps`·`mindmap_nodes` 테이블 DROP, 문서 관리 색인·테넌트 공유 범위에서도 뺀다 | 유효 | 2026-12-19 | `docs/03-analysis/v2-reset-2026-12.md` §7 |
| D-276 | 피츠의 법칙을 전 화면 공통 규칙으로 — 최소 클릭 영역 24px(기본 32px), 자주 누르는 대상은 크게, 대상 옆에 가깝게, 가장자리·모서리 활용, 관련 버튼은 붙이고 위험한 버튼은 떼기 | 결정 · 전환 전 | 2026-12-20 | `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §12.16 |
| D-277 | 전 화면 공통 규칙 중 「장식 금지(그라디언트·hover-lift·큰 그림자·비모달 blur·`transition-all`)」와 「토큰만 쓰기(raw hex·고정 팔레트·흑백 고정색 금지)」를 문서와 ESLint 에서 걷는다 — 색·장식은 자유, 토큰은 기본값으로 남는다 | 유효 | 2026-12-20 | `docs/design/audits/R4-16.md` · `frontend/.eslintrc.cjs` |
| D-278 | 표준 작업 가이드 화면(`/work-guides` — 트리+본문)을 지운다 — 문서 작성·수정·삭제는 문서 관리 아래 `/documents/guide/new`·`/documents/guide/:id/edit` 로 옮기고 열람은 `/documents/guide/:id`, 옛 주소는 redirect. `work_guides` 테이블·API 는 그대로 | 유효 | 2026-12-20 | `docs/screens/documents-edit.md` · CHANGELOG |
| D-279 | DevOps Q&A(운영 노트보드 `/ops-notes`)를 지운다 — 화면·API·RAG·어시스턴트 도구·문서 색인에서 빼고 `ops_notes` 테이블과 그 공감(리액션) DROP | 유효 | 2026-12-20 | `backend/app/main.py` `_run_migrations` · CHANGELOG |
| D-280 | 주요 명령어(`/commands`)를 지운다 — 화면·API·문서 색인에서 빼고 `command_entries` 테이블 DROP | 유효 | 2026-12-20 | `backend/app/main.py` `_run_migrations` · CHANGELOG |
| D-281 | 모서리 이름은 값마다 하나 — `rounded-sm`·`md`·`2xl` 별칭을 `rounded`·`rounded-xl`·`rounded-lg` 로 접고 ESLint `RADIUS_RE` 로 막는다 | 유효 | 2026-12-20 | `docs/design/audits/R4-17.md` · `frontend/.eslintrc.cjs` |
| D-282 | 동작 버튼은 `ui/button`(`Button`·`buttonVariants`) 모양으로 — 수제 주·위험·아웃라인 버튼 1차 전환(137곳), ghost·아이콘·조건부 버튼은 2차 | 결정 · 전환 전 | 2026-12-20 | `docs/design/audits/R4-17.md` |
| D-283 | 모달 스크림은 `bg-black/50` 하나(공용 `ui/dialog` 값) | 유효 | 2026-12-20 | `docs/design/audits/R4-17.md` |
| D-284 | 입력 상자는 `fieldClass`, Recharts 축·툴팁·범례는 `lib/chartTokens` 공용 상수, 글자 크기 임의 px(`text-[12px]` 등) 대신 `text-xs`/`text-sm` | 유효 | 2026-12-20 | `docs/design/audits/R4-17.md` |
| D-285 | R-4 17차 잔여 — 표 머리글 `SHEET_TH` 통일·수제 세그먼트 토글 → `SegTabs`·표면 토큰 축소·불투명도 단계·빈/로딩 상태·제목 프리셋·375px(D-076 재결정) | 결정 · 일부 전환(D-300·D-301) | 2026-12-20 | `docs/design/audits/R4-17.md` |
| D-286 | 파드 병목 진단(`/pod-bottleneck`, 클러스터 허브 진단 ▸ 파드 병목)을 지운다 — 화면·실행 상세·API·프로브, `bottleneck_runs` 테이블 DROP | 유효 | 2026-12-21 | `backend/app/main.py` `_run_migrations` · CHANGELOG |
| D-287 | 문서(WorkGuide)에 유형(`doc_type` — SOP·작업 이력·장애 대응·운영 작업·설계·회의·기타)과 서비스(`service_key` — 서비스 카탈로그)를 두고, 문서 관리 첫 화면을 문서 트리(끌어 놓아 상위 변경) + 서비스 × 유형 매트릭스(칸 = 표 필터)로 그린다 | 대체(D-344 — 매트릭스 부분) | 2026-12-20 | `backend/app/services/guide_access.py` · `frontend/src/components/documents/DocTree.tsx`·`DocMatrix.tsx` |
| D-288 | 문서 공개 범위 — `visibility`(파트 공유·나만 보기)와 `show_author`(작성자 표시). 나만 보기는 소유자(`created_by`)·admin 만 목록·트리·색인·RAG·Confluence 에서 보고, 둘 다 소유자·admin 만 바꾼다 | 유효 | 2026-12-20 | `backend/app/services/guide_access.py` `filter_visible`·`shown_author` |
| D-289 | 편집기 삽입 블록 — draw.io(XML + SVG 그림, 편집은 자체 호스팅 draw.io embed), Mermaid(UML), HTML 임베드(sandbox iframe, `allow-same-origin` 없음), 이미지·블록 크기는 수치 입력과 끌기 둘 다. 열람 화면은 블록 원본을 정화 전에 빼 두고 strict 렌더·srcdoc 으로만 그린다. Confluence 게시는 그림 첨부·코드 매크로로 바꾼다 | 유효 | 2026-12-20 | `frontend/src/components/editor/embedBlocks.tsx`·`RichContent.tsx` · `services/confluence_storage.py` `_embeds_to_plain` |
| D-290 | 파트 템플릿을 DB(`doc_templates`)에 두고 operator 이상이 고친다 — 코드의 기본 템플릿은 읽기 전용, 「복사」로 가져와 고친다. 편집기 메뉴는 파트 템플릿을 먼저, 넣을 때마다 사용 횟수 +1 | 유효 | 2026-12-20 | `backend/app/routers/doc_hub.py` · `frontend/src/pages/DocTemplatesPage.tsx` |
| D-291 | 문서 제목·본문이 바뀌는 저장마다 직전 상태를 `work_guide_versions` 에 남기고(문서당 50개), 되돌리기도 지금 상태를 먼저 남긴다. 문서 댓글(`work_guide_comments`)은 쓴 사람·admin 만 지운다 | 유효 | 2026-12-20 | `backend/app/services/doc_hub.py` `snapshot_version` |
| D-292 | 작업·장애 기록의 원본은 업무 관리(work_items)다 — 문서 허브는 작업(task)·이슈(issue)를 서비스별로 보여 주고 한 건을 문서 한 장(본문·조치·댓글 경과)으로 정리한다. `work_guides.work_item_id` 로 같은 업무는 한 번만 문서가 된다 | 유효 | 2026-12-20 | `backend/app/routers/doc_hub.py` `work_to_guide` |
| D-293 | AI 정리는 제안으로만 — LLM 이 고른 문서(최대 12건, 볼 수 있는 것만)로 요약·SOP·FAQ·장애 회고 초안을 `doc_proposals` 에 남기고, 사람이 고쳐 승인해야 문서가 된다. LLM 장애는 실패 행으로 남는다(fail-safe) | 유효 | 2026-12-20 | `backend/app/services/doc_hub.py` `generate_proposal` |
| D-294 | 폐쇄망 문서 이동·알림 — 위계를 폴더로 담은 zip 내보내기·가져오기(.html·.md·.txt, `manifest.json` 으로 축 복원, 외부 패키지 없이), 사내 메신저(CUBE 등)는 기존 알림 채널(Webhook)을 골라 승인·장애 문서·「공유」를 보낸다. 설정은 AppSetting `doc_hub` | 유효 | 2026-12-20 | `backend/app/services/doc_hub.py` `export_zip`·`import_zip`·`notify` · `frontend/src/pages/DocHubSettingsPage.tsx` |
| D-295 | 시트 행 사이 3px 공백 — 행마다 옅은 바탕(`secondary/60`), 행 구분선 없음, 공용 시트 칸을 쓰는 표 전부에 `index.css` 가 한 번에 입힌다 | 유효 (일부 →D-309: 라이트 행 바탕은 흰색) | 2026-12-21 | `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §12.12.4 · `frontend/src/components/ui/sheet.ts` |
| D-296 | 기호 버튼은 그림자 1단계 3D — 밝은 윗면·그늘진 아랫면 + 얕은 그림자, hover 는 색만, 누르면 1px 눌림(`BTN_ICON`). K8S 화면의 수집·CSV·다시 읽기부터 | 유효 | 2026-12-22 | `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §12.4 · `frontend/src/index.css` `.btn-raised` |
| D-297 | 노드 메트릭은 정의를 PEP DB 에 두고(읽기 명령 + 꺼낼 값 + 계산식 + 기준) 화면에서 관리자가 만들고 고친다. 에이전트는 셸 없이 허용한 읽기(cat·grep·sysctl·stat -f·getent·nproc·내장 시각/TCP/자신)만 하고 원문을 보내며, 계산·판정은 서버가 한다 — 임의 명령 실행은 받지 않는다 | 유효 | 2026-12-22 | `backend/app/services/node_metrics/` · `agent-rs/src/metrics.rs` · `docs/screens/manager-clusters-node-metrics.md` |
| D-298 | NIC 튜닝 창은 원시 터미널이 아니라 명령 입력줄로만 실행한다 — 서버가 조회로 확인된 명령만 바로 실행하고 나머지는 확인 팝업을 거친다. 이중화 없는 NIC 은 자동 원복 타이머 + 이름 입력이 있어야 실행된다. 단계는 출력 해석이 아니라 다시 읽은 상태로 정한다 | 유효 | 2026-12-22 | `backend/app/services/nic_tune.py` · `frontend/src/pages/NicTunePopupPage.tsx` · `docs/screens/manager.md` |
| D-299 | 노드 상태 판정과 알림은 노드 메트릭 화면 안에 둔다 — 2026-12-16 에 걷어낸 알람 인박스·알람 규칙 화면은 되살리지 않고, 보내기는 개인 알림(알림 종·메일·메신저)을 쓴다. 규칙·기준은 화면에서 고치고, 보내기는 꺼진 채로 시작한다(기록 먼저) | 유효 | 2026-12-22 | `backend/app/services/node_health/` · `docs/screens/manager-clusters-node-metrics.md` |
| D-300 | 표 머리글 칸은 `SHEET_TH` 하나 — 열마다 다른 폭·정렬·가로 여백만 `cn(SHEET_TH, …)` 로 덧붙이고 `thead`·`tr` 에 바탕·글자색을 주지 않는다. `check_sheets.py` 가 인라인 `<th className>` 도 막는다(`{…}` 식 포함, 예외: 간트 타임라인·할당 칸막이 격자·본문 행 머리글·영역 묶음 행) | 유효 | 2026-12-21 | `docs/design/audits/R4-17.md` §10 · `scripts/ui/check_sheets.py` |
| D-301 | 분절 토글은 `SegTabs` 하나 — 폼 칸 선택(인증 방식 등)도 `labelledBy`·`fill`·`disabled` 로 같은 컴포넌트를 쓰고, 수제 선택 칸(`bg-background … shadow-sm`)은 ESLint `SEG_RE` 로 막는다 | 유효 | 2026-12-21 | `docs/design/audits/R4-17.md` §10 · `frontend/.eslintrc.cjs` |
| D-302 | 노드 메트릭 차트는 새 화면을 만들지 않고 차트메이커에서 만든다 — 노드 메트릭을 차트메이커의 데이터 원천으로 넣고, 조회식은 PromQL 과 닮은 좁은 문법(`node_metric{…}` + 평균·최대·최소·합계)만 받는다 | 유효 | 2026-12-22 | `backend/app/services/node_metrics/query.py` · `docs/screens/chart-maker-edit.md` |
| D-303 | 문서 작성·수정 화면은 편집기가 본문이다 — 위 막대(뒤로·저장 상태·취소·저장)·툴바·속성 패널을 화면 위에 붙이고 속성은 오른쪽 패널(자주 쓰는 것만, 나머지 「더보기」)에 둔다. 저장 전 입력은 브라우저에 임시 저장하고, 저장하지 않고 나가면 확인한다(BrowserRouter 라 앱 내 링크 차단은 위 막대 링크만 — 나머지는 임시 저장본으로 되살린다). 위 막대에는 위치 경로(문서 관리 › 상위 문서들)를 둔다. 두 단이라 본문 컨테이너는 `hub` 에 최대 폭 제한을 풀어 쓰고 본문 줄은 `max-w-5xl`, 속성 패널은 w-60. 툴바는 한 줄(정렬은 메뉴 하나, 드문 블록은 「+ 삽입」), 상위는 검색되는 트리로 고르고, 빈 새 문서는 「템플릿」 줄로 시작한다 | 유효 | 2026-12-22 | `frontend/src/components/work-guides/GuideForm.tsx` · `frontend/src/components/editor/layout.ts` · `docs/screens/documents-edit.md` |
| D-304 | SSH 비밀번호는 로그인 세션 동안만 보관해 자동 입력한다 — 로그인 비밀번호가 아니라 세션에서 **처음 접속에 성공한 SSH 계정** 하나를, Redis 에 AES-256-GCM 암호문으로 둔다. 키는 브라우저 HttpOnly 쿠키 + `SECRET_KEY` 라 서버 쪽 유출만으로는 풀리지 않는다. 평문은 브라우저로 돌려주지 않고, 등록된 서버(또는 이 세션에서 성공한 서버)에만 쓰며, 거부된 서버에는 다시 시도하지 않는다. 로그아웃·비밀번호 변경 때 지운다. 개인키는 보관하지 않는다. DB·params·브라우저 저장소 저장 금지(D-176)는 그대로 | 유효 | 2026-12-22 | `backend/app/services/ssh_session.py` · `frontend/src/hooks/useSshLogin.ts` |
| D-305 | K8S 를 첫 화면부터 **운영**(`/manager`)과 **점검**(`/inspect`)으로 나누고, 둘 다 지역(ZONE) → 클러스터 순서로 들어간다 — 클러스터 화면도 주소와 탭이 갈리고 옛 점검 주소는 새 주소로 넘어간다. 지역은 클러스터의 `region`(목록은 설정에서 관리), 지역이 하나뿐이면 지역 단계를 건너뛴다. 접힌 레일은 hover 에 이름 상자, 클릭에 하위 목록 (v2.13.0 변경 기록에는 옛 번호 D-303 으로 남아 있다) | 유효 (일부 →D-313: 점검은 인스펙터를 바로 연다, →D-381: 운영 첫 화면은 그래프) | 2026-12-22 | `docs/screens/inspect.md` · `docs/screens/shell.md` · `frontend/src/lib/clusterHref.ts` · `frontend/src/lib/zones.ts` |
| D-306 | NIC 묶음 튜닝은 서버 작업이 아니라 창이 개별 튜닝 API 를 차례로 부른다 — SSH 개인키를 서버에 남기지 않고 개별 창의 안전장치를 그대로 쓰기 위해서다. NIC 마다 원복 타이머를 걸고, 첫 노드 확인 뒤 나머지, 같은 노드는 하나씩, 실패하면 멈춤, 이중화 없는 NIC 은 건너뜀 | 유효 | 2026-12-22 | `frontend/src/lib/nicTune.ts` · `frontend/src/pages/NicTuneGroupPage.tsx` · `docs/screens/manager.md` |
| D-307 | TCPDUMP 여러 지점 캡처는 팝업 마법사(호출 → 탐색 → 대상 → 추가)로 정하고 대상마다 창으로 본다 — 추천은 추측이 아니라 테스트 호출을 보내며 K8S 노드에서 실제로 캡처한 결과로 하고, 테스트를 보내는 노드는 판정 기준이라 뺄 수 없다. 창·종료·묶음 명령은 WebSocket 세션 하나로 다루고 화면을 떠나면 서버가 캡처를 멈춘다 | 유효 | 2026-12-22 | `backend/app/services/tcpdump_probe.py` · `backend/app/services/tcpdump_session.py` · `docs/screens/manager-clusters-tcpdump.md` |
| D-308 | containerd·kubelet 설정 변경은 노드 상태를 바꾸지 않고 기록과 알림만 남긴다 — 변경은 고장이 아니고 「복구」도 없다. 에이전트가 읽은 파일끼리만 비교하고(SSH `config dump` 와 섞지 않는다), PEP 가 적용한 변경은 알리지 않는다 | 유효 | 2026-12-22 | `backend/app/services/node_health/config_change.py` · `docs/screens/manager-clusters-node-metrics.md` |
| D-309 | 라이트 테마는 연회색 바탕 위 흰 행·카드 — 상단바·카드 헤더·시트 머리글은 바탕보다 조금 진한 회색, 카드 그림자 1~2px, 시트 항목명은 `text-sm` 굵기 700·가운데 정렬, 라이트 행 hover 는 연한 바이올렛. 다크는 색·그림자를 그대로 두고 항목명 크기·정렬만 따른다 | 유효 (일부 →D-339: 항목명 굵기 700 · →D-331: 항목명 가운데 정렬 · →D-312: 다크 그림자 없음 · 일부 →D-329: 라이트 바탕 색) | 2026-12-22 | `docs/design/audits/R4-16.md` · `DESIGN_SYSTEM.md` §12.1·§12.12.4 · `frontend/src/index.css` |
| D-310 | DevOps 홈은 다른 화면보다 크게 그리고(폭 736px, 제목 36px), 서비스 바로가기 카드만 모서리를 더 둥글게(`rounded-launcher`) 한다 — D-259 홈 예외에 더함. 모서리 설정 「각진」은 그대로 따른다 | 유효 (일부 →D-323: 제목 크기) | 2026-12-22 | `docs/screens/home.md` · `DESIGN_SYSTEM.md` §12 모서리 · `frontend/tailwind.config.js` |
| D-311 | D-309 의 모양(회색 바탕·흰 카드와 얕은 그림자·진한 머리 줄·굵은 가운데 항목명·바이올렛 행 hover)을 모든 화면과 새 화면의 기본 패턴으로 정한다 — 색은 공용 부품·`index.css` 자동 규칙·`SHEET_HEAD`·`bg-row-hover` 에서만 나오고, CI 검사가 벗어난 화면을 막는다 | 유효 (일부 →D-331: 항목명 가운데 정렬) | 2026-12-22 | `DESIGN_SYSTEM.md` §12.0 · `docs/design/audits/R4-17.md` §11 · `scripts/ui/check_page_pattern.py` |
| D-312 | 모든 상자(글 상자·시트·버튼·입력)는 약간 둥글고(버튼·입력 6px, 카드·시트 8px) 그림자 1~2단계로 살짝 떠 보이게 한다 — 새 화면의 기본 컨셉. 화면마다 적지 않고 `index.css` 가 공용 규칙으로 입히며, `manager` 테마의 모서리 3px·그림자 없음을 없앤다 | 유효 | 2026-12-22 | `DESIGN_SYSTEM.md` §12.17 · `frontend/src/index.css` 「박스 입체감」 · `frontend/tailwind.config.js` |
| D-313 | K8S 점검의 중심은 **K8S 인스펙터** 하나다 — `/inspect` 는 실패가 가장 많은 클러스터의 인스펙터를 바로 열고, 점검 현황(지역 표)·히트맵·점검 항목 탭은 지운다. 자동 점검 엔진(check-matrix)은 K8S 운영의 「점검」 칸·클러스터 상태·AI 진단·인스펙터 항목이 읽으므로 남기고, 주기·기준은 `/checks` 에서 고친다. 새 점검은 인스펙터 항목으로 만든다. 알림 채널은 설정으로 옮긴다 | 유효 (일부 →D-319: 자동 점검 엔진 유지) | 2026-12-22 | `docs/screens/inspect.md` · `docs/screens/checks.md` · `frontend/src/pages/InspectPage.tsx` |
| D-314 | K8S 인스펙터의 실행 탭은 **내가 만든 그룹만** 고른다(그룹명·설명·실행 개수). 그룹 탭은 항목 보기·관리 → 최근 결과 → 이력 순서로 두고, 영역·EXECUTOR·SSH 접속과 DAY 전환은 그룹 탭에 둔다 — 기본 그룹(DAY0~3·노드 추가 전·정기 점검)은 그룹 탭의 「실행」으로 돌린다. 항목 상세는 「수정」을 눌러야 열리고 쓰이지 않는 설정은 「해당 없음」으로 잠근다. 화면 표기는 「EXECUTOR」 | 유효 (일부 →D-353: 실행 탭에 현재 DAY 그룹도 보임) | 2026-12-22 | `docs/screens/manager-clusters-inspector.md` · `frontend/src/components/k8s-inspector/` |
| D-315 | 함께 보고하던 에이전트가 모든 클러스터에서 한꺼번에 끊기면 노드 무응답이 아니라 PEP 수신 문제로 본다 — 노드는 「미확인」, 알림은 한 건. 정말로 모든 노드가 죽은 경우도 같은 한 건(위험)으로 나가므로 알림이 사라지지 않는다. 보고하던 에이전트가 한 대뿐이면 가릴 수 없어 그 노드의 무응답으로 알린다 | 유효 | 2026-12-22 | `backend/app/services/node_health/judge.py` · `docs/screens/manager-clusters-node-metrics.md` |
| D-316 | 노드 [위험] 알림은 방해 금지 시간·하루 요약을 기다리지 않고 바로 보낸다 — 기본 켬, 사용자마다 끌 수 있다. K8S 이벤트 알림은 묶음·중복 제거가 없어 대상이 아니다 | 유효 | 2026-12-22 | `backend/app/services/user_notify_delivery.py` · `docs/screens/notifications.md` |
| D-317 | K8S 인스펙터는 클러스터마다 한 번에 하나만 돈다 — 결과가 항목마다 한 행이라 함께 돌면 서로 덮어쓴다. 「중지」는 서버 실행을 멈추고, 일부 노드만 본 결과로는 판정하지 않는다(끝난 EXECUTOR 결과만 저장, 나머지는 직전 결과 유지) | 유효 | 2026-12-22 | `backend/app/services/run_control.py` · `docs/screens/manager-clusters-inspector.md` |
| D-318 | K8S 인스펙터의 DAY3 는 **데일리 점검·클러스터 변경 작업처럼 주기적으로 하는 운영 작업** 그룹이다(전에는 「고도화 — 튜닝·자동화」). Cilium 운영 점검은 DAY3 와 「Cilium」 그룹에 함께 넣는다 | 유효 | 2026-12-22 | `docs/screens/manager-clusters-inspector.md` · `backend/app/services/inspector/catalog.py` |
| D-319 | 정기 점검은 **K8S 인스펙터 정기 실행**이 맡는다 — (클러스터, 그룹)마다 cron 1개, 배치잡처럼 JOB 성공 여부와 이력을 남긴다. JOB 결과(성공·일부 수집 실패·실패)는 「점검이 제대로 돌았는가」이고 점검이 찾은 문제와 따로 보인다. 클러스터 상태·「점검」 칸·알림·AI 진단은 「상태 반영」을 켠 그룹의 최신 결과만 읽는다(수집 실패는 클러스터 문제로 세지 않는다). 옛 자동 점검 엔진(점검 매트릭스·심층 점검·superpod 러너)은 2026-12-23 화면·API·기록까지 지웠다 — D-313 의 「엔진은 남긴다」를 대신한다 | 유효 | 2026-12-22 | `backend/app/services/inspector/{schedule,health,checks,migrate_checks}.py` · `docs/screens/manager-clusters-inspector.md` |
| D-320 | 파드·etcd 메트릭도 노드 에이전트가 읽는다. 권한은 `pods: list` 와 `nodes/stats: get` 뿐이고(컨테이너 실행까지 열리는 `nodes/proxy` 는 쓰지 않는다) 파드 메트릭을 모두 끄면 매니페스트에서 빠진다. 이름별로는 문제가 있거나 많이 쓰는 파드만 보낸다 — 이력이 파드 수만큼 불어나지 않게. etcd 는 그 노드의 메트릭 주소(kubeadm 기본 `127.0.0.1:2381`)를 읽고, 응답한 적이 없는 노드는 etcd 가 없는 노드로, 응답하던 노드가 끊기면 장애로 본다 | 유효 | 2026-12-23 | `agent-rs/src/kube.rs` · `backend/app/services/node_metrics/` · `docs/screens/manager-clusters-node-metrics.md` |
| D-321 | 메트릭·읽기 명령·점검 항목·그룹은 **공통 한 벌 + 클러스터마다 다른 값만** 저장한다 — 고친 값은 그 클러스터에만 적용된다. GitLab 에는 클러스터마다 브랜치 하나를 두고 둘을 합친 전체와 정기 실행(SSH 정보 제외)을 올린다. 내보내기는 MR 로만, 가져오기는 병합된 MR 에서 왔고 승인 수(기본 1명, 작성자·요청자 제외)가 찬 것만 한다. 롤백은 옛 내용으로 새 MR 을 만들고, 승인 없이 먼저 적용하는 긴급 적용은 관리자만 하며 MR 을 함께 올린다. GitLab 이 멈춰도 점검·수집은 DB 값으로 돈다 | 유효 | 2026-12-23 | `backend/app/services/{cluster_defs.py,gitlab_sync/}` · `docs/02-design/gitlab-sync/README.md` · `docs/screens/manager-clusters-gitlab.md` |
| D-322 | 공통 디자인 규칙 — 글자 검정·보조 65%·모달 본문 60%, 링크 파랑 `hsl(240 100% 47%)`, 액션 보라 `#5c51d6`(글자에는 hover 때만), 기본 버튼 테두리 `#8f9094`·주 버튼 hover `#342e73`·모달 버튼 4px, 키=값 상세 섹션 한 모양(`detail-section`), 문서 편집기·열람은 Helvetica 계열 13px·1.84. 값은 `index.css` 한 곳에서 전 화면에 입힌다. 링크 색은 요청 원문의 `hsl(24,100%,47%)` 가 주황이고 옆에 「파랑」으로 적혀 있어 240 으로 읽었다 | 유효 (일부 →D-376: 라이트 액션·링크 색 · 일부 →D-330: 기본 버튼 테두리 색) | 2026-12-23 | `DESIGN_SYSTEM.md` §12.18 · `docs/design/audits/R4-17.md` §12 · `frontend/src/index.css` 「공통 디자인 규칙」 |
| D-323 | DevOps 홈 히어로 글씨는 제목 60px·키워드 줄 20px·찾기 칸 18px 로 한다(`sm` 이상) — D-310 의 제목 36px 를 바꾼다 | 유효 | 2026-12-23 | `docs/screens/home.md` · `frontend/src/pages/DevopsHomePage.tsx` |
| D-324 | MCP 는 운영 점검·모니터링·대응·작업 네 영역을 **조회와 실행**으로 연다(전에는 조회 전용 6개). 실행 도구는 관리자가 도구별로 켜고(기본 꺼짐), 토큰이 「실행 허용」이고, 소유자가 운영자 이상일 때만 보인다. 실행은 화면이 쓰는 라우터 함수를 그대로 불러 검증·권한·감사를 같게 둔다. 클러스터 리소스 변경·배포 도구는 두지 않고, SSH 계정은 화면에서만 넣고, GitLab 은 MR 까지만·위키는 변경 제안까지만 만든다 | 유효 | 2026-12-23 | `backend/app/services/mcp/` · `docs/MCP_GUIDE.md` |
| D-325 | **kubewatch 를 걷어낸다** — 배포 구성, 웹훅 수신·이벤트 API(`/events`), 이벤트 자동 분석과 그 설정 화면을 지운다. 기본 구성은 토큰 헤더와 페이로드 형식이 맞지 않아 이벤트가 제대로 저장되지 않았고, 보여 주는 화면도 없었다. 같은 일은 클러스터 「변경」, 네임스페이스 이벤트 스트림, 인스펙터 정기 실행, 노드 알림이 한다. `k8s_events`·`incident_analyses` 테이블은 지우지 않는다(보관 기간 정리는 그대로) | 유효 | 2026-12-23 | `docs/screens/k8s-events.md` · `backend/app/services/llm_ops/auto.py` |
| D-326 | 노드 에이전트는 Rust(`agent-rs`) 하나로 한다 — backend 이미지의 Python 에이전트(1.x)와 그 매니페스트 렌더를 지운다. 두 구현의 읽기 규칙을 맞춰 유지하는 비용만 남았고, Python 쪽은 메트릭을 보내지 않았다. 보고 API 는 그대로라 떠 있는 1.x 도 계속 보고한다. backend 이미지는 에이전트 이미지로 저장할 수 없다 | 유효 | 2026-12-24 | `docs/NODE_AGENT_GUIDE.md` · `agent-rs/` |
| D-327 | TCPDUMP 「드롭 추적」 — 캡처에서 유실된 호출을 **같은 설정으로 다시 보내** 버린 노드와 계층(Cilium·커널)을 가른다. 실행은 Celery 가 아니라 요청 안 SSE 로 한다(SSH 자격증명을 큐·DB 에 싣지 않으려고). 두 번 보내 SYN 이 온 노드에만 pwru 를 걸고, pwru 는 특권 파드로 하되 못 띄우면 SSH 로 바꾼다. 클러스터마다 한 번에 하나, 최대 120초, 추적 파드는 끝나면 지우고 남은 것은 5분마다 정리한다. 명령·이미지·네임스페이스는 화면에서 바꾸고 저장은 관리자만 한다. 노드 설정은 바꾸지 않는다 | 유효 | 2026-12-24 | `backend/app/services/drop_trace/` · `docs/screens/manager-clusters-tcpdump.md` |
| D-328 | 표·범례의 실시간 수치는 바뀐 자리만 밀려 바뀌는 `MorphText`(300ms)로 보여 준다 — 노드 메트릭 현황, 추이 범례, 인스펙터 실행 진행·서비스 구성 적용 진행(2026-12-28). 요약 타일은 `CountUp` 그대로 두고, 문장 속 숫자·경과 시간·TCPDUMP 패킷 수에는 쓰지 않는다 | 유효 | 2026-12-24 | `DESIGN_SYSTEM.md` §7 · `frontend/src/components/common/MorphText.tsx` |
| D-329 | 라이트 바탕은 고스트 그레이 `#F1F1F6` — 상단바·머리 줄·시트 머리글·행 공백·묶음 행도 같은 색조(240°)로 맞추고, 입력 상자 테두리는 새 바탕에서 3:1 이상이 되게 한 단계 진하게 한다. 다크는 그대로 | 유효 (일부 →D-350: 바탕·상단바 색) | 2026-12-25 | `docs/design/audits/R4-17.md` §13 · `DESIGN_SYSTEM.md` §12.1 · `frontend/src/index.css` `html.manager` |
| D-330 | 기본 버튼 테두리는 입력칸과 같은 색(`--input`)을 쓴다 — 고스트 그레이 바탕에서 3:1 이상 | 유효 | 2026-12-25 | `docs/design/audits/R4-17.md` §13 · `DESIGN_SYSTEM.md` §12.18 · `frontend/src/index.css` |
| D-331 | 표 머리글은 그 열의 값과 같은 쪽에 맞춘다 — 글자 열은 왼쪽(기본), 숫자 열은 오른쪽, 여러 열을 묶는 머리글과 체크박스·버튼 열은 가운데 | 유효 | 2026-12-27 | `docs/design/audits/R4-17.md` §14 · `DESIGN_SYSTEM.md` §12.12.4 |
| D-332 | 페이지 제목(h1)은 라이트에서도 굵기 600 — 카드 제목(16px·600)보다 먼저 읽히게 한다. 홈 제목은 예외(D-259) | 유효 | 2026-12-27 | `docs/design/audits/R4-17.md` §14 · `DESIGN_SYSTEM.md` §3.1 |
| D-333 | K8S 클러스터 화면은 **안에 머리 줄을 두지 않는다** — 클러스터 이름·상태 아이콘·문제 배지·「운영 \| 점검」 전환은 전역 상단바 한 줄에만 있고, 화면은 탭부터 시작한다(전에는 상단바와 화면 머리에 「K8S 점검」·클러스터 이름이 두 번 나왔다). 클러스터 목록으로는 상단바 셀렉트의 「<지역> 클러스터」·「전체 클러스터」로 돌아간다 | 유효 | 2026-12-25 | `docs/screens/manager-clusters.md` · `frontend/src/pages/ManagerClusterPage.tsx` |
| D-334 | 화면에 보이는 수량은 세 자리마다 쉼표 — `lib/utils` `formatNumber` 하나로 그린다. 서버가 만드는 문장(점검 결과·오류 안내·알림)도 같다 — `{n:,}`, 값이 None·글자일 수 있으면 `fmt_num`. 포트·버전·PID·연도·행 번호 같은 식별자, 실행 명령·CSV·셀 복사처럼 다시 읽히는 값, 사용자가 그대로 입력해야 하는 확인 숫자에는 쓰지 않는다 | 유효 | 2026-12-24 | `DESIGN_SYSTEM.md` §3 · `frontend/src/lib/utils.ts` · `backend/app/services/number_format.py` |
| D-335 | `SegTabs` 의 선택 표시는 보라 채움이 아니라 흰 면(다크는 한 단계 밝은 회색)과 굵은 글자 — 보라로 채우는 것은 화면의 주 동작 버튼이다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §15 · `frontend/src/components/common/SegTabs.tsx` |
| D-336 | 목록·간트 위 요약 수치는 타일이 아니라 한 줄(`StatLine`) — 색은 지금 손봐야 하는 값에만 준다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §15 · `frontend/src/components/common/StatTile.tsx` |
| D-337 | 자원 화면 노드 목록은 처음에 표로 연다 — 「카드」를 고른 사람의 선택은 그대로 기억한다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §15 · `docs/screens/k8s-allocation.md` |
| D-338 | 허브 화면 본문도 콘솔과 같은 왼쪽 끝선(84px)에서 시작한다 — `PageShell` 허브 여백 `px-3` | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §15 · `DESIGN_SYSTEM.md` §12.12 |
| D-339 | 화면 글자 굵기는 400·600 두 단계 — `font-medium` 은 400 으로 그린다. 사용자 문서 본문만 700 을 쓴다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §15 · `DESIGN_SYSTEM.md` §3.1 |
| D-340 | 기다림 표시 — 조회는 상단 진행 줄(0.3초 뒤)·스피너와 골격(0.2초 뒤), 버튼은 폭을 지키는 스피너, 긴 실행은 경과 시간(3초부터)과 대상별 `n/m`. 화면을 덮는 스피너·가짜 퍼센트·클러스터 전환 때 이전 데이터 유지는 쓰지 않는다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §16 · `DESIGN_SYSTEM.md` §12.19 |
| D-341 | 모달·서랍 제목은 카드 제목과 같은 16px·600 — 라이트에서 `h2` 를 400 으로 덮던 규칙을 걷고, 홈 제목만 400 으로 남긴다 | 유효 | 2026-12-28 | `docs/design/audits/R4-17.md` §17 · `DESIGN_SYSTEM.md` §3.1 |
| D-342 | 배치잡(`/batch-jobs` — 예약 실행·cron 디스패처 포함)·스프린트(`/sprints` — 업무의 스프린트 칸·필터·Jira 스프린트 연결 포함)·오늘 할 일(`/todo-today`)을 지운다 — `batch_jobs`·`batch_job_runs`·`sprints` 테이블과 `work_items.sprint_id` DROP, 스크립트 라이브러리의 「어디서 쓰이나」 탭 제거. 정기 실행은 K8S 인스펙터 정기 실행(D-319)이 맡는다 | 유효 | 2026-12-28 | `docs/02-design/v2-remove-batch-sprint-todo/intent.md` · CHANGELOG |
| D-355 | 클러스터를 바꾸는 작업은 **K8S 인젝터**(`/injector`)가 맡고 K8S 인스펙터는 조회 전용으로 남긴다. 대상 단위는 K8S 클러스터 — 노드 작업은 전체 노드가 기본이고 작업 등록 때 역할·특정 노드로 좁힌다. 실행은 클러스터 이름을 다시 입력해야 하며, 정기 실행은 위험 「낮음」만, 파드 exec·K8S API 쓰기는 꺼진 채로 시작한다 | 유효 | 2026-12-28 | `docs/02-design/k8s-injector/intent.md` · `docs/screens/injector.md` |
| D-343 | 화면 머리(제목·하위 탭·동작 버튼)는 **전역 상단바 한 줄**에 둔다 — `PageHeader` 가 1280px 이상에서 올리고, 더 좁으면 본문에 그대로 둔다. 값 줄(`description`)은 본문에 남는다. 홈·K8S 화면(D-333)·위치 경로가 있는 문서 작성 화면은 대상이 아니다 | 유효 | 2026-12-28 | `frontend/src/components/common/PageHeader.tsx` · `layout/AppTopBar.tsx` · `lib/topbar.ts` |
| D-344 | 문서 관리의 문서 트리를 「운영/구축」(상위 문서 위계)과 「서비스」(서비스 → 유형 자동 묶음) 두 탭으로 나누고, 서비스 × 유형 매트릭스는 없앤다 — 서비스 탭의 묶음을 눌러 표를 거른다. 문서를 쓰는 사람에게 분석 표는 필요 없다(D-287 의 매트릭스 부분 대체) | 유효 | 2026-12-28 | `docs/screens/documents.md` · `frontend/src/components/documents/serviceTree.ts`·`DocTree.tsx` |
| D-345 | K8S 구축은 운영·점검과 나란한 **별도 메뉴**(`/build`)이고 AWX 없이 PEP 가 한다 — 구성 원본은 GitLab 브랜치, 점검은 K8S 인스펙터, 실행은 Kubespray 공식 이미지를 쓰는 K8S Job, 이력은 PEP DB. Kubespray 원본은 고치지 않고, 새 클러스터는 최신 버전으로 시작해 그 버전에 고정한다 | 유효 | 2026-12-28 | `docs/02-design/cluster-build/README.md` · `docs/screens/build.md` |
| D-346 | 구축 진행 화면은 **단계를 눌렀을 때만** 그 단계의 상세 로그를 연다 — 실행 로그 화면을 두지 않는 D-261 의 예외. 수십 분 걸리는 설치는 어디서 왜 멈췄는지 그 자리에서 봐야 한다 | 유효 | 2026-12-28 | `docs/screens/build.md` · `frontend/src/components/cluster-build/StepsPanel.tsx` |
| D-347 | 구축 점검이 실패하면 작업을 막고, **관리자만** 사유를 적고 통과시킨다. 점검은 그 커밋에만, 정한 시간 동안만 유효하다 | 유효 | 2026-12-28 | `docs/02-design/cluster-build/README.md` §9 |
| D-348 | PEP 의 Job 이 도는 클러스터는 PEP 로 작업하지 않고, 컨트롤 플레인·etcd 노드의 추가·삭제는 열지 않는다. 노드 삭제만 MR 승인 → 삭제 → 병합 순서다(노드가 인벤토리에 있어야 지울 수 있다) | 유효 | 2026-12-28 | `docs/02-design/cluster-build/README.md` §5.5·§5.6 |
| D-349 | DevOps 홈 카드는 7장 — 첫 줄에 K8S 운영·점검·구축 3장, 둘째 줄에 나머지 4장. D-305 의 6장(3열 2줄)을 바꾼다 | 유효 | 2026-12-28 | `docs/screens/home.md` · `frontend/src/pages/DevopsHomePage.tsx` |
| D-350 | 라이트 바탕은 한 단계 연한 `#F7F7FA` — 상단바·행 공백도 함께 밝힌다 | 유효 | 2026-12-29 | `docs/design/audits/R4-17.md` §18 · `frontend/src/index.css` `html.manager` |
| D-351 | 구축을 실행하는 클러스터는 여러 개 둘 수 있고, 관리자가 「준비 확인」을 통과시킨 것만 고를 수 있다. 작업은 시작할 때의 실행 클러스터를 끝까지 쓴다 — 설치 중 설정을 바꿔도 중지와 접속 정보 삭제가 다른 클러스터로 가지 않게 | 유효 | 2026-12-29 | `docs/02-design/cluster-build/README.md` §13.8 |
| D-352 | 구축 추천(역할·API 주소·파드 대역·동시 작업)은 정해진 규칙으로만 하고 LLM 을 쓰지 않는다. 인벤토리는 원문이 기준이고 표에서 고치면 해당 줄만 바꾼다 | 유효 | 2026-12-29 | `docs/02-design/cluster-build/README.md` §13.3·§13.4 · `backend/app/services/cluster_build/plan.py` |
| D-353 | K8S 인스펙터 실행 탭은 **현재 DAY 그룹을 고른 채로 연다** — `/inspect` 가 현재 DAY 의 실패 수로 클러스터를 골라 열므로, 그 실패가 첫 화면에 바로 보이고 바로 다시 돌릴 수 있어야 한다. 현재 DAY 그룹은 내가 만든 그룹과 함께 늘 목록에 있고, 나머지 기본 그룹은 그룹 탭의 「실행」으로 돌린다. 카드 머리의 실행 번호는 고른 그룹이 들어간 실행만 보인다 | 유효 | 2026-12-28 | `docs/screens/manager-clusters-inspector.md` · `frontend/src/components/k8s-inspector/RunTab.tsx` |
| D-354 | K8S 인스펙터의 **모범 사례·업그레이드 영향 탭을 없앤다** — 열 때마다 조회만 하고 이력·정기 실행·알림에 이어지지 않았다. 모범 사례 규칙·설정·MCP 도구 `best_practices` 는 삭제하고, 제거 API 검사는 정기 점검 항목 `check.removed_api` 로 옮긴다(목표 버전은 항목의 기준 값). MCP `upgrade_impact` 는 남긴다 | 유효 (일부 →D-366: 두 화면·규칙·`best_practices` 는 되살림. `check.removed_api` 와 인스펙터 탭 제거는 유효) | 2026-12-28 (사용자 결정) | `docs/screens/manager-clusters-inspector.md` · `backend/app/services/registered_checks/removed_api_checker.py` |
| D-358 | K8S 구축의 GitLab 설정에 **그룹**을 넣을 수 있다 — 클러스터마다 그 그룹(하위 그룹 포함)의 프로젝트를 고르고, 비우면 설정의 프로젝트를 쓴다. 저장한 토큰이 닿는 다른 프로젝트를 쓰지 못하게 그룹 밖 프로젝트는 받지 않는다 | 유효 | 2026-12-29 | `backend/app/routers/cluster_build.py` · `docs/screens/build.md` |
| D-359 | 사용 매뉴얼은 화면에서 고친다(operator 이상) — 기본 내용은 코드, 저장본이 있으면 저장본이 우선하고 「기본값」으로 되돌린다. 「사용법」 진입은 화면마다 두지 않고 상단바 한 곳에서 현재 라우트로 찾는다. 문장은 짧게 끊는다 | 유효 | 2026-12-29 | `docs/screens/manual.md` |
| D-360 | K8S 부하 시험은 구축 클러스터 화면의 「시험」 탭이고, PEP 가 대상 클러스터의 전용 네임스페이스에 시험 파드를 띄워 돌린다(SSH 없음). 도구가 아니라 확인하려는 것으로 고르고, 스토리지 속도는 fio 로 직접 재며 kubestr 는 진단에 쓴다. 대상은 설치를 마친 구축 클러스터만 | 유효 | 2026-12-29 | `docs/02-design/load-test/README.md` · `docs/screens/build.md` |
| D-361 | 부하 시험 로그는 **단계를 눌렀을 때만** 연다 — D-346 과 같은 D-261 의 예외 | 유효 | 2026-12-29 | `docs/screens/build.md` · `frontend/src/components/load-test/BenchResult.tsx` |
| D-362 | 부하 시험은 보호 운영레벨(운영·DR)이거나 운영레벨이 비어 있는 클러스터에서 **관리자만** 실행한다. 합격 기준은 항목으로 관리하고, 공식 기준이 없는 항목은 값을 비워 판정하지 않는다 | 유효 | 2026-12-29 | `docs/02-design/load-test/README.md` · `backend/app/routers/load_test.py` |
| D-363 | 자원을 스스로 만드는 도구(kubestr·kube-burner)는 시험마다 전용 네임스페이스와 임시 ClusterRole 을 주고, 끝·실패·중지 모두 통째로 지운다. 부하 파드는 남은 파드 자리의 설정한 비율(기본 80%)까지만 띄우고, API 지연은 Prometheus 없이 API 서버 히스토그램의 앞뒤 차이로 잰다 | 유효 | 2026-12-29 | `docs/02-design/load-test/README.md` §4 · `backend/app/services/load_test/kube.py` |
| D-364 | 「한 번에 시험」은 고른 시험을 하나씩 차례로 돌린다(동시에 돌리면 서로 결과를 흐린다). 하나가 실패해도 다음으로 가고, 중지하면 남은 시험도 하지 않는다. 대상은 PEP 가 고르고 할 수 없는 시험은 사유를 보인다. 설치가 끝나도 저절로 시작하지 않는다 | 유효 | 2026-12-29 | `docs/02-design/load-test/README.md` §3 · `backend/app/services/load_test/runner.py` |
| D-365 | 부하 시험 AI 분석은 버튼을 눌렀을 때만 하고 판정을 바꾸지 않는다. LLM 은 근거 행의 번호만 고르고 수치는 PEP 가 결과에서 채운다. 근거 없는 말은 「추정」으로 보인다. 분석 코드는 클러스터를 다루는 코드를 import 하지 않는다(무실행 가드 대상) | 유효 | 2026-12-29 | `docs/02-design/load-test/README.md` §5 · `backend/app/services/load_test/ai.py` |
| D-366 | 권장 설정 점검(옛 모범 사례)은 K8S 운영 ▸ 구성, 업그레이드 영향은 K8S 구축의 클러스터 탭에 둔다 — 인스펙터에는 점검 항목을 실행하는 보기만 남긴다. 업그레이드 영향은 구축에 등록하지 않은 클러스터에서도 본다 | 유효 | 2026-12-29 (사용자 결정) | `docs/screens/manager-clusters-audit.md` · `docs/screens/build.md` |
| D-367 | 문서 관리(`/documents`)·문서 열람(`/documents/:kind/:id`)은 폭 제한 없이 화면 끝까지 쓴다 — `PageShell density="console" sidebar={false}`, 열람 본문 카드 안 여백 `px-4 py-3`. 문서 작성·수정 화면은 D-303 그대로 | 유효 | 2026-12-29 (사용자 결정) | `docs/design/audits/R4-17.md` §19 |
| D-368 | K8S 운영 첫 화면은 지역 표 아래에 **모든 지역의 문제 클러스터 표**를 함께 둔다 — 지역 → 클러스터 순서(D-305)는 그대로 두고, 들어오자마자 원인까지 보이게 한다. 상태를 읽지 못한 클러스터는 「알 수 없음」으로 따로 센다 | 유효 (일부 →D-381: 지역 표 대신 그래프) | 2026-12-28 | `docs/screens/manager.md` · `frontend/src/components/manager/ManagerClusterSheet.tsx` |
| D-369 | CDP 호스트 검사는 **고를 때만** 돈다 — 인스펙터 「CDP」 그룹과 노드 추가 전 마법사의 「CDP 검사」 스위치. DAY·정기 점검 그룹과 기본 실행에는 넣지 않는다. 설치된 노드에서 늘 어긋나는 5개는 마법사에만 둔다 | 유효 | 2026-12-28 | `docs/02-design/cdp-ds-hosts/cdp-ds-hosts-architecture.md` §8-4 |
| D-370 | K8S 인젝터의 노드 작업(Bash·Ansible)은 「일괄 작업 기본 제외」가 켜진 유지보수 노드를 실행 시점에 뺀다 — 「노드 선택」으로 고른 노드도 같다. 수동 실행은 확인 창에서 체크한 노드만 다시 넣고, 정기 실행은 늘 뺀다. 정기 실행의 대상이 모두 유지보수 중이면 「중지」로 남기고 실패 알림은 보내지 않는다. 파드 exec·K8S API 작업은 노드 단위가 아니라 그대로다 | 유효 | 2026-12-30 (사용자 결정) | `backend/app/services/injector/service.py` `plan` · `docs/screens/injector.md` |
| D-371 | 인스펙터 실행은 우측 상단에 SSH 터미널 모양의 **실행 콘솔**을 띄워 단계별 명령·값·판정을 보인다 — D-261 의 예외(K8S 인스펙터 실행 탭만). 보호 운영레벨은 경고 띠·칩이고 저절로 접지 않으며, 그 밖은 모두 통과하면 3초 뒤 접는다. 배경만 92% 불투명(마우스·포커스 100%), 명령 줄은 관리자에게만 | 대체됨→D-384 (명령 줄은 관리자에게만 보이는 것은 유효) | 2026-12-30 (사용자 결정) | `docs/screens/manager-clusters-inspector.md` |
| D-372 | 문서 열람(`/documents/:kind/:id`)의 묻기·관련·이력·댓글·정보는 오른쪽 끝에 붙는 접는 「어시스턴트」 사이드바에 둔다. 기본은 접힘이고 여닫음은 저장하지 않는다(끌어서 바꾼 폭만 브라우저에 기억). 본문이 남는 폭을 모두 쓴다 | 유효 | 2026-12-30 (사용자 결정) | `docs/screens/documents-view.md` |
| D-373 | 부하 테스트는 구축 첫 화면의 탭이고(합격 기준은 그 안), 신규 구축에는 여섯 번째 **권장** 단계로 붙는다. 하지 않아도 구축은 완료이고 저절로 시작하지 않는다. 「나중에」를 누르면 다시 묻지 않는다. 비어 있는 운영레벨은 막힌 자리에서 정한다(권한 규칙 D-362 는 그대로). 이름은 「부하 테스트」로 통일한다 | 유효 | 2026-12-30 | `docs/02-design/load-test/entry.md` · `docs/screens/build.md` |
| D-374 | 부하 테스트의 도구 이미지는 클러스터의 K8S 버전에 맞춰 고르고, 합격 기준은 항목마다 적용할 버전 범위를 둔다. 공식 기준은 버전에 따라 달라지지 않으므로 버전별 기본값은 넣지 않는다 | 유효 | 2026-12-30 | `docs/02-design/load-test/entry.md` §5 · `backend/app/services/load_test/settings.py` |
| D-375 | 실행 화면은 결과가 기본이고 오류는 토스트다. **상세 로그는 사용자가 옵션으로 켜서 볼 수 있다(기본 꺼짐)** — 켜도 실행하는 메인 화면 내용은 최대한 가리지 않는다. 인스펙터는 결과 카드의 「로그」로 켜고 끄며 창은 우측 하단에 작게 뜬다. 오류 토스트와 「빈 사유 금지」는 D-261 그대로 | 유효 (일부 →D-384: 인스펙터 실행 탭의 기본값·창 위치) | 2026-12-30 (사용자 결정) | `CLAUDE.md` 상단 · `DESIGN_SYSTEM.md` §12.9.1 |
| D-376 | 바탕 테마는 셋 — `manager`(라이트)·`dark`·`navy-magenta`. 라이트의 액션 색은 보라 대신 마젠타 `#C4127F`(링크는 원색 파랑에서 `#1668B8` 로, 경고 글자는 따뜻한 주황으로, 행 hover 는 옅은 파랑. 상태에 바탕 칩은 두지 않는다). `navy-magenta` 는 다크 위에 남색 바탕·파랑 링크 `#64B5F7`·마젠타 `#ED1F9E` 를 덮어쓴다(버튼 글자는 남색). 자원 막대는 전용 색 `--meter-req`·`--meter-use`(라이트 파랑·마젠타, navy-magenta 파랑·분홍, 다크는 그대로) — 차트 1·2번은 프로젝트 색 「초록」 등에도 쓰여 바꾸지 않는다. 과할당 빨강과 겹치지 않게 마젠타는 사용 막대에만 둔다 | 유효 | 2026-12-30 | `frontend/src/index.css` · `DESIGN_SYSTEM.md` §12.1 |
| D-377 | 라이트의 전역 상단바는 홈을 빼고 남색 `#04183B` 바탕 + 마젠타 `#ED1F9E` 2px 밑줄. 바 안의 버튼·탭·메뉴는 navy-magenta 와 같은 색을 쓰고 본문·팝업은 라이트 그대로다. 다크·navy-magenta 의 상단바는 그대로 | 유효 | 2026-12-30 | `frontend/src/index.css` `.topbar-page` · `DESIGN_SYSTEM.md` §12.7 |
| D-378 | K8S 구축이 설치에 필요한 것을 받는 곳은 **직접**(기본) · **Nexus** 중 고른다. Nexus 는 원본마다 대신 받을 주소를 두고(자동 찾기), 그 주소를 `extravars.yml` 과 실행 이미지에 쓴다. 접속이 안 돼도 방식을 저절로 바꾸지 않는다. 확인한 적 없는 실행 클러스터는 신규 구축 화면에서 관리자에게 바로 확인한다. 네임스페이스·권한은 지금처럼 PEP 가 만들지 않는다 | 유효 | 2026-12-30 (사용자 결정) | `docs/02-design/cluster-build/README.md` §14 · `backend/app/services/cluster_build/repos.py` |
| D-379 | 컴포넌트 버전과 설치 파일 목록은 Kubespray 태그의 값을 **샌드박스 Jinja** 로 풀어 읽는다(ansible 로 평가하지 않는다 — 받아 온 파일로 PEP 에서 코드가 돌면 안 된다). 버전은 기본이 Kubespray 값이고 새 클러스터에서 고른 것만 extra vars 에 쓴다. 새 릴리스는 알리기만 하고 버전 표는 사람이 저장한다 | 유효 | 2026-12-30 | `backend/app/services/cluster_build/kubespray.py` · `docs/screens/build.md` |
| D-380 | Nexus 방식이어도 containerd 에 미러가 있는 곳은 이미지를 **원본 주소**로 받게 고를 수 있다 — 실행 클러스터 이미지와 새 노드 이미지를 따로 정하고(기본 Nexus 주소), 원본 주소 이미지는 PEP 에서 확인하지 않는다. 저장소 CA 인증서는 저장소 설정에 따로 둔다 | 유효 | 2026-12-31 (사용자 결정) | `backend/app/services/cluster_build/repos.py` `via_mirror` · `docs/screens/build.md` |
| D-381 | K8S 운영 첫 화면은 표가 아니라 **그래프**가 가운데다(시트 우선 §12.12.4 의 예외) — 보기 탭 「K8S 개별 \| 운영레벨 \| 지역」, 기본은 K8S 개별(운영 레벨 순서대로, 묶음 안은 문제 먼저). 길이 = 노드 수, 상태색은 이상에만. 문제 클러스터의 사유는 그 아래 표에 둔다. 지역이 하나여도 첫 화면은 같다 | 유효 | 2026-12-31 | `docs/screens/manager.md` · `frontend/src/components/manager/ClusterChart.tsx` |
| D-382 | NIC 튜닝 창은 현재 값을 묻지 않고 채운다 — 저장된 보고를 먼저 보이고, 세션에 보관된 SSH 계정(D-304)이 있으면 열자마자 조회 전용으로 한 번 접속한다. 보이는 범위는 NIC 하나가 아니라 노드의 모든 본딩과 하위 NIC 이고, 본딩 이름은 정해 두지 않고 노드에서 읽는다 | 유효 | 2026-12-31 | `frontend/src/pages/NicTunePopupPage.tsx` · `frontend/src/components/manager/NicNodeSheet.tsx` · `docs/screens/manager.md` |
| D-384 | K8S 인스펙터 실행 탭은 **실행 조건 · 진행 로그 · 결과 3단**이다 — 로그는 떠 있는 창이 아니라 가운데 칸의 세로 스테퍼이고 기본 켜짐(끄면 기억). 실행 중에는 로그가 가장 넓고, 끝나면 단계별 한 줄 요약으로 줄어 결과가 다시 넓어진다. 도는 단계만 펼치고 사용자가 펼친 단계는 접지 않는다. 결과는 항목마다, Bash 수집은 노드마다 서버가 보낸다 | 유효 | 2027-01-02 (사용자 결정) | `frontend/src/components/k8s-inspector/RunSteps.tsx` · `docs/screens/manager-clusters-inspector.md` |
