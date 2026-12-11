import type { Accent, Theme } from '@/stores/themeStore';

/**
 * 각 테마의 대표 색(HSL 트리플, `hsl()` 없이) — 실제로 테마를 전환하지 않고도 사용자 메뉴
 * 목록(D-072 스와치)과 Settings "테마 갤러리"에서 미리보기를 보여주기 위한 정적 스냅샷이다.
 * `index.css` 의 각 테마 블록(`html.<theme>`) 에서 그대로 가져온 값 — 그 블록이 바뀌면
 * 여기도 함께 갱신해야 한다. `system` 은 OS 설정을 따라가 고정 색이 없으므로 제외.
 */
export const THEME_SWATCH: Partial<Record<Theme, { bg: string; primary: string; secondary: string }>> = {
  light:           { bg: '210 40% 98%', primary: '200 98% 32%',  secondary: '210 33% 95%' },
  dark:            { bg: '220 18% 7%',  primary: '212 100% 63%', secondary: '220 14% 16%' },
  comfort:         { bg: '60 15% 98%',  primary: '150 45% 24%',  secondary: '140 22% 95%' },
  'high-contrast': { bg: '0 0% 100%',   primary: '220 100% 30%', secondary: '0 0% 94%' },
  umber:           { bg: '8 14% 11%',   primary: '45 96% 52%',   secondary: '16 14% 21%' },
  'umber-light':   { bg: '40 28% 95%',  primary: '45 96% 52%',   secondary: '35 24% 90%' },
  plaster:         { bg: '42 32% 94%',  primary: '216 32% 40%',  secondary: '36 24% 90%' },
  journal:         { bg: '230 14% 8%',  primary: '219 77% 64%',  secondary: '210 9% 17%' },
  relief:          { bg: '36 16% 91%',  primary: '228 16% 40%',  secondary: '34 14% 87%' },
  harlequin:       { bg: '30 2% 88%',   primary: '211 45% 62%',  secondary: '30 2% 82%' },
  ozenfant:        { bg: '210 12% 92%', primary: '210 38% 42%',  secondary: '210 12% 88%' },
  whanki:          { bg: '170 10% 90%', primary: '203 55% 36%',  secondary: '170 10% 86%' },
  'picasso-girl':     { bg: '38 8% 89%',   primary: '30 38% 32%',   secondary: '36 7% 84%' },
  'picasso-portrait': { bg: '155 26% 11%', primary: '228 50% 72%',  secondary: '155 18% 20%' },
  'picasso-violin':   { bg: '40 10% 91%',  primary: '272 32% 44%',  secondary: '40 8% 86%' },
  'gris-guitar':      { bg: '150 16% 91%', primary: '208 42% 38%',  secondary: '150 12% 86%' },
  manager:            { bg: '0 0% 100%',   primary: '206 82% 40%',  secondary: '0 0% 96%' },
};

/** 강조색 대표 색(라이트 바탕 기준 primary) — index.css 의 `html.light[data-accent]` 블록과 같은 값. */
export const ACCENT_SWATCH: Record<Accent, string> = {
  blue:   '200 98% 32%',
  teal:   '182 75% 27%',
  green:  '150 50% 32%',
  amber:  '32 92% 33%',
  coral:  '12 70% 44%',
  violet: '265 60% 56%',
};

// 강조색·테마 이름은 i18n 키 `shell.accent.<id>` / `shell.theme.<id>` 로 옮겼다(R-6) — `t(\`shell.accent.${a}\`)`.
