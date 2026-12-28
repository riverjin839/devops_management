import type { CSSProperties } from 'react';
import type { PageStyle } from '@/types';

/** 전 페이지 공통 기본값을 담는 특수 키. 그 외 키는 라우트 경로('/path'). */
export const PAGE_STYLE_DEFAULT_KEY = '__default__';

/** 폰트 배율 선택지 (본문 영역 zoom). */
export const PAGE_FONT_SCALES: { label: string; value: number }[] = [
  { label: '90%', value: 0.9 },
  { label: '100%', value: 1 },
  { label: '110%', value: 1.1 },
  { label: '125%', value: 1.25 },
  { label: '150%', value: 1.5 },
];

/** default(전체 기본) 위에 path 별 오버라이드를 병합한 유효 스타일. */
export function resolvePageStyle(
  map: Record<string, PageStyle> | undefined,
  path: string,
): PageStyle {
  const base = map?.[PAGE_STYLE_DEFAULT_KEY] ?? {};
  const override = map?.[path] ?? {};
  return { ...base, ...override };
}

/** 유효 스타일 → 본문 래퍼에 적용할 inline CSS. font scale 은 zoom 으로(rem 기반 Tailwind 도 확대).
 *  글꼴은 고르지 않는다 — 전 화면 Pretendard 고정(D-260). 예전에 저장된 fontFamily 는 무시한다. */
export function pageStyleToCss(s: PageStyle): CSSProperties {
  const css: CSSProperties = {};
  if (s.textColor) css.color = s.textColor;
  if (s.bgColor) css.backgroundColor = s.bgColor;
  if (s.fontScale && s.fontScale !== 1) {
    (css as Record<string, unknown>).zoom = s.fontScale;
  }
  return css;
}

/** 스타일에 실제 지정된 필드가 하나라도 있는지. */
export function hasAnyStyle(s: PageStyle | undefined): boolean {
  return !!s && (!!s.textColor || !!s.bgColor || (!!s.fontScale && s.fontScale !== 1));
}
