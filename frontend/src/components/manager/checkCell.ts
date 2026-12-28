import { clusterHref } from '@/lib/clusterHref';
import type { ManagerCluster, ManagerLevel } from '@/types';
import { LEVEL_RANK } from './shared';

export interface CellVal { level: ManagerLevel; text: string; title: string; to: string }

export const worse = (a: ManagerLevel, b: ManagerLevel) => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);
export const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

/** 점검 — 상태에 반영하는 정기 실행 그룹의 최근 결과(K8S 인스펙터). */
export function checkCell(c: ManagerCluster): CellVal {
  const { problems, total, level } = c.checks;
  return {
    level, text: more(problems.map((p) => p.name)),
    title: problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name)).join('\n') || (total ? '점검 정상' : '점검 결과 없음'),
    to: clusterHref(c.id, 'inspector', '?scope=schedule'),
  };
}
