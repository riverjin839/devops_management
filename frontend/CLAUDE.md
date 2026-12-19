# frontend/CLAUDE.md — 프론트엔드 작업 시 로드

루트 `CLAUDE.md` 의 프론트엔드 세부. 화면별 명세는 `docs/screens/<slug>.md`(색인 `docs/SCREENS.md`), 구현 표준 원천은 `DESIGN_SYSTEM.md` §12.

## Tech Stack (프론트엔드 세부)

- **Frontend**: React + TypeScript · Vite · Tailwind + shadcn/ui(Base UI 기본, Radix 호환) ·
  axios · Recharts · React Router v6 · lucide-react.
  - **상태는 Zustand(client) / TanStack Query(server) 로 엄격히 분리** — §Frontend Architecture.
  - shadcn 컴포넌트는 shadcn MCP(`frontend/.mcp.json`)로 추가한다 (props 를 추측하지 말 것).

## UI Design System

**화면 작업 진입 순서: 스킬 `pep-ui-design` → `DESIGN_SYSTEM.md` §12 → 해당 화면의 `docs/screens/<slug>.md`.**

바탕 테마 17종(`manager` Manager 클래식 **기본**(D-262) / `light` 슬레이트 / `dark` / `comfort` 화이트+딥그린 / `high-contrast` 고대비 /
`umber`·`umber-light` 유화 팔레트(움버+오커) / `plaster` 크림+슬레이트 블루 /
`journal` 〈아침 식사〉 검정+코발트 / `relief` 스톤+슬레이트 / `harlequin` 〈할리퀸과 목걸이를 한 여인〉 은회색+콘플라워 /
`ozenfant` 〈오장팡 자개〉 펄 그레이+스틸 블루 / `whanki` 김환기 〈창〉 회녹색+프러시안 블루 /
`picasso-girl` 〈소녀의 머리〉 회백+움버 / `picasso-portrait` 〈소녀의 초상〉 에메랄드+페리윙클(다크) /
`picasso-violin` 〈바이올린〉 분필 흰색+바이올렛 / `gris-guitar` 후안 그리스 〈기타〉 민트+데님 블루 + `system`, `manager` 는 흰 바탕+링크 블루)과 강조색 6종(`blue`·`teal`·`green`·`amber`·`coral`·`violet`, `<html data-accent>` — 라이트·다크에만 적용) + 토큰 기반 시스템이다.

- **규격·구현 표준의 원천 = `DESIGN_SYSTEM.md` §12 구현 표준** — 테마 매트릭스, radius 토큰,
  MacCard props, ClusterSidebar 사용 패턴 3종 + 레이아웃 규칙, 콘솔 패턴 5개 항목이 전부 거기 있다.
- 토큰 **실측값** 은 `frontend/src/index.css` (테마별 상이), 운영(감사·백로그)은 `DESIGN.md`.

아래는 **위반 시 리뷰 반려되는 불변 규칙**이다. props·예시 코드·세부 레이아웃이 필요하면
`DESIGN_SYSTEM.md` §12 를 읽는다.

- **토큰만 쓴다.** JSX 내 raw hex 금지, 고정 팔레트(`text-white`, `bg-gray-*`) 금지 —
  `text-foreground` / `text-muted-foreground` / `bg-card` / `bg-secondary` 등 테마 토큰을 쓴다.
  차트·캔버스는 `--chart-*` 우선. 색과 라운딩은 테마마다 값이 달라지므로 고정값이 곧 버그다.
- **카드는 `MacCard`(flat).** 페이지에서 `bg-card border` div 를 직접 조합하지 않는다
  (DESIGN.md D-004). 카드 제목을 본문 `<h2>` 로 중복하지 않는다.
