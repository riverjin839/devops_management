import type { InspectorGitKind, InspectorGitOp } from '@/types';

export const KIND_LABEL: Record<InspectorGitKind, string> = { item: '항목', group: '그룹', cluster: '클러스터', schedule: '정기 실행' };

export const changeText = (e: { op: InspectorGitOp; summary: string }) => (e.op === 'add' ? '추가' : e.op === 'delete' ? '삭제' : e.summary || '수정');
