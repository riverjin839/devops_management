# 디자인 점검 이력 (Audit Log)

> `DESIGN.md` §4 에서 옮겼다(2026-12-18). 감사·처리 1회 = 항목 1개, 오래된 순. 새 기록은 맨 아래에 붙인다.
> 형식: `## 일자 · 범위` 다음 줄에 `신규 · 해결 · 수행`, 그 아래 비고.

## 2026-07-19 · 체계 구축 + 1회차 전수 감사 (`frontend/src` grep 정량 + 구조 점검)

- 신규 8 (D-001~D-008) · 해결 0 · 수행 ux-ui-designer
- ClusterSidebar iconOnly·클러스터 select 금지 완전 준수 확인. 우선순위: D-002 → D-003 → D-004 → D-005

## 2026-07-19 · 백로그 전량 처리 (D-001~D-008)

- 신규 0 · 해결 8 · 수행 ux-ui-designer
- 문서 현행화(D-001/002)·차트 토큰 신설(D-005)·MacCard 수렴 1차(D-004)·aria-label 33건(D-007) 등. D-003 은 감사 오탐 정정 후 잔존 5건 처리. lint/tsc/build 전체 게이트 통과. PR #478 (머지, v1.7.0)

## 2026-07-20 · 미진행분 2차 처리 (D-009·D-010)

- 신규 2 · 해결 2 · 수행 ux-ui-designer
- MacCard 2차 수렴 9페이지 28건 + pages aria-label 83건. 보류: 보드/캔버스형 페이지 MacCard(R-4 연계), 행 네비게이션 키보드 접근(R-3 연계). lint/tsc/build 게이트 통과

## 2026-07-20 · R-4 1차 라운드 — 화면 정성 리뷰 4화면 + 처리 (D-011~D-019)

- 신규 9 · 해결 5.5 · 수행 ux-ui-designer
- 홈·대시보드·운영점검·업무 리뷰로 32건 발견→9항목 등재. **완료** D-011(상태색 토큰 4화면)·D-012(에러상태)·D-013(편집셀 a11y)·D-016(MacCard/레이아웃)·D-019(KST·삭제문구). **부분** D-015·D-017. **보류** D-014(위험실행 확인·사용자 판단 필요)·D-018(모달 리팩터). lint/tsc/build 통과. 병렬 에이전트가 공유 워킹트리에서 `git stash` 로 충돌 → stash 복구로 무손실 수습(교훈: 다중 에이전트 파일수정은 worktree 격리 필요)

## 2026-07-20 · D-014 처리 (사용자 결정: 모든 실행 = 운영 위험)

- 신규 0 · 해결 1 · 수행 ux-ui-designer
- 운영 점검 개별·선택 실행에 ConfirmDialog(danger, 대상·건수·소스 요약) 게이팅. lint/tsc/build 통과

## 2026-07-20 · R-4 2차 라운드 — 화면 정성 리뷰 4화면 + 처리 (D-020~D-028)

- 신규 9 · 해결 6 · 수행 ux-ui-designer
- K8s상세관리·K8s자원관리·일일점검·LAKE 리뷰로 발견 9항목 등재. **완료** D-020(상태색 토큰 4화면)·D-021(에러상태)·D-022(위험동작 ConfirmDialog)·D-024(색 단독). **부분** D-023·D-025·D-028. **보류** D-026(모달→Dialog)·D-027(skeleton). git 금지 조건으로 파일 소유 분리 병렬 처리 → 1차 stash 충돌 재발 없음. lint/tsc/build 통과

## 2026-07-20 · 잔여 중요항목 처리 — D-026 모달 접근성

- 신규 0 · 해결 0.5 · 수행 ux-ui-designer
- 재사용 훅 `useModalA11y`(Escape·포커스 트랩·초점 복원) 신설 후 앱 전역 `ConfirmDialog`+운영점검 상세·일일점검 Schedule/Items 모달에 적용(role/aria-modal/aria-labelledby). PR #491 머지로 브랜치를 최신 main(v1.8.1) 재시작 후 재적용 — main 이 독립적으로 진행한 ConfirmDialog 토큰화와 충돌 1건(danger 색)은 main 선택(status-critical)으로 통일. 나머지 raw 모달 22곳은 점진 확산. lint/tsc/build 통과

## 2026-07-21 · 사용자 제보 — 전역 뒤로가기 부재 (D-029)

- 신규 1 · 해결 0.5 · 수행 ux-ui-designer
- 진단: 모달 히스토리 미연동(popstate 0건)·back 버튼 36개 중 navigate(-1) 2개·필터 URL 저장 10/63페이지. 1차 처리: 사이드바에 전역 뒤로가기 버튼 추가(history.state.idx 기반, 홈 fallback). 모달-히스토리 연동은 후속. lint/tsc/build 통과

## 2026-07-24 · 사용자 제보 — Settings 서비스 정보구조 (D-030)

- 신규 1 · 해결 1 · 수행 ux-ui-designer
- ①탭 개칭(LAKE 타입→관리 서비스) ②PEP/APP 도메인 재편(PEP=인프라 10종·APP=사용자서비스 4카테고리, 멱등 마이그레이션) — PR #525 머지. ③최상위 "서비스" 탭을 "관리 서비스" 내부 서브탭(서비스 타입/서비스 카탈로그)으로 이동. backend 테스트 순서의존 버그(pgvector)도 함께 수정. 전 게이트 통과

## 2026-07-24 · R-4 잔여 부분완료 항목 마무리 (D-015·D-023·D-025·D-028)

- 신규 0 · 해결 4 · 수행 ux-ui-designer
- 접근성/반응형 잔여분 완결: CheckHistoryHeatmap 상시 범례(색+라벨) 추가(D-015), K8sManage DetailDrawer 에 useModalA11y(Escape·포커스트랩·role=dialog) 적용(D-023), K8sAllocation 노드 카드 그리드 `minmax(min(220px,100%),1fr)`+가로 스크롤(D-025), K8sAllocation hover 툴팁(StatTooltip/PodScheduleCalc)을 button+group-focus-within 으로 키보드/터치 접근화(D-028). 네 항목 모두 완료 처리. lint/tsc/build 통과

## 2026-07-24 · R-4 잔여 로딩/반응형 항목 마무리 (D-017·D-019)

- 신규 0 · 해결 2 · 수행 ux-ui-designer
- 로딩 skeleton 구조화 — PlatformStatusMatrix 텍스트→매트릭스 구조 skeleton, WorkItemBoard 칸반→실제 5컬럼(헤더+카드) skeleton, HealthHero skeleton rounded-2xl→rounded-md(D-017). 반응형/a11y — HomePage work 모드 xl 미만 이중 스크롤 해소(그리드 높이 채움 xl 한정+패널 min-h), OpsCheckConsole 테이블 overflow-x-auto 래핑, WIP ⚠ 이모지→AlertTriangle(aria-label) 2곳+Kanban WIP 배지 고정팔레트→status 토큰(D-019). 두 항목 완료 처리. lint/tsc/build 통과

## 2026-07-24 · K8s상세관리·일일점검 로딩 skeleton (D-027)

- 신규 0 · 해결 1 · 수행 ux-ui-designer
- K8sManage 에 공용 Skeleton 기반 `RowsSkeleton`(헤더 그리드 아래 행 자리표시) 신설 후 리소스/Nodes/Pods/Helm/CRD(목록·오브젝트) 패널 로더 교체, 개요 패널은 3-스탯 카드 skeleton, DailyCheckReview AI 리뷰 로더는 텍스트 라인 skeleton. 텍스트 "불러오는 중…"→구조 skeleton 으로 레이아웃 시프트 감소. 항목 완료 처리. lint/tsc/build 통과

## 2026-07-24 · 모달 접근성 확산 1차 (D-026)

- 신규 0 · 해결 0.3 · 수행 ux-ui-designer
- 폼/다이얼로그형 전용 모달 8종(AddLakeServiceModal·AddServiceInstanceModal·ProjectFormModal·ClusterUpdateDiffDialog·ImageDistributeDialog·PlaybookLogDialog·CreateBatchJobWizard·BatchJobSlideOver overlay)에 useModalA11y 적용 + role/aria-modal/aria-labelledby 부여, 수동 Escape effect 통합 제거. useModalA11y 사용 파일 38→46. 남은 fixed inset-0 다수는 드롭다운/팝오버/터미널로 모달 아님. 잔여 페이지형 모달·SidePane 은 다음 라운드. lint/tsc/build 통과

## 2026-07-24 · 모달 접근성 확산 2차 — D-026 완료

- 신규 0 · 해결 0.7 · 수행 ux-ui-designer
- 페이지형/공용 모달 12종(Sprints 2·Users 2·InfraTopology 폼+삭제확인·Settings 클러스터/관리서버·NodeSpec HostFacts·MindMap NodeEditor·LakeServiceTypeManager·ServiceCategoryManager·공용 SidePane)에 useModalA11y 적용. SidePane 은 disableEscape 존중 래핑. InfraTopology 삭제확인의 red 고정팔레트도 status 토큰화. useModalA11y 사용 파일 46→55, 남은 fixed inset-0 16곳은 전부 비모달(드롭다운/팝오버/터미널/Dialog 프리미티브) 확인 → D-026 완료. lint/tsc/build 통과


## 2026-07-25 · 클러스터 정보 수정 — 상태·동작 마무리 (D-037·D-038·D-039) → **화면 백로그 소진**

- 신규 0 · 해결 3 · 수행 ux-ui-designer
- 미저장 이탈 확인(ConfirmDialog + beforeunload)·저장 성공 toast, 탭 `?tab=` URL 영속화(`replace:true` 로 히스토리 미적재), `hydrated` boolean→`hydratedId` 로 클러스터 전환 시 재하이드레이션. D-031~D-040 전 항목 완료로 이 화면 백로그 소진. 한계 명시: 선언형 BrowserRouter 라 `useBlocker` 불가 → 앱 내 링크 이동은 미차단. lint/tsc/build 통과

## 2026-07-25 · 클러스터 정보 수정 — 디자인 시스템·접근성·문서 처리 (D-034·D-035·D-036·D-040)

- 신규 0 · 해결 4 · 수행 ux-ui-designer
- 표현·접근성 계열 일괄 처리. 고정 팔레트 4섹션→categorical `chart-1~4` 토큰(스캔 8건→0), 수제 카드→`MacCard`+입력 `rounded-xl`/그룹박스 `rounded-md`+shadcn `Button`(`rounded-lg` 잔여 0), 탭 WAI-ARIA(tablist/tab/tabpanel·roving tabindex·←/→·Home/End)+에러 `role="alert"`+`text-[10.5px]`→`text-xs`(임의 폰트 0). SCREENS.md 의 Coroot 오기재 3곳 제거 + 이번 라운드 화면 구조 현행화. lint/tsc/build 통과

## 2026-07-25 · 클러스터 정보 수정 — 기능 버그 3건 처리 (D-031·D-032·D-033)

- 신규 0 · 해결 3 · 수행 ux-ui-designer
- 3차 라운드 중 심각도 높음 3건을 한 배치로 수정(같은 파일·상호 연관). ①빈 입력 `undefined`→`null` 24필드(타입도 `| null`) — 값 해제가 실제로 저장됨 ②로딩/조회실패/미발견 3분기 + skeleton — 입력 유실·저장 무반응 제거 ③`formatApiError` + 형식 검증 15필드(인라인 오류·오류 탭 자동 전환). 사전 검증: 인터셉터가 `null` 보존, 대상 컬럼 전부 nullable, 검증 규칙이 기존 `parseCidrRange` 와 동일 형식. lint/tsc/build 통과

## 2026-07-25 · R-4 3차 라운드 — 클러스터 정보 수정(`/cluster-manage/:id/edit`) 정성 리뷰 (D-031~D-040)

- 신규 10 · 해결 0 · 수행 ux-ui-designer
- 사용자 요청 점검. 화면 코드(433행) + 백엔드 `update_cluster`/`ClusterUpdate` 스키마 대조로 **확인된 기능 버그 3건(높음)**: ①빈 값 저장 불가(undefined 직렬화 × `exclude_unset=True`) ②로딩 미처리로 입력 유실·저장 무반응 ③실패 사유 은폐+검증 부재. 그 외 고정 팔레트 8곳(다크 전용 톤 포함)·MacCard/라운딩 이탈·탭 ARIA 전무·이탈 경고 없음·탭 URL 미저장·`hydrated` 클러스터 미반응(잠재)·SCREENS.md Coroot 기술 오류(코드 0건). 코드 변경 없음 — 등재만

## 2026-07-29 · R-4 4차 표현·접근성·잔여 처리 (D-049~D-053) → **화면 백로그 완전 소진**

- 신규 0 · 해결 5 · 수행 claude-code
- ①고정 팔레트 **115건→0건** — `STATUS_STYLE`→`status-*`, `OVERLAP_COLORS`/`IpGroupRow` ACCENT/bond·BGP·버전 배지→categorical `chart-*`, 미사용 `OPERATION_LEVELS`/`LEVEL_BADGE` 제거, 공용 `NodeNicsCollectModal` 포함. 라이트 전용 톤(`cyan-700`/`amber-700`)·다크 전용 톤(`*-400`) 혼재 해소 ②`MacCard` 0건→3곳(필터 패널·표 컨테이너·로딩 skeleton),
  `ClusterCard` `rounded-md`+`mac-shadow` ③`DoubleScrollX` 에 `bodyClassName` prop 신설 → 표 본문 `max-h`+`thead sticky`(inset shadow 로 구분선), 헤더 `flex-wrap`, 전 `td` `overflow-hidden`+이름/호스트명 `truncate`(리사이즈 안전), 카드 그리드 `min()` ④편집·드래그 진입점 `focus-visible` 노출, 아이콘 버튼 `aria-label` 9개(클러스터명 포함), 그룹헤더 이모지→`Globe`/`Tag`+텍스트 ⑤필터/뷰 `?q&level&sort&group&view` URL 영속화, CIDR 옥텟 검증+배지 문구 정정, 사문 inline width 제거,
  `EmptyState`+CTA 3종. lint/tsc/build·docs-sync 통과. 범위 밖 이월: `useOperationLevels.COLOR_BADGE`(전 화면 공용)

