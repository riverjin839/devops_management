import { useSyncExternalStore } from 'react';

/**
 * 캔버스·WebGL(three.js)처럼 Tailwind 클래스를 쓸 수 없는 렌더러용 테마 토큰 색 (D-120).
 *
 * `--chart-*`·`--background` 같은 CSS 변수(`H S% L%` 형식)를 읽어 렌더러가 받는 색 문자열로 바꾼다.
 * 테마가 바뀌면 값이 달라지므로, 색을 계산하는 memo 의 의존성에 `useThemeColorKey()` 를 넣는다.
 */

const FALLBACK = '215 15% 50%'; // --chart-8 slate

interface TokenColorOpts {
  /** 0~1 불투명도. 주면 `hsla(...)` 를 반환한다. */
  alpha?: number;
  /** 명도 가감(%p). 같은 계열 안에서 두 종류를 구분할 때 쓴다(양수 = 밝게). */
  lighten?: number;
}

function readToken(token: string): string {
  if (typeof document === 'undefined') return FALLBACK;
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return v || FALLBACK;
}

/** `cssVarColor('--chart-1')` → `hsl(217, 70%, 50%)`. 정의가 없으면 slate 로 폴백한다. */
export function cssVarColor(token: string | undefined, opts: TokenColorOpts = {}): string {
  const [h = '215', s = '15%', l = '50%'] = readToken(token ?? '--chart-8').split(/\s+/);
  let light = l;
  if (opts.lighten) {
    const n = Number.parseFloat(l);
    if (Number.isFinite(n)) light = `${Math.min(95, Math.max(5, n + opts.lighten))}%`;
  }
  return opts.alpha === undefined
    ? `hsl(${h}, ${s}, ${light})`
    : `hsla(${h}, ${s}, ${light}, ${opts.alpha})`;
}

// ── Recharts(SVG) 공용 툴팁·축 스타일 (D-190) ──
// Recharts `Tooltip` 기본값은 흰 배경·회색 글자라 다크 계열 테마에서 흰 박스가 뜬다. SVG/DOM 은
// `hsl(var(--x))` 를 그대로 풀 수 있으므로 토큰 문자열을 넘긴다(테마가 바뀌면 자동으로 따라간다).
// 사용: `<Tooltip {...CHART_TOOLTIP_PROPS} />`, `<XAxis tick={chartAxisTick()} />`, `<Legend {...CHART_LEGEND_PROPS} />`.
export const CHART_TOOLTIP_PROPS = {
  contentStyle: {
    fontSize: 12,
    borderRadius: 'var(--radius)',
    background: 'hsl(var(--popover))',
    color: 'hsl(var(--popover-foreground))',
    border: '1px solid hsl(var(--border))',
  },
  labelStyle: { color: 'hsl(var(--popover-foreground))' },
  itemStyle: { color: 'hsl(var(--popover-foreground))' },
  cursor: { stroke: 'hsl(var(--border))' },
} as const;

/** 축 눈금 글자 — 기본 회색 대신 muted-foreground 토큰. 작은 스파크라인처럼 칸이 좁을 때만 크기를 준다. */
export function chartAxisTick(fontSize = 12) {
  return { fontSize, fill: 'hsl(var(--muted-foreground))' };
}

export const CHART_LEGEND_PROPS = { wrapperStyle: { fontSize: 12 } } as const;

// ── 테마 변경 감지: <html> 의 class(바탕 테마) 변화를 구독한다 ──
function subscribe(onChange: () => void): () => void {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => obs.disconnect();
}

function snapshot(): string {
  return document.documentElement.className;
}

/** 테마가 바뀔 때마다 달라지는 키 — 토큰 색 memo 의 의존성으로 쓴다. */
export function useThemeColorKey(): string {
  return useSyncExternalStore(subscribe, snapshot, () => '');
}
