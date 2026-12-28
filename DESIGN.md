# DESIGN.md — UX/UI 운영 문서

> **역할**: PEP 의 UX/UI 를 **현행화 → 개선포인트 → 고도화** 사이클로 운영하는 단일 관리 문서.
> **운영 주체**: `.claude/agents/ux-ui-designer.md` (전담 UX/UI 디자이너 에이전트) — 절차는
> `.claude/skills/ux-ui-designer/SKILL.md` 를 따른다.
> **규격 원천과의 관계**: 토큰/팔레트/컴포넌트 **규격**은 `DESIGN_SYSTEM.md`, 화면 **명세**는
> `docs/SCREENS.md`. 이 문서는 그 규격이 실제 코드에 얼마나 적용돼 있는지 **점검·기록·운영**한다.
> **이 파일에 두는 것**: §1 현행 지표 · §2 **열린** 백로그. 지난 기록은
> `docs/design/` 에 있다 — 라운드별 감사 원문 `audits/R4-NN.md`(완료 항목 포함), 점검 이력 `audits/LOG.md`,
> 고도화 로드맵 `ROADMAP.md`. 이 파일은 30KB 이하로 유지한다.

사용법 예시: "DESIGN.md 현행화해줘" / "디자인 감사 돌려줘" / "D-003 처리해줘".

---

> **규격은 여기 없다** — 토큰·팔레트·글꼴·컴포넌트 규격은 `DESIGN_SYSTEM.md`, 실측 토큰값은 `frontend/src/index.css`,
> 작업 중 지킬 불변 규칙은 `frontend/CLAUDE.md` §UI Design System. 이 파일은 지표와 열린 백로그만 둔다.
> (예전의 Colors·Typography·Components 명세 요약은 범용 디자인 스킬용이었고 D-263 으로 걷어냈다.)

---

## 1. 현행화 (Current State)

_최근 감사일: **2026-12-20** (R-4 17차 — 디자인 일관성 전수 감사). 최근 현행화: **2026-12-18** (문서-코드 대조 — pages 96 / components tsx 468). 정량 재집계: 4회차 2026-10-13, 3회차 2026-10-08, 2회차 2026-09-10, 1회차 2026-07-19_

### 1.1 디자인 시스템 요약

- **테마**: `manager`(Manager 클래식, 기본 D-262)·`dark` 2종(D-269) — 전수는 `DESIGN_SYSTEM.md` §12.1.
- **레이아웃**: MacCard 섹션 카드(헤더 슬롯 `icon`·`description`·`titleExtra`·`actions`, D-122) + ClusterSidebar(iconOnly, 56px 레일) + 페이지 밀도 `PageShell` 3종(콘솔/허브/문서, D-123). Health Hero(`/cluster-overview`)는 화면 통합으로 제거(D-239) — KPI 타일 행은 예외 없이 금지.
- **타이포**: Pretendard 번들(D-260) 다음 시스템 폰트 스택(D-131) — sans 는 `tailwind.config.js` `fontFamily.sans` = `index.css` body(한글 Apple SD Gothic Neo·맑은 고딕), mono 는 `ui-monospace` 계열(터미널 기본과 동일). 웹폰트 CDN 없음(폐쇄망 동일 렌더). 위계 4단: h1 `text-xl` · 카드 제목(MacCard) · 본문 `text-sm` · 보조 `text-xs`, 숫자 `tabular-nums`.
- **차트**: Bullet Chart(SVG) · Sparkline — Gauge/Pie 비추천.
- **DESIGN_SYSTEM.md 적용 로드맵 상태**: W3(Health Hero)·W4(접근성 패스)·W5(차트 교체) 완료,
  W1(raw hex 전수 치환)·W2(shadcn 5종 도입 + 어댑터) 모두 2026-10-20 완료(R-1·R-2).

### 1.2 정량 준수 지표 (스냅샷)