## 2026-07-29 · R-4 4차 잔여 기능 버그 처리 (D-045·D-046·D-047) → **기능 버그 백로그 소진**

- 신규 0 · 해결 3 · 수행 claude-code
- ①정렬-드래그 정합 — 드래그를 수동 정렬에서만 활성, **테이블 뷰 행 드래그 신설**(DndContext+그룹별 SortableContext, 이름 셀 그립), seq fallback `?? 1000` 통일 ②이름 표준화 모달 초기화 effect 를 닫힘 시 리셋+열림 중 편집 보존 머지로 재구성(30초 폴링 리셋 제거) ③auto-update 를 per-cluster `Set`/`Map<AbortController>` 로 — 동시 수집·개별 중지, 열린 diff 다이얼로그를 다른 클러스터 응답이 덮지 않음(toast 안내). 행/카드 prop `autoUpdatingId`→`autoUpdating: boolean`. lint/tsc/build 통과

## 2026-07-29 · R-4 4차 기능 버그 일괄 처리 (D-041~D-044·D-048)

- 신규 0 · 해결 5 · 수행 claude-code
- 높음 5건 한 배치 수정. ①인라인 편집 빈 값 `null` 전송(5필드, 타입 `ClusterManageUpdate` 반영) ②저장 실패 토스트(호출부 처리 — Settings 인라인 에러와 이중 고지 방지)+커스텀 셀 try/catch·`beginEdit` draft 초기화 ③목록 로딩/실패/0건 3분기(skeleton·`formatApiError`+재시도) ④드래그 순서를 전체 clusters 기준 `arrayMove` 로 재구성(가려진 클러스터 자리 보존) ⑤삭제 `ConfirmDialog`(danger·연쇄 범위 명시)+일괄 수집 확인/진행률 n/N/재클릭 중단/결과 4분기 토스트. lint/tsc/build 통과(backend 무변경 — pytest 는 CI)

## 2026-07-29 · R-4 5차 라운드 — 홈 모드 분기·전역 네비게이션 IA 감사 (D-054~D-060)

- 신규 7 · 해결 0 · 수행 claude-code
- 사용자 제보("모드 분기가 혼란") 기반. 클릭 수 실측: 동일 모드 내 2클릭 vs 교차 모드 4클릭, 지식 라우트 8개 도달 불가(고아). 원칙 평가: 3-click(교차 모드·지식 위반)·Hick's(클러스터 flyout 20항목)·정보 냄새(반대 모드 단서 0)·일관성(로고 3역할·레일 동작 2종). 개선안 3개 비교 후 B안(사이드바 통합+홈 탭) 권장. 코드 변경 없음 — 등재만

## 2026-07-29 · R-4 4차 라운드 — 클러스터 관리 목록(`/cluster-manage`) 레이아웃·버그 정성 리뷰 (D-041~D-053)

- 신규 13 · 해결 0 · 수행 claude-code
- 사용자 요청("레이아웃 점검 및 버그 audit"). 페이지(687행)+`components/cluster-manage/*`(11개) 를 백엔드 `reorder_clusters`/`update_cluster`·`useCluster(s)` 훅·api 인터셉터와 대조. **확인된 기능 버그 7건**: ①인라인 편집 값 해제 불가(D-031 동일 클래스 잔존) ②저장 실패 무고지+커스텀 셀 stale draft ③로딩/실패를 "클러스터 없음" 으로 위장 ④필터 중 드래그 시 부분 seq 재할당으로 순서 오염 ⑤정렬 모드와 드래그 불일치 ⑥이름 표준화 모달이 30초 폴링마다 입력 초기화 ⑦동시 auto-update 레이스. 그 외 삭제 native confirm·일괄수집 무확인/무취소,
  고정 팔레트 115곳(다크·라이트 전용 톤 혼재), MacCard 0건, 헤더 no-wrap·thead 비고정·셀 클리핑 부재, 편집셀 키보드 미접근. 코드 변경 없음 — 등재만

## 2026-08-05 · R-4 5차 라운드 처리 (D-054~D-057·D-060) + PEP/APP 서비스 완전 삭제

- 신규 0 · 해결 4.5 · 수행 claude-code
- 사용자 요청("메인 UI 설계 개선"). **D-054**: `GROUPS.modes`(게이팅) → `GROUPS.domain`(배치만 결정)으로 전환, work 도메인(협업/문서 관리)을 신규 전역 `AppTopBar.tsx` 로 이동, `Sidebar.visibleGroups` 는 `domain==='platform'` 만 필터해 게이팅 완전 제거 — 두 도메인이 항상 동시에 보임. **D-055**: `handleHomeClick` 을 위치 무관 `navigate('/')` 단일 동작으로 단순화, 홈 화면 선택은 `HomePage.tsx` 의 라벨 있는 세그먼트 탭(`role=tablist`)으로 대체. **D-056**:
  `authStore.setSession()` 의 `setMode('work')` 강제 리셋 제거, `homeStore` 를 `mode`→`homeTab`/`pep:homeMode`→`pep:homeTab` 로 개명(구 키 1회 마이그레이션). D-057 은 `/k8s-logs` 편입만 부분 처리(잔여: `/jira-import`). **D-060 부분**: `useCheckMatrixFailureCount()`(신규, `useCheckMatrixGrid()` 와 쿼리키 공유) 로 "점검 실패" KPI 필 추가 + 플랫폼 탭 배지(위험 클러스터+점검 실패 합계, 0건 숨김) — 잔여는 즐겨찾기/최근 방문(4단계 예정). 부수 정리:
  PEP/APP 서비스(과거 사이드바 "PEP 서비스"/"APP 서비스" 그룹, `/services`·`/pep-services`·`/app-services`)가 문서 관리 그룹과 기능 중복이라 프론트+백엔드 완전 삭제(업무 관리 "관련 서비스" 태그 포함) — LAKE 서비스·Settings 관리 서비스는 별개 인프라라 무영향. 전역 상단바 도입에 따라 `index.css` 에 `--topbar-h` + `.app-min-h-screen`/`.app-h-screen`/`.app-max-h-screen` 유틸리티 신설, 60여 개 페이지의 `min-h-screen`/`h-screen` 을 기계적으로 치환(Login/ChangePassword/팝업 라우트는 제외).
  lint/tsc/build/pytest(신규 실패 0) 통과, Playwright 로 4테마·다크모드·홈 탭 전환·KPI 클릭·키보드 내비게이션 수동 검증

## 2026-08-05 · R-4 5차 라운드 D-060 잔여 처리 — 홈 개인화 (기본 탭·즐겨찾기·최근 방문)

- 신규 0 · 해결 2 · 수행 claude-code
- 사용자 요청("메인 UI 설계 개선" 4단계). **D-060 완료**: 신규 `GET/PUT /api/v1/me/home-prefs`(`home_prefs.py`, `user_settings` 재사용이라 스키마 변경 없음)로 기본 홈 탭 저장 — 로그인 후 최초 1회 서버값을 `homeStore` 에 반영, 탭 변경 시 500ms 디바운스 저장(Settings "화면 UI 설정" 탭에 선택기 추가). 즐겨찾기(`pinnedPaths`, `useFavorites`)는 `AppTopBar`★ 드롭다운과 사이드바 최상단 "즐겨찾기" 레일 아이콘 두 진입점이 공용 `FavoritesFlyoutBody` 를 공유, `NavFlyout.FlyoutLink` 에 hover 시 별 토글 버튼 추가.
  최근 방문은 기기 로컬 `recentPathsStore`(최대 5개, `App.tsx` 의 `RouteAccessGate` 가 라우트 진입마다 기록). 부수 수정: 2단계에서 `Sidebar` 홈 아이콘이 이미 단일화됐는데 `SettingsPage` 가 여전히 업무/플랫폼 2행으로 남아있던 드리프트를 1행으로 정리. Playwright 로 즐겨찾기 토글(상단바+사이드바)·최근 방문 노출·기본 홈 탭 저장 후 재로그인 반영을 수동 검증(폰트 CDN 이 샌드박스에서 unreachable 이라 `networkidle`/스크린샷이 `document.fonts.ready` 대기로 멈추는 환경 문제를 발견해 Google Fonts 요청을 라우트 차단하고 `waitUntil:'load'` 로 우회).
  lint/tsc/build/pytest 통과

## 2026-08-05 · R-4 5차 라운드 잔여 D-057~D-059 처리 + 사이드바 flyout 호버 오픈

- 신규 0 · 해결 1.5 · 수행 claude-code
- 사용자 요청("잔야 작업 확인" 후 "한번에 처리"). **D-057 완료**: 마지막 고아 라우트였던 `/jira-import` 를 `navConfig.ts` 의 `collab`(협업) 그룹에 편입 — 5차 라운드 D-054~D-060 전 항목 완료. **D-058 완료**: `Sidebar.renderFlyoutBody` 가 `cluster` 그룹(20여 항목)만 `CLUSTER_FLYOUT_SECTIONS`(모니터링/콘솔/점검/관리) 로 재배열해서 렌더 — `GROUPS.cluster.paths` 는 그대로 두고 표시만 나누며, 섹션 목록에서 누락된 경로는 "기타" 섹션으로 떨어져 조용히 숨지 않는다. **D-059 완료**: `RailIconButton` 에 `hasFlyout` prop 추가,
  하위 경로 2개 이상인 아이콘에 점 인디케이터를 붙여 즉시 이동 아이콘과 구분(②서비스 도메인 분산 문제는 PEP/APP 서비스 삭제로 이미 자연 해소). **추가 요청**: 메인 사이드바에서 클릭해야 열리던 flyout(그룹/즐겨찾기/Your Island) 을 마우스를 올리기만 해도 열리도록(hover-intent) 변경 — 레일을 스쳐 지나가는 오탐을 막는 150ms 오픈 지연, 아이콘→패널 이동 중 hover 가 끊겨도 안 닫히도록 200ms 닫기 지연(패널 쪽 `FlyoutShell.onMouseEnter` 가 취소), 여러 flyout 이 동시에 열리지 않도록 새로 열 때 나머지를 먼저 닫는 로직을 추가했다. 클릭은 기존처럼 즉시 토글되며 동작이 바뀌지 않는다.
  `NavFlyout.tsx` 의 `FlyoutShell` 에 `onMouseEnter`/`onMouseLeave` passthrough 를 추가해 사이드바가 hover 취소/재예약을 걸 수 있게 했다. lint/tsc/build 통과

## 2026-08-06 · 상단바 협업/문서 관리 hover 오픈 + 사이드바 중복 툴팁 제거

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 제보("사이드바는 hover 로 잘 열리는데 상단바 협업/문서관리는 안 됨, 사이드바는 flyout 옆에 안 써도 되는 hover 박스가 같이 뜬다"). **상단바 hover 오픈**: `AppTopBar.tsx` 의 협업/문서 관리 드롭다운·즐겨찾기 버튼에 사이드바와 동일한 hover-intent(150ms 오픈/200ms 닫기)를 추가했으나, 처음엔 열리자마자 바로 닫히는 버그가 재현됐다 — 원인이 사이드바 때와 달랐다. 사이드바는 click-outside 캐처(`fixed inset-0`)가 레일(`<aside>`)과 **형제** 관계라 z-index 숫자 비교가 성립했지만,
  `AppTopBar` 의 캐처는 `<header>` **내부의 자식**으로 렌더돼 포지션 없는(`position: static`) 버튼들과 같은 스태킹 컨텍스트에서 경쟁 — 포지션 있는 캐처가 z-index 값과 무관하게 항상 위에 그려져 hover 중이던 버튼이 즉시 `mouseleave` 로 판정됐다. 버튼이 속한 행(날짜/그룹 버튼·즐겨찾기)에 `relative z-10` 을, 캐처엔 `z-0` 을 줘서 해결(같은 "hover 로 연 flyout 이 바로 닫힘" 증상이라도 스태킹 맥락이 다르면 처방도 다르다는 걸 확인). **사이드바 중복 툴팁 제거**: `RailIconButton` 이 `hasFlyout` 인 아이콘엔 hover 시 이름만 뜨는 툴팁을 더 이상 띄우지 않는다 —
  flyout 자체가 헤더에 라벨을 보여줘 툴팁과 겹쳐 보이던 문제. flyout 이 없는 아이콘(테마 토글 등)은 기존처럼 툴팁만 뜬다. Frontend: `components/layout/{AppTopBar,Sidebar}.tsx`. Playwright 로 상단바 hover 오픈(그룹 간 전환·패널 위 유지·클릭 토글)과 사이드바 툴팁 미노출을 수동 검증. lint/tsc/build 통과

## 2026-09-08 · R-4 6차 라운드 — 점검 체계 IA(매트릭스 중심 재편) 감사 (D-061~D-068)

- 신규 8 · 해결 0 · 수행 claude-code
- 사용자 3라운드 피드백("Deep Check/Addon 의미 확인" → "매트릭스가 첫 화면이어야" → "점검 방식 대신 실행 기술로 명명 + 등록·수정·테스트·운영적용·로그·히스토리") 기반. `PlatformStatusMatrix.tsx`·`CheckMatrixItemFormModal.tsx`·`CheckMatrixCellDetailModal.tsx`·`check_matrix_service.py`·`deep_checkers/*.py`·`checkers/*.py`·`batch_job.py`·`playbook.py`·`ops_check_service.py`·`homeStore.ts` 대조. 발견: 매트릭스가 홈 탭에 숨어있고 네비게이션에 없음(D-061),
  "Deep Check/Addon" 용어가 화면마다 다르게 노출되고 실행 기술이 뒤섞여 있음(D-062, etcd 4소스·4기술 중복 등), 드릴다운 링크 0건(D-063), 저장 전 테스트 API 는 있으나 매트릭스가 안 씀(D-064), cron 이 3곳 분산+클러스터 오버라이드 자동생성 없음(D-065), 배치잡/플레이북이 매트릭스·운영점검 콘솔에 실제 항목으로 안 옴(D-066), `Cluster.status` writer 2곳 덮어쓰기+심층점검 미반영(D-067), 애드온 등록 템플릿 type 불일치 버그(D-068). 설계안(그림 5종: 드릴다운 3단·명명 2축·라이프사이클 6단계·아키텍처·사용자 플로우)을 Artifact 로 발행. 코드 변경 없음 — 등재만

