import { cellState } from '@/components/check-heatmap/heatmapModel';
import { clusterHref } from '@/lib/clusterHref';
import type { CheckMatrixGrid, ManagerCluster, ManagerLevel } from '@/types';
import { LEVEL_RANK } from './shared';

export interface CellVal { level: ManagerLevel; text: string; title: string; to: string }

export const worse = (a: ManagerLevel, b: ManagerLevel) => (LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b);
export const more = (names: string[]) => (names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0] ?? '');

/** 운영 점검 + 점검 매트릭스 — 둘 다 이 클러스터의 점검이라 한 칸에 모은다. */
export function checkCell(c: ManagerCluster, grid: CheckMatrixGrid | undefined): CellVal {
  const names = c.checks.problems.map((p) => p.name);
  const lines = c.checks.problems.map((p) => (p.message ? `${p.name}: ${p.message}` : p.name));
  let level = c.checks.level;
  for (const item of grid?.items ?? []) {
    if (!item.enabled) continue;
    const st = cellState(item, grid?.cells[item.id]?.[c.id]);
    if (st === 'ok' || st === 'none' || st === 'hold') continue;
    level = worse(level, st === 'warn' ? 'warning' : 'critical');
    if (!names.includes(item.name)) { names.push(item.name); lines.push(item.name); }
  }
  return { level, text: more(names), title: lines.join('\n') || '점검 정상', to: clusterHref(c.id, 'inspector') };
}
