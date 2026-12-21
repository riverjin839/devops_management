import type React from 'react';
import type { BulkExecResultItem } from '@/services/api';
import { cn } from '@/lib/utils';
import { fieldClass } from '@/components/ui/input';
import { CIRCLE_ICON } from '@/components/common/StatusBadge';

// ── 상태 색상 ───────────────────────────────────────────────────────────────

export const STATUS_META: Record<BulkExecResultItem['status'], { label: string; cls: string; icon: React.ComponentType<{ className?: string }> }> = {
  ok:            { label: '정상',     cls: 'bg-secondary text-muted-foreground border-border',  icon: CIRCLE_ICON.healthy },
  error:         { label: '에러',     cls: 'bg-status-critical/10 text-status-critical border-status-critical/30',              icon: CIRCLE_ICON.critical },
  timeout:       { label: '타임아웃', cls: 'bg-status-warning/10 text-status-warning border-status-warning/30',        icon: CIRCLE_ICON.warning },
  auth_error:    { label: '인증 실패', cls: 'bg-status-warning/10 text-status-warning border-status-warning/30',    icon: CIRCLE_ICON.warning },
  connect_error: { label: '연결 실패', cls: 'bg-status-unknown/10 text-status-unknown border-status-unknown/30',       icon: CIRCLE_ICON.pending },
};

export const INPUT = cn(fieldClass, 'w-full h-8 px-3 text-sm');
export const SMALL_INPUT = cn(fieldClass, 'w-full h-8 px-2 text-sm');
export const LABEL = 'block text-sm text-muted-foreground mb-1';
export const SEG_BTN = (on: boolean) => `px-2 py-1.5 text-sm font-medium rounded-xl transition-colors ${
  on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
}`;