## 2026-09-09 · R-4 6차 라운드 로드맵 1단계 구현 (D-061 완료, D-062·D-063 부분)

- 신규 0 · 해결 1.5 · 수행 claude-code
- 사용자 승인("매트릭스 재편 로드맵 1단계"). **exec_tech 선언**: `DeepCheckTypeSpec.exec_tech` 필드 신설(기본 `k8s_api`) + 커스텀·하이브리드 등 11개 check_type 에 실제 기술 명시(kubectl/http/snapshot/promql), `list_check_types()` 직렬화에도 포함. addon 은 `checkers/__init__.py` 에 `EXEC_TECH` 매핑 신설(SDK 5종 `k8s_api`, HTTP 3종 `http`).
  `check_matrix_service._resolve_exec_tech()` 가 4개 source_type(core_bundle→`k8s_api`/manual→`manual`/deep_check→registry 조회/addon→`EXEC_TECH` 조회) 을 해석해 `_item_to_dict()` 출력에 `exec_tech` 추가(axios 인터셉터가 `execTech` 로 자동 변환, 스키마 변경 없음). **프론트**: `CheckMatrixItem.execTech` 타입 추가, 신규 `ExecTechBadge.tsx`(9개 코드 아이콘+한글 라벨,
  lucide-react Hexagon/Terminal/Globe/Activity/Camera/TerminalSquare/Code2/Workflow/Hand) 로 `PlatformStatusMatrix.tsx` 의 "핵심/Deep/Addon/수동" `SourceBadge` 를 완전히 교체. 매트릭스 헤더의 클러스터명을 클릭 가능한 링크로 바꿔 기존 `/ops-checks/:clusterId` 로 드릴다운(신규 `/clusters/:id` 는 3단계 예정). `homeStore.loadHomeTab()` 기본값 `work`→`platform` — 로그인 직후 플랫폼 현황 탭이 먼저 보임. 검증: 백엔드 import 스모크 테스트 + pytest 818건 collect(0 에러)
  + 관련 유닛 테스트 40건 통과(Postgres 미기동 샌드박스라 DB 의존 테스트는 CI 확인 필요), 프론트 lint/tsc/build 통과, docs-sync 통과.

## 2026-09-09 · R-4 6차 라운드 로드맵 2단계 구현 (D-064·D-068 완료, D-065 부분)

- 신규 0 · 해결 3 · 수행 claude-code
- 사용자 요청("계속 후속 작업 진행"). **저장 전 테스트(B3)**: `check_matrix_service.list_catalog()`(신규, `GET /check-matrix/exec-techs`) — deep_check(REGISTRY)·addon(CHECKER_REGISTRY)·manual 을 실행기술별로 합친 카탈로그, 프론트 하드코딩 목록 제거. `preview_item()`(신규, `POST /check-matrix/items/preview`) — deep_check 는 `DeepCheckService.run_check_type_once(persist=False)`,
  addon 은 신규 `HealthChecker.preview_addon_check()`(세션에 추가하지 않는 transient `Addon` 인스턴스로 기존 `_dispatch()` 재사용) — 아무것도 저장하지 않고 1회 실행. 신규 커스텀 deep_check(`seed_default=False`) 등록 시 글로벌 정의가 없으면 `ensure_deep_check_definition()` 이 마법사 입력값으로 자동 생성(`ItemIn.thresholds/params` 신규 필드, `CheckMatrixItem` 컬럼 아님) — 이미 정의가 있으면(시드된 기본 타입 포함) 손대지 않는다. **copy-on-write(B4)**: `update_source_config()` —
  해석된 deep_check 정의가 글로벌이면 저장 직전 클러스터 전용 사본을 만들어 그 위에 편집 적용(원본 글로벌 무변경), 응답에 `copied_from_global` 추가. `CheckMatrixRunbookPanel` 사전 경고("전 클러스터 적용")를 사후 안내("자동으로 클러스터 전용 사본 생성됨")로 교체. **등록 마법사(F2)**: `CheckMatrixItemFormModal` 을 신규 항목은 실행기술→종류→세부정보→값 설정→테스트→적용 6단계 마법사(`RegisterItemWizard`)로, 기존 항목 수정은 기존 단일 폼(`EditItemForm`)을 유지하되 하드코딩 `ADDON_TYPE_OPTIONS`/`useCheckTypes()` 를 카탈로그 API 로 교체 —
  라디오 문구에서도 "Deep Check/Addon" 잔재 제거. **D-068**: 실제 애드온 등록 화면(`AddAddonModal.tsx`)이 처음부터 자체 `ADDON_TEMPLATES`(CHECKER_REGISTRY 키와 일치)를 썼고 `addons.config.ts`/`AddonConfig` 는 어디서도 import 되지 않는 죽은 코드였음을 확인 — 삭제로 처리. 검증: 백엔드 import 스모크 + `list_catalog()` 무DB 실행(28건: deep_check 19·addon 8·manual 1) + pytest 관련 유닛 28건 통과(Postgres 미기동이라 DB 의존 테스트는 CI 확인 필요), 프론트 lint/tsc/build 통과, docs-sync 통과.

## 2026-09-09 · R-4 6차 라운드 로드맵 3단계 구현 (D-067·D-068 완료, D-063 부분 갱신)

- 신규 0 · 해결 4 · 수행 claude-code
- 사용자 요청("3단계 진행해줘"). **단일 롤업(B5)**: 신규 `services/cluster_status_service.py::recompute(db, cluster_id)` — ①최신 `DailyCheckLog` 가 pending(미연결)이면 다른 신호와 무관하게 전체 pending 으로 선제 종료 ②애드온은 opt-in 없이 항상 반영, 개별 pending 은 warning 으로 승격(예전 `HealthChecker.run_check()` 규칙 이관) ③심층 점검은 `DeepCheckDefinition.affects_cluster_status=True`(신규 컬럼, 기본 false)인 정의만 반영하고 그 결과가 pending 이면 "미판정"으로 집계 제외(애드온과 다른 규칙 — 노이즈 방지).
  `critical>warning>healthy` 우선순위로 집계해 `with_for_update()` 로 1회 기록하고 원인 목록(contributors)을 반환. `DailyChecker.run_daily_check()`/`HealthChecker.run_check()`/`HealthChecker.run_single_addon_check()`/`DeepCheckService.run_for_cluster()`·`run_definition_once(persist=True)` 다섯 곳 모두 `Cluster.status` 직접 대입을 지우고 자기 도메인 결과를 flush 한 뒤 이 함수만 호출하도록 배선(세션이 `autoflush=False` 라 flush 누락 시 recompute 가 방금 쓴 값을 못 봄에
  유의) — `run_check_type_once`(정의 없는 ad-hoc 실행)는 opt-in 판정 대상이 없어 의도적으로 제외. `GET /clusters/{id}/status-breakdown`(신규, `routers/clusters.py`) 신설, `build_grid().clusters[]` 에 `status` 추가. 신규 `tests/test_cluster_status_service.py` 10건(pending 선제 종료, 애드온/심층 pending 처리 차이, 클러스터 전용/글로벌 정의 우선순위, 우선순위 등). **정의 폼**: `DeepCheckDefinitionForm` 에 "클러스터 종합 상태에 반영" 토글(`affects_cluster_status`,
  `DefinitionIn`/`Out` 스키마 추가) — 정의 복제/토글 재구성 호출부(`DeepCheckDefinitionList`/`DeepCheckSettings`) 도 필드 보존하도록 갱신. **/clusters/:id(F3)**: `OpsCheckConsolePage.tsx` 의 카탈로그·실행·로그 UI 를 `components/ops-check/ClusterOpsCheckPanel.tsx` 로 추출해 신규 `pages/ClusterDetailPage.tsx`(종합 상태+원인 카드 추가)와 공유 — `/ops-checks/:clusterId` 는 레거시 링크 호환을 위해 유지(내용은 같은 패널).
  `PlatformStatusMatrix` 의 클러스터명 링크를 `/ops-checks`→`/clusters` 로 전환, `ClusterCronBadge` 는 `coreHealth`(core_bundle 셀 상태만) 대신 롤업 `cluster.status` 사용. 대시보드 "Cluster Status" 카드에 롤업 상태+대표 원인 1줄+"클러스터 상세로" 링크. `navConfig.ts`/`Sidebar.tsx`(`CLUSTER_FLYOUT_SECTIONS`)/`panelRegistry.ts`(아일랜드 임베드)에 `/clusters` 등록. 검증: 백엔드 import 스모크 + pytest 828건 collect(0 에러, 신규 10건 포함)
  + 관련 유닛 40건 통과(Postgres 미기동이라 recompute() 자체 DB 테스트는 CI 확인 필요), 프론트 lint/tsc/build 통과, docs-sync 통과.

## 2026-09-10 · R-4 7차 라운드 — Main UI 상용화 진단 (앱 셸·홈·로그인, D-069~D-082) + 2회차 정량 재집계

- 신규 14 · 해결 0 · 수행 claude-code
- 사용자 요청("Main UI 상용화를 위한 UX/UI 개선 요청 진단"). **코드 변경 없음 — 등재만.** 셸 핵심부(NavFlyout·툴팁)의 `zinc-*` 고정 팔레트 57건이 1회차 grep 패턴(`gray-*`) 누락으로 미검출돼 있던 것을 발견해 지표 신설. 우선순위 P0(D-069/070/071/081/075) → P1(D-073/080/082/079/077) → P2(D-074/076/072/078). 로드맵 R-6(i18n)·R-7(세션/SSO) 신설

## 2026-09-10 · R-4 7차 라운드 P0 처리 (D-069/070/071/075/081)

- 신규 0 · 해결 5 · 수행 claude-code
- 사용자 요청("P0 5건 처리해줘"). 브랜드 통일+버전 표기, 테마 FOUC 제거(index.html 선적용 스크립트), 셸 flyout/툴팁 토큰화(layout 폴더 zinc/amber 0건), `usePageTitle` 라우트별 탭 제목, 레거시 Header 삭제. lint/tsc/build·docs-sync 게이트 통과

## 2026-09-10 · 사용자 제보 — 배치잡 즉시 실행 우회 버그 + 매트릭스/실행 방식 탭 UX 개선 (D-083~D-085)

- 신규 3 · 해결 3 · 수행 claude-code
- 사용자 제보("batchjob 수행을 껐는데 k8s cluster job 이 실행되는 것 같다" + "K8S BATCHJOB 켜고 끄는 기능을 명확하게" + "점검 항목 늘어나도 한눈에" + "실행 단계 재생 클릭시 색표현 안되는 버그, 스크롤 없이 한눈에"). AskUserQuestion 으로 두 가지 사용자 결정 확보: ①매트릭스 그룹핑은 "컴포넌트/영역별 그룹핑+접기"(위험만 자동 펼침) ②배치잡 "비활성화"의 의미는 "앞으로 새 실행만 막음"(이미 뜬 K8s 리소스는 안 건드림). 같은 날 별도로 진행된 R-4 7차 라운드(위 두 행, D-069~D-082)와 ID 대역이 겹쳐 이 세 항목은 D-083~D-085 로 재번호. **D-083(완료)**:
  `POST /batch-jobs/{id}/run` 에 `enabled` 가드 추가(스케줄 디스패처·일괄 실행은 이미 지키고 있었음), `BatchJobRow`/`BatchJobSlideOver.RunForm` 도 동일 가드+`PowerOff` 배지+사유별 툴팁. **D-084(완료)**: `PlatformStatusMatrix` 행을 category 기준 그룹(K8s/네트워크/스토리지/OS/앱)으로 묶어 접기/펼치기 + 그룹 헤더 정상·경고·위험 카운트 배지, 위험/경고 있는 그룹만 기본 자동 펼침(이후 사용자 선택은 `localStorage` 유지), 기존 페이지네이션(화면당 표시 행 수)은 이 그룹 접기로 대체. **D-085(완료)**:
  `CheckMatrixRunbookPanel` 의 `steps={running ? undefined : ...}` 억제 제거(백엔드가 이미 실행 중 단계를 `running` 으로 채워 2초 폴링 중이었음) + 대상/최근수행 1행·명령/설정 2열 레이아웃 재배치(탭 전용 모달 폭 `max-w-4xl`, 목록별 `max-h-72` 내부 스크롤 캡). 검증: 신규 `tests/test_batch_job_run_endpoint_guard.py`(DB-free) 통과, pytest 829건 collect(0 에러) + 관련 배치잡 유닛 27건 통과(Postgres 미기동이라 DB 의존 10건은 CI 확인 필요), 프론트 lint/tsc/build 통과, docs-sync 통과.

## 2026-09-12 · R-4 7차 라운드 P1 처리 (D-073/077/080/082 완료, D-079 프론트 부분)

- 신규 0 · 해결 5 · 수행 claude-code
- 사용자 요청("계속 진행"). 커맨드 팔레트(⌘K, 자체 구현·의존 추가 없음), flyout 키보드 메뉴 규약(`FlyoutShell autoFocus/returnFocusTo`, `FlyoutAction` 신설), `useCanOperate` 로 매트릭스 쓰기 버튼 viewer 비활성+사유, 세션 만료 경고·사유·returnTo(`useSessionExpiryWatch`), 레일 하단 사용자/도움말 flyout 재편(로그아웃 확인, 버그 로그 admin 전용, 테마 1클릭). lint/tsc/build·docs-sync 게이트 통과. 백엔드 변경 없음

## 2026-09-14 · P1 후속 — 코드 리뷰 반영: flyout 상호배타·전환 포커스

- 신규 0 · 해결 0 · 수행 claude-code
- 자동 리뷰(Codex)가 PR #692 에서 지적한 P2 버그 2건 처리. ①그룹/즐겨찾기/Your Island/도움말·지원/사용자 메뉴 flyout 을 클릭으로 열 때 다른 flyout 이 열려 있으면 안 닫히던 것 — 각 클릭 핸들러가 여는 것 전에 `closeAllFlyouts()` 호출로 통일(같은 아이콘 재클릭 토글-닫기는 유지). ②같은 `FlyoutShell` 인스턴스가 열린 채로 다른 그룹으로 전환될 때 `autoFocus` 값 자체는 안 바뀌어 포커스가 새 메뉴 첫 항목으로 안 옮겨가던 것 — 포커스 effect 의존성에 `anchorRect` 추가. lint/tsc/build 통과

