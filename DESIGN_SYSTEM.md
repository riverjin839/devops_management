# PEP (Platform Engineering Portal) — Design System

> **Stack**: React 18 + TypeScript + Tailwind CSS + Recharts + shadcn/ui (Radix)
> **Mode**: 기본 바탕 테마·테마 수는 `docs/DECISIONS.md` D-262 를 따른다(전수는 §12.1·`stores/themeStore.ts` `THEMES`).
> 이 문서의 "Ops Slate" 다크 규격은 `html.dark` 테마에 해당한다. §1~§5 는 2026-05 초기 검토 기록이고, 현행 규격은 §12 가 우선한다.
> **Source of truth**: 규격 근거는 이 문서, 토큰 **실측값**은 `frontend/src/index.css` (테마별 상이).
> 컴포넌트는 토큰만 참조해야 함. 운영(감사·백로그)은 `DESIGN.md`.
> **검증**: ui-ux-pro-max v2.5.0 (50+ 스타일 / 161 팔레트 / 57 페어링 / 25 차트) 데이터와 대조 확정.

---

## 0. 사용 맥락

- **사용자**: 운영(Ops/SRE) 엔지니어
- **사용 패턴**: 09/13/18 KST 정기 점검 + 인시던트 발생 시 장시간 응시
- **핵심 요구**: ① 0.5초 안에 전체 상태 인지 ② 색맹 안전 ③ OLED 친화 ④ 정확한 숫자 비교 ⑤ 키보드 우선

---

## 1. 스타일 — 후보 3개 비교

> 2026-10 정합(D-134): 아래 표는 2026-05 스타일 검토 기록이다. 채택 결과는 **§12.12 조합 규칙이 우선**한다 — KPI 타일 행은 금지(유일한 예외였던 `/cluster-overview` Health Hero 는 2026-10-22 화면 통합으로 제거), 본문 밀도는 §12.12-5 밀도 3종(`PageShell`)으로 구현한다.

ui-ux-pro-max 검색에서 운영 도구에 매칭된 상위 3개 (출처: `styles.csv`).

| # | 스타일 카테고리 | 키워드 | 장점 | 단점 | 적합도 |
|---|---|---|---|---|---|
| **A** | **Real-Time Monitoring** | live status, streaming charts, alert pulse, status indicators | 운영 도메인 직격, status color 4단계 패턴 검증, light/dark 모두 지원, WCAG AA | pulse/blink 애니메이션 과하면 피로 — `prefers-reduced-motion` 필수 | ⭐⭐⭐⭐⭐ |
| **B** | **Data-Dense Dashboard** | 12-col grid, compact tables, minimal padding (8-12px) | 정보 밀도 ↑ (운영자가 한 화면에서 다 보고 싶어함), 12-col grid 표준 | 과도한 밀도는 인지 부하 — 컴포넌트별 여백 규칙 엄격해야 | ⭐⭐⭐⭐⭐ |
| **C** | **Executive Dashboard** | large KPI (24-48px), traffic-light indicators, 4-6 cards max, sparkline | 한눈에 인지 (Health Hero에 부분 활용 가치), 인지 부하 낮음 | 정보 밀도 부족 — 본문 영역엔 불충분 | ⭐⭐⭐ |

### ✅ 최종 채택: **A + B 하이브리드**
- ~~**Health Hero(`/cluster-overview` 전용)**~~ → 2026-10-22 `/cluster-overview` 를 `/clusters`·`/observability` 로 통합하며 제거(D-239). KPI 행을 두는 화면은 이제 없다(§12.12-2)
- **본문(메트릭/플레이북/히스토리)** → B (Data-Dense Dashboard) — 표·목록 중심, 페이지 밀도는 §12.12-5 콘솔/허브/문서 3종
- **근거**: 운영 모니터링은 "상단 hero에서 즉시 인지 → 하단에서 상세 분석" 2단 흐름이고, 단일 스타일로는 두 요구를 동시에 만족할 수 없음. 스킬 데이터의 #1·#5·#6 결과가 같은 결론을 가리킴.

**면(fill) / 글자(text) 분리와 사용 규칙** (P0·P1, 2026-09):

- `bg-status-*` · `border-status-*` · `fill-status-*` 는 위 면 토큰(`--status-*`)을, `text-status-*` 는
  테마별로 4.5:1 을 보장하는 글자 토큰(`--status-*-text`)을 탄다 (`tailwind.config.js` `extend.textColor`).
- 배지 표준 조합: `bg-status-X/10 text-status-X border-status-X/30` (X = healthy·warning·critical·info·unknown).
  옅은 카드 tint 는 `bg-status-X/5`. `dark:` 변형을 따로 달지 않는다 — 토큰이 테마를 따라간다.
- 고정 팔레트(`emerald`·`red`·`blue` 등)·raw hex 를 막던 ESLint 규칙은 D-277(2026-12-20)로 걷었다 — 색은 자유다. status 토큰은 테마를 따라가는 기본값으로 남는다.

> **이전 제안과의 델타**: "Linear-inspired Dense Pro"는 검증 데이터엔 직접 매칭 없음 → **Real-Time Monitoring + Data-Dense Dashboard** 공식 패턴으로 교체. 시각 인상은 비슷하지만 출처가 명확해짐.

---

## 2. 컬러 팔레트 (다크 테마 값)

> 기본 테마는 `manager`(D-262), 바탕 테마는 17종이다 — 현행 결정은 `docs/DECISIONS.md`. 이 절과 §1·§3~§5 의 "후보 비교"는 2026-05 초기 검토 기록이다. 이 절의 Ops Slate 값은 `html.dark` 의 토큰 값 기록이다 — 실측값 원천은 `frontend/src/index.css`, 테마 매트릭스는 §12.

### 검증: 161 팔레트 중 모니터링 적합 후보

ui-ux-pro-max `colors.csv` 검색 결과:

| Rank | Product Type | Background | Card | Notes |
|---|---|---|---|---|
| 1 | **Smart Home / IoT Dashboard** | `#0F172A` | `#1B2336` | "Dark tech + status green" |
| 2 | Financial Dashboard | `#020617` | `#0E1223` | 더 어둡지만 OLED 번인 위험 ↓는 미미, 텍스트 contrast 빡빡 |

### ✅ 최종 채택: **"Ops Slate"** (IoT Dashboard 베이스 + Real-Time Monitoring status 색)

> **근거 (한 줄)**: IoT Dashboard 팔레트가 "온도/상태/연결성"이라는 K8s 모니터링과 동일 멘탈 모델을 가지고 있고, status accent로 정의된 `#22C55E`가 운영 도구의 healthy 표준임. background `#0F172A`는 OLED 친화 + Tailwind `slate-900` 표준이라 shadcn/ui와 무충돌.

#### 2.1 Surface Tokens

| Token | HEX | HSL | 용도 |
|---|---|---|---|
| `background`        | `#0F172A` | `222 47% 11%` | 페이지 배경 (slate-900) |
| `surface`           | `#1B2336` | `222 30% 16%` | 카드 표면 (Smart Home Card) |
| `surface-elevated`  | `#272F42` | `224 26% 21%` | 모달·팝오버·hover (Smart Home Muted) |
| `border`            | `#334155` | `215 25% 27%` | 카드 테두리 (slate-700) |
| `border-subtle`     | `#1E293B` | `217 33% 17%` | 표 행 구분선 (slate-800) |

**Surface Container 5단계** (W3, Material Theme Builder 벤치마킹 — `index.css`/`tailwind.config.js` 실제 구현):
톤 차이로 깊이감을 준다(상자 그림자는 §12.17). 중첩된 패널(카드 안 카드,
사이드바 안 서브패널 등)에서 표면 단계를 구분할 때 사용 — `bg-surface-container-lowest` ~
`bg-surface-container-highest` (라이트: lowest=가장 밝음(바탕) → highest=가장 진함/도드라짐,
다크: 반대로 lowest=배경과 동일(sunken) → highest=가장 밝음(elevated)). 테마별 실제 HSL 값은
`index.css` 참고.

#### 2.2 Text Tokens

| Token | HEX | HSL | 용도 |
|---|---|---|---|
| `foreground`         | `#F8FAFC` | `210 40% 98%` | 본문 텍스트 (slate-50) — contrast 16.1:1 ✓ AAA |
| `muted-foreground`   | `#94A3B8` | `215 20% 65%` | 보조 텍스트 (slate-400) — contrast 7.5:1 ✓ AAA |
| `disabled-foreground`| `#475569` | `215 19% 35%` | 비활성 텍스트 (slate-600) |

#### 2.3 Brand Tokens

| Token | HEX | HSL | 용도 |
|---|---|---|---|
| `primary`            | `#3B82F6` | `217 91% 60%` | 액션·링크·active tab (blue-500) |
| `primary-foreground` | `#FFFFFF` | `0 0% 100%`   | primary 위 텍스트 |
| `ring`               | `#3B82F6` | `217 91% 60%` | focus ring (primary와 동일) |

#### 2.4 Status Tokens (★ 운영 도구의 핵심)

ui-ux-pro-max `Real-Time Monitoring` + `Executive Dashboard` 가이드 기준 — **모두 WCAG AA 통과 + 색맹(Deuteranopia) 구분 가능**.

| Token | HEX | HSL | 용도 |
|---|---|---|---|
| `status-healthy`    | `#22C55E` | `142 71% 45%` | Healthy / OK / Running (green-500) |
| `status-warning`    | `#F59E0B` | `38 92% 50%`  | Warning / Degraded (amber-500) |
| `status-critical`   | `#DC2626` | `0 84% 50%`   | Critical / Down / Failed (red-600) |
| `status-unknown`    | `#6B7280` | `220 9% 46%`  | Unknown / Pending (gray-500) |
| `status-info`       | `#0EA5E9` | `199 89% 48%` | Info / Streaming update (sky-500) |

각 status에 대응하는 **부드러운 배경**(badge/alert용):

| Token | HEX (10% alpha) | 용도 |
|---|---|---|
| `status-healthy-bg`  | `rgba(34,197,94,0.10)`  | Healthy badge bg |
| `status-warning-bg`  | `rgba(245,158,11,0.10)` | Warning badge bg |
| `status-critical-bg` | `rgba(220,38,38,0.10)`  | Critical badge bg |
| `status-unknown-bg`  | `rgba(107,114,128,0.10)`| Unknown badge bg |

> **이전 제안과의 델타**:
> - 이전: 배경 `#0B0F1A` → **변경 → `#0F172A`** (Tailwind slate-900 = shadcn/ui 표준, 마이그레이션 비용 ↓)
> - 이전: primary `#5B8DEF` → **변경 → `#3B82F6`** (blue-500, shadcn/ui 기본값)
> - 이전: success `#3FB950` → **변경 → `#22C55E`** (green-500, ui-ux-pro-max 검증값)
> - 이전: critical `#F85149` → **변경 → `#DC2626`** (red-600, contrast 더 안전)
> - 이전: warning `#D29922` → **변경 → `#F59E0B`** (amber-500, 표준)
> - 이전 `pending` 보라 → **삭제** (4색만으로 충분, 5색은 인지 부하 ↑)

#### 2.5 Tailwind / CSS 적용 스니펫

```css
/* index.css */
:root.dark, .dark {
  /* Surface */
  --background: 222 47% 11%;
  --card: 222 30% 16%;
  --card-elevated: 224 26% 21%;
  --border: 215 25% 27%;
  --border-subtle: 217 33% 17%;

  /* Text */
  --foreground: 210 40% 98%;
  --muted-foreground: 215 20% 65%;

  /* Brand */
  --primary: 217 91% 60%;
  --primary-foreground: 0 0% 100%;
  --ring: 217 91% 60%;

  /* Status (raw HEX 사용 금지 — 반드시 이 토큰만) */
  --status-healthy:  142 71% 45%;
  --status-warning:   38 92% 50%;
  --status-critical:   0 84% 50%;
  --status-unknown:  220  9% 46%;
  --status-info:     199 89% 48%;
}
```

```js
// tailwind.config.js (extend.colors)
status: {
  healthy:  'hsl(var(--status-healthy)  / <alpha-value>)',
  warning:  'hsl(var(--status-warning)  / <alpha-value>)',
  critical: 'hsl(var(--status-critical) / <alpha-value>)',
  unknown:  'hsl(var(--status-unknown)  / <alpha-value>)',
  info:     'hsl(var(--status-info)     / <alpha-value>)',
}
```

사용 예: `text-status-healthy`, `bg-status-critical/10`, `border-status-warning/30`

---

## 3. 폰트 페어링

### 검증: 57 페어링 중 모니터링 도구 적합 후보

| Rank | Pairing | Heading | Body | Notes |
|---|---|---|---|---|
| **1** | **Dashboard Data** | Fira Code | Fira Sans | "Fira family cohesion. Code for data, Sans for labels" — 정확히 모니터링용 |
| 2 | Developer Mono | JetBrains Mono | IBM Plex Sans | "Developer-focused, CLI apps" — 우리 도구도 부합 |
| 3 | Science/Tech | Exo | Roboto Mono | 데이터 사이트, 다소 마케팅 톤 |

### ✅ 최종 채택(2026-12-17 개정, D-260): **Pretendard 번들 + 시스템 폰트 대체** — CDN 없음

> **[2026-12-17] D-260** — 본문 글꼴을 Pretendard Variable 로 바꿨다(사용자 결정). npm `pretendard` 의 dynamic subset
> (`pretendardvariable-dynamic-subset.css` + woff2 조각 92개, 3.1MB)를 `main.tsx` 에서 import 해 Vite 가 `dist/assets` 로 묶는다 —
> 프론트엔드 이미지(nginx) 안에 들어가므로 폐쇄망에서도 외부 요청 없이 나오고, 브라우저는 화면에 쓰인 글자 범위의 조각만 받는다.
> CSP `font-src 'self'` 그대로. 폐쇄망 안에서 이미지를 직접 빌드하면 Nexus npm 프록시에 `pretendard` 패키지가 있어야 한다.
> 아래 2026-10 표의 sans 스택은 Pretendard 다음 대체 글꼴로 남는다.

#### (이전) 2026-10 개정, D-131: 시스템 폰트 스택

> **근거**: 2026-05 에 채택했던 "Ops Stack"(Inter + JetBrains Mono + Pretendard, Google Fonts·jsDelivr CDN)은 실제로는
> body 가 시스템 스택으로 덮어써 Inter 가 본문에 쓰이지 않았고, CDN 은 폐쇄망 배포에서 실패해 `font-mono` 가 generic
> monospace 로 떨어졌다. 다운로드만 하고 쓰지 않는 폰트를 걷고, 화면·폐쇄망·터미널이 같은 글꼴로 그려지도록 시스템 스택으로 일원화했다.

| 역할 | 스택 | 정의 위치 |
|---|---|---|
| **UI(sans)** | `"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", Helvetica, Arial, sans-serif` | `tailwind.config.js` `fontFamily.sans` = `index.css` body |
| **Mono** | `ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace` | `tailwind.config.js` `fontFamily.mono` (터미널 기본 `XTERM_DEFAULT_FONT` 와 같은 계열) |
| **선택 폰트** | 없음(2026-12-18) — 전 화면·새 화면 Pretendard 고정. 페이지 스타일의 폰트 선택과 Geist·Outfit 번들은 삭제, 예전에 저장된 페이지 글꼴은 무시. ESLint `FONT_RE` 가 `font-serif`·`font-[..]`·`font-family` 지정을 막는다(고정폭·시트 셀 글꼴만 예외) | `.eslintrc.cjs` |

- 외부 폰트 CDN(`fonts.googleapis.com`·jsDelivr)을 `index.html`·CSS 에 넣지 않는다. 새 폰트가 필요하면 npm 패키지(`@fontsource`·`pretendard`)로 번들한다.
- 숫자는 `font-mono` 가 아니라 `tabular-nums` 로 자리를 맞춘다(코드·로그·PromQL 만 mono).
- 수량은 세 자리마다 쉼표 — `lib/utils` `formatNumber(n, 소수자릿수?)` 로 그린다(D-334, `StatTile` 숫자 값은 자동). 포트·버전·PID·연도·행 번호, 실행 명령·CSV·셀 복사 값, 그대로 입력받는 확인 숫자에는 쓰지 않는다.

#### 3.1 타입 스케일 (§12.12-10)

Tailwind 기본 스케일을 그대로 쓰고, 역할마다 한 단계만 쓴다.

| 역할 | 클래스 | 비고 |
|---|---|---|
| 페이지 제목(h1) | `text-xl font-semibold` | `PageHeader` 만 그린다 — 화면당 1개. 두 테마 모두 600 이라 카드 제목보다 먼저 읽힌다(D-332) |
| 카드 제목 | `text-base font-semibold text-foreground` (MacCard 헤더 내장) | 카드 안에 `<h2>` 를 중복하지 않는다 |
| 모달·서랍 제목 | `text-base font-semibold` (`DialogTitle`·`ConfirmDialog`·`SidePane` 내장) | 직접 그린 모달도 같다. 안의 소제목은 `text-sm font-semibold` (D-341) |
| 본문 | `text-sm` | 표·목록·폼 |
| 보조·라벨 | `text-xs text-muted-foreground` | 최소 12px — `text-xs` 는 화면 밀도 설정(기본 13px)을 따른다. `text-[11px]` 금지 |
| 큰 숫자 | `text-2xl`~`text-4xl font-semibold tabular-nums` | 사용처 없음(Health Hero 제거, D-239) |
| 코드·로그 | `font-mono text-xs` | LogViewer·ExecOutputTabs |

---

## 4. Health Hero 레이아웃 패턴

> ⚠ **은퇴한 패턴(기록용)** — `/cluster-overview` 전용이었고 2026-10-22 화면 통합으로 `HealthHero`·`ui/BulletChart` 와 함께 제거됐다(D-239). 새 화면에 쓰지 않는다 — §12.12-2 (D-118·D-134).

### 검증: 후보 비교

ui-ux-pro-max `landing.csv` 검색 결과:

| Pattern | 매칭 키워드 | 적합도 |
|---|---|---|
| **Bento Grid Showcase** | grid, modular, scannable, mobile stack | ⭐⭐⭐⭐⭐ |
| Real-Time / Operations Landing | live preview, key metrics, dark, status colors | ⭐⭐⭐⭐⭐ (정확히 우리 도메인) |
| Hero-centric | single CTA emphasis | ⭐⭐ |
| Split-Pane | content vs preview | ⭐⭐ |

### ✅ 최종 채택: **Asymmetric Bento Grid (12-col)** — Real-Time Operations 패턴의 hero 구획에 적용

> **근거 (한 줄)**: ui-ux-pro-max가 명시적으로 추천한 두 패턴이 **Bento Grid Showcase**와 **Real-Time / Operations Landing**이고, 둘의 교집합이 정확히 "비대칭 셀로 우선순위를 시각화하는 12-col grid". Hero+Cards는 1 KPI만 강조 가능, Split-Pane은 좌우 2분할만 가능 — Health Hero 는 1 hero + 4 KPI를 동시에 표현해야 함(이 구성은 `/cluster-overview` 한정).

#### 4.1 구조

```
┌─────────────────────────────────────────────────────────────┐
│  [ OVERALL HEALTH (Bullet) ]   │ [ CRITICAL ] [ WARNINGS ] │
│   Big number 94%                │   12          3           │
│   "Healthy" + bullet bar        │   + sparkline + sparkline │
│   col-span-6  row-span-2        │   col-span-3  col-span-3  │
│                                 │ ─────────────────────────│
│                                 │ [ LAST CHECK ][ NEXT     ]│
│                                 │   2m ago       in 4h 23m  │
│                                 │   col-span-3  col-span-3  │
└─────────────────────────────────────────────────────────────┘
```

#### 4.2 Tailwind 구현

```tsx
<section className="grid grid-cols-12 gap-4 auto-rows-[minmax(120px,auto)]">
  <HealthHeroBullet  className="col-span-12 lg:col-span-6 lg:row-span-2" />
  <CriticalCard      className="col-span-6  lg:col-span-3" />
  <WarningCard       className="col-span-6  lg:col-span-3" />
  <LastCheckCard     className="col-span-6  lg:col-span-3" />
  <NextCheckCard     className="col-span-6  lg:col-span-3" />
</section>
```

- 모바일(< sm): 자동 1~2 col reflow
- 셀 크기 = 정보 우선순위 (Hero 4×, KPI 1×) — Health Hero 내부 규칙이다. 다른 화면의 수치 요약은 `StatTile`(4개 이하) 또는 한 줄 표(§12.12-2)
- gap은 `--space-4` (16px) 고정
- 본문은 같은 12-col 격자 위에서 `col-span-12` / `col-span-8 + col-span-4` 등으로 자유 배치

---

## 5. 차트 타입

### 검증: 25 차트 타입 중 클러스터 상태 적합 후보

| Rank | Data Type | Best Chart | A11y Grade | 이유 |
|---|---|---|---|---|
| **1** | Performance vs Target (Compact) | **Bullet Chart** | **AAA** | 다중 KPI를 같은 화면에 — 우리 핵심 |
| 2 | Real-Time Streaming | Streaming Area / Moving Gauge | B | Pulse 애니, real-time 업데이트 |
| 3 | Heatmap / Intensity | **Heat Map** | B | cluster × time 매트릭스 — 우리 history |
| 4 | Anomaly Detection | Line Chart with Highlights | AA | 인시던트 분석용 |
| 5 | Trend Over Time | Line Chart (Sparkline) | AA | KPI 카드 미니 트렌드 |

### ✅ 최종 채택 — 3종

#### ① Bullet Chart (Health Hero 메인) — *Radial Gauge 대신 채택*
> **근거 (한 줄)**: ui-ux-pro-max 기준 **A11y AAA** (Gauge는 AA), 동일 셀에서 actual + target + threshold zone을 모두 표현 가능, 다중 KPI 비교 가능. Recharts 미지원이라 SVG 직접 구현 또는 D3 활용.
- **위치**: Health Hero 좌측 큰 셀(본문에 KPI 비교 카드를 따로 두지 않는다 — §12.12-2)
- **시각**: 가로 막대 + 타겟 마커 + 3-zone 배경 (`status-critical-bg` / `status-warning-bg` / `status-healthy-bg`)
- **Recharts 호환**: 제한적 → SVG 컴포넌트 직접 작성 권장

