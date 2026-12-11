import type { CommandImportance } from '@/types';

export const IMPORTANCE_OPTIONS: CommandImportance[] = ['info', 'low', 'medium', 'high', 'critical'];

export const IMPORTANCE_META: Record<CommandImportance, {
  label: string; badge: string;
}> = {
  info:     { label: '정보',  badge: 'bg-status-unknown/15  text-status-unknown  border-status-unknown/30' },
  low:      { label: '낮음',  badge: 'bg-status-info/15    text-status-info    border-status-info/30' },
  medium:   { label: '보통',  badge: 'bg-status-warning/15  text-status-warning  border-status-warning/30' },
  high:     { label: '높음',  badge: 'bg-chart-7/15 text-chart-7-text border-chart-7/30' },
  critical: { label: '치명',  badge: 'bg-status-critical/20    text-status-critical    border-status-critical/40 font-semibold' },
};
