# frontend/CLAUDE.md — 프론트엔드 작업 시 로드

루트 `CLAUDE.md` 의 프론트엔드 세부. 화면별 명세는 `docs/screens/<slug>.md`(색인 `docs/SCREENS.md`), 구현 표준 원천은 `DESIGN_SYSTEM.md` §12.

## Tech Stack (프론트엔드 세부)

- **Frontend**: React + TypeScript · Vite · Tailwind + shadcn/ui(Base UI 기본, Radix 호환) ·
  axios · Recharts · React Router v6 · lucide-react.
  - **상태는 Zustand(client) / TanStack Query(server) 로 엄격히 분리** — §Frontend Architecture.
  - shadcn 컴포넌트는 shadcn MCP(`frontend/.mcp.json`)로 추가한다 (props 를 추측하지 말 것).

## UI Design System

**화면 작업 진입 순서: 스킬 `pep-ui-design` → `DESIGN_SYSTEM.md` §12 → 해당 화면의 `docs/screens/<slug>.md`.**

바탕 테마 3종 — `manager` Manager 클래식(라이트, 기본 D-262)·`dark`·`navy-magenta`(D-376) + 토큰 기반 시스템이다.

- **규격·구현 표준의 원천 = `DESIGN_SYSTEM.md` §12 구현 표준** — 테마 매트릭스, radius 토큰,
  MacCard props, ClusterSidebar 사용 패턴 3종 + 레이아웃 규칙, 콘솔 패턴 5개 항목이 전부 거기 있다.
- 토큰 **실측값** 은 `frontend/src/index.css` (테마별 상이), 운영(감사·백로그)은 `DESIGN.md`.

아래는 **위반 시 리뷰 반려되는 불변 규칙**이다. props·예시 코드·세부 레이아웃이 필요하면
`DESIGN_SYSTEM.md` §12 를 읽는다.

- **기본 화면 패턴(D-311, `DESIGN_SYSTEM.md` §12.0)**: 회색 바탕 위 흰 카드(얕은 그림자) · 머리 줄 `bg-surface-container-high` · 표 머리글 `SHEET_TH`/`SHEET_HEAD` ·
  행 hover `hover:bg-row-hover`(시트 표는 자동). 새 화면도 같다 — `scripts/ui/check_page_pattern.py` 가 CI 에서 막는다.
- **색·장식은 자유(D-277, 2026-12-20).** raw hex·고정 팔레트·그라디언트·hover-lift 금지를 걷었다. 테마 토큰(`text-foreground`·`bg-card`·`--chart-*`)은 다크/라이트에서 함께 바뀌는 기본값이라 그대로 쓰면 편하다.
- **박스 입체감(D-312, 기본 컨셉)**: 모든 상자(글 상자·시트·버튼·입력)는 약간 둥글고 그림자 1~2단계 — `index.css` 가 자동으로 입히니 화면에서 `shadow-*` 를 새로 적지 않고, 시트는 `overflow-x-auto` 로 감싼다. 상세 `DESIGN_SYSTEM.md` §12.17.
- **공통 디자인 규칙(D-322, `DESIGN_SYSTEM.md` §12.18)**: 글자 검정·보조 65% · `text-primary` 는 링크 파랑, 액션 색(라이트 마젠타·다크 보라, D-376)은 면·테두리와 hover 글자에만 · 버튼·모달·자리표시자 모양은 `index.css` 가 자동으로 입힌다 ·
  키=값 상세는 `<dl className="detail-section">`. 화면에서 색을 따로 정하지 않는다.
- **수량은 `formatNumber`(D-334)**: 세 자리마다 쉼표. 식별자(포트·버전·PID)와 명령·CSV·복사 값에는 쓰지 않는다 — `DESIGN_SYSTEM.md` §3.
- **카드는 `MacCard`.** 페이지에서 `bg-card border` div 를 직접 조합하지 않는다
  (DESIGN.md D-004). 카드 제목을 본문 `<h2>` 로 중복하지 않는다.