> **D-277(2026-12-20)**: raw hex·고정 팔레트·흑백 고정색·장식 효과(그라디언트·hover-lift·큰 그림자·blur·`transition-all`) 금지와 그 lint 를 걷었다 — 아래 해당 지표·§1.3 의 hex·팔레트 예외는 이력이다.

| 지표 | 건수 (최초 2026-07-19 → 굵은 글씨가 최신값) | 목표 | 비고 |
|---|---|---|---|
| JSX 내 raw hex 색상 | 130건 / 22파일 → Recharts/SVG 계열 이관 완료 | 화이트리스트 외 0 | D-005 처리: `--chart-1~8` 신설 + 4파일 이관. **2026-10-20 R-1 완료**: 3D 토폴로지·패킷 흐름·서비스 아키텍처·마인드맵·ErrorBoundary 71건 토큰화 → `grep -rEo "#[0-9a-fA-F]{3,8}\b"` 232건 중 화이트리스트 13파일 231 + HTML entity 오탐 1 = **화이트리스트 외 0**. `.eslintrc.cjs` 가 hex Literal 을 막는다(§1.3 화이트리스트만 override) |
| 인라인 `style={{...}}` | ~~220건 / 71파일~~ → **180건** (2026-12-18 재측정) | 동적 계산 외 0 | 상위 파일은 그래프/캔버스 좌표 계산으로 정당. 색·배경 하드코딩성 인라인 혼재 (D-008) |
| 고정 팔레트(`text/bg-white·black·gray-*`) | ~~338건~~ **오탐 정정** → 실측 110건 (스크림 62 · 유색 배경 위 text-white 등 43 · gray-* 5) | gray-* 0 | D-003 처리: gray-* 5건 토큰 치환 완료. 스크림·유색 배경 위 text-white 는 허용 예외. **2026-12-18 재측정: white·black 84건 = 스크림 77 · 유색 배경 위 text-white 2 · 비-Tailwind 클래스명(`schedule-bg-white`) 2 · 위반 4 → 위반 0**, D-265 `BW_RE` lint 로 잠금 |
| 카드/버튼의 컨벤션 외 라운딩 | 해소 | 토큰 기준 준수 | D-002 판정: `rounded-md`=radius 토큰이 정본, 문서를 현행화. D-006: button `sm` 라운딩 base 통일 |
| ClusterSidebar 비-iconOnly | **0건** (26개 사용처 전부 준수) | 0 | ✅ 완전 준수 |
| 페이지 내 `<select>` 클러스터 선택기 | ~~0건~~ → ~~3건~~ (2026-10-08 재집계) → **0건** (2026-10-15 D-113 완료) | 0 | D-113: `IncidentAnalysisPage`·`OntologyPage`·`VersionGraphPage` → `ClusterSidebar iconOnly` + `useClusterRouteParam`. `CheckItemDetailPage` 3건은 실행 대상 폼 필드라 제외 |
| MacCard 미사용 수제 카드 div | 116줄 / 약 20개 페이지 → 1차 트랜치 8개 카드 전환 | 수렴 | D-004 1차: Settings·InfraTopology·NodeImages 완료. 잔여는 2회차 감사에서 재산정 |
| 접근성 (`aria-*` / 아이콘 버튼 라벨) | 공용 컴포넌트 폴더 아이콘 버튼 100% 라벨 보유 | aria-label 병행 | D-007 처리: 공용 4개 폴더 전수 보강(33건). pages/ 하위는 2회차 감사에서 점검 |
| **접근성 자동 스캔 (axe-core, 20 라우트)** | 2026-10-20 기준선: light **363** / dark **56** 위반 노드(critical 6·serious 357/50, rule 3종 — color-contrast 318·11, aria-hidden-focus 39·39, select-name 6·6) → 같은 날 공용 수정(`--muted-foreground` 47%→43%, `SidePane` 닫힘 `inert`, select 라벨) 후 재측정 **light 15 / dark 7 (critical 0)** → D-152 반영 후 **light 0 / dark 0** → 2026-10-21 14차 수정·로딩 화면 대비 수정 후 로컬 재측정 **light 0 / dark 0**(앱 마운트 대기 보강) | critical 0 · serious ≤ 20 (양 테마) | R-3. 측정 `python3 scripts/a11y/axe_scan.py --out <dir> [--themes light,dark] [--fail-on serious]`(vite·backend 기동 + `admin` 계정 필요). 잔여는 D-152 |
| **[조합] h1 class 문자열 종류 / h1 없는 페이지** | ~~22종 / 11~~ → **PageHeader 1종 + 예외 4(인증 2·팝업 2) / 0** (2026-10-14) | 1 / 0 | D-117 ✅ |
| **[조합] KPI 타일 로컬 구현** | ~~10+ 종 / 14페이지~~ → **0** (HealthHero Hero 예외, 5칸 이상은 한 줄 표) | 공용 `StatTile` 1 또는 표 | D-118 ✅ |
| **[조합] `bg-card` + `rounded-xl` / `2xl` / `lg`** | ~~195 / 75 / 80~~ → **카드 0** (남은 83 / 0 / 35 는 버튼·입력·세그먼트 토글, 2026-10-14) | 카드 0 | D-121 ✅ |
| **[조합] `shadow-lg+` · 비모달 `backdrop-blur` · hover-lift** | ~~89 · 24 · 9~~ → **떠 있는 레이어만 · 0 · 0** (그라데이션·`transition-all`·장식 ping 0) | 0 · 0 · 0 | D-121 ✅ — `FX_RE` lint |
| **[조합] 장식 고정 팔레트 7계열(blue·orange·purple·violet·indigo·cyan·pink)** | ~~329~~ → ~~81~~ → **0** / allowlist ~~21~~ → **0** 파일 (2026-10-15 D-120 완료) | 0 (`--chart-*` 이관) | D-120 완료 — allowlist·override 삭제, 예외 없이 lint 차단. 3D 그래프 hex 도 0(`lib/chartTokens.ts`; FlowGraph3D·Topology3D 는 R-1 에서 마저 이관). MindMap 사용자 저장 노드 색은 데이터라 예외 |
| **[조합] uppercase 아이브로우(`uppercase tracking-wider`)** | ~~177 / 74파일~~ → ~~2 (MacCard·Card 헤더)~~ → **0** (Phase 3 — 헤더 제목에 데이터가 들어와 예외도 제거) | 0 | D-125 ✅ — `EYEBROW_RE` lint(예외 없음) |
| **[조합] 이모지(주석 제외 JSX·TS 줄)** | ~~162~~ → **사용자 데이터만**(클러스터 아이콘 피커·운영레벨·애드온 저장값·리액션·문서 템플릿) | 0 (데이터 예외) | D-126 ✅ |
| **[조합] EmptyState 공용 import 페이지 / "클러스터를 선택하세요" 구현 방식** | ~~10/72 / 5종~~ → **52/72 / 1종** | 빈 상태 있는 페이지 전부 / 1 | D-124 ✅ |
| **[조합] 페이지 루트 `max-w-*` 폭 종류** | ~~12+~~ → **3 (PageShell console·hub·doc)** — 62/72 페이지, 예외 10 | 3 (밀도 클래스) | D-123 ✅ — `WIDTH_RE` lint |
| ~~**[조합] 실행 버튼 로그 미구현 / `RunLogPanel` 사용처**~~ | ~~12 / 7~~ → ~~D-136 범위 0 / 61파일·화면키 64~~ → **지표 폐기** (2026-12-14 `RunLogPanel` 제거, D-261) | — | D-128·D-135·D-136 → D-261 로 대체 |
| **[조합] MacCard 수제 헤더 / 카드 안 카드 / `CardHeader` 류 로컬 헬퍼** | ~~약 50 / 3 / 1~~ → **0 / 0 / 0** (반복 아이템 타일·제목 있는 표 카드는 허용) | 0 | D-122 ✅ |
| **[조합] 외부 웹폰트 CDN / Settings 0 고정 pill** | ~~2(Inter·JetBrains Mono) / 11~~ → **0 / 0** | 0 | D-131 ✅ · D-130 ✅ |
| **[조합] AI 템플릿 티 2차 — 아이콘 타일 · 측면 강조선 · `text-3xl+`/`font-bold` · `Sparkles` · focus 없는 hover 버튼** | ~~13 · 10 · 72 · 7 · 11~~ → **0 · 0 · 0 · 0 · 0** (2026-12-04) | 0 | D-249~D-255 ✅ — `SLOP_RE` lint |
| **[일관성] radius 별칭(`rounded-sm`·`md`·`2xl`) / 수제 버튼 클래스 조합 / 모달 스크림 단계** | 2026-12-20 17차 기준선: 559 · 247종 · 6단계 → **0 · 183종(주 버튼 52→6) · 1** | 0 · 수렴 · 1 | D-281 ✅(`RADIUS_RE` lint) · D-282 부분 · D-283 ✅ |
| **[일관성] 표 머리글 클래스 조합 / 수제 분절 토글** | 2026-12-21 17차 2라운드: 82종 · 22곳(+`p-[2px]` 4곳) → **9종(간트·격자·행 머리글 예외) · 0** | 1 + 예외 · 0 | D-300 ✅(`check_sheets.py`) · D-301 ✅(`SEG_RE` lint) |

