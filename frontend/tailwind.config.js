/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // 굵기는 400·600 두 단계(D-339) — 기존 font-medium 표기는 보통 굵기로 그린다.
      fontWeight: { medium: "400" },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        topbar: "hsl(var(--topbar))",
        "sheet-head": "hsl(var(--sheet-head))",
        "row-hover": "hsl(var(--sheet-row-hover))",
        meter: { req: "hsl(var(--meter-req))", use: "hsl(var(--meter-use))" },
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // `--popover`/`--popover-foreground` 는 index.css 에 이미 테마별로 정의돼 있었지만
        // 이 매핑이 없어 `bg-popover`/`text-popover-foreground` 가 미인식 유틸리티로 조용히
        // 무시되고 있었다 — NavFlyout/Tooltip 배경이 실제로는 완전 투명이라 뒤 콘텐츠가
        // 비쳐 보이고 겹쳐 보이는 원인이었다(사용자 리포트: "박스가 반투명처럼 나와서 겹쳐보임").
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        // ── Sidebar tokens (Databricks dark-navy sidebar in light theme) ──
        sidebar: {
          DEFAULT: "hsl(var(--sidebar))",
          foreground: "hsl(var(--sidebar-foreground))",
          muted: "hsl(var(--sidebar-muted-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          primary: "hsl(var(--sidebar-primary))",
        },
        // ── Surface tokens (DESIGN_SYSTEM §2.1) ──
        surface: {
          DEFAULT: "hsl(var(--card))",
          elevated: "hsl(var(--popover))",
          // 5단계 — 그림자 대신 톤 차이로 깊이감(card-shadow: none 철학과 일치).
          // lowest(바탕에 가까움) → highest(가장 도드라짐). bg-surface-container-* 로 사용.
          container: {
            lowest:  "hsl(var(--surface-container-lowest)  / <alpha-value>)",
            low:     "hsl(var(--surface-container-low)     / <alpha-value>)",
            DEFAULT: "hsl(var(--surface-container)          / <alpha-value>)",
            high:    "hsl(var(--surface-container-high)    / <alpha-value>)",
            highest: "hsl(var(--surface-container-highest) / <alpha-value>)",
          },
        },
        // ── Semantic status tokens (DESIGN_SYSTEM §2.4) ──
        // raw HEX 사용 금지. 모든 status 색은 이 토큰 경유.
        step: {
          ok:   "hsl(var(--step-ok)   / <alpha-value>)",
          fail: "hsl(var(--step-fail) / <alpha-value>)",
          fg:   "hsl(var(--step-fg)   / <alpha-value>)",
          run:  "hsl(var(--step-run)  / <alpha-value>)",
        },
        status: {
          healthy:  "hsl(var(--status-healthy)  / <alpha-value>)",
          warning:  "hsl(var(--status-warning)  / <alpha-value>)",
          critical: "hsl(var(--status-critical) / <alpha-value>)",
          unknown:  "hsl(var(--status-pending)  / <alpha-value>)",
          info:     "hsl(var(--status-info)     / <alpha-value>)",
        },
        // ── Brand tokens (외부 서비스 고유색. raw HEX 대신 이 토큰 경유) ──
        brand: {
          jira: "hsl(var(--brand-jira) / <alpha-value>)",
          servicenow: "hsl(var(--brand-servicenow) / <alpha-value>)",
          ai:   "hsl(var(--brand-ai)   / <alpha-value>)",
        },
        // ── Categorical chart tokens (D-005) — Recharts/SVG 시리즈 구분색 ──
        // 의미 있는 색(성공/실패)은 status.* 를 쓰고, 시리즈 구분용만 chart-N 사용.
        chart: {
          1: "hsl(var(--chart-1) / <alpha-value>)",
          2: "hsl(var(--chart-2) / <alpha-value>)",
          3: "hsl(var(--chart-3) / <alpha-value>)",
          4: "hsl(var(--chart-4) / <alpha-value>)",
          5: "hsl(var(--chart-5) / <alpha-value>)",
          6: "hsl(var(--chart-6) / <alpha-value>)",
          7: "hsl(var(--chart-7) / <alpha-value>)",
          8: "hsl(var(--chart-8) / <alpha-value>)",
        },
      },
      // ── P0 대비: 글자 전용 파생 토큰 ──
      // 면(bg/border/fill)은 위 colors 의 --primary / --status-* 를 그대로 쓰고,
      // text-primary / text-status-* 만 4.5:1 을 보장하는 *-text 토큰으로 갈라낸다.
      // (extend.textColor 는 colors 와 deep-merge 되어 foreground 등 하위 키는 유지된다.)
      textColor: {
        // 흐린 보조 글자(자리표시자·빈 값 대시·핸들) 전용 — muted-foreground 를 투명도로 흐리게 하면 1.5~2:1 로 떨어져
        // 쓰지 않는다. 이 토큰은 muted 의 80% 라 모든 테마에서 3:1 이상을 유지한다.
        faint: "hsl(var(--muted-foreground) / 0.8)",
        primary: {
          DEFAULT: "hsl(var(--primary-text) / <alpha-value>)",
        },
        status: {
          healthy:  "hsl(var(--status-healthy-text)  / <alpha-value>)",
          warning:  "hsl(var(--status-warning-text)  / <alpha-value>)",
          critical: "hsl(var(--status-critical-text) / <alpha-value>)",
          unknown:  "hsl(var(--status-unknown-text)  / <alpha-value>)",
          info:     "hsl(var(--status-info-text)     / <alpha-value>)",
        },
        // Jira 키 글자 — --brand-jira 면은 그대로, 글자만 다크 계열 테마에서 밝은 값(D-120).
        brand: {
          jira: "hsl(var(--brand-jira-text) / <alpha-value>)",
        },
        // 카테고리 배지 글자(D-152) — `bg-chart-N/15 text-chart-N-text`. 면·선(차트)은 colors.chart 그대로.
        // text-chart-N 은 차트 SVG(currentColor) 용으로 남기고, 글자는 별도 키로 갈라낸다.
        chart: {
          "1-text": "hsl(var(--chart-1-text) / <alpha-value>)",
          "2-text": "hsl(var(--chart-2-text) / <alpha-value>)",
          "3-text": "hsl(var(--chart-3-text) / <alpha-value>)",
          "4-text": "hsl(var(--chart-4-text) / <alpha-value>)",
          "5-text": "hsl(var(--chart-5-text) / <alpha-value>)",
          "6-text": "hsl(var(--chart-6-text) / <alpha-value>)",
          "7-text": "hsl(var(--chart-7-text) / <alpha-value>)",
          "8-text": "hsl(var(--chart-8-text) / <alpha-value>)",
        },
      },
      // P3 — 라운딩 전 단계를 --radius 기준으로. 예전엔 lg/md/sm 만 테마를 따르고
      // DEFAULT(4)·xl(12)·2xl(16) 은 고정이라 --radius 가 큰 테마(컴포트)에서 타일이 버튼보다
      // 둥글어지는 등 관계가 뒤집혔다. --radius 8px(라이트·다크·고대비)에서는 기존 값과 같다.
      borderRadius: {
        // 모서리 모양(D-266) — `--corner` 가 1(둥근, 기본)이면 아래 값, 0(각진, 설정 > 화면 「모서리」)이면 전 단계 0.
        // 버튼·입력(xl) 6px < 카드·섹션·대화상자(lg) 8px — D-257 이 지적한 「컨트롤이 카드보다 둥근」 역전을 막으려고 xl·2xl 을 radius 이하로 둔다.
        // rounded-full(점·아바타·스위치)은 모양 설정과 무관하게 원으로 남는다.
        DEFAULT: "calc((var(--radius) - 4px) * var(--corner))",
        sm: "calc((var(--radius) - 4px) * var(--corner))",
        md: "calc((var(--radius) - 2px) * var(--corner))",
        lg: "calc(var(--radius) * var(--corner))",
        xl: "calc((var(--radius) - 2px) * var(--corner))",
        "2xl": "calc(var(--radius) * var(--corner))",
        // 예외: DEVOPS AI ASSISTANT 입력창(채팅 상자)·새 대화 힌트 버튼 — 모서리 설정과 무관하게 늘 둥글다(사용자 결정).
        // 다른 곳에 쓰지 않는다 — 일반 요소는 위 단계를 쓴다(DESIGN_SYSTEM.md §12 모서리).
        composer: "calc(var(--radius) + 8px)",
        // 예외: 메인 레일 홈(로고) 버튼 — 모서리 설정과 무관하게 늘 둥글다(사용자 결정). 다른 곳에 쓰지 않는다.
        home: "var(--radius)",
        // 예외: DevOps 홈 서비스 바로가기 카드 — 다른 카드보다 둥글다(사용자 결정, D-310). 모서리 설정은 따른다. 다른 곳에 쓰지 않는다.
        launcher: "calc((var(--radius) + 8px) * var(--corner))",
      },
      // 박스 입체감(D-312) — card = 2단계(카드·시트), control = 1단계(버튼·입력). 값은 index.css 토큰.
      boxShadow: {
        card: "var(--card-shadow)",
        control: "var(--control-shadow)",
        "card-hover": "var(--card-shadow-hover)",
        // 메인 레일(떠 있는 바) 깊이 — index.css --rail-shadow.
        rail: "var(--rail-shadow)",
      },
      // D-131: 외부 CDN 웹폰트(Inter·JetBrains Mono)를 걷고 시스템 스택으로 일원화 — 폐쇄망에서도
      // 같은 글꼴로 그려진다. sans 는 index.css body 와 같은 스택(한글은 Apple SD Gothic Neo·맑은 고딕),
      // mono 는 터미널 기본값(useTerminalAppearance XTERM_DEFAULT_FONT)과 같은 스택이다.
      fontFamily: {
        // Pretendard(번들, D-260)가 먼저 — 없으면 한글 시스템 글꼴을 Roboto/Helvetica 보다 앞에 둔다(혼합 줄이 고르다).
        sans: ['"Pretendard Variable"', "Pretendard", "-apple-system", "BlinkMacSystemFont", '"SF Pro Text"', '"Segoe UI"', '"Apple SD Gothic Neo"', '"Malgun Gothic"', '"Noto Sans KR"', "Roboto", "Helvetica", "Arial", "sans-serif"],
        // 한글 고정폭 폴백(D2Coding·Noto Sans Mono CJK KR)을 둬 로그의 한글이 비례폭으로 떨어져 열이 어긋나지 않게 한다.
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", '"Liberation Mono"', '"D2Coding"', '"Noto Sans Mono CJK KR"', '"Malgun Gothic"', "monospace"],
      },
      // 글자 크기·줄간격은 밀도 설정(<html data-density>)이 --fs-*/--lh-* 로 바꾼다(index.css, stores/densityStore.ts).
      fontSize: {
        xs: ["var(--fs-xs)", { lineHeight: "var(--lh-xs)" }],
        sm: ["var(--fs-sm)", { lineHeight: "var(--lh-sm)" }],
      },
    },
  },
  plugins: [],
}