- **D-266(2026-12-19, 1차 전환됨)**: `InfoHint` 는 아이콘 없이 라벨·머리글 자체 hover(라벨 안·바로 뒤에 둔다) · 상태 원·상태 열 없이 이상만 색 글자(`LEVEL_TEXT`·`LevelSr`, `LevelIcon` 은 없앰) · 라벨·머리글 `font-semibold text-foreground` · 둥근 모서리 기본(아래 모서리).
- **모서리**: **기본은 둥근 모서리**(D-266 — 버튼·입력 6px, 카드·대화상자 8px) — 모든 `rounded-*` 가 `--corner` 배율(기본 1)을 곱하고, 설정 > 화면 「모서리」에서 각진 모서리(D-258)를 고를 수 있다.
  코드는 토큰 클래스만 쓴다: 카드 `rounded-lg`(MacCard 내장) · 버튼/입력 `rounded-xl` · 글자 칩 `rounded`(알약형 `rounded-full` 은 점·아바타·스위치 전용). `rounded-none`·`rounded-[Npx]` 로 직접 정하지 않는다. `rounded-sm`·`md`·`2xl` 은 같은 값의 별칭이라 쓰지 않는다(D-281, ESLint `RADIUS_RE`). 동작 버튼은 `Button`/`buttonVariants`, 입력은 `fieldClass`, 차트 축·툴팁은 `lib/chartTokens` 공용 상수(D-282·D-284). 표 머리글 칸은 `SHEET_TH`(+`cn` 으로 폭·정렬만), 분절 토글은 `SegTabs`(D-300·D-301).
  전 단계(`rounded`·`sm`·`md`·`lg`·`xl`·`2xl`)가 `--radius` 기준 theme-aware 다(P3).
- **per-cluster 페이지는 `ClusterSidebar` `iconOnly` 필수.** 페이지 내 `<select>` 클러스터
  선택기 금지, `seq` 노출 금지, `onReorder` 금지. 보조 사이드바는 메인 사이드바에 flush
  (좌측 공백 0) — 행 전체에 좌측 패딩이나 `mx-auto` 를 주지 않는다.
- **SSH/exec 콘솔은 콘솔 패턴 필수.** 좌(컨트롤)/우(결과) 한 로우, stdout/stderr 는
  `ExecOutputTabs`, 로그는 `LogViewer`(plain `<pre>` 금지), 최상단에서 `useTerminalEnvSync` 호출.
  적용 화면: `/bulk-exec` `/mc` `/etcdctl` `/tcpdump` `/isilon-nfs`
  (+ 신규 콘솔 전부). 세부 예외(`/isilon-nfs` 의 `ExecOutputTabs` 미적용 등)는 `DESIGN_SYSTEM.md` §12.6.
- **실행 → 결과 화면(`DESIGN_SYSTEM.md` §12.6.1).** 좌 제어(≤320px, 하단 고정 실행 바) / 우 결과. **로그는 옵션(기본 꺼짐, 결과를 최대한 가리지 않게, D-375 — K8S 인스펙터 실행 탭만 기본 켜짐·가운데 칸, D-384)이고
  오류는 toast**(루트 `CLAUDE.md` §riverjin839 custom 요청). 조회 명령은 확인 없이 실행·변경 명령만 danger 확인, 입력 중 위험 배지, 결과는 모드별 보관.
  신규 실행형 화면은 이 패턴으로 시작하고 기존 화면은 재구성할 때 이 패턴으로 옮긴다.
- **접근성**: 아이콘 전용 버튼은 `title` + `aria-label` 병행. 셸 flyout 안의 항목은 `FlyoutLink`/`FlyoutAction`
  만 쓴다(`DESIGN_SYSTEM.md` §12.8 — plain 버튼은 키보드 내비에서 빠진다).
- **누르기 쉬운 배치(D-276, 피츠의 법칙)**: 누를 수 있는 대상은 24px 이상(기본 32px, 시트 행 안 아이콘 버튼 28px) · 행이 대상이면 행 전체가 눌림 ·
  동작은 대상 옆 · 가장자리 대상은 가장자리까지 눌림 · 관련 버튼은 붙이고 파괴 동작은 뗀다. 상세 `DESIGN_SYSTEM.md` §12.16.
- **권한 UX**: 서버가 operator 이상을 요구하는 실행/추가/수정/삭제/저장 버튼은 viewer 에게 숨기지 않고
  `useCanOperate()` 로 `disabled` + 사유(`withHint`)를 붙인다 (`DESIGN_SYSTEM.md` §12.9).