## 2026-09-15 · D-066 처리 — 배치잡/플레이북 점검 매트릭스 카탈로그 편입

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청(남은 미완료 개별 항목 중 D-066 선택). `CheckMatrixSourceType`에 `batch_job`/`playbook` 추가(`source_ref`=이름, addon.type 과 동일한 논리 키→클러스터별 인스턴스 해석 패턴) — `check_matrix_service.py`(카탈로그/실행/exec_tech 해석)·`check_matrix_runbook.py`(명령 노출)·`check_matrix.py` 라우터(검증) 전부 지원. `OpsCheckService` 도 동일 확장(프론트 `SOURCE_LABEL`/`OpsCheckSource` 는 이미 4-way 로 준비돼 있었고 백엔드만 미구현이었음 — 조사로 확인).
  신규 `PlaybookRun` 테이블 + `playbook_service.py`(라우터·매트릭스 실행 로직 통합) + `GET /playbooks/{id}/runs` 이력 API + `PlaybookLogDialog` "이전 실행 이력" 표(이전엔 `last_result` 1행 덮어쓰기뿐이라 실행마다 과거 기록 소실). "테스트"(미리보기) 단계는 안전을 위해 SSH/Ansible 을 실제로 돌리지 않음(운영 스크립트라 부작용 가능). PostgreSQL `checkmatrixsourcetype` enum 신규 값은 `ALTER TYPE ... ADD VALUE IF NOT EXISTS` 로 구버전 DB 보강(`statusenum 'pending'` 과 동일 패턴).
  `docs/CHECK_MATRIX_GUIDE.md` §2.3(신설)·§8 DB구조 갱신. 검증: 로컬 Postgres 16(+pgvector) 기동해 신규 테스트 18건(`test_check_matrix_batch_job_playbook.py`) + 기존 전체 839건 = 857건 전부 통과, 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-15 · R-4 6차 라운드 로드맵 4단계 — 항목 상세(`/checks/:itemId`) 신설 (D-063·D-065 완료, D-062 잔여)

- 신규 0 · 해결 3 · 수행 claude-code
- 사용자 요청("중요부분부터 모두 진행" — 잔여 백로그 중 높음 등급부터). 신규 `GET /check-matrix/items/{item_id}/detail`(`check_matrix_service.item_detail()` — 항목의 클러스터별 cron/최근 결과 lean 조회) + `GET /deep-check/definitions?check_type=`(신규 필터 — cluster_id 없이 글로벌+전 클러스터 오버라이드 조회). 프론트 신규 `pages/CheckItemDetailPage.tsx`(`/checks/:itemId`) — 탭 6개(정의·테스트·적용·실행방식·로그·히스토리): **정의**(deep_check 만 —
  글로벌 기본값 `DeepCheckDefinitionForm` + 클러스터별 오버라이드 목록, "전용으로 분리"/"글로벌로 복귀"는 기존 `DeepCheckSettings` 의 `duplicateToCluster` 와 동일한 copy-on-write 패턴), **테스트**(`POST /check-matrix/items/preview` 재사용), **적용**(전 클러스터 cron 표 — 셀 상세 모달·클러스터 열 배지 두 곳의 cron 편집을 흡수, D-065), **실행방식**(`CheckMatrixRunbookPanel` 재사용), **로그**(`CheckMatrixRunList` itemId 전용 필터, 클러스터 무관), **히스토리**(신규 추출 `CheckMatrixHistoryPanel` —
  `CheckMatrixCellDetailModal` 의 차트+변경이력 섹션을 공유 컴포넌트로 분리해 모달도 함께 리팩터). `PlatformStatusMatrix.tsx` 의 항목명(plain span)을 클릭 가능한 버튼으로 바꿔 `/checks/:itemId` 드릴다운(D-063 완료). `DeepCheckDefinitionForm` 에 `hideScheduleCron` prop 신설 — 세 번째 cron 저장소(정의별 단독 cron)를 이 화면에서 숨기되 기존 값은 보존, `/daily-check/settings`(전 항목 브라우징용으로 유지)에는 그대로 노출. D-062 잔여(콘솔/DailyCheckReview 배지 통일, 대상 중복 표시)는 이번 범위 밖. 검증:
  백엔드 신규 테스트 5건(`test_check_matrix_item_detail.py`) + 전체 862건 통과, 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-15 · D-074 1단계 — NAV_MAP 라벨 한국어 통일 (i18n 로드맵 R-6 착수)

- 신규 0 · 해결 0.5 · 수행 claude-code
- 사용자 요청("중요부분부터 모두 진행" 연속). `navConfig.ts` `NAV_MAP` 의 영문 기본 라벨 7개(`Your Island`·`Playbooks`·`Work To Do`·`Batch Jobs`·`Observability`·`Settings`·`Cilium BPF Trace`)와 `홈 (Today)` 를 한국어로 통일, `K8S`/`K8s` 표기 혼재 4곳(`/k8s-manage`·`/k8s-allocation`·`/node-labels`·`/node-images`)을 `K8s` 로 통일(`/k8s-events` 는 이미 올바른 표기였음). 같은 문구를 쓰던 페이지 본문 `<h1>`/안내문 7곳도 함께 맞춰 사이드바-본문 라벨 불일치를 없앴다.
  `Cilium`/`BPF`/`Jira`/`Excel`/`CIDR`/`WBS`/`LAKE`/`DevOps` 등 이미 프로젝트 전반에서 고유명사·약어로 일관 사용 중인 용어는 그대로 뒀다 — 무분별한 한국어 강제 치환이 아니라 "메뉴에서 영문 단어 하나로 툭 튀는" 항목만 골랐다. `docs/SCREENS.md`/`CODE_MAP.md` 의 화면 섹션 헤딩(화면 식별자, 예: "Batch Jobs")은 그대로 유지 — 코드 UI 문구와는 별개다. `NavMenuManager` 사용자 오버라이드가 있는 배포는 이 변경의 영향을 받지 않는다(기본값만 변경). 2단계(셸 i18n 키 추출)는 착수하지 않음 — R-6 로 이월. lint/tsc/build/docs-sync 통과,
  백엔드 무변경(pytest 대상 없음)

## 2026-09-15 · D-062 배지 통일 처리 — 콘솔/DailyCheckReview 구현 용어 제거

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("중요부분부터 모두 진행" 연속). `ops_check_service.py` 에 `_deep_check_exec_tech`/`_addon_exec_tech`/`_batch_job_exec_tech` 신설 — `build_catalog()` 4개 소스 모두 `exec_tech` 계산(배치잡은 매트릭스처럼 이름으로 추정하지 않고 이미 로드된 인스턴스로 정확 판정). `CatalogItem`(라우터 스키마) · `OpsCheckCatalogItem`(프론트 타입) 에 `execTech` 추가. `ClusterOpsCheckPanel.tsx`(`/ops-checks`·`/clusters/:id` 공유) 가 구현 세부 4-way `SOURCE_LABEL`(점검/애드온/SSH/Ansible)
  대신 매트릭스와 동일한 `ExecTechBadge` 렌더(exec_tech 없는 예외 상황만 옛 라벨 폴백). `DailyCheckReview` 헤더 버튼 "Daily Check 실행"/"Deep Check 실행" → "기본 점검 실행"/"심층 점검 실행", `DeepCheckGrid` 카드 제목 "Deep Check 결과" → "심층 점검 결과". 대상 중복 표시(같은 컴포넌트를 여러 실행기술이 중복 점검 중임을 보여주는 기능)는 "같은 대상"을 판정할 공식 스키마 필드가 없어 별도 설계가 필요 — 이번 범위 제외, D-062 잔여로 유지. 검증: 백엔드 신규 테스트 1건 + 전체 863건 통과, 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-15 · D-072 처리 — 테마 스와치 미리보기 + Settings 테마 갤러리

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("중요부분부터 모두 진행" 연속). 신규 `lib/themeSwatches.ts` — `index.css` 각 테마 블록(bg/primary/secondary)의 HSL 값을 정적 스냅샷으로 보관(CSS 변수가 `html.<theme>` 클래스 스코프라 비활성 테마를 살아있게 미리보기할 방법이 없어 채택). `Sidebar.tsx` 사용자 메뉴의 컬러 테마 7종이 제네릭 아이콘 대신 실제 대표 색 원(`THEME_SWATCH_ICON`, `ComponentType` 팩토리를 모듈 스코프에서 한 번만 호출해 매 렌더 재생성/깜빡임 방지)을 보여준다. 신규 `components/settings/ThemeGallery.tsx` —
  Settings ▸ 화면 UI 설정 탭에 10종(컬러 9 + system, 미니 배경/보조/강조 칩 카드) 카탈로그, 클릭 시 사용자 메뉴와 같은 `useThemeStore.setTheme` 로 즉시 적용. 인라인 `style={{backgroundColor: hsl(...)}}` 는 비활성 테마 색을 미리보기하는 유일한 방법이라 DESIGN_SYSTEM.md 의 "인라인 스타일 금지" 예외(차트 토큰과 동일 사유)로 처리. 검증: 프론트 lint/tsc/build 통과(백엔드 무변경)

## 2026-09-15 · D-078 처리 — 홈 KPI 필 동작 일관성

- 신규 0 · 해결 0.5 · 수행 claude-code
- 사용자 요청("중요부분부터 모두 진행" 연속). `HomePage.tsx` 의 `KpiPill` — 라우트 이동(`Link`, 4개)과 같은 화면 탭 전환(`onSelect`, "점검 실패" 1개)이 시각적으로 구분되지 않던 것에 `onSelect` 형 전용 `ChevronDown` 아이콘 + 안내 `title` 을 추가. URL 쿼리(`/?tab=platform`) 통일은 채택하지 않았다 — 홈 탭 선택이 `home_prefs`(서버)/localStorage 로 기기 간 영속되는 기존 구조가 있어, URL 쿼리와 저장된 기본값 중 뭐가 우선인지 새로 정의해야 하는 범위 확장이라 이번엔 저비용 구분 표식 쪽을 택했다.
  "다음 일정" 필은 `upcomingTask.id` 가 있으면 `/tasks-mgmt/${id}`(기존 `WorkItemDetailPage` 라우트) 로 바로 가고 없으면 `/tasks-mgmt` 로 폴백 — 예전엔 있어도 항상 목록으로만 갔다. 검증: 프론트 lint/tsc/build 통과(백엔드 무변경)

## 2026-09-15 · D-076 처리 — 지원 뷰포트 선언 + 상단바 축약

- 신규 0 · 해결 1.5 · 수행 claude-code
- 사용자 요청("076" — D-076 지정). 조사(Explore 서브에이전트)로 확인: `Sidebar` 56px 고정은 문제 아님(작은 레일이라), 진짜 문제는 `AppTopBar` 업무 nav 가 `overflow-x-auto` 로 아무 시각 신호 없이 잘리는 것과, 지원 폭을 선언한 곳이 아예 없다는 것. `AppTopBar.tsx`: 기존 그룹 버튼 `<nav>` 를 `hidden lg:flex` 로, `lg:hidden` 전용 `Menu` 트리거 1개 + 병합 flyout(두 그룹 섹션 헤더 + `FlyoutLink` 평면 목록, 새 컴포넌트 없이 기존 `FlyoutShell`/`FlyoutLink` 재사용) 추가 —
  `moreOpen` state 를 `closeAllFlyouts`/pathname 변경/Esc 핸들러에도 배선. 신규 `ViewportSupportBanner.tsx` — `matchMedia('(max-width: 1023px)')`(`BatchJobsPage.tsx` 의 `OVERLAY_BREAKPOINT` 패턴 재사용) + `sessionStorage` 세션당 1회 닫기, `PageStyleProvider.tsx` 최상단(사이드바 바깥, 전 라우트 공통 마운트)에 일반 flex 자식으로 배치 — `fixed`/`sticky` 를 안 써서 `--topbar-h`/`.app-h-screen` 수식(≈60개 파일이 의존)을 하나도 안 건드린다는 게 이 배치의 핵심.
  `DESIGN_SYSTEM.md` §12.10 신설 — ≥1280 정식/1024~1279 축약/<1024 미지원 3단계 표, "검증 매트릭스가 없다"는 원 지적에 대한 답이기도 함. `HomePage` 그리드 `xl:` 2열 전환과 KPI 필 `flex-wrap` 접힘은 이미 "안 잘리고 접히는" 정상 동작이라 그대로 뒀다(백로그 처방이 배너+메뉴 접기 두 가지로 명시돼 있어 범위를 거기 맞춤). `SidePane minWidth=420` 은 드래그 하한일 뿐 실제 렌더는 `min(100vw, width)` 라 이미 안전함을 조사로 확인, 조치 불필요. 검증: 프론트 lint/tsc/build 통과(백엔드 무변경)

## 2026-09-15 · D-018 재조사 — 완료(재확인)로 정정, shadcn 전환은 미채택

- 신규 0 · 해결 0 · 수행 claude-code
- 사용자 요청("잔여작업" — 백로그 마지막 항목). `ClusterOpsCheckPanel.tsx` 상세 모달을 다시 읽어보니 원 지적(Escape·포커스트랩·`role=dialog` 없음)은 2026-07-24 "모달 접근성 확산 2차"(D-026) 라운드에서 `useModalA11y`(+`historyClose:true`) 적용으로 이미 해소돼 있었다 — 이번 라운드는 새 코드 변경이 아니라 상태 오기재 정정. 남은 "shadcn `Dialog` 로 교체" 부분은 실제로 진행하기 전에 `useModalA11y` 적용 파일 전수(80여 곳)를 grep 으로 확인했는데, 이 모달은 그 80여 곳과 완전히 동일한 표준 패턴을 쓰고 있어 "이 화면만" 버그가 있는 게 아니라 앱 전체가 쓰는 패턴이었다.
  `components/ui/dialog.tsx`(Base UI `Dialog`) 는 포커스트랩/Escape 는 내장하지만 `historyClose`(뒤로가기로 모달만 닫기, `useModalA11y` 의 hash-push 방식) 상당 기능이 없어, 이 모달 하나만 교체하면 ①80여 개 모달과 시각·행동 일관성이 깨지고 ②뒤로가기 UX 가 조용히 퇴행할 위험이 있었다 — 코드를 안 바꾸는 게 더 안전한 선택이라 판단해 미채택. 전면 shadcn 전환(Dialog 포함 5종)은 이미 로드맵 R-2 로 별도 추적 중(진행 중)이라 중복 백로그 항목을 만들지 않고 D-018 을 완료(재확인)으로 닫는다. 검증: 코드 변경 없음(DESIGN.md 만 수정)