#### ② Sparkline (메트릭 카드 트렌드)
> **근거 (한 줄)**: ui-ux-pro-max `Trend Over Time` 결과 — Recharts 9/10 호환, 메트릭 카드(PromQL `MetricCard`) 1장 안에 "현재 값 + 최근 N분 추세"를 동시 표현하는 사실상 표준.
- **위치**: Critical/Warning/CPU/Memory 카드 하단
- **Recharts**: `<LineChart data={...} width={120} height={32}>` + 축/툴팁 숨김
- **색**: 추세에 따라 `status-healthy` / `status-critical` 자동 전환

#### ③ Heat Map (Recent Check History — cluster × time)
> **근거 (한 줄)**: ui-ux-pro-max `Heatmap / Intensity` — "time-based patterns (e.g., activity by hour × day)"가 정확히 우리 케이스. 표보다 패턴(특정 클러스터의 정기 warning) 발견에 압도적 우위.
- **위치**: Dashboard 하단 "Recent Check History" 섹션
- **구현**: CSS Grid + status 배경색 직접 구현 (라이브러리 불필요, ~30줄)
- **A11y 보강**: 셀에 `aria-label="cluster=prod time=09:00 status=critical"` + 호버 시 shadcn `<Tooltip>`으로 상세

### ❌ 비추천 차트 (이 프로젝트엔 부적합)

- **Pie / Donut (4+ slices)**: ui-ux-pro-max `no-pie-overuse` 룰 — 5+ 카테고리는 Bar로
- **Radial Gauge** (이전 제안): Bullet Chart가 같은 정보를 더 적은 공간 + 더 높은 A11y로 표현
- **3D Chart**: 정확한 값 읽기 불가
- **Streaming Area** (실시간): 우리는 5분 간격 polling이지 1Hz 스트림 아님 — 과한 패턴

> **이전 제안과의 델타**:
> - 이전 **Radial Gauge** → **Bullet Chart**로 교체 (A11y AAA 대 AA, 멀티 KPI 가능)
> - **Sparkline / Heat Map**은 그대로 유지 (검증 완료)

---

## 6. shadcn/ui 컴포넌트 매핑

| 용도 | shadcn/ui 컴포넌트 | 우리 적용 |
|---|---|---|
| 카드 컨테이너 | `Card` | 기존 `MacCard` → `Card` 어댑터로 통합. traffic-light 점 장식은 P3 에서 삭제 |
| 버튼 | `Button` | variants: `default` / `secondary` / `ghost` / `destructive` × `sm` / `default` / `lg` |
| 상태 라벨 | `Badge` | 색 dot + 텍스트 동시 표기 (a11y: 색만으로 의미 전달 금지) |
| 모달 | `Dialog`, `Sheet` (모바일 사이드바) | 현재 자체 모달 교체 — `ui/dialog` 래퍼가 뒤로가기로 닫기(§12.13)를 지원한다 |
| 툴팁 | `Tooltip` (Radix) | 현재 `PortalTooltip` 교체 — 키보드 트리거 자동 |
| 탭 | `Tabs` | Dashboard Overview / Operations / History 분리에 사용 |
| 액션 메뉴 | `DropdownMenu` | Top bar "+ Add" / "More" 메뉴 |
| 토스트 | `Sonner` | 현재 자체 Toast 검토 후 교체 |
| 표 | `Table` | Recent History 표 / 클러스터 목록 |
| 폼 | `Form` + react-hook-form + zod | Add Cluster / Add Metric 모달 |
| Input | `Input`, `Label`, `Select`, `Switch` | 폼 필드 표준화 |
| Skeleton | `Skeleton` | 자체 Skeleton 교체 |

설치: `npx shadcn@latest init` → 위 목록 순차 추가.
(패키지명이 `shadcn-ui` → `shadcn` 으로 바뀌었다. 2026.7 기준 `init` 시 **Base UI** 가 기본 프리미티브이며, Radix 도 계속 지원한다. shadcn 추상화 덕에 컴포넌트 API 는 동일하므로 기존 Radix 코드와 공존한다.)
AI(Claude Code)로 컴포넌트를 추가할 땐 `frontend/.mcp.json` 의 shadcn MCP 를 통해 레지스트리에서 실제 컴포넌트를 조회·설치한다(props 환각 방지).

---

## 7. 인터랙션 / 모션 토큰

값의 원천은 `frontend/src/index.css` 다(2026-12-19 코드 값으로 맞춤).

| Token | Value | 용도 |
|---|---|---|
| `--motion-fast`   | `150ms` | 호버, focus ring, 버튼 눌림 |
| `--motion-base`   | `200ms` | 토스트·팝오버 진입, 모달 열림 |
| `--motion-slow`   | `300ms` | 진행 막대, 드로어 |
| `--motion-ease`   | `cubic-bezier(0.2, 0.8, 0.2, 1)` | 표준 ease-out — 빠르게 시작해 부드럽게 멈춘다 |
| `--motion-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | 살짝 튕기는 복귀 — 버튼 눌림 복귀·탭 표시자 |

규칙 — **상태가 바뀌는 순간은 움직임으로 보여 준다**(D-268 — 「움직임은 최소」를 대체). 디자인(색·글꼴·간격·레이아웃)은 움직임 때문에 바꾸지 않는다.
- 모든 애니메이션은 `prefers-reduced-motion: reduce` 시 즉시 단축/제거(`index.css` 전역, D-096)
- 공용 클래스(`index.css` 「마이크로 인터랙션」)를 쓴다 — 화면에서 transition 을 새로 적지 않는다
  - `.mi-press` 버튼 눌림: 누르면 `scale .96`, 놓으면 `--motion-spring` 으로 튕기듯 복귀. `ui/button`·Manager `BTN`/`BTN_PRIMARY`·`SegTabs` 에 들어 있다.
    눌림은 이 클래스 하나로 맞춘다(Tailwind `active:scale-*` lint 금지는 D-277 로 걷었다)
  - `.mi-pop` 팝업(팝오버·툴팁·다이얼로그·Select): Base UI `--transform-origin`(트리거 쪽)에서 `scale .96 → 1` + 페이드. `.mi-fade` 는 배경막
  - `SegTabs` 선택 배경은 표시자 하나가 선택된 탭으로 미끄러진다(`.mi-seg-ind` — 흰 면, D-335)
  - 숫자 요약(`StatTile` 숫자 값)은 값이 바뀌면 이전 값에서 굴러간다(`common/CountUp`, 600ms, 처음 그릴 땐 굴리지 않음)
  - 표·범례의 실시간 수치는 `common/MorphText` 로 바뀐 자리만 밀려 바뀐다(300ms, D-328) — 노드 메트릭 현황·추이 범례·인스펙터 실행 진행·서비스 구성 적용 진행. 움직이는 도중 온 값은 바로 보인다. 중간값이 보이는 `CountUp` 은 표에 쓰지 않는다.
    문장 속 숫자, 경과 시간(「N초 전」), 전환보다 빨리 갱신되는 값(TCPDUMP 패킷 수)에는 쓰지 않는다
  - `.mi-neon` 네온 테두리: 타일에 hover·포커스하면 테두리가 `--primary` 로 은은하게 빛나며 숨 쉰다(홈 런처 타일, 고대비 테마는 테두리만)
  - 아이콘 변신(`common/MorphChevron`, `.mi-dpath`·`.mi-d-*`): 아이콘을 바꿔 끼우거나 돌리지 않고 선 모양(SVG `d`)이 바뀐다 — 레일 접기 ≫ ↔ ≪, 하위 메뉴 › ↔ ⌄(2026-12-20). CSS `d` 를 모르는 브라우저는 바로 바뀐다
  - `common/ExpandButton` 펼쳐지는 버튼: 「+」가 hover·포커스 때 라벨을 옆으로 펼친다(라벨은 aria-label·title 로도 붙는다)
  - `common/StepSlide` 넘김 방향: 마법사 다음 단계는 오른쪽에서, 이전 단계는 왼쪽에서
  - `hooks/useFlip` 정렬 이동: 순서가 바뀌면 행이 옛 자리에서 새 자리로 미끄러진다(`[data-flip-key]` = 항목 id, index key 금지)
  - `.mi-expand` 제자리 펼침: 「정상 N개」 같은 접힘을 누르면 그 자리에서 높이가 열린다(grid-rows 0fr→1fr)
  - `hooks/useUndoableDelete` 삭제 되돌리기: 확인 창 대신 목록에서 바로 숨기고 「되돌리기」 토스트, 토스트가 닫힐 때 서버 삭제. 되돌린 행은 원래 자리에 `.mi-row-enter` 로 스며든다
  - 드래그 정렬은 dnd-kit `useSortable` 의 `transform`+`transition` 을 그대로 쓴다(다른 항목이 비켜준다)
- 모든 전환은 중단 가능해야 한다 — keyframe `animation` 대신 `transition`(여는 도중 닫으면 그 자리에서 되돌아간다). 토스트도 transition 이다
- 나가는 동작은 들어오는 동작보다 짧다(exit ≈ enter × 0.7 — 토스트 진입 200ms / 퇴장 140ms)
- transform/opacity(`scale`·`translate` 속성 포함)만 애니메이션한다. 진행 막대는 `w-full origin-left` + `scaleX` — width 애니메이션 금지(탭 표시자 폭은 예외)
- 직접 조작(드래그·슬라이더)을 따라가는 요소에는 transition 을 걸지 않는다(손보다 늦게 따라온다)
- 툴팁은 앱 루트 `TooltipProvider`(`App.tsx`, `delay` 300ms) 한 그룹 — 첫 툴팁만 지연, 이어서 연 툴팁은 즉시
- 토스트는 마우스·포커스가 올라가 있는 동안 자동 닫기를 멈춘다(`common/Toast.tsx`)
- Real-time pulse는 status-info 점에만 사용, 그 외 장식 pulse 금지

---

## 8. 접근성 체크리스트 (PR 머지 게이트)

ui-ux-pro-max Quick Reference §1 기준 — PR마다 확인.

- [ ] 본문 텍스트 contrast ≥ 4.5:1 (보조 텍스트 ≥ 3:1) — 정량 측정 미실시(환경 제약), 토큰 설계 단계에서는 고려됨
- [x] 모든 icon-only 버튼에 `aria-label` — `jsx-a11y/control-has-associated-label` 로 전수 스캔·수정(2026-07), 룰 상시 활성화로 회귀 방지
- [x] 모든 status 표시는 색 + 텍스트/아이콘 동시 (`color-not-only`) — `StatusBadge`/`Badge`(W2) 공통 패턴
- [x] focus ring 2~4px 가시 (focus-visible) — `index.css` 전역 `*:focus-visible` 2px outline
- [ ] Tab 순서가 시각 순서와 일치 — 별도 전수 감사 미실시
- [x] 차트는 `<table className="sr-only">` 데이터 표 동반 — `Sparkline` 적용. `BulletChart`/`CheckHistoryHeatmap` 은 단일값·실제 버튼+aria-label/Tooltip 구조라 동일 목적을 다른 방식으로 충족
- [ ] form input은 `<label htmlFor>` 연결 — 대부분 `aria-label` 로 대체(동등하지만 리터럴 `<label htmlFor>` 전수 감사는 미실시)
- [x] 메인 레이아웃 최상단에 `<a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>` — `App.tsx` AppShell 에 추가, Tab 포커스로 실동작 확인
- [x] `prefers-reduced-motion` 존중 — `index.css` `@media (prefers-reduced-motion: reduce)` 기존 적용

---

## 9. Anti-Patterns (절대 금지)

ui-ux-pro-max Pre-Delivery Checklist에서 추출.

- ❌ 이모지를 아이콘으로 사용 (Lucide 등 SVG 아이콘만)
- ❌ 색상만으로 status 전달 (텍스트/아이콘 병기)
- ❌ placeholder를 라벨 대용으로 사용
- ❌ 차트 hover에만 의존하는 데이터 표시 (키보드 접근 불가)
- ❌ 5+ 슬라이스 Pie/Donut
- ❌ width/height 애니메이션 (CLS 유발)
- ❌ light mode 토큰을 단순 invert해서 dark 만들기

---

## 10. 적용 로드맵

| 스프린트 | 작업 | DoD |
|---|---|---|
| **W1** | 토큰 정합 — `index.css` rewrite + `tailwind.config.js` `status.*` 추가 + raw HEX 사용처 grep 후 전수 치환 | `grep -rEo "#[0-9a-fA-F]{3,8}\b" frontend/src` 결과가 **토큰 정의부 + 화이트리스트 외 0건** — **2026-10-20 달성(R-1)**. 화이트리스트는 DESIGN.md §1.3 "raw hex 화이트리스트" 행(사용자 저장 색·컬러피커 기본값·xterm/ANSI·data URL SVG·로고 path·내보낸 파일 배경)뿐이고, `.eslintrc.cjs` `no-restricted-syntax`(hex Literal)가 그 밖을 막는다(템플릿 리터럴은 grep 으로 확인). three.js/canvas 렌더러는 `cssVarColor` 를 쓴다(§12.12-7). 외부 서비스 고유색(Jira `#0052CC` 등)은 `brand.*` 토큰 경유. |
| **W2** | ✅ shadcn/ui 도입(MCP 경유) — `Button`, `Card`, `Badge`, `Tooltip`, `Dialog` 5종 + 기존 자체 컴포넌트 어댑터 | **2026-10-20 종료(R-2)** — 종료 기준: ① 5종 설치(MCP) ② 어댑터: 카드 = `MacCard`(shadcn `Card` 래퍼, 페이지 카드 100% — D-004·D-121), 모달 = `ui/dialog`(Base UI 래퍼 + 뒤로가기) 또는 자체 마크업이면 `useModalA11y`(Escape·포커스 트랩·겹친 모달·뒤로가기), 확인 = `ConfirmDialog`(native `confirm()` 0) ③ **모든 모달(`aria-modal`)이 어댑터를 쓴다 — `scripts/ui/check_dialogs.py` 가 CI frontend job 에서 강제**(도입 시 위반 3파일 수정 후 0). 자체 오버레이를 shadcn 컴포넌트로 다시 쓰는 일은 기능 변경 없이 하지 않는다(동작이 같고 회귀 위험만 있다) — 화면을 고칠 때 새 모달은 `ui/dialog` 로 만든다. |
| **W3** | ✅ Health Hero PoC — 12-col Bento(`HealthHero`) + Bullet Chart(`ui/BulletChart`) 구현 + Dashboard 상단 교체(`SummaryStats` 삭제) | Bullet Chart `role="img"` + `aria-label` 로 AAA 패턴 적용. Lighthouse 정량 측정은 미실시(환경 제약) — W4 진행 시 함께 측정 권장 |
| **W4** | ✅ 접근성 패스 — `eslint-plugin-jsx-a11y` (기존 도입돼있던 것 확인) + `jsx-a11y/control-has-associated-label` 신규 활성화 + 전수 스캔 위반 54건 수정 + skip link + 신규 차트 sr-only 데이터 표 | `npx eslint . --rule '{"jsx-a11y/control-has-associated-label":"warn"}'` 전체 스캔 0건, `npm run lint` 그대로 통과(회귀 방지 위해 룰 상시 활성화) |
| **W5+** | ✅ 차트 교체 — Sparkline(`ui/Sparkline`, MetricCard 하단) + Recent Check History → Heat Map(`CheckHistoryHeatmap`, cluster×time, hover 시 Tooltip) | Heat Map 셀은 `aria-label="cluster=… time=… status=…"` + 실제 `<button>`(키보드 포커스 가능). sr-only 데이터 표는 별도로 추가하지 않음 — 후속 W4 에서 검토 |

---

## 11. 결정 요약 (한 줄씩)

- **스타일**: Real-Time Monitoring + Data-Dense Dashboard 하이브리드 (ui-ux-pro-max 검증)
- **팔레트**: 토큰 기반 바탕 테마 3종(`manager` 기본·`dark`·`navy-magenta` — D-262·D-376) — 다크 값은 Ops Slate(§2). 정상은 무채색, 상태색은 비정상에만(§12.12-3)
- **폰트**: Pretendard 번들(sans, 시스템 스택 대체) · 시스템 mono, 웹폰트 CDN 없음, 숫자 `tabular-nums`(§3, D-260·D-131)
- **레이아웃**: 전 페이지 `PageShell` 밀도 3종(§12.12-5) — Health Hero Bento 는 제거(D-239)
- **차트**: Bullet Chart (health) + Sparkline (trend) + Heat Map (cluster × time)
- **컴포넌트**: shadcn/ui Card·Button·Badge·Tooltip·Dialog·Sonner 표준 사용

---

## 12. 구현 표준 (Implementation Standards)

> 이 장이 **컴포넌트/레이아웃 구현 규칙의 원천**이다. `frontend/CLAUDE.md` 에는 위반 시 리뷰 반려되는
> 불변 규칙만 요약돼 있고, props·예시 코드·레이아웃 세부는 여기를 본다.

### 12.0 기본 화면 패턴 — 회색 바탕 위 흰 면 (D-311, 전 화면 공통)

모든 화면과 새 화면의 기본 모양이다. 색은 화면에서 정하지 않고 아래 공용 부품·클래스에서만 나온다(라이트 값은 D-309·D-329·D-350, 다크는 같은 클래스가 다크 값을 쓴다).

| 자리 | 모양(라이트) | 쓰는 것 |
|---|---|---|
| 바탕 | 연한 고스트 그레이(D-350) | `bg-background` + `PageShell` |
| 카드 | 흰 면 + 1~2px 그림자 | `MacCard`. 직접 그린 `border bg-card rounded-*` 상자는 `index.css` 「박스 입체감」이 자동으로 입힌다(§12.17, D-312) |
| 바탕 없는 테두리 상자 | 흰 면 | 자동(`index.css`) — `bg-*` 를 주면 그 값이 이긴다 |
| 카드·대화상자·패널의 머리 줄 | 바탕보다 진한 회색 | `MacCard` 헤더, 직접 그리면 `bg-surface-container-high` |
| 표 머리글(항목명) | 진한 회색, `text-sm` 굵게, 값과 같은 쪽 정렬(D-331) | `SHEET_TH`. 격자(div) 목록·촘촘한 표는 여백 + `SHEET_HEAD` |
| 행 hover | 연한 바이올렛 | 시트 표는 자동. 격자 목록·누르는 줄은 `hover:bg-row-hover` |

- 메뉴·드롭다운 항목과 버튼은 행이 아니다 — `hover:bg-secondary` 를 쓴다.
- `scripts/ui/check_page_pattern.py`(CI)가 머리글·머리 줄·행 hover 에 다른 색을 쓰면 막는다. 예외는 `ALLOWED_HEAD` 에 사유와 함께 등록한다(간트 타임라인).

### 12.1 테마 시스템 (`stores/themeStore.ts` — `k8s:theme`, 기본·fallback `'manager'`)

바탕 테마는 셋이다(D-376 — 2종 D-269 에 `navy-magenta` 를 더함).

| `<html>` 클래스 | 성격 |
|---|---|
| `html.manager` | **기본**(D-262) · Manager 클래식 — 연한 고스트 그레이 바탕(`#F7F7FA`, D-350) 위 흰 행·카드, 한 단계 진한 회색 헤더, 카드 그림자 1~2px(D-309) · 액션 마젠타 `#C4127F`(D-376)·링크 파랑·검정 글자(D-322, §12.18) · 차콜 사이드바 · 8px 라운딩(D-312) · Helvetica 계열 · 정상 = 초록(`.status-ok`, 이 테마만의 예외) |
| `html.dark` | 다크 — §2 "Ops Slate" 계열 |
| `html.dark.navy-magenta` | 다크 규칙 위에 남색 바탕 `#04183B`·카드 `#0A2452`·링크 `#64B5F7`·액션 마젠타 `#ED1F9E`(버튼 글자는 남색). `dark:` 유틸·다크 분기는 그대로 적용된다(D-376) |

자원 표의 요청·사용 막대와 선은 `--meter-req`·`--meter-use`(`bg-meter-req`·`bg-meter-use`)를 쓴다. 기본은 차트 1·2번이고 `manager`·`navy-magenta` 만 따로 정한다.

**저장 위치**: 원천은 서버(`home_prefs.theme`), localStorage 는 첫 화면을 깜빡임 없이 그리는 캐시다. `hooks/useThemeSync` 가
서버 값을 화면에 적용하고, 사용자가 바꾼 순간에만 저장한다. 예전 테마 값은 `toTheme`(themeStore·index.html 같은 규칙)이
`navy-magenta` 는 그대로, 다크 계열(`dark`·`umber`·`journal`·`picasso-portrait`·`electropop`)은 `dark`, 나머지는 `manager` 로 읽는다.

핵심 원칙: **모든 색·라운딩은 테마별로 값이 달라지므로 고정값 대신 토큰을 쓴다.**
Semantic status(`--status-healthy/warning/critical/...`), Surface Container 5단계
(`bg-surface-container-lowest~highest`), brand(`--brand-jira`), motion(`--motion-*`) 토큰이
`index.css` 에 10테마 모두 정의돼 있다.

### 12.2 라운딩 (radius 토큰)

`tailwind.config.js` 매핑 — **전 단계 테마 인지(theme-aware)** (P3, 2026-09):

| 클래스 | 값(× `--corner`) | 크기 | 쓰는 곳 |
|---|---|---|---|
| `rounded` | `--radius` − 4px | 4px | 글자 칩·작은 표시 |
| `rounded-xl` | `--radius` − 2px | 6px | 버튼·입력 |
| `rounded-lg` | `--radius` | 8px | 카드(`MacCard` 내장)·대화상자·팝오버·시트 |
| `rounded-full` | 배율 밖 | 원 | 점·아바타·스위치·숫자 배지(`h-*` 고정 원형) |

