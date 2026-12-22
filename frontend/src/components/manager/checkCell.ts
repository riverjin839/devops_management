import { clusterHref } from '@/lib/clusterHref';
import type { CheckMatrixCell, CheckMatrixGrid, CheckMatrixItem, ManagerCluster, ManagerLevel } from '@/types';
import { LEVEL_RANK } from './shared';

export interface CellVal { level: ManagerLevel; text: string; title: string; to: string }

export const worse = (a: ManagerLevel, b: ManagerLevel) => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);
export const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

/** 점검 매트릭스 한 칸의 수준 — 정상·결과 없음·판정 보류는 문제가 아니라 null. */
function matrixLevel(cell: CheckMatrixCell | undefined): ManagerLevel | null {
  if (!cell?.hasResult || !cell.status || cell.status === 'pending' || cell.status === 'healthy') return null;
  return cell.status === 'warning' ? 'warning' : 'critical';
}

/** 운영 점검 + 점검 매트릭스 — 둘 다 이 클러스터의 점검이라 한 칸에 모은다. */
export function checkCell(c: ManagerCluster, grid: CheckMatrixGrid | undefined): CellVal {
  const names = c.checks.problems.map((p) => p.name);
  const lines = c.checks.problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name));
  let level = c.checks.level;
  let problem: CheckMatrixItem | undefined;
  for (const item of grid?.items ?? []) {
    if (!item.enabled) continue;
    const lv = matrixLevel(grid?.cells[item.id]?.[c.id]);
    if (!lv) continue;
    problem ??= item;
    level = worse(level, lv);
    if (!names.includes(item.name)) { names.push(item.name); lines.push(item.name); }
  }
  return { level, text: more(names), title: lines.join('\n') || '점검 정상', to: problem ? `/checks/${problem.id}?cluster=${c.id}` : clusterHref(c.id, 'inspector') };
}