## 2026-09-17 · Main UI 간소화 — 사이드바 opt-in 앱 카탈로그 + 홈 KPI 스트립 제거

- 신규 0 · 해결 2 · 수행 claude-code
- 사용자 요청("SIDEBAR 아이콘으로 너무 많은 기능이 있어서 다 빼고 SAAS 형태로 사용자가 필요한 것만 추가해서 등록하는 형태로 변경" + "mAIN UI에서 2번째 행 정보 제거"). `AskUserQuestion` 3문항으로 방향 확정: ①방식 = 신규 "앱 추가" 온보딩형(즐겨찾기 재활용 아닌 카드형 카탈로그) ②고정 항목 없음 = 관리자 전용 system 그룹·뒤로가기까지 전부 opt-in ③신규 사용자 기본값 = 완전히 빈 레일 + "+" 버튼만. 후속 메시지로 범위 한정: "시스템/운영 관련은 왼쪽, 업무·문서·지식 관리는 이름 옆(상단바)"이라는 기존 도메인 배치 구조는 그대로 두고, 상단바(협업/문서 관리, 2개뿐)는 이번 opt-in 대상에서 제외. **사이드바**:
  신규 `components/layout/sidebarApps.ts`(설치 가능 카탈로그 — GROUPS 의 platform/system 도메인 8개 + "back") + `AddSidebarAppDialog.tsx`(shadcn `Dialog`, 카드 그리드 + 설치/설치됨 토글, `system` 카드는 admin 전용). `Sidebar.tsx` 의 고정 `visibleGroups`/`systemGroup` 렌더링을 `HomePrefs.installed_apps`(신규 필드, 기존 `home_prefs` 엔드포인트 재사용 — 새 라우터 없음) 기반 순서 렌더로 교체, 레일 끝에 "+" `RailIconButton`. 홈(로고)만 유일한 비-opt-in 예외 —
  전부 제거해도 "/" 로 돌아올 방법은 남겨야 하므로 항상 클릭 가능, "뒤로가기"는 반대로 opt-in 대상(기본 미설치)이자 홈 경로에선 설치돼 있어도 숨김. **기존 계정 이관**: `backend/app/main.py::_backfill_installed_sidebar_apps()` — 부팅 1회(app_settings sentinel) 모든 기존 사용자를 전체 설치 상태로 이관해 개편 직후 레일이 갑자기 비어 보이지 않게 하고, 이 마이그레이션 이후 생성되는 계정만 `HomePrefs` 기본값(빈 리스트)이 자연히 적용돼 빈 레일로 시작 — Playwright 로 신규 계정(빈 레일+카탈로그+설치/해제/뒤로가기 홈에서 숨김) 과 기존 admin 계정(전체 설치·system 카드 노출)
  양쪽을 직접 로그인해 스크린샷으로 검증. `DESIGN_SYSTEM.md` §12.11 신설. **홈 KPI 스트립 제거**: `HomePage.tsx` 최상단에 있던 KPI 스트립(나의 아일랜드 진입 필 + 내 할일/미해결 이슈/위험 클러스터/점검 실패/다음 일정 5종 필) 통째로 삭제 — 이제 세그먼트 탭(업무 현황/플랫폼 현황)이 화면 최상단, 위험 신호는 플랫폼 탭 배지 하나로 압축. 부수 정리로 `KpiPill`/`IslandPill`/`nextDueTask` 등 죽은 컴포넌트·`useHomeWorkItems`/`useToday`/`isMyDueTodo`/`assigneeNames`/`parseUTC` 등 이제 안 쓰는 훅·유틸 import 제거(`useClusters()` 호출 자체는
  clusterStore 공유 부수효과 때문에 유지) — 아일랜드 진입점은 사이드바 푸터 아이콘 하나로 수렴(예전엔 홈 KPI 필과 2곳). 검증: 백엔드 신규 테스트 7건(`test_home_prefs.py` 3건 + `test_installed_sidebar_apps_backfill.py` 4건, 마이그레이션의 무이관/부분이관/전체이관/멱등 4개 계약 각각 커버) + 전체 948건 통과, 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-17 · Main UI 간소화 후속 — 상단바도 opt-in + leaf 단위 설치 전환 + flyout 반투명 버그 수정