### 1.3 허용 예외 (위반으로 세지 않음)

| 예외 | 사유 |
|---|---|
| ~~three.js/canvas/Recharts 계열 파일의 hex~~ → **폐지(R-1, 2026-10-20)** | 클래스를 못 쓰는 렌더러도 `cssVarColor`+`useThemeColorKey` 로 토큰을 읽는다(§12.12-7). hex 허용 파일은 아래 "raw hex 화이트리스트" 행만 |
| 컬러픽커 기본값 prop (`defaultBg="#..."`) | 색상 값 자체가 데이터 |
| 외부 서비스 고유색 (Jira `#0052CC` 등) | `brand.*` 토큰 경유로 관리 |
| portal/tooltip 위치 계산 인라인 스타일 | 런타임 좌표 — Tailwind 로 표현 불가 |
| `bg-black/60` 모달 스크림 (~62건/20파일) | 레포 공통 모달 백드롭 컨벤션 — 테마 중립(양 테마 성립) |
| 유색 배경(status/primary) 위 `text-white` | 대비가 배경색으로 보장됨 |
| ~~WebGL(ForceGraph3D) 엣지 alpha-hex~~ → **폐지(R-1)** | ForceGraph3D 는 `cssVarColor(token, {alpha})` 의 hsla 문자열을 파싱한다(VersionGraph·FlowGraph3D 실사용) |
| 폼 필드 클러스터 `<select>` (R-4 15차, `/cidr` "클러스터에 적용" 대상) | 화면 스코프 선택기가 아니라 저장 대상을 고르는 입력 — `DESIGN_SYSTEM.md` §12.5 예외 |
| raw hex 화이트리스트 (R-1, `.eslintrc.cjs` `HEX_ALLOWED_FILES`) | `lib/terminalThemes.ts`(ANSI·xterm 리터럴) · `lib/clusterIconBuilder.ts`(저장되는 data URL SVG) · `lib/colorPatterns.ts`·컬러 input 기본값(`PageStyleManager`·`OperationLevelsManager`·`TerminalAppearanceSettings`·`WorkItemForm` `defaultBg`)·`RichTextEditor` 배경 프리셋(사용자가 골라 저장하는 색) · `lib/brandIcons.ts`(로고 path) · `lib/exportView.ts`·`serviceArch/exportDiagram.ts`(내보낸 파일의 흰 배경) — 색 값 자체가 데이터이거나 CSS 변수가 해석되지 않는 출력 |

