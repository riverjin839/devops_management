import type { ServiceConfigRow } from '@/types';

/** 버전 때문에 확인이 필요한 행 — 실행 버전에 없는 키가 설정돼 있거나, 일부 노드 버전에만 없는 키. */
export function hasVersionIssue(r: ServiceConfigRow): boolean {
  const st = r.applicability?.state;
  return st === 'partial' || (st === 'no' && r.status !== 'not_applicable');
}
