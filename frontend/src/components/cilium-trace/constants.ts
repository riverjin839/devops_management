import { cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';

// ── 로그 중심 콘솔 공용 부품 (DESIGN_SYSTEM §12.6.1) ─────────────────────────

/** 좌(320px 제어)/우(실행 로그 3 + 결과 2) — 높이는 뷰포트에 고정, 스크롤은 카드 내부 한 번. */
export const CONSOLE_GRID = 'grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-3 lg:h-[calc(100vh-var(--topbar-h)-10rem)] lg:min-h-[480px]';
export const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm disabled:opacity-50');
export const LABEL = 'block text-sm text-muted-foreground mb-1';
export const RUN_BTN = 'w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const SUB_BTN = 'flex-1 px-3 py-1.5 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-xl transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50';
