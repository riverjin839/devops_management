/* 대문자 아이브로우 금지 (D-125, §12.12-8) — 예외 없음(Phase 3 에서 MacCard·Card 헤더의 uppercase 도 걷었다). */
const EYEBROW_RE = String.raw`/(^|\s)uppercase(\s.*)?\stracking-(wide|wider|widest)|(^|\s)tracking-(wide|wider|widest)(\s.*)?\suppercase(\s|$)/`;
const EYEBROW_MSG = '대문자 아이브로우(uppercase + tracking-wide*) 금지 — 라벨은 text-xs font-medium text-muted-foreground (DESIGN_SYSTEM §12.12-8, D-125)';
/* 페이지 폭 임의값 금지 (D-123, §12.12-5) — 본문 폭은 PageShell 밀도 3종(console·hub 1600·doc 4xl)만.
   1200~2999px 고정 폭(max-w-[1400px] 등)은 PageShell 밖에서 막는다. 모달·팝오버 폭은 대개 3자리라 걸리지 않는다. */
const WIDTH_RE = String.raw`/(^|[^\w-])max-w-\[(1[2-9]|2\d)\d\dpx\]/`;
const WIDTH_MSG = '페이지 폭은 PageShell density(console|hub|doc)로만 정한다 — max-w-[NNNNpx] 금지 (DESIGN_SYSTEM §12.12-5, D-123)';
/* P2 타이포 — 흐린 보조 글자(text-muted-foreground/50~90 → 라이트에서 1.96~3.23:1)와 11px 미만 글자 금지.
   placeholder: 변형은 입력 안내 글자라 예외. esquery 정규식은 '/' 를 못 쓰므로 슬래시 자리는 '.' 로 매칭. */
const TYPO_RE = String.raw`/((?<!placeholder:)(?<![\w-])text-muted-foreground.[5-9]\d(?!\d))|(?<![\w-])text-muted-foreground.[1-4]\d(?!\d)|text-\[(8|9|10|11)px\]/`;
const TYPO_MSG = '글자를 투명도로 흐리게 하거나 12px 미만으로 줄이지 않는다 — 흐린 보조 글자는 text-faint, 크기는 text-xs/text-sm(화면 밀도 설정을 따른다) (DESIGN_SYSTEM §12 타이포)';
/* 장식 효과 금지(그라디언트·hover 떠오르기·transition-all 등)·고정 팔레트·raw hex·흑백 고정색 금지는 D-277(2026-12-20 사용자 결정)로 걷었다.
   색과 장식은 자유 — 테마 토큰은 여전히 다크/라이트에서 함께 바뀌는 편한 기본값이다. */

/* AI 템플릿 티 2차 (D-249~D-255, DESIGN_SYSTEM §12.12-1·4·10·15) — 2026-12 재감사에서 0 으로 만든 뒤 회귀 방지로 켠다.
   ① 아이콘 타일(w-10·w-11 정사각 + rounded-lg 이상 + 틴트 배경 /10·/15 — 아이콘 선택 버튼은 제외) ② 측면 강조선(border-l-4·border-l-[Npx], 유색 border-l-<토큰>)
   ③ 페이지 안 큰 글자(text-3xl 이상)와 font-bold ④ 포커스로는 안 나타나는 hover 전용 버튼. */
const SLOP_RE = String.raw`/(^|\s)w-1[01] h-1[01](\s.*)?\srounded-(lg|xl|2xl)(\s.*)?\sbg-[a-z-]+.1[05](\s|$)|(^|\s)border-l-(4|\[\dpx\])(\s|$)|(^|\s)border-l-(status|chart|primary)-|(^|\s)text-[3-9]xl(\s|$)|(^|[\s'"])font-bold(\s|$)|^(?!.*focus).*opacity-0 group-hover:opacity-100/`;
const SLOP_MSG = 'AI 템플릿 티 금지 — 아이콘 타일(제목 옆 InfoHint 로)·측면 강조선(상태는 신호 1개)·text-3xl 이상·font-bold(→ font-semibold)·focus 없이 hover 로만 나타나는 버튼 (DESIGN_SYSTEM §12.12-1·4·10·15, D-249~D-255)';

/* 모서리 이름은 값마다 하나(D-281) — md=xl(6px)·sm=기본(4px)·2xl=lg(8px) 은 같은 값의 별칭이라 섞이면 같은 버튼이 두 이름으로 갈린다.
   버튼·입력 rounded-xl · 카드·대화상자 rounded-lg · 칩 rounded · 점·아바타 rounded-full 만 쓴다. */
const RADIUS_RE = String.raw`/(?<![\w-])rounded(-(t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?-(md|sm|2xl)(?![\w-])/`;
// 수제 분절 토글의 선택 칸 모양(흰 바탕 + 그림자) — 분절 선택은 공용 SegTabs 하나(D-285).
const SEG_RE = String.raw`/bg-background text-foreground (shadow-sm|ring-1)/`;
const SEG_MSG = '분절 토글(탭·보기 전환·인증 방식 등)은 components/common/SegTabs 를 쓴다 — 선택 칸을 직접 그리지 않는다 (DESIGN_SYSTEM §12, D-285)';
const RADIUS_MSG = '모서리는 rounded(칩)·rounded-xl(버튼·입력)·rounded-lg(카드·대화상자)·rounded-full 만 — rounded-sm·md·2xl 은 같은 값의 별칭이라 쓰지 않는다 (DESIGN_SYSTEM §12 모서리, D-281)';