---

---

## 2. 개선포인트 백로그 (Backlog) — 열린 항목만

상태: `대기` → `진행중` → `완료`/`보류`(`부분`은 일부 단계만 끝난 상태). 심각도: `높음`(사용성·접근성 실질 저해) /
`중간`(일관성 훼손) / `낮음`(cosmetic). ID 는 재사용 금지 — 다음 ID 는 마지막 번호 + 1 이다(현재 마지막 **D-340**).

- **여기에는 열린 항목만 둔다.** 감사 라운드의 발견 원문(문제·영향·근거 줄)은 `docs/design/audits/R4-NN.md` 에 쓰고,
  이 표에는 한 줄 요약과 원문 링크만 둔다. 완료되면 이 표에서 행을 빼고 라운드 파일의 상태를 `완료 (일자)` 로 고친다.
- **결정의 현행 여부(유효/대체됨)는 `docs/DECISIONS.md` 가 원천이다** — 새 D-번호는 라운드 파일·이 표와 결정 대장에 함께 등록한다.
- 한 줄이 1,000자를 넘지 않게 쓴다 — 긴 근거는 라운드 파일 항목에 둔다.

| ID | 영역 | 문제 (요약) | 심각도 | 상태 | 원문 |
|---|---|---|---|---|---|
| D-266 | 조합 | 설명 hover 는 라벨 자체 · 상태 점 없음 · 굵은 라벨 · 둥근 모서리 기본 — 1차 전환 끝, 아이콘 전용 상태 원(`CIRCLE_ICON`) 2차 남음 | 중간 | 부분 | [`audits/R4-16.md`](docs/design/audits/R4-16.md) |
| D-276 | 배치 | 피츠의 법칙 전 화면 공통(`DESIGN_SYSTEM.md` §12.16) — 새 화면·목업은 적용, 기존 화면은 고칠 때 전환 | 중간 | 대기 | [`audits/R4-16.md`](docs/design/audits/R4-16.md) |
| D-282 | 컴포넌트 | 수제 버튼 → `ui/button` 모양 — 1차(주·위험·아웃라인 137곳) 끝, ghost·아이콘·조건부 버튼 2차 남음 | 중간 | 부분 | [`audits/R4-17.md`](docs/design/audits/R4-17.md) |
| D-285 | 컴포넌트 | 17차 잔여 — ~~표 머리글 85종 `SHEET_TH` 통일~~(D-300) · ~~세그먼트 토글 22곳 `SegTabs`~~(D-301) · `role="tab"` 수제 탭 · 기본 테마 표면 토큰 겹침 · 불투명도 최대 11단계 · 빈/로딩 상태 · h2/h3 44종 · 375px | 중간 | 부분 | [`audits/R4-17.md`](docs/design/audits/R4-17.md) |