- 신규 0 · 해결 3 · 수행 claude-code
- 사용자 요청 3건. **①상단바도 opt-in**: "이름 옆 상단 협업(→업무 관리로 개명)·문서관리·나만의 아일랜드(즐겨찾기)도 제거하고 개인이 추가하는 방식으로" — 바로 전 라운드에서 "상단바는 대상 아님"으로 명시적으로 뺐던 범위를 사용자가 직접 확장 지시. `navConfig.ts` `collab` 그룹 라벨 "협업"→"업무 관리". **②leaf 단위 설치**: "앱 추가할때는 가장 하위 메뉴 기준으로" — 그룹 전체(예: "클러스터" 1장에 18개 하위 화면 flyout)가 아니라 leaf 페이지 하나하나가 설치 단위가 되도록 카탈로그 자체를 재설계. **③flyout 가독성**: "마우스 오버시 생기는 박스가 반투명처럼 나와서 겹쳐보임" —
  원인은 `tailwind.config.js` 에 `popover` 색상 토큰 매핑이 아예 없어 `bg-popover`/`text-popover-foreground` 가 미인식 클래스로 조용히 무시되고 배경이 실제로는 완전 투명이었던 것(`index.css` 의 `--popover` 변수 자체는 있었으나 tailwind 색상 목록에 연결이 안 돼 있었음) — `popover` 매핑 추가로 해결. **구현**: 그룹 단위 `sidebarApps.ts`/`AddSidebarAppDialog.tsx` 를 leaf 단위 `installableApps.ts`(`GROUPS.paths` 를 펼쳐 leaf 카탈로그 생성 + `back`/`favorites`/`island` 특수 항목 +
  `sidebarAppSections()`/`topbarAppSections()`) + 공용 `AddAppDialog.tsx`(그룹 섹션 헤더 + 카드 그리드)로 전면 재작성. `Sidebar.tsx` 는 그룹 flyout 렌더링(`renderFlyoutBody`/`CLUSTER_FLYOUT_SECTIONS`/`toggleGroup`)을 전부 걷어내고 leaf 직행 링크로 교체, 즐겨찾기(★)·Your Island 상시노출 버튼도 제거(상단바 opt-in 으로 이관). `AppTopBar.tsx` 는 `WORK_GROUPS` 상시노출 대신 opt-in 설치 leaf + "+" 버튼으로 교체,
  즐겨찾기/Your Island 를 opt-in 특수 항목(`favorites`/`island`)으로 이식(flyout 은 그대로 `FavoritesFlyoutBody`/아일랜드 목록 재사용). **기존 계정 이관 2단계**: `_backfill_installed_sidebar_apps()`(1단계, 기존 그대로 보존 — 이미 실행된 배포에 영향 없음) 뒤에 신규 `_migrate_installed_apps_to_leaf_paths()`(2단계, sentinel `installed_apps_leaf_migration_v2`, `_seed_initial_admin` 보다 먼저) 추가 — 1단계가 남긴 그룹 id(cluster/server/... —
  이제 `INSTALLABLE_APPS` 에 없어 방치하면 조용히 사라짐)를 leaf 경로로 치환하고, 상단바 업무 도메인(업무 관리·문서 관리 leaf + 즐겨찾기 + Your Island, 전부 예전엔 상시노출)을 이 마이그레이션 시점 존재하던 계정에 grandfather 로 추가. 로컬 실제 부팅으로 검증(admin: 그룹 8개 → leaf 41개 전개 + 업무 도메인 grandfather, newbie: 부분 설치(cluster+server+back)만 leaf 로 정확히 전개) + Playwright 로 사이드바/상단바 카탈로그 다이얼로그 섹션 구성·설치 토글(18→17)·좁은 화면 "메뉴" 접기·flyout 불투명 배경 전부 스크린샷 확인.
  `DESIGN_SYSTEM.md` §12.11 전면 개정. 검증: 백엔드 신규 테스트 5건(`test_installed_apps_leaf_migration.py`, grandfather/치환/미이관/멱등 계약 커버) + 전체 972건 통과, 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-18 · Main UI 간소화 3차 후속 — 상단바 기본 노출을 "업무 관리" 하나로 축소

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("이름 옆 상단 아이콘 분리 확인했는데 업무 관리만 기본으로 나오게하고 나머지는 개인별 add-on 방식으로 개선"). 직전 라운드(PR #704)에서 상단바를 opt-in 으로 전환했지만, 기존 계정은 2단계 이관(grandfather)으로 업무 관리 그룹 8개 leaf + 문서 관리 그룹 7개 leaf + 즐겨찾기 + Your Island 가 전부 설치된 채였다 — 메커니즘은 opt-in 이어도 기본 상태 자체가 여전히 북적였다는 지적. `HomePrefs.installed_apps` 스키마 기본값을 빈 리스트에서 `["/tasks-mgmt"]`("업무 관리")로 변경 — 사이드바(platform/system 도메인)는 이 leaf 가 안 걸리니 그대로 빈 레일,
  상단바(work 도메인)만 "업무 관리" 하나로 시작한다. 신규 `main.py::_prune_topbar_apps_to_default()`(3단계 이관, sentinel `installed_apps_topbar_default_v3`, `_seed_initial_admin` 보다 먼저) — 2단계가 grandfather 로 채워준 상단바 항목에서 `/tasks-mgmt` 만 남기고 나머지(업무 관리 그룹의 다른 leaf 7개·문서 관리 leaf 7개·즐겨찾기·Your Island)를 제거, 사이드바 설치 항목은 그대로 둔다.
  v1/v2 는 "빠짐없이 이관"하는 덧셈 마이그레이션이었지만 이번엔 반대로 **뺄셈**이라 이 시점에 사용자가 이미 직접 추가해 둔 항목까지 구분 없이 함께 제거되는 트레이드오프가 있음을 코드 주석과 문서에 명시. 로컬 실제 부팅으로 검증(admin/newbie 계정 모두 상단바가 "업무 관리" 하나로, 사이드바 leaf 는 그대로 보존됨을 DB 조회로 확인) + Playwright 스크린샷으로 상단바가 "업무 관리" + "+" 버튼만 남았음을 확인. `DESIGN_SYSTEM.md` §12.11 갱신(3단계 이관으로). 검증: 백엔드 신규 테스트 4건(`test_prune_topbar_apps_to_default.py`, 프루닝/무영향/미이관/멱등 계약 커버) + 전체 976건 통과,
  프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-29 · D-062 잔여 처리 — 대상 중복 표시(`target_key`)

- 신규 0 · 해결 2 · 수행 claude-code
- 사용자 요청("D-062 잔여 처리"). `check_matrix_items.target_key`(자유 문자열, `category` 와 동일한 UI-First 철학) 신설 — `source_type`/`source_ref` 가 달라도 실제로 같은 컴포넌트(예: etcd)를 가리키면 같은 값을 준다. `check_matrix_service._target_duplicate_map()` 이 활성 행을 `target_key` 로 묶어 **exec_tech 가 2종 이상 섞일 때만** 중복으로 판정(같은 대상이라도 실행기술이 전부 같으면 — 예: 수동 입력 2개 — 경고하지 않아 오탐을 피한다),
  `build_grid()`/`item_detail()` 이 `target_key`/`target_duplicate_count`/`target_peers` 를 노출. 시드/backfill 은 실제로 겹치는 것이 확인된 조합만 기본값으로 채운다(`etcd_defrag`+`etcd-leader`→`etcd`, `node_pressure`/`node_health`+`node-check`→`node`, `coredns_health`→`coredns`, `cert_expiry`→`certificate`) — 추측성 매칭은 신뢰를 깎으므로 보수적으로 유지, 나머지는 운영자가 화면에서 채운다. 프론트:
  `CheckMatrixItemFormModal`(등록 마법사 + 수정 폼 둘 다)에 `category` 옆 자유 입력+datalist(`TARGET_SUGGESTIONS`) 필드 추가, 신규 `TargetDuplicateBadge.tsx` 를 `PlatformStatusMatrix`/`CheckItemDetailPage` 에서 `ExecTechBadge` 옆에 렌더(호버 시 "N개 실행기술 중복" + 동료 행 이름 툴팁). `ops_check_service`(`/ops-checks` 콘솔)는 `DeepCheckDefinition`/`Addon` 을 직접 읽어 `CheckMatrixItem` 을 거치지 않으므로 이번 범위 밖(후속 과제로 남김). 검증:
  백엔드 신규 테스트 6건(`test_check_matrix_target_dedup.py`) + 전체 pytest collect 1156건 0 에러(로컬 Postgres 미기동이라 collect-only, CI 에서 실행 확인 필요), 프론트 lint/tsc/build 통과, docs-sync 통과

## 2026-09-29 · R-4 8차 라운드 — 인프라 토폴로지·서비스 토폴로지·Pod 병목 (`/infra-topology` · `/service-topology` · `/pod-bottleneck(/:id)`, 화면별 서브에이전트 3 + 정량 grep + 핵심 주장 코드 재확인)

- 신규 15 (D-086~D-100) · 해결 0 · 수행 claude-code
- 사용자 선택("다음 작업" → 8차 감사). **높음 8건**: 인프라 409 객체 detail 크래시(D-086)·역할 게이팅 부재+헤더 스코프만 검사(D-087)·동작 결과 폐기/삭제 실패 무표시(D-088)·실행 버튼 로그 규칙 위반 3화면(D-089)·서비스 토폴로지 viewer/타 테넌트 변경 가능(D-090)·삭제 확인 부재+드래그→클릭 버그(D-091)·그래프/NodeCard 키보드 불가(D-092)·Pod 병목 권한/삭제 무반응(D-093). 공통 패턴: 세 화면 모두 `useCanOperate` 미사용, 서버 역할 검사는 Pod 병목만 정상. 코드 변경 없음 — 등재만

## 2026-09-30 · D-087·D-090 처리 — 인프라/서비스 토폴로지 변경 동작 역할·테넌트 게이팅 (`infra_nodes.py`, `service_topology.py`, `InfraTopologyPage`, `ServiceTopologyPage`, `NodeDetailPanel`)

- 신규 0 · 해결 2 · 수행 claude-code
- 사용자 요청("다음 작업" — 8차 등재 후 처리 라운드, 보안 항목부터). 변경 엔드포인트 10개 전부 `require_operator` 게이트 확인(라우트 테이블 정적 검사) + `link_id`/`node_id` 경로는 소유 클러스터로 테넌트 판정. 검증: 프론트 lint/tsc/build 통과, 신규 백엔드 테스트 7건(`test_topology_write_gating.py`)은 로컬 Postgres 부재로 collect 만 확인 — CI 확인 필요

## 2026-09-30 · D-086·D-088·D-093 처리 — 조용한 실패 정리 (`InfraTopologyPage`, `PodBottleneckPage`, `PodBottleneckDetailPage`)

- 신규 0 · 해결 3 · 수행 claude-code
- 사용자 요청("다음 작업" — 8차 등재 후 처리 라운드, 무반응·크래시 항목). 신규 훅·컴포넌트 없이 기존 `formatApiError`·`useCanOperate` 재사용. 로그 규칙(D-089)은 백엔드 스트리밍이 필요해 별도. 검증: 프론트 lint/tsc/build 통과(백엔드 무변경)

## 2026-10-02 · D-091 처리·D-092 부분 처리 — 서비스 토폴로지 삭제 확인·드래그 click 버그·키보드 접근성 (`ServiceTopologyPage`, `TopologyCanvas`, `NodeDetailPanel`, `InfraTopologyPage` NodeCard)

- 신규 0 · 해결 4 · 수행 claude-code
- 사용자 요청("다음 작업"). 프론트 전용 — 백엔드 무변경. 브라우저 수동 확인은 못 함(샌드박스에 클러스터 없음), lint·tsc·build 로 검증. 표 대체 뷰·3D 접근성은 D-092 잔여

## 2026-10-07 · D-094·D-100 처리 — 화면 상태 리셋·인프라 노드 값 정합 (`InfraTopologyPage`, `ServiceTopologyPage`, `TopologyCanvas`, `PodBottleneckPage`, `routers/infra_nodes.py`, `schemas/infra_node.py`)

- 신규 0 · 해결 2 · 수행 claude-code
- 사용자 요청("다음 작업"). 백엔드 변경 포함(스키마 정규화·첫 노드만 프리필·NOT NULL null 무시·빈 문자열 정리 마이그레이션) + 신규 테스트 5건. 브라우저 수동 확인은 못 함

## 2026-10-07 · D-089 부분 처리 — 실행 버튼 실시간 로그 (`RunLogPanel`/`useRunLog`/`useLogPref`/`lib/sse.ts`, `/pod-bottleneck/run/stream`)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("다음 작업"). Pod 병목은 서버 SSE, 인프라·서비스 토폴로지는 응답 단위 기록. 신규 테스트 `test_bottleneck_run_stream.py` 3건. 공용 표준 `DESIGN_SYSTEM.md` §12.9.1

## 2026-10-07 · D-095·D-096·D-097·D-098 처리 — 토폴로지·Pod 병목 접근성·색/모션·토큰·라운딩 (`InfraTopologyPage`, `ServiceTopologyPage`, `TopologyCanvas`, `Topology3D`, `NodeDetailPanel`, `topologyShared`, 토폴로지 다이얼로그, `NodeVerifyModal`, `PodBottleneck*`, `pod-bottleneck/*`)

- 신규 0 · 해결 4 · 수행 claude-code
- 사용자 요청("다음 작업"). 프론트 전용. 신규 `usePrefersReducedMotion`·`edgeStyleToken`·`statusGlyph`·`BOTTLENECK_STATUS_META`. 남은 8차 항목: D-099, D-089 잔여, D-092 잔여

## 2026-10-08 · D-099 처리 — 정보과밀·표시 정확성 (`InfraTopologyPage`, `ServiceTopologyPage`, `TopologyCanvas`, `PodBottleneckDetailPage`)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("다음 작업"). 프론트 전용. 8차 라운드 잔여: D-089(인프라 동기화 서버 스트리밍)·D-092(표 대체 뷰·3D 접근성)

## 2026-10-08 · D-089 잔여 처리 — 인프라 K8s 동기화·노드 검증 서버 SSE 스트리밍 (`infra_nodes.py` `/sync/{cluster_id}/stream`·`/{id}/verify/stream`, 딥체커 `on_step` 훅, `InfraTopologyPage`, `NodeVerifyModal`)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("다음 작업"). 신규 테스트 `test_infra_node_sync_stream.py` 8건. 8차 라운드 잔여: D-092(표 대체 뷰·3D 접근성)

## 2026-10-08 · D-092 잔여 처리 — 서비스 토폴로지 표 대체 뷰·3D 접근성 (`TopologyTable` 신규, `Topology3D`, `ServiceTopologyPage`)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("다음 작업"). 프론트 전용. 8차 라운드(D-086~D-100) 전 항목 완료. 브라우저 수동 확인은 못 함(샌드박스에 클러스터 없음), lint·tsc·build 로 검증

## 2026-10-08 · R-4 9차 라운드 — 관측·장애 대응 (`/alerts` · `/k8s-events` · `/incident-analysis`, 화면별 서브에이전트 3 + 정량 grep + 핵심 주장 코드 재확인) + 3회차 정량 재집계

- 신규 16 (D-101~D-116) · 해결 0 · 수행 claude-code
- 사용자 요청("다음 작업" — 8차 소진 후 미감사 화면). **높음 10건**: 이벤트 ingest `cluster_id=None` 으로 클러스터 필터·격리 무력(D-101)·이벤트 삭제 권한/범위 부재(D-102)·알람 ack/ack-all/삭제/분석 테넌트 부재(D-103)·조회 실패를 "없음"으로(D-104)·`hasRole` 숨김/사유 없는 비활성(D-105)·담당자 쉼표 소거(D-106)·`<tr onClick>` 키보드 불가(D-107)·실행 로그 규칙 4버튼(D-108)·분석 30초 타임아웃·실패 무표시(D-109)·대상 바꿔도 이전 로그로 분석(D-110). 공통 패턴: 단건 id 엔드포인트가 테넌트 범위를 안 본다(경로에 `cluster_id` 없음).
  정량 지표 "페이지 `<select>` 0건" 오기 정정(3건). 코드 변경 없음 — 등재만

## 2026-10-08 · R-4 9차 처리 1 — D-101·D-102·D-103 (이벤트 클러스터 귀속·삭제 권한, 알람 단건/일괄 테넌트 범위)

- 신규 0 · 해결 3 · 수행 claude-code
- 사용자 요청("다음 작업"). 서버 권한·격리 우선. 신규 테스트 `test_events_alerts_tenant_scope.py` 7건. 공용 `user_notify.restrict_to_cluster_viewers`(알림 팬아웃 테넌트 필터)

## 2026-10-12 · 점검 매트릭스 상용화 전면 재검토 (홈 ▸ 플랫폼 현황 매트릭스 · 셀 상세 · 등록 마법사 · 항목 상세 `/checks/:itemId` + 백엔드 실행·권한·스케줄러, 영역별 서브에이전트 4 감사)

- 신규 약 100 · 해결 P0·P1 전량 · 수행 claude-code
- 사용자 요청("상용화 불가 판정 — 전면 재검토"). UX 핵심 반영: 범례 줄·결과 신선도(흐림)·최근 실행 실패 표식·실행 중 스피너, 클러스터 열 상태 점/주기 배지 분리, 실행 버튼 범위 텍스트화(「▶ 전체」/「▶ 전 클러스터」), 공용 `CronInput`(즉시 검증·사람 말·다음 실행), 셀 상세 탭 어휘 통일(값 입력/추이·이력/실행 주기/실행 계획/실행 기록), 모든 실행 → 실시간 실행 로그(`useRunFeedback`·자동 열기 설정), 등록 마법사 3단계, `ConfirmDialog` Enter 이중 발화 제거·`busy`. 잔여 P2 는 `docs/03-analysis/check-matrix-commercial-review.md` 「남은 백로그」.

## 2026-10-13 · R-4 10차 라운드 — AI 개발티 조합 수준 전수 감사 (`frontend/src` 전수, 서브에이전트 3축 + 정량 grep + 핵심 주장 10건 재확인) + 4회차 정량 재집계 + DESIGN_SYSTEM §12.12 조합 규칙 신설

- 신규 18 (D-117~D-134) · 해결 0 · 수행 claude-code
- 사용자 질문("AI 개발티 이해하나") → 감사 선택. **높음 6건**: 페이지 헤더 표준 부재(D-117)·KPI 타일 복붙(D-118)·정상 과잉 채색(D-119)·장식 팔레트 lint 사각(D-120)·실행 버튼 로그 12건(D-128)·깨진 CTA/낡은 안내(D-129). 중간 9·낮음 3. 코드 변경 없음, 스크린샷은 샌드박스에 클러스터가 없어 미수행(절차는 보고서 §재검증). 상세 `docs/03-analysis/ai-look-audit-2026-10.md`

## 2026-10-13 · R-4 10차 Phase 1 처리 1 — D-129 (깨진 CTA·낡은 안내·레거시 nav·배치잡 리다이렉트)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("D-129 부터 Phase 1 시작"). 프론트 전용, lint·tsc·build 통과. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-13 · R-4 10차 Phase 1 처리 2 — D-117 1차 (`PageHeader` 신설 + 20페이지 이관: 아이콘 타일·뒤로가기 pill·text-3xl 문서형 전량)

- 신규 0 · 해결 0 (D-117 진행중) · 수행 claude-code
- 잔여 B 패턴 약 25페이지·h1 없는 11페이지는 다음 트랜치. lint·tsc·build 통과

## 2026-10-13 · R-4 10차 Phase 1 처리 3 — D-118 1차 (`StatTile` 신설 + 5페이지 이관, Settings KPI 제거, HealthHero 0 중립)

- 신규 0 · 해결 0 (D-118 진행중) · 수행 claude-code
- 잔여 8곳은 다음 트랜치. lint·tsc·build 통과

## 2026-10-13 · R-4 10차 Phase 1 처리 4 — D-124 1차 (`SelectClusterEmptyState`·`LoadingState` 프리셋, 22페이지 공용 EmptyState 전환, 로딩 문구 통일)

- 신규 0 · 해결 0 (D-124 진행중) · 수행 claude-code
- 공용 사용 페이지 10→29. lint·tsc·build 통과

## 2026-10-13 · R-4 10차 Phase 1 처리 5 — D-127 1차 (구 브랜드·영어 제목·K8S·`중...`·Settings→설정·체크/할 일/Pod·generic 제목)

- 신규 0 · 해결 0 (D-127 진행중) · 수행 claude-code
- 잔여는 토스트 어미·빈 값 기호·파드/체크 본문. lint·tsc·build·docs-sync 통과

## 2026-10-13 · R-4 10차 Phase 1 처리 6 — D-120 (장식 팔레트 lint 확장 + 61파일 래칫 allowlist)

- 신규 0 · 해결 0 (D-120 진행중) · 수행 claude-code
- 신규 코드 차단은 즉시 효력, 기존 파일 이관은 후속. **Phase 1 1차 트랜치 종료** — D-129 완료, D-117/118/124/127/120 진행중

## 2026-10-14 · R-4 10차 Phase 1 2차 트랜치 — D-117·D-118·D-124·D-127 완료, D-120 allowlist 61→31 (서브에이전트 5묶음 파일 소유권 분할 + 메인 용어 sweep)

- 신규 0 · 해결 4 (D-117·D-118·D-124·D-127) · 수행 claude-code
- 사용자 요청("진행"). 화면 h1 전부 PageHeader(예외 4), 로컬 KPI 0, 공용 빈 상태 52/72, 토스트 "~됨" 87곳·빈 값 "—" 140곳. lint·tsc·build 통과. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-14 · R-4 10차 Phase 2 — D-119·D-121·D-125·D-126·D-132 완료 (Step 0 공용 기준 + 서브에이전트 5묶음 파일 소유권 분할) + 회귀 방지 lint(`FX_RE`·`EYEBROW_RE`) + D-120 allowlist 31→23

- 신규 0 · 해결 5 · 수행 claude-code
- 사용자 선택("Phase 2 전체"). `status-healthy` 559→141(예외 3종), 아이브로우 201→2, 비모달 blur 23→0, `text-[hsl(var(--status` 51→0, UI 이모지 → 데이터만. lint·tsc·build 통과, lint 프로브 5/5. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-14 · R-4 10차 Phase 3 — D-122·D-123·D-128·D-130·D-131·D-133·D-134 완료 (Step 0 공용 기준: MacCard 슬롯·PageShell·runLogged/pollIntoRunLog·시스템 폰트·nav 재편 + 서브에이전트 6묶음 파일 소유권 분할) + 회귀 lint `WIDTH_RE`, 아이브로우 예외 제거, D-120 allowlist 23→21

- 신규 1 (D-135) · 해결 7 · 수행 claude-code
- 사용자 선택("Phase 3 구조 작업"). 실행 버튼 12/12 실시간 로그, PageShell 62/72(예외 10), 페이지 고정 폭 0, 수제 헤더·카드 안 카드 0, 설정 4그룹·URL 탭, nav 9그룹 한 축. lint·tsc·build·pytest(1320) 통과, lint 프로브 2/2. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-15 · D-135 실행 로그 잔여 정리 — 약 45버튼(동기 runLogged·SSE streamLogged·큐잉 pollIntoRunLog·콘솔 consoleRunLines) + versions 수집 5종 SSE 실시간화(`services/sse.py`)

- 신규 1 (D-136) · 해결 1 · 수행 claude-code
- 사용자 선택("D-135 계획 실행"). Step 0 공용(백엔드 SSE 모듈·/stream 5종·프론트 헬퍼) + 서브에이전트 5묶음. RunLogPanel 44파일, 무음 실패 12곳 해소, window.alert 0. lint·tsc·build·pytest(1329) 통과. 브라우저 확인은 못 함(클러스터 없음)

## 2026-10-15 · D-136 연동 작업(Jira·Confluence·ServiceNow)·AI 재생성 실행 로그 — 약 40버튼, 응답 배열 항목별 줄, 연동 응답 판정 규칙(§12.9.1)

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("D-136 진행해줘"). 서브에이전트 5묶음(보드·가져오기 / 업무 대화상자 / 설정 SSO / Confluence 문서·주간보고 / 아키텍처·AI). RunLogPanel 61파일, 버그 8건 수정. lint·tsc·build 통과. 브라우저 확인은 못 함(Jira·Confluence 접속 없음)

## 2026-10-15 · D-120·D-113 잔여 정리 — 장식 팔레트 allowlist 21→0(예외 배선 삭제)·3D 그래프 hex 0, 페이지 내 클러스터 select 3→0

- 신규 0 · 해결 2 (D-120·D-113) · 수행 claude-code
- 사용자 선택("D-120·D-113 잔여 정리"). Step 0 메인(`--brand-jira-text`·`lib/chartTokens.ts`·`useClusterRouteParam` `pathFor`/`local`·라우트 2개) + 서브에이전트 3묶음(팔레트 21파일 / 3D 그래프 2화면 / Incident). MindMap 사용자 색은 예외로 문서화

## 2026-10-16 · 장애 대응 3화면(알람·K8s 이벤트·AI 장애 분석) 잔여 — D-104~D-112·D-114~D-116 완료

- 신규 0 · 해결 12 · 수행 claude-code
- 사용자 선택("알람·이벤트·AI 분석 잔여"). Step 0 메인(분석 API 계약·`useDebouncedValue`) + 서브에이전트 4묶음(알람 / 이벤트+공용 분석 패널 / AI 분석 화면 / 백엔드). 백엔드 신규 테스트 2파일. Claude 분석기의 게이트웨이 미경유는 후속 커밋에서 해소(D-114 비고)

## 2026-10-16 · 시각 확인 후속 — 알람 인박스·Observability(발화중 알람·알람 규칙) Info 심각도를 무채색으로(K8s 이벤트와 통일, §12.12-3)

- 신규 0 · 해결 0 · 수행 claude-code
- Playwright 시각 확인에서 화면 간 Info 색 불일치 발견 → 사용자 선택("알람 Info 색 통일")

## 2026-10-17 · #809 자체 리뷰 잔여 3건 — 공유 실행 로그 동시 실행(실행별 핸들·`[제목]` 접두·진행 중 유지, §12.9.1), AI 분석 confidence 척도(1~10·분수·단어, 해석 불가 0.5), 저장 분석 degraded 컬럼(confidence 0 추정은 컬럼 도입 전 레코드만)

- 신규 0 · 해결 0 · 수행 claude-code
- 사용자 선택("자체 리뷰 잔여 3건")

## 2026-10-17 · D-029 잔여 — 모달 뒤로가기 기본화(`modalHistory` 큐·idx 판정) + 목록 필터·탭 URL 쿼리(`useUrlParams`)

- 신규 0 · 해결 1 (D-029) · 수행 claude-code
- 사용자 선택("D-029 뒤로가기 잔여"). 탐색에서 hash 방식의 확산 불가 경로 4종(닫고 이동·모달 전환·중첩 동시 닫힘·열린 채 setSearchParams) 확인 후 관리자 재설계

## 2026-10-20 · 후속 4건 일괄 — shadcn Dialog 뒤로가기(래퍼), R-7 세션 연장(슬라이딩 재발급·상한), R-1 raw hex 마무리(화이트리스트 외 0·lint), 주간보고 게시 SSE

- 신규 0 · 해결 2 (R-1, D-079) · 수행 claude-code
- 사용자 선택("남은 후속 4가지 일괄"). 탐색 3갈래(Dialog·주간보고 / 세션 / hex) → 서브에이전트 4묶음 병렬

## 2026-10-20 · R-4 11차 라운드 — 미리뷰 11화면 정성 리뷰(`/scripts`·배치잡·`/playbooks`·`/isilon-nfs`·`/node-specs`·`/ops-notes`·`/commands`·`/sprints`·`/members`·`/k8s-rbac`·`/documents` — 사용자 동작→hook→API→라우터 추적) + 로드맵 R-4·R-8 상태 현행화

- 신규 15 (D-137~D-151: 높음 7·중간 5·낮음 3) · 해결 0 · 수행 ux-ui-designer
- 로드맵 잔여 일괄(R-4) 배정. **코드 변경 없음 — 등재만.** 정량(대상 파일): raw hex 0·정적 인라인 style 7·고정 팔레트 4·native `confirm()` 6·`useCanOperate` 4파일(k8s-rbac 만). 공통 패턴: 조회 실패 빈 상태 위장 10/11화면(공용 오류 프리셋 부재), `|| undefined`+`exclude_unset` 지운 값 저장 불가 5화면 재발, 쓰기 mutation `onError` 부재. 실행 로그 규칙은 11화면 모두 준수. R-8 은 D-117~D-134 전 항목 완료 확인 → 완료로, R-4 의 9차 "처리 대기" 문구도 완료로 정정

## 2026-10-20 · 로드맵 잔여 일괄 — R-3 axe 정량 스캔 도입·공용 수정, R-6 i18n 2단계(셸·홈·로그인, ko/en), R-7 OIDC 로그인 진입점, 11차 즉시 처리 묶음

- 신규 1 (D-152) · 해결 3 (D-074 2단계, R-6 2단계, R-7 OIDC) · 수행 claude-code
- 사용자 선택("전부" — R-3·R-4·R-6·R-7). 서브에이전트 4묶음 병렬 후 메인이 a11y 공용 수정·로그인 i18n·OIDC secret 백업 마스킹(`SENSITIVE_JSON_KEYS`) 보강

## 2026-10-20 · 11차 감사 잔여 일괄 처리 — D-137~D-148·D-152 전부, R-6 3단계(셸 주변 공용 UI), 회색 고정 팔레트 lint

- 신규 0 · 해결 13 (D-137~D-148, D-152) · 수행 claude-code
- 사용자 요청("일괄 잔여작업 수행"). 공용 `ErrorState` 를 먼저 만든 뒤 화면군 3묶음(플레이북·배치잡·스크립트 / 지식·업무 / 인프라·RBAC·대비) + i18n 병렬. D-145 스프린트 정책은 업무 항목에 맞춰 operator 로 결정. axe 20 라우트 light·dark 위반 0

## 2026-10-20 · R-4 12차 라운드 — 미리뷰 10화면 정성 리뷰(`/work-guides`·`/versions`·`/node-labels`·`/node-images`·`/bulk-exec`·`/settings?tab=assignee`(구 `/settings/users`)·`/weekly-report`·`/wbs`·`/workflow`·`/todo-today` — 사용자 동작→hook→API→라우터 추적) + 로드맵 R-4 현행화

- 신규 16 (D-153~D-168: 높음 7·중간 6·낮음 3) · 해결 0 · 수행 ux-ui-designer
- 11차 R-4 "다음 라운드 후보" 배정. **코드 변경 없음 — 등재만.** 정량(대상 파일): raw hex 0·정적/색 인라인 style 4·고정 팔레트 1(스크림 제외)·native `confirm()` 5·공용 `ErrorState` 0·`useCanOperate` 2파일·수정 폼 `|| undefined` 16. 공통 패턴: 조회 실패 빈 상태 위장(업무·지식 7화면 + K8s 4화면 클러스터 목록), operator 쓰기 버튼 viewer 활성, 지운 값 저장 불가 4화면 재발. 데이터 손실·통제 밖 변경 4건 — 노드 라벨 PATCH 권한·감사 누락(D-155), 담당자 저장 시 사번 없는 계정 로그인 해제(D-156, 최우선), 주간보고 지난 주 문서 덮어쓰기(D-157),
  상위 가이드 삭제 시 하위 고아(D-158). 실행 로그 규칙은 `/versions` 빈 상태 CTA·노드 라벨 적용 2곳 외 준수, `/bulk-exec` 콘솔 패턴 준수

## 2026-10-20 · 로드맵 잔여 일괄(2차) — 12차 감사 D-153~D-168 전 항목, R-7 LDAP/AD 로그인(R-7 완료), R-6 4단계(셸 밖 공용 편집기·오류 문구), R-3 16테마 측정·차트 글자 토큰 일괄 치환

- 신규 0 · 해결 16 (D-153~D-168) + R-7 · 수행 claude-code
- 사용자 요청("잔여 작업 일괄 수행 머지까지"). 12차 정책 결정 9건은 메인이 안전한 쪽으로 정함(D-156 서버 가드·D-155 operator+감사·D-158 409·D-157 재생성 전 게시 차단·쓰기 권한 정책 유지·배포 확인·"워크플로"·전역 onError 없음·역할 변경 확인). 4묶음 + LDAP + i18n 병렬, R-2 는 범위 밖(종료 기준 미정)

## 2026-10-20 · R-4 13차 라운드 — 실행형 콘솔·PTY 7화면 정성 리뷰(`/etcdctl`·`/kernel-params`·`/mc`·`/cilium-trace`·`/packet-flow`·`/k9s`·`/node-ssh` — 사용자 동작→hook→API→라우터·WebSocket 핸들러·감사 로그 추적) + 로드맵 R-4 현행화

- 신규 12 (D-169~D-180: 높음 3·중간 6·낮음 3) · 해결 0 · 수행 ux-ui-designer
- 12차 R-4 "다음 라운드 후보" 중 실행형 7화면 배정. **코드 변경 없음 — 등재만.** 정량(대상 17파일): raw hex 0·정적 인라인 style 2·고정 팔레트 0(터미널 `zinc-*` 예외)·native `confirm()` 1+`window.prompt` 1·`ErrorState` 0·`useCanOperate` 0/7·`useTerminalEnvSync` 5/7·`rounded-lg` 94. 공통 패턴: 서버 판정이 경로 `cluster_id` 만 보고 접속 host 는 안 봄(`/topology-trace` 는 테넌트 판정 밖 마운트), 위험 명령 denylist 누락(etcd `del`·mc `mv`·커널 직접 입력 "읽기 전용" 안내·cilium-dbg 확인 없음),
  감사 기록이 실행 전 "성공" 고정이거나 없음. 실행 로그 규칙·콘솔 패턴(커널 파라미터 외)·PTY 자격증명 init 프레임 전달은 양호. 14차 후보: 관측·지식·기타 잔여 12화면

## 2026-10-20 · 13차 감사 수정 — D-169~D-180 전 항목 + R-2 완료(모달 어댑터 CI 검사) + R-3 CI 편입(a11y.yml)

- 신규 0 · 해결 12 (D-169~D-180) + R-2 · 수행 claude-code
- 사용자 요청("고고" — 잔여 1~3). 정책 10건은 감사 권장 기본값 채택(allowlist 판정·cilium 서버 강제·보호 운영레벨 UI 설정·4402 등). 4묶음 병렬 + 메인이 etcdctl `check perf` 위험 판정·SavedCommands 확인 창·hubble-relay 확인 실패 구분 보강

## 2026-10-21 · R-4 14차 라운드 — 관측 3화면 정성 리뷰(`/observability`·`/cluster-trends`·`/k8s-logs` — 사용자 동작→hook→API→라우터·Prometheus 서비스·SSE 생성기·마운트 추적) + 로드맵 R-4 현행화

- 신규 11 (D-181~D-191: 높음 3·중간 5·낮음 3) · 해결 0 · 수행 ux-ui-designer
- 13차 R-4 "다음 라운드 후보" 중 관측 3화면 배정(권장 순서). **코드 변경 없음 — 등재만.** 정량(프론트 14파일 + 라우터 3): raw hex 0·정적/색 인라인 style 2·고정 팔레트 0(로그 `zinc-*` 예외)·native `confirm()` 0·`ErrorState`/`isError` 0/3·`useCanOperate` 0(편집은 `hasRole` 숨김)·`useTerminalEnvSync` 0/1·`rounded-lg` 17. 공통 패턴: fail-safe `offline` 응답·HTTP 실패를 표가 "없음"으로 표시(알람 뷰 "발화 중인 알람이 없습니다"), 쿼리 파라미터 `cluster_id` 의 테넌트 판정 누락(`_auth` 마운트),
  로그 스트림이 끊긴 뒤에도 스레드·슬롯 점유·종료/오류를 로그 줄로 섞음. 실행 로그 규칙은 대상 버튼 없음(위반 0). 정책 결정 8건 권장 기본값 등재. 15차 후보: 지식·기타 잔여 9화면

## 2026-10-21 · 14차 감사 수정 — D-181~D-191 전 항목 + R-3 로컬 재측정

- 신규 0 · 해결 11 (D-181~D-191) · 수행 claude-code
- 정책 8건은 권장 기본값 채택(`cluster_id` 없는 조회 admin 전용·로그 스트림 사용자당 3/전체 20·30초 읽기 타임아웃·30분 상한·오래됨 15분 AppSetting·추이 자동 갱신 30m/1h 60초·노드 라벨 클러스터 컬럼 + auto·카탈로그 감사·"파드 로그" 표기). 감사안과 다른 결정 2건: D-185 컬럼명 `trend_node_label`(env `PROMETHEUS_NODE_LABEL` 은 전역 fallback), D-191 follow 표기 "따라가기". 서버(권한·SSE 계약·병렬 추이·카탈로그 엔드포인트·설정) + 프론트(관측 지표·추이·파드 로그·공용 `SearchableSelect`)
  + pytest 51건(`test_{observability,cluster_trends,pod_log_stream}_round14.py`). 같은 브랜치에 13차 잔여(보호 레벨 생성 admin 전용·비동기 DNS 호스트 판정 `services/operation_levels.py`)와 로딩 화면 테마·대비 + `axe_scan` 앱 마운트 대기 포함 — 로컬 axe light 0 / dark 0, 원격 `a11y.yml` 은 GitHub 앱 403 이라 사용자가 Actions 탭에서 실행. 15차 후보: 지식·기타 잔여 9화면

## 2026-10-22 · R-4 15차 라운드 + 수정 — 지식·기타 9화면 정성 리뷰(`/mindmap`·`/ontology`·`/trends`·`/service-architecture`·`/links`·`/jira-import`·`/cidr`·`/island`·`/versions/:clusterId/graph` + `/alerts` D-190 잔여 — 사용자 동작→hook→API→라우터·서비스·마운트 추적) 후 같은 날 전 항목 수정, 로드맵 R-4 화면 순회 완료

- 신규 47 (D-192~D-238: 높음 11·중간 22·낮음 14 — A-n = D-(191+n), B-n = D-(216+n)) · 해결 47 (D-192~D-238) · 수행 ux-ui-designer + claude-code
- 14차 R-4 "다음 라운드 후보" 9화면 전부. 감사 2갈래(A 지식 5화면 / B 기타 4화면 + `/alerts`) → 수정 12묶음(서버 영역: 온톨로지·아키텍처 문서·동향·마인드맵·링크·Jira 엑셀·버전 그래프·아일랜드 / 프론트: 9화면 + `/alerts`). 정책 22건은 권장 기본값 채택, 다른 결정 2건: 온톨로지 메뉴 숨김 미채택(빈 상태 수정 + 화면 추가 대화상자), 라이브 Jira 가져오기 다중 테넌트 + `tenant_id` 없음은 전체 공유 유지. **동향 마이그레이션이 URL 중복 행을 1회 삭제**(가장 먼저 수집된 행 유지).
  pytest 8파일(`test_{ontology,architecture_docs,trends,mindmap,cluster_links,jira_excel,version_graph,island}_round15.py`). 화면 단위 리뷰가 전 라우트를 덮었다 — 다음 라운드 후보 없음. 후속 5건은 R-4 행 참조

## 2026-10-22 · 클러스터 현황(`/cluster-overview`) 삭제 — 기능을 `/clusters/:id`·`/observability` 로 이관 (D-239)

- 신규 0 · 해결 0 · 수행 claude-code
- KPI 행 예외 소멸. lint·tsc·build 통과

## 2026-10-22 · K8s 클러스터 허브 1단계 — per-cluster K8s 9화면을 `/k8s/:clusterId/:view` 한 화면으로 통합 (D-240)

- 신규 1 (D-240) · 해결 1 · 수행 claude-code
- 사용자 요청("K8s 관리·모니터링 페이지 산재 → 하나의 페이지"). 선택 보관 방식 4종·화면 간 링크 부재를 원인으로 진단. 임베드 컨텍스트 방식이라 흡수 화면 diff 는 `K8sEventsPage` 1줄·`K8sManagePage` back 링크 1줄. lint·tsc·build·docs-sync 통과. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-23 · K8s 클러스터 허브 2단계 — 구성·콘솔 7뷰 추가 (D-240)

- 신규 0 · 해결 1 (D-240 2단계) · 수행 claude-code
- 사용자 요청("2단계 진행해줘"). 노드 라벨 이중 진입·터미널 실행 카드는 사용자 선택. 아일랜드 패널 점검 결과 리뷰 이탈 버그를 함께 고침. lint·tsc·build·docs-sync 통과. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-10-23 · K8s 클러스터 허브 3단계 — 진단 3뷰 + 메뉴 잔존 정리 (D-240)

- 신규 0 · 해결 1 (D-240 3단계) · 수행 claude-code
- 사용자 요청("남은 작업 진행 + 합쳐진 기존 서비스 잔존 제거"). 사이드바·팔레트·즐겨찾기에서 허브 하나만 남김, 저장값은 서버 별칭으로 접음. lint·tsc·build·docs-sync 통과. 브라우저 확인은 못 함(샌드박스에 클러스터 없음)

## 2026-12-04 · R-4 16차 — AI 템플릿 티 재감사 + UI/UX 스킬 코드 감사(grep 정량 + impeccable 감지기 교차) 및 전량 처리 (D-248~D-255)

- 신규 8 · 해결 8 · 수행 claude-code
- 사용자 요청("UI/UX 스킬 코드 분석·AI 패턴 검토·변경 전후 목업" → "모두 적용"). 회귀 방지 `.eslintrc.cjs` `SLOP_RE`, §12.12-1·4·10 확장 + #15 신설. 재집계: 아이콘 타일 0 · 측면 강조선 0 · `text-3xl+`/`font-bold` 0 · `Sparkles` 0 · focus 없는 hover 버튼 0. lint·tsc·build 통과

## 2026-12-04 · R-4 16차 추가 — 입력 상자 모양 검토(사용자 제보: 둥근 입력 상자도 AI 티)

- 신규 2 (D-256·D-257) · 해결 0 · 수행 claude-code
- 입력 클래스 문자열 238곳·79변형 전수 집계, `--input` 대비 1.24:1 확인. 전후 목업만, 코드 미적용

## 2026-12-04 · 모서리 기본값 각진 패턴 전환 (D-258)

- 신규 1 · 해결 1 · 수행 claude-code
- 사용자 요청("rounded 보다 square 패턴 디자인을 원함"). `--corner` 배율 토큰 + 설정 「모서리」, 글자 칩 222곳 `rounded-full`→`rounded`. D-256(입력 테두리 대비·공용 input)은 대기 유지. lint·tsc·build 통과

## 2026-12-04 · 입력 상자 테두리 대비·공용 입력 (D-256)

- 신규 1 · 해결 1 · 수행 claude-code
- 사용자 승인("네 그렇게 진행"). `--input` 전 테마 3:1 이상, `ui/input.tsx`(`fieldClass`), 입력 상수 73개·JSX 입력 450여 곳 치환. D-257(버튼 높이 정렬)은 대기. lint·tsc·build·Playwright(/login 라이트·다크 테두리색 확인) 통과

## 2026-12-04 · 버튼·입력 높이 32px 정렬 (D-257)

- 신규 1 · 해결 1 · 수행 claude-code
- 사용자 요청("이제 실제 코드 구현"). `ui/button`·`ui/input` 높이 `h-8`, 입력 440여 곳·버튼 상수 31개 치환. lint·tsc·build·Playwright 높이 측정

## 2026-12-09 · D-257 마무리 — 직접 클래스를 쓴 버튼 높이

- 신규 0 · 해결 1 · 수행 claude-code
- 사용자 요청("구현 남은것"). 동작 버튼 560여 곳 `h-8`/`h-7`. 처음 변환에서 `border-border` 가 탭 제외 규칙(`border-b`)에 걸려 빠진 버튼 298곳 포함. Playwright 높이 측정 8개 화면 — 남은 것은 탭·실행 바·토글·목록 항목뿐

## 2026-12-14 · 실행 로그 화면 폐지 (D-261)

- 신규 1 · 해결 1 · 수행 claude-code
- 사용자 요청(CLAUDE.md riverjin839 요청 변경). `RunLogPanel`·「로그 보기」·`ExecLogPanel` 전 화면 제거, 오류는 토스트. DESIGN.md 반영은 2026-12-18 현행화에서

## 2026-12-17 · DevOps 홈 예외·Pretendard 번들 (D-259·D-260)

- 신규 2 · 해결 2 · 수행 claude-code
- 사용자 결정(목업). DevOps 홈만 §12.12 일부 해제, 글꼴은 npm 번들(외부 요청 0)

## 2026-12-18 · DESIGN.md 현행화 — 문서·코드 대조

- 신규 0 · 해결 0 · 수행 claude-code
- 명세 요약 Health Hero 문구, §1.1 W2 완료, §1.2 인라인 style 재측정(180), D-074 K8S 표기 주석, 감사 이력 07-24 순서 정리,
  `DESIGN_SYSTEM.md` §12.6.1 표·규칙 4·§12.9.1 제목을 토스트 규칙(D-261)으로. D-031 중복 번호는 결정 대장 「확인 필요」로 남김

## 2026-12-18 · DESIGN.md 분할(현행 문서 + `docs/design/` 아카이브) + D-074 완료 판정

- 신규 0 · 해결 1 (D-074) · 수행 claude-code
- 사용자 요청. DESIGN.md 를 명세 요약·현행 지표·열린 백로그만 남기고 라운드 원문·이력·로드맵을 `docs/design/` 로 옮겼다.
  D-074 는 상태 「부분」이었으나 1·2단계(라벨 통일, i18n 레이어)로 문제가 해소돼 사용자 판정으로 완료 — 남은 번역은 R-6.
  열린 백로그 0건.

## 2026-12-18 · DESIGN.md 명세 요약 제거 (D-263 후속)

- 신규 0 · 해결 0 · 수행 claude-code
- 사용자 요청(AUDIT-2026-12 §6.5 #4 — 명세 요약은 impeccable 을 남길 때만 유지). Q-1 답이 아카이브라 Colors·Typography·Components
  요약과 `PRODUCT.md` 의 `impeccable` 스키마 표식을 걷어냈다. 규격은 `DESIGN_SYSTEM.md` 한 곳.

## 2026-12-18 · 공용 시트 규격 — 게시판형·엑셀형 (D-267)

- 신규 1 · 해결 1 · 수행 claude-code
- 사용자 결정(목업 캔버스 「운영 공지」·「클러스터」). 지역 `const TH/TD` 26쌍이 6변형(머리글 배경 6/20, py-2·py-1.5, top·middle)으로 갈려
  있던 것을 `components/ui/sheet.ts`(`SHEET_TH`·`SHEET_TD`·`SHEET_TD_TOP`)로 모아 20파일 이관(OS 파라미터 감시·관측 지표 화면은 그사이 제거). CI `scripts/ui/check_sheets.py` 가 지역 정의를 막고
  예외 3(`SummaryStrip`·`DailyReportTable`·`RegistryHostsPanel`)은 스크립트에 사유. 상수 없이 `<table>` 을 직접 쓰는 파일은 다음 감사에서 재산정.
  규격 `DESIGN_SYSTEM.md` §12.12.4

## 부록 — 회차별 정량 재집계 (DESIGN.md §1 에서 이동)

> **4회차 정량 재집계 (2026-10-13, R-4 10차 AI 개발티 감사와 함께)**: 기존 지표는 3회차와 동일 범위(앱 코드 변경 없음). **조합 수준 신규 지표**를 1.2 표에 추가 — h1 class 문자열 **22종**/h1 없는 페이지 **11** · 동일 아이콘 타일 헤더 **15** · KPI 타일 로컬 구현 **10+**(14페이지) · `bg-card`+`rounded-xl/2xl/lg` **195/75/80**(규칙값 `rounded-md` 는 34) · `shadow-lg+` **89** · 비모달 `backdrop-blur` **24** · hover-lift **9** · 장식 고정 팔레트 7계열 **329**(lint 가 의도적으로 제외) ·
> uppercase 아이브로우 **177** · 이모지 **162줄** · EmptyState 공용 사용 **10/72** 페이지 · 실행 버튼 로그 미구현 **12**. 상세와 재집계 명령은 `docs/03-analysis/ai-look-audit-2026-10.md`.

> **3회차 정량 재집계 (2026-10-08, R-4 9차 감사와 함께)**: raw hex **97**(↓7) · 인라인 style **232**(↑2) · 고정 팔레트(`white/black/gray-*`) **33**(↓4) · `zinc-*` **39**(↓18). 페이지 내 `<select>` 클러스터 선택기는 "0건"이 아니라 **3건**(`IncidentAnalysisPage`·`OntologyPage`·`VersionGraphPage` — D-113)으로 정정.

> **2회차 정량 재집계 (2026-09-10, Main UI 상용화 진단과 함께)**: raw hex **104**(↓26) · 인라인 style **230**(↑10, 그래프/캔버스 좌표 계산 위주) · 고정 팔레트(`white/black/gray-*`) **37** · **`zinc-*` 57건(신규 지표)** — 기존 grep 패턴이 `gray-*` 만 잡아 `zinc-*` 고정 팔레트(네비 flyout·툴팁 등 셸 핵심부)가 1회차 감사에서 통째로 누락돼 있었다. 절차 A 의 스캔 명령에 `zinc-` 를 추가한다(D-071).

## 2026-12-20 · R-4 17차 디자인 일관성 전수 감사 + 1차 처리

- 신규 5 (D-281~D-285) · 해결 3 (D-281·D-283·D-284) · 부분 1 (D-282) · 수행 Claude
- 상 5 · 중 9 · 하 6. radius 별칭 559곳 치환(값 동일)·수제 버튼 137곳 `buttonVariants`·스크림 1단계·입력/차트 공용 상수. 잔여는 D-285. lint/tsc/build·check 스크립트·화면 회귀 확인

## 2026-12-21 · R-4 17차 2라운드 — 표 머리글·분절 토글 (D-300·D-301)

- 신규 2 (D-300·D-301) · 해결 2 · D-285 부분 · 수행 Claude
- 표 머리글 82종 → `SHEET_TH` + 칸별 폭·정렬만(9종 남음 = 예외), `check_sheets.py` 인라인 `<th>` 검사 추가. 수제 분절 토글 25곳 → `SegTabs`(`labelledBy`·`fill`·`disabled` 추가), ESLint `SEG_RE`. lint/tsc/build·check 스크립트·화면 회귀(9장 갱신) 확인

## 2026-12-27 · R-4 17차 — 스위스 디자인 7원칙 검토 (D-331·D-332)

- 신규 2 (D-331·D-332) · 해결 2 · 수행 Claude
- 53화면 검토. 표 머리글을 값과 같은 정렬로, 라이트 h1 굵기 600, 닫힌 `SidePane` 그림자 제거, 허브 안 본문 12px 밀림 제거. 남은 항목은 `R4-17.md` §14

## 2026-12-28 · R-4 17차 — 7원칙 검토의 화면별 항목 (D-335~D-339)

- 신규 5 (D-335~D-339) · 해결 5 · 수행 Claude
- `SegTabs` 선택 표시 흰 면, 요약 한 줄 `StatLine`, 노드 목록 기본 표, 왼쪽 끝선 84px, 굵기 400·600. 그 밖에 CIDR·mc·NS 마이그레이션 배치 수정. `R4-17.md` §15

## 2026-12-28 · R-4 17차 — 제목 위계 (D-341)

- 신규 1 (D-341) · 해결 1 · 수행 Claude
- 모달·서랍 제목 16px·600, 라이트 `h2` 400 규칙 제거. 화면 회귀 기준 이미지 2장 갱신. `R4-17.md` §17