- **D-266(2026-12-19, 1차 전환됨)**: `InfoHint` 는 아이콘 없이 라벨·머리글 자체 hover(라벨 안·바로 뒤에 둔다) · 상태 원·상태 열 없이 이상만 색 글자(`LEVEL_TEXT`·`LevelSr`, `LevelIcon` 은 없앰) · 라벨·머리글 `font-semibold text-foreground` · 둥근 모서리 기본(아래 모서리).
- **모서리**: **기본은 둥근 모서리**(D-266 — 버튼·입력 6px, 카드·대화상자 8px) — 모든 `rounded-*` 가 `--corner` 배율(기본 1)을 곱하고, 설정 > 화면 「모서리」에서 각진 모서리(D-258)를 고를 수 있다.
  코드는 토큰 클래스만 쓴다: 카드 `rounded-lg`(MacCard 내장) · 버튼/입력 `rounded-xl` · 글자 칩 `rounded`(알약형 `rounded-full` 은 점·아바타·스위치 전용). `rounded-none`·`rounded-[Npx]` 로 직접 정하지 않는다.
  전 단계(`rounded`·`sm`·`md`·`lg`·`xl`·`2xl`)가 `--radius` 기준 theme-aware 다(P3).
- **per-cluster 페이지는 `ClusterSidebar` `iconOnly` 필수.** 페이지 내 `<select>` 클러스터
  선택기 금지, `seq` 노출 금지, `onReorder` 금지. 보조 사이드바는 메인 사이드바에 flush
  (좌측 공백 0) — 행 전체에 좌측 패딩이나 `mx-auto` 를 주지 않는다.
- **SSH/exec 콘솔은 콘솔 패턴 필수.** 좌(컨트롤)/우(결과) 한 로우, stdout/stderr 는
  `ExecOutputTabs`, 로그는 `LogViewer`(plain `<pre>` 금지), 최상단에서 `useTerminalEnvSync` 호출.
  적용 화면: `/bulk-exec` `/mc` `/etcdctl` `/cilium-trace` `/isilon-nfs`
  (+ 신규 콘솔 전부). 세부 예외(`/isilon-nfs` 의 `ExecOutputTabs` 미적용 등)는 `DESIGN_SYSTEM.md` §12.6.
- **실행 → 결과 화면(`DESIGN_SYSTEM.md` §12.6.1).** 좌 제어(≤320px, 하단 고정 실행 바) / 우 결과. **실행 로그 영역은 두지 않고
  오류는 toast**(루트 `CLAUDE.md` §riverjin839 custom 요청). 조회 명령은 확인 없이 실행·변경 명령만 danger 확인, 입력 중 위험 배지, 결과는 모드별 보관.
  신규 실행형 화면은 이 패턴으로 시작하고 기존 화면은 재구성할 때 이 패턴으로 옮긴다.
- **접근성**: 아이콘 전용 버튼은 `title` + `aria-label` 병행. 셸 flyout 안의 항목은 `FlyoutLink`/`FlyoutAction`
  만 쓴다(`DESIGN_SYSTEM.md` §12.8 — plain 버튼은 키보드 내비에서 빠진다).
- **권한 UX**: 서버가 operator 이상을 요구하는 실행/추가/수정/삭제/저장 버튼은 viewer 에게 숨기지 않고
  `useCanOperate()` 로 `disabled` + 사유(`withHint`)를 붙인다 (`DESIGN_SYSTEM.md` §12.9).
- **Tailwind 만.** 인라인 스타일·CSS modules·styled-components 금지.
- **조합 규칙(`DESIGN_SYSTEM.md` §12.12 — AI 템플릿 티 방지).** 페이지 `<h1>` 1개(공용 PageHeader, 아이콘 타일 금지) ·
  KPI 타일 행 금지 · 정상 상태는 중립색(상태색은 비정상에만) · 카드는 1단
  `rounded-lg`(단일 요소 래핑·카드 안 카드·수제 헤더 금지 — 헤더는 MacCard `actions` 등 슬롯) · 본문 컨테이너는 `PageShell`
  밀도 3종(콘솔/허브/문서, 그 외 `max-w-[NNNNpx]` 금지) · 글꼴은 번들 Pretendard 하나 + 시스템 스택 대체(웹폰트 CDN 금지 — npm 번들만, 새 화면도 화면별 글꼴 지정 금지 — ESLint `FONT_RE`, D-260) ·
  빈 상태는 `common/EmptyState` 만 · 카테고리 색은 `--chart-*` 만 · 이모지·⚠✓✗ 문자 아이콘 금지 ·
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