- **Tailwind 만.** 인라인 스타일·CSS modules·styled-components 금지.
- **조합 규칙(`DESIGN_SYSTEM.md` §12.12 — AI 템플릿 티 방지).** 페이지 `<h1>` 1개(공용 PageHeader, 아이콘 타일 금지) ·
  KPI 타일 행 금지 · 정상 상태는 중립색(상태색은 비정상에만) · 카드는 1단
  `rounded-lg`(단일 요소 래핑·카드 안 카드·수제 헤더 금지 — 헤더는 MacCard `actions` 등 슬롯) · 본문 컨테이너는 `PageShell`
  밀도 3종(콘솔/허브/문서, 그 외 `max-w-[NNNNpx]` 금지) · 글꼴은 번들 Pretendard 하나 + 시스템 스택 대체(웹폰트 CDN 금지 — npm 번들만, 새 화면도 화면별 글꼴 지정 금지 — ESLint `FONT_RE`, D-260) ·
  빈 상태는 `common/EmptyState` 만 · 이모지·⚠✓✗ 문자 아이콘 금지 ·
  모달 머리 아이콘 타일·측면 강조선(`border-l-4`)·`font-bold`·`text-3xl`+·focus 없는 hover 전용 버튼 금지(`.eslintrc.cjs` `SLOP_RE`) · 용어는 한국어 표준어(K8s·Pod·체크·Settings ✗ — 화면 표기는 K8S) ·
  **설명은 hover**(§12.12.1 — 화면엔 값·상태·결과·오류만, "무엇/어떻게" 설명 문장·용어 설명은 `common/InfoHint`(아이콘 없이 라벨 hover, D-266)·`Tooltip` 뒤로, 목록 행은 식별자만 보이고 설명은 hover.
  휴대폰 앱처럼 **핵심 단어와 버튼만** — 라벨·버튼은 명사 1~2단어/동사 1개, 같은 뜻 중복 표시 금지).
- **영역 패턴 먼저(`DESIGN_SYSTEM.md` §12.12.3).** 새 화면은 같은 영역 기존 화면 2~3개를 먼저 읽고 그 영역의 공용 컴포넌트·스타일 상수를
  재사용한다(예: DevOps Manager 목록 = 문제 먼저·「정상 N개」 접기·`LEVEL_TEXT`·`BTN`). 목업은 옆 화면과 나란히 스크린샷으로 비교한다.
- **카드 말고 시트(`DESIGN_SYSTEM.md` §12.12.4).** 여러 대상은 엑셀 시트형 표(행 = 대상, 열 = 속성) — 대상마다 카드·카드 그리드 금지,
  `MacCard` 는 영역 틀 1장(안은 시트)과 키=값 블록에만. 새 화면·목업은 그리기 전에 스킬 `pep-ui-design` 을 읽는다.

## Frontend Architecture Details

### State Management

- **Zustand stores** (`stores/`) manage client-only state (selected cluster, etc.).
- **TanStack Query hooks** (`hooks/`) manage all server state with caching and background refetching.
- Do not mix Zustand with server state — use TanStack Query for anything fetched from the API.

### API Service Layer

All backend calls go through `src/services/api.ts`. It wraps axios and provides typed functions for each resource. When adding a new backend endpoint, add a corresponding function here.

### TypeScript Types

All shared interfaces live in `src/types/index.ts`. Keep backend response shapes and frontend types in sync here. Key types: `Cluster`, `Addon`, `CheckLog`, `Playbook`, `MetricCard`, `MetricQueryResult`, `AgentChatRequest/Response`.

### Component Conventions

- Components are grouped by feature under `src/components/` (`common/`, `ui/`, `layout/`, `dashboard/`, `agent/`, `playbooks/`, `work-items/` 등 도메인 폴더 다수).
- 사이드바 메뉴/네비게이션 구성은 `src/components/layout/navConfig.ts` (`NAV_MAP`, `GROUPS`) — `Sidebar.tsx` 는 이를 import 만 한다.
- Each feature group has an `index.ts` barrel export (`ui/` — shadcn 생성물 — 는 예외, 파일 단위로 import).
- Use shadcn/ui primitives (Base UI default, Radix compatible) for dialogs, tabs, dropdowns, toasts. Add components via the shadcn MCP so the AI reads the real registry instead of guessing props.
- Tailwind CSS only — no CSS modules or styled-components.
- Do not use inline styles.

### ESLint

`eslint . --max-warnings 0` — **zero warnings allowed**. CI will fail on any lint warning. Fix all lint issues before committing.

## TypeScript / React

- Strict TypeScript — no `any` without an `eslint-disable` comment.
- All API response types defined in `src/types/index.ts`.
- Server state via TanStack Query hooks in `src/hooks/`.
- Client/UI state via Zustand stores in `src/stores/`.
- New UI components go in `src/components/<feature>/` with a barrel `index.ts`.

## 화면 회귀(visual) 기준 이미지 갱신

화면을 의도해서 바꿨으면 CI 와 같은 컨테이너에서 갱신하고 바뀐 PNG 를 같은 PR 에 커밋한다(대상 화면·fixture: `e2e/visual/`):
`docker run --rm -v "$PWD":/w -v /w/node_modules -w /w mcr.microsoft.com/playwright:v1.63.0-noble sh -c "npm ci && npm run test:visual:update"` (`frontend/` 에서 실행).
호스트에서 갱신하지 않는다 — 글꼴 렌더링이 달라 CI 가 전부 실패한다. 의도하지 않은 diff 는 CI 아티팩트 `visual-diff` 로 확인한다.