**기본은 둥근 모서리다(D-266).** 두 테마 모두 `--radius` 8px(D-312)이고, 설정 > 화면 「모서리」에서 각진 모서리(D-258)를 고르면
(`<html data-corners="square">`, `stores/cornerStore.ts`, `k8s:corners` 기기 간 동기화) `--corner` 가 0 이 돼 전부 직각이 된다. 그래서 **코드는 토큰 클래스만
쓰고** 모양은 설정이 정한다 — `rounded-none`·`rounded-[Npx]` 로 직접 정하지 않는다(설정 미리보기 예외).
SVG 다이어그램 캔버스의 `rx`·차트 툴팁은 그림 요소라 대상이 아니다.
`rounded-composer`(= `--radius`+8px, 배율 밖)는 DEVOPS AI ASSISTANT 입력창(채팅 상자)·새 대화 힌트(기능) 버튼 전용 예외다 — 사용자 결정으로 모서리 설정과 무관하게 늘 둥글고, 입력 중에는 입력창 테두리가, 마우스를 올리면 힌트 버튼 테두리·글자가 강조색(`primary`)으로 바뀐다(입력창은 2px). 다른 곳에 쓰지 않는다. `rounded-home`(= `--radius`, 배율 밖)은 메인 레일 홈(로고) 버튼 전용 예외다 — 사용자 결정으로 각진 기본에서도 둥근 모서리다. `rounded-launcher`(= `--radius`+8px, 배율 안)는 DevOps 홈 서비스 바로가기 카드 전용 예외다(D-310).

- **이름은 값마다 하나(D-281)**: 칩·작은 표시 `rounded`(4px) · 버튼·입력 `rounded-xl`(6px) · 카드·대화상자·팝오버 `rounded-lg`(8px) · 점·아바타·스위치 `rounded-full`. `rounded-sm`·`rounded-md`·`rounded-2xl` 은 각각 같은 값의 별칭이라 쓰지 않는다 — ESLint `RADIUS_RE`.
- **카드**: `MacCard`(`rounded-lg` 내장) 사용 — 페이지에서 카드 div 를 직접 만들지 않는다.
- **버튼/입력**: `rounded-xl` (`ui/button.tsx` 기준) — 둥근 기본에서 6px, 각진 설정에서 0px. 동작 버튼은 `Button` 또는 `buttonVariants({ variant, size })`(배치 클래스는 `cn(buttonVariants(..), 'w-full')`) — 주·위험·아웃라인 버튼을 클래스로 다시 조립하지 않는다(D-282). 모달 스크림은 `bg-black/50` 하나(D-283). 글자 칩은 `rounded`(알약형 `rounded-full` 금지, D-258).
- **높이**(D-257): 한 줄 컨트롤은 32px(`h-8`) 하나 — `ui/button` 기본·sm·icon, `ui/input` `Input`·`Select`, 화면의 버튼 상수·직접 쓴 동작 버튼. 예외(크기를 따로 가짐): 탭(`border-b-2`), 하단 실행 바(`w-full`, §12.6.1), 구간 선택 토글, 목록 메뉴 항목. 표 안 촘촘한 칸만 28px(`h-7`). 한 줄 입력에 `py-*` 로 높이를 만들지 않는다(글자 크기·밀도에 따라 34~40px 로 흩어진다). 여러 줄 입력은 높이를 정하지 않는다.
- **입력 상자**(D-256): `components/ui/input` 의 `Input`·`Textarea`·`Select`, 직접 만든 요소는 `cn(fieldClass, 'w-full px-3 py-2')` — 테두리 `border-input`(배경 대비 3:1 이상, WCAG 1.4.11), 바탕 `bg-card`(회색 채움 `bg-secondary`/`bg-background` 금지), 포커스는 `border-primary`+`ring-1` 한 가지(반투명 `ring-2 ring-primary/40` 후광 금지). 새 테마는 `--input` 을 `--card`·`--background` 대비 3:1 이상으로 정한다. index.css 끝의 전역 규칙이 `border-border` 를 단 옛 입력의 테두리도 `--input` 으로 바꾼다. `index.css` 의 `*` 규칙에 `@apply` 를 쓰지 않는다 — 같은 클래스가 든 규칙이 모든 요소용으로 복사돼 오류 테두리를 덮는다.

### 12.3 MacCard (`frontend/src/components/ui/MacCard.tsx`)

주요 섹션은 `MacCard` 로 감싼다(단일 요소·카드 안 카드는 §12.12-4 로 금지). shadcn `Card` 프리미티브의 어댑터로, 흰 면 + 1px 보더 + 그림자 2단계(§12.17),
좌측 정렬 제목(`text-base font-semibold text-foreground`) 헤더(`bg-surface-container-high`, 대소문자 그대로 — 2026-10 Phase 3 에서 uppercase 제거: 슬롯에 클러스터·담당자 이름 같은 데이터가 들어온다), 라운딩 `rounded-lg` 토큰이다.
(P3 에서 신호등 3점 장식의 `variant="mac"` 과 `--mac-red/yellow/green` 토큰을 삭제했다 — 사용처 0건,
누를 수 없는 장식이 상태색과 같은 hue 라 "장애"로 읽혔다.)

```tsx
import { MacCard } from '@/components/ui/MacCard';

<MacCard title="클러스터 상태">{/* content */}</MacCard>

// 헤더 슬롯(D-122) — 카드 첫 줄에 제목+버튼 행을 손으로 그리지 않는다
<MacCard
  title="공통 서비스 링크" icon={Link2}
  titleExtra={<span className="text-xs text-muted-foreground tabular-nums">12건</span>}
  description="모든 클러스터에 공통으로 보이는 링크"
  actions={<button …>추가</button>}
>…</MacCard>

// 툴바 카드 — title 없이 actions 만 주면 헤더 바 전체가 필터·검색 줄이 된다
<MacCard actions={<FilterBar … />}>…</MacCard>
```

Props: `title?`, `icon?`(회색 lucide), `description?`(제목 옆 한 줄 보조), `titleExtra?`(배지·건수), `actions?`(헤더 우측),
`children`, `className?`(body), `rootClassName?`, `bodyPadding?`(기본 `p-4`).
헤더 바는 `title` 또는 `actions` 가 있을 때만 그린다. 본문 첫 줄의 수제 헤더(`flex justify-between` + `h2/h3` + 버튼),
MacCard `title` 아래 또 그린 툴바 행(이중 헤더), 같은 모양의 로컬 헬퍼(구 `k8s-allocation` `CardHeader`)는 리뷰 반려 대상이다.

### 12.4 컴포넌트 컨벤션

- **카드**: `MacCard` 사용, 직접 `bg-card border` div 조합 금지 (DESIGN.md D-004).
- **Shadows**: 테두리가 있는 상자는 `index.css` 「박스 입체감」이 1~2단계 그림자를 자동으로 입힌다(§12.17, D-312) — 화면에서 `shadow-*` 를 새로 적지 않는다.
  떠 있는 팝업·메뉴만 더 깊은 그림자(`shadow-lg` 이상)를 쓴다.
  CSS 에서 `[class*="…"]` 처럼 클래스 이름 부분 문자열로 요소를 고르는 선택자는 쓰지 않는다(P3 에서 제거).
- **기호 버튼(D-296)**: 글자 없는 버튼은 Manager `BTN_ICON`(`components/manager/shared.ts`, 32px) — 그림자 1단계 3D(`index.css` `.btn-raised`: 밝은 윗면·그늘진 아랫면
  + 얕은 그림자). hover 는 떠오르지 않고 색만, 누르면 1px 내려가며 안쪽 그림자, 비활성은 그림자 없음. `title`·`aria-label` 필수.
- **Section titles inside MacCard**: 카드 제목을 본문 `<h2>` 로 중복하지 않는다.
- **화면 맨 위 탭 행**은 `components/common/PageTabs`(K8S 운영·점검 첫 화면).
- **탭·토글·스위치**: 내용을 바꾸는 탭과 기준값 토글은 `components/common/SegTabs`(`mode="tabs"` / `"toggle"`),
  켜기/끄기는 `components/common/SwitchToggle`(`role="switch"`, 비활성 사유 `hint`)을 쓴다. 화면마다 밑줄 탭·스위치를 손으로 만들지 않는다.
  폼 칸의 선택(인증 방식·실행 방식·언어)도 `SegTabs` — 보이는 라벨이 있으면 `labelledBy`, 줄 폭을 채우면 `fill`, 잠금은 `disabled`.
  SSH 인증 방식 선택지는 `common/sshAuthOptions` `SSH_AUTH_OPTIONS`. 선택 칸을 `bg-background shadow-sm` 로 직접 그리면 ESLint `SEG_RE` 가 막는다(D-301).
- **타이포 (P2)**: 굵기는 두 단계 — 본문·라벨 400, 제목·머리글·강조 600(`font-medium` 도 400 으로 그린다, D-339). 글자 크기는 `text-xs`/`text-sm` 두 단계가 **화면 밀도 설정**(`compact` 12/14 · **기본 13/14.5** · `comfortable` 14/16px, `<html data-density>` → `--fs-xs`/`--fs-sm`, `stores/densityStore.ts`)을 따른다 — 8~11px 임의 크기 금지(lint). 흐린 보조 글자(자리표시자·빈 값 대시·핸들)는 `text-muted-foreground/NN` 대신 **`text-faint`**(muted 80%, 모든 테마 3:1 이상) — 투명도 변형은 lint 로 막는다. 식별자(노드·Pod·네임스페이스 이름)는 끝이 다르므로 `truncate` 대신 `common/MiddleTruncate`(가운데 말줄임, 끝 12자 유지)를 쓴다; 그 밖의 잘린 글자는 `useTruncateTitle` 이 hover 시 전체 값을 `title` 로 채운다.
  보조 글자는 `text-muted-foreground` 를 투명도 없이 쓴다(`/50~90` 은 라이트에서 2~3:1). 장식용
  아이콘·구분선만 `/20~40` 허용, 입력 안내는 `placeholder:` 변형. 둘 다 ESLint(`TYPO_RE`)가 error 로 막는다.
  비활성 표현(`disabled:opacity-50`)은 예외 — 비활성은 흐린 게 맞다.
- **Colors**: JSX 내 raw hex 금지 — Tailwind 토큰(`text-primary` 등) 또는 `hsl(var(--*))`.
  고정 팔레트(`text-white`, `bg-gray-*` 등)도 금지 — 테마 토큰(`text-foreground`,
  `text-muted-foreground`, `bg-card`, `bg-secondary`)을 쓴다. 차트/캔버스는 `--chart-*` 토큰 우선.
- **접근성**: 아이콘 전용 버튼은 `title` 과 함께 **`aria-label` 병행**을 표준으로 한다.

### 12.5 Cluster Sidebar 표준 (`ClusterSidebar`) — 모든 per-cluster 페이지 필수

**Component:** `frontend/src/components/common/ClusterSidebar.tsx`

페이지에 클러스터 선택 사이드바를 표시할 때는 **항상 `iconOnly` 모드**를 사용한다. 이는 메인 사이드바와 시각 일관성을 유지하기 위한 표준이며, 기본 폭 64px(드래그로 조절)의 아이콘 레일로 렌더되고 호버·포커스 시 클러스터 이름·region·운영등급·상태가 툴팁으로 표시된다. 시퀀스 번호(`seq`)는 어떤 모드에서도 노출하지 않는다.

**시각적 형태 (iconOnly 모드):**
```
┌────┐
│ △3 │  ← 비정상 N개만 보기 토글 (비정상이 있을 때만, 위험이 있으면 빨강 아이콘)
│ ▦  │  ← 전체 (allowAll 시) — LayoutGrid 아이콘
├────┤
│운영 │  ← 운영등급 묶음 (등급이 둘 이상일 때만)
│ AB·│  ← 클러스터 (이니셜 타일 + 정상은 무채색 점)
│ CD△│  ← 경고 — AlertTriangle
│ EF✕│  ← 위험 — XCircle (미연결은 WifiOff)
└────┘
   ↑ 호버·포커스하면 우측에 "이름 · region · 등급 · 상태" 툴팁이 portal 로 표시됨
```

**예외 — 두 클러스터를 동시에 고르는 화면**: `/ns-migration`(소스 → 타깃)은 per-cluster 화면이 아니라 사이드바 하나로 두 클러스터를 고를 수 없어, 좌측 컨트롤 열의 "소스 → 타깃" 카드 안 선택기를 쓴다(`PageShell density="console" sidebar={false}`). 같은 클러스터는 타깃 목록에서 빠진다.

**사용 패턴 (3가지):**

| 시나리오 | 필수 props | 예시 페이지 |
|---|---|---|
| 단일 선택 (전체 옵션 X) | `iconOnly` + `selectedId` + `onSelect` | CiliumTracePage |
| 단일 선택 + 전체 옵션 | `iconOnly` + `allowAll` + `allLabel` + `selectedId` + `onSelect` | Dashboard |
| 다중 선택 (빈 배열 = 전체) | `iconOnly` + `multiSelect` + `selectedIds` + `onMultiSelectChange` (+ optional `allowAll` `allLabel`) | PlaybooksPage, BulkExecPage |

**예시 — 단일 선택:**
```tsx
<ClusterSidebar
  clusters={clusters}
  selectedId={clusterId || null}
  onSelect={(id) => setClusterId(id ?? '')}
  iconOnly
/>
```

**예시 — 단일 선택 + 전체:**
```tsx
<ClusterSidebar
  clusters={clusters}
  selectedId={selectedClusterId}
  onSelect={setSelectedClusterId}
  allowAll
  allLabel="전체 현황"
  iconOnly
/>
```

**예시 — 다중 선택 (PlaybooksPage 패턴):**
```tsx
<ClusterSidebar
  clusters={clusters}
  selectedId={null}
  onSelect={() => { /* multiSelect 모드라 미사용 */ }}
  allowAll
  allLabel="전체 클러스터"
  iconOnly
  multiSelect
  selectedIds={selectedClusterIds}
  onMultiSelectChange={setSelectedClusterIds}
/>
```

**레이아웃 규칙:**
- **간격 표준 (모든 per-cluster 페이지 동일)**: 보조 사이드바(클러스터/서비스)는 **메인 사이드바에 flush(좌측 공백 0)** 로 붙인다(메인 레일이 떠 있는 바라 둘 사이엔 `NAV_GAP` 8px 만 보인다 — 행에 여백을 더하지 않는다). 컨테이너 행은 좌측 패딩 없이 `py-3 pr-3 flex gap-3` (또는 `min-h-screen bg-background flex`) 로 잡는다.
  - 메인 사이드바 ↔ 보조 사이드바 = **0px(공백 없음)**, 보조 사이드바 ↔ 본문 = `gap-3`(12px) 또는 본문의 좌측 패딩으로 띄운다.
  - ❌ 행에 `mx-auto`/`max-w-[...]` 로 가운데 정렬하면 보조 사이드바가 우측으로 밀려 공백이 생긴다 — **행은 좌측 정렬**(센터링 금지). 가독성 max-width 가 필요하면 보조 사이드바가 아니라 **본문(`flex-1`)에만** 적용한다.
  - ❌ 좌측 `px-3`/`px-6`/`p-3` 처럼 행 전체에 좌측 패딩을 줘서 메인 사이드바와 보조 사이드바 사이에 틈을 만들지 않는다.
- 사이드바 옆 본문은 `<div className="flex-1 min-w-0">` 으로 감싼다.
- 사이드바는 `sticky top-4` 로 고정되어 스크롤해도 따라온다. 높이는 화면 안으로 제한되고 목록만 자체 스크롤한다(선택한 클러스터는 스크롤 안으로 맞춘다). 페이지에서 `sticky` 래퍼로 다시 감싸지 않는다.
- 레일 순서는 상태에 따라 재배치하지 않는다 — 폴링마다 항목이 움직이면 누르려던 자리에 다른 클러스터가 온다. 비정상은 상단 "비정상 N개만 보기" 토글로 좁혀 보고(지금 선택한 클러스터는 남긴다), 묶음은 운영등급 순(등급 안은 `seq`)이다. 이름 검색은 레일이 아니라 Ctrl+K 커맨드 팔레트가 맡는다.
- 선택한 클러스터는 배경 + 바깥 링(`ring-2 ring-primary`) + 버튼 높이에 비례한 왼쪽 막대로 표시한다. 보호 등급 클러스터(Settings 운영레벨의 `guarded` — 기본 production·dr, `isGuardedLevel`)는 상태와 무관하게 좌측 하단 방패(`ShieldAlert`) 표식과 툴팁 "보호 등급" 을 단다. 묶음 라벨도 운영레벨 이름(`levelLabel`)을 쓰고 괄호 설명은 레일에서 뺀다.
- 클러스터 목록이 비었을 때 불러오는 중(스켈레톤)·조회 실패(다시 시도)·등록 없음(클러스터 관리 링크)을 구분한다 — 페이지는 `isLoading`·`error`·`onRetry` 를 넘긴다(허브는 넘김, 다른 화면은 선택).
- 상태 아이콘은 같은 원을 색으로만 구분한다(§12.12.3, 2026-12-15) — 색에 기대는 대신 툴팁·`aria-label` 에 `StatusBadge` 어휘(정상/경고/위험/미연결)를 반드시 붙인다.
- 키보드 — Tab 정지점은 목록 전체에 하나(roving tabindex), ↑/↓/Home/End 로 이동한다. 단일 선택은 `aria-current`, 다중 선택은 `aria-pressed`. 폭 조절 핸들(`ResizeHandle`)은 포커스 후 ←/→ 로 조절하고 Home 으로 기본값을 되돌린다.
- `MacCard` 등 본문 wrapper 와 같은 row 에 둔다.

**URL 동기화 — `hooks/useClusterRouteParam.ts`:** 선택을 `/<base>/:clusterId` 에 담는다(파라미터가 없으면 첫 클러스터로 replace).
`useClusterRouteParam(base, clusters, { pathFor?, local? })` — `pathFor` 는 id 가 경로 가운데 오는 라우트(`/<base>/:id/<sub>`)용,
`local` 은 허브 탭 안에 다시 마운트된 화면(지식 허브의 온톨로지)처럼 이동하면 안 되는 곳용이다. `pathFor` 는 모듈 스코프 함수로 넘긴다.
예: `K8sLogsPage`·`IncidentAnalysisPage`(쿼리 `?namespace=&pod=` 병행)·`OntologyPage`.

**K8s 클러스터 허브 임베드 — `lib/k8sHub.ts` (D-240):** per-cluster K8s 화면은 `/k8s/:clusterId/:view` 허브의 서브뷰로도 마운트된다.
허브가 `K8sHubContext` 를 제공하면 ① `useClusterRouteParam()` 은 URL 을 건드리지 않고 허브의 `clusterId`/`selectCluster` 를 돌려주고
② `ClusterSidebar` 는 null(허브는 레일을 그리지 않는다 — D-243 부터 클러스터 선택은 상단바 셀렉트와 레일 하위 목록, D-305) ③ `PageShell` 은 `div` + 밀도 패딩 없음(허브의 `<main>` 안) ④ `PageHeader` 는 h2 + `back` 숨김
이다(옛 `LogViewTabs` 는 허브 2행 탭이 대체해 삭제). 그래서 새 per-cluster 화면도 이 세 공용 요소와 `useClusterRouteParam` 만 쓰면 허브에 들어갈 수 있다 —
클러스터를 `useState`/`?cluster=` 로 따로 들고 있으면 허브에서 허브의 선택을 따르지 못하므로(`K8sEventsPage` 는 `useK8sHub()` 로 보강), 신규 화면은 훅을 쓴다.
허브 뷰는 path 세그먼트이고 뷰 내부 탭은 `useUrlParams` 쿼리라 키가 겹치지 않는다. 허브 탭바는 공용 `components/common/SegTabs` `mode="tabs"`.
허브에 흡수한 옛 화면 경로는 `navConfig.ts` `HUB_ABSORBED_PATHS` 에 둔다 — 앱 카탈로그(GROUPS)·커맨드 팔레트·즐겨찾기·최근 방문에서 숨고,
저장된 설치 목록·고정 경로는 서버 `RETIRED_PATH_ALIASES` 가 `/k8s` 로 접는다(§12.11). NAV_MAP 항목은 접근 제어 키라 지우지 않는다.

**전체 높이 캔버스 페이지(PageShell 예외)**: 루트를 `app-h-screen flex overflow-hidden` 가로 행으로 두고
`<div className="py-3 flex-shrink-0"><ClusterSidebar iconOnly … /></div>` + `<div className="flex-1 min-w-0 flex flex-col">`(툴바·캔버스)로 나눈다.
캔버스는 ResizeObserver 로 줄어든 폭을 따라간다. 예: `OntologyPage`.

**금지:**
- ❌ 와이드 폼 (`iconOnly` 없이 사용) — 신규 페이지에서 절대 사용 금지. 기존 페이지도 모두 iconOnly 로 마이그레이션됨.
- ❌ `seq` 번호를 별도로 표시하는 어떤 UI 도 금지 (레거시 동작).
- ❌ 페이지 내 dropdown 형태 클러스터 선택기 (`<select>`) — 대신 좌측 사이드바를 쓴다.
  - 예외: 화면 전체의 클러스터 스코프가 아니라 **폼 필드로 값을 고르는 `<select>`**(계산 결과를 저장할 "적용 대상" 등 — 예 `/cidr` "클러스터에 적용")는 per-cluster 페이지 선택기가 아니므로 허용한다(R-4 15차 정책 ⑥).
- ❌ `onReorder` prop — 레일에는 정렬 기능이 없다(예전 넓은 목록·정렬 모드는 쓰는 화면이 없어 걷어냈다). 클러스터 정렬은 `/cluster-manage` 페이지에서만 한다.

### 12.6 콘솔 화면 표준 패턴 (PEP Console Pattern) — SSH/exec 실행형 화면 공통

원격 명령을 실행하고 로그(stdout/stderr)를 보여주는 화면은 모두 **같은 패턴**을 따른다.
"콘솔 패턴 반영해줘" 류 요청이 오면 아래 목록의 화면 전부에 일괄 적용한다.