// 글꼴은 Pretendard 하나(D-260) — 새 화면도 기본 font-sans 를 쓴다. 고정폭(로그·터미널)과 시트 셀 글꼴(문서 내용)만 예외.
const FONT_RE = String.raw`/(^|\s)font-(serif|\[)|font-family:\s*(?!ui-monospace|monospace|"Pretendard Variable"|"?$)/`;
const FONT_MSG = '글꼴은 Pretendard 하나 — font-serif·font-[..]·font-family 지정 금지, 기본 font-sans(고정폭은 font-mono) (DESIGN_SYSTEM §12.12, D-260)';

const BASE_RESTRICTED = [
  { selector: `Literal[value=${TYPO_RE}]`, message: TYPO_MSG },
  { selector: `TemplateElement[value.raw=${TYPO_RE}]`, message: TYPO_MSG },
  { selector: `Literal[value=${FONT_RE}]`, message: FONT_MSG },
  { selector: `TemplateElement[value.raw=${FONT_RE}]`, message: FONT_MSG },
  { selector: `Property[key.name="fontFamily"] > Literal[value=/^(?!.*monospace)./]`, message: FONT_MSG },
  { selector: `Literal[value=${RADIUS_RE}]`, message: RADIUS_MSG },
  { selector: `TemplateElement[value.raw=${RADIUS_RE}]`, message: RADIUS_MSG },
  { selector: `Literal[value=${SEG_RE}]`, message: SEG_MSG },
  { selector: `TemplateElement[value.raw=${SEG_RE}]`, message: SEG_MSG },
];
const SLOP_RESTRICTED = [
  { selector: `Literal[value=${EYEBROW_RE}]`, message: EYEBROW_MSG },
  { selector: `TemplateElement[value.raw=${EYEBROW_RE}]`, message: EYEBROW_MSG },
  { selector: `Literal[value=${SLOP_RE}]`, message: SLOP_MSG },
  { selector: `TemplateElement[value.raw=${SLOP_RE}]`, message: SLOP_MSG },
];
const WIDTH_RESTRICTED = [
  { selector: `Literal[value=${WIDTH_RE}]`, message: WIDTH_MSG },
  { selector: `TemplateElement[value.raw=${WIDTH_RE}]`, message: WIDTH_MSG },
];

module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
    'plugin:jsx-a11y/recommended',
  ],
  // src/vendor: 외부 원본(chart-maker) 사본 — scripts/chart-maker/sync_vendor.py 로만 갱신
  ignorePatterns: ['dist', '.eslintrc.cjs', 'src/vendor'],
  parser: '@typescript-eslint/parser',
  plugins: ['react-refresh', 'jsx-a11y'],
  rules: {
    'react-refresh/only-export-components': [
      'warn',
      { allowConstantExport: true },
    ],
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],

    /* a11y — 운영 도구 키보드 우선 (DESIGN_SYSTEM §0).
       recommended 가 잡는 진짜 버그(빈 aria, label-without-control, 잘못된 role)는 error 유지.
       아래 3개 rule 은 본 코드베이스의 사용 맥락(모달 백드롭 / 카드행 클릭 /
       사용자-트리거 인라인 편집)에서 위반의 대부분이 정당한 케이스이고,
       max-warnings 0 정책 하에서 warn 강등은 사실상 error 와 동급이라
       정책 일관성을 위해 off. 신규 코드에서 div onClick 을 도입할 때는
       button 이 더 적절하지 않은지 케이스별로 판단할 것. */
    'jsx-a11y/click-events-have-key-events': 'off',
    'jsx-a11y/no-static-element-interactions': 'off',
    'jsx-a11y/no-noninteractive-element-interactions': 'off',
    /* 한국어 lang 처리는 페이지 단위에서 따로 — autofix 충돌 방지로 off */
    'jsx-a11y/lang': 'off',
    /* autoFocus — 본 코드베이스의 모든 사용처가 사용자 트리거(모달 열기 /
       인라인 편집 시작 / "추가" 버튼) 직후의 첫 입력에 한정.
       no-autofocus 가 우려하는 "페이지 로드 시 예상치 못한 포커스 이동"
       시나리오가 없어 off. 새 코드에서는 항상 사용자 액션 직후에만 사용. */
    'jsx-a11y/no-autofocus': 'off',
    /* icon-only 버튼/빈 <th>/폼 컨트롤에 접근 가능한 이름이 있는지 — recommended
       프리셋엔 없지만 W4 접근성 패스에서 전수 검사 후 위반 54건을 모두 고쳤다(2026-07).
       회귀 방지를 위해 명시적으로 켜둔다. */
    'jsx-a11y/control-has-associated-label': 'warn',
    'no-restricted-syntax': ['error', ...BASE_RESTRICTED, ...SLOP_RESTRICTED, ...WIDTH_RESTRICTED],
  },
  overrides: [
    /* PageShell 은 허브 폭(max-w-[1600px])을 정의하는 유일한 곳. */
    { files: ['src/components/common/PageShell.tsx'], rules: { 'no-restricted-syntax': ['error', ...BASE_RESTRICTED, ...SLOP_RESTRICTED] } },
  ],
};
