import { clusterHref } from '@/lib/clusterHref';
import type { ManagerCluster, ManagerLevel } from '@/types';

/** `none` = 판정할 결과가 없는 칸 — 행 레벨에는 들어가지 않는다. */
export interface CellVal { level: ManagerLevel | 'none'; text: string; title: string; to: string }

export const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

/** 점검 — 상태에 반영하는 정기 실행 그룹의 최근 결과(K8S 인스펙터). */
export function checkCell(c: ManagerCluster): CellVal {
  const { problems, status, level } = c.checks;
  const none = status === 'none';
  return {
    level: none ? 'none' : level, text: none ? '결과 없음' : more(problems.map((p) => p.name)),
    title: problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name)).join('\n') || (none ? '점검 결과 없음' : '점검 정상'),
    to: clusterHref(c.id, 'inspector', '?scope=schedule'),
  };
}