**예외 — SSH 웹 터미널 창(`SshTerminalWindow`, `/k9s`·`/node-ssh`)**: 터미널 크롬은 테마와 무관한 고정 다크(`bg-zinc-*`·`text-zinc-*`, `rounded-2xl`)다. 터미널 화면은 테마가 바뀌어도 같은 대비여야 하고 xterm 팔레트가 별도(Settings ▸ 터미널 Appearance)이기 때문이다. 드래그 창 좌표(`left`/`top`)만 인라인 `style` 을 쓴다. 이 창 안에서 상태·경고 색(`status-*`)은 토큰을 그대로 쓴다.

**적용 화면**: 노드 일괄 실행 `/bulk-exec` · mc 클라이언트 `/mc` · etcdctl `/etcdctl` ·
tcpdump `/manager/clusters/:id/tcpdump` · NFS 모니터링(Isilon) `/isilon-nfs` · 클러스터 콘솔 ▸ Ansible `/manager/clusters/:id/ansible`
(+ 신규 SSH/exec 콘솔은 전부 이 패턴으로 시작. Ansible 은 결과가 호스트별 표라 `ExecOutputTabs` 는 「원문」 보기에만 쓴다)

> `/isilon-nfs` 는 명령 1건이 stdout/stderr 두 스트림이 아니라 단일 출력(+선택적 error)만 갖는
> 조회 전용 isi 명령이라 2번(`ExecOutputTabs`)은 적용하지 않고 `LogViewer` 로 바로 렌더링한다.
> 또한 좌측에 "타겟"이 아니라 서버 레일이 오고(§12.5 예외와 동일하게 서버 스코프), 중앙 컬럼이
> mc 클라이언트의 인자 입력 대신 **등록된 명령 체크박스 다중 선택**(프리셋 전용, 자유 입력 없음)
> 이다 — isi 명령은 항상 DB 등록·검증(읽기전용 allowlist)된 것만 실행 가능해 위험 명령 확인
> (`ConfirmDialog` danger)도 필요 없다.

1. **레이아웃 — 좌(컨트롤) / 우(결과) 한 로우 고정**: 10~12컬럼 grid(`grid grid-cols-1 lg:grid-cols-10 gap-4 items-start` 등)로
   컨트롤 카드(들)를 좌측(4~5), 결과/로그 카드를 우측(5~6)에 배치한다. 결과 카드는 **실행 전에도 같은 자리에
   플레이스홀더**로 존재해 레이아웃이 흔들리지 않고, 스크롤은 결과 패널 내부에서만(가로 스크롤로 페이지가 늘어나면 안 됨).
2. **stdout/stderr 는 `ExecOutputTabs`** (`components/common/ExecOutputTabs.tsx`): 두 스트림을 위아래로 쌓지 않고
   탭으로 전환한다. 탭 라벨에 결과 유무 dot(초록=stdout/빨강=stderr)과 라인 수가 표기되고, 내용이 있는 쪽이 기본 활성
   탭이다(stdout 우선). stdout/stderr 를 각각 `LogViewer` 로 직접 쌓는 코드는 신규 작성 금지.
3. **로그 출력은 항상 `LogViewer`** (`components/common/LogViewer.tsx`): plain `<pre>` 금지. 포맷 자동감지(JSON/journal/table),
   필터/복사/줄바꿈 툴바, 터미널 Appearance(색/글꼴) 가 일괄 적용된다.
4. **터미널 Appearance 자동 적용 — `useTerminalEnvSync`** (`hooks/useTerminalEnvSync.ts`): 페이지 최상단에서
   `useTerminalEnvSync(clusters, selectedId | selectedIds)` 를 호출한다. 선택 클러스터의 운영등급(`operationLevel`)이
   prod/dr 계열이면 운영(ops), 아니면 개발(dev) 프로파일이 LogViewer 에 자동 적용된다(다중 선택은 하나라도 운영이면 ops,
   페이지 이탈 시 null 초기화). **기본값: 개발=Monokai, 운영=기본(테마 색상)** — 사용자가 Settings → 터미널 Appearance 에서
   프로파일별 템플릿/색/글꼴을 저장하면(개인화) 그 값이 우선한다(백엔드 `terminal_appearance` user_setting).
5. **실행 상태 배지**: ok/error/timeout/auth_error/connect_error 는 `STATUS_META` 패턴(색 + 아이콘 pill)으로 표기,
   위험 명령은 `ConfirmDialog` `danger` 확인을 거친다.

**예외 — PTY 웹 터미널 화면** (k9s 콘솔 `/k9s` · 노드 SSH 터미널 `/node-ssh`): 결과가 stdout/stderr 로 끊겨
돌아오는 게 아니라 대화형 tty 라 위 1~3 항목(좌/우 로우, `ExecOutputTabs`, `LogViewer`)이 적용되지 않는다.
대신 **공용 `SshTerminalWindow`**(`components/k8s/SshTerminalWindow.tsx`)를 쓴다 — xterm.js ↔ WebSocket 브리지,
드래그 이동 플로팅 창 + 우하단 리사이즈, 헤더의 재연결/새 창으로 빼기/전체화면/종료, `lib/terminalPopout.ts`
기반 별도 창 handoff, **Ctrl+C 복사 / Ctrl+V 붙여넣기**(`lib/terminalClipboard.ts`)가 여기 다 들어있다.
**`embedded` 모드**(SSH 멀티 분할, 2026-11-24): 플로팅·드래그·창 전체화면 대신 부모 칸을 채우고(`rounded-md`, 입력 대상 칸은
`ring-primary`), 헤더에 `badge`(칸 표기)·`headerActions`(즐겨찾기 ★ 메뉴)·`toolbar`(칩 바) 슬롯, ⤢ 는 `onToggleMaximize`(이 칸만 크게),
바깥 입력은 `controlRef`(`SshTerminalControl.send`). 칸 안 메뉴는 칸이 `overflow-hidden` 이라 body 포털 + 고정 좌표(좌표만 인라인 style). 화면은 접속 폼(`ClusterSidebar iconOnly` + `MacCard`)과 init 프레임만
만든다. 4·5 항목은 그대로 지킨다 — `useTerminalEnvSync` 호출(터미널 색/글꼴이 `useXtermTheme` 로 xterm 에도
적용된다), 연결 테스트 결과는 `STATUS_META` 배지. 새 SSH 터미널 화면을 xterm 부터 직접 붙이는 코드는 금지.

### 12.6.1 실행 → 결과 화면 — "명령을 수행하고 결과를 본다" 일반 패턴 (2026-11-05, `/etcdctl` 기준)

사용자가 **실행하고 결과를 보는 것**이 목적인 화면(명령·점검·배치·마이그레이션·적용/롤백 등
버튼 한 번에 서버 작업이 도는 화면)의 표준 구성이다. §12.6 의 "좌 컨트롤 / 우 결과" 를 이어받되,
**화면의 중심을 입력 폼이 아니라 결과에 둔다.** 실행 로그가 차지하는 고정 영역은 두지 않는다(상세 로그는 옵션, D-375). 신규 화면은 이 패턴으로 시작하고, 기존 화면을
재구성할 때도 이 패턴을 기준으로 삼는다. 레퍼런스 구현: `pages/EtcdCtlPage.tsx`.

**레이아웃** — `grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]`, 높이는 뷰포트에 고정
(`lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px]`), 스크롤은 카드 내부에서만 한 번.

| 영역 | 내용 | 규칙 |
|---|---|---|
| 좌 (320px, 제어) | 접히는 `대상·인증` 섹션 + 명령/옵션 입력 + **하단 고정 실행 바** | 입력은 이 한 열에 모은다. 자주 안 바꾸는 값(대상·인증·env·경로·시간 제한)은 접고 **요약 한 줄**(`root@10.0.0.1:22 · 비밀번호`)만 보인다. 실행 버튼은 스크롤과 무관하게 항상 보인다. |
| 우 (전체, **중심**) | 결과 — 상태 배지 + exit/소요 + 실행된 명령 + `ExecOutputTabs` | 실행 전 플레이스홀더(`EmptyState compact`). 바깥에 `max-h` 를 또 걸지 않는다(스크롤 중첩 금지). |

**동작 규칙**
1. **조회(읽기 전용)는 확인 없이 바로 실행, 변경 명령만 `ConfirmDialog danger`.** 판정은 화면별 allowlist
   (`lib/dangerCommand.ts` `judgeCommand` 등). 읽기 작업까지 매번 모달을 거치게 하면 확인이 습관이 되어 위험 경고가 무뎌진다.
2. **위험 신호는 입력하는 동안 보인다.** 인자/명령 입력 아래에 `조회 명령` / `변경 명령` 배지(`aria-live="polite"`),
   프리셋은 변경 명령에 `status-critical` 점 + `sr-only` 텍스트. 모달에서야 처음 알게 하지 않는다.
3. **결과는 탭(모드)별로 보관**한다. 탭을 오가도 다른 탭의 결과를 지우지 않는다(클러스터 전환 시에만 전체 초기화).
4. **오류는 `useToast` 오류 토스트로만**(제목 + 구체적 사유 + 요청 ID, D-261). 부분 실패는 결과 행에 상태·사유.
5. 실행 중에는 실행 버튼이 **중지**로 바뀐다(`useAbortableMutation.abort`). 단축키: 입력 영역 `Ctrl/⌘+Enter` = 실행.
6. 자격증명 필드에는 **보이는 라벨**을 단다(placeholder/aria-label 만 금지). 도움말은 `text-xs text-muted-foreground`
   (`opacity-60` 으로 더 흐리게 만들지 않는다 — 대비 4.5:1 미달).
7. 모드 탭은 `role="tablist"` + `aria-controls` + `tabpanel` + 좌우 방향키 이동 + roving `tabIndex`.

**재사용 부품** — 새로 만들지 않는다
- `useRunLog` + `runLogged`(실행 중 상태·오류 토스트), `useAbortableMutation`, `useCanOperate`(권한 비활성+사유), `ExecOutputTabs`.

**재구성 체크리스트** (기존 화면에 적용할 때)
- [ ] 입력이 좌 한 열(≤320px)에 들어가는가 — 안 들어가면 접이식으로
- [ ] 결과가 우측 전체를 쓰고, 로그는 켰을 때만 뜨며 결과를 최대한 가리지 않는가(D-375)
- [ ] 읽기 전용 실행에 확인 모달이 없는가 / 변경 실행만 danger 확인인가
- [ ] 입력 중 위험 배지가 보이는가
- [ ] 결과가 모드별로 보존되는가, 스크롤이 카드 내부 한 겹뿐인가
- [ ] 오류가 구체적 사유를 담은 토스트로 뜨는가

적용 현황: §12.6 적용 화면 5개(`/etcdctl` `/bulk-exec` `/mc` `/tcpdump` `/isilon-nfs`) 전부 적용 완료.
화면 특성에 따른 차이 — `/isilon-nfs` 는 등록된 읽기 전용 명령만 실행하므로 위험 배지·확인 모달이 없고 좌측에 서버 레일이 따로 있다,
`/mc`·`/isilon-nfs` 는 모드 탭이 없어 결과 보관 단위가 프리셋·화면 하나다.
신규 실행형 화면은 위 체크리스트로 시작한다.

### 12.6.2 실행 단계 레일 — `StepRail` (2026-12-03, `/k8s/:id/node-inspector` 기준)

실행이 여러 단계를 거치는 화면(검사·마법사·적용)의 **단계 표시는 `components/common/StepRail.tsx` 하나만 쓴다**(CM Add Hosts 의 세로 레일).
레일은 결과 옆에 서는 "지금 어디까지 왔나" 표시다.

- props: `steps: {id, label, status: pending|running|done|failed, sub?}[]`, `onSelect?`(끝났거나 진행 중인 단계만 버튼), `selected?`, `label?`.
- 단계 안에 내용을 펼칠 때(D-384, `k8s-inspector/RunSteps`): `marker="dot"`(번호 없는 작은 점) + 단계별 `trailing`(오른쪽 수치)·`body`(내용, 연결선이 그 높이만큼 이어진다)·`expanded`(이름 줄이 펼침 버튼)·`readOnly`.
  도는 단계만 펼치고 다음 단계로 넘어가면 한 줄 요약으로 접는다. 사용자가 펼친 단계는 접지 않는다.
- 끝난 단계 = 강조색(`bg-primary`) 체크 원 + 강조색 연결선, 현재 = 번호 + 회전 링(`motion-reduce:animate-none`), 이후 = 중립색 테두리 번호,
  실패 = `status-critical` X 원. 단계 아래 값 1줄(`sub`) — 상태색은 실패 단계의 값 줄에만(정상은 중립색, §12.12).
- `aria-current="step"` 은 진행 중 단계, 상태는 `sr-only` 텍스트로도 읽힌다.
- **단계 상태는 서버의 단계 이벤트(SSE `step` — `{name, label, status, detail}`)만 보고 정한다.** 로그 문자열을 파싱하지 않는다.
  `streamLogged` 의 `onEvent` 로 이벤트를 받아 화면 상태를 갱신하고, 끝난 실행은 저장된 `steps` 로 그린다.
- 배치: 실행 → 결과 화면(§12.6.1)에서는 결과 카드 왼쪽에 좁은 `MacCard`(≈240px)로 둔다.
- `orientation="horizontal"`(2026-12-19, `/manager/clusters/:id/tcpdump`) — 결과 위 한 줄 칩 + 화살표. 현재 = 강조색 채움 + 회전 아이콘, 끝남 = 옅은 강조색 + 체크, 이후 = 회색 테두리, 실패 = `status-critical` 글자·테두리. 단계가 5개 안팎이고 결과 시트가 넓을 때 쓴다(값 줄 `sub` 는 hover).

### 12.7 전역 상단바 (`components/layout/AppTopBar.tsx`) — 높이 규약

모든 화면은 `PageStyleProvider` 안에서 `AppTopBar`(오른쪽 끝 어시스턴트 · 알람 종 · 도움말 · 사용자 메뉴만 — 2026-12-14 상단바 앱 제거) 를
`sticky top-0` 로 이고 있다. 페이지 루트가 뷰포트 전체 높이를 자기 것으로 가정하면(`min-h-screen`/
`h-screen`) 상단바 높이만큼 화면 아래로 넘친다.

- **높이 상수**: `index.css` `:root { --topbar-h: 3rem; }` — 테마 무관 레이아웃 값이라 테마 블록마다
  재정의하지 않는다.
- **소비는 반드시 이름 있는 유틸리티로**: `min-h-screen` → **`app-min-h-screen`**,
  `h-screen` → **`app-h-screen`**, `max-h-screen` → **`app-max-h-screen`**
  (`calc(100vh - var(--topbar-h))` 를 감싼 `index.css` 커스텀 클래스). Tailwind arbitrary value
  (`h-[calc(100vh-var(--topbar-h))]`)를 페이지마다 반복해 쓰지 않는다 — 상단바 높이가 바뀌어도
  `--topbar-h` 하나만 고치면 전 화면에 반영된다.
- **임베드 예외**: `.island-embed :is(.min-h-screen, .h-screen, .app-min-h-screen,
  .app-h-screen)` 가 이 네 클래스를 전부 무력화한다(`index.css` — 이름은 지운 나의 아일랜드에서 왔고 지금은 Manager 클러스터 화면 탭·예전 홈 서브탭이 쓴다) — 탭 안에서는 전체화면 셸 가정이
  의미 없기 때문. 새 페이지가 이 네 클래스 중 하나라도 새로 쓰면 자동으로 이 예외의 적용을 받는다.
- **제외 대상**: `AppShell` 밖 라우트(`/login`, `/me/change-password`)와 팝업 escape 라우트
  (`/k9s/popup`, `/node-ssh/popup`)는 상단바가 없으므로 구 `min-h-screen`/`h-screen` 을 그대로 쓴다.
- **DEVOPS AI ASSISTANT 아이콘**: 우측 그룹 맨 앞의 `Bot` 아이콘(32px, hover 툴팁 「DEVOPS AI ASSISTANT (Ctrl/⌘+J)」)이
  `/assistant` 로 간다 — 예전 "화면 검색 ⌘K" 버튼(D-073) 자리. 화면 검색(커맨드 팔레트)은 버튼 없이 Ctrl/⌘+K 단축키로 남는다
  (`PageStyleProvider`, Ctrl/⌘+J 도 같은 곳).
- **도움말·사용자 메뉴는 오른쪽 끝**: 우측 그룹 마지막의 slot(`TOPBAR_ACCOUNT_SLOT_ID`)에 `Sidebar` 가 포털로
  도움말(?)·사용자(아바타) 버튼을 그린다(32px 테두리 버튼, 툴팁·flyout 은 버튼 아래 `placement="bottom"`). flyout 상태가
  `Sidebar` 에 남아 있어 키보드·hover 규약(§12.8)이 그대로다. 상단바에는 인사말·날짜를 두지 않는다.
- **상단바 바탕**: `bg-topbar`(`--topbar`) — 라이트는 홈(`/`)만 바탕보다 조금 진한 회색이고, 나머지 화면은 남색 + 마젠타 2px 밑줄(`.topbar-page`, D-377). 다크는 바탕과 같다(D-309). 상단바에 넣는 화면 머리는 토큰 색을 써야 두 바탕에서 모두 읽힌다.
- **메인 레일은 떠 있는 바**: `bg-background`(라이트는 흰 면) + `border` + `shadow-rail`(`--rail-shadow`, 어두운 테마는
  `index.css` 에서 더 짙게) + `rounded-md`. 화면 왼쪽·위·아래 `NAV_GAP`(8px) 여백, 본문은 `NAV_OFFSET`(여백 2개 + 레일 폭)에서
  시작한다 — 레일 기준 위치(본문 여백·flyout·AI 패널)는 이 두 상수로만 계산한다. 레일에 어두운 `--sidebar-*` 토큰을 덮어쓰지 않는다.

### 12.8 셸 flyout 메뉴 규약 (`components/layout/NavFlyout.tsx`) — 키보드 접근성 필수

사이드바 레일·상단바·즐겨찾기·사용자 메뉴·도움말이 전부 `FlyoutShell` 하나를 공유한다. 포털이
`document.body` 끝에 붙어 `Tab` 순서로는 도달할 수 없으므로 **포커스를 프로그램적으로 넣고 빼는
것**이 키보드 사용자의 유일한 진입로다(D-080). 새 flyout/트리거를 만들 때 지킬 것:

- **트리거**: `aria-haspopup="menu"` + `aria-expanded`. 클릭/Enter 로 열 때는 트리거 element 를
  같이 넘긴다(`RailIconButton onClick(rect, el)`, 상단바는 `e.currentTarget`).
- **열기 의도 구분**: hover 로 열면 `autoFocus=false`(포커스 불간섭), 클릭·키보드로 열면
  `autoFocus=true` + `returnFocusTo={trigger}`. 두 값을 `flyoutFocus` state 하나로 들고 모든
  `FlyoutShell` 에 `{...focusProps}` 로 넘긴다(Sidebar/AppTopBar 동일 패턴).
- **항목**: 라우팅은 `FlyoutLink`(`role="menuitem"`, `aria-current="page"`), 동작(테마·패널 열기·
  로그아웃)은 `FlyoutAction`(`role="menuitem"`, `checked` 를 주면 `menuitemradio`, `tone="danger"`).
  plain `<button>`/`<Link>` 를 flyout 안에 직접 두면 ↑↓ 내비에서 빠진다.
- **키보드**: ↑↓/Home/End 는 `menuitem*` 사이 이동, Tab 은 flyout 안에서 순환, Esc 는 닫기+트리거
  복귀. `useModalA11y` 는 dialog(트랩+복원) 전용이라 flyout 에는 쓰지 않는다.

### 12.9 권한 UX — 쓰기 액션 버튼은 숨기지 않고 비활성 + 사유 (`hooks/useCanOperate.ts`)

백엔드 `require_operator` 가 실제 차단을 담당하고, 프론트는 "눌러보고서야 403" 을 없앤다(D-082).
실행·추가·수정·삭제·저장·설정처럼 서버가 operator 이상을 요구하는 버튼은:

```tsx
const { canOperate, withHint, ariaWithHint } = useCanOperate();
<button disabled={!canOperate || pending} title={withHint('지금 실행')} aria-label={ariaWithHint('지금 실행')}
        className="… disabled:opacity-50 disabled:cursor-not-allowed">
```

- `withHint(title)` 은 권한이 있으면 원래 title, 없으면 "operator 이상 권한이 필요합니다 (현재:
  viewer)" 를 돌려준다. 숨기지 않는 이유는 기능이 있다는 것을 알아야 권한을 요청할 수 있어서다.
- **`aria-label` 에는 `withHint` 를 쓰지 않는다** — 사유가 액션 이름을 통째로 덮어 스크린리더가
  모든 버튼을 같은 이름("operator 이상 권한이 필요합니다")으로 읽는다. `ariaWithHint(label)` 은
  이름을 남기고 사유를 덧붙인다(`"지금 실행 — operator 이상 …"`).
- 예외: 빈 상태(EmptyState)의 주 액션처럼 "비활성 버튼 하나만 덩그러니" 남는 자리는 viewer 에게
  액션을 생략해도 된다. 기존 `hasRole(user,'admin','operator')` 로 버튼을 **숨기던** 화면
  (`ClusterManagePage` 등)은 그대로 두되, 신규 화면은 이 패턴을 따른다.
- **클러스터 범위 실행(멀티테넌시)**: 특정 클러스터에 대한 실행 버튼이면 `useCanOperate(clusterId)` 로
  클러스터를 넘긴다. 테넌트 바인딩상 그 클러스터에 `operate` 권한이 없으면(`GET /tenants/my-cluster-access`)
  `canOperate=false` + "이 클러스터에 실행 권한이 없습니다 (테넌트 바인딩)" 사유가 붙는다. 바인딩 없는
  클러스터·응답 로딩 중에는 막지 않는다(서버가 최종 판정). 인자 없이 부르면 기존처럼 역할만 본다.

