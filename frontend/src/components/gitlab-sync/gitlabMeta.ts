// GitLab 화면 공용 — 라벨·배치와, 조회 응답에 실려 오는 오류를 화면 오류로 바꾸는 헬퍼.
import type { GitlabDirection, GitlabMr } from '@/types';
import { cn } from '@/lib/utils';
import { LAYOUT } from '@/components/k8s-inspector/inspectorMeta';

export const ADMIN_HINT = '관리자만 할 수 있습니다';
export const DIR_LABEL: Record<GitlabDirection, string> = { out: '내보내기', in: '가져오기', both: '충돌' };
export const DIR_HINT: Record<GitlabDirection, string> = { out: 'PEP 에서만 바뀜 — MR 로 내보냄', in: 'Git 에서만 바뀜 — PEP 로 가져옴', both: '양쪽에서 바뀜 — 남길 쪽을 골라야 함' };
export const MR_LABEL: Record<GitlabMr['state'], string> = { opened: '열림', waiting: '병합됨 · 적용 전', merged: '병합됨', closed: '닫힘', locked: '병합 중' };
export const SPLIT = cn(LAYOUT, 'lg:grid-cols-[minmax(0,1fr)_520px]');

/** 조회가 200 이어도 `error` 가 있으면 GitLab 쪽 실패다. */
export function viewError(q: { error: unknown; data?: { error: string | null } }): unknown {
  return q.error ?? (q.data?.error ? new Error(q.data.error) : null);
}
