import type { DropTraceVerdict } from '@/types';

export const VERDICT_TEXT: Record<DropTraceVerdict['level'], string> = {
  ok: '', warn: 'text-status-warning', error: 'text-status-critical',
};