### 12.9.1 실행 버튼 = 결과 + 오류 토스트 (구 `RunLogPanel` 실시간 로그 — D-089, 2026-12-14 폐지 · D-261)

> **2026-12-14 폐지(D-261, CLAUDE.md riverjin839 요청)** — 새 실행 버튼에 실행 로그·「로그 보기」를 붙이지 않는다. 실행은 결과만 보여 주고
> **오류는 `useToast` 오류 토스트**(제목 + 대상·위치까지 적은 사유 한 줄 + 요청 ID 복사, 빈 「실패했습니다」 금지)로만 알린다.
> 부분 실패(여러 대상 중 일부)는 결과 표의 해당 행에 상태·사유를 남기고 토스트는 요약 한 번. 진행 중 표시는 버튼 스피너·결과 표 상태 열로.
> SSE 실행의 최종 실패는 `run.fail(사유)` 로 끝낸다 — 서버가 보낸 오류 줄과 합쳐 토스트 하나로 뜨므로 `toast.error` 를 따로 부르지 않는다.
> 기존 화면의 `RunLogPanel`·「로그 보기」 토글·`ExecLogPanel`·`useLogPref` 는 2026-12-14 일괄 제거했다. `useRunLog` 는 남아 실행 중 상태(`running`)와
> error/warn 줄을 모아 실행 끝에 토스트 한 번(앞 3건 + 「외 N건」)으로 띄운다 — info·cmd 줄은 버린다. 저장된 실행 이력 보기(인스펙터 실행 이력,
> 규칙 적용·공통 서비스 실행 이력)는 기록 화면이라 남는다. 아래 내용은 제거 전 구현 설명이다.
> 노드·클러스터로 나가는 명령은 계속 `services/command_trace.py` `record()` 로 기록한다(감사·추적용).
>
> **2026-12-30 변경(D-375)** — 상세 로그는 옵션으로 둘 수 있다. 기본 꺼짐, 사용자가 켠 때만, 메인 화면 내용을 최대한 가리지 않게(작은 떠 있는 창·새 창, 화면 안 고정 패널 금지).
>
> **2027-01-02 예외(D-384)** — K8S 인스펙터 실행 탭은 로그가 기본 켜짐이고, 떠 있는 창 대신 실행 조건과 결과 사이의 칸에 펼친다(`k8s-inspector/RunSteps`).
> 실행 중에는 양쪽이 좁아지고, 끝나면 로그가 단계별 한 줄 요약(280px)으로 줄어 결과가 다시 넓어진다. 다른 화면은 위 D-375 그대로다.

CLAUDE.md 사용자 규칙("모든 실행 버튼에는 상세·실시간 로그 + 사용자가 '로그 보기' 를 정할 수 있어야")을 신규
화면에서 같은 부품으로 지키기 위한 표준이다. 도메인 전용 패널(`EfficiencyRunLog`, `ProvisionConsole`)이 이미 있는
화면은 그대로 두고, 새로 붙이는 실행 버튼은 이걸 쓴다.

```tsx
const runLog = useRunLog();                        // 로그는 항상 수집
const [showLog, setShowLog] = useLogPref('page-key'); // 펼침 여부는 화면별 localStorage
// 단건 요청형: 요청 시작·응답 요약·오류를 직접 남긴다
runLog.begin('K8s 동기화', '요청 전송'); … runLog.log('info', '생성 3 · 갱신 2'); … runLog.end();
// 서버 스트리밍형: postSse(url, snakeBody, onEvent, signal?, headers?) — log/step 은 applyRunEvent(runLog, evt) 로 쌓고
//   result(snake_case → camelizeKeys)·error 만 직접 처리한다
<RunLogPanel run={runLog} show={showLog} onShowChange={setShowLog} actions={…} />
```

- 수 초 이상 걸리고 서버 안에서 단계가 나뉘는 실행은 **SSE 엔드포인트**(`…/stream`, `text/event-stream`,
  snake_case 원문 JSON, 이벤트 `log{level,ts,message}`·`step{name,label,status}`·`result`·`error`)를 만들고
  `lib/sse.ts` `postSse` 로 소비한다. 검증 실패(403/404/422)는 스트림 시작 전에 일반 HTTP 오류로 응답한다.
  FastAPI 0.106+ 는 yield 의존성(`get_db`)을 스트리밍 전에 정리하므로 스트림 안에서는 `SessionLocal()` 을 따로 연다.
  동기(blocking) 작업은 실행 함수를 `emit` 콜백형으로 짜서 동기 엔드포인트와 SSE 엔드포인트가 같은 코드를 쓰게 하고,
  SSE 쪽은 작업 스레드 + 큐로 흘린다(`infra_nodes.py` `_stream_job` — 15초 무이벤트 시 `: ping` 주석). 딥체커 단계를
  실시간으로 받으려면 `run_check_type_once(..., on_step=cb)` 를 쓴다(체커 `_step` 진입·종료마다 호출).
  **공용 모듈 `backend/app/services/sse.py`(D-135)**: `SSE_HEADERS`·`sse_line`·`log_evt`·`step_evt`·`stream_async_job(job)` —
  새 SSE 엔드포인트는 헤더·직렬화·ping·세션·종료 이벤트를 손으로 다시 짜지 않는다. `stream_async_job` 의 `emit` 은 스레드 안전하고
  결과·오류까지 같은 경로로 넣어 **마지막 이벤트가 항상 `result`/`error`** 다. 기존 동기 엔드포인트를 그대로 재사용하는 패턴은
  `routers/versions.py` 수집(`_collect_emit` ContextVar 에 emit 을 꽂고 같은 함수를 호출 → 응답 본문이 동기와 동일).
- **헬퍼(D-128, `hooks/useRunLog.ts`)** — 손 배선 대신 이것을 쓴다.
  - `runLogged(runLog, { title, first?, fn, summarize?, heartbeatMs=5000, keepOpen? })`: 동기 1응답 요청을 감싼다.
    begin → 응답을 기다리는 동안 5초마다 "응답 대기 중 · N초 경과" → "응답 수신 · 소요" → `summarize(res)` 가 돌려준
    `[level, message][]`(대상별 한 줄 + 요약 줄) → end. 실패는 error 줄(`formatApiError`), abort 는 "사용자 중지" warn 줄.
    throw 하지 않고 `{ok, data} | {ok:false, error, aborted}` 를 돌려준다(기존 토스트·결과 표는 호출자가 이어서 처리).
  - `pollIntoRunLog(runLog, { fetch, describe, isDone, intervalMs=2000, timeoutMs=180000, signal })`: Celery 큐잉형
    실행(응답이 `task_id` 뿐인 것)의 진행을 도메인 리소스 폴링으로 이어 쓴다. `describe(snap, prev)` 는 **새로 생긴 변화만**
    줄로 돌려준다. 조회 실패는 warn 한 줄 후 계속, 시간 초과는 "백그라운드에서 계속 진행될 수 있음" warn. 끝나면 end.
    큐잉 응답 직후 이어 쓰려면 `runLogged(…, { keepOpen: true })` 다음에 호출한다. 언마운트 시 `signal` 을 abort 한다.
  - `streamLogged<T>(runLog, { title, first?, url, body, signal?, headers?, summarize? })`(D-135): SSE 실행을 감싼다.
    서버 `log`·`step` 을 그대로 쌓고 `result` 를 camelCase 로 돌려준다. 본문은 camelCase 로 넘기면 snake_case 로 바꿔 보낸다.
  - `consoleRunLines(res | res[], label?)`(D-135): 콘솔형 실행(stdout/stderr) 응답 → "host · status · exit · ms · 오류 — stderr 첫 줄"
    + 여러 대면 합계 줄. 출력 본문은 ExecOutputTabs/LogViewer 가 그대로 보여주고, 실행 로그에는 요약만 남긴다.
  - `elapsed(t0)`: 소요 표기("1234ms"/"12.3s") 공용.
  - **동시 실행**: `runLog.begin()` 은 그 실행 전용 핸들(`{log, setStep, end}`)을 돌려준다. 헬퍼는 이 핸들로만 기록·종료하고,
    `RunLoggedResult.run` 으로 돌려준다(`keepOpen` 뒤 `pollIntoRunLog(r.run, …)`·`r.run.end()`). 직접 `begin` 하는 화면도
    `const run = runLog.begin(…)` 후 `run.log`·`run.end` 를 쓴다. 앞 실행이 진행 중일 때 `begin` 하면 줄을 지우지 않고 이어 쓰며
    진행 중인 실행 모두의 줄·단계 앞에 `[제목]` 을 붙인다. `running` 은 진행 중인 실행이 하나라도 있으면 참, 헤더는 "첫 실행 외 N건".
    핸들 없는 `runLog.log`·`runLog.end` 는 단일 실행 화면의 하위 호환이다(`runLog.end` 는 진행 중인 실행 전부를 끝낸다).
  - 적용 레퍼런스: versions 수집 모달 5종(`streamLogged` — 호스트가 끝날 때마다 줄, `…/collect-*/stream`), `/clusters/:id` 점검 실행(애드온별 줄 —
    `POST /health/check/{id}` 응답 `addons[]`), 리소스 추세 지금 스냅샷(`pollIntoRunLog`).
- 모달이 페이지의 실행 로그 패널을 가리는 실행(예: 노드 검증)은 모달 안에도 같은 `RunLogPanel` 을 렌더한다.
  실행 직후 닫히는 모달(자격증명 입력 등)은 **페이지** 실행 로그에 기록한다.
- **적용 범위(D-135)** — 필수: 클러스터·노드·외부 시스템에 명령을 보내거나 수 초 이상 걸리는 실행·수집·점검·배포·적용·복구·분석·
  내보내기 버튼(단건 ▶·일괄·"테스트 실행"·"미리 실행" 포함). **예외**(실행 로그 대신 인라인 결과로 충분): ① 설정 폼의 즉시 응답
  "연결 테스트"(LLM 프로필·PromQL·알림 채널·Isilon 서버·노드 SSH 접속·Jira·Confluence·ServiceNow·`JiraConnectCard`) — 단 실패 사유는 인라인으로 반드시 보인다 ② 실행 이력을 자체 진행
  패널로 이미 보여주는 도메인 패널(`EfficiencyRunLog`·`ProvisionConsole`)
  ③ 라이브 스트림 뷰(Cilium Monitor/Hubble, K8s 이벤트·파드 로그) ④ 화면을 열 때 자동으로 도는 조회(주간보고 미리보기 마운트 로딩 등 — 사용자가 버튼을 누른 경우만 로그).
- **연동 작업(Jira·Confluence·ServiceNow, D-136)**: 응답이 HTTP 200 + `status`/`ok` 로 실패를 알리므로 `summarize` 에서 `status !== 'ok'` 를 error
  (conflict·partial·missing 은 warn)로 판정하고, status 가 ok 가 아니면 성공 토스트를 띄우지 않는다. 응답 배열(`items[]`·`changes[]`·`errors[]`·
  `warnings[]`·`missing[]`·`steps[]`·`entries[]`·`fieldErrors[]`)은 절삭하지 않고 한 건당 한 줄(수백 건이면 앞 200건 + "외 N건").
  성공 시 자동으로 닫히는 대화상자는 부분 실패(warn/error)면 닫지 않고 로그를 보여준다. 자격증명·쿠키·토큰은 로그 금지(계정 이름까지만).
- **표시 위치(2026-11-23 → 2026-12-19 제거)** — 실행 로그 패널이 걷힌 뒤(D-261) 이 설정을 따르던 마지막 화면(점검 매트릭스 수행 로그 창
  `CheckMatrixRunLogPanel`)도 쓰이지 않아 지웠고, 전역 설정(`stores/logWindowStore.ts`·Settings 「실행 로그 표시」)도 함께 없앴다.
  `LogViewer` 툴바 "새 창으로 열기"(`allowPopout`)는 남는다.
- **실행 명령 줄(관리자, 2026-11-24)** — 관리자에게는 서버가 노드·클러스터에 실제로 날린 명령이 `cmd` 레벨 줄
  (`CMD   $ [ssh root@host:22] …`, `LogViewer` 보라색)로 실행 로그에 함께 쌓인다. 화면이 따로 할 일은 없다: 단건 요청은 axios
  인터셉터가 응답 헤더 `X-PEP-Commands` 를 진행 중인 `useRunLog` 에 붙이고(`lib/commandTrace.ts`), SSE 는 서버가 `log{level:"cmd"}`
  를 직접 보낸다(`applyRunEvent`). 표준 이벤트를 쓰지 않는 스트림 소비자(예: `verifyLogged`)는 `log` 이벤트를 `run.log` 로 넘겨야 한다.
  명령은 **그 요청을 보낸 실행에만** 붙는다 — `begin` 이 실행 owner 를 등록하고 직후(같은 매크로태스크) 나가는 요청에 owner 를 찍는다.
  타이머·폴링 뒤에 요청을 보내는 실행은 보내기 직전에 핸들의 `run.claim()` 을 부른다(`pollIntoRunLog` 는 자동). owner 없는 요청의
  명령은 진행 중 실행이 하나일 때만 붙는다. 관리자 판정은 토큰 role + DB 현재 역할·활성(`command_trace.resolve_admin` — 10초 캐시는 Redis 세대가 같을 때만 쓰고
  역할 변경 시 `forget_user` 가 세대를 올려 모든 워커에 반영, Redis 없으면 캐시 미사용).
  `RunLogPanel` 헤더의 「명령」 토글(`useLogWindowStore().showCommands`, localStorage `pep.runlog.showCommands`, 기본 켬)은 관리자에게만
  보이고, 비관리자 화면은 `cmd` 줄을 거른다. 백엔드에서 새로 노드에 명령을 보내는 길목을 만들면 `command_trace.record(kind, target, cmd)`
  를 부른다(`ssh_runner`·`subprocess`(감사 훅)·`kubectl_exec.safe_pod_exec`·풀 K8S 클라이언트의 쓰기 요청(`k8s_client_pool` — POST/PUT/PATCH/DELETE,
  본문 제외) 은 이미 기록한다). 한 덩어리 문자열 로그(효율화·NS 이전 `RunLogger`)는 `rl.bind_commands()` 로 `CMD $ […]` 줄을 남기고 `command_trace.visible_text` 로 거른다. DB 에 남는 실행 로그는
  `command_trace.bind_log(log.log)` 로 `cmd` 줄을 저장하고, 조회 직렬화에서 `command_trace.visible_lines(lines)` 로 거른다.
- **새 실행 버튼 체크리스트**: ① `useRunLog` + `useLogPref('<화면키>')` + `RunLogPanel` ② 동기=`runLogged`·SSE=`streamLogged`·큐잉=
  `pollIntoRunLog` ③ 대상(호스트·클러스터·항목)별 한 줄 + 합계 줄 ④ 실패 사유가 error 줄로 남는가(훅에 `onError` 가 없어도)
  ⑤ 자격증명·비밀값을 로그에 싣지 않는가 ⑥ 기존 결과 뷰(표·출력·타임라인)는 그대로인가.
- 패널은 실행 전에는 렌더되지 않고(null), 로그를 접어 두면 마지막 한 줄만 보인다.

### 12.10 지원 뷰포트 (D-076)

PEP 는 운영자용 내부 콘솔이라 모바일 전용 레이아웃을 만들지 않는다 — 대신 창 폭 기준으로
3단계를 **선언**하고, 좁을수록 기능을 숨기지 않되(조회는 항상 가능) 진입점만 접는다.

| 폭 | 등급 | 동작 |
|---|---|---|
| **≥1280px** (Tailwind `xl`) | 정식 | 모든 레이아웃이 설계 의도대로 — 홈 2열 그리드 |
| **1024~1279px** (`lg`) | 축약 | 홈 등 `xl:` 전용 그리드는 이 구간에서 단일 열로 스택(기존 동작, 변경 없음). (상단바 업무 버튼을 `Menu` 트리거로 접던 동작은 2026-12-14 상단바 앱 제거로 없어졌다) |
| **<1024px** | 미지원 | `ViewportSupportBanner`(`components/layout/ViewportSupportBanner.tsx`, `PageStyleProvider` 최상단에 전역 마운트)가 "권장 지원 범위 밖" 경고를 띄운다 — **막지는 않는다**, 세션당 1회 닫기 가능(`sessionStorage`). 사이드바(고정 56px)·데이터 테이블(자체 `overflow-x-auto`)은 이 구간에서도 그대로 동작한다 |

- 새 breakpoint 로직은 `matchMedia` + `useEffect`(리사이즈 시 재평가) 패턴을 쓴다.
- "접는" 대상을 늘릴 땐 새 `<nav>`/버튼 그룹을 만들지 말고 §12.8 의 `FlyoutShell`/
  `FlyoutLink` 를 그대로 재사용한다(`Sidebar.tsx` 의 레일 flyout 이 예시).
- 이 표는 검증 매트릭스의 원천이다 — 새 화면을 QA 할 때 1280/1024/768px 세 폭에서 최소 한 번씩
  훑는다(특히 `xl:` 전용 그리드·`overflow-x-auto` nav 를 새로 추가하는 화면).

### 12.11 leaf 단위 opt-in 앱 카탈로그 — 사이드바 + 상단바 (Main UI 간소화, 2026-09-17 + 후속 개편)

> **[2026-12-17 Page 2]** 펼친 레일: 홈 = 큰 아이콘 + 「DEVOPS / MANAGER」 두 줄, 서비스 하위(K8S 클러스터·CICD Jenkins/ArgoCD)는 기본 접힘 + 이름 옆 ▸ 토글
> (`ServiceRail` `SUB_LINKS`), 공지사항은 레일에 두지 않는다.
>
> **[2026-12-17]** 레일의 등록 클러스터(`ClusterRail`)는 삭제 — K8S MANAGER 상단바 「K8S | <클러스터> ▾」 셀렉트(`components/manager/ManagerClusterSelect.tsx`)로 옮겼다. 아래 2026-12-14 설명은 이력이다.
>
> **[2026-12-14] 메인 레일 = 등록 클러스터** — 레일에서 설치 앱·「+」(앱 추가)·설정 아이콘·로고 hover 클러스터 flyout 을 걷어냈다.
> 레일은 로고(홈) 아래 **등록 클러스터**(`components/layout/ClusterRail.tsx`, 원천 `useManagerOverview` — 서버가 접근 권한으로 거른 목록)를
> 문제 먼저(`sortClusters`) 보이고 정상은 「정상 N」 아래로 접는다(지금 보는 클러스터는 늘 보임). 아이콘 = 클러스터 아이콘(`resolveClusterIcon`)
> 또는 이름 앞 두 글자 + `LevelIcon` 상태 점. **접힘(기본, 56px)**: 이름·상태·버전은 hover 툴팁. **펼침(220px)**: 아이콘 + 이름·버전.
> 맨 아래 » / « 로 바꾸고 브라우저에 기억한다(`sidebarStore.railExpanded`, 키 `pep:rail-expanded`) — 본문·flyout·채팅 패널은
> `useNavMetrics()` 로 같이 밀린다. 클러스터 화면 안에서 고르면 같은 뷰를 유지하고 전환 가드(D-244)를 지킨다.
> **설정**은 사용자 메뉴(상단바 사용자 아이콘)의 로그아웃 위로 옮겼고 관리자에게만 보인다. 저장된 `installed_apps` 의 사이드바 몫(platform·system·`back`)은
> 더 이상 그려지지 않는다 — 아래 카탈로그 설명은 이력이다. 화면 쪽 `AddAppDialog.tsx`·`InstalledAppOrder.tsx`·`installableApps.ts`·
> Settings 「기본 앱 구성」(`DefaultAppsManager`)은 지웠고, 서버 저장(`home_prefs.installed_apps`·`/ui-settings/home-prefs-defaults`)과 이관 코드만 남는다.

> **2026-12-14 상단바 앱 제거**(통합 문서 계획 1단계, `docs/02-design/unified-docs/`): 아래 설명 중 **상단바 쪽은 더 이상 없다** —
> `topbarAppSections()`·상단바 「+」·즐겨찾기 flyout(`FavoritesFlyoutBody`)을 지웠다. 카탈로그는 사이드바(`platform`/`system`)만
> 남고, `work` 도메인 leaf 의 진입로는 어시스턴트 사이드바 화면 묶음(`components/assistant/AssistantScreenGroups.tsx` — 설치와
> 무관하게 접근 가능한 화면 전부), 즐겨찾기 목록은 ⌘K 「즐겨찾기」 섹션이다. 저장된 `installed_apps` 의 `work` 항목·`favorites` 는
> 호환을 위해 지우지 않고 그리지 않을 뿐이다.

좌측 사이드바 레일(플랫폼/시스템 도메인)과 상단바(이름 옆, 업무 도메인) 둘 다 **아무것도
항상 보여주지 않는다** — 사용자가 "설치"한 것만, 설치한 순서대로 보인다. 설치 단위는 그룹
전체가 아니라 **그 그룹에 속한 leaf(최하위) 페이지 하나하나**다 — "가장 하위 메뉴 기준으로
추가"라는 사용자 요청에 따라, 예전의 그룹 단위(레일 아이콘 하나가 flyout 으로 여러 하위
화면을 감춤) 설치에서 leaf 단위(설치한 것 하나 = 레일/상단바 아이콘 하나, 직행 링크, flyout
없음) 설치로 바뀌었다.

