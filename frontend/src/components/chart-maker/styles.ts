// 차트메이커 화면 공용 스타일 — 지식·문서 영역(시트)과 같은 버튼·칩 모양
import { cn } from '@/lib/utils';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const BTN = `inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground hover:bg-secondary ${FOCUS} disabled:opacity-50`;
export const PRIMARY = cn(BTN, 'border-primary bg-primary text-primary-foreground hover:bg-primary/90');
export const SMALL_BTN = `inline-flex h-7 items-center gap-1 rounded-xl border border-border bg-card px-2 text-xs text-foreground hover:bg-secondary ${FOCUS} disabled:opacity-50`;
export const ICON_BTN = `rounded-xl p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground ${FOCUS} disabled:opacity-40`;

/** 켜고 끄는 칩 — size sm 은 양식 안 선택지 */
export const chip = (on: boolean, size: 'sm' | 'md' = 'md') => cn(
  'border', FOCUS,
  size === 'md' ? 'h-8 rounded-xl px-3 text-sm' : 'rounded px-2 py-0.5 text-xs',
  on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground',
);
