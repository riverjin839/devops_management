import type { LlmOpsFindingState } from '@/types';

export const SEV_LABEL: Record<string, string> = { critical: '심각', warning: '경고', info: '정보' };
export const STATE_LABEL: Record<LlmOpsFindingState, string> = { open: '열림', acked: '확인함', resolved: '해결됨', dismissed: '무시' };
export const STATUS_LABEL: Record<string, string> = { healthy: '정상', warning: '경고', critical: '심각' };