- **카탈로그**: `frontend/src/components/layout/installableApps.ts` — `GROUPS`(`navConfig.ts`)
  의 `paths` 를 펼쳐 leaf 페이지 단위 `InstallableApp` 목록을 만들고(`groupId`/`groupLabel` 은
  카탈로그 다이얼로그의 섹션 헤더로만 쓰인다), `back`/`favorites` 두 개는 leaf 페이지가
  아닌 "개인" 섹션 특수 항목으로 하드코딩돼 있다. `sidebarAppSections(isAdmin)` 은
  `platform`/`system` 도메인 + `back` 을, `topbarAppSections()` 는 `work` 도메인 + `favorites`
  를 그룹별 섹션으로 묶어 반환한다. 그룹의 `description` 은 섹션 설명으로, `tone: 'danger'`
  (현재 '클러스터 · 운영 조작' — 명령을 보내는 화면)는 경고 톤 테두리로 `AddAppDialog` 에 표시된다.
  2026-09 P1 재편으로 옛 '클러스터'(23개)는 관측(`observe`)/점검(`inspect`, 2026-12-22 D-313 로 없앰)/운영 조작(`operate`)/
  구성(`configure`) 4그룹, 서버/인프라·스토리지·서비스/앱은 `infra` 하나로 바뀌었다. 새 그룹/leaf 를 추가하면 `GROUPS`/`NAV_MAP` 에만
  등록하면 자동으로 카탈로그에 반영된다(그룹 단위이던 예전과 달리 카탈로그 쪽에 별도 목록을
  중복 유지하지 않는다).