### 2.1 D-번호 찾기 (아카이브)

코드 주석·다른 문서의 `DESIGN.md D-###` 참조는 아래 파일에서 찾는다. 정량 재집계·감사 실행 기록은
[`docs/design/audits/LOG.md`](docs/design/audits/LOG.md), 중장기 과제는 [`docs/design/ROADMAP.md`](docs/design/ROADMAP.md).

| ID 범위 | 라운드 | 파일 |
|---|---|---|
| D-001~D-010 | 1회차 전수 감사·후속 | [`audits/BASELINE.md`](docs/design/audits/BASELINE.md) |
| D-011~D-019 | R-4 1차 — 홈·대시보드·운영점검·업무 | [`audits/R4-01.md`](docs/design/audits/R4-01.md) |
| D-020~D-031 | R-4 2차 — K8s상세관리·K8s자원관리·일일점검리뷰·LAKE | [`audits/R4-02.md`](docs/design/audits/R4-02.md) |
| D-031~D-040 | R-4 3차 — 클러스터 정보 수정 `/cluster-manage/:id/edit` | [`audits/R4-03.md`](docs/design/audits/R4-03.md) |
| D-041~D-053 | R-4 4차 — 클러스터 관리 목록 `/cluster-manage` | [`audits/R4-04.md`](docs/design/audits/R4-04.md) |
| D-054~D-060 | R-4 5차 — 홈 모드 분기·전역 네비게이션 IA | [`audits/R4-05.md`](docs/design/audits/R4-05.md) |
| D-061~D-068 | R-4 6차 — 점검 체계 IA — 매트릭스 중심 재편 | [`audits/R4-06.md`](docs/design/audits/R4-06.md) |
| D-069~D-085 | R-4 7차 — Main UI 상용화 진단 — 앱 셸·홈·로그인 | [`audits/R4-07.md`](docs/design/audits/R4-07.md) |
| D-086~D-100 | R-4 8차 — 인프라 토폴로지·서비스 토폴로지·Pod 병목 | [`audits/R4-08.md`](docs/design/audits/R4-08.md) |
| D-101~D-116 | R-4 9차 — 관측·장애 대응 — 알람 인박스·K8s 이벤트·AI 장애 분석 | [`audits/R4-09.md`](docs/design/audits/R4-09.md) |
| D-117~D-136 | R-4 10차 — AI 개발티 — 조합 수준 전수 감사 | [`audits/R4-10.md`](docs/design/audits/R4-10.md) |
| D-137~D-152 | R-4 11차 — 미리뷰 화면 순회 — 스크립트·배치잡·플레이북·Isilon·노드 스펙·Q&A·명령어·스프린트·멤버·K8s 접근 권한·문서 | [`audits/R4-11.md`](docs/design/audits/R4-11.md) |
| D-153~D-168 | R-4 12차 — 미리뷰 화면 순회 — 작업 가이드·버전·노드 라벨·노드 이미지·노드 일괄 실행·시스템 담당자·주간보고·WBS·워크플로우·오… | [`audits/R4-12.md`](docs/design/audits/R4-12.md) |
| D-169~D-180 | R-4 13차 — 실행형 콘솔·PTY — etcdctl·커널 파라미터·mc·Cilium·패킷 흐름·k9s·노드 SSH | [`audits/R4-13.md`](docs/design/audits/R4-13.md) |
| D-181~D-191 | R-4 14차 — 관측 3화면 — 관측 지표·클러스터 추이·파드 로그 | [`audits/R4-14.md`](docs/design/audits/R4-14.md) |
| D-192~D-247 | R-4 15차 — 지식·기타 9화면 — 마인드맵·온톨로지·기술 동향·서비스 아키텍처·주요 링크·Jira 엑셀·CIDR·아일랜드·버전 그래프… | [`audits/R4-15.md`](docs/design/audits/R4-15.md) |
| D-248~D-266 | R-4 16차 — AI 템플릿 티 재감사 + UI/UX 스킬 코드 | [`audits/R4-16.md`](docs/design/audits/R4-16.md) |
| D-281~D-285·D-300·D-301·D-331·D-332·D-335~D-339 | R-4 17차 — 디자인 일관성 전수 감사(하드코딩 값·같은 값 변형·중복 UI·반응형·타이포) | [`audits/R4-17.md`](docs/design/audits/R4-17.md) |

> 범위는 그 파일에 든 최소~최대 ID 다. 라운드 표에 나중에 덧붙은 항목(예: 15차의 D-239~D-247, 16차의 D-256~D-262)도
> 그 라운드 파일에 있다. `D-031` 은 2차·3차에 각각 하나씩 있다(R4-03 머리말).

## 3. 고도화 로드맵 · 4. 점검 이력

- 로드맵: [`docs/design/ROADMAP.md`](docs/design/ROADMAP.md)
- 점검 이력: [`docs/design/audits/LOG.md`](docs/design/audits/LOG.md) — 새 감사·처리 1회마다 항목 1개를 맨 아래에 붙인다.
