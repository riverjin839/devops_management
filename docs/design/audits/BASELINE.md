# 1회차 전수 감사·후속 처리 (D-001~D-010 — 2026-07-19~20)

> 아카이브(2026-12-18 `DESIGN.md` 분할). 감사 당시 기록을 그대로 옮기고 긴 줄만 줄바꿈했다 — 표의 한 행은
> `#####` 항목 한 개로 풀었다. **열린 항목의 현재 상태는 `DESIGN.md` §2 가 원천**이고, 완료 항목은 여기에만 남는다.

#### 항목

##### D-001 · 문서 정합성 · 중간 · 완료

- **문제**: CLAUDE.md UI 섹션은 "macOS 라이트 기본"으로, DESIGN_SYSTEM.md 는 "다크 기본(Ops Slate)"으로 서술 — 기본 테마 서술 충돌
- **사용자 영향**: 신규 화면 작업 시 기준 혼선 → 화면 간 톤 불일치 유발
- **비고**: 실측: 기본값은 `'default'`(Claude 브랜드 톤), light/dark 는 Databricks 계열 대안. 양쪽 문서 서술 통일 (`6bac1cf`)

##### D-002 · 컴포넌트-문서 불일치 · 중간 · 완료

- **문제**: `MacCard` 기본 'flat' variant 가 `rounded-md` 렌더 (`MacCard.tsx:66`) — 문서 컨벤션(카드 `rounded-2xl`, 기반 `card.tsx` 는 2xl)과 충돌
- **사용자 영향**: 페이지마다 카드 라운딩이 달라져 시각 일관성 훼손. 신규 작업 시 기준 혼선
- **비고**: 판정: `rounded-md` 는 `var(--radius)` 기반 **테마 인지 토큰**이라 코드가 규격상 옳음 → 문서 현행화로 해소. CLAUDE.md UI 섹션 전면 갱신 + frontend-page 스킬 문구 갱신 (`6bac1cf`)

##### D-003 · 다크모드 · 높음 · 완료

- **문제**: 고정 팔레트(`text/bg-white·black·gray-*`) 338건/106파일 — `LakeServiceTypeManager`(18) `ServiceCategoryManager`(13) `WorkItemTableRow`(12) `WorkItemBoardPage`(10) 등 설정·워크아이템·서비스 도메인에 집중
- **사용자 영향**: 다크모드에서 대비 저하·가독성 손상 가능
- **비고**: **1차 감사 338건은 과대집계 오탐** — 상위 파일들은 기존 작업에서 이미 토큰화 완료 상태였음. 실측 잔존 gray-* 5건(3파일)만 `status-unknown` 토큰으로 치환 (`4c8ab30`). `bg-black/60` 모달 스크림 62건은 허용 예외 등재

##### D-004 · 일관성 · 중간 · 완료

- **문제**: 약 20개 페이지가 MacCard 없이 수제 카드 div(`bg-card border rounded-*`) 사용 — `SettingsPage`(9) `InfraTopologyPage`(7) `NodeImagesPage`(6) 등
- **사용자 영향**: 카드 헤더·라운딩·구분선이 페이지마다 달라짐
- **비고**: 1차 트랜치: Settings(4)·InfraTopology(1)·NodeImages(3) 섹션 카드 8개 전환 (`2868cb5`). stat 타일/리스트 행/모달 내부는 컨벤션대로 유지. 잔여 페이지는 2회차 감사에서 재산정

##### D-005 · 시각화 토큰 · 중간 · 완료

- **문제**: 차트·다이어그램 raw hex 130건/22파일 (`MindMapPage` 33 · `OntologyPage` 15 · `KanbanSummaryCharts` 9 등) — 허용 예외이나 색이 테마와 무관하게 고정
- **사용자 영향**: 다크/라이트 전환 시 차트 대비 불균형
- **비고**: `--chart-1~8` 토큰 신설(3테마) + Kanban/ClusterTrends/WeeklyTimeline/VersionGraph 이관, three.js 는 `chartTokenColor()` computed-style 헬퍼 (`7886815`). MindMap/Ontology/FlowGraph3D 캔버스는 허용 예외 유지

##### D-006 · 컴포넌트 규격 · 낮음 · 완료

- **문제**: `button.tsx:22` `sm` variant 가 `rounded-lg` (base 는 `rounded-xl`) — 소형 버튼이 시스템 차원에서 라운딩 이탈
- **사용자 영향**: 소형 버튼 톤 불일치 (경미)
- **비고**: `sm` 의 `rounded-lg` 오버라이드 제거 → base `rounded-xl` 상속으로 통일 (`6bac1cf`)

##### D-007 · 접근성 · 중간 · 완료

- **문제**: 아이콘 전용 버튼이 `title` 위주(718/1084) — `aria-label` 병행이 표준화돼 있지 않음
- **사용자 영향**: `title` 은 스크린리더 지원 신뢰도가 낮아 보조기기 사용성 저하
- **비고**: 규칙을 CLAUDE.md 컨벤션에 명문화 + 공용 컴포넌트 4개 폴더(common/layout/ui/dashboard) 전수 적용 — 18파일 33건 추가(기존 title 복제 21 + 신규 12). WorkCalendar 날짜 셀 `role="button"` 은 구조 리스크로 보류 기록

##### D-009 · 일관성 · 중간 · 완료

- **문제**: D-004 잔여 — MacCard 미사용 페이지 2차 트랜치: NodeLabels·KernelParams·McClient·TrendDigest·TodoToday·Versions·EtcdCtl·KnowledgeHub·JiraExcelImport (9개)
- **사용자 영향**: 카드 스타일 페이지별 상이
- **비고**: 9개 페이지 섹션 카드 28건 전환 (`6b65c05`·`3d79624`·`a8256bd`). 보드/캔버스형(MindMap·Workflow·Ontology·PacketFlow·WbsFlow)과 HomePage 는 구조 리스크로 보류 — 별도 정성 리뷰(R-4)에서 판단

##### D-010 · 접근성 · 중간 · 완료

- **문제**: D-007 잔여 — pages/ 하위 아이콘 전용 버튼 aria-label 미병행
- **사용자 영향**: 보조기기 사용성 저하
- **비고**: pages/ 전수 스윕 완료 — 25파일 83건 추가 (A~J 17 · K~Z 59 · 잔여 9페이지 7). `IconBtn`(K8sManage) 공용 컴포넌트에 aria-label 기본 배선. 클릭 가능한 `<tr>`/`<th>` 행 네비게이션은 키보드 접근 불가로 보고만 — R-3 후보

##### D-008 · 인라인 스타일 · 낮음 · 완료

- **문제**: 시각화 외 파일의 색·배경 인라인 하드코딩 혼재 (예: `MacCard.tsx:48` `style={{ background:'var(--mac-red)' }}` 류)
- **사용자 영향**: 토큰 우회 경로가 남아 테마 관리 어려움
- **비고**: MacCard 신호등 인라인 → Tailwind arbitrary 클래스, ViewModeBar 의 깨진 `color: var(--muted-foreground)` (HSL triplet 원시 사용 버그) 수정 (`6bac1cf`). 동적 좌표 계산은 허용 예외 유지