- **저장**: `HomePrefs.installed_apps`(`backend/app/schemas/home_prefs.py`, 기존
  `GET/PUT /api/v1/me/home-prefs` 재사용 — 새 라우터를 만들지 않는다) — leaf 경로 문자열(또는
  `back`/`favorites`) 배열 하나를 사이드바와 상단바가 **공유**한다. 각 화면은
  `installableAppById(id).domain` 으로 자기 몫만 걸러 그린다(`Sidebar.tsx` 는 platform/system,
  `AppTopBar.tsx` 는 work). 기본값은 `["/tasks-mgmt"]`(사이드바는 여기 걸러지는 게 없어 빈
  레일, 상단바는 "업무 관리" 하나만 미리 설치된 상태로 시작 — 사용자 요청: "업무 관리만
  기본으로 나오게, 나머지는 개인별 add-on"). 서버 저장이라 기기·브라우저를 넘어 따라온다
  (로그인=UI-First 개인화 원칙).
- **UI**: 양쪽 다 "+" 버튼 → 공용 `AddAppDialog.tsx`(shadcn `Dialog`, 그룹 섹션 헤더 + 카드형
  그리드, 카드당 아이콘·라벨·짧은 설명 + 설치/설치됨 토글)를 각자의 섹션 목록으로 연다.
  `system` 도메인 leaf(`/settings`)는 admin 에게만 보인다 — 렌더링 쪽(`Sidebar.tsx`)도
  `installableAppById(id).adminOnly` 가 참인데 `!isAdmin` 이면 건너뛰는 방어 체크를 이중으로
  둔다(역할 강등 등 엣지케이스 대비).
- **접근 제어가 아니다 (오해 주의)**: `installed_apps` 는 "내 레일·상단바에 무엇을 보일지"만 정하는
  **개인화** 값이다. 라이선스·노출 제어·권한이 아니며, 설치하지 않은 화면도 주소를 직접 입력하면
  열린다. 화면 접근은 ① Settings → 접근 제어 `feature_access`(프론트 `RouteAccessGate`·
  `featureAllowed` + 서버 `enforce_feature_access` 의 `FEATURE_API_PATTERNS`), ② 역할 게이트
  (`RequireAdmin`·`require_operator`·`useCanOperate`), ③ 클러스터 테넌트 바인딩(`cluster_access.py`)이
  담당한다. 방향은 한쪽뿐이다 — 접근 제어로 막힌 화면은 설치돼 있어도 레일·상단바에 그려지지 않고
  (`featureAllowed` 렌더 필터), "+" 카탈로그에서도 빠진다(`filterSectionsByAccess`). 반대로 설치
  여부는 권한 판정에 쓰이지 않는다. 새 기능의 노출을 막아야 하면 `installed_apps` 기본값이나
  카탈로그에서 빼는 것으로 대신하지 말고 접근 제어/역할로 막는다. 사용자에게도 같은 안내가
  `AddAppDialog` 하단 문구와 접근 제어 탭 설명으로 노출된다.
- **예외 — 홈은 opt-in 대상이 아니다**: 로고(홈 버튼)는 사용자가 레일을 전부 비워도 `/`(DevOps Manager —
  2026-12-09 부터 로그인 첫 화면) 로 돌아올 방법이 하나는 있어야 하므로 항상 클릭 가능하다(클러스터 목록 flyout 은 2026-12-22 삭제 — 상단바 셀렉트와 레일 하위 목록이 대신한다, D-305). 레일 앱 「K8s 클러스터」·「DevOps Manager」는 지웠다. "뒤로가기"는 반대로 카탈로그 항목이라 기본
  미설치이고, 홈(`/`)에서는 설치돼 있어도 숨는다(의미 없는 버튼이므로).
- **즐겨찾기도 opt-in**: 후속 요청으로 상단바의 즐겨찾기(구 ★ 버튼, 상시노출)도 leaf 페이지와 동일한
  "개인" 섹션 카탈로그 항목이 됐다 — 설치해야만 보인다. leaf 페이지가 아니라 자체 flyout(즐겨찾기 목록)을
  열므로 `AppTopBar.tsx` 렌더 쪽에서 `appId === 'favorites'` 특수 분기로 처리한다(직행 링크가 아님).
  나의 아일랜드(`island`)는 2026-12-09 에 지웠다 — 저장된 목록의 `island` 는 서버가 읽을 때 버린다.
- **기존 계정 이관 — 행 단위 버전(`layout_version`)**: 이 기능이 생기기 전부터 있던 계정이 갑자기
  빈 화면을 보면 안 되므로 `backend/app/main.py::_migrate_home_prefs_layout()` 가 부팅마다 돈다.
  예전엔 1단계(그룹 단위 백필)·2단계(leaf 치환 + 업무 도메인 grandfather)·3단계(상단바를
  `/tasks-mgmt` 하나로 정리)가 `app_settings` 전역 sentinel 로 1회 실행을 보장했지만, sentinel 만
  사라지면(운영 DB 를 가리킨 pytest cleanup, 구 백업 복원 등) 배포 때마다 다시 돌아 개인화 안 한
  계정엔 앱 42개가 전부 설치되고 개인화한 계정은 고른 상단바 항목이 지워졌다. 그래서 계약을 바꿨다:
  1. 버전 표식은 **행 자체**(`home_prefs.layout_version`, `schemas/home_prefs.py::HOME_PREFS_LAYOUT_VERSION`)에
     둔다 — 데이터와 함께 백업·복원되고, 최신 버전 행은 다시 건드리지 않는다.
  2. 버전 없는 행은 **모양으로만** 판정한다 — `installed_apps` 키 없음(1단계 이전) → 당시 사이드바 전체,
     옛 그룹 id 포함(2단계 이전) → leaf 로 펼치고 `/tasks-mgmt` 보장. 이미 leaf 모양이면 목록은 그대로,
     버전만 찍는다. **사용자가 고른 항목을 빼는 이관은 금지**다.
  3. home_prefs 행이 없는 계정은 만들지 않는다(API 기본값 `["/tasks-mgmt"]`) — 부트스트랩 admin 과의
     실행 순서 제약도 없다.
  4. PUT 은 버전 없는 기존 행에 최신 버전을 몰래 찍지 않는다(라우터 `_load_prefs` — 0 유지).

  레이아웃을 다시 바꿔야 하면 `HOME_PREFS_LAYOUT_VERSION` 을 올리고 `_migrate_home_prefs_layout()` 에
  "이전 버전 행 → 새 모양" 변환을 **추가 전용**으로 넣는다. 옛 그룹 → leaf 매핑표(`LEGACY_GROUP_LEAF_PATHS`)는
  옛 저장값 치환용 스냅샷이라 이후 `navConfig.ts` GROUPS 재편을 따라 바꾸지 않는다.
- **조직 기본값 / 사용자 지정 / 초기화**: `home_prefs.installed_apps` 가 `null` 이면 조직 기본값
  (`app_settings.home_prefs_defaults`, Settings → 화면 UI 설정 → `DefaultAppsManager`)을 따르고, 응답의
  `installedAppsCustomized` 가 false 다. 앱을 하나라도 추가·제거하는 순간 그때의 실효 목록으로 고정되고,
  `AddAppDialog` 하단 "기본값으로 초기화"(두 번 눌러 확인)로 다시 기본값을 따른다. 화면은 설치 목록을
  **통째로 보내지 않고** 델타(`installedAppsAdd`/`installedAppsRemove`)만 보낸다 — 서버가 행 잠금 아래에서
  합쳐 다른 기기·탭의 변경을 덮지 않는다. 설정을 아직 못 받은 상태(`homePrefs` undefined)에서는 토글을 막는다.
- **순서 변경**: "앱 추가" 창 상단 "표시 순서"(`InstalledAppOrder` — 2026-12-14 삭제, 이력)에서 그 창의
  카탈로그에 속한 설치 항목만 끌어서 옮긴다. 저장은 한 항목 이동 델타(`installedAppsMove: { id, before }`) —
  다른 도메인(사이드바↔상단바) 항목과의 상대 순서는 서버 목록에서 그대로 유지된다.
- **브라우저 개인 설정 키 규칙**: localStorage 에 개인 설정을 새로 둘 때는 키를 `pep:` 로 시작한다 — 로그인 시
  계정별로 바꿔 끼우고(`lib/personalStorage.ts` `isPersonalKey`) 기기 간 동기화(`local_prefs`) 대상이 된다. 창·패널·컬럼
  **폭**처럼 사람이 아니라 화면 크기를 따르는 값은 키에 `width` 를 넣어 기기 설정으로 남긴다. 비밀(자격증명)은
  localStorage 에 두지 않는다 — 탭 단위로 꼭 필요하면 sessionStorage + `SESSION_SECRET_KEYS` 에 등록해 로그아웃 때 지운다.

---

### 12.12 페이지 조합 규칙 — AI 템플릿 티 방지 (R-4 10차, 2026-10-13)

§12.1~12.11 은 **원자**(테마·라운딩·카드·사이드바·콘솔·권한) 규칙이다. 2026-10 감사(`docs/03-analysis/ai-look-audit-2026-10.md`,
D-117~D-134)에서 원자는 지켜지는데 화면이 "AI 가 만든 템플릿" 처럼 보이는 원인이 **조합**(헤더 템플릿·KPI 복붙·정상 과잉
채색·무지개 팔레트·카드 남용·밀도·빈 상태·이모지·용어)에 있음이 확인됐다. 아래는 **위반 시 리뷰 반려** 규칙이다.
§1~§5 는 2026-10 에 이 절과 맞게 정정했다(D-134). §1~§5 와 충돌하면 **이 절이 우선**하고, 이 절과 결정 대장(`docs/DECISIONS.md`)이 다르면 유효한 결정이 우선한다.

| # | 규칙 | 금지 | 대신 |
|---|---|---|---|
| 1 | **페이지 헤더는 공용 `PageHeader` 하나**(`components/common/PageHeader.tsx`, D-117 — props `title`·`hint`·`description`·`icon`·`back`·`titleExtra`·`actions`·`tabs`). 1280px 이상이면 머리 줄은 전역 상단바에 그려진다(D-343) — 하위 탭은 따로 그리지 말고 `tabs` 로 넘긴다. 모든 페이지에 `<h1>` 정확히 1개, `text-xl font-semibold`. 전체화면 캔버스·탭 루트(Home·WorkGuide 랜딩)는 `<h1 className="sr-only">`. **예외 4**: Login·ChangePassword(인증 중앙 카드), K9sPopup·NodeSshPopup(팝업 창) | 아이콘 타일(`rounded-* bg-primary/10` 박스) — **모달·대화상자 머리 포함**(D-249), `text-2xl` 이상 h1, uppercase h1, 페이지 헤더를 MacCard 로 감싸기, 첫 MacCard 제목으로 h1 대체 | h1 앞 아이콘은 선택이되 `w-5 h-5 text-muted-foreground`. 부제(`description`)는 데이터 1줄(`12 노드 · 3분 전 수집`)만 선택 — 설명 문장은 `titleExtra` 의 `InfoHint`(§12.12.1). 뒤로가기는 텍스트 링크 1종. **모달 머리**는 제목(+데이터 부제 1줄)과 닫기 버튼만 — 설명 문장은 제목 옆 `InfoHint`(D-249) |
| 2 | **KPI 타일 행 금지** (유일한 예외였던 Health Hero 는 D-239 로 제거) | 페이지 상단 "큰 숫자 + 작은 라벨" 3~7개 행, 설정·목록·콘솔 화면의 KPI, 타일 로컬 구현 | 공용 `StatTile`/`StatTileRow`(`components/common/StatTile.tsx`, D-118, ≤4개, `tabular-nums`, 색은 `tone` 지정 + 값≠0 일 때만), 목록·간트 위 요약은 한 줄 `StatLine`(D-336), 또는 한 줄 표(`WeeklyReportPage`·`k8s-allocation/SummarySection` 방식) — **5개 이상이면 표**. 0 은 중립색, 아이콘은 의미와 일치 |
| 3 | **상태색은 비정상에만** | 정상(healthy/done/synced/ok)에 `status-healthy` 보더·배경·점·pill, 한 상태에 시각 신호 2개 이상(보더+배경+점+pill), 상태 토큰을 카테고리·nav 아이콘·업무 진행 상태·버튼 톤에 전용, `brand-ai` 를 AI 배지 외에 사용 | 정상 = `text-muted-foreground` + 체크 아이콘, 색 없음. 상태당 신호 1개. 목록은 비정상 우선 정렬 |
| 4 | **카드는 섹션 1단, `rounded-lg` 만** | 단일 요소(문단·EmptyState·탭 줄·헤더) 래핑, 카드 안 카드, 카드에 `rounded-xl`(버튼·입력용), **측면 강조선**(카드·행의 `border-l-4`·`border-l-[Npx]`·유색 `border-l-<토큰>` — D-250) (hover-lift·큰 그림자·blur·그라디언트·`transition-all` 금지는 D-277 로 걷었다) | 구분선·여백·정렬로 먼저 해결. 카드가 필요하면 `MacCard`(헤더는 §12.3 슬롯 `icon`·`description`·`titleExtra`·`actions`). 섹션을 `bg-card border rounded-lg` div 로 직접 조합하지 않는다(목록 아이템 타일은 예외) |
| 5 | **페이지 루트는 밀도 클래스 3종 중 하나** | 그 외 `max-w-*`, 콘솔 페이지의 `mx-auto`, 루트 패딩 임의값 | 공용 **`PageShell density="console"｜"hub"｜"doc"`**(`components/common/PageShell.tsx`, D-123)로 본문 컨테이너를 감싼다. **콘솔**(exec·표·매트릭스, ClusterSidebar 가 있는 per-cluster 화면 전부): `py-3 pr-3`, 폭 제한 없음(사이드바 없으면 `sidebar={false}` → `pl-3`), 표 `text-xs`, 빈 상태 `py-10` · **허브/목록**: `px-3 py-5`(왼쪽 끝선은 콘솔과 같은 84px, D-338), `max-w-[1600px]` 좌정렬 · **문서**(단일 칼럼 폼·읽기): `max-w-4xl mx-auto px-8 py-8`, 빈 상태 `py-16`. 문서 관리·문서 열람(`/documents`·`/documents/:kind/:id`)은 콘솔 밀도 `sidebar={false}`(D-367). **예외**(셸 미사용): 전체 높이 캔버스(Home·Ontology·VersionGraph·WorkflowBoard·Island), Login·ChangePassword·K9sPopup·NodeSshPopup. `max-w-[NNNNpx]` 는 `.eslintrc.cjs` `WIDTH_RE` 가 PageShell 밖에서 막는다 |
| 6 | **빈·로딩·에러 상태는 공용만** | 인라인 빈 상태 div/p, 로컬 `EmptyState` 재정의, 이모지·영어 문구, "~가 없습니다" 만 있는 문구, 로딩 문구 변형("로딩", "불러오는 중...") , 에러에 `text-destructive` | `common/EmptyState` 단일 — "클러스터를 선택하세요" 는 프리셋 `SelectClusterEmptyState`, 로딩은 `LoadingState`(둘 다 `components/common/EmptyState.tsx`). 권한 게이트 버튼은 `children` 으로. 문구 = 왜 비었나 + 다음 행동(`ClusterManagePage:866` 참고). 로딩 "불러오는 중…"(`…` 1글자) 또는 `Skeleton`. 에러 `text-status-critical`(`text-destructive` 는 파괴 액션 버튼 전용) |
| 7 | ~~카테고리·종류 구분 색은 `--chart-1..8` 토큰만~~ — **폐지(D-277, 2026-12-20)**: 색은 자유. `--chart-*`·status 토큰은 다크/라이트에서 함께 바뀌는 기본값으로 남는다 | — | — |
| 8 | **uppercase 아이브로우 금지(예외 없음)** | 페이지 본문·h1·버튼·탭·폼 라벨의 `uppercase tracking-wider`, 전부 대문자 제목("CIDR INPUT") | 라벨은 `text-xs text-muted-foreground`(대소문자 그대로). 상태 배지는 `common/StatusBadge` 한국어 1종 |
| 9 | **아이콘은 lucide 만** | 이모지를 상태(🟢🟡🔴)·카테고리·아이콘·장식(🎉💡☸)으로, ⚠/✓/✗ 문자 접두, 모든 아이콘 `text-primary` 틴트 | lucide + 상태 토큰. `text-primary` 틴트는 클릭 가능한 액션에만. 사용자 데이터로 저장된 클러스터 아이콘(`clusterIcons`)의 예외 여부는 D-126 에서 판정 |
| 10 | **타이포 위계 4단** | 페이지 내 `text-2xl` 이상(지표 카드 숫자 포함), `font-bold`, h1 크기 변형, 숫자 `font-mono`, `text-[11px]` 를 표 밖에 | h1 `text-xl font-semibold` · 카드 제목 MacCard 내장 · 본문 `text-sm` · 보조 `text-xs`. 굵기는 보통과 `font-semibold` 만(`font-bold` 금지, D-254·D-339), 지표 숫자도 `text-xl font-semibold` 이하(D-251). 숫자는 `tabular-nums`(`font-mono` 는 식별자·코드·로그만). 크기는 밀도 설정을 따르는 `text-xs`/`text-sm` 만(임의 px 금지). 글꼴은 시스템 스택만 — 웹폰트 CDN 금지(§3, D-131) |
| 11 | **용어는 한국어 우선 표준어** | K8s·k8s(화면 글자 — 2026-12-14 「K8S」로 통일) · Pod(본문) · 체크 · Settings · 할 일 · 신규 등록/업무 등록(동일 동작에 다른 라벨) · `...` · `-`(빈 값) · 토스트 어미 혼용 · 도메인 명사 없는 제목("안내"·"개요"·"정보"·"필터") · 영어 섹션 제목 | K8S · 파드 · 네임스페이스(표 헤더만 NS) · 점검 · 실행 · 저장 · 설정 · 할일 · 추가(생성)/등록(외부 반입) · 새로고침(화면)/재수집(데이터)/동기화(외부) · 삭제. 생략 `…`, 빈 값 `—`, 진행 "~ 중…", 토스트 "~됨"(예: "저장됨"·"항목 추가됨"·"Jira 가져옴", 목적격 조사 생략) |
| 12 | **실행 버튼 = 결과 + 오류 토스트, 로그는 옵션**(CLAUDE.md riverjin839 요청, D-375) | 처음부터 펼쳐진 로그·화면을 차지하는 로그 패널, 사유 없는 「실패했습니다」 토스트, 오류를 화면 안 로그 줄로만 표시 | 결과는 화면(표·`ExecOutputTabs`)에, 실패는 `useToast` 오류 토스트(구체적 사유 + 요청 ID). 부분 실패는 결과 행 상태·사유(§12.9.1) |
| 13 | **화면 안 설명 문장 금지 — 매뉴얼로 분리** | 화면에서 "무엇을 하는 곳/어떻게 쓰는지"를 풀어 쓴 부제·접이식 안내·카드 설명 | 내용은 `frontend/src/manual/content/*.ts` 토픽(`paths`) — 상단바 「사용법」이 현재 라우트로 연다(D-359). 화면에는 라벨·오류·위험 경고(결정에 필요한 한 줄)만 남긴다 |
| 14 | **설명은 hover — 전 화면 기본 컨셉**(§12.12.1, 2026-12-03) | 상시 노출된 설명 문장: 페이지·카드 부제 설명, 라벨 괄호 설명(`대상 노드 (glob, 쉼표로…)`), 입력 아래 help 문장, 표·목록 하단 안내, 옵션 버튼 안 보조 설명 줄, 잠김·권한 사유 문단, 목록 행의 설명 문장 제목 | 화면 = 값·상태·결과·오류만. 설명은 라벨·머리글·제목 자체의 hover — `common/InfoHint`(아이콘 없음, D-266) 또는 값의 `Tooltip`. 마우스오버·키보드 포커스로 열린다. 사용법 전체는 #13 매뉴얼 |
| 15 | **동작은 숨기지 않는다**(D-255, 2026-12-04) | 편집·삭제·외부 링크 같은 동작 버튼을 `opacity-0 group-hover:opacity-100` 만으로 숨기기(키보드로는 영영 안 보인다), 장식용 AI 반짝이(`Sparkles`)·`Bot` 에 `text-primary` | 상시 흐리게(`opacity-40`) + `group-hover`·`group-focus-within`·`focus-visible` 에서 100. §12.12.1 의 hover 는 **설명**에만 쓴다. AI 기능 표시는 동작 명사(「원인 분석」·「재분석」)와 무채색 아이콘(`Search`·`ScrollText`·`Cpu`) |

**판정 기준과 예외 (Phase 2, 2026-10-14)** — 3·4·8·9번을 코드에 적용할 때의 경계선이다.

- **3 정상 무채색**: 정상(healthy·ok·synced·succeeded·done·연결됨)은 `text-muted-foreground` + 회색 `CheckCircle2`, 점은 `bg-muted-foreground/40`.
  녹색(`status-healthy`)이 남는 곳은 세 가지뿐이다. ① **방금 한 행동의 결과**(성공 토스트 아이콘, 실행 직후 성공 배너, 연결 테스트 성공 메시지)
  ② **diff·변경량의 "추가(+)"** ③ **범례가 있는 차트 시리즈**(정상 비율 막대·불릿 차트 구간). 공용 `StatusBadge`·`StatusDot`·`ClusterSidebar` 가 이 기준을 이미 따른다.
  업무 칸반 단계(backlog·todo·진행중·검토)는 상태가 아니라 종류라 `chart-*`, 완료는 무채색(`work-items/WorkItemTableRow.tsx`). 목록은 비정상 우선 정렬.
- **4 라운딩**: 카드는 `rounded-lg` 하나(입력·버튼은 `rounded-xl`, §12.2). 상자 그림자는 `index.css` 가 입힌다(§12.17). 그림자·blur·hover-lift·그라디언트·`transition-all` 제한은 D-277(2026-12-20)로 걷었다.
- **8 아이브로우**: `uppercase tracking-wide*` 는 쓰지 않는다(MacCard·Card 헤더 내장도 Phase 3 에서 제거 — 제목 슬롯에 데이터가 들어온다). 표 머리글은 `SHEET_TH`(`text-sm` 굵게, D-309·D-311), 대소문자는 그대로.
- **9 이모지 예외**: 사용자가 고르고 DB 에 저장하는 값은 데이터다 — `lib/clusterIcons.ts` 피커, `hooks/useOperationLevels.ts` 운영레벨 아이콘, 문서 템플릿·사용자 콘텐츠.
  UI 크롬·상태·카테고리 표시에 쓰인 이모지와 ⚠/✓/✗ 문자 접두는 lucide 아이콘 + 상태 토큰.
- **동적 폭 막대**: 값에 따라 폭이 바뀌는 막대는 인라인 `style` 대신 SVG `<rect width>`(viewBox 고정 + `preserveAspectRatio="none"`, `fill-*` 토큰)로 그린다 — 레퍼런스 `components/service-config/NumericBars.tsx`.
- **10·14 설명 문장은 툴팁**: "이 항목은 무엇이다·이렇게 동작한다" 같은 상시 설명 문장은 본문에 깔지 않고 `common/InfoHint`(아이콘 없이 라벨 자체의 hover·키보드 포커스 툴팁, D-266)로 둔다. 상세 배치 규칙은 §12.12.1.
  본문에는 데이터(값·건수·상태·시각)와 결과·오류 문구만. 탭 설명은 `SegTabs` 옵션 3번째 요소(툴팁). 확인 대화상자 설명은 결정에 필요한 문장이라 본문 유지.
  레퍼런스: 서비스 구성(`pages/ServiceConfigPage.tsx`).

**자가 점검(PR 전)** — 변경한 화면에서 ① h1 이 하나이고 PageHeader 인가 ② KPI 행이 있는가 ③ 정상에 색이 있는가
④ (D-277 로 폐지) ⑤ 카드가 `rounded-lg` 인가 ⑥ 카드가 한 요소만 감싸는가 ⑦ 루트가 3종 중 하나인가
⑧ 빈 상태가 `EmptyState` 인가 ⑨ 본문에 uppercase 가 있는가 ⑩ 이모지·⚠✓✗ 가 있는가 ⑪ K8s·Pod·체크·Settings 가 보이는가
⑫ 실행 버튼에 로그 패널이 뜨는가 ⑬ 마우스를 올리지 않아도 읽히는 설명 문장이 남아 있는가(§12.12.1) ⑭ 모달 머리에 아이콘 타일·카드나 행에 측면 강조선·`font-bold` 가 있는가 ⑮ hover 로만 나타나는 버튼이 키보드 포커스에도 보이는가. 정량 재집계 명령은 보고서 §정량 지표와 `.claude/skills/ux-ui-designer/SKILL.md` 절차 A-1. ①·④·⑩·⑭·⑮ 의 대부분은 `.eslintrc.cjs` 가 막는다(`SLOP_RE` — 2026-12 재감사 `docs/03-analysis/ai-look-audit-2026-12.html`).


### 12.12.1 설명은 hover — 전 화면 기본 컨셉 (2026-12-03)

**화면에 상시 보이는 글자는 "지금 무엇인가"(값·건수·상태·시각·결과·오류)뿐이다. "이것이 무엇이고 어떻게 동작하는가"는 전부 hover 뒤에 둔다.**
운영 화면은 반복해서 보는 화면이라, 처음 한 번 읽을 설명이 매번 자리를 차지하면 데이터 밀도가 떨어진다. §12.12 #13(매뉴얼 분리)·#14 의 배치 규칙이다.

**단순하게 — 핵심 단어와 버튼만(2026-12-09, 사용자 결정).** 휴대폰 앱처럼 화면만 보고 이해되게 한다.
- 라벨·제목·탭·버튼은 **명사 1~2단어 또는 동사 1개**(「노드」「실행」「단계 전환」). 문장형 라벨·버튼 금지.
- **용어 설명**(K8S·운영 용어, 약어, 판정 기준, 단계 의미)은 전부 hover — 용어 자체의 `InfoHint`·`Tooltip`. 화면에 풀어 쓰지 않는다.
- 한 영역에 보이는 요소는 "지금 상태 + 다음 행동"까지만. 보조 정보(담당·시작일·출처)는 행 hover 나 상세로 내린다.
- 같은 뜻의 표시를 두 번 하지 않는다(아이콘 + 같은 뜻의 글자, 배지 + 같은 숫자의 문장).
레퍼런스: 서비스 구성(`pages/ServiceConfigPage.tsx`), 노드 인스펙터 설계 목업(실행·결과 / 검사 관리).

**무엇을 어디로**

| 화면에 있던 것 | 처리 | 구현 |
|---|---|---|
| 페이지 설명 부제 | h1 hover | `PageHeader` `hint="…"` (`description` 은 늘 보이는 데이터 1줄 전용) |
| 카드 설명 | 카드 제목 hover | `MacCard` `titleExtra` 에 `InfoHint` (`description` 은 데이터 전용) |
| 라벨 괄호 설명 `대상 노드 (glob, 쉼표로 여러 개)` | 라벨은 명사만, 괄호 내용은 라벨 hover | `<label>대상 노드 <InfoHint text="…" /></label>` |
| 입력 아래 help 문장, 형식 예시 | 라벨 hover | 위와 같음. `placeholder` 에 설명을 넣지 않는다(입력하면 사라짐) |
| 옵션·모드·탭 버튼 안 보조 설명 줄 | 버튼 자체 툴팁 | `SegTabs` 옵션 3번째 요소, 그 외 버튼은 `Tooltip` 으로 감싼다 — 버튼 안에 `InfoHint` 를 넣지 않는다 |
| 목록·표 행의 설명 문장 제목 | 식별자·값만 보이고 문장은 그 값에 hover | 값을 `Tooltip` 트리거로(키보드 포커스 가능), `aria-label="<값> — <문장>"`. 예: 검사 ID `time.offset` → "노드 시계 편차가 허용 범위 안에 있다" |
| 표 머리글 읽는 법(셀 의미·색 기준) | 머리글 hover | `th` 안 `InfoHint` |
| 목록·표 하단 안내 문단 | 링크·건수만 남기고 설명은 그 글자 hover | "그 외 16개 — 모두 보기. sysctl 은…" → `기본 검사 16개 더 보기`(hover 에 설명) |
| 잠김·고정·권한 사유 문단 | 짧은 태그 + 태그 hover 에 사유 | 태그 1~4글자(「고정」「관리자 전용」), 버튼 비활성 사유는 §12.9 `withHint` |
| 실행 버튼 아래 안내 | 버튼 hover | 버튼을 `Tooltip` 으로 감싼다 |
| 단계·상태 설명 문장("판정은 수집이 끝난 뒤 표시됩니다") | 상태 명사로 축약 | "판정 대기" · "아직 실행 안 함" · "10/12 노드 완료" |

**hover 로 숨기지 않는 것** — 놓치면 잘못 결정하는 글자는 항상 보인다.

- 데이터·상태·진행률·실행 결과, 빈 상태(`EmptyState` 의 "왜 비었나 + 다음 행동", §12.12 #6)
- **오류·검증 실패**(저장을 막는 이유 포함 — 단 한 줄로 축약: "쓰기 명령 포함 — `systemctl restart` · 저장 불가"), 위험 경고, `danger` 확인 대화상자 본문

**`InfoHint` 규격(D-266)** — `common/InfoHint` 를 쓴다(로컬 재구현 금지).

- 아이콘을 그리지 않는다. 놓인 자리의 라벨·머리글·제목(감싼 요소가 글자를 가지면 그 요소, 아니면 바로 앞 형제)에 툴팁을 붙인다 — 그래서 **라벨 안이나 바로 뒤에** 둔다.
- 열리는 조건: 마우스오버 **또는** 키보드 포커스(Tab). 클릭 동작 없음.
- 문장 1~2개. 그 이상이면 매뉴얼(§12.12 #13)로 보낸다.
- 스크린리더는 대상의 `aria-describedby` 로 읽는다.
- 행마다 같은 설명이 반복되면 표 머리글 하나로 모은다.

**자가 점검** — 화면을 마우스 없이 훑었을 때 "~합니다/~됩니다"로 끝나는 문장이 보이면(오류·경고·확인 대화상자·빈 상태 제외) 위반이다.

---

### 12.12.2 탭 허브 — 탭이 곧 제목, 하위 메뉴는 마우스오버, 문제는 배지 (2026-12-04, `/k8s/:id/:view`)

여러 화면을 탭으로 묶는 허브(레퍼런스 `components/k8s-hub/HubTabs.tsx`)는 **글 설명 없이 모양만으로** 어디에 있고 어디에 손볼 것이 있는지 알게 한다.

- **한 줄 내비게이션** — 탭 아래 밑줄이 현재 위치, hover 는 `bg-secondary`. 2행 세그먼트를 두지 않는다.
- **하위 메뉴는 마우스오버로 바로 연다**(▾ 표시, 닫힘 지연 ~140ms·탭과 메뉴 사이 빈틈 메움). 터치는 첫 탭이 메뉴를 열고, 키보드는 ↓ 로 열고 Esc 로 닫는다.
  상위 탭을 누르면 그 카테고리에서 마지막으로 연 화면. 화면 하나뿐인 카테고리는 ▾ 없이 바로 이동.
- **탭이 제목** — 탭 아래에 화면 제목·부제를 다시 쓰지 않는다. 허브 안 `PageHeader` 는 제목을 sr-only 로만 남기고 `actions`·`manual` 을
  탭 행 오른쪽 자리(`K8sHubEmbed.toolbarSlot`)로 포털한다(페이지 코드는 그대로).
- **문제는 배지** — 탭·하위 메뉴 항목 옆 숫자 배지(실패+경고, 색은 더 나쁜 쪽, 0 이면 없음 — 정상은 중립). 숫자의 내역은 배지 hover(`title`).
- **클러스터 전체 문제는 헤더 배지** — 본문 가운데 경고 띠 대신 제목 옆 `⚠ N`, hover·클릭으로 문제와 바로 가는 버튼. 본문은 그 화면의 데이터에 집중한다.
- **행 동작은 행 끝 `⋯`** — 그 행 대상으로 바로 갈 다음 작업(화면 이동·대화상자). 표가 가로 스크롤 컨테이너 안이면 메뉴는 화면 고정 위치로 그려 잘리지 않게 한다.

### 12.12.3 영역 패턴 먼저 — 새 화면은 옆 화면을 따른다 (2026-12-09)

공용 규칙(§12.12)만 지키면 화면 하나는 깔끔해도 **같은 영역 화면끼리 어긋난다**(라이프사이클 보드 목업이 DevOps Manager 목록 규칙을 놓친 사례).
새 화면·탭·카드를 만들기 전에 **같은 영역의 기존 화면 2~3개를 먼저 읽고**, 그 영역의 공용 컴포넌트·스타일 상수를 가져다 쓴다(같은 클래스를 새로 적지 않는다).
목업 단계에서 옆 화면과 나란히 스크린샷을 찍어 다르게 보이는 곳을 확인하고, 일부러 다르게 가야 하면 먼저 사용자와 정한다.

| 영역 | 따라야 할 패턴 | 원천 |
|---|---|---|
| DevOps Manager(`/`, `/manager/*`) | 목록은 **문제 먼저** 정렬 · 정상은 「정상 N개」로 접기(`OkFold`) · 행 = 이름(링크 색) → 값 → 숫자 배지(`CountBadge`), 상태 열·상태 원 없이 이상만 색 글자(`LEVEL_TEXT`·`LevelSr`, D-266) · 버튼 `BTN`/`BTN_PRIMARY` · 빈 칸 `EmptyState compact` | `components/manager/{shared.ts,badges.tsx,ManagerLines.tsx}` |
| 공통(모든 영역) | 여러 대상 = 시트(§12.12.4), 대상 × 항목 비교 = 매트릭스 시트 | `components/manager/ManagerClusterSheet.tsx`(클러스터 × 영역 시트), `components/manager/lifecycle/LifecycleTab.tsx`(시트), `pages/ManagerDevopsPage.tsx` |
| 클러스터 화면(`/manager/clusters/:id/:view`) | 실행형은 §12.6.1 실행 → 결과 패턴, 탭 허브 규칙 §12.12.2 | `components/k8s-inspector/NodeInspectorView.tsx`, `pages/EtcdCtlPage.tsx` |

새 영역 패턴이 굳어지면 이 표에 한 줄 추가한다.

> **→ D-266 로 대체(2026-12-19, 1차 적용 — `LevelIcon` 제거, `LEVEL_TEXT`·`LevelSr`(`components/manager`) 사용, 글자 없는 `CIRCLE_ICON`·`StatusDot`·`StatusIcon` 은 2차)**: 표·목록·판정 줄에 상태 원·상태 열을 두지 않는다 — 이상만 색 글자(`--status-critical-text`·`--status-warning-text`), 정상은 기본·muted 글자. 글자 없는 아이콘 전용 레일(클러스터 레일 등)의 상태 원만 남는다. 제어 라벨·항목 이름은 `text-xs font-semibold text-foreground`, 표 머리글은 `SHEET_TH`(§12.12.4).

**상태 아이콘은 원 하나, 색으로만 구분한다(2026-12-15, 사용자 결정).** 모든 영역의 상태 표시는 같은 채운 원
(`common/StatusBadge` 의 `StatusCircle` — `StatusIcon`·`StatusBadge`·`ClusterCheckIcon`·Manager `LevelIcon` 이 모두 이것을 쓴다)이고,
체크·삼각형·X 같은 모양으로 상태를 나누지 않는다. 정상 = 중립(Manager 클래식 테마만 녹색), 경고·위험·미연결·정보 = 상태색, 없음·알 수 없음 = 옅은 회색.
색을 못 읽는 사용자를 위해 상태 이름은 툴팁·`aria-label` 로 함께 준다. 실행 중만 예외로 스피너다.
화면 코드에서 lucide 아이콘을 상태별로 고를 때도 `CIRCLE_ICON.{healthy,warning,critical,pending,info,neutral}` 을 쓴다(같은 원 컴포넌트를 lucide 자리에 그대로 끼운다).
오류 문구·경고 배너·확인창·토스트·버튼·위험도(risk)·겹침 같은 안내 표식은 상태 표시가 아니라서 기존 아이콘을 그대로 쓴다.

### 12.12.4 시트 우선 — 카드 대신 엑셀 시트형 표 (2026-12-09, 사용자 결정)

여러 대상을 보여 주는 화면은 **행 = 대상, 열 = 속성인 시트(표)** 로 그린다. 대상마다 카드 1장(카드 그리드·카드 목록·칸반 열에 카드 쌓기)은 쓰지 않는다.
`MacCard` 는 화면 영역을 나누는 틀(한 영역 1장, 안은 시트)과 상세 화면의 키=값 블록에만 쓴다. 진행률은 막대 대신 `n/m` 열, 비교는 매트릭스 시트(정상 칸 비움).
예외는 K8S 운영 첫 화면의 클러스터 그래프 하나다(D-381, `components/manager/ClusterChart.tsx`).
**공용 시트 상수(D-267)** — 표 머리글·칸 클래스는 `components/ui/sheet.ts` 하나가 원천이다. 파일마다 `const TH/TD` 를 새로 적지 않는다
(`scripts/ui/check_sheets.py` 가 CI 에서 막는다. 예외는 스크립트 `ALLOWED` 에 사유와 함께).
머리글 칸은 `className={SHEET_TH}`, 열마다 다른 것(폭·정렬·`relative`·가로 여백)만 `cn(SHEET_TH, 'w-24 text-right')` 로 덧붙인다 —
`<th className="…">` 를 직접 조립하거나 `thead`·`tr` 에 바탕색·글자색을 주지 않는다(D-300, 같은 스크립트가 인라인 `<th>` 도 검사).
가로 여백은 아래 칸과 글자 시작이 맞도록 칸 쪽 값(`px-2`·`px-4`)을 그대로 덧붙인다. `sticky` 머리글은 `thead` 에 `sticky top-0 bg-card`(반투명 머리글 아래 행이 비치지 않게).

| 상수 | 클래스 | 쓰임 |
|---|---|---|
| `SHEET_TH` | `sheet-cell whitespace-nowrap px-3 py-1.5` + `SHEET_HEAD` | 모든 표 머리글 |
| `SHEET_HEAD` | `sheet-head border-b border-border bg-sheet-head text-sm font-semibold text-foreground` | 머리글 면·글자. 정렬은 기본 왼쪽이고 값이 오른쪽·가운데인 열은 머리글에도 같은 `text-right`·`text-center` 를 준다(D-331) — 격자(div) 목록의 머리글 줄 |
| `SHEET_TD` | `sheet-cell px-3 py-1.5 align-middle text-sm` | 엑셀형 — 한 줄 고정 칸 |
| `SHEET_TD_TOP` | `sheet-cell px-3 py-1.5 align-top text-sm` | 게시판형 — 여러 줄(제목+요약·태그) 칸 |

공통: `PageShell` > `PageHeader` > 영역 `MacCard` 1장(검색·필터·「새 글」 버튼은 `actions` 슬롯) > `table.w-full`.

**행 간격(D-295, 2026-12-21)** — 시트 칸(`sheet-cell`)이 든 표는 행 사이 3px 공백(`border-spacing: 0 3px`) · 행 바탕 `--sheet-row`(라이트 흰색·다크 `secondary/60`) · hover `--sheet-row-hover`(라이트 연한 바이올렛·다크 `secondary`) · 행 구분선 없음. 라이트는 공백이 바탕 회색(`--sheet-gap`)으로 보인다(D-309).
`index.css` 「시트 행 간격」이 칸 표식으로 표를 찾아 한 번에 입히므로 표마다 `border-separate`·행 hover 클래스를 적지 않는다. 선택 행처럼 화면이 `tr` 에 준 배경은 그대로 이긴다.

- **엑셀형**(대상 목록 — 클러스터·노드·서비스): 첫 열 식별자(`text-primary` 링크) → 값 열. 상태 열·상태 원은 두지 않고 이상 값만 `LEVEL_TEXT` 색 글자(D-266).
  머리글 `sticky top-0`, 열 설명은 머리글 자체 hover(`InfoHint`, 아이콘 없음 — D-266). 숫자 열 `tabular-nums text-right`, 진행은 `n/m` 열. 문제 먼저 정렬(`LEVEL_RANK`), 정상은 「정상 N개」(`OkFold`)로 접는다.
- **게시판형**(글 목록 — 공지·이력·변경 기록): 번호·제목·작성자·일시 열, 제목은 `text-primary` 링크 + 아래 한 줄 요약(`text-muted-foreground`), 상태 칩은 진행 중·예정에만 색.
  일시는 `tabular-nums`, 페이지 이동은 표 아래 `BTN`(h-8). 본문 미리보기·카드형 글 목록은 쓰지 않는다.

목업(편집 캔버스): `https://claude.ai/artifact/MobZTvnYTwW3rNot1LJ29G`. 절차·자가 점검은 스킬 `.claude/skills/pep-ui-design/`.

### 12.13 뒤로가기와 화면 상태 — 모달 기록 · URL 쿼리 (D-029)

> **모달은 공용 어댑터로만(R-2).** 새 모달은 `components/ui/dialog` 를 우선 쓰고, 자체 마크업이 필요하면 `useModalA11y(open, onClose)` 의 ref 를 `role="dialog" aria-modal="true"` 컨테이너에 연결한다. 팝오버(`aria-modal` 없음)는 대상이 아니다. CI 의 `scripts/ui/check_dialogs.py` 가 어댑터 없는 `aria-modal` 을 막는다.

브라우저·폰의 뒤로가기는 "직전 화면 상태"로 돌아가야 한다. 모달을 열었으면 뒤로가기는 그 모달만 닫는다.
목록 화면의 탭·필터·검색어는 새로고침·링크 공유·상세에서 돌아왔을 때 그대로 남는다.

- **모달 — `useModalA11y` 의 `historyClose` 는 기본 켜짐.**
  - 동작: 열 때 `#modal-<id>` 기록을 push 하고, 뒤로가기로 그 기록이 사라지면 `onClose` 를 부른다.
  - X·Escape·저장으로 닫으면 남은 기록을 회수한다.
  - 기록 관리는 `components/common/modalHistory.ts` 가 맡는다. 화면 코드가 history 를 직접 만지지 않는다.
    - 판정은 router 의 `history.state.idx` 로 한다.
    - push·회수를 큐로 직렬화한다. 그래서 중첩 모달(모달 안 `ConfirmDialog`), 모달 → 모달 전환, 열린 채 URL 쿼리를 바꾸는 경우에도 기록이 꼬이지 않는다.
  - 실행 중이라 닫기를 무시하는 모달(`onClose` 에서 return)은 기록을 다시 push 한다. 그래서 다음 뒤로가기가 화면을 떠나지 않는다.
  - 닫자마자 다른 화면으로 이동해 남은 모달 기록은 뒤로·앞으로 이동할 때 자동으로 건너뛴다.
  - **`historyClose: false` 로 끄는 경우**: 팝오버·메뉴(`useModalA11y` 를 트랩용으로만 쓰는 것)와, 고르면 닫고 곧바로 `navigate()` 하는 UI(커맨드 팔레트).
    - 현재 해당: `CommandPalette`, `ClusterManagePage` 도구 메뉴, `NodeSpecPage` 팝오버.
  - shadcn `ui/dialog` 의 `Dialog` 도 래퍼라서, `open` 을 넘기는 controlled 다이얼로그는 뒤로가기로 자동으로 닫힌다(`useModalHistory` → `actionsRef.close()` → `onOpenChange(false, …)`). 호출부의 `onOpenChange` 가드(`!busy` 등)가 Escape·X 와 똑같이 적용되고, 닫기를 거부하면 기록을 다시 push 한다. 호출부는 아무것도 추가하지 않는다(uncontrolled 는 대상 아님).
  - **Escape 는 맨 위 모달만 닫는다.** 열린 순서는 `components/common/modalStack.ts` 가 쌓는다. `useModalA11y` 는 맨 위일 때만 Escape·Tab 을 처리하고, `ui/dialog` 래퍼도 열린 동안 층을 차지해 맨 위가 아니면 Base UI 의 Escape 닫기를 취소한다. 그래서 모달 안 `ConfirmDialog` 에서 Escape 1회 = 확인 창만, 2회 = 부모. 닫기를 거부하는(busy) 맨 위 모달도 Escape 를 부모로 흘리지 않는다. 자체 keydown 리스너로 Escape 를 처리하는 새 모달은 만들지 않는다(층에 안 잡혀 순서가 깨진다).
  - 포커스 트랩이 따로 있거나 자체 Escape 를 가진 포털 팝오버(예: `ClusterIconPicker`)는 `useModalA11y` 대신 `useModalHistory(open, onClose)` 만 쓴다(조건부 마운트면 `useModalHistory(true, onClose)`).
  - 기록 회수는 현재 hash 가 `#modal-` 일 때만 한다. 모달이 열린 채 다른 코드가 replace 로 그 기록을 실제 화면 상태로 바꾸면(예: Island 패널 추가의 `?panel=`) 지우지 않고 보존한다 — 모달을 닫으며 URL 을 바꾸려면 replace 로 바꾼다.
- **목록 상태 — `hooks/useUrlParams.ts`.**
  - 사용: `const [p, set] = useUrlParams({ tab: 'all', q: '' })` → `set({ q: 'x' })`.
  - 값 하나만 쓸 때는 `useUrlParam(key, default)`, 허용 값으로 좁힐 때는 `pickParam(value, allowed, fallback)` 를 쓴다.
  - 규칙
    - 기본값과 같은 값은 쿼리에서 지운다.
    - `replace` 로 갱신해 필터 조작이 히스토리에 쌓이지 않게 한다. 뒤로가기는 화면 단위로 움직인다.
    - 다른 쿼리와 hash 는 보존한다.
  - **`setSearchParams` 를 새로 쓰지 않는다.** react-router 의 `setSearchParams` 는 hash 를 지워 열린 모달 기록을 깨고, `{ tab }` 처럼 넘기면 다른 쿼리까지 지운다.
  - 대상: 탭·필터·검색어·정렬·보기 모드. 펼침·선택 행·입력 중인 폼 같은 일시 상태는 넣지 않는다.
  - 임베드: 다른 화면 안에 임베드되는 화면(허브 탭 등)은 `useUrlParams(defaults, { local: embedded })` 로 부모 쿼리와 섞이지 않게 한다.
  - 클러스터 선택은 §12.5 `useClusterRouteParam`(경로)이 우선이다.

### 12.14 화면 문자열 다국어 — `react-i18next` (R-6)

셸(사이드바·상단바·flyout)·홈·로그인과 셸 주변 공용 UI(앱 추가 다이얼로그·커맨드 팔레트·`ConfirmDialog` 기본 버튼·`LoadingState`/`ErrorState`/`SelectClusterEmptyState` 기본 문구·테마 갤러리)는 한국어/영어를 고를 수 있다. 셸 밖 화면 본문은 아직 한국어 고정이며 단계적으로 옮긴다. 메뉴 이름은 사이드바·팔레트·아일랜드 피커·탭 제목이 모두 `useNavCatalog().getLabel` → `useNavLabel` 한 경로를 쓴다.

1. **리소스는 TS 파일 두 개.** `src/i18n/resources/ko.ts` 가 원천이고 `en.ts` 는 키가 정확히 같아야 한다(어긋나면 tsc 실패). JSON 리소스는 쓰지 않는다.
2. **키 구조.** 최상위는 영역 접두사(`nav.*`·`shell.*`·`home.*`·`login.*`·공용 UI `common.*`·앱 카탈로그 `apps.*`·커맨드 팔레트 `palette.*`·테마 갤러리 `theme.*`, 새 화면은 자기 접두사). 그 아래는 화면 요소 단위 camelCase(`shell.help.releaseNotes`). 문장 그대로를 키로 쓰지 않는다.
3. **보간만 쓴다.** 변수는 `{{name}}`. 조각을 이어 붙여 문장을 만들지 않는다(어순이 언어마다 다르다).
4. **사용법.** `const { t } = useTranslation()` 후 `t('key')`(컴파일 타임 검사). 동적 키는 union 타입 위의 템플릿 리터럴(`` t(`shell.theme.${theme}`) ``).
5. **문자열 추가 순서.** `ko.ts` 에 키 → `en.ts` 에 같은 키(빠지면 tsc 가 잡는다) → 컴포넌트에서 `t()`.
6. **메뉴 라벨은 `useNavLabel()`.** NAV_MAP 새 항목은 `labelKey` 와 `defaultLabel` 을 함께 둔다. 관리자가 바꾼 커스텀 메뉴 이름은 번역하지 않는다.
7. **고유명사는 그대로.** 영어에서도 K8s·LAKE·Cilium·BPF·etcdctl·k9s·mc·CIDR·WBS·Jira·VOC 는 원어. 언어 메뉴의 "한국어"/"English" 는 번역하지 않는다.
8. **언어 변경은 `useLocale().changeLocale`.** 즉시 적용 + 서버(`home_prefs.locale`) 저장. `i18n.changeLanguage` 를 직접 부르지 않는다. 원천 순서는 서버 → localStorage `pep.locale`(캐시) → `ko`, `<html lang>` 이 따라간다.

### 12.15 메인 레일 활성 표시 — 네비게이션 스타일 (D-241)

메인 레일(`components/layout/Sidebar.tsx`)의 현재 페이지 표시 스타일. 사용자 메뉴의 선택 항목은 2026-12-09 에
뺐다(사용자 메뉴 정리) — 값은 `stores/navStyleStore.ts`(`k8s:nav-style` 개인 키 — 기기 간 동기화 대상)에 남은 것을 따르고
**기본은 `spotlight`** 다. 적용 범위는 메인 레일뿐이다(`ClusterSidebar` 레일은 §12.5 그대로).

| 스타일 | 활성 표시 | 이동 |
|---|---|---|
| `classic` | 버튼 배경 `primary/15` + 왼쪽 막대(예전 방식) | 없음 |
| `spotlight`(기본) | 레일 왼쪽 빛 막대 3px + 오른쪽으로 퍼지는 빛 원뿔, 아이콘은 `foreground` + 은은한 빛 | 380ms 감속 |
| `notch` | 레일 오른쪽 테두리가 빛나는 선이 되고 활성 아이콘 자리에서 안쪽으로 굽어 감싼다, 아이콘 아래 점 | 460ms, 끝에서 살짝 튕김 |

- **표시자는 레일에 1개다.** 버튼마다 그리지 않고 `RailIndicator`(`<aside>` 첫 자식)를 `<aside>` 의 CSS 변수
  `--nav-ind-y`(아이콘 중심 px)로 옮긴다. 상태는 data 속성(`data-nav-ind="on|off"` · `data-nav-following` ·
  `data-nav-ready`)이고, 마우스 이동마다 React 를 다시 그리지 않도록 `useRailIndicator` 가 DOM 에 직접 쓴다.
  모양·transition 은 `index.css` "메인 레일 활성 표시" 블록.
- **마우스 따라가기는 연속 고정**(옵션 없음): 레일 메뉴 영역에서 `[data-rail-item]` 첫 아이콘 ~ 마지막 아이콘
  중심 사이로 포인터 높이를 따라가고(110ms), 160ms 멈추면 가장 가까운 아이콘에 붙는다. 레일을 벗어나면 현재
  페이지 위치로 돌아간다. **페이지 이동은 클릭으로만** 하고, 현재 페이지는 아이콘 색(`aria-current="page"`)으로
  계속 구분된다. 키보드 포커스도 같은 방식으로 미리 보여준다. 터치 포인터는 따라가지 않는다.
- **범위에 들어가는 아이콘**: 설치 leaf 앱(`railItem`)만. 뒤로가기·앱 추가(`+`)·로고·하단 아이콘은 제외다.
  현재 페이지가 레일에 없거나 메뉴 스크롤 밖이면 표시자를 숨긴다(notch 는 직선 테두리만 남는다).
- **색은 `--primary` 하나**(알파만 조절 — 레일이 기본 바탕색이라 `--sidebar-primary` 가 아니다) — 강조색(`data-accent`)이 덮는 토큰이라 테마·강조색을 따른다.
  raw 색 금지.
- **고대비**(`html.high-contrast`): 빛·원뿔을 끄고 굵은 막대(4px)·실선(2.5px)만, spotlight 활성 아이콘엔 배경.
  **모션 줄이기**: 전역 규칙으로 transition 이 꺼지고, 따라가기는 아이콘 단위 즉시 이동으로 바뀐다.

### 12.16 누르기 쉬운 배치 — 피츠의 법칙 (D-276, 전 화면 공통)

누르는 데 걸리는 시간은 대상까지의 거리가 멀수록, 대상이 작을수록 길어진다(피츠의 법칙). 모든 화면의 버튼·링크·행·메뉴 항목은
아래 다섯 가지를 따른다. 새 화면·목업은 지금부터, 기존 화면은 그 화면을 고칠 때 맞춘다(D-276 「결정 · 전환 전」).

| # | 규칙 | 기준 | 금지 |
|---|---|---|---|
| 1 | **최소 클릭 영역** | 누를 수 있는 모든 대상은 **24×24px 이상**(WCAG 2.2 SC 2.5.8). 버튼·아이콘 버튼·입력의 기본 높이는 **32px**(`ui/button` `default`·`icon`, Manager `BTN`, D-257). 시트 행 안 아이콘 버튼은 **28px**(`h-7 w-7`)까지 줄일 수 있다. 아이콘이 작으면 그림만 줄이고 누르는 영역은 패딩으로 유지한다 | 아이콘 크기(16px)만큼만 눌리는 버튼, 글자 폭만큼만 눌리는 링크형 버튼, 24px 미만 대상 두 개를 붙여 두기 |
| 2 | **자주 누르는 대상은 크게** | 화면의 주 동작은 하나만 `BTN_PRIMARY`/`ui/button` 기본으로 두고 보조 동작보다 작게 만들지 않는다. 시트에서 행이 곧 대상이면 **행 전체**가 열기 대상이다(식별자 글자만 눌리게 하지 않는다 — 행 끝 동작 버튼은 클릭 전파를 막는다). 체크박스·라디오·스위치는 `<label>` 로 감싸 라벨 글자까지 누를 수 있게 한다 | 자주 쓰는 동작을 ⋯ 메뉴 안에만 두기, 라벨이 클릭되지 않는 체크박스 |
| 3 | **가깝게** | 동작 버튼은 대상 옆에 둔다 — 시트 전체 동작은 시트 머리 행 오른쪽, 행 동작은 그 행 끝, 입력 확인은 입력 바로 옆·아래. 대화상자의 확인·취소는 오른쪽 아래에 붙여 둔다. 메뉴·flyout 은 트리거 바로 옆에서 열린다(`ui/popover`·`NavFlyout` 기본) | 화면 반대쪽 끝에 있는 저장 버튼, 대상과 떨어진 툴바에서만 실행하기 |
| 4 | **화면 가장자리·모서리 쓰기** | 가장자리에 붙은 대상은 가장자리까지 눌리게 한다 — 메인 레일 항목은 레일 폭 전체(§12.15), 상단바 오른쪽 끝(계정)·왼쪽 끝(레일 로고)은 모서리까지 눌리는 영역으로 둔다. 자주 쓰는 전역 동작(홈·검색·어시스턴트·알림·계정)은 가장자리·모서리 자리에 고정한다 | 가장자리 쪽에 누를 수 없는 여백(죽은 영역) 두기, 전역 동작을 화면 가운데 떠 있는 요소에 두기 |
| 5 | **관련 버튼은 붙이고, 위험한 버튼은 떼기** | 같은 묶음의 버튼은 간격 4~8px(`gap-1`~`gap-2`)로 붙이고 다른 묶음과는 구분선이나 더 넓은 간격으로 나눈다. 삭제·초기화 같은 파괴 동작은 자주 누르는 버튼 바로 옆에 두지 않는다(메뉴 맨 아래·구분선 뒤) | 저장과 삭제를 맞붙이기, 같은 묶음 버튼을 화면 이곳저곳에 흩어 두기 |

- **세는 법**: 누를 수 있는 영역은 요소의 `getBoundingClientRect()` 크기다(테두리 포함, 바깥 여백 제외). 목업·스크린샷 비교(pep-ui-design 절차 4)에서 함께 본다.
- **움직임과의 관계**: 누를 대상이 hover 때만 나타나면 거리를 가늠할 수 없다 — hover 전용 버튼 금지(§12.12)와 같은 이유다.

### 12.17 박스 입체감 — 약간 둥글고 살짝 뜬 상자 (D-312, 전 화면 공통)

**모든 상자(글 상자·시트·버튼·입력)는 모서리가 약간 둥글고 그림자 1~2단계로 살짝 떠 보인다.** 새 화면의 기본 모양이다.

| 단계 | 토큰 / 클래스 | 대상 | 모서리 |
|---|---|---|---|
| 1 | `--control-shadow` / `shadow-control` | 버튼(테두리형·주요·위험·보조)·입력·선택 | `rounded-xl` 6px |
| 2 | `--card-shadow` / `shadow-card` | `MacCard`·테두리 있는 글 상자·시트 | `rounded-lg` 8px |

- **자동이다** — `index.css` 「박스 입체감」이 `border` + `rounded-lg`·`rounded-xl`·`bg-card` 요소, 시트를 감싼 스크롤 상자, 버튼·입력에 입힌다. 화면은 공용 부품과 모서리 클래스만 쓰면 된다.
- **시트**는 `overflow-x-auto`(또는 `overflow-auto`)로 감싼다 — 감싼 상자가 둥글어지고 그림자를 받는다. `MacCard bodyPadding="p-0"` 안에서는 카드가 상자라 시트에 따로 입히지 않는다.
- **받지 않는 것**: 고스트·링크 버튼, 비활성 버튼, 칩(`rounded`), 점선 빈 자리(`border-dashed`), 표 칸. 꼭 빼야 하면 `shadow-none`.
- 어두운 테마는 그림자가 바탕에 묻혀 윗변에 옅은 빛 한 줄을 더한다. 모서리 설정 「각진」은 모서리만 바꾸고 그림자는 남긴다.

### 12.18 공통 디자인 규칙 — 글꼴·글자색·버튼·모달·상세 섹션 (D-322, 전 화면 공통)

화면을 새로 만들거나 고칠 때 이 표를 따른다. 값은 `index.css` 의 테마 토큰과 「공통 디자인 규칙」 블록 한 곳에만 있고, 화면은 공용 부품·클래스만 쓴다.

| 자리 | 라이트 값 | 쓰는 것 |
|---|---|---|
| 전역 글꼴 | Pretendard | 자동 |
| 문서 편집기·열람 글꼴 | Helvetica, Arial, Tahoma, Verdana · 13px · 줄높이 1.84 | `--ck-font-face` — `.ProseMirror`·`.rich-content` 자동. 한글은 이 서체들에 글리프가 없어 Pretendard 로 그려진다 |
| 기본 글자 | `rgb(0 0 0)` | `text-foreground` |
| 보조 글자 | `--text-subtle` 검정 65% | `text-muted-foreground`(흰 바탕에서 같은 색인 `#595959`) · 상세 섹션 라벨은 토큰 그대로 |
| 모달 본문 | `--text-modal` `#0009`(검정 60%) | `ui/dialog`·`aria-modal="true"` 자동. 제목·입력·버튼 글자는 기본색 |
| 비활성·자리표시자 | `#757575` + 투명도 .5 | 자동. 채운 버튼은 흰 글자를 두고 투명도만 준다 |
| 편집기 도구 막대 / 본문 | `#333` / `#000` | `.editor-toolbar` / 자동 |
| 링크 | 라이트 `#1668B8` · 다크 밝은 파랑 · navy-magenta `#64B5F7` (D-376) | `text-primary` |
| 액션·hover | 라이트 `#C4127F` · 다크 `#5c51d6` · navy-magenta `#ED1F9E` (D-376) | 면·테두리는 `bg-primary`·`border-primary`, **글자에는 hover 때만**(자동) |
| 기본 버튼 | 테두리 입력칸과 같은 `--input`(라이트 `#82828C`, D-330) · 글자 `#000` · hover 테두리·글자 액션 색 | `Button variant="outline"`·`BTN` — `border border-border rounded-xl` 버튼이면 자동. `bg-secondary` 를 적어도 흰 면이고, 켜진 토글(`aria-pressed`)·열린 메뉴(`aria-expanded`)만 회색이다. `rounded-lg` 로 적으면 규칙이 걸리지 않는다 |
| 주 버튼 | 바탕 액션 색 · hover `--primary-hover` | `Button`·`BTN_PRIMARY` — `bg-primary` 버튼이면 자동 |
| 모달 안 버튼 모서리 | 4px | 자동 |
| 상세 섹션(키 = 값) | 테두리 `#d0d1d6` · 8px · 바탕 `#f7f8fd` · 안쪽 여백 16px 24px · 구분선 `#e8e8e8` · 라벨 13px 65% · 값 14px 굵게 | `<dl className="detail-section">` + `dt`·`dd` (묶을 때는 `<div className="contents">`) |

- `text-primary` 는 **링크**다. 선택된 탭·칩은 면이나 밑줄로 알리고 글자는 기본색이다 — `role="tab"`·`aria-current`·`aria-pressed`·`aria-selected`·`bg-primary/10~20`·`border-primary`·`data-[state=active|checked]` 와 아이콘(`svg`)이면 자동. 강조 문구에 `text-primary` 를 쓰지 않는다.
- 위험·경고 글자색(`text-status-critical`·`text-status-warning`)을 단 버튼은 hover 에도 그 색을 지킨다.
- 다크 테마는 역할이 같고 읽히는 값만 다르다(`dark` 의 액션 면은 `#5c51d6`, hover 글자는 밝은 보라, 링크는 밝은 파랑).
- 예외: DevOps 홈 제목 그라디언트(D-259)는 액션 색에서 시작하는 장식이라 남긴다.
- 저장소에 CKEditor·Ant Design·React Flow 는 없다 — 편집기는 TipTap, 버튼·모달은 공용 부품에 같은 값을 입혔다. React Flow 를 들이면 다크 모드 글자색은 `#f8f8f8` 로 한다.
- 자리표시자는 흰 바탕 대비가 약 1.9:1 이다(사용자 지정 값) — 꼭 읽어야 하는 안내는 자리표시자가 아니라 라벨로 쓴다. 비워 두면 실제로 쓰는 기본값을 보일 때만 「기본: 값」 + `placeholder:text-muted-foreground placeholder:opacity-100` 으로 진하게 한다(`RouteModelInput`).

### 12.19 기다림 표시 — 조회·버튼·긴 실행 (D-340, 전 화면 공통)

| 상황 | 쓰는 것 | 규칙 |
|---|---|---|
| 화면 이동·재조회 | 상단바 `layout/FetchLine` | 셸이 자동으로 그린다(300ms 뒤). `refetchInterval` 조회는 첫 조회만 센다 |
| 첫 조회 | 표는 `Skeleton`, 그 외 `LoadingState` | 200ms 뒤에 보인다(`.wait-in`) — 화면에서 지연을 따로 만들지 않는다 |
| 버튼 처리 중 | `<Button loading>` 또는 `<button aria-busy><BusyLabel busy>` | 아이콘 자리(없으면 글자 자리)가 스피너로 바뀌고 폭은 그대로. 목록에서 여러 행이 한 mutation 을 나눠 쓰면 누른 행만 `busy` |
| 몇 초 넘는 실행 | `common/RunProgress` | 실행 중에만 그린다 — 3초부터 경과 시간. 서버가 SSE `progress{done,total}`(`services/sse.py` `progress_evt`)를 보내면 `runLog.progress` 를 넘겨 `n/m`·막대를 보인다. 취소할 수 있으면 「중지」를 함께 둔다 |

화면을 덮는 스피너, 전체 양을 모르는 퍼센트, 클러스터를 바꿀 때 이전 클러스터 값을 남기는 것(`keepPreviousData`)은 쓰지 않는다.

## 부록 A — 검증 출처

| 항목 | ui-ux-pro-max 출처 |
|---|---|
| 스타일 후보 | `styles.csv` Real-Time Monitoring (#1), Data-Dense Dashboard (#6), Executive Dashboard (#5) |
| 팔레트 | `colors.csv` Smart Home/IoT Dashboard (#2) — bg `#0F172A`, card `#1B2336` |
| 폰트 | `typography.csv` Dashboard Data (#1, Fira), Developer Mono (#2, JetBrains+IBM Plex) → 절충 |
| 레이아웃 | `landing.csv` Bento Grid Showcase (#1), Real-Time / Operations Landing (#3) |
| 차트 | `charts.csv` Bullet Chart (#4, AAA), Heat Map (#1), Trend Line/Sparkline (#6) |
| 룰 | `ui-reasoning` §1 Accessibility, §6 Typography & Color, §10 Charts & Data |
